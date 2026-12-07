import { readdirSync, readFileSync } from 'node:fs'
import { expect, test } from '@playwright/test'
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

// Relatos leídos de src/content/stories: el id es el nombre del archivo; título y libro, del
// frontmatter.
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
    }
  })

test.describe('story cards lead to their page', () => {
  for (const book of books) {
    test(`every card of /${book.slug}/ links its title to its own story page @no-js`, async ({
      page,
    }) => {
      const stories = allStories.filter((story) => story.book === book.slug)
      expect(stories).toHaveLength(book.stories)
      await page.goto(`/${book.slug}/`)

      for (const story of stories) {
        const link = page
          .locator(`main ol > li#${story.id}`)
          .getByRole('link', { name: story.title, exact: true })
        await expect(link).toHaveAttribute('href', `/relatos/${story.id}/`)
      }
    })
  }

  test('pressing the image of a card opens its story', async ({ page }) => {
    const [book] = books
    await page.goto(`/${book.slug}/`)
    // Con el ratón, en el centro de la imagen: el enlace estirado la tapa.
    const image = page.locator('main ol > li#la-foto img')
    await image.scrollIntoViewIfNeeded()
    const box = await image.boundingBox()
    if (!box) throw new Error('Imagen sin caja')

    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
    await expect(page).toHaveURL('/relatos/la-foto/')
  })
})
