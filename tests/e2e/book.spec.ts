import { readdirSync, readFileSync } from 'node:fs'
import { expect, test, type Locator, type Page } from '@playwright/test'
import { books, expectSoundPage, foreignRequests, series, ui } from './support'

for (const book of books) {
  test.describe(`book page /${book.slug}/`, () => {
    test('renders the whole book, also without JavaScript @no-js', async ({ page }) => {
      const foreign = foreignRequests(page)
      expect((await page.goto(`/${book.slug}/`))?.status()).toBe(200)
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(book.title)
      // La frase fija de la serie, la misma que en la portada.
      await expect(page.getByText(series.phrase, { exact: true })).toBeVisible()

      // Todos los relatos están en el HTML, cada uno con su ancla, título e imagen.
      const stories = page.locator('main ol > li')
      await expect(stories).toHaveCount(book.stories)
      for (const story of await stories.all()) {
        await expect(story).toHaveAttribute('id', /\S/)
        await expect(story.getByRole('heading')).toHaveText(/\S/)
        await expect(story.locator('img')).toHaveAttribute('alt', /\S/)
      }

      await expect(page.getByRole('heading', { name: ui.bookDetails.heading })).toBeVisible()
      const amazon = page.getByRole('link', { name: `${ui.amazon.label} ${book.title}` })
      await expect(amazon).toHaveAttribute('href', /^https:\/\/www\.amazon\.es\//)
      await expect(page.getByRole('link', { name: ui.bookActions.excerpt })).toBeVisible()

      await expectSoundPage(page, `/${book.slug}/`)
      expect(foreign).toEqual([])
    })
  })
}

test.describe('book switcher', () => {
  test('marks the current book and goes to the other one @no-js', async ({ page }) => {
    const [first, second] = books
    await page.goto(`/${first.slug}/`)
    const switcher = page.getByRole('navigation', { name: ui.bookSwitcher.label })
    await expect(switcher.getByRole('link')).toHaveCount(books.length)
    await expect(switcher.locator('[aria-current="page"]')).toContainText(first.title)

    await switcher.getByRole('link', { name: new RegExp(second.title) }).click()
    await expect(page).toHaveURL(`/${second.slug}/`)
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(second.title)
    await expect(switcher.locator('[aria-current="page"]')).toContainText(second.title)
  })

  test('the closing link leads to the other book', async ({ page }) => {
    const [first, second] = books
    await page.goto(`/${first.slug}/`)
    await page
      .getByRole('link', { name: new RegExp(`${ui.bookActions.nextBook}.*${second.title}`) })
      .click()
    await expect(page).toHaveURL(`/${second.slug}/`)
  })
})

test.describe('story carousel', () => {
  const [book] = books

  test('arrows move one story at a time on mobile', async ({ page }, { project }) => {
    test.skip(project.name !== 'mobile', 'El carrusel solo existe por debajo de 42rem')
    await page.goto(`/${book.slug}/`)
    const previous = page.getByRole('button', { name: ui.carousel.previous })
    const next = page.getByRole('button', { name: ui.carousel.next })
    const counter = page.locator('[data-current]')

    await expect(previous).toBeDisabled()
    await expect(counter).toHaveText('01')
    await next.click()
    await expect(counter).toHaveText('02')
    await previous.click()
    await expect(counter).toHaveText('01')
  })

  test('without JavaScript the list still scrolls and the arrows stay hidden @no-js', async ({
    page,
  }, { project }) => {
    test.skip(project.name !== 'no-js', 'Solo sin JavaScript')
    await page.goto(`/${book.slug}/`)
    await expect(page.getByRole('button', { name: ui.carousel.next })).toBeHidden()
    const scrollable = await page
      .locator('main ol')
      .evaluate((el) => el.scrollWidth > el.clientWidth)
    expect(scrollable).toBe(true)
  })
})

// Relatos leídos de src/content/stories: el id es el nombre del archivo; título, libro y orden, del
// frontmatter. Ordenados por `order`, como en la página.
const storiesDir = new URL('../../src/content/stories/', import.meta.url)
const frontmatterField = (text: string, name: string) =>
  (new RegExp(`^${name}:[ \\t]*(.+?)[ \\t]*$`, 'm').exec(text)?.[1] ?? '').replace(
    /^(['"])(.*)\1$/,
    '$2',
  )
const allStories = readdirSync(storiesDir)
  .filter((file) => file.endsWith('.md'))
  .map((file) => {
    const frontmatter = readFileSync(new URL(file, storiesDir), 'utf8').split(/^---\s*$/m)[1] ?? ''
    return {
      id: file.replace(/\.md$/, ''),
      title: frontmatterField(frontmatter, 'title'),
      book: frontmatterField(frontmatter, 'book'),
      order: Number(frontmatterField(frontmatter, 'order')),
    }
  })
const storyById = (id: string) => {
  const story = allStories.find((entry) => entry.id === id)
  if (!story) throw new Error(`No existe el relato ${id}`)
  return story
}
const storiesOf = (slug: string) =>
  allStories.filter((story) => story.book === slug).sort((a, b) => a.order - b.order)

// Por debajo de 42rem (672 px) los relatos son las tarjetas del carrusel, con su propio borde.
const isCarousel = (page: Page) => (page.viewportSize()?.width ?? 0) < 672

const rose = 'rgb(168, 57, 71)'
const cardOf = (page: Page, id: string) => page.locator(`main ol > li#${id}`)
const borderOf = (card: Locator) => card.evaluate((el) => getComputedStyle(el).borderTopColor)

const boxOf = async (locator: Locator) => {
  const box = await locator.boundingBox()
  if (!box) throw new Error('Elemento sin caja')
  return box
}

// Centro de un elemento en la ventana, después de llevarlo a la vista.
const centreOf = async (locator: Locator) => {
  await locator.scrollIntoViewIfNeeded()
  const box = await boxOf(locator)
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 }
}

// Destino del enlace que recibe el puntero en ese punto (lo que se pulsaría), o null.
const linkAt = (page: Page, { x, y }: { x: number; y: number }) =>
  page.evaluate(
    ([px, py]) => document.elementFromPoint(px, py)?.closest('a')?.getAttribute('href') ?? null,
    [x, y] as const,
  )

test.describe('story cards lead to their page', () => {
  for (const book of books) {
    test(`every card of /${book.slug}/ links its title to its own story page @no-js`, async ({
      page,
    }) => {
      const stories = storiesOf(book.slug)
      expect(stories).toHaveLength(book.stories)
      await page.goto(`/${book.slug}/`)
      await expect(page.locator('main ol > li')).toHaveCount(stories.length)

      for (const story of stories) {
        const card = cardOf(page, story.id)
        await expect(card).toHaveCount(1)
        // Un solo enlace por tarjeta: el título del relato, con su nombre y nada más.
        await expect(card.locator('a')).toHaveCount(1)
        const link = card
          .getByRole('heading', { name: story.title, exact: true })
          .getByRole('link', { name: story.title, exact: true })
        await expect(link).toHaveAttribute('href', `/relatos/${story.id}/`)
        await expect(link).toHaveAttribute('data-card-link', '')
        // El número decorativo sigue oculto a los lectores de pantalla y fuera del enlace.
        await expect(card.locator('[aria-hidden="true"]').first()).toHaveText(
          String(story.order).padStart(2, '0'),
        )
        // La página a la que lleva existe, también la de un relato sin Short ni fragmento.
        expect((await page.request.get(`/relatos/${story.id}/`)).status(), story.id).toBe(200)
      }
    })
  }

  test('pressing the image or the synopsis of a card opens its story @no-js', async ({ page }) => {
    // «La foto», con Short, primera de Susurros; «El viaje», sin Short, la novena de Susurros;
    // «La mujer», la última de Lamentos.
    const cases = [
      { book: books[0], story: 'la-foto', target: 'img' },
      { book: books[0], story: 'el-viaje', target: 'p:not([aria-hidden])' },
      { book: books[1], story: 'la-mujer', target: 'p:not([aria-hidden])' },
    ]
    for (const { book, story, target } of cases) {
      const { title } = storyById(story)
      await page.goto(`/${book.slug}/`)
      // Con el ratón: el enlace estirado tapa la imagen y el texto, y click() sobre ellos no se
      // daría por bueno.
      const point = await centreOf(cardOf(page, story).locator(target).first())
      await page.mouse.click(point.x, point.y)
      await expect(page).toHaveURL(`/relatos/${story}/`)
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(title)
    }
  })

  test('each card link covers its own card and nothing outside it', async ({ page }) => {
    const [book] = books
    const stories = storiesOf(book.slug)
    await page.goto(`/${book.slug}/`)
    // La primera, una del medio y la última: si el enlace no se quedara en su tarjeta, el de la
    // última taparía a las demás.
    for (const story of [stories[0], stories[4], stories[stories.length - 1]]) {
      const card = cardOf(page, story.id)
      for (const part of ['img', '[aria-hidden="true"]', 'p:not([aria-hidden])']) {
        const point = await centreOf(card.locator(part).first())
        expect(await linkAt(page, point), `${story.id} ${part}`).toBe(`/relatos/${story.id}/`)
      }
    }
    // Fuera de las tarjetas no hay enlace de relato: ni el título del libro ni la premisa.
    for (const outside of [
      page.getByRole('heading', { level: 1 }),
      page.locator('main ol').locator('xpath=preceding::h2[1]'),
    ]) {
      const point = await centreOf(outside)
      expect((await linkAt(page, point)) ?? '').not.toMatch(/^\/relatos\//)
    }
  })

  for (const story of ['la-foto', 'el-tren']) {
    test(`the anchor #${story} still brings its card into view, below the header @no-js`, async ({
      page,
    }) => {
      const [book] = books
      await page.goto(`/${book.slug}/#${story}`)
      const card = cardOf(page, story)
      await expect(card).toBeInViewport()
      await expect(page).toHaveURL(`/${book.slug}/#${story}`)
      // La cabecera fija no la tapa.
      const header = await boxOf(page.getByRole('banner'))
      await expect
        .poll(async () => (await boxOf(card)).y)
        .toBeGreaterThanOrEqual(header.y + header.height - 1)
    })
  }

  test('Tab from the list reaches the title link with a visible focus ring', async ({ page }) => {
    const [book] = books
    const [first, second] = storiesOf(book.slug)
    // Sin transición: el reborde se lee ya con su color final.
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.goto(`/${book.slug}/`)
    const card = cardOf(page, first.id)
    const before = await borderOf(card)
    expect(before).not.toBe(rose)

    // La lista conserva su parada; el siguiente Tab entra en el enlace de la primera tarjeta.
    await page.locator('main ol').focus()
    await page.keyboard.press('Tab')
    const link = card.getByRole('link', { name: first.title, exact: true })
    await expect(link).toBeFocused()
    const outline = await link.evaluate((el) => {
      const style = getComputedStyle(el)
      return style.outlineStyle !== 'none' && parseFloat(style.outlineWidth) > 0
    })
    expect(outline).toBe(true)

    if (isCarousel(page)) {
      // Como la tarjeta de libro: reborde #a83947 en la tarjeta con el foco, solo en ella.
      await expect.poll(() => borderOf(card)).toBe(rose)
      expect(await borderOf(cardOf(page, second.id))).not.toBe(rose)
    }
  })

  test('hovering a card shows the hand and, where the card has a border, the rose border', async ({
    page,
  }) => {
    const [book] = books
    const [first, second] = storiesOf(book.slug)
    // Sin transición: el reborde se lee ya con su color final.
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.goto(`/${book.slug}/`)
    const card = cardOf(page, first.id)
    const point = await centreOf(card.locator('img'))
    const before = await borderOf(card)
    expect(before).not.toBe(rose)

    await page.mouse.move(point.x, point.y)
    // Lo que hay bajo el puntero, sobre la imagen, es el enlace del relato, con la mano.
    expect(await linkAt(page, point)).toBe(`/relatos/${first.id}/`)
    const cursor = await page.evaluate(
      ([x, y]) => {
        const hit = document.elementFromPoint(x, y)
        return hit ? getComputedStyle(hit).cursor : ''
      },
      [point.x, point.y] as const,
    )
    expect(cursor).toBe('pointer')

    if (isCarousel(page)) {
      await expect.poll(() => borderOf(card)).toBe(rose)
      expect(await borderOf(cardOf(page, second.id))).not.toBe(rose)
    } else {
      // En escritorio la tarjeta no tiene reborde: la línea que separa los relatos no cambia.
      expect(await borderOf(card)).toBe(before)
    }
  })

  test('on mobile the carousel still scrolls with the wheel over a card and with the keyboard', async ({
    page,
  }) => {
    test.skip(!isCarousel(page), 'El carrusel solo existe por debajo de 42rem')
    const [book] = books
    const [first] = storiesOf(book.slug)
    await page.goto(`/${book.slug}/`)
    const list = page.locator('main ol')
    await expect(list).toHaveAttribute('tabindex', '0')
    await expect(list.locator('a[href^="/relatos/"]')).toHaveCount(book.stories)
    const scrollLeft = () => list.evaluate((el) => el.scrollLeft)

    // Con el foco en la lista, las flechas del teclado la siguen desplazando.
    await list.focus()
    await page.keyboard.press('ArrowRight')
    await expect.poll(scrollLeft).toBeGreaterThan(0)

    // La rueda sobre el enlace estirado también (desde el principio, con la lista quieta). Las
    // flechas del carrusel ya las prueban «story carousel» y keyboard.spec.ts.
    await page.goto(`/${book.slug}/`)
    const point = await centreOf(cardOf(page, first.id).locator('img'))
    expect(await linkAt(page, point)).toBe(`/relatos/${first.id}/`)
    expect(await scrollLeft()).toBe(0)
    await page.mouse.move(point.x, point.y)
    await page.mouse.wheel(300, 0)
    await expect.poll(scrollLeft).toBeGreaterThan(0)
  })
})
