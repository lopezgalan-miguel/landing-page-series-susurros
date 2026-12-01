import { readFileSync } from 'node:fs';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

// Textos de interfaz, para no copiarlos en las pruebas.
export const ui = JSON.parse(
  readFileSync(new URL('../../src/content/ui.json', import.meta.url), 'utf8'),
);

export const books = [
  { slug: 'susurros-de-terror', title: 'Susurros de terror', stories: 10 },
  { slug: 'lamentos-de-terror', title: 'Lamentos de terror', stories: 7 },
];

// Lo justo de src/content/series/serie.yaml para reconocer la portada y el autor.
export const series = {
  tagline: 'El miedo tiene voz.',
  phrase: 'Del miedo que se esconde en lo cotidiano al horror psicológico y sobrenatural.',
  author: 'Mic Llorente',
};

// Lo que toda página tiene que cumplir: un solo h1, cabecera y pie, metadatos, sin
// desplazamiento horizontal y axe sin violaciones serias.
export async function expectSoundPage(page: Page, path: string) {
  await expect(page.locator('html')).toHaveAttribute('lang', 'es');
  await expect(page.locator('h1')).toHaveCount(1);
  await expect(page.getByRole('banner')).toBeVisible();
  await expect(page.getByRole('contentinfo')).toBeVisible();
  await expect(page).toHaveTitle(/\S/);
  await expect(page.locator('meta[name="description"]')).toHaveAttribute('content', /\S/);
  const canonical = await page.locator('link[rel="canonical"]').getAttribute('href');
  expect(new URL(canonical ?? '').pathname).toBe(path);

  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);

  // axe se ejecuta como script en la página: sin JavaScript no puede correr.
  if (test.info().project.use.javaScriptEnabled === false) return;
  const { violations } = await new AxeBuilder({ page }).analyze();
  const serious = violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
  expect(serious.map((v) => v.id)).toEqual([]);
}

// Registra las peticiones a otros dominios mientras carga la página.
export function foreignRequests(page: Page): string[] {
  const foreign: string[] = [];
  page.on('request', (request) => {
    if (new URL(request.url()).hostname !== 'localhost') foreign.push(request.url());
  });
  return foreign;
}
