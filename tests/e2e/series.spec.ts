import { expect, test } from '@playwright/test';
import { books, expectSoundPage, foreignRequests, series, ui } from './support';

test.describe('series home page', () => {
  test('shows the hero, both books and the author @no-js', async ({ page }) => {
    const foreign = foreignRequests(page);
    expect((await page.goto('/'))?.status()).toBe(200);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(series.tagline);

    const section = page.locator('section', {
      has: page.getByRole('heading', { level: 2, name: ui.home.booksHeading }),
    });
    await expect(section.getByText(series.phrase)).toBeVisible();
    await expect(section.getByRole('heading', { level: 3 })).toHaveText(books.map((b) => b.title));
    for (const book of books) {
      await expect(
        section.getByRole('link', { name: `${ui.amazon.label} ${book.title}` }),
      ).toHaveAttribute('href', /^https:\/\/www\.amazon\.es\//);
      await expect(
        section.getByRole('link', { name: ui.home.seeStories.replace('{count}', book.stories) }),
      ).toHaveAttribute('href', `/${book.slug}/`);
    }

    await expect(page.getByRole('link', { name: ui.home.authorLink })).toHaveAttribute(
      'href',
      '/mic-llorente/',
    );
    // Sin preguntas en la serie, la sección no aparece.
    await expect(page.getByRole('heading', { name: ui.faq.heading })).toHaveCount(0);

    await expectSoundPage(page, '/');
    expect(foreign).toEqual([]);
  });

  test('the discover button leads to the books section @no-js', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('link', { name: ui.home.discover }).click();
    await expect(
      page.getByRole('heading', { level: 2, name: ui.home.booksHeading }),
    ).toBeInViewport();
  });
});
