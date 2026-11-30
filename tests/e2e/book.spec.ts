import { expect, test } from '@playwright/test';
import { books, expectSoundPage, foreignRequests, series, ui } from './support';

for (const book of books) {
  test.describe(`book page /${book.slug}/`, () => {
    test('renders the whole book, also without JavaScript @no-js', async ({ page }) => {
      const foreign = foreignRequests(page);
      const response = await page.goto(`/${book.slug}/`);
      expect(response?.status()).toBe(200);
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(book.title);

      // Todos los relatos están en el HTML, cada uno con su ancla, título e imagen.
      const stories = page.locator('main ol > li');
      await expect(stories).toHaveCount(book.stories);
      for (const story of await stories.all()) {
        await expect(story).toHaveAttribute('id', /\S/);
        await expect(story.getByRole('heading')).toHaveText(/\S/);
        await expect(story.locator('img')).toHaveAttribute('alt', /\S/);
      }

      await expect(page.getByRole('heading', { name: ui.bookDetails.heading })).toBeVisible();
      const amazon = page.getByRole('link', { name: `${ui.amazon.label} ${book.title}` });
      await expect(amazon).toHaveAttribute('href', /^https:\/\/www\.amazon\.es\//);
      await expect(page.getByRole('link', { name: ui.bookActions.excerpt })).toBeVisible();

      await expectSoundPage(page, `/${book.slug}/`);
      expect(foreign).toEqual([]);
    });

    test('shows the fixed series phrase right under the summary, once @no-js', async ({ page }) => {
      await page.goto(`/${book.slug}/`);
      // Idéntica a la de la portada: el texto exacto de serie.yaml, una sola vez en toda la página.
      await expect(page.getByText(series.description)).toHaveCount(1);

      // En la cabecera, con el h1 y el resumen: un párrafo propio, ni dentro del resumen ni del
      // título, y expuesto a los lectores de pantalla (ni aria-hidden ni oculto) en este orden.
      const header = page.getByRole('heading', { level: 1 }).locator('xpath=..');
      const paragraphs = header.locator('p');
      await expect(paragraphs).toHaveCount(2);
      await expect(paragraphs.nth(0)).toHaveText(book.summary);
      await expect(paragraphs.nth(1)).toHaveText(series.description);
      await expect(header).toMatchAriaSnapshot(
        [
          '- /children: equal',
          `- heading ${JSON.stringify(book.title)} [level=1]`,
          `- paragraph: ${JSON.stringify(book.summary)}`,
          `- paragraph: ${JSON.stringify(series.description)}`,
        ].join('\n'),
      );

      // Se ve, y debajo del resumen también en pantalla, no solo en el HTML.
      const [summary, phrase] = [paragraphs.nth(0), paragraphs.nth(1)];
      await expect(phrase).toBeVisible();
      const summaryBox = await summary.boundingBox();
      const phraseBox = await phrase.boundingBox();
      if (!summaryBox || !phraseBox) throw new Error('El resumen o la frase no tienen caja');
      expect(phraseBox.y).toBeGreaterThanOrEqual(summaryBox.y + summaryBox.height - 1);

      // Antes del selector de libros y del bloque de premisa.
      const switcher = page.getByRole('navigation', { name: ui.bookSwitcher.label });
      await expect(switcher).toBeVisible();
      const before = await phrase.evaluate(
        (el, target) =>
          !!target && !!(el.compareDocumentPosition(target) & Node.DOCUMENT_POSITION_FOLLOWING),
        await switcher.elementHandle(),
      );
      expect(before).toBe(true);
    });
  });
}

// La frase fija sale de la misma fuente en la portada y en los libros: el mismo marcado en las tres.
test('the series phrase is identical on the home page and on both book pages @no-js', async ({
  page,
}) => {
  const phraseHtml = async (path: string) => {
    await page.goto(path);
    const phrase = page.getByText(series.description, { exact: true });
    await expect(phrase).toHaveCount(1);
    return phrase.evaluate((el) => el.innerHTML.trim());
  };
  const home = await phraseHtml('/');
  for (const book of books) {
    expect(await phraseHtml(`/${book.slug}/`), book.slug).toBe(home);
  }
});

test.describe('book switcher', () => {
  test('marks the current book and goes to the other one @no-js', async ({ page }) => {
    const [first, second] = books;
    await page.goto(`/${first.slug}/`);
    const switcher = page.getByRole('navigation', { name: ui.bookSwitcher.label });
    await expect(switcher.getByRole('link')).toHaveCount(books.length);
    await expect(switcher.getByRole('link', { name: new RegExp(first.title) })).toHaveAttribute(
      'aria-current',
      'page',
    );

    await switcher.getByRole('link', { name: new RegExp(second.title) }).click();
    await expect(page).toHaveURL(`/${second.slug}/`);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(second.title);
    await expect(switcher.getByRole('link', { name: new RegExp(second.title) })).toHaveAttribute(
      'aria-current',
      'page',
    );
  });

  test('the closing link leads to the other book', async ({ page }) => {
    const [first, second] = books;
    await page.goto(`/${first.slug}/`);
    await page
      .getByRole('link', { name: new RegExp(`${ui.bookActions.nextBook}.*${second.title}`) })
      .click();
    await expect(page).toHaveURL(`/${second.slug}/`);
  });
});

test.describe('story carousel', () => {
  const [book] = books;

  test('arrows move one story at a time on mobile', async ({ page }, { project }) => {
    test.skip(project.name !== 'mobile', 'El carrusel solo existe por debajo de 42rem');
    await page.goto(`/${book.slug}/`);
    const previous = page.getByRole('button', { name: ui.carousel.previous });
    const next = page.getByRole('button', { name: ui.carousel.next });
    const counter = page.locator('[data-current]');

    await expect(previous).toBeDisabled();
    await expect(counter).toHaveText('01');
    await next.click();
    await expect(counter).toHaveText('02');
    await expect(previous).toBeEnabled();
    await previous.click();
    await expect(counter).toHaveText('01');
  });

  test('has no arrows on desktop', async ({ page }, { project }) => {
    test.skip(project.name !== 'desktop', 'Solo en escritorio');
    await page.goto(`/${book.slug}/`);
    await expect(page.getByRole('button', { name: ui.carousel.next })).toBeHidden();
  });

  test('without JavaScript the list still scrolls and the arrows stay hidden @no-js', async ({
    page,
  }, { project }) => {
    test.skip(project.name !== 'no-js', 'Solo sin JavaScript');
    await page.goto(`/${book.slug}/`);
    await expect(page.getByRole('button', { name: ui.carousel.next })).toBeHidden();
    const list = page.locator('main ol');
    const scrollable = await list.evaluate((el) => el.scrollWidth > el.clientWidth);
    expect(scrollable).toBe(true);
  });
});
