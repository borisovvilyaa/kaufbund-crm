<script setup lang="ts">
withDefaults(defineProps<{
  variant?: 'dashboard' | 'product-editor' | 'detail' | 'form' | 'permissions' | 'settings'
}>(), {
  variant: 'detail',
})
</script>

<template>
  <div class="admin-skeleton" :class="`admin-skeleton-${variant}`" aria-busy="true" aria-label="Loading page content">
    <template v-if="variant === 'dashboard'">
      <div class="skeleton-stats-grid">
        <div v-for="item in 4" :key="item" class="skeleton-stat-card">
          <span class="skeleton-shape skeleton-icon-block" />
          <span class="skeleton-shape skeleton-line skeleton-line-short" />
          <span class="skeleton-shape skeleton-number" />
          <span class="skeleton-shape skeleton-line skeleton-line-medium" />
        </div>
      </div>
    </template>

    <template v-else-if="variant === 'product-editor'">
      <div class="skeleton-media-panel">
        <span class="skeleton-shape skeleton-icon-block" /><div><span class="skeleton-shape skeleton-line skeleton-line-short" /><span class="skeleton-shape skeleton-line skeleton-line-medium" /></div>
        <span class="skeleton-shape skeleton-upload-area" />
      </div>
      <div class="skeleton-editor-grid">
        <div class="skeleton-panel skeleton-panel-large">
          <div class="skeleton-panel-heading"><span class="skeleton-shape skeleton-icon-block" /><div><span class="skeleton-shape skeleton-line skeleton-line-short" /><span class="skeleton-shape skeleton-line skeleton-line-medium" /></div></div>
          <span class="skeleton-shape skeleton-field skeleton-field-wide" /><span class="skeleton-shape skeleton-description" /><div class="skeleton-two-fields"><span class="skeleton-shape skeleton-field" /><span class="skeleton-shape skeleton-field" /></div>
        </div>
        <div class="skeleton-side-panels"><div v-for="panel in 2" :key="panel" class="skeleton-panel"><div class="skeleton-panel-heading"><span class="skeleton-shape skeleton-icon-block" /><div><span class="skeleton-shape skeleton-line skeleton-line-short" /><span class="skeleton-shape skeleton-line skeleton-line-medium" /></div></div><span v-for="field in 3" :key="field" class="skeleton-shape skeleton-field" /></div></div>
      </div>
    </template>

    <template v-else-if="variant === 'permissions'">
      <span class="skeleton-shape skeleton-field skeleton-role-field" />
      <div class="skeleton-panel skeleton-permission-panel"><div class="skeleton-permission-grid"><div v-for="item in 9" :key="item"><span class="skeleton-shape skeleton-checkbox" /><span class="skeleton-shape skeleton-line skeleton-line-medium" /><span class="skeleton-shape skeleton-line skeleton-line-long" /></div></div><span class="skeleton-shape skeleton-button" /></div>
    </template>

    <template v-else-if="variant === 'settings'">
      <div class="skeleton-settings-cards"><div v-for="item in 3" :key="item" class="skeleton-panel"><span class="skeleton-shape skeleton-line skeleton-line-short" /><span class="skeleton-shape skeleton-number" /></div></div>
      <div class="skeleton-panel"><div class="skeleton-panel-heading"><span class="skeleton-shape skeleton-line skeleton-line-short" /></div><div class="skeleton-settings-form"><span v-for="item in 3" :key="item" class="skeleton-shape skeleton-field" /></div></div>
      <div class="skeleton-panel skeleton-table-panel"><span v-for="item in 5" :key="item" class="skeleton-shape skeleton-table-line" /></div>
    </template>

    <template v-else-if="variant === 'form'">
      <div class="skeleton-panel skeleton-form-panel">
        <div class="skeleton-panel-heading"><span class="skeleton-shape skeleton-icon-block" /><div><span class="skeleton-shape skeleton-line skeleton-line-short" /><span class="skeleton-shape skeleton-line skeleton-line-medium" /></div></div>
        <div class="skeleton-form-grid"><span v-for="item in 6" :key="item" class="skeleton-shape skeleton-field" /><span class="skeleton-shape skeleton-field skeleton-field-wide" /><span class="skeleton-shape skeleton-description skeleton-field-wide" /></div>
        <div class="skeleton-form-actions"><span class="skeleton-shape skeleton-button" /><span class="skeleton-shape skeleton-button" /></div>
      </div>
    </template>

    <template v-else>
      <div class="skeleton-panel skeleton-detail-summary"><span v-for="item in 4" :key="item" class="skeleton-shape skeleton-detail-field" /></div>
      <div class="skeleton-panel skeleton-table-panel"><div class="skeleton-panel-heading"><span class="skeleton-shape skeleton-line skeleton-line-short" /></div><span v-for="item in 5" :key="item" class="skeleton-shape skeleton-table-line" /></div>
    </template>
  </div>
</template>
