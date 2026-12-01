import { expect, test } from '@playwright/test';
import { ui } from './support';

test.describe('404 page', () => {
  test('shows the site 404 with a link to the home page @no-js', async ({ page }) => {
    expect((await page.goto('/no-existe/'))?.status()).toBe(404);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(ui.notFound.heading);
    await page.getByRole('link', { name: ui.notFound.homeLink }).click();
    await expect(page).toHaveURL('/');
  });
});

test.describe('main navigation', () => {
  test('reaches every page in one click and marks the current one @no-js', async ({ page }) => {
    for (const { label, href } of ui.nav.items) {
      await page.goto('/');
      const nav = page.getByRole('navigation', { name: ui.nav.label });
      await nav.getByRole('link', { name: label, exact: true }).click();
      await expect(page).toHaveURL(href);
      await expect(page.getByRole('heading', { level: 1 })).not.toHaveText(ui.notFound.heading);
      await expect(nav.locator('[aria-current="page"]')).toHaveText(label);
    }
  });
});
