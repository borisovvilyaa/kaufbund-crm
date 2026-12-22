<template>
  <div class="staff-auth">
    <main class="staff-auth__main"><slot /></main>
    <footer>© Kaufbund {{ new Date().getFullYear() }}</footer>
  </div>
</template>

<style scoped>

.staff-auth {
  color-scheme: light;
  --auth-error: #b42318;
  --auth-error-bg: #fef3f2;
  --auth-error-border: #fecaca;
  --auth-hover: var(--border-strong);
  display: flex;
  flex-direction: column;
  min-height: 100vh;
  min-height: 100dvh;
  font-family: var(--font-ui);
  background: var(--canvas);
  color: var(--charcoal);
}
.staff-auth__main {
  display: flex;
  flex: 1;
  align-items: center;
  justify-content: center;
  padding: 32px 24px;
}
footer {
  padding: 0 24px max(20px, env(safe-area-inset-bottom));
  color: var(--text-secondary);
  font-size: 12px;
  line-height: 16px;
  text-align: center;
}
@media (max-width: 600px), (pointer: coarse) and (max-height: 500px) {
  .staff-auth__main {
    padding-block: max(16px, env(safe-area-inset-top)) 24px;
    padding-inline: max(24px, env(safe-area-inset-left)) max(24px, env(safe-area-inset-right));
  }
}
</style>
