import { expect, test } from '@playwright/test';
import { expectSoundPage, foreignRequests, series, ui } from './support';

test.describe('home page', () => {
  test('renders with header, navigation and footer @no-js', async ({ page }) => {
    const foreign = foreignRequests(page);
    const response = await page.goto('/');
    expect(response?.status()).toBe(200);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(series.tagline);
    const nav = page.getByRole('navigation', { name: ui.nav.label });
    await expect(nav.getByRole('link', { name: ui.nav.items[0].label })).toHaveAttribute(
      'aria-current',
      'page',
    );
    // En la portada solo «Inicio» es la página actual.
    await expect(nav.locator('[aria-current]')).toHaveCount(1);
    for (const { label } of ui.footer.legalLinks)
      await expect(page.getByRole('contentinfo').getByText(label)).toBeVisible();
    await expectSoundPage(page, '/');
    expect(foreign).toEqual([]);
  });
});

test.describe('404 page', () => {
  test('shows the site 404 with a link to the home page @no-js', async ({ page }) => {
    const response = await page.goto('/no-existe/');
    expect(response?.status()).toBe(404);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(ui.notFound.heading);
    await page.getByRole('link', { name: ui.notFound.homeLink }).click();
    await expect(page).toHaveURL('/');
  });
});
