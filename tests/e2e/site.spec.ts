import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { booksDir, plainOf, readBooks, type Book, type BookData } from './support/books';
import { readStories, storiesDir, storiesOfBook, type Story } from './support/stories';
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

// Plantilla y componentes de la página de libro (PR-03): tampoco escriben textos; salen de las
// colecciones y de ui.json.
const bookTemplates = [
  'src/pages/[book].astro',
  'src/components/MediaBlock.astro',
  'src/components/BookSwitcher.astro',
  'src/components/AmazonButton.astro',
  'src/components/BookDetails.astro',
  'src/components/Faq.astro',
  'src/components/StoryCarousel.astro',
  'src/components/RichText.astro',
];

// Las plantillas no escriben ningún texto: todos salen de src/content/ui.json.
const templates = [
  'src/layouts/Base.astro',
  'src/pages/index.astro',
  'src/pages/404.astro',
  ...components,
  ...bookTemplates,
];

// Quita el frontmatter, los comentarios y las expresiones {…} y deja el marcado. Las expresiones
// se recorren con su profundidad y sus comillas: un {libros.map(({ id }) => (<li>…</li>))} anidado
// queda entero como {}, sin que el => o el código parezcan texto entre etiquetas.
const markupOf = (source: string) => {
  const markup = source
    .replace(/^---[\s\S]*?\n---/, '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<script\b[\s\S]*?<\/script>/gi, '')
    .replace(/<style\b[\s\S]*?<\/style>/gi, '');
  let result = '';
  let depth = 0;
  let quote: string | null = null;
  for (let index = 0; index < markup.length; index += 1) {
    const char = markup[index] ?? '';
    if (depth > 0) {
      if (quote) {
        if (char === '\\') index += 1;
        else if (char === quote) quote = null;
      } else if (char === "'" || char === '"' || char === '`') quote = char;
      else if (char === '{') depth += 1;
      else if (char === '}') {
        depth -= 1;
        if (depth === 0) result += '{}';
      }
    } else if (char === '{') depth = 1;
    else result += char;
  }
  return result;
};

// Atributos con texto para personas: si van escritos a mano, son texto visible o leído.
const textAttributes = ['title', 'alt', 'aria-label', 'placeholder', 'content'];

test.describe('no texts in the templates', () => {
  for (const template of templates) {
    test(`${template} has no literal text between tags`, () => {
      expect(existsSync(path.join(root, template)), template).toBe(true);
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
      // Sin comentarios: nombrar una sección en un comentario no es escribir su texto.
      const source = readFileSync(path.join(root, template), 'utf8')
        .replace(/<!--[\s\S]*?-->/g, '')
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/(^|\s)\/\/.*$/gm, '$1');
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

// Página de libro terminada (docs/specs/003-libro.md, tarea 13 del plan). Se compila una copia en
// la que cambian todos los textos de ui.json, de los dos libros y de sus relatos, con cursivas,
// saltos de línea y caracteres que hay que escapar, y en la que el primer libro tiene dos
// preguntas. En cada página de libro: el orden completo de las secciones (frontend.md, «Orden»),
// con las preguntas entre la ficha y el cierre; titulares sin saltos; y ningún texto ni atributo
// legible que no salga de src/content/ (ui.json o las colecciones). Una plantilla o un componente
// que escriba un texto, o que copie uno de los actuales, se nota aquí.

// Trozos de un texto de las colecciones tal como quedan en el HTML: la cursiva *…* y los saltos de
// línea parten el texto en nodos (<em>, <br>), cada uno con los espacios colapsados.
const fragmentsOf = (text: string): string[] =>
  text
    .split(/\*|\n/)
    .map((part) => part.replace(/\s+/g, ' ').trim())
    .filter((part) => /\p{L}/u.test(part));

const markedQuestions = [
  {
    question: 'Pregunta marcada uno con «comillas» & <b>etiqueta</b>',
    answer: 'Respuesta marcada uno con *cursiva de respuesta* y\nsegunda línea de respuesta',
  },
  {
    question: 'Pregunta marcada dos',
    answer: 'Respuesta marcada dos & <i>sin cursiva</i>',
  },
];

// Copia de los datos de un libro con cada texto cambiado por otro único (n es su posición en la
// serie). Las rutas de imagen, las ediciones, el fragmento y los números no cambian.
const markedBookData = (data: BookData, n: number, faq: BookData['faq']): BookData => ({
  ...data,
  title: `Libro marcado ${n} & «título»`,
  summary: `Resumen marcado ${n} con *cursiva del resumen ${n}* y <script>sin script</script>`,
  premise: {
    ...data.premise,
    alt: `Alt de premisa marcada ${n} & "comillas"`,
    eyebrow: `Antetítulo marcado ${n}`,
    heading: `Titular de premisa marcado ${n}`,
    text: `Texto de premisa marcado ${n}\nsegunda línea de premisa ${n}`,
    quote: `Cita marcada ${n} con *cursiva de cita ${n}*`,
  },
  closing: {
    ...data.closing,
    alt: `Alt de cierre marcado ${n}`,
    heading: `Titular de cierre marcado ${n}`,
    text: `Texto de cierre marcado ${n} con *otro libro en cursiva ${n}* & más`,
  },
  details: { ...data.details, genre: `Clase marcada ${n}` },
  faq,
});

const markedStoryData = (story: Story, n: number) => ({
  ...story.data,
  title: `Relato marcado ${n} «${story.data.order}»`,
  synopsis: `Sinopsis marcada ${n} con *cursiva de sinopsis ${n}*\ny salto ${n}`,
  alt: `Alt de relato marcado ${n}`,
});

interface MarkedSite {
  result: BuildResult;
  ui: ReturnType<typeof readUi>;
  books: Book[];
  stories: Story[];
  originals: string[];
}

// Compila la copia marcada una sola vez para todas las pruebas de este bloque.
let markedSite: MarkedSite | null = null;
let markedDir: string | null = null;

const buildMarkedSite = (): MarkedSite => {
  if (markedSite) return markedSite;
  const dir = copyProject();
  markedDir = dir;
  const originalUi = readUi(dir);
  const originalBooks = readBooks(dir);
  const originalStories = readStories(dir);
  const ui = markedUi(originalUi);
  writeUiInCopy(dir, ui);
  // JSON es YAML válido: así no hace falta un serializador de YAML.
  originalBooks.forEach((book, index) => {
    const data = markedBookData(book.data, index + 1, index === 0 ? markedQuestions : []);
    writeFileSync(path.join(booksDir(dir), `${book.id}.yaml`), JSON.stringify(data, null, 2));
  });
  originalStories.forEach((story, index) => {
    const file = path.join(storiesDir(dir), `${story.id}.md`);
    const body = readFileSync(file, 'utf8').replace(/^---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/, '');
    writeFileSync(file, `---\n${JSON.stringify(markedStoryData(story, index + 1))}\n---\n${body}`);
  });
  const originals = [
    ...stringsOf(originalUi),
    ...originalBooks.flatMap(({ data }) => [
      data.title,
      data.summary,
      data.premise.alt,
      data.premise.eyebrow,
      data.premise.heading,
      data.premise.text,
      data.premise.quote,
      data.closing.alt,
      data.closing.heading,
      data.closing.text,
      data.details.genre,
    ]),
    ...originalStories.flatMap(({ data }) => [data.title, data.synopsis, data.alt]),
  ]
    .flatMap(fragmentsOf)
    .filter((text) => /\p{L}{3}/u.test(text));
  markedSite = {
    result: buildCopy(dir),
    ui,
    books: readBooks(dir),
    stories: readStories(dir),
    originals,
  };
  return markedSite;
};

const pageOfBook = (site: MarkedSite, book: Book) => {
  expect(site.result.status, site.result.output).toBe(0);
  const file = path.join(site.result.outDir, book.id, 'index.html');
  expect(existsSync(file), `no se generó ${book.id}/index.html`).toBe(true);
  return readFileSync(file, 'utf8');
};

const mainHtmlOf = (html: string) => {
  const mains = blocksOf(html, 'main');
  expect(mains).toHaveLength(1);
  return mains[0] ?? '';
};

// Titulares de un fragmento de HTML, en orden, con su nivel, su texto y su posición.
const headingsOf = (html: string) =>
  [...html.matchAll(/<h([1-6])\b[^>]*>([\s\S]*?)<\/h\1>/gi)].map((match) => ({
    level: Number(match[1]),
    text: decodeEntities((match[2] ?? '').replace(/<[^>]+>/g, ''))
      .replace(/\s+/g, ' ')
      .trim(),
    index: match.index ?? -1,
  }));

const plainSpaced = (text: string) => plainOf(text).replace(/\s+/g, ' ').trim();

// Otros atributos que leen los lectores de pantalla o que se ven (el value de un botón), además de
// los de readableAttributesOf: tampoco pueden ir escritos en las plantillas.
const moreReadableAttributesOf = (html: string): string[] =>
  tagsOf(html.replace(/<!--[\s\S]*?-->/g, ''), '[a-z][a-z0-9-]*').flatMap((tag) =>
    ['aria-description', 'aria-roledescription', 'aria-valuetext', 'aria-placeholder', 'value']
      .map((name) => attrOf(tag, name))
      .filter((value): value is string => value !== undefined && /\p{L}/u.test(value))
      .map(decodeEntities),
  );

test.describe('book pages built from a copy with every text of src/content/ changed', () => {
  test.afterAll(() => {
    if (markedDir) removeDir(markedDir);
  });

  test('builds both book pages', () => {
    const site = buildMarkedSite();
    expect(site.result.status, site.result.output).toBe(0);
    for (const book of site.books) pageOfBook(site, book);
    // El primer libro tiene las preguntas marcadas y el segundo, ninguna.
    expect(site.books.map(({ data }) => data.faq.length)).toEqual([markedQuestions.length, 0]);
  });

  test('puts h1, switcher, premise, stories, details, faq (only with questions) and closing in this order', () => {
    const site = buildMarkedSite();
    for (const book of site.books) {
      const main = mainHtmlOf(pageOfBook(site, book));
      const headings = headingsOf(main);
      const stories = storiesOfBook(book, site.stories);
      const hasFaq = book.data.faq.length > 0;
      // Todos los titulares de main, en orden y con su nivel.
      expect(
        headings.map(({ level, text }) => `h${level} ${text}`),
        book.id,
      ).toEqual([
        `h1 ${plainSpaced(book.data.title)}`,
        `h2 ${plainSpaced(book.data.premise.heading)}`,
        ...stories.map((story) => `h2 ${plainSpaced(story.data.title)}`),
        `h2 ${site.ui.bookDetails.heading}`,
        ...(hasFaq
          ? [
              `h2 ${site.ui.faq.heading}`,
              ...book.data.faq.map(({ question }) => `h3 ${plainSpaced(question)}`),
            ]
          : []),
        `h2 ${plainSpaced(book.data.closing.heading)}`,
      ]);
      // El selector va entre el h1 y la premisa; la lista de relatos, entre la premisa y la ficha.
      const position = (pattern: RegExp) => main.search(pattern);
      const h1 = position(/<h1\b/i);
      const switcher = tagsOf(main, 'nav').find(
        (tag) => decodeEntities(attrOf(tag, 'aria-label') ?? '') === site.ui.bookSwitcher.label,
      );
      expect(switcher, `${book.id}: no hay selector`).toBeDefined();
      const switcherAt = main.indexOf(switcher ?? '<nav');
      const premiseAt = headings[1]?.index ?? -1;
      const listAt = main.indexOf(`id="${stories[0]?.id}"`);
      const detailsAt = headings.find(({ text }) => text === site.ui.bookDetails.heading)?.index;
      expect(
        [h1, switcherAt, premiseAt, listAt, detailsAt ?? -1].every(
          (value, index, list) => value > (list[index - 1] ?? -1),
        ),
        `${book.id}: ${[h1, switcherAt, premiseAt, listAt, detailsAt].join(' < ')}`,
      ).toBe(true);
      // Las preguntas, con sus respuestas, entre la ficha y el cierre.
      const closingAt = headings.at(-1)?.index ?? -1;
      for (const { answer } of book.data.faq) {
        const first = fragmentsOf(answer)[0] ?? answer;
        const at = decodeEntities(main).indexOf(first);
        expect(at, `${book.id}: falta la respuesta «${first}»`).toBeGreaterThan(-1);
      }
      if (hasFaq) {
        const faqAt = headings.find(({ text }) => text === site.ui.faq.heading)?.index ?? -1;
        expect(faqAt).toBeGreaterThan(detailsAt ?? -1);
        expect(faqAt).toBeLessThan(closingAt);
      } else {
        expect(decodeEntities(main)).not.toContain(site.ui.faq.heading);
      }
    }
  });

  test('has a single h1 and no jumps in the heading levels of either page', () => {
    const site = buildMarkedSite();
    for (const book of site.books) {
      const levels = headingsOf(pageOfBook(site, book)).map(({ level }) => level);
      expect(
        levels.filter((level) => level === 1),
        book.id,
      ).toEqual([1]);
      expect(levels[0], book.id).toBe(1);
      const jumps = levels.filter((level, index) => level > (levels[index - 1] ?? 0) + 1);
      expect(jumps, book.id).toEqual([]);
    }
  });

  test('every text and readable attribute of both book pages comes from src/content/, escaped', () => {
    const site = buildMarkedSite();
    for (const book of site.books) {
      const html = pageOfBook(site, book);
      const stories = storiesOfBook(book, site.stories);
      const allowed = new Set([
        ...stringsOf(site.ui).flatMap(fragmentsOf),
        // Recuento del selector: la plantilla de ui.json con el número de relatos de cada libro.
        ...site.books.map(({ data }) =>
          site.ui.bookSwitcher.storyCount.replace('{count}', String(data.details.stories)),
        ),
        // Nombre accesible del botón de Amazon: su texto y el título del libro (WCAG 2.5.3).
        `${site.ui.amazon.label} ${plainSpaced(book.data.title)}`,
        // Del otro libro solo se nombra el título (selector y enlace del cierre): ni su resumen,
        // ni su premisa, ni su cierre, ni su ficha, ni sus preguntas, ni sus relatos.
        ...site.books.flatMap(({ data }) =>
          [data.title, plainSpaced(data.title)].flatMap(fragmentsOf),
        ),
        ...[book].flatMap(({ data }) =>
          [
            data.title,
            plainSpaced(data.title),
            data.summary,
            data.premise.alt,
            data.premise.eyebrow,
            data.premise.heading,
            data.premise.text,
            data.premise.quote,
            data.closing.alt,
            data.closing.heading,
            data.closing.text,
            data.details.genre,
            ...data.faq.flatMap(({ question, answer }) => [question, answer]),
          ].flatMap(fragmentsOf),
        ),
        ...stories.flatMap(({ data }) =>
          [data.title, data.synopsis, data.alt].flatMap(fragmentsOf),
        ),
      ]);
      const texts = textNodesOf(html);
      expect(
        texts.filter((text) => !allowed.has(text)),
        `${book.id}: textos que no salen de src/content/`,
      ).toEqual([]);
      expect(
        [...readableAttributesOf(html), ...moreReadableAttributesOf(html)].filter(
          (text) => !allowed.has(text),
        ),
        `${book.id}: atributos legibles que no salen de src/content/`,
      ).toEqual([]);
      // La descripción de la página es el resumen del libro sin marcas (sin seo en la copia).
      expect(metaContentOf(html, 'description').map(decodeEntities), book.id).toEqual([
        plainSpaced(book.data.summary),
      ]);
      // Los textos marcados llegan: la premisa, cada relato y el cierre (no se comprobó una página
      // vacía).
      for (const expected of [
        ...fragmentsOf(book.data.premise.text),
        ...stories.flatMap(({ data }) => fragmentsOf(data.synopsis)),
        ...fragmentsOf(book.data.closing.text),
        site.ui.bookDetails.heading,
        site.ui.amazon.label,
      ])
        expect(texts, `${book.id}: ${expected}`).toContain(expected);
      // Escapados: las etiquetas escritas en los textos llegan como texto, enteras en un solo nodo
      // (textNodesOf parte por etiquetas y quita los <script>). En el atributo content de la
      // descripción pueden ir sin escapar: dentro de un atributo entrecomillado no son etiquetas.
      expect(texts).toContain('y <script>sin script</script>');
      if (book.data.faq.length > 0) {
        expect(texts).toContain(markedQuestions[0]?.question);
        expect(texts).toContain('Respuesta marcada dos & <i>sin cursiva</i>');
      }
      const body = html.match(/<body\b[\s\S]*<\/body>/i)?.[0] ?? '';
      expect(body).not.toMatch(/<script>sin script|<b>etiqueta<\/b>|<i>sin cursiva<\/i>/);
      // Ningún texto de antes (ui.json, libros y relatos) queda en la página.
      const readable = [...texts, ...readableAttributesOf(html)].join('\n');
      expect(
        site.originals.filter((old) => readable.includes(old)),
        `${book.id}: textos originales`,
      ).toEqual([]);
    }
  });
});

// Estado del README (tarea 13 del plan): al cerrar el PR-03 ya hay páginas de libro.
test.describe('README', () => {
  const estado = () => {
    const readme = readFileSync(path.join(root, 'README.md'), 'utf8');
    const section = readme.match(/^## Estado\n([\s\S]*?)(?=^## |^```)/m)?.[1];
    expect(section, 'el README no tiene la sección Estado').toBeDefined();
    return section ?? '';
  };

  test('says in Estado that the book pages exist', () => {
    const text = estado();
    expect(text).toMatch(/p[áa]ginas? de (cada |los dos |los )?libros?/i);
    // Ya no dice que las colecciones están sin páginas que las usen.
    expect(text).not.toMatch(/sin p[áa]ginas que l[oa]s usen/i);
    // Y no las nombra para decir que faltan («sin páginas de libro», «faltan las páginas de
    // libro», «las páginas de libro están pendientes»…).
    const pages = String.raw`p[áa]ginas? de (?:cada |los dos |los )?libros?`;
    expect(text).not.toMatch(
      new RegExp(
        String.raw`(?:\bsin|\bfaltan?|\bpendientes?|todav[íi]a no hay|a[úu]n no hay|\bno hay)\s+(?:las?\s+|unas?\s+)?${pages}`,
        'i',
      ),
    );
    expect(text).not.toMatch(
      new RegExp(String.raw`${pages}\s+(?:est[áa]n?\s+)?(?:pendientes?|por hacer|sin hacer)`, 'i'),
    );
  });

  test('keeps in Estado what already existed: the skeleton and the content model', () => {
    const text = estado();
    // Lo que el Estado ya contaba de los PR anteriores sigue ahí: se amplía, no se sustituye.
    expect(text).toMatch(/esqueleto/i);
    expect(text).toMatch(/404/);
    for (const collection of ['books', 'stories', 'series'])
      expect(text, collection).toContain(`\`${collection}\``);
    expect(text).toContain('docs/plan.md');
  });
});
