import { expect, test } from '@playwright/test';
import { books, expectSoundPage, foreignRequests, ui } from './support';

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
  });
}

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
