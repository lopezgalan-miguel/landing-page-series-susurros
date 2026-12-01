import { readFileSync } from 'node:fs';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

// Textos de interfaz, para no copiarlos en las pruebas.
export const ui = JSON.parse(
  readFileSync(new URL('../../src/content/ui.json', import.meta.url), 'utf8'),
);

// Libros de la serie por `number` (src/content/books/), con lo que comprueban las pruebas.
export const books = [
  {
    slug: 'susurros-de-terror',
    title: 'Susurros de terror',
    stories: 10,
    eyebrow: 'Libro 1 · Diez relatos',
    summary:
      'Una cena, un trayecto en tren, un café. Diez relatos en los que basta una decisión equivocada para que lo cotidiano empiece a dar miedo.',
    coverAlt: 'Portada de Susurros de terror',
    amazon: 'https://www.amazon.es/dp/B0FVQFTXS6',
    excerpt: 'https://micllorente.com/books/susurros-de-terror#fragment',
  },
  {
    slug: 'lamentos-de-terror',
    title: 'Lamentos de terror',
    stories: 7,
    eyebrow: 'Libro 2 · Siete relatos',
    summary:
      'Un año después, una puerta se abre sola en la noche de Samhain. Al otro lado, una voz conocida trae siete historias de culpa, pérdida y horror sobrenatural.',
    coverAlt: 'Portada de Lamentos de terror',
    amazon: 'https://www.amazon.es/dp/B0HN65S3HJ',
    excerpt: 'https://micllorente.com/books/lamentos-de-terror#fragment',
  },
];

// Textos de la serie (src/content/series/serie.yaml) que comprueban las pruebas: una sola fuente
// para la portada, las páginas de libro y la del autor. El lema va sin marcas, como se lee.
export const series = {
  tagline: 'El miedo tiene voz.',
  eyebrow: 'Relatos de terror',
  // hero.text tal como se lee: cursivas sin asteriscos y el salto de línea como espacio.
  heroText: 'Susurros de terror y Lamentos de terror. Dos libros de Mic Llorente.',
  description: 'Del miedo que se esconde en lo cotidiano al horror psicológico y sobrenatural.',
  seo: {
    title: 'El miedo tiene voz · Mic Llorente',
    description:
      'Descubre Susurros de terror y Lamentos de terror, dos libros de Mic Llorente. Lee un fragmento y encuentra tu próxima lectura de terror.',
  },
  // author: la frase fija tal como se lee, sin asteriscos (lleva dos cursivas, los títulos).
  author: {
    name: 'Mic Llorente',
    phrase:
      'Mic Llorente es el autor de Susurros de terror y Lamentos de terror, dos libros de relatos de terror.',
    profiles: [{ name: 'Web del autor', url: 'https://micllorente.com/' }],
  },
  // owner: los datos del titular del aviso legal, marcadores provisionales hasta la fase 0.
  owner: {
    name: 'Pendiente: nombre y apellidos o razón social del titular',
    taxId: 'Pendiente: NIF del titular',
    address: 'Pendiente: domicilio del titular',
    email: 'Pendiente: correo electrónico de contacto',
  },
};

// Páginas legales (src/content/legal/): ruta, título (que es también el h1) y `updated`.
export const legal = {
  notice: { path: '/aviso-legal/', title: 'Aviso legal', updated: '2026-12-01' },
  privacy: { path: '/privacidad/', title: 'Privacidad', updated: '2026-12-01' },
};

// Lo que toda página tiene que cumplir: un solo h1, cabecera y pie, metadatos, sin
// desplazamiento horizontal, sin peticiones a otros dominios y axe sin violaciones serias.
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
    const url = new URL(request.url());
    if (url.hostname !== 'localhost') foreign.push(request.url());
  });
  return foreign;
}
