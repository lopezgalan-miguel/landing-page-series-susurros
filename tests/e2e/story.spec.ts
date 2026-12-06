import { readdirSync, readFileSync } from 'node:fs'
import { expect, test, type Locator } from '@playwright/test'
import { books, expectSoundPage, foreignRequests, ui } from './support'

// Página de relato (especificación 010): una por cada entrada de stories, de una sola plantilla.

// Los relatos, leídos de src/content/stories/: el id es el nombre del archivo. Del frontmatter,
// solo lo que comprueban las pruebas (ningún valor va entre comillas).
const storiesDir = new URL('../../src/content/stories/', import.meta.url)

const frontmatterOf = (source: string) => {
  const block = /^---\n([\s\S]*?)\n---/.exec(source)?.[1] ?? ''
  const value = (key: string, indent = '') =>
    new RegExp(`^${indent}${key}:[ \\t]*(.+)$`, 'm').exec(block)?.[1]?.trim() ?? ''
  const seo = /^seo:\n((?:[ ]{2}.*\n?)+)/m.exec(block)?.[1] ?? ''
  const seoValue = (key: string) => new RegExp(`^ {2}${key}:[ \\t]*(.+)$`, 'm').exec(seo)?.[1]
  return {
    title: value('title'),
    book: value('book'),
    synopsis: value('synopsis'),
    alt: value('alt'),
    seo: {
      title: seoValue('title')?.trim() ?? '',
      description: seoValue('description')?.trim() ?? '',
    },
  }
}

const stories = readdirSync(storiesDir)
  .filter((file) => file.endsWith('.md'))
  .map((file) => ({
    id: file.replace(/\.md$/, ''),
    ...frontmatterOf(readFileSync(new URL(file, storiesDir), 'utf8')),
  }))

// Identificador del Short de cada relato (`short`, opcional; puede ir entre comillas simples porque
// algunos empiezan por guion o guion bajo). Sin Short, undefined.
const shorts: Record<string, string | undefined> = Object.fromEntries(
  stories.map(({ id }) => {
    const source = readFileSync(new URL(`${id}.md`, storiesDir), 'utf8')
    const block = /^---\n([\s\S]*?)\n---/.exec(source)?.[1] ?? ''
    return [id, /^short:[ \t]*'?([A-Za-z0-9_-]{11})'?[ \t]*$/m.exec(block)?.[1]]
  }),
)

// Un campo vacío haría pasar las pruebas sin comprobar nada (un alt vacío casa con cualquier
// imagen sin nombre): si la lectura del frontmatter falla, la prueba falla aquí.
const expectReadable = (story: (typeof stories)[number]) => {
  const { seo, ...fields } = story
  for (const [field, value] of Object.entries({ ...fields, ...seo }))
    expect(value, `${story.id}: ${field}`).toMatch(/\S/)
}

// La sinopsis tal como se lee: la cursiva va entre asteriscos (content-model.md, «Cursiva y salto
// de línea») y se pinta como <em>, sin ellos.
const readable = (text: string) => text.replace(/\*/g, '')

// Orden del documento: a va antes que b.
const precedes = async (a: Locator, b: Locator) => {
  const later = await b.elementHandle()
  return a.evaluate(
    (first, second) =>
      second !== null &&
      Boolean(first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING),
    later,
  )
}

// Enlace a la página del libro (no el botón de Amazon, que va a amazon.es): su nombre lleva el
// título del libro.
const bookLinkOf = (main: Locator, book: (typeof books)[number]) =>
  main.locator(`a[href="/${book.slug}/"]`).filter({ hasText: book.title })

