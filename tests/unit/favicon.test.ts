import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { experimental_AstroContainer as AstroContainer } from 'astro/container';
import { beforeAll, describe, expect, it } from 'vitest';
import config from '../../astro.config.mjs';
import Base from '../../src/layouts/Base.astro';
import NotFoundPage from '../../src/pages/404.astro';
import HomePage from '../../src/pages/index.astro';

// Favicon (docs/architecture/frontend.md: «public/ favicon e imágenes de Open Graph»).
// Sin favicon ni <link rel="icon">, el navegador pide /favicon.ico, recibe un 404 y la consola
// muestra «Failed to load resource». Cada página declara su icono y el archivo sale de public/.

const root = fileURLToPath(new URL('../../', import.meta.url));
const publicDir = path.join(root, 'public');

// Tipos MIME válidos de cada formato de favicon aceptado (el ICO tiene dos nombres de uso común).
const mimesOf: Record<string, string[]> = {
  '.svg': ['image/svg+xml'],
  '.ico': ['image/x-icon', 'image/vnd.microsoft.icon'],
  '.png': ['image/png'],
};

const pages: { name: string; html: () => string }[] = [];
let baseHtml = '';
let homeHtml = '';
let notFoundHtml = '';

beforeAll(async () => {
  // `site` sale de astro.config: el dominio no se copia en la prueba.
  const container = await AstroContainer.create({ astroConfig: { site: config.site } });
  const request = (pathname: string) => new Request(new URL(pathname, config.site));
  baseHtml = await container.renderToString(Base, {
    props: { title: 'Título', description: 'Descripción' },
    request: request('/cualquier-ruta/'),
  });
  homeHtml = await container.renderToString(HomePage, { request: request('/') });
  notFoundHtml = await container.renderToString(NotFoundPage, { request: request('/404') });
});

pages.push(
  { name: 'Base', html: () => baseHtml },
  { name: 'home page (/)', html: () => homeHtml },
  { name: '404 page', html: () => notFoundHtml },
);

const headOf = (html: string) => html.match(/<head\b[^>]*>([\s\S]*?)<\/head>/)?.[1] ?? '';
const linkTags = (html: string) => headOf(html).match(/<link\b[^>]*>/g) ?? [];
const attr = (tag: string, name: string) =>
  tag.match(new RegExp(`\\s${name}\\s*=\\s*"([^"]*)"`))?.[1];
// Enlaces cuyo rel incluye la palabra «icon» (icon, shortcut icon, apple-touch-icon no cuenta).
const iconLinks = (html: string) =>
  linkTags(html).filter((tag) =>
    (attr(tag, 'rel') ?? '').toLowerCase().split(/\s+/).includes('icon'),
  );

const faviconFiles = () =>
  existsSync(publicDir)
    ? readdirSync(publicDir).filter((name) => /^favicon\.(svg|ico|png)$/.test(name))
    : [];

