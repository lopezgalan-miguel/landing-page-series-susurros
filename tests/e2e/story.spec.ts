import { readdirSync, readFileSync } from 'node:fs'
import { expect, test } from '@playwright/test'
import { books, expectSoundPage, foreignRequests, ui } from './support'

// Página de relato (especificación 010): una por cada entrada de stories, de una sola plantilla.

// Los relatos, leídos de src/content/stories/: el id es el nombre del archivo. Del frontmatter,
// solo lo que comprueban las pruebas. `short` puede ir entre comillas simples.
const storiesDir = new URL('../../src/content/stories/', import.meta.url)

const stories = readdirSync(storiesDir)
  .filter((file) => file.endsWith('.md'))
  .map((file) => {
    const block = /^---\n([\s\S]*?)\n---/.exec(readFileSync(new URL(file, storiesDir), 'utf8'))
    const value = (key: string) =>
      new RegExp(`^${key}:[ \\t]*'?(.+?)'?[ \\t]*$`, 'm').exec(block?.[1] ?? '')?.[1]

    return {
      id: file.replace(/\.md$/, ''),
      title: value('title') ?? '',
      book: value('book') ?? '',
      synopsis: value('synopsis') ?? '',
      alt: value('alt') ?? '',
      short: value('short'),
    }
  })

const storyById = (id: string) => {
  const story = stories.find((entry) => entry.id === id)
  if (!story) throw new Error(`No existe el relato ${id}`)

  return story
}

const shortLink = 'a[href^="https://www.youtube.com/shorts/"]'

test.describe('story page', () => {
  test('renders the story with its book and Amazon button, also without JavaScript @no-js', async ({
    page,
  }) => {
    const story = storyById('la-foto')
    const book = books.find(({ slug }) => slug === story.book)
    if (!book) throw new Error(`Libro de la-foto: ${story.book}`)

    const foreign = foreignRequests(page)
    const path = `/relatos/${story.id}/`
    expect((await page.goto(path))?.status()).toBe(200)

    const main = page.getByRole('main')
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(story.title)
    await expect(main.getByText(story.synopsis, { exact: true })).toBeVisible()
    await expect(main.getByRole('img', { name: story.alt, exact: true }).first()).toBeVisible()
    await expect(main.locator(`a[href="/${book.slug}/"]`).first()).toBeVisible()

    const amazon = main.getByRole('link', { name: `${ui.amazon.label} ${book.title}`, exact: true })
    await expect(amazon).toHaveAttribute('href', /^https:\/\/www\.amazon\.es\//)
    await expect(amazon).toHaveAttribute('data-analytics-position', 'story')

    await expectSoundPage(page, path)
    expect(foreign).toEqual([])
  })

  test('every story has its page, with its Short or without video', async ({ page }) => {
    // 17 páginas en cada ancho.
    test.slow()
    expect(stories).toHaveLength(books.reduce((total, book) => total + book.stories, 0))

    for (const story of stories) {
      const path = `/relatos/${story.id}/`
      expect((await page.goto(path))?.status(), path).toBe(200)
      await expect(page.getByRole('heading', { level: 1 }), path).toHaveText(
        story.title.replace(/\*/g, ''),
      )

      const video = page.getByRole('main').locator('a[href*="youtube.com/"], iframe')
      if (story.short)
        await expect(video, path).toHaveAttribute(
          'href',
          `https://www.youtube.com/shorts/${story.short}`,
        )
      else await expect(video, path).toHaveCount(0)
    }

    // «El viaje» y «La hermana» no tienen Short.
    expect(stories.filter(({ short }) => !short).map(({ id }) => id)).toEqual(
      expect.arrayContaining(['el-viaje', 'la-hermana']),
    )
  })
})

test.describe('story video', () => {
  const path = '/relatos/la-foto/'

  test('before it is pressed, the video is the story image with a link to the Short and nothing from YouTube @no-js', async ({
    page,
  }) => {
    const foreign = foreignRequests(page)
    await page.goto(path)
    await page.waitForLoadState('networkidle')

    const link = page.getByRole('main').locator(shortLink)
    await expect(link).toHaveAttribute('href', 'https://www.youtube.com/shorts/cACK2tbX4Bc')
    await expect(link).toHaveAttribute('target', '_blank')
    await expect(link).toHaveAccessibleName(/La foto/)
    await expect(page.locator('img[src*="ytimg"], img[srcset*="ytimg"], iframe')).toHaveCount(0)
    expect(foreign).toEqual([])
  })

  test('pressing the video swaps the facade for the youtube-nocookie player', async ({
    page,
    context,
  }) => {
    // Nada sale a la red: lo que no es localhost se contesta con una página vacía.
    await context.route(
      (url) => url.hostname !== 'localhost',
      (route) => route.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html>' }),
    )
    const warnings: string[] = []
    page.on('console', (message) => {
      if (message.type() === 'warning') warnings.push(message.text())
    })
    await page.goto(path)
    const main = page.getByRole('main')

    await main.locator(shortLink).click()

    const player = main.locator('iframe')
    await expect(player).toBeVisible()
    await expect(page).toHaveURL(new RegExp(`${path}$`))
    await expect(main.locator(shortLink)).toHaveCount(0)
    await expect(player).toHaveAttribute(
      'src',
      'https://www.youtube-nocookie.com/embed/cACK2tbX4Bc?autoplay=1',
    )
    await expect(player).toHaveAttribute('allow', /\bfullscreen\b/)
    // La pantalla completa ya va en `allow`: con los dos, el navegador avisa en la consola.
    await expect(player).not.toHaveAttribute('allowfullscreen')
    expect(warnings.filter((text) => /allowfullscreen/i.test(text))).toEqual([])
  })
})
