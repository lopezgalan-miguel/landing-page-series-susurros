import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import {
  attrOf,
  buildCopy,
  buildWithSiteFlag,
  canonicalsOf,
  configPath,
  copyProject,
  decodeEntities,
  listFiles,
  markedUi,
  metaContentOf,
  pagePathOf,
  readSite,
  readableAttributesOf,
  readUi,
  removeDir,
  replaceSiteInCopy,
  root,
  stringsOf,
  tagsOf,
  textNodesOf,
  titlesOf,
  writeFileInCopy,
  writeUiInCopy,
  type BuildResult,
} from './support/project';

// Pruebas que compilan el sitio con otros valores o leen el código fuente. No usan el navegador:
// corren una sola vez, en el proyecto `build` de playwright.config.ts.
// Criterios (docs/specs/001-esqueleto.md): el canonical de todas las páginas cambia con `site`
// sin tocar ninguna plantilla; el dominio no aparece en src/; ningún texto en las plantillas.

const site = readSite();
const domain = new URL(site).hostname;
const otherSite = 'https://otro-dominio.test';

// En orden y en un solo worker: las compilaciones con --site comparten la caché .astro/ del proyecto.
test.describe.configure({ mode: 'default', timeout: 180_000 });

// Cada página generada tiene un único canonical, absoluto, que apunta a su propia ruta en `site`.
const expectCanonicalsOn = (result: BuildResult, expectedSite: string) => {
  expect(result.status, result.output).toBe(0);
  const pages = result.pages.map((file) => path.relative(result.outDir, file)).sort();
  expect(pages).toContain('index.html');

  for (const file of result.pages) {
    const html = readFileSync(file, 'utf8');
    const expected = new URL(pagePathOf(result.outDir, file), expectedSite).href;
    expect(canonicalsOf(html), path.relative(result.outDir, file)).toEqual([expected]);
  }
};

test.describe('canonical follows the configured site', () => {
  test('the current build uses the site of astro.config', () => {
    expect(site).toBe('https://example.com');
  });

  test('building with --site moves every canonical to the new domain', () => {
    const result = buildWithSiteFlag(otherSite);
    try {
      expectCanonicalsOn(result, otherSite);
      for (const file of result.pages) {
        const html = readFileSync(file, 'utf8');
        // Ningún resto del dominio anterior en ninguna página.
        expect(html, path.relative(result.outDir, file)).not.toContain(domain);
      }
    } finally {
      removeDir(path.dirname(result.outDir));
    }
  });

  test('changing site in astro.config (and nothing else) moves every canonical', () => {
    const dir = copyProject();
    try {
      const templatesBefore = listFiles(path.join(dir, 'src'))
        .map((file) => [file, readFileSync(file, 'utf8')] as const)
        .filter(([file]) => /\.(astro|ts|js|mjs|json|css)$/.test(file));

      replaceSiteInCopy(dir, 'https://lectores.test');
      const result = buildCopy(dir);
      expectCanonicalsOn(result, 'https://lectores.test');
      for (const file of result.pages) {
        expect(readFileSync(file, 'utf8')).not.toContain(domain);
      }
      // No hizo falta tocar ninguna plantilla ni archivo de src/.
      for (const [file, source] of templatesBefore) {
        expect(readFileSync(file, 'utf8'), file).toBe(source);
      }
    } finally {
      removeDir(dir);
    }
  });

  test('keeps the path of each page when the site has a trailing slash', () => {
    const result = buildWithSiteFlag(`${otherSite}/`);
    try {
      expectCanonicalsOn(result, otherSite);
      for (const file of result.pages) {
        for (const href of canonicalsOf(readFileSync(file, 'utf8'))) {
          expect(href.slice('https://'.length)).not.toContain('//');
        }
      }
    } finally {
      removeDir(path.dirname(result.outDir));
    }
  });
});

// Una página cualquiera que use Base, en una ruta anidada de una copia del proyecto.
const probePage = {
  file: 'src/pages/prueba/pagina-anidada.astro',
  path: '/prueba/pagina-anidada/',
  title: 'Página de prueba anidada',
  description: 'Descripción propia de la página de prueba anidada.',
  content: 'Contenido propio de la página de prueba.',
};
const probeSource = `---
import Base from '../../layouts/Base.astro';
---

<Base title="${probePage.title}" description="${probePage.description}">
  <p id="contenido-de-prueba">${probePage.content}</p>
</Base>
`;

