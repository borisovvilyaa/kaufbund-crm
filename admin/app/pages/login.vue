<script setup lang="ts">
import AdminActionButton from '~/components/ui/actions/AdminActionButton.vue'
import { ApiError } from '~/composables/useApiClient'

definePageMeta({ layout: 'auth' })
const config = useRuntimeConfig()
useHead({
  title: `Sign in · ${config.public.appName}`,
  meta: [{ name: 'viewport', content: 'width=device-width, initial-scale=1, interactive-widget=resizes-content' }],
})

const auth = useAuthStore()
const expired = useState('staff-session-expired', () => false)
const email = ref<HTMLInputElement>()
const password = ref<HTMLInputElement>()
const passwordVisible = ref(false)
const loading = ref(false)
const ready = ref(false)
const alert = ref('')
const errors = reactive({ email: '', password: '' })
type Field = keyof typeof errors

onMounted(() => {
  if (expired.value) {
    alert.value = 'Your session has expired. Please sign in again.'
    expired.value = false
  }
  ready.value = true
})

// Read the controls directly so password managers and pre-hydration input work
// even when the browser doesn't emit an input event.
function validate(field: Field) {
  if (field === 'password') {
    errors.password = password.value?.value ? '' : 'Password is required.'
    return
  }
  const input = email.value!
  const value = input.value.trim()
  const [local = '', domain = ''] = value.split('@')
  const valid = input.validity.valid && value.length <= 254 && local.length <= 64 &&
    !local.startsWith('.') && !local.endsWith('.') && !local.includes('..') &&
    /\.(?:[a-z]{2,}|xn--[a-z0-9-]+)$/i.test(domain)
  errors.email = !value ? 'Email is required.' : valid ? '' : 'Enter a valid email address.'
}

function edited(field: Field) {
  alert.value = ''
  if (errors[field]) validate(field)
}

function reportFailure(error: unknown) {
  if (error instanceof ApiError) {
    if (error.body?.code === 'NETWORK_ERROR' || error.statusCode === 408) {
      return 'Unable to connect. Check your internet connection and try again.'
    }
    if (error.statusCode === 401 || error.statusCode === 403) return 'Invalid email or password.'
    if (error.statusCode === 429) return 'Too many sign-in attempts. Please try again later.'
    if ([502, 503, 504].includes(error.statusCode)) {
      return 'Sign-in is temporarily unavailable. Please try again later.'
    }
    if (error.statusCode === 400 && error.body?.code === 'VALIDATION_ERROR') {
      if (error.body.fieldErrors?.email) {
        errors.email = 'Enter a valid email address.'
        void nextTick(() => email.value?.focus())
        return ''
      }
      return 'Invalid email or password.'
    }
  }
  return 'Something went wrong. Please try again.'
}

async function submit() {
  if (!ready.value || loading.value) return
  alert.value = ''
  validate('email')
  validate('password')
  if (errors.email || errors.password) {
    const first = errors.email ? email : password
    await nextTick()
    first.value?.focus()
    return
  }
  loading.value = true
  try {
    await auth.login({ email: email.value!.value.trim(), password: password.value!.value })
    await navigateTo('/')
  } catch (error) {
    alert.value = reportFailure(error)
  } finally {
    loading.value = false
  }
}
</script>

<template>
  <section class="staff-signin">
    <KaufbundBrand class="staff-signin__brand" />
    <form id="staff-signin-form" method="post" action="/login" novalidate
      aria-label="Sign in" :aria-busy="loading || undefined" @submit.prevent="submit">
      <div v-if="alert" class="staff-signin__error" role="alert">
        <i class="bi bi-exclamation-circle" aria-hidden="true" />
        <span>{{ alert }}</span>
      </div>
      <div class="staff-signin__field">
        <label for="email">Email</label>
        <input id="email" ref="email" name="email" type="email" class="form-control" required
          placeholder="you@company.com" autocomplete="username" inputmode="email" autocapitalize="none"
          :spellcheck="false" :disabled="loading" :aria-invalid="!!errors.email"
          :aria-describedby="errors.email ? 'email-error' : undefined"
          @blur="validate('email')" @input="edited('email')">
        <p v-if="errors.email" id="email-error" class="field-error" aria-live="polite">{{ errors.email }}</p>
      </div>
      <div class="staff-signin__field">
        <label for="password">Password</label>
        <div class="staff-signin__password">
          <input id="password" ref="password" name="password" :type="passwordVisible ? 'text' : 'password'"
            class="form-control" required autocomplete="current-password" placeholder="Enter your password"
            :disabled="loading" :aria-invalid="!!errors.password" :spellcheck="false" autocapitalize="none"
            :aria-describedby="errors.password ? 'password-error' : undefined"
            @blur="validate('password')" @input="edited('password')">
          <button type="button" class="staff-signin__toggle" :disabled="!ready || loading"
            :aria-label="passwordVisible ? 'Hide password' : 'Show password'"
            :aria-pressed="passwordVisible" aria-controls="password" @click="passwordVisible = !passwordVisible">
            <i class="bi" :class="passwordVisible ? 'bi-eye-slash' : 'bi-eye'" aria-hidden="true" />
          </button>
        </div>
        <p v-if="errors.password" id="password-error" class="field-error" aria-live="polite">{{ errors.password }}</p>
      </div>
      <AdminActionButton variant="primary" type="submit" :disabled="!ready" :loading="loading" loading-label="Signing in…">Sign in</AdminActionButton>
    </form>
    <p class="staff-signin__access">Need access? Contact your administrator.</p>
  </section>