// Vídeo del relato (frontend.md, «Vídeo del relato»): sin pulsar, una fachada con la imagen del
// relato y un enlace al Short; al pulsar, el reproductor de youtube-nocookie.com.
const shortUrl = (id: string) => `https://www.youtube.com/shorts/${id}`
const shortLinkOf = (main: Locator) => main.locator('a[href^="https://www.youtube.com/shorts/"]')
// La figura que contiene el enlace al Short. El selector va entero en CSS (:has): un localizador
// en `has` se evalúa dentro de la figura, así que no puede partir de main.
const shortFigureOf = (main: Locator) =>
  main.locator('figure:has(a[href^="https://www.youtube.com/shorts/"])')

// Textos del vídeo en ui.json: las claves de story que no son las de la tarea 3, con sus huecos
// ({…}, como {story}) rellenos con el título del relato. Un texto vale si es exactamente uno de
// ellos: ni trozos sueltos ni añadidos escritos en la plantilla.
const videoTexts = (storyTitle: string) =>
  Object.entries(ui.story as Record<string, unknown>)
    .filter(
      ([key, value]) => !['bookLink', 'excerptHeading'].includes(key) && typeof value === 'string',
    )
    .map(([, value]) => (value as string).replace(/\{[^}]+\}/g, storyTitle).trim())
    .filter((text) => /\S/.test(text))
const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const oneOf = (texts: string[]) => new RegExp(`^(?:${texts.map(escapeRegExp).join('|')})$`)

// Un contorno de foco que se ve: con estilo, grosor y un color que no es transparente.
const hasVisibleOutline = (element: Locator) =>
  element.evaluate((el) => {
    const style = getComputedStyle(el)
    const color = style.outlineColor.replace(/\s/g, '')
    const transparent = color === 'transparent' || /^rgba\(\d+,\d+,\d+,0(\.0+)?\)$/.test(color)
    return style.outlineStyle !== 'none' && parseFloat(style.outlineWidth) > 0 && !transparent
  })

// Proporción vertical de los Shorts: 9:16, con un 2 % de margen por el redondeo de los píxeles.
const expectPortrait = (box: { width: number; height: number } | null, label: string) => {
  expect(box, label).not.toBeNull()
  if (!box) return
  expect(box.width / box.height, label).toBeGreaterThan((9 / 16) * 0.98)
  expect(box.width / box.height, label).toBeLessThan((9 / 16) * 1.02)
}

