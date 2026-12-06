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
    }

    // Un id que no es un relato no genera página.
    expect((await page.goto('/relatos/no-existe/'))?.status()).toBe(404)
  })
})