</template>

<style scoped>
.staff-signin { --control-height:44px; width:100%; max-width:360px; min-width:0; text-align:center; }
.staff-signin__brand { width:fit-content; margin:0 auto 40px; }
.staff-signin__brand :deep(.brand-mark) { display:none; }
.staff-signin__brand :deep(.brand-copy img) { width:156px; height:auto; }
form { text-align:left; }
.staff-signin__field { min-height:calc(var(--control-height) + 48px); }
.staff-signin__field:last-of-type { min-height:calc(var(--control-height) + 52px); }
.staff-signin label { display:block; font-size:14px; font-weight:500; line-height:20px; margin:0 0 8px; }
.staff-signin .form-control {
  width:100%; height:var(--control-height); padding:0 12px; border:1px solid var(--border);
  border-radius:var(--radius-control); background:var(--surface); color:var(--charcoal);
  font-family:inherit; font-size:14px; font-weight:400; line-height:20px; box-shadow:none;
}
.staff-signin input::placeholder { color:var(--text-muted); opacity:1; }
.staff-signin .form-control:where(:hover:not(:disabled,:focus)) { border-color:var(--auth-hover); }
.staff-signin input:focus { border-color:var(--electric-blue); outline:2px solid var(--electric-blue); outline-offset:2px; }
.staff-signin input[aria-invalid=true] { border-color:var(--error); }
.staff-signin input:disabled { opacity:.65; cursor:wait; }
.staff-signin input:autofill { -webkit-text-fill-color:var(--charcoal); caret-color:var(--charcoal); }
.staff-signin__password { position:relative; }
.staff-signin__password input.form-control { padding-right:48px; }
.staff-signin__toggle {
  display:grid; place-items:center; position:absolute; top:0; right:0; width:var(--control-height); height:var(--control-height);
  padding:0; border:0; border-radius:var(--radius-control); background:transparent;
  color:var(--text-secondary); font-size:17px; line-height:1;
}
.staff-signin__toggle:hover { color:var(--charcoal); }
.staff-signin__toggle:focus-visible { outline:2px solid var(--electric-blue); outline-offset:-4px; }
.staff-signin .kaufbund-action { width:100%; height:var(--control-height); font-family:inherit; }
.field-error { margin:6px 0 0; padding-bottom:10px; color:var(--error); font-size:12px; font-weight:400; line-height:16px; }
.staff-signin__error {
  display:flex; align-items:flex-start; gap:8px; width:100%; margin-bottom:20px;
  padding:12px; background:var(--auth-error-bg); border:1px solid var(--auth-error-border);
  border-radius:var(--radius-control); color:var(--auth-error); font-size:13px; line-height:18px;
}
.staff-signin__error i { flex:none; font-size:16px; }
.staff-signin__access { margin:20px 0 0; color:var(--text-secondary); font-size:12px; line-height:18px; }
@media (max-width: 600px), (pointer: coarse) and (max-height: 500px) {
  .staff-signin { --control-height:48px; }
  .staff-signin__brand { margin-bottom:clamp(24px, 5svh, 40px); }
  .staff-signin .form-control { font-size:16px; scroll-margin-block:36px 100px; }
  .staff-signin__toggle { font-size:19px; }
  .staff-signin .kaufbund-action { font-size:16px; scroll-margin-block:16px; }
  .staff-signin__access { font-size:13px; line-height:20px; text-wrap:balance; }
}
</style>
