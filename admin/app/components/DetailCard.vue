<template>
  <section class="detail-card"><slot /></section>
</template>
<style>
.detail-card {
  min-width: 0;
  background: var(--surface);
  border-radius: 16px;
  padding: 20px 24px;
  font-size: 14px;
  overflow-wrap: anywhere;
}
.detail-card h2 {
  font-size: 18px;
  font-weight: 500;
  line-height: 1.35;
  letter-spacing: -0.025em;
  margin: 0 0 16px;
}
.detail-card > header,
.detail-card .record-line {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}
.detail-card > header {
  margin-bottom: 16px;
  flex-wrap: wrap;
}
.detail-card > header h2 {
  margin: 0;
}
.detail-card small,
.detail-card time {
  color: var(--text-secondary);
  font-size: 13px;
  font-weight: 400;
  letter-spacing: normal;
}
.detail-card h2 small {
  margin-left: 6px;
}
.detail-card .record-line {
  font-variant-numeric: tabular-nums;
  padding: 13px 0;
  border-top: 1px solid var(--border);
}
.detail-card .record-line:last-child {
  padding-bottom: 4px;
}
.detail-card .record-line small {
  display: block;
  margin-top: 3px;
}
.detail-card .record-line button,
.detail-card .record-line strong {
  flex-shrink: 0;
  white-space: nowrap;
  font-weight: 500;
}

@media(max-width:700px) { .detail-card { padding:16px } }
</style>
