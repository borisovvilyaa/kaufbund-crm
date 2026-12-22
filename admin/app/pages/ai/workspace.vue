<script setup lang="ts">
import {
  digestLabels,
  type WorkspaceAction,
  type Workspace,
  type DigestKind,
  type Digest,
} from '~/composables/useAiWorkspace'
import { formatDateTime } from '~/utils/format'
import AdminActionButton from '~/components/ui/actions/AdminActionButton.vue'
const auth = useAuthStore()
const http = useApiClient()
const ask = useConfirmation()
const { setError, setSuccess } = useFlash()
const review = useState<WorkspaceAction | null>('workspace-review:' + auth.user?.id, () => null)
const base = '/ai/v2/workspace'
const data = ref<Workspace>()
const busy = ref(false)
const failed = ref(false)
const canManage = computed(
  () => auth.user?.permissions.includes('ai.manage') && ['OWNER', 'CTO'].includes(auth.user.role),
)
const note = ref('')
const editing = ref('')
const shared = ref(false)
const kind = ref<DigestKind>('sales')
const minute=ref(0)
const threshold=ref(0)
const hour = ref(9)
const weekday = ref<number | null>(1)
const days = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
const result = ref('')
const reportLabel = ref('')
const allowed = computed(() => auth.user?.permissions.includes('ai.use'))
useUnsavedChanges(() => !!note.value.trim())
async function refresh() {
  failed.value = false
  try {
    data.value = await http.get<Workspace>(base)
    if (!data.value.allowed.includes(kind.value)) kind.value = data.value.allowed[0] ?? 'sales'
  } catch (e) {
    failed.value = true
    setError(e)
  }
}
onMounted(async () => {
  if (!allowed.value) return
  await refresh()
  const draft = review.value
  if (!draft || !data.value) return
  review.value = null
  if (draft.action === 'memory') note.value = draft.body
  else if (data.value.allowed.includes(draft.report)) {
    kind.value = draft.report
    weekday.value = draft.weekday
    hour.value = draft.hour
    minute.value=draft.minute
    threshold.value=draft.threshold
  } else setError('This report is unavailable with your permissions.')
})
function reset() {
  editing.value = ''
  note.value = ''
  shared.value = false
}
async function run(action: () => Promise<unknown>, message: string) {
  if (busy.value) return
  busy.value = true
  try {
    await action()
    if (message) {
      setSuccess(message)
      await refresh()
    }
  } catch (e) {
    setError(e)
  } finally {
    busy.value = false
  }
}
function saveNote() {
  const url = base + (shared.value ? '/business' : '/notes')
  return run(async () => {
    if (editing.value) await http.patch(url + '/' + editing.value, { body: note.value.trim() })
    else await http.post(url, { body: note.value.trim() })
    reset()
  }, 'Memory saved')
}
async function remove(item: Workspace['notes'][number]) {
  if (await ask('Delete this saved note?', 'Delete'))
    await run(async () => {
      await http.delete(base + (item.shared ? '/business/' : '/notes/') + item.id)
      if (editing.value === item.id) reset()
    }, 'Memory deleted')
}
async function removeSchedule(item:Digest){
  if(await ask('Delete this schedule and its report history?', 'Delete')){
    await run(()=>http.delete(base+'/schedule/'+item.kind),'Schedule deleted')
  }
}
function schedule(item?: Digest) {
  const payload = item
    ? { kind: item.kind, minute:item.minute,threshold:item.threshold,hour: item.hour, weekday: item.weekday, enabled: !item.enabled }
    : { kind: kind.value, minute:minute.value,threshold:threshold.value,hour: hour.value, weekday: weekday.value, enabled: true }
  return run(() => http.post(base + '/schedule', payload), 'Schedule updated')
}
function preview() {
  const key = kind.value
  return run(async () => {
    const res = await http.get<{ report: string }>(base + '/report/' + key)
    result.value = res.report
    reportLabel.value = digestLabels[key]
  }, '')
}
</script>
<template>
  <div class="ai-tools">
    <AdminPageHeader title="Memory &amp; reports"
      ><template #breadcrumb><NuxtLink to="/ai">← Kaufbund AI</NuxtLink></template></AdminPageHeader
    >
    <p v-if="!allowed">AI access is unavailable.</p>
    <button v-else-if="failed" class="btn btn-outline-secondary" @click="refresh">Retry</button>
    <AdminContentSkeleton v-else-if="!data" label="Loading workspace" :rows="4" />
    <div v-else class="workspace-columns">
      <DetailCard>
        <h2>Memory</h2>
        <p>
          Attach notes to a message from the AI panel. Keep passwords and private contact details out of
          notes.
        </p>
        <form @submit.prevent="saveNote">
          <textarea
            v-model="note"
            class="form-control"
            rows="3"
            maxlength="500"
            required
            placeholder="A preference or business convention"
            aria-label="Memory note"
          />
          <label v-if="canManage"
            ><input v-model="shared" type="checkbox" :disabled="!!editing" /> Share with all AI users</label
          >
          <div class="d-flex gap-2">
            <AdminActionButton v-if="editing" @click="reset">Cancel</AdminActionButton>
            <AdminActionButton type="submit" variant="primary" :disabled="busy || !note.trim()">{{
              editing ? 'Save changes' : 'Save note'
            }}</AdminActionButton>
          </div>
        </form>
        <article v-for="n in data.notes" :key="n.id">
          <small>{{ n.shared ? 'Business' : 'Personal' }}</small>
          <div>{{ n.body }}</div>
          <div v-if="!n.shared || canManage" class="d-flex gap-2">
            <button
              type="button"
              class="btn btn-sm btn-outline-secondary"
              :disabled="busy || !!note"
              @click="editing = n.id; note = n.body; shared = n.shared"
            >
              Edit
            </button>
            <button
              type="button"
              class="btn btn-sm btn-outline-secondary"
              :disabled="busy"
              @click="remove(n)"
            >
              Delete
            </button>
          </div>
        </article>
      </DetailCard>
      <DetailCard>
        <h2>Automations</h2>
        <p v-if="!data.allowed.length">No reports available with your permissions.</p>
        <template v-else>
          <p>
            Scheduled reports appear here and in the AI panel. These calculations use CRM data without model
            calls. One schedule per report.
          </p>
          <form @submit.prevent="schedule()">
            <label
              >Report<select v-model="kind" class="form-select">
                <option v-for="k in data.allowed" :key="k" :value="k">{{ digestLabels[k] }}</option>
              </select></label
            >
            <div class="d-flex gap-2 flex-wrap">
              <label
                >Repeat<select v-model="weekday" class="form-select">
                  <option :value="null">Daily</option>
                  <option v-for="(d, i) in days" :key="d" :value="i">{{ d }}</option>
                </select></label
              >
              <label
                >Hour (UTC)<select v-model="hour" class="form-select">
                  <option v-for="n in 24" :key="n" :value="n - 1">
                    {{ String(n - 1).padStart(2, '0') }}
                  </option>
                </select></label
              >
              <label>Minute<input required type="number" min="0" max="59" class="form-control" v-model.number="minute" /></label>
              <label>Minimum count<input required type="number" min="0" max="1000000" class="form-control" v-model.number="threshold" /></label>
            </div>
            <small>Zero always publishes. Stock counts include out-of-stock and at-risk products.</small>
            <div class="d-flex gap-2 flex-wrap">
              <AdminActionButton :disabled="busy" @click="preview">Run now</AdminActionButton>
              <AdminActionButton :disabled="busy" variant="primary" type="submit"
                >Save schedule</AdminActionButton
              >
            </div>
          </form>
          <p v-if="result" role="status">{{ reportLabel }} · {{ result }}</p>
          <article v-for="d in data.digests" :key="d.kind">
            <strong>{{ digestLabels[d.kind] }}</strong>
            <small>{{d.weekday===null?'Daily':days[d.weekday]}} · {{String(d.hour).padStart(2,'0')}}:{{String(d.minute).padStart(2,'0')}} UTC · Minimum {{d.threshold}}</small>
            <small>{{ d.enabled ? 'Next run · ' + formatDateTime(d.nextAt) : 'Paused' }}</small>
            <div class="d-flex gap-2">
              <button
                type="button"
                class="btn btn-sm btn-outline-secondary"
                @click="kind = d.kind; hour = d.hour; minute=d.minute; threshold=d.threshold; weekday = d.weekday"
              >
                Edit
              </button>
              <button
                type="button"
                class="btn btn-sm btn-outline-secondary"
                :disabled="busy"
                @click="schedule(d)"
              >
                {{ d.enabled ? 'Pause' : 'Resume' }}
              </button>
              <button type="button" class="btn btn-sm btn-outline-secondary" :disabled="busy" @click="removeSchedule(d)">Delete schedule</button>
            </div>
            <details v-if="d.history.length">
              <summary>Recent reports</summary>
              <p v-for="entry in d.history" :key="entry.at">
                {{ formatDateTime(entry.at) }} · {{ entry.report }}
              </p>
            </details>
          </article>
        </template>
      </DetailCard>
    </div>
  </div>
</template>
<style scoped>
.workspace-columns {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 390px), 1fr));
  gap: 16px;
  align-items: start;
}
form,
article {
  display: grid;
  gap: 12px;
}
article {
  border-top: 1px solid var(--border);
  padding-top: 16px;
  margin-top: 16px;
}
p,
small,
a {
  color: var(--text-secondary);
}
label {
  font-weight: 500;
}
select {
  margin-top: 5px;
}
</style>