test.describe('any page that uses Base', () => {
  test('gets its own title, description and canonical, and its content inside main', () => {
    const dir = copyProject();
    try {
      writeFileInCopy(dir, probePage.file, probeSource);
      replaceSiteInCopy(dir, 'https://lectores.test');
      const result = buildCopy(dir);
      // Todas las páginas, también la anidada, apuntan a sí mismas en el nuevo dominio.
      expectCanonicalsOn(result, 'https://lectores.test');

      const file = path.join(result.outDir, 'prueba/pagina-anidada/index.html');
      expect(result.pages).toContain(file);
      const html = readFileSync(file, 'utf8');
      expect(canonicalsOf(html)).toEqual([`https://lectores.test${probePage.path}`]);

      // Base usa sus props, no los textos de la portada.
      const ui = readUi();
      expect(titlesOf(html).map((title) => decodeEntities(title.trim()))).toEqual([
        probePage.title,
      ]);
      expect(metaContentOf(html, 'description').map(decodeEntities)).toEqual([
        probePage.description,
      ]);
      expect(decodeEntities(html)).not.toContain(ui.home.title);
      expect(decodeEntities(html)).not.toContain(ui.home.description);

      // El mismo layout: lang, enlace de salto antes de main y el slot dentro de main.
      const htmlTags = tagsOf(html, 'html');
      expect(htmlTags).toHaveLength(1);
      expect(attrOf(htmlTags[0], 'lang')).toBe('es');
      const mains = tagsOf(html, 'main');
      expect(mains).toHaveLength(1);
      const mainId = attrOf(mains[0], 'id');
      expect(mainId).toBeTruthy();
      const skip = tagsOf(html, 'a').find((tag) => attrOf(tag, 'href') === `#${mainId}`);
      expect(skip).toBeDefined();
      expect(html.indexOf(skip ?? '')).toBeLessThan(html.search(/<main\b/i));
      const main = html.match(/<main\b[^>]*>([\s\S]*?)<\/main>/i)?.[1] ?? '';
      expect(main).toContain('id="contenido-de-prueba"');
      expect(decodeEntities(main)).toContain(probePage.content);
    } finally {
      removeDir(dir);
    }
  });
});

test.describe('domain only in astro.config', () => {
  test('the domain of site does not appear in any file of src/ or public/', () => {
    const offending = ['src', 'public']
      .map((folder) => path.join(root, folder))
      .filter((folder) => existsSync(folder))
      .flatMap((folder) => listFiles(folder))
      .filter((file) => !/\.(woff2?|png|jpe?g|webp|avif|gif|ico)$/i.test(file))
      .filter((file) => readFileSync(file, 'utf8').includes(domain))
      .map((file) => path.relative(root, file));
    expect(offending).toEqual([]);
  });

  test('the domain appears exactly once in astro.config, as the value of site', () => {
    const source = readFileSync(configPath(), 'utf8');
    expect(source.split(domain).length - 1).toBe(1);
  });
});

// Las plantillas de esta tarea no escriben ningún texto: todos salen de src/content/ui.json.
const templates = ['src/layouts/Base.astro', 'src/pages/index.astro'];