test.describe('story page', () => {
  const story = stories.find(({ id }) => id === 'la-foto')
  const book = books.find(({ slug }) => slug === story?.book)

  test('renders the story with its book and Amazon button, also without JavaScript @no-js', async ({
    page,
  }, { project }) => {
    expect(story, 'src/content/stories/la-foto.md').toBeDefined()
    expect(book, `libro de la-foto: ${story?.book}`).toBeDefined()
    if (!story || !book) return
    expectReadable(story)
    expect(book.slug).toBe('susurros-de-terror')

    const foreign = foreignRequests(page)
    const path = `/relatos/${story.id}/`
    expect((await page.goto(path))?.status()).toBe(200)

    // title y descripción, los de seo del relato (las sinopsis pasan de 155 caracteres).
    await expect(page).toHaveTitle(story.seo.title)
    await expect(page.locator('meta[name="description"]')).toHaveAttribute(
      'content',
      story.seo.description,
    )

    const main = page.getByRole('main')
    const heading = page.getByRole('heading', { level: 1 })
    await expect(heading).toHaveText(story.title)
    const synopsis = main.getByText(story.synopsis, { exact: true })
    await expect(synopsis).toBeVisible()

    // La imagen del relato es la primera pantalla: se pide ya, con prioridad, y no aparece al
    // hacer scroll como en la lista del libro.
    // La primera con su texto alternativo: la de la cabecera.
    const image = main.getByRole('img', { name: story.alt, exact: true }).first()
    await expect(image).toBeVisible()
    await expect(image).toBeInViewport()
    await expect(image).toHaveAttribute('loading', 'eager')
    await expect(image).toHaveAttribute('fetchpriority', 'high')
    await expect(main.locator('.reveal, [class*="mobile:reveal"]')).toHaveCount(0)
    // Sin la alternancia par/impar de la lista: en escritorio, la imagen a la izquierda del texto.
    if (project.name === 'desktop') {
      const imageBox = await image.boundingBox()
      const headingBox = await heading.boundingBox()
      expect(imageBox && headingBox && imageBox.x + imageBox.width <= headingBox.x).toBe(true)
    }

    // Enlace a su libro, con su título, de 44 px de alto como mínimo.
    const bookLink = bookLinkOf(main, book)
    await expect(bookLink.first()).toBeVisible()
    expect((await bookLink.first().boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44)

    // Botón a Amazon en la posición story.
    const amazon = main.getByRole('link', { name: `${ui.amazon.label} ${book.title}`, exact: true })
    await expect(amazon).toHaveCount(1)
    await expect(amazon).toBeVisible()
    await expect(amazon).toHaveAttribute('href', /^https:\/\/www\.amazon\.es\/dp\/B0FVQFTXS6/)
    await expect(amazon).toHaveAttribute('target', '_blank')
    await expect(amazon).toHaveAttribute('rel', /noopener/)
    await expect(amazon).toHaveAttribute('data-analytics-position', 'story')
    await expect(amazon).toHaveAttribute('data-analytics-book', book.slug)

    // En este orden: cabecera (h1, sinopsis) y, después, el enlace al libro y el botón.
    expect(await precedes(heading, synopsis), 'h1 antes que la sinopsis').toBe(true)
    expect(await precedes(synopsis, bookLink.first()), 'sinopsis antes que el libro').toBe(true)
    expect(await precedes(synopsis, amazon), 'sinopsis antes que Amazon').toBe(true)

    await expectSoundPage(page, path)
    expect(foreign).toEqual([])
  })

  test('uses the Open Graph image of the series', async ({ page }) => {
    await page.goto('/')
    const seriesImage = await page.locator('meta[property="og:image"]').getAttribute('content')
    expect(seriesImage).toMatch(/\S/)

    expect((await page.goto('/relatos/la-foto/'))?.status()).toBe(200)
    await expect(page.locator('meta[property="og:image"]')).toHaveAttribute(
      'content',
      seriesImage ?? '',
    )
  })
})

test.describe('story pages', () => {
  test('every story has its page with its own title, from one template', async ({ page }) => {
    // 17 páginas en cada ancho.
    test.slow()

    // Las 17: diez de Susurros y siete de Lamentos.
    expect(stories).toHaveLength(books.reduce((total, book) => total + book.stories, 0))
    expect(stories).toHaveLength(17)

    // Los Shorts del contenido son los de la tabla de la especificación (spec 010, «Requisito»):
    // una errata en un identificador enlazaría otro vídeo.
    expect(
      Object.fromEntries(Object.entries(shorts).filter(([, short]) => short !== undefined)),
    ).toEqual({
      'la-foto': 'cACK2tbX4Bc',
      'el-restaurante': 'pfaHLOJvKlM',
      'la-habitacion-301': '8bq4HzXDXGg',
      'el-tren': 'XnFx4Dx5ryE',
      'hasta-que-la-muerte-nos-reclame': 'n7o3pTF8kVE',
      'la-companera-de-piso': '_rs5xxF-zYM',
      'el-amor': 'ogVf7pF3Uog',
      'el-cafe': 'Gx04FtwnJcA',
      'la-hora-de-comer': 'GT81Vt5PJes',
      'el-manuscrito-perfecto': 'vc5Wpa3bMPI',
      'carne-para-el-diablo': 'XOtcF8jUUVU',
      'el-precio-del-exito': 'icLlqsZDFIk',
      'el-peso-de-la-culpa': '-Tk2PzQqxPA',
      'la-ultima-pasajera': 'YCZmdavnYrI',
      'la-mujer': 'piB0B9pj_IY',
    })

    for (const story of stories) {
      expectReadable(story)
      const path = `/relatos/${story.id}/`
      const book = books.find(({ slug }) => slug === story.book)
      expect(book, `${path}: libro ${story.book}`).toBeDefined()
      if (!book) continue

      expect((await page.goto(path))?.status(), path).toBe(200)
      const main = page.getByRole('main')
      await expect(page.locator('h1'), path).toHaveCount(1)
      await expect(page.getByRole('heading', { level: 1 }), path).toHaveText(story.title)
      await expect(page, path).toHaveTitle(story.seo.title)
      await expect(page.locator('meta[name="description"]'), path).toHaveAttribute(
        'content',
        story.seo.description,
      )

      // Su imagen y su sinopsis, con la cursiva pintada y sin asteriscos (la de «La mujer»).
      await expect(
        main.getByRole('img', { name: story.alt, exact: true }).first(),
        path,
      ).toBeVisible()
      const synopsis = main.getByText(readable(story.synopsis), { exact: true })
      await expect(synopsis, path).toBeVisible()
      for (const [, italic] of story.synopsis.matchAll(/\*([^*]+)\*/g))
        await expect(synopsis.locator('em', { hasText: italic ?? '' }), path).toHaveCount(1)

      // Su libro, no el de otro relato: el enlace y el botón de Amazon.
      await expect(bookLinkOf(main, book).first(), path).toBeVisible()
      await expect(
        main.getByRole('link', { name: `${ui.amazon.label} ${book.title}`, exact: true }),
        path,
      ).toHaveAttribute('data-analytics-book', story.book)

      // Su Short, no el de otro relato; sin Short, ningún vídeo.
      const short = shorts[story.id]
      const video = main.locator('a[href*="youtube.com/"], iframe')
      if (short) {
        await expect(video, path).toHaveCount(1)
        await expect(video, path).toHaveAttribute('href', shortUrl(short))
      } else await expect(video, path).toHaveCount(0)
    }

    // Un id que no es un relato no genera página.
    expect((await page.goto('/relatos/no-existe/'))?.status()).toBe(404)
  })
})

test.describe('story video', () => {
  const story = stories.find(({ id }) => id === 'la-foto')
  const path = '/relatos/la-foto/'

  test('before it is pressed, the video is the story image with a link to the Short and nothing from YouTube @no-js', async ({
    page,
  }, { project }) => {
    expect(story, 'src/content/stories/la-foto.md').toBeDefined()
    if (!story) return
    expect(shorts['la-foto']).toBe('cACK2tbX4Bc')
    const book = books.find(({ slug }) => slug === story.book)
    if (!book) throw new Error(`libro de la-foto: ${story.book}`)

    const foreign = foreignRequests(page)
    expect((await page.goto(path))?.status()).toBe(200)
    await page.waitForLoadState('networkidle')
    const main = page.getByRole('main')

    // Un solo enlace, al Short del relato, en pestaña nueva.
    const link = shortLinkOf(main)
    await expect(link).toHaveCount(1)
    await expect(link).toHaveAttribute('href', 'https://www.youtube.com/shorts/cACK2tbX4Bc')
    await expect(link).toHaveAttribute('target', '_blank')
    await expect(link).toHaveAttribute('rel', /(^|\s)noopener(\s|$)/)
    await expect(link).toBeVisible()

    // Nombre accesible de ui.json con el título del relato: no basta el título solo, y es
    // exactamente una plantilla de ui.story con el título en su hueco.
    const names = videoTexts(story.title).filter(
      (text) => text.includes(story.title) && text !== story.title,
    )
    expect(names, 'una plantilla nueva de ui.story con el título del relato').not.toEqual([])
    await expect(link).toHaveAccessibleName(oneOf(names))

    // Área táctil de 44 px como mínimo.
    const linkBox = await link.boundingBox()
    expect(linkBox?.height ?? 0).toBeGreaterThanOrEqual(44)
    expect(linkBox?.width ?? 0).toBeGreaterThanOrEqual(44)

    // Una figura con la imagen del relato (astro:assets, de /_astro/), nunca una miniatura de
    // YouTube, en vertical 9:16 y recortada sin deformarse.
    const figure = shortFigureOf(main)
    await expect(figure).toHaveCount(1)
    const poster = figure.locator('img')
    await expect(poster).toHaveCount(1)
    await expect(poster).toBeVisible()
    const src = await poster.evaluate((img) => (img as HTMLImageElement).currentSrc)
    expect(new URL(src).hostname).toBe('localhost')
    expect(new URL(src).pathname).toMatch(/^\/_astro\/la-foto\./)
    await expect(poster).toHaveCSS('object-fit', 'cover')
    expectPortrait(await poster.boundingBox(), 'imagen de la fachada')
    await expect(
      page.locator('img[src*="ytimg"], img[src*="youtube"], img[srcset*="ytimg"]'),
    ).toHaveCount(0)

    // Nada de YouTube cargado: ni iframe ni peticiones a otros dominios.
    await expect(page.locator('iframe')).toHaveCount(0)
    expect(foreign).toEqual([])

    // Ancho contenido: no ocupa la pantalla a 1440 px ni se sale a 390 px.
    const viewport = page.viewportSize()
    const figureBox = await figure.boundingBox()
    expect(figureBox).not.toBeNull()
    if (viewport && figureBox) {
      expect(figureBox.x).toBeGreaterThanOrEqual(0)
      expect(figureBox.x + figureBox.width).toBeLessThanOrEqual(viewport.width)
      if (project.name === 'desktop') {
        expect(figureBox.width).toBeLessThan(viewport.width / 2)
        expect(figureBox.height).toBeLessThanOrEqual(viewport.height)
      }
    }

    // Entre la cabecera (y el fragmento, si lo hay) y el enlace al libro.
    const synopsis = main.getByText(story.synopsis, { exact: true })
    expect(await precedes(synopsis, link), 'sinopsis antes que el vídeo').toBe(true)
    expect(
      await precedes(link, bookLinkOf(main, book).first()),
      'vídeo antes que el enlace al libro',
    ).toBe(true)

    await expectSoundPage(page, path)
  })

  test('pressing the video swaps the facade for the youtube-nocookie player in place', async ({
    page,
    context,
  }) => {
    expect(story).toBeDefined()
    if (!story) return
    const book = books.find(({ slug }) => slug === story.book)
    if (!book) throw new Error(`libro de la-foto: ${story.book}`)

    // Nada sale a la red: lo que no es localhost se contesta con una página vacía y se anota.
    const foreign: string[] = []
    await context.route('**/*', (route) => {
      const url = route.request().url()
      if (new URL(url).hostname === 'localhost') return route.continue()
      foreign.push(url)
      return route.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html>' })
    })

    expect((await page.goto(path))?.status()).toBe(200)
    const main = page.getByRole('main')
    const link = shortLinkOf(main)
    await expect(link).toHaveCount(1)
    const figure = shortFigureOf(main)

    // Con JavaScript tampoco se carga nada antes de pulsar, ni siquiera con el vídeo a la vista
    // (un iframe diferido se pediría aquí).
    await figure.scrollIntoViewIfNeeded()
    await page.waitForLoadState('networkidle')
    await expect(page.locator('iframe'), 'antes de pulsar').toHaveCount(0)
    expect(foreign, 'antes de pulsar').toEqual([])

    const facade = await figure.locator('img').boundingBox()
    expect(facade, 'imagen de la fachada').not.toBeNull()

    // El clic no abre el Short en otra pestaña ni deja la página: cambia la fachada.
    const popup = context.waitForEvent('page', { timeout: 2_000 }).catch(() => null)
    await link.click()

    const player = main.locator('iframe')
    await expect(player).toHaveCount(1)
    await expect(player).toBeVisible()
    expect(await popup, 'sin pestaña nueva').toBeNull()
    await expect(page).toHaveURL(new RegExp(`${path}$`))
    await expect(shortLinkOf(main)).toHaveCount(0)
    await expect(figure).toHaveCount(0)
    // La imagen de la fachada se va: solo queda a la vista la de la cabecera.
    await expect(main.locator('img:visible')).toHaveCount(1)

    // En el sitio de la fachada: entre la sinopsis y el enlace al libro, con su ancho y en su
    // columna (la página no salta).
    const synopsis = main.getByText(story.synopsis, { exact: true })
    expect(await precedes(synopsis, player), 'sinopsis antes que el reproductor').toBe(true)
    expect(
      await precedes(player, bookLinkOf(main, book).first()),
      'reproductor antes que el enlace al libro',
    ).toBe(true)
    const playerBox = await player.boundingBox()
    if (facade && playerBox) {
      expect(Math.abs(playerBox.x - facade.x), 'misma columna que la fachada').toBeLessThanOrEqual(
        2,
      )
      expect(Math.abs(playerBox.width - facade.width), 'mismo ancho').toBeLessThanOrEqual(2)
    }

    // El reproductor sin cookies, con el identificador del relato y en marcha.
    const src = new URL((await player.getAttribute('src')) ?? '')
    expect(src.origin).toBe('https://www.youtube-nocookie.com')
    expect(src.pathname).toBe('/embed/cACK2tbX4Bc')
    expect(src.searchParams.get('autoplay')).toBe('1')
    await expect(player).toHaveAttribute('allow', /(^|[;\s])autoplay([;\s]|$)/)
    const allow = (await player.getAttribute('allow')) ?? ''
    const fullscreen =
      /(^|[;\s])fullscreen([;\s]|$)/.test(allow) ||
      (await player.getAttribute('allowfullscreen')) !== null
    expect(fullscreen, 'pantalla completa').toBe(true)

    // Título de ui.json para el iframe: exactamente una plantilla de ui.story (con el título del
    // relato en su hueco, si lo tiene).
    const titles = videoTexts(story.title)
    expect(titles, 'textos del vídeo en ui.story').not.toEqual([])
    await expect(player).toHaveAttribute('title', oneOf(titles))

    // Vertical y dentro de la pantalla.
    expectPortrait(await player.boundingBox(), 'reproductor')
    const viewport = page.viewportSize()
    const box = await player.boundingBox()
    if (viewport && box) expect(box.x + box.width).toBeLessThanOrEqual(viewport.width)

    // Solo se ha pedido el reproductor de youtube-nocookie.com: nada de youtube.com.
    await expect
      .poll(() => foreign.some((url) => new URL(url).hostname === 'www.youtube-nocookie.com'))
      .toBe(true)
    expect(foreign.filter((url) => new URL(url).hostname.endsWith('youtube.com'))).toEqual([])
  })

  test('the video link takes the keyboard focus with a visible ring and plays with Enter', async ({
    page,
    context,
  }) => {
    await context.route(
      (url) => url.hostname !== 'localhost',
      (route) => route.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html>' }),
    )
    await page.goto(path)
    const link = shortLinkOf(page.getByRole('main'))
    await expect(link).toHaveCount(1)

    let reached = false
    for (let i = 0; i < 80 && !reached; i++) {
      await page.keyboard.press('Tab')
      reached = await link.evaluate((el) => el === document.activeElement)
    }
    expect(reached, 'Tab llega al enlace del vídeo').toBe(true)
    expect(await hasVisibleOutline(link), 'contorno de foco visible').toBe(true)

    // Enter hace lo mismo que el clic: el reproductor aquí, sin pestaña nueva.
    const popup = context.waitForEvent('page', { timeout: 2_000 }).catch(() => null)
    await page.keyboard.press('Enter')
    const player = page.getByRole('main').locator('iframe')
    await expect(player).toHaveCount(1)
    await expect(player).toBeVisible()
    expect(await popup, 'sin pestaña nueva').toBeNull()
    expect(new URL((await player.getAttribute('src')) ?? '').pathname).toBe('/embed/cACK2tbX4Bc')
  })

  test('each story plays its own Short when pressed', async ({ page, context }) => {
    await context.route(
      (url) => url.hostname !== 'localhost',
      (route) => route.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html>' }),
    )
    // Otros relatos además de la-foto: «La mujer» (el Short de la recepcionista, de Lamentos de
    // terror) y dos identificadores que empiezan por guion y por guion bajo. Cada uno, su
    // reproductor: ni el de la-foto ni uno mal escrito.
    expect(shorts['la-mujer']).toBe('piB0B9pj_IY')
    for (const id of ['la-mujer', 'el-peso-de-la-culpa', 'la-companera-de-piso']) {
      const short = shorts[id]
      expect(short, id).toBeDefined()
      if (!short) continue
      const storyPath = `/relatos/${id}/`
      expect((await page.goto(storyPath))?.status(), storyPath).toBe(200)
      const main = page.getByRole('main')
      await expect(shortLinkOf(main), storyPath).toHaveAttribute('href', shortUrl(short))
      // La fachada es de este relato: su imagen (la recepcionista, en «La mujer») y su título en el
      // nombre del enlace, no los de otro relato.
      const story = stories.find((entry) => entry.id === id)
      expect(story, storyPath).toBeDefined()
      await expect(shortLinkOf(main), storyPath).toHaveAccessibleName(
        new RegExp(escapeRegExp(story?.title ?? id)),
      )
      const poster = shortFigureOf(main).locator('img')
      await expect(poster, storyPath).toHaveCount(1)
      const posterSrc = await poster.evaluate((img) => (img as HTMLImageElement).currentSrc)
      expect(new URL(posterSrc).pathname, storyPath).toMatch(new RegExp(`^/_astro/${id}\\.`))
      await shortLinkOf(main).click()
      const player = main.locator('iframe')
      await expect(player, storyPath).toHaveCount(1)
      const src = new URL((await player.getAttribute('src')) ?? '')
      expect(src.origin, storyPath).toBe('https://www.youtube-nocookie.com')
      expect(src.pathname, storyPath).toBe(`/embed/${short}`)
    }
  })

  test('with reduced motion the video does not animate', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.goto(path)
    const figure = shortFigureOf(page.getByRole('main'))
    await expect(figure).toHaveCount(1)
    await shortLinkOf(page.getByRole('main')).hover()
    const moving = await figure.evaluate(
      (root) =>
        [root, ...root.querySelectorAll('*')].filter((el) => {
          const style = getComputedStyle(el)
          const timed = (value: string) => value.split(',').some((part) => parseFloat(part) !== 0)
          return timed(style.transitionDuration) || timed(style.animationDuration)
        }).length,
    )
    expect(moving).toBe(0)
  })

  test('a story without a Short has its page without video @no-js', async ({ page }) => {
    // Los dos relatos sin Short (spec 010, «Requisito»).
    const withoutShort = stories.filter(({ id }) => !shorts[id]).map(({ id }) => id)
    expect(withoutShort.sort()).toEqual(['el-viaje', 'la-hermana'])

    const foreign = foreignRequests(page)
    for (const id of withoutShort) {
      const story = stories.find((entry) => entry.id === id)
      const path = `/relatos/${id}/`
      expect((await page.goto(path))?.status(), path).toBe(200)
      await expect(page.getByRole('heading', { level: 1 }), path).toHaveText(story?.title ?? '')
      const main = page.getByRole('main')
      await expect(main.locator('a[href*="youtube"]'), path).toHaveCount(0)
      await expect(page.locator('iframe'), path).toHaveCount(0)
      // Solo la imagen de la cabecera: ninguna fachada vacía.
      await expect(main.locator('img'), path).toHaveCount(1)
      await expect(main.locator('figure'), path).toHaveCount(1)
    }
    expect(foreign).toEqual([])
    await expectSoundPage(page, `/relatos/${withoutShort.at(-1)}/`)
  })
})
