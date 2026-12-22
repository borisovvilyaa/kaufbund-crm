<script setup lang="ts">
import { approvalAction } from './approvalAction';
const props = defineProps<{
  preview: { tool: string; items: Record<string, unknown>[] };
  lookupProduct?: (id: string) => Promise<{ name: string; sku: string }>;
  pending: boolean;
}>();
import { computed, ref, watchEffect } from 'vue';
const catalog = ref<Record<string, { name: string; sku: string }>>({});
// Older proposals contain only the stable product ID. Resolve it through the employee's catalog access.
watchEffect(async (onCleanup) => {
  let active = true;
  onCleanup(() => {
    active = false;
  });
  catalog.value = {};
  const lookup = props.lookupProduct;
  if (!props.pending || !lookup) return;
  const ids = new Set(
    props.preview.items
      .filter(
        (row) =>
          row.productId &&
          !(
            props.preview.tool === 'crm_delete_products' &&
            row.name &&
            row.sku
          ),
      )
      .map((row) => String(row.productId)),
  );
  await Promise.all(
    [...ids]
      .filter((id) => /^[0-9a-f-]{36}$/i.test(id))
      .map(async (id) => {
        try {
          const { name, sku } = await lookup(id);
          if (active) catalog.value[id] = { name, sku };
        } catch {
          /* The proposal retains its original ID when the catalog entry is unavailable. */
        }
      }),
  );
});
const fields: Record<string, string> = {
  productId: 'Product ID',
  orderId: 'Order ID',
  clientId: 'Customer ID',
  brandId: 'Brand ID',
  categoryId: 'Category ID',
  imageId: 'Image ID',
  quantityChange: 'Stock change',
  initialQuantity: 'Opening stock',
  inventoryQuantity: 'New stock',
  reason: 'Reason',
  isActive: 'Active',
  description: 'Description',
  roleName: 'Role',
  userId: 'Employee ID',
  key: 'Setting',
  value: 'New value',
  clearFields: 'Clear fields',
  ids: 'Image order',
  permissionCodes: 'Permissions',
  firstName: 'First name',
  lastName: 'Last name',
  name: 'Name',
  sku: 'SKU',
  companyName: 'Company',
  totalAmount: 'Total',
  lineCount: 'Lines',
  orderNumber: 'Order',
  quantity: 'Quantity',
  status: 'Status',
  currency: 'Currency',
  retailPrice: 'Retail price',
  businessPrice: 'Business price',
  internalNotes: 'Internal note',
  note: 'Note',
  notes: 'Notes',
  paymentTerms: 'Payment terms',
  requestedDeliveryDate: 'Requested delivery',
  customerPoNumber: 'Purchase order',
};
const statuses: Record<string, string> = {
  DRAFT: 'Draft',
  CONFIRMED: 'Confirmed',
  COMPLETED: 'Completed',
  CANCELLED: 'Cancelled',
};
const title = computed(() => approvalAction(props.preview.tool));
const deleting = computed(() =>
  /^crm_(delete|remove)_/.test(props.preview.tool),
);
const adding = computed(() => props.preview.tool.startsWith('crm_create_'));
const consequences: Record<string, string> = {
  crm_delete_products:
    'This permanently removes the selected products from the catalog. Existing orders are kept.',
  crm_delete_clients:
    'This permanently removes the selected customers without orders.',
  crm_delete_orders: 'This permanently removes the selected eligible orders.',
  crm_delete_brands:
    'This removes the selected brands if no products use them.',
  crm_delete_categories: 'This removes the selected empty categories.',
};
const record = (value: unknown) =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
const entries = (row: Record<string, unknown>) =>
  Object.entries(row).filter(
    ([key, value]) =>
      value != null &&
      (['number', 'string', 'boolean'].includes(typeof value) ||
        (Array.isArray(value) &&
          value.every((item) => typeof item === 'string'))),
  );
function money(value: unknown, currency: unknown) {
  if (
    typeof currency !== 'string' ||
    value == null ||
    !Number.isFinite(Number(value))
  )
    return '—';
  try {
    return new Intl.NumberFormat('en', { style: 'currency', currency }).format(
      Number(value),
    );
  } catch {
    return '—';
  }
}
function lines(state: Record<string, unknown> | null) {
  return Array.isArray(state?.lines)
    ? state.lines.map(record).filter((row) => row !== null)
    : [];
}
function status(value: unknown) {
  return statuses[String(value)] ?? '—';
}
</script>

