// @ts-check
import { defineConfig, envField } from 'astro/config'
import tailwindcss from '@tailwindcss/vite'

// https://docs.astro.build/en/reference/configuration-reference/
export default defineConfig({
  // Único sitio del repositorio donde aparece el dominio (ADR-003). Dirección temporal del VPS, con
  // noindex en el servidor, hasta tener el dominio definitivo.
  site: 'https://susurros.189-105-35-123.sslip.io',
  output: 'static',
  env: {
    // Analítica (ADR-009): públicos, no secretos. Provisionales hasta tener Umami en el VPS.
    schema: {
      PUBLIC_ANALYTICS_ENDPOINT: envField.string({
        context: 'client',
        access: 'public',
        optional: true,
        default: 'https://umami.invalid/api/send',
      }),
      PUBLIC_ANALYTICS_WEBSITE_ID: envField.string({
        context: 'client',
        access: 'public',
        optional: true,
        default: '00000000-0000-0000-0000-000000000000',
      }),
    },
  },
  vite: {
    plugins: [tailwindcss()],
  },
})