// Quita el frontmatter, los comentarios y las expresiones {…} y deja el marcado.
const markupOf = (source: string) =>
  source
    .replace(/^---[\s\S]*?\n---/, '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<script\b[\s\S]*?<\/script>/gi, '')
    .replace(/<style\b[\s\S]*?<\/style>/gi, '')
    .replace(/\{[^{}]*\}/g, '{}');

// Atributos con texto para personas: si van escritos a mano, son texto visible o leído.
const textAttributes = ['title', 'alt', 'aria-label', 'placeholder', 'content'];

test.describe('no texts in Base.astro and index.astro', () => {
  for (const template of templates) {
    test(`${template} has no literal text between tags`, () => {
      const markup = markupOf(readFileSync(path.join(root, template), 'utf8'));
      const texts = [...markup.matchAll(/>([^<>]*)</g)]
        .map((match) => match[1].replace(/\{\}/g, '').trim())
        .filter((text) => /\p{L}/u.test(text));
      expect(texts).toEqual([]);
    });

    test(`${template} has no literal human-readable attribute values`, () => {
      const markup = markupOf(readFileSync(path.join(root, template), 'utf8'));
      const literals: string[] = [];
      for (const name of textAttributes) {
        for (const match of markup.matchAll(new RegExp(`\\s${name}\\s*=\\s*"([^"]*)"`, 'g'))) {
          literals.push(`${name}="${match[1]}"`);
        }
      }
      // Excepciones que no son texto: viewport y color del tema.
      const allowed = ['content="width=device-width, initial-scale=1"', 'content="#100c0d"'];
      expect(literals.filter((literal) => !allowed.includes(literal))).toEqual([]);
    });

    test(`${template} does not copy any text of ui.json`, () => {
      const source = readFileSync(path.join(root, template), 'utf8');
      const strings: string[] = [];
      const collect = (value: unknown) => {
        if (typeof value === 'string') strings.push(value);
        else if (value && typeof value === 'object') Object.values(value).forEach(collect);
      };
      collect(readUi());
      const copied = strings.filter((text) => /\p{L}{3}/u.test(text) && source.includes(text));
      expect(copied).toEqual([]);
    });
  }

  test('Base.astro builds the canonical with absoluteUrl from src/lib/urls.ts and Astro.site', () => {
    const source = readFileSync(path.join(root, 'src/layouts/Base.astro'), 'utf8');
    expect(source).toMatch(
      /import\s*\{[^}]*\babsoluteUrl\b[^}]*\}\s*from\s*['"][./]*lib\/urls(\.ts)?['"]/,
    );
    expect(source).toContain('Astro.site');
    expect(source).toMatch(/import\s+['"][./]*styles\/global\.css['"]/);
  });

  test('every text of the built home page comes from ui.json, escaped as text', () => {
    // Cada texto de ui.json se cambia por otro único; algunos llevan caracteres que hay que
    // escapar, para que un set:html o un atributo sin escapar se note.
    const dir = copyProject();
    try {
      const original = readUi(dir);
      const ui = markedUi(original, {
        'home.title': 'Título de prueba & «comillas» <b>',
        'home.description':
          'Descripción de prueba con "comillas dobles", \'simples\' & <etiqueta>.',
        'home.heading': 'Titular de prueba <em>sin cursiva</em>',
        'home.text': 'Texto provisional de prueba con <script>y etiquetas</script> & ampersand.',
        skipLink: 'Ir directamente al contenido & más',
      });
      writeUiInCopy(dir, ui);

      const result = buildCopy(dir);
      expect(result.status, result.output).toBe(0);
      const html = readFileSync(path.join(result.outDir, 'index.html'), 'utf8');

      expect(titlesOf(html).map((title) => decodeEntities(title.trim()))).toEqual([ui.home.title]);
      expect(metaContentOf(html, 'description').map(decodeEntities)).toEqual([ui.home.description]);

      const texts = textNodesOf(html);
      for (const expected of [ui.home.title, ui.home.heading, ui.home.text, ui.skipLink]) {
        expect(texts, expected).toContain(expected);
      }
      // Los caracteres especiales del texto llegan escapados, no como etiquetas.
      expect(html).not.toMatch(/<em>sin cursiva<\/em>/);
      expect(html).not.toMatch(/<script>y etiquetas<\/script>/);

      // Ningún texto de la página, ni ningún atributo legible, está escrito fuera de ui.json.
      const allowed = new Set(stringsOf(ui));
      expect(texts.filter((text) => !allowed.has(text))).toEqual([]);
      expect(readableAttributesOf(html).filter((text) => !allowed.has(text))).toEqual([]);

      // Y no queda ninguno de los textos originales.
      const text = decodeEntities(html);
      for (const old of stringsOf(original).filter((value) => /\p{L}{3}/u.test(value))) {
        expect(text, old).not.toContain(old);
      }
    } finally {
      removeDir(dir);
    }
  });
});
