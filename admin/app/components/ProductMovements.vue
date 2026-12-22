<script setup lang="ts">
import { formatDateTime } from "~/utils/format";
import type { InventoryMovement } from "~/utils/api/types";
const props = defineProps<{ id: string }>();
const api = useApi();
const { setError } = useFlash();
const rows = ref<InventoryMovement[]>([]);
const page = ref(1);
const pages = ref(1);
const busy = ref(false);
async function load(next: number) {
  busy.value = true;
  try {
    const result = await api.inventory.movements(props.id, {
      page: next,
      limit: 10,
    });
    rows.value = result.data;
    page.value = next;
    pages.value = result.meta.totalPages;
  } catch (error) {
    setError(error);
  } finally {
    busy.value = false;
  }
}
onMounted(() => load(1));
</script>
<template>
  <section class="card p-3 my-3">
    <h2 class="h6">Stock movements</h2>
    <AdminContentSkeleton
      v-if="busy"
      label="Loading stock movements"
      :rows="2"
    />
    <p v-else-if="!rows.length">No stock movements yet.</p>
    <div
      v-for="row in rows"
      v-else
      :key="row.id"
      class="d-flex flex-wrap gap-3 py-2 border-top"
    >
      <time>{{ formatDateTime(row.createdAt) }}</time
      ><strong>{{ row.quantityBefore }} → {{ row.quantityAfter }}</strong
      >{{ row.reason }}
    </div>
    <div v-if="pages > 1" class="d-flex gap-2">
      <button
        type="button"
        class="btn btn-outline-secondary"
        :disabled="busy || page === 1"
        @click="load(page - 1)"
      >
        Previous
      </button>
      <button
        type="button"
        class="btn btn-outline-secondary"
        :disabled="busy || page === pages"
        @click="load(page + 1)"
      >
        Next
      </button>
    </div>
  </section>
</template>
