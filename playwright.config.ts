import { defineConfig, devices } from '@playwright/test'

// Puerto propio de las e2e: el 4321 es el de `astro dev` y puede estar ocupado por él.
const port = 4390
const mobile = { ...devices['Desktop Chrome'], viewport: { width: 390, height: 844 } }
const desktop = { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } }

// e2e sobre el sitio compilado: `pnpm preview` sirve dist/, así que antes hay que compilar.
// Todo corre a 390 y 1440 px con JavaScript; las pruebas marcadas @no-js corren además sin él.
export default defineConfig({
  testDir: 'tests/e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  // Un cuelgue no puede durar más que esto (en la CI y en local).
  timeout: 30_000,
  globalTimeout: 10 * 60_000,
  reporter: process.env.CI ? [['github'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: `http://localhost:${port}`,
    trace: 'on-first-retry',
  },
  projects: [
    { name: 'mobile', use: mobile },
    { name: 'desktop', use: desktop },
    { name: 'no-js', grep: /@no-js/, use: { ...mobile, javaScriptEnabled: false } },
  ],
  webServer: {
    // --ignore-lock: servidor en primer plano. Sin él, Astro 7 lo pasa a segundo plano cuando lo
    // lanza un agente de IA; Playwright cree que ha terminado y el servidor queda huérfano.
    command: `pnpm preview --port ${port} --ignore-lock`,
    url: `http://localhost:${port}`,
    // Nunca reutiliza otro servidor: las pruebas van siempre contra el dist/ recién compilado.
    reuseExistingServer: false,
    timeout: 60_000,
  },
})