<template>
  <section class="approval-preview" :class="{ destructive: deleting }">
    <header class="action-heading">
      <i
        class="bi"
        :class="deleting ? 'bi-trash3' : adding ? 'bi-plus-lg' : 'bi-pencil'"
        aria-hidden="true"
      />
      <div>
        <small>{{
          pending ? 'Awaiting confirmation' : 'Requested action'
        }}</small>
        <h3>{{ title }}</h3>
      </div>
      <span>{{ 'Items' }} · {{ preview.items.length }}</span>
    </header>
    <p v-if="pending && consequences[preview.tool]" class="product-delete-note">
      {{ consequences[preview.tool]! }}
    </p>
    <template v-if="preview.tool === 'crm_delete_products'">
      <ul class="product-delete-list">
        <li v-for="(row, index) in preview.items" :key="index">
          <strong>{{
            row.name || catalog[String(row.productId)]?.name || 'Product'
          }}</strong>
          <span v-if="row.sku || catalog[String(row.productId)]"
            >{{ fields.sku! }}:
            {{ row.sku || catalog[String(row.productId)]?.sku }}</span
          >
          <span v-else-if="row.productId"
            >{{ 'Product ID' }}: {{ row.productId }}</span
          >
          <span v-else-if="!row.name">{{ 'Product details unavailable' }}</span>
        </li>
      </ul>
    </template>
    <template v-else>
      <div
        v-for="(row, index) in preview.items"
        :key="index"
        class="approval-record"
      >
        <template v-if="record(row.before) && record(row.after)">
          <h4>{{ row.orderNumber }}</h4>
          <div class="approval-comparison">
            <div v-for="side in ['before', 'after'] as const" :key="side">
              <strong>{{ side === 'before' ? 'Before' : 'After' }}</strong>
              <p>
                {{ record(row[side])?.customer }} ·
                {{ status(record(row[side])?.status) }}
              </p>
              <ul>
                <li
                  v-for="(line, lineIndex) in lines(record(row[side]))"
                  :key="lineIndex"
                >
                  {{ line.name }} × {{ line.quantity }} ·
                  {{ money(line.total, row.currency) }}
                </li>
              </ul>
              <p>
                <strong
                  >{{ 'Total' }}
                  {{ money(record(row[side])?.total, row.currency) }}</strong
                >
              </p>
              <p
                v-if="
                  record(row[side]) && 'internalNotes' in record(row[side])!
                "
              >
                {{ fields.internalNotes! }} ·
                {{ record(row[side])?.internalNotes || '—' }}
              </p>
            </div>
          </div>
        </template>
        <template v-else>
          <h4 v-if="catalog[String(row.productId)]">
            {{ catalog[String(row.productId)]?.name }} ·
            {{ catalog[String(row.productId)]?.sku }}
          </h4>
          <dl v-if="entries(row).length">
            <template v-for="[key, value] in entries(row)" :key="key">
              <dt>{{ fields[key] ? fields[key]! : key }}</dt>
              <dd>
                {{
                  key === 'status'
                    ? status(value)
                    : key === 'totalAmount'
                      ? money(value, row.currency)
                      : typeof value === 'boolean'
                        ? value
                          ? 'Yes'
                          : 'No'
                        : Array.isArray(value)
                          ? value.join(', ')
                          : value
                }}
              </dd>
            </template>
          </dl>
          <ul v-if="Array.isArray(row.items)">
            <li v-for="line in row.items" :key="String(line.productId)">
              {{ fields.productId! }}: {{ line.productId }} ×
              {{ line.quantity }}
            </li>
          </ul>
          <p v-else-if="!entries(row).length">{{ 'Details unavailable' }}</p>
        </template>
      </div>
    </template>
  </section>
</template>

<style scoped>
.approval-preview {
  width: 100%;
  min-width: 0;
  --action-color: var(--admin-ink);
}
.destructive {
  --action-color: var(--admin-ink);
}
.action-heading {
  display: flex;
  align-items: center;
  gap: 0.75rem;
}
.action-heading i {
  display: grid;
  place-items: center;
  color: var(--action-color);
  border: 1px solid var(--admin-border);
  background: var(--admin-surface-soft);
  border-radius: 10px;
  width: 2.45rem;
  height: 2.45rem;
  flex-shrink: 0;
}
.action-heading small {
  font-size: 0.73rem;
  color: #60655e;
}
.action-heading h3 {
  margin: 0.1rem 0 0;
  font-size: 1rem;
  line-height: 1.25;
}
.action-heading > span {
  margin-left: auto;
  font-size: 0.77rem;
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
}
.approval-record {
  border-top: 1px solid var(--admin-border, #deded9);
  padding-top: 0.5rem;
}
.approval-record dd {
  min-width: 0;
}

.product-delete-note {
  margin: 0.35rem 0 0.65rem;
}
.product-delete-list {
  margin: 0;
  padding: 0;
  list-style: none;
}
.product-delete-list li {
  display: flex;
  flex-wrap: wrap;
  gap: 0.15rem 0.65rem;
  padding: 0.4rem 0;
  border-top: 1px solid #e1e6e2;
  overflow-wrap: anywhere;
}
.product-delete-list span {
  color: #48534b;
}
.approval-record {
  margin-top: 0.5rem;
}
.approval-record h4 {
  font-size: 0.95rem;
}
.approval-comparison {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(12rem, 1fr));
  gap: 0.75rem;
}
.approval-comparison > div {
  background: #fff;
  padding: 0.65rem;
  border: 1px solid #e1e6e2;
  border-radius: 0.4rem;
}
.approval-record dl {
  display: grid;
  grid-template-columns: minmax(6rem, 38%) minmax(0, 1fr);
  gap: 0.25rem 0.75rem;
}
.approval-record dd,
.approval-record p {
  margin: 0.25rem 0;
  overflow-wrap: anywhere;
}
.approval-record ul {
  margin: 0.25rem 0;
  padding-left: 1.15rem;
}
</style>
