// @ts-check
import { defineConfig, envField } from 'astro/config';
import tailwindcss from '@tailwindcss/vite';

// https://docs.astro.build/en/reference/configuration-reference/
export default defineConfig({
  // Único sitio del repositorio donde aparece el dominio (ADR-003). Provisional hasta el PR-09.
  site: 'https://example.com',
  output: 'static',
  env: {
    // Analítica (ADR-009): datos de despliegue públicos, no secretos. Se pueden sustituir con
    // variables de entorno al compilar. Provisionales hasta que exista la instancia de Umami: un
    // host reservado .invalid y el UUID de ceros.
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
});