describe('favicon file in public/', () => {
  it('public/ exists', () => {
    expect(existsSync(publicDir) && statSync(publicDir).isDirectory()).toBe(true);
  });

  it('has at least one favicon (favicon.svg, favicon.ico or favicon.png)', () => {
    expect(faviconFiles().length).toBeGreaterThanOrEqual(1);
  });

  it('every favicon is a valid, non-empty image of its format', () => {
    const files = faviconFiles();
    expect(files.length).toBeGreaterThanOrEqual(1);
    for (const name of files) {
      const bytes = readFileSync(path.join(publicDir, name));
      expect(bytes.length, name).toBeGreaterThan(0);
      const ext = path.extname(name);
      if (ext === '.ico') {
        expect([...bytes.subarray(0, 4)], name).toEqual([0, 0, 1, 0]);
        // Al menos una imagen en el directorio (cabecera de 6 bytes + 16 por entrada).
        const count = bytes.readUInt16LE(4);
        expect(count, `${name}: imágenes del ICO`).toBeGreaterThanOrEqual(1);
        expect(bytes.length, name).toBeGreaterThan(6 + 16 * count);
      }
      if (ext === '.png') {
        expect([...bytes.subarray(0, 8)], name).toEqual([137, 80, 78, 71, 13, 10, 26, 10]);
        // Primer bloque IHDR con ancho y alto mayores que cero.
        expect(bytes.subarray(12, 16).toString('latin1'), name).toBe('IHDR');
        expect(bytes.readUInt32BE(16), `${name}: ancho`).toBeGreaterThan(0);
        expect(bytes.readUInt32BE(20), `${name}: alto`).toBeGreaterThan(0);
      }
      if (ext === '.svg') {
        const svg = bytes.toString('utf8');
        expect(svg, name).toMatch(/<svg\b[^>]*\sxmlns="http:\/\/www\.w3\.org\/2000\/svg"/);
        const viewBox = svg.match(/<svg\b[^>]*\sviewBox="([^"]+)"/)?.[1] ?? '';
        // viewBox con cuatro números y ancho y alto positivos: un «0 0 0 0» no dibuja nada.
        const box = viewBox
          .trim()
          .split(/[\s,]+/)
          .map(Number);
        expect(box, `${name}: viewBox`).toHaveLength(4);
        expect(box.every(Number.isFinite), `${name}: viewBox`).toBe(true);
        expect(box[2] > 0 && box[3] > 0, `${name}: viewBox`).toBe(true);
        // Dibuja algo: un <svg></svg> vacío es válido, pero la pestaña sale en blanco.
        expect(svg, name).toMatch(/<(path|rect|circle|ellipse|polygon|polyline|line|text)\b/);
        expect(svg.trim().endsWith('</svg>'), name).toBe(true);
      }
    }
  });

  it('SVG favicons load nothing else: no scripts and no external references', () => {
    for (const name of faviconFiles().filter((file) => file.endsWith('.svg'))) {
      const svg = readFileSync(path.join(publicDir, name), 'utf8');
      expect(svg, name).not.toMatch(/<script\b/i);
      expect(svg, name).not.toMatch(/\son\w+\s*=/i);
      // El único http(s) permitido es el espacio de nombres de SVG.
      const urls = [...svg.matchAll(/https?:\/\/[^\s"')]+/g)].map((match) => match[0]);
      expect(
        urls.filter((url) => !/^http:\/\/www\.w3\.org\//.test(url)),
        name,
      ).toEqual([]);
      expect(svg, name).not.toMatch(/@import|url\(/i);
    }
  });
});

describe('favicon declared in the head', () => {
  for (const page of pages) {
    describe(page.name, () => {
      it('declares at least one <link rel="icon"> inside <head>', () => {
        expect(iconLinks(page.html()).length).toBeGreaterThanOrEqual(1);
      });

      it('declares each icon only once', () => {
        const hrefs = iconLinks(page.html()).map((tag) => attr(tag, 'href'));
        expect(hrefs.length).toBeGreaterThanOrEqual(1);
        expect(new Set(hrefs).size, hrefs.join(', ')).toBe(hrefs.length);
      });

      it('has no icon link outside <head>', () => {
        const all = (page.html().match(/<link\b[^>]*>/g) ?? []).filter((tag) =>
          (attr(tag, 'rel') ?? '').toLowerCase().split(/\s+/).includes('icon'),
        );
        expect(all).toEqual(iconLinks(page.html()));
      });

      it('points every icon to a root-relative path of the site, not to another domain', () => {
        const links = iconLinks(page.html());
        expect(links.length).toBeGreaterThanOrEqual(1);
        for (const tag of links) {
          const href = attr(tag, 'href') ?? '';
          // Ruta del propio sitio («/favicon.svg»): ni dominio, ni «//», ni ruta relativa.
          expect(href, tag).toMatch(/^\/[^/]/);
          expect(href, tag).not.toMatch(/^[a-z]+:/i);
        }
      });

      it('points every icon to a file that exists in public/', () => {
        const links = iconLinks(page.html());
        expect(links.length).toBeGreaterThanOrEqual(1);
        for (const tag of links) {
          const href = (attr(tag, 'href') ?? '').split(/[?#]/)[0];
          const file = path.join(publicDir, decodeURIComponent(href));
          expect(file.startsWith(publicDir + path.sep), tag).toBe(true);
          expect(existsSync(file) && statSync(file).isFile(), `${tag} → ${file}`).toBe(true);
        }
      });

      it('gives every icon the MIME type of its file, when it declares one', () => {
        const links = iconLinks(page.html());
        expect(links.length).toBeGreaterThanOrEqual(1);
        for (const tag of links) {
          const href = (attr(tag, 'href') ?? '').split(/[?#]/)[0];
          const expected = mimesOf[path.extname(href).toLowerCase()];
          expect(expected, `${tag}: formato no aceptado`).toBeDefined();
          const type = attr(tag, 'type');
          if (type !== undefined) expect(expected, tag).toContain(type.toLowerCase());
        }
      });
    });
  }

  it('declares the same icons on every page', () => {
    const hrefs = (html: string) => iconLinks(html).map((tag) => attr(tag, 'href'));
    expect(hrefs(baseHtml).length).toBeGreaterThanOrEqual(1);
    expect(hrefs(homeHtml)).toEqual(hrefs(baseHtml));
    expect(hrefs(notFoundHtml)).toEqual(hrefs(baseHtml));
  });
});
