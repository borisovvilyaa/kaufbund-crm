// https://nuxt.com/docs/api/configuration/nuxt-config
export default defineNuxtConfig({
  compatibilityDate: '2025-07-15',
  devtools: { enabled: true },

  modules: ['@pinia/nuxt'],

  css: [
    'bootstrap/dist/css/bootstrap.min.css',
    'bootstrap-icons/font/bootstrap-icons.css',
    '~/assets/css/admin.css',
    '~/assets/css/premium-admin.css',
    '~/assets/css/orders-b2b.css',
    '~/assets/css/data-table.css',
    '~/assets/css/ai-workspace.css',
    '~/assets/css/dashboard.css',
    '~/assets/css/mks-design-system.css',
  ],

  app: {
    head: {
      htmlAttrs: { lang: 'en' },
      title: 'Kaufbund',
      link: [
        { rel: 'icon', type: 'image/x-icon', sizes: '16x16 32x32 48x48', href: '/favicon.ico?v=kaufbund-5' },
        { rel: 'icon', type: 'image/png', sizes: '16x16', href: '/kaufbund-favicon-16.png' },
        { rel: 'icon', type: 'image/png', sizes: '32x32', href: '/kaufbund-favicon-32.png' },
        { rel: 'icon', type: 'image/png', sizes: '48x48', href: '/kaufbund-favicon-48.png' },
        { rel: 'icon', type: 'image/png', sizes: '192x192', href: '/kaufbund-app-icon-192.png' },
        { rel: 'icon', type: 'image/png', sizes: '512x512', href: '/kaufbund-app-icon-512.png' },
        { rel: 'icon', type: 'image/svg+xml', href: '/favicon.svg?v=kaufbund-5' },
        { rel: 'apple-touch-icon', sizes: '180x180', href: '/apple-touch-icon.png?v=kaufbund-5' },
      ],
      meta: [
        {
          name: 'description',
          content: 'Kaufbund CRM for wholesale teams. Manage repeat orders, track stock and review sales by customer.',
        },
        { name: 'viewport', content: 'width=device-width, initial-scale=1' },
      ],
      script: [
        {
          key: 'admin-theme-boot',
          innerHTML: `(function(){var r=document.documentElement;r.classList.remove('dark');r.dataset.theme='light';r.dataset.bsTheme='light';r.style.colorScheme='light';r.classList.add('sidebar-initializing');try{if(localStorage.getItem('admin.sidebar.pinned')==='1')r.classList.add('sidebar-preexpanded');localStorage.removeItem('admin.theme.preference')}catch(e){}})();`,
          tagPosition: 'head',
        },
      ],
    },
  },

  runtimeConfig: {
    apiInternalBase: '',
    public: {
      apiBase: process.env.NUXT_PUBLIC_API_BASE || 'http://localhost:3000/api',
      appName: 'Kaufbund',
    },
  },

  devServer: {
    port: 3001,
  },

  typescript: {
    strict: true,
    typeCheck: false,
  },
})
