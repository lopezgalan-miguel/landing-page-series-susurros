import { readFileSync } from 'node:fs'
import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'

// Textos de interfaz, para no copiarlos en las pruebas.
export const ui = JSON.parse(
  readFileSync(new URL('../../src/content/ui.json', import.meta.url), 'utf8'),
)

export const books = [
  { slug: 'susurros-de-terror', title: 'Susurros de terror', stories: 10 },
  { slug: 'lamentos-de-terror', title: 'Lamentos de terror', stories: 7 },
]

// Lo justo de src/content/series/serie.yaml para reconocer la portada y el autor.
export const series = {
  tagline: 'El miedo tiene voz.',
  phrase: 'Del miedo que se esconde en lo cotidiano al horror psicológico y sobrenatural.',
  author: 'Mic Llorente',
}

// Lo que toda página tiene que cumplir: un solo h1, cabecera y pie, metadatos, sin
// desplazamiento horizontal y axe sin violaciones serias.
export const expectSoundPage = async (page: Page, path: string) => {
  await expect(page.locator('html')).toHaveAttribute('lang', 'es')
  await expect(page.locator('h1')).toHaveCount(1)
  await expect(page.getByRole('banner')).toBeVisible()
  await expect(page.getByRole('contentinfo')).toBeVisible()
  await expect(page).toHaveTitle(/\S/)
  await expect(page.locator('meta[name="description"]')).toHaveAttribute('content', /\S/)
  const canonical = await page.locator('link[rel="canonical"]').getAttribute('href')
  expect(new URL(canonical ?? '').pathname).toBe(path)

  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  )
  expect(overflow).toBeLessThanOrEqual(0)

  await expectNoSeriousViolations(page)
}

// axe se ejecuta como script en la página: sin JavaScript no puede correr. Solo falla con impacto
// serious o critical.
export const expectNoSeriousViolations = async (page: Page) => {
  if (test.info().project.use.javaScriptEnabled === false) return
  const { violations } = await new AxeBuilder({ page }).analyze()
  const serious = violations.filter((v) => v.impact === 'serious' || v.impact === 'critical')
  expect(serious.map((v) => v.id)).toEqual([])
}

// Registra las peticiones a otros dominios mientras carga la página.
export const foreignRequests = (page: Page): string[] => {
  const foreign: string[] = []
  page.on('request', (request) => {
    if (new URL(request.url()).hostname !== 'localhost') foreign.push(request.url())
  })
  return foreign
}

// Configuración de astro.config.mjs, leída del archivo para no escribir el dominio ni los datos de
// la analítica en las pruebas. Las variables de entorno de la compilación sustituyen a las de
// analítica, como en `astro build`.
const config = readFileSync(new URL('../../astro.config.mjs', import.meta.url), 'utf8')
const configDefault = (name: string) =>
  new RegExp(`${name}:[\\s\\S]*?default:\\s*'([^']+)'`).exec(config)?.[1] ?? ''

// Origen de `site`: el de producción.
export const siteOrigin = new URL(/site:\s*'([^']+)'/.exec(config)?.[1] ?? '').origin

export const analyticsSettings = {
  endpoint: process.env.PUBLIC_ANALYTICS_ENDPOINT || configDefault('PUBLIC_ANALYTICS_ENDPOINT'),
  websiteId:
    process.env.PUBLIC_ANALYTICS_WEBSITE_ID || configDefault('PUBLIC_ANALYTICS_WEBSITE_ID'),
}

// Todas las páginas con `Base`: las indexables, una de relato (de la misma plantilla que las
// demás) y la 404.
export const sitePages = [
  '/',
  ...books.map((book) => `/${book.slug}/`),
  '/relatos/la-foto/',
  '/mic-llorente/',
  ...ui.footer.legalLinks.map((link: { href: string }) => link.href),
  '/no-existe/',
]

/** Una petición al punto de envío de la analítica. */
export interface AnalyticsRequest {
  readonly method: string
  readonly contentType: string
  readonly body: unknown
}

export interface SiteTraffic {
  // Peticiones al punto de envío, en orden, venga de donde venga.
  readonly sent: AnalyticsRequest[]
  // Peticiones a cualquier otro dominio (Amazon, el fragmento…): se contestan con una página vacía
  // para no salir a la red.
  readonly foreign: string[]
}

// Sirve dist/ bajo otros orígenes: las peticiones a cada origen de `under` se piden a `pnpm
// preview` (localhost) y se devuelven tal cual, así que `location.host` es el de ese origen. Por
// defecto, el de `site`: la página se comporta como en producción. Lo que se pida a localhost
// sigue su camino. El punto de envío se intercepta y contesta 200; con `blockEndpoint` la
// petición se aborta, como si un bloqueador la cortara.
export const serveSite = async (
  page: Page,
  {
    under = [siteOrigin],
    blockEndpoint = false,
  }: { under?: string[]; blockEndpoint?: boolean } = {},
): Promise<SiteTraffic> => {
  const traffic: SiteTraffic = { sent: [], foreign: [] }
  const context = page.context()
  const local = new URL(test.info().project.use.baseURL ?? 'http://localhost:4321').origin
  const served = new Set(under.map((origin) => new URL(origin).origin))

  await context.route('**/*', async (route) => {
    const request = route.request()
    const url = new URL(request.url())

    if (request.url() === analyticsSettings.endpoint) {
      traffic.sent.push({
        method: request.method(),
        contentType: (await request.headerValue('content-type')) ?? '',
        body: request.postDataJSON(),
      })
      if (blockEndpoint) return route.abort('blockedbyclient')
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        headers: { 'access-control-allow-origin': '*' },
        body: '{}',
      })
    }

    if (url.origin === local) return route.continue()

    if (served.has(url.origin)) {
      // Con muchas pruebas en paralelo, `pnpm preview` corta a veces una conexión (ECONNRESET):
      // se repite la petición antes de dar la página por rota.
      const fetchLocal = () =>
        context.request.fetch(`${local}${url.pathname}${url.search}`, {
          method: request.method(),
          failOnStatusCode: false,
        })
      const response = await fetchLocal().catch(fetchLocal).catch(fetchLocal)
      // Al acabar la prueba, el contexto descarta las respuestas ya pedidas antes de cerrar la
      // página: lo que aún se esté cargando (una imagen diferida) se queda sin cuerpo. El cuerpo se
      // lee antes de contestar y, si ya no está, la petición se aborta sin dar la prueba por rota.
      const body = await response.body().catch(() => null)
      if (body === null) return route.abort().catch(() => {})
      return route.fulfill({ status: response.status(), headers: response.headers(), body })
    }

    traffic.foreign.push(request.url())
    return route.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html>' })
  })

  return traffic
}
