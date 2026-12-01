import { expect, test } from '@playwright/test';
import { books, expectSoundPage, series, ui } from './support';

test.describe('author page', () => {
  test('shows the author, links to both books and the official profiles @no-js', async ({
    page,
  }) => {
    expect((await page.goto('/mic-llorente/'))?.status()).toBe(200);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(series.author);
    for (const book of books)
      await expect(page.getByRole('link', { name: book.title })).toHaveAttribute(
        'href',
        `/${book.slug}/`,
      );
    await expect(page.getByRole('heading', { name: ui.author.profilesHeading })).toBeVisible();
    await expectSoundPage(page, '/mic-llorente/');
  });
});
