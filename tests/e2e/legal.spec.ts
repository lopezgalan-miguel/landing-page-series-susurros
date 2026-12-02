import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { analyticsSettings, expectSoundPage, siteOrigin, ui } from './support';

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
    const text = (await main.innerText()).replace(/\s+/g, ' ');
    // Frases (también cada elemento de lista) y bloques (párrafo o lista entera) del cuerpo: lo
    // que se afirma tiene que ir junto, no en cualquier parte de la página.
    const sentences = (await main.innerText())
      .split(/\n+|(?<=[.!?])\s+/)
      .map((s) => s.replace(/\s+/g, ' ').trim())
      .filter(Boolean);
    const blocks = (
      await main.locator('p, ul, ol').evaluateAll((els) => els.map((el) => el.textContent ?? ''))
    ).map((b) => b.replace(/\s+/g, ' '));
    const negated = /(^|[^\p{L}])(no|ni|ningun[ao]?|sin|tampoco|nunca)(?![\p{L}])/iu;
    const someSentence = (...parts: RegExp[]) =>
      sentences.filter((s) => parts.every((part) => part.test(s)));
    const someBlock = (...parts: RegExp[]) =>
      blocks.some((b) => parts.every((part) => part.test(b)));

    // Herramienta y servidor propio.
    expect(text).toMatch(/Umami/);
    expect(someBlock(/Umami/, /autoalojad/i)).toBe(true);
    expect(text).toMatch(/servidor propio/i);

    // Plazo: 25 meses como máximo, nunca sin límite.
    expect(someSentence(/25 meses/, /máximo/i)).not.toHaveLength(0);
    expect(text).not.toMatch(/indefinid|sin l[ií]mite/i);

    // Cookies: ninguna, ni propias ni de terceros, y nada se afirma usarlas.
    expect(someSentence(/cookies/i, /propias/i, negated)).not.toHaveLength(0);
    expect(someSentence(/cookies/i, /terceros/i, negated)).not.toHaveLength(0);
    expect(text).not.toMatch(
      /(?<!\b(no|ni|tampoco) )\b(usa|utiliza|instala|emplea|guarda)n? (\p{L}+ )?cookies/iu,
    );
    // Sin identificadores persistentes: la mención siempre es en negativo.
    const identifiers = someSentence(/identificadores? persistentes?/i);
    expect(identifiers).not.toHaveLength(0);
    for (const sentence of identifiers) expect(sentence).toMatch(negated);

    // Qué se mide: las visitas y los clics en los dos botones, con los textos de la interfaz.
    expect(text).toMatch(/visitas/i);
    expect(text).toContain(ui.amazon.label);
    expect(text).toContain(ui.bookActions.excerpt);

    // Qué datos: los de la visita juntos y, en los clics, libro, formato y posición.
    expect(
      someBlock(
        /procedencia/i,
        /navegador/i,
        /sistema operativo/i,
        /dispositivo/i,
        /idioma/i,
        /país/i,
      ),
    ).toBe(true);
    expect(someBlock(/clic/i, /libro/i, /formato/i, /posición/i)).toBe(true);
    expect(text).toMatch(
      /(IP[^.]*no (se )?(guarda|almacena|conserva))|(no (se )?(guarda|almacena|conserva)[^.]*IP)/i,
    );

    // Amazon Attribution: identifica el libro y la posición, no al visitante.
    expect(someBlock(/Amazon Attribution/, /libro/i, /posición/i, /visitante/i, negated)).toBe(
      true,
    );

    // Lo antiguo ya no es verdad y no puede quedar.
    expect(text).not.toMatch(/no se mide nada/i);
    expect(text).not.toMatch(/antes de activar/i);
    expect(text).not.toMatch(/no hay analítica/i);
    expect(text).not.toMatch(/no usa ninguna herramienta/i);
    expect(text).not.toMatch(/dominios ajenos/i);
    expect(text).not.toMatch(/no se conserva ningún dato/i);

    await expectSoundPage(page, '/privacidad/');
  });

  test('the privacy page headings start at h2 and never skip a level @no-js', async ({ page }) => {
    await page.goto('/privacidad/');
    const levels = await page
      .getByRole('main')
      .locator('h1, h2, h3, h4, h5, h6')
      .evaluateAll((els) => els.map((el) => Number(el.tagName.slice(1))));
    expect(levels[0]).toBe(1);
    expect(levels.filter((l) => l === 1)).toHaveLength(1);
    expect(levels.length).toBeGreaterThanOrEqual(6);
    for (let i = 1; i < levels.length; i++)
      expect(levels[i] - levels[i - 1]).toBeLessThanOrEqual(1);
    expect(levels[1]).toBe(2);
  });

  test('the privacy source is current, has a short description and no domain', () => {
    const raw = readFileSync(
      new URL('../../src/content/legal/privacidad.md', import.meta.url),
      'utf8',
    );
    expect(legalUpdated('/privacidad/')).toBe('2026-12-02');
    const description = /^description:\s*(.+?)\s*$/m.exec(raw)?.[1] ?? '';
    expect(description.length).toBeGreaterThan(0);
    expect(description.length).toBeLessThanOrEqual(155);
    expect(raw).not.toMatch(/https?:\/\/(?!www\.amazon\.es|micllorente\.com)/);
    // Ni el dominio ni los datos de la analítica: solo viven en astro.config.mjs.
    expect(raw).not.toContain(new URL(siteOrigin).host);
    expect(raw).not.toContain(new URL(analyticsSettings.endpoint).host);
    expect(raw).not.toContain(analyticsSettings.websiteId);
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
