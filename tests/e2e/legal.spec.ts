import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { expectSoundPage, ui } from './support';

// Fecha `updated` de la cabecera de cada legal (AAAA-MM-DD) y cómo se lee: formato largo en
// castellano y en UTC, como antes de pasar a UpdatedDate.
const legalUpdated = (href: string) =>
  /^updated:\s*(\S+)\s*$/m.exec(
    readFileSync(
      new URL(`../../src/content/legal${href.slice(0, -1)}.md`, import.meta.url),
      'utf8',
    ),
  )?.[1] ?? '';
const longDate = new Intl.DateTimeFormat('es', { dateStyle: 'long', timeZone: 'UTC' });

test.describe('legal pages', () => {
  test('the legal notice identifies the owner with the series data @no-js', async ({ page }) => {
    expect((await page.goto('/aviso-legal/'))?.status()).toBe(200);
    const owner = page.locator('section', {
      has: page.getByRole('heading', { name: ui.legal.ownerHeading }),
    });
    for (const label of Object.values(ui.legal.ownerLabels) as string[])
      await expect(owner.getByText(label, { exact: true })).toBeVisible();
    await expect(owner.locator('dd')).toHaveCount(4);
    await expectSoundPage(page, '/aviso-legal/');
  });

  test('the privacy page names the real tool, the retention period and no cookies @no-js', async ({
    page,
  }) => {
    expect((await page.goto('/privacidad/'))?.status()).toBe(200);
    const main = page.getByRole('main');
    await expect(main).toContainText('Umami');
    await expect(main).toContainText('25 meses');
    await expect(main).toContainText(/no usa cookies propias/i);
    await expectSoundPage(page, '/privacidad/');
  });

  test('the legal pages keep their update date right under the h1, with the common label @no-js', async ({
    page,
  }) => {
    expect(ui.updated).toBe('Última actualización');
    for (const { href } of ui.footer.legalLinks) {
      const updated = legalUpdated(href);
      expect(updated, href).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect((await page.goto(href))?.status(), href).toBe(200);

      // El elemento que sigue al h1 es la línea de la fecha y solo dice «etiqueta fecha».
      const line = page.locator('h1 + *');
      await expect(line, href).toBeVisible();
      const time = line.locator(`time[datetime="${updated}"]`);
      await expect(time, href).toHaveCount(1);
      await expect(time, href).toHaveText(longDate.format(new Date(`${updated}T00:00:00Z`)));
      await expect(line, href).toHaveText(
        `${ui.updated} ${longDate.format(new Date(`${updated}T00:00:00Z`))}`,
      );
      await expect(page.getByRole('main').locator('time'), href).toHaveCount(1);
    }
  });

  test('the footer links lead to both legal pages @no-js', async ({ page }) => {
    for (const { label, href } of ui.footer.legalLinks) {
      await page.goto('/');
      await page.getByRole('contentinfo').getByRole('link', { name: label }).click();
      await expect(page).toHaveURL(href);
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    }
  });
});
