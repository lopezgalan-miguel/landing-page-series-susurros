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
  // La 404 (T8) es una página más: su canonical también sigue a `site`.
  expect(pages).toContain('404.html');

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

// Componentes de la cabecera y el pie (T7), con nombres en inglés (ADR-015).
const components = [
  'src/components/Brand.astro',
  'src/components/Header.astro',
  'src/components/Footer.astro',
];

// Las plantillas no escriben ningún texto: todos salen de src/content/ui.json.
const templates = [
  'src/layouts/Base.astro',
  'src/pages/index.astro',
  'src/pages/404.astro',
  ...components,
];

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

test.describe('no texts in the templates', () => {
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

// Bloques del HTML generado, sin navegador.
const blocksOf = (html: string, tag: string): string[] =>
  [...html.matchAll(new RegExp(`<${tag}\\b[^>]*>[\\s\\S]*?</${tag}>`, 'gi'))].map(
    (match) => match[0],
  );
const anchorsOf = (html: string) =>
  [...html.matchAll(/<a\b((?:[^>"']|"[^"]*"|'[^']*')*)>([\s\S]*?)<\/a>/gi)].map((match) => ({
    tag: `<a${match[1]}>`,
    text: decodeEntities(match[2].replace(/<[^>]+>/g, ' '))
      .replace(/\s+/g, ' ')
      .trim(),
  }));

// Página 404 (T8): sus textos salen de ui.json (notFound) y su canonical, de `site`. Se compila
// una copia con todos los textos cambiados y otro dominio: una 404 con los textos copiados a mano,
// o con el canonical de la portada, se nota aquí aunque coincida con el ui.json actual.
test.describe('404 page built from ui.json', () => {
  test('every text of the built 404 page comes from ui.json and its canonical from site', () => {
    const dir = copyProject();
    try {
      const original = readUi(dir);
      const ui = markedUi(original, {
        'notFound.title': 'Título 404 de prueba & «comillas» <b>',
        'notFound.description': 'Descripción 404 con "comillas dobles", \'simples\' & <etiqueta>.',
        'notFound.heading': 'Titular 404 de prueba <em>sin cursiva</em>',
        'notFound.text': 'Texto 404 de prueba con <script>y etiquetas</script> & ampersand.',
        'notFound.homeLink': 'Enlace 404 de prueba & «portada»',
      });
      writeUiInCopy(dir, ui);
      replaceSiteInCopy(dir, 'https://lectores.test');

      const result = buildCopy(dir);
      expect(result.status, result.output).toBe(0);
      const file = path.join(result.outDir, '404.html');
      expect(result.pages).toContain(file);
      const html = readFileSync(file, 'utf8');

      // Metadatos propios de la 404, no los de la portada; canonical absoluto en el nuevo dominio.
      expect(titlesOf(html).map((title) => decodeEntities(title.trim()))).toEqual([
        ui.notFound.title,
      ]);
      expect(metaContentOf(html, 'description').map(decodeEntities)).toEqual([
        ui.notFound.description,
      ]);
      expect(canonicalsOf(html)).toEqual(['https://lectores.test/404/']);
      expect(html).not.toContain(domain);

      // Titular, texto y enlace dentro de main; el enlace es el único de main y lleva a /.
      const mains = blocksOf(html, 'main');
      expect(mains).toHaveLength(1);
      const mainTexts = textNodesOf(mains[0]);
      for (const expected of [ui.notFound.heading, ui.notFound.text, ui.notFound.homeLink]) {
        expect(mainTexts, expected).toContain(expected);
      }
      const h1 = mains[0].match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/gi) ?? [];
      expect(h1).toHaveLength(1);
      expect(textNodesOf(h1[0] ?? '')).toEqual([ui.notFound.heading]);
      const links = anchorsOf(mains[0]);
      expect(links.map(({ text }) => text)).toEqual([ui.notFound.homeLink]);
      expect(attrOf(links[0].tag, 'href')).toBe('/');

      // Los caracteres especiales llegan escapados, no como etiquetas.
      expect(html).not.toMatch(/<em>sin cursiva<\/em>/);
      expect(html).not.toMatch(/<script>y etiquetas<\/script>/);
      expect(html).not.toContain('«comillas» <b>');

      // Ningún texto de la página, ni ningún atributo legible, está escrito fuera de ui.json; y
      // la 404 no repite los textos de la portada.
      const allowed = new Set(stringsOf(ui));
      const texts = textNodesOf(html);
      expect(texts.filter((text) => !allowed.has(text))).toEqual([]);
      expect(readableAttributesOf(html).filter((text) => !allowed.has(text))).toEqual([]);
      for (const homeText of stringsOf(ui.home)) {
        expect(texts, homeText).not.toContain(homeText);
      }
      // Y no queda ninguno de los textos originales.
      const decoded = decodeEntities(html);
      for (const old of stringsOf(original).filter((value) => /\p{L}{3}/u.test(value))) {
        expect(decoded, old).not.toContain(old);
      }
    } finally {
      removeDir(dir);
    }
  });
});

test.describe('Brand, Header and Footer components', () => {
  test('exist in src/components with their English names', () => {
    for (const file of components) {
      expect(existsSync(path.join(root, file)), file).toBe(true);
    }
    // Ningún resto de los nombres antiguos del plan (ADR-015).
    const old = listFiles(path.join(root, 'src'))
      .map((file) => path.relative(root, file))
      .filter((file) => /(^|\/)(Cabecera|Pie|Marca)\.astro$/i.test(file));
    expect(old).toEqual([]);
  });

  test('have no <style> block and no inline style attribute: Tailwind utility classes', () => {
    for (const file of [...components, 'src/layouts/Base.astro']) {
      expect(existsSync(path.join(root, file)), file).toBe(true);
      const source = readFileSync(path.join(root, file), 'utf8').replace(/<!--[\s\S]*?-->/g, '');
      expect(source, file).not.toMatch(/<style\b/i);
      expect(source, file).not.toMatch(/\sstyle\s*=/i);
      expect(source, file).not.toMatch(/\sis:global\b/);
    }
    // Las clases de utilidad están en el marcado.
    for (const file of components) {
      const source = readFileSync(path.join(root, file), 'utf8');
      expect(source, file).toMatch(/\sclass(:list)?\s*=/);
    }
  });

  test('use the theme tokens by name, not their values copied as arbitrary values', () => {
    // Los tokens del mockup son el tema de Tailwind (ADR-016): bg-ink, text-paper, font-serif,
    // px-gutter, min-h-header, max-w-container… Copiar su valor (text-[#f3e9e1], px-[5.75vw],
    // font-['DM_Sans']) deja el componente fuera del tema. Los colores del mockup que no son
    // tokens (#0e0a0bd9, #da918372, #0c090a) sí pueden ir como valor arbitrario.
    const tokenValues = [
      /#f3e9e1/i,
      /#c1aeaa/i,
      /#ed9d99/i,
      /#8d2d39/i,
      /#100c0d/i,
      /#e5c3bd/i,
      /Instrument[\s_]Serif/i,
      /DM[\s_]Sans/i,
      /5\.75vw/,
      /(?<![\d.])75rem/,
      /(?<![\d.])5\.125rem/,
      /(?<![\d.])4\.5rem/,
      /(?<![\d.])4\.25rem/,
      /cubic-bezier/,
    ];
    for (const file of components) {
      expect(existsSync(path.join(root, file)), file).toBe(true);
      const source = readFileSync(path.join(root, file), 'utf8').replace(/<!--[\s\S]*?-->/g, '');
      const found = tokenValues.filter((value) => value.test(source)).map(String);
      expect(found, file).toEqual([]);
    }
  });

  test('keep their CSS in Tailwind classes: no CSS imports and no component rules in global.css', () => {
    for (const file of components) {
      expect(existsSync(path.join(root, file)), file).toBe(true);
      const source = readFileSync(path.join(root, file), 'utf8');
      expect(source, file).not.toMatch(/import\s+['"][^'"]+\.css(\?[^'"]*)?['"]/);
    }
    // La única hoja de estilos es global.css, y no tiene reglas de componentes: ni selectores de
    // clase (.site-header, .brand…) ni @apply. Solo tema, @font-face y base mínima.
    const sheets = listFiles(path.join(root, 'src'))
      .filter((file) => /\.(css|scss|sass|less)$/.test(file))
      .map((file) => path.relative(root, file));
    expect(sheets).toEqual(['src/styles/global.css']);
    const css = readFileSync(path.join(root, 'src/styles/global.css'), 'utf8').replace(
      /\/\*[\s\S]*?\*\//g,
      '',
    );
    const selectors = [...css.matchAll(/(?:^|[{};])\s*([^{};@]+?)\s*\{/g)].map((match) =>
      match[1].trim(),
    );
    expect(selectors.filter((selector) => /(^|[\s,>+~(])\.[A-Za-z_-]/.test(selector))).toEqual([]);
    expect(css).not.toMatch(/@apply\b/);
    // Y ningún componente queda maquetado desde la base con selectores de etiqueta.
    expect(selectors.filter((selector) => /\b(header|footer|nav)\b/.test(selector))).toEqual([]);
  });

  test('Base renders Header and Footer, and both render Brand', () => {
    const read = (file: string) => {
      expect(existsSync(path.join(root, file)), file).toBe(true);
      return readFileSync(path.join(root, file), 'utf8');
    };
    const base = read('src/layouts/Base.astro');
    expect(base).toMatch(/import\s+Header\s+from\s+['"][./]*components\/Header\.astro['"]/);
    expect(base).toMatch(/import\s+Footer\s+from\s+['"][./]*components\/Footer\.astro['"]/);
    expect(base).toMatch(/<Header\b/);
    expect(base).toMatch(/<Footer\b/);
    for (const file of ['src/components/Header.astro', 'src/components/Footer.astro']) {
      const source = read(file);
      expect(source, file).toMatch(/import\s+Brand\s+from\s+['"]\.\/Brand\.astro['"]/);
      expect(source, file).toMatch(/<Brand\b/);
    }
    // La marca no recibe nada: sus textos salen de ui.json.
    expect(read('src/components/Header.astro')).toMatch(/<Brand\s*\/>/);
    expect(read('src/components/Footer.astro')).toMatch(/<Brand\s*\/>/);
  });

  test('render every text from ui.json and mark as current only the entry of each page', () => {
    // Copia con todos los textos de ui.json cambiados, una segunda entrada de navegación que
    // apunta a una página de prueba y esa página. Así se ve que la cabecera recorre las entradas
    // de ui.json y que «actual» depende de la ruta de cada página, no de estar en /.
    const dir = copyProject();
    try {
      const marked = markedUi(readUi(dir), {
        'brand.label': 'Marca de prueba & «inicio»',
        'nav.label': 'Navegación de prueba',
      });
      const ui = {
        ...marked,
        nav: {
          ...marked.nav,
          items: [...marked.nav.items, { label: 'Entrada de prueba', href: probePage.path }],
        },
      };
      writeUiInCopy(dir, ui);
      writeFileInCopy(dir, probePage.file, probeSource);
      // Y una página que no tiene entrada en la navegación: ninguna entrada es la actual (ni la
      // primera ni «Inicio» por defecto). Así será la 404.
      writeFileInCopy(dir, 'src/pages/prueba/sin-entrada.astro', probeSource);
      const result = buildCopy(dir);
      expect(result.status, result.output).toBe(0);

      const pages = [
        { file: 'index.html', current: '/' },
        { file: 'prueba/pagina-anidada/index.html', current: probePage.path },
        { file: 'prueba/sin-entrada/index.html', current: null },
      ];
      for (const { file, current } of pages) {
        const html = readFileSync(path.join(result.outDir, file), 'utf8');

        const headers = blocksOf(html, 'header');
        expect(headers, file).toHaveLength(1);
        const navs = blocksOf(headers[0], 'nav');
        expect(navs, file).toHaveLength(1);
        expect(decodeEntities(attrOf(tagsOf(navs[0], 'nav')[0] ?? '', 'aria-label') ?? '')).toBe(
          ui.nav.label,
        );
        const items = anchorsOf(navs[0]);
        // Todas las entradas de ui.json, en orden, con su ruta.
        expect(
          items.map(({ tag, text }) => ({ label: text, href: attrOf(tag, 'href') })),
          file,
        ).toEqual(ui.nav.items);
        // Solo la de la página actual lleva aria-current="page"; «/» no cuenta como prefijo.
        expect(
          items.map(({ tag }) => attrOf(tag, 'aria-current') ?? null),
          file,
        ).toEqual(ui.nav.items.map(({ href }) => (href === current ? 'page' : null)));
        expect(html.match(/\saria-current\s*=/g) ?? [], file).toHaveLength(current ? 1 : 0);

        // La marca, en la cabecera y en el pie, con los textos de ui.json.
        const footers = blocksOf(html, 'footer');
        expect(footers, file).toHaveLength(1);
        for (const block of [headers[0], footers[0]]) {
          const brand = anchorsOf(block)[0];
          expect(brand, file).toBeDefined();
          expect(attrOf(brand.tag, 'href')).toBe('/');
          expect(decodeEntities(attrOf(brand.tag, 'aria-label') ?? '')).toBe(ui.brand.label);
          expect(brand.text).toContain(ui.brand.initials);
          expect(brand.text).toContain(ui.brand.name);
        }

        // Los textos legales, en orden y sin destino.
        const legal = anchorsOf(footers[0]).slice(1);
        expect(
          legal.map(({ text }) => text),
          file,
        ).toEqual(ui.footer.legalLinks.map(({ label }) => label));
        for (const { tag } of legal) expect(tag, file).not.toMatch(/\shref\b/i);
      }
    } finally {
      removeDir(dir);
    }
  });
});
