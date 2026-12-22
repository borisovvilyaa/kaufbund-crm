<script setup lang="ts">
const open = defineModel<boolean>({ default: false })

const auth = useAuthStore()

async function logout() {
  open.value = false
  try {
    await auth.logout()
  } finally {
    navigateTo('/login')
  }
}
</script>

<template>
  <div class="admin-account">
    <button
      type="button"
      class="topbar-avatar"
      :aria-expanded="open"
      aria-haspopup="menu"
      :title="auth.displayName || 'Account'"
      @click="open = !open"
    >
      {{ (auth.displayName || 'S').charAt(0).toUpperCase() }}
    </button>
    <Transition name="fade-slide">
      <div v-if="open" class="admin-account-menu admin-popover" role="menu">
        <p class="mb-1 fw-semibold">{{ auth.displayName || 'Staff' }}</p>
        <p class="text-secondary small mb-2">{{ auth.user?.email || 'Account' }}</p>
        <NuxtLink to="/settings" class="dropdown-item" role="menuitem" @click="open = false">Settings</NuxtLink>
        <button type="button" class="dropdown-item text-danger" role="menuitem" @click="logout">Sign out</button>
      </div>
    </Transition>
  </div>
</template>
