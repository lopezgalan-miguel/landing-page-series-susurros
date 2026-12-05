import { expect, test } from '@playwright/test';
import { expectNoSeriousViolations, sitePages, ui } from './support';

test.describe('404 page', () => {
  // axe se salta en el proyecto sin JavaScript (expectNoSeriousViolations): aquí corre a 390 y 1440.
  test('shows an accessible site 404 with a link to the home page @no-js', async ({ page }) => {
    expect((await page.goto('/no-existe/'))?.status()).toBe(404);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(ui.notFound.heading);
    await expectNoSeriousViolations(page);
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

test.describe('last update date', () => {
  test('no page shows a last update date (ADR-019) @no-js', async ({ page }) => {
    for (const path of sitePages) {
      await page.goto(path);
      await expect(page.getByText('Última actualización'), path).toHaveCount(0);
    }
  });
});
