import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { buildProject, fromRoot, type BuildResult } from './support/project';
import { parseYaml } from './support/yaml';

// Ficha del libro (docs/specs/003-libro.md, tarea 11 del plan; frontend.md, «BookDetails»):
// BookDetails recibe una entrada de books y pinta una lista de definición con las filas, en este
// orden, de género, relatos, páginas, idioma y fecha de publicación. Una fila cuyo dato falta
// (clave omitida o null) no se pinta: ni la etiqueta ni una celda vacía. Las etiquetas, el titular
// (h2) y el nombre visible del idioma salen de ui.json (bookDetails); el idioma de la colección es
// el código (es) y un código sin nombre en ui.json no se pinta. La fecha se formatea con la
// localización es. La página la coloca entre los relatos (y su paginador) y el cierre.
//
// Las pruebas compilan el proyecto real y dos copias temporales (buildProject): una con páginas y
// fecha en un libro y null en el otro, y otra con otros textos en ui.json y otros idiomas.

const BUILD_TIMEOUT = 180_000;

const componentPath = fromRoot('src/components/BookDetails.astro');
const templatePath = fromRoot('src/pages/[book].astro');
const booksDir = fromRoot('src/content/books');
const uiPath = fromRoot('src/content/ui.json');

interface DetailsTexts {
  heading: string;
  labels: {
    genre: string;
    stories: string;
    pages: string;
    language: string;
    publicationDate: string;
  };
  languages: Record<string, string>;
}

interface RawBook {
  title: string;
  number: number;
  closing: { heading: string };
  details: {
    genre: string;
    stories: number;
    pages?: number | null;
    language: string;
    publicationDate?: Date | null;
  };
}

interface RawUi {
  carousel: { previous: string; next: string };
  bookDetails?: DetailsTexts;
}

const readUi = (file = uiPath): RawUi => JSON.parse(readFileSync(file, 'utf8')) as RawUi;

// Textos de la ficha en ui.json. Si faltan, la prueba falla con un mensaje claro en lugar de un
// «Cannot read properties of undefined».
const detailsTextsOf = (ui: RawUi): DetailsTexts => {
  const texts = ui.bookDetails;
  const labels = texts?.labels;
  const missing = [
    typeof texts?.heading === 'string' ? null : 'bookDetails.heading',
    ...(['genre', 'stories', 'pages', 'language', 'publicationDate'] as const).map((key) =>
      typeof labels?.[key] === 'string' ? null : `bookDetails.labels.${key}`,
    ),
    texts?.languages && typeof texts.languages === 'object' ? null : 'bookDetails.languages',
  ].filter(Boolean);
  if (!texts || missing.length > 0)
    throw new Error(`ui.json no tiene los textos de la ficha; faltan: ${missing.join(', ')}`);
  return texts;
};

const bookIds = ['susurros-de-terror', 'lamentos-de-terror'] as const;
type BookId = (typeof bookIds)[number];

const readBook = (id: BookId, dir = booksDir): RawBook =>
  parseYaml(readFileSync(path.join(dir, `${id}.yaml`), 'utf8')) as RawBook;

const pageOf = (id: BookId) => `${id}/index.html`;

// Entidades que Astro puede emitir al escapar textos.
const decode = (text: string): string =>
  text
    .replace(/&#(\d+);/g, (_m, code: string) => String.fromCodePoint(Number(code)))
    .replace(/&#x([0-9a-f]+);/gi, (_m, code: string) => String.fromCodePoint(parseInt(code, 16)))
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&');

// Texto de un fragmento de HTML tal como lo lee una persona: sin etiquetas ni comentarios y con
// los espacios colapsados.
const textOf = (html: string): string =>
  decode(html.replace(/<!--[\s\S]*?-->/g, '').replace(/<[^>]+>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim();

const mainOf = (html: string): string => html.match(/<main\b[^>]*>([\s\S]*?)<\/main>/i)?.[1] ?? '';

interface Heading {
  level: number;
  text: string;
  start: number;
  end: number;
}

const headingsOf = (html: string): Heading[] =>
  [...html.matchAll(/<h([1-6])\b[^>]*>([\s\S]*?)<\/h\1>/gi)].map((match) => ({
    level: Number(match[1]),
    text: textOf(match[2] ?? ''),
    start: match.index,
    end: match.index + match[0].length,
  }));

interface DetailsItem {
  tag: 'dt' | 'dd';
  text: string;
  inner: string;
}

interface Details {
  heading: Heading;
  // Titulares de main con el texto del de la ficha.
  headingCount: number;
  // Listas de definición entre el titular de la ficha y el siguiente titular.
  lists: string[];
  // Términos y definiciones de la primera, en el orden del documento.
  items: DetailsItem[];
  // Pares [etiqueta, valor] de dt seguidos de su dd.
  rows: [string, string][];
}

// Ficha de main: el titular con el texto de ui.json y lo que va entre él y el siguiente titular
// (el del cierre). Null si no hay titular de ficha.
const detailsOf = (html: string, headingText: string): Details | null => {
  const main = mainOf(html);
  const headings = headingsOf(main);
  const matching = headings.filter(({ text }) => text === headingText);
  const heading = matching[0];
  if (!heading) return null;
  const next = headings.find(({ start }) => start > heading.start);
  const segment = main.slice(heading.end, next ? next.start : undefined);
  const lists = [...segment.matchAll(/<dl\b[^>]*>([\s\S]*?)<\/dl>/gi)].map((m) => m[1] ?? '');
  const items: DetailsItem[] = [
    ...(lists[0] ?? '').matchAll(/<(dt|dd)\b[^>]*>([\s\S]*?)<\/\1>/gi),
  ].map((match) => ({
    tag: (match[1] ?? '').toLowerCase() as 'dt' | 'dd',
    text: textOf(match[2] ?? ''),
    inner: match[2] ?? '',
  }));
  const rows: [string, string][] = [];
  items.forEach((item, index) => {
    const value = items[index + 1];
    if (item.tag === 'dt' && value?.tag === 'dd') rows.push([item.text, value.text]);
  });
  return { heading, headingCount: matching.length, lists, items, rows };
};

const requireDetails = (html: string | undefined, headingText: string, label: string) => {
  expect(html, `${label}: no se generó la página`).toBeDefined();
  const details = detailsOf(html ?? '', headingText);
  expect(details, `${label}: no hay un titular «${headingText}» en main`).not.toBeNull();
  if (!details) throw new Error('sin ficha');
  return details;
};

// Secuencia esperada de dt y dd para unas filas [etiqueta, valor].
const sequenceOf = (rows: [string, string][]) =>
  rows.flatMap(([label, value]) => [
    ['dt', label],
    ['dd', value],
  ]);
const sequence = (details: Details) => details.items.map(({ tag, text }) => [tag, text]);

// Filas de un libro con sus datos: género, relatos, páginas, idioma y fecha, sin las que faltan.
// La fecha, con el formato largo de la localización es («1 de octubre de 2025»).
const expectedRows = (book: RawBook, texts: DetailsTexts, date?: string): [string, string][] => {
  const { genre, stories, pages, language } = book.details;
  const rows: [string, string | undefined][] = [
    [texts.labels.genre, genre],
    [texts.labels.stories, String(stories)],
    [texts.labels.pages, pages == null ? undefined : String(pages)],
    [texts.labels.language, texts.languages[language]],
    [texts.labels.publicationDate, date],
  ];
  return rows.filter((row): row is [string, string] => row[1] !== undefined);
};

// Posición en main del titular h2 del cierre del libro.
const closingHeadingStart = (html: string, book: RawBook): number =>
  headingsOf(mainOf(html)).find(
    ({ level, text }) =>
      level === 2 && text === book.closing.heading.replace(/\*/g, '').replace(/\s+/g, ' ').trim(),
  )?.start ?? -1;

// Cambia el YAML de un libro de la copia con un reemplazo de texto; falla si no cambia nada.
const editYaml = (dir: string, id: BookId, change: (source: string) => string): void => {
  const file = path.join(dir, 'src/content/books', `${id}.yaml`);
  const source = readFileSync(file, 'utf8');
  const changed = change(source);
  if (changed === source) throw new Error(`El cambio no alteró ${id}.yaml`);
  writeFileSync(file, changed);
};

// Sustituye la línea `  language: es` de details (hay una sola en cada YAML).
const replaceLanguageLine = (source: string, lines: string[]): string => {
  const line = /^ {2}language: es$/m;
  if (source.split(/^ {2}language: es$/m).length !== 2)
    throw new Error('El YAML no tiene una sola línea «  language: es»');
  return source.replace(line, lines.join('\n'));
};

describe('book data used by these tests', () => {
  it('has genre, stories and language and lacks pages and publication date in both books', () => {
    for (const id of bookIds) {
      const { details } = readBook(id);
      expect(details.genre, id).toBe('Relatos de terror');
      expect(details.language, id).toBe('es');
      expect(details).not.toHaveProperty('pages');
      expect(details).not.toHaveProperty('publicationDate');
    }
    expect(bookIds.map((id) => readBook(id).details.stories)).toEqual([10, 7]);
  });

  it('ui.json has the book details texts and the visible name of the books language', () => {
    const texts = detailsTextsOf(readUi());
    expect(typeof texts.languages.es).toBe('string');
    expect(texts.languages.es).not.toBe('es');
  });
});

// Código sin comentarios de bloque, de HTML ni de línea (sin tocar las URL con «//»).
const withoutComments = (source: string): string =>
  source
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/(^|[^:'"`])\/\/.*$/gm, '$1');

describe('BookDetails component source', () => {
  const readComponent = () => {
    expect(existsSync(componentPath), 'no existe src/components/BookDetails.astro').toBe(true);
    return readFileSync(componentPath, 'utf8');
  };

  it('receives an entry of the books collection', () => {
    expect(readComponent()).toMatch(/CollectionEntry\s*<\s*['"]books['"]\s*>/);
  });

  it('takes its texts from ui.json through lib/ui and writes none of its own', () => {
    const source = readComponent();
    expect(source).toMatch(/import\s*\{[^}]*\bui\b[^}]*\}\s*from\s*['"][./]*lib\/ui(\.ts)?['"]/);
    // Ni los textos de ui.json ni otros posibles, escritos a mano en el código (los comentarios,
    // en castellano, pueden nombrar la ficha).
    const code = withoutComments(source);
    const texts = detailsTextsOf(readUi());
    for (const text of [
      texts.heading,
      ...Object.values(texts.labels),
      ...Object.values(texts.languages),
      'Español',
      'Castellano',
      'Género',
      'Páginas',
      'Idioma',
      'Fecha de publicación',
      'Ficha',
      'Relatos de terror',
    ])
      expect(code, text).not.toContain(text);
  });

  it('has no literal text between tags in its markup', () => {
    const markup = withoutComments(readComponent())
      .replace(/^---[\s\S]*?\n---/, '')
      .replace(/<script\b[\s\S]*?<\/script>/gi, '')
      .replace(/<style\b[\s\S]*?<\/style>/gi, '')
      .replace(/\{[^{}]*\}/g, '{}');
    const texts = [...markup.matchAll(/>([^<>]*)</g)]
      .map((match) => (match[1] ?? '').replace(/\{\}/g, '').trim())
      .filter((text) => /\p{L}/u.test(text));
    expect(texts).toEqual([]);
  });
});

describe(`[book].astro places BookDetails between the stories and the closing`, () => {
  it('imports BookDetails and renders it once, after StoryCarousel and before the closing MediaBlock', () => {
    const source = readFileSync(templatePath, 'utf8');
    expect(source).toMatch(
      /import\s+BookDetails\s+from\s+['"]\.\.\/components\/BookDetails\.astro['"]/,
    );
    const uses = [...source.matchAll(/<BookDetails\b/g)];
    expect(uses).toHaveLength(1);
    const details = uses[0]?.index ?? -1;
    const carousel = source.search(/<StoryCarousel\b/);
    const closing = source.search(/variant="closing"/);
    expect(carousel).toBeGreaterThan(-1);
    expect(closing).toBeGreaterThan(-1);
    expect(details, 'BookDetails no va detrás de StoryCarousel').toBeGreaterThan(carousel);
    expect(details, 'BookDetails no va delante del cierre').toBeLessThan(closing);
    // Recibe la entrada del libro de la página.
    expect(source).toMatch(/<BookDetails\s+book=\{book\}\s*\/>/);
  });
});

describe('book details in the real build', () => {
  let result: BuildResult;
  beforeAll(() => {
    result = buildProject({ read: bookIds.map(pageOf) });
  }, BUILD_TIMEOUT);

  it('builds both book pages', () => {
    expect(result.status, result.output).toBe(0);
    for (const id of bookIds) expect(result.files[pageOf(id)], id).toBeDefined();
  });

  it.each(bookIds)(
    '%s: has an h2 heading from ui.json and one definition list with the rows of genre, stories and language',
    (id) => {
      const texts = detailsTextsOf(readUi());
      const book = readBook(id);
      const details = requireDetails(result.files[pageOf(id)], texts.heading, id);
      expect(details.heading.level).toBe(2);
      expect(details.headingCount).toBe(1);
      expect(details.lists).toHaveLength(1);
      // Exactamente estas filas, en este orden, con los valores de la colección y de ui.json.
      expect(sequence(details)).toEqual(
        sequenceOf([
          [texts.labels.genre, 'Relatos de terror'],
          [texts.labels.stories, String(book.details.stories)],
          [texts.labels.language, texts.languages.es ?? '—'],
        ]),
      );
      expect(details.rows).toEqual(expectedRows(book, texts));
    },
  );

  it.each(bookIds)(
    '%s: does not contain the labels of pages or publication date, nor empty terms or values',
    (id) => {
      const texts = detailsTextsOf(readUi());
      const html = result.files[pageOf(id)] ?? '';
      const details = requireDetails(html, texts.heading, id);
      const pageText = textOf(mainOf(html));
      expect(pageText).not.toContain(texts.labels.pages);
      expect(pageText).not.toContain(texts.labels.publicationDate);
      for (const item of details.items) expect(item.text, item.tag).not.toBe('');
      expect(details.items.filter(({ tag }) => tag === 'dt')).toHaveLength(3);
      expect(details.items.filter(({ tag }) => tag === 'dd')).toHaveLength(3);
      // Ni restos de un dato que falta.
      expect(textOf(details.lists[0] ?? '')).not.toMatch(/\b(null|undefined|NaN|Invalid Date)\b/);
      // El idioma se muestra con su nombre, no con el código.
      expect(details.rows.map(([, value]) => value)).not.toContain('es');
    },
  );

  it.each(bookIds)(
    '%s: goes after the story list and the carousel pager and before the closing heading',
    (id) => {
      const texts = detailsTextsOf(readUi());
      const ui = readUi();
      const html = result.files[pageOf(id)] ?? '';
      const main = mainOf(html);
      const details = requireDetails(html, texts.heading, id);
      const listEnd = main.lastIndexOf('</ol>');
      const pager = main.indexOf(`aria-label="${ui.carousel.next}"`);
      const closing = closingHeadingStart(html, readBook(id));
      expect(listEnd, 'no está la lista de relatos').toBeGreaterThan(-1);
      expect(pager, 'no está la flecha siguiente del carrusel').toBeGreaterThan(-1);
      expect(closing, 'no está el titular del cierre').toBeGreaterThan(-1);
      expect(details.heading.start, 'la ficha no va detrás de los relatos').toBeGreaterThan(
        listEnd,
      );
      expect(details.heading.start, 'la ficha no va detrás de las flechas').toBeGreaterThan(pager);
      expect(details.heading.start, 'la ficha no va delante del cierre').toBeLessThan(closing);
      // La lista de definición va entre el titular de la ficha y el del cierre.
      const list = main.indexOf('<dl', details.heading.end);
      expect(list).toBeGreaterThanOrEqual(details.heading.end);
      expect(list).toBeLessThan(closing);
      // Una sola ficha en la página.
      expect(main.match(/<dl\b/g)).toHaveLength(1);
    },
  );
});

describe('book details built from a copy with pages, a publication date and null values', () => {
  let result: BuildResult;
  // Primer día del mes: con un formato en la zona horaria local, al oeste de UTC saldría el día
  // anterior (30 de septiembre). La compilación corre con una zona de UTC−7/−8 para notarlo.
  const pages = 212;
  const date = '2025-10-01';
  const spanishDate = '1 de octubre de 2025';

  beforeAll(() => {
    const previousTz = process.env.TZ;
    process.env.TZ = 'America/Los_Angeles';
    try {
      result = buildProject({
        prepare: (dir) => {
          editYaml(dir, 'susurros-de-terror', (source) =>
            replaceLanguageLine(source, [
              `  pages: ${pages}`,
              '  language: es',
              `  publicationDate: ${date}`,
            ]),
          );
          editYaml(dir, 'lamentos-de-terror', (source) =>
            replaceLanguageLine(source, [
              '  pages: null',
              '  language: es',
              '  publicationDate: null',
            ]),
          );
        },
        read: bookIds.map(pageOf),
      });
    } finally {
      if (previousTz === undefined) delete process.env.TZ;
      else process.env.TZ = previousTz;
    }
  }, BUILD_TIMEOUT);

  it('builds both book pages', () => {
    expect(result.status, result.output).toBe(0);
    for (const id of bookIds) expect(result.files[pageOf(id)], id).toBeDefined();
  });

  it('shows the pages and the publication date in Spanish, in their place among the other rows', () => {
    const texts = detailsTextsOf(readUi());
    const details = requireDetails(
      result.files[pageOf('susurros-de-terror')],
      texts.heading,
      'susurros-de-terror',
    );
    expect(details.lists).toHaveLength(1);
    // Orden de frontend.md: género, relatos, páginas, idioma y fecha de publicación.
    expect(sequence(details)).toEqual(
      sequenceOf([
        [texts.labels.genre, 'Relatos de terror'],
        [texts.labels.stories, '10'],
        [texts.labels.pages, String(pages)],
        [texts.labels.language, texts.languages.es ?? '—'],
        [texts.labels.publicationDate, spanishDate],
      ]),
    );
    // Ni la fecha en ISO ni en otro idioma ni con la hora.
    const listText = textOf(details.lists[0] ?? '');
    expect(listText).not.toContain(date);
    expect(listText).not.toMatch(/October|Oct\b|GMT|UTC|00:00|30 de septiembre/);
  });

  it('does not paint the rows of a null pages or publication date and leaves no empty cell', () => {
    const texts = detailsTextsOf(readUi());
    const html = result.files[pageOf('lamentos-de-terror')] ?? '';
    const details = requireDetails(html, texts.heading, 'lamentos-de-terror');
    expect(sequence(details)).toEqual(
      sequenceOf([
        [texts.labels.genre, 'Relatos de terror'],
        [texts.labels.stories, '7'],
        [texts.labels.language, texts.languages.es ?? '—'],
      ]),
    );
    const list = details.lists[0] ?? '';
    // Ninguna etiqueta suelta ni definición vacía.
    expect(list).not.toMatch(/<dd\b[^>]*>\s*<\/dd>/i);
    expect(list).not.toMatch(/<dt\b[^>]*>\s*<\/dt>/i);
    for (const item of details.items) expect(item.text, item.tag).not.toBe('');
    expect(textOf(list)).not.toMatch(/\b(null|undefined|NaN|Invalid Date)\b/);
    const pageText = textOf(mainOf(html));
    expect(pageText).not.toContain(texts.labels.pages);
    expect(pageText).not.toContain(texts.labels.publicationDate);
  });
});

describe('book details built from a copy with other ui.json texts and other languages', () => {
  let result: BuildResult;
  // Textos con caracteres que hay que escapar: un set:html o un atributo sin escapar se notaría.
  const texts: DetailsTexts = {
    heading: 'Datos de prueba & «ficha» <b>sin negrita</b>',
    labels: {
      genre: 'Tipo & clase',
      stories: 'Cuentos incluidos',
      pages: 'Hojas impresas',
      language: 'Lengua del texto',
      publicationDate: 'Día de <s>salida</s>',
    },
    // Sin nombre para fr: un libro en fr no pinta la fila del idioma.
    languages: { es: 'Castellano & «es»', en: 'Inglés <u>de prueba</u>' },
  };
  const genre = 'Terror & <i>gótico</i>';
  // Cada fila depende solo de su dato: Susurros tiene páginas y la fecha a null; Lamentos, la
  // fecha (un 29 de febrero, que un cálculo a mano del día desbordaría) y no tiene clave pages.
  const pages = 96;
  const date = '2024-02-29';
  const spanishDate = '29 de febrero de 2024';

  beforeAll(() => {
    // Otra zona al oeste de UTC (UTC−10): con la hora local saldría el 28 de febrero.
    const previousTz = process.env.TZ;
    process.env.TZ = 'Pacific/Honolulu';
    try {
      result = buildProject({
        prepare: (dir) => {
          const file = path.join(dir, 'src/content/ui.json');
          const ui = JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>;
          writeFileSync(file, JSON.stringify({ ...ui, bookDetails: texts }, null, 2));
          editYaml(dir, 'susurros-de-terror', (source) =>
            replaceLanguageLine(source, [
              `  pages: ${pages}`,
              '  language: fr',
              '  publicationDate: null',
            ]),
          );
          editYaml(dir, 'lamentos-de-terror', (source) =>
            replaceLanguageLine(source, ['  language: en', `  publicationDate: ${date}`]).replace(
              /^ {2}genre: Relatos de terror$/m,
              `  genre: '${genre}'`,
            ),
          );
        },
        read: bookIds.map(pageOf),
      });
    } finally {
      if (previousTz === undefined) delete process.env.TZ;
      else process.env.TZ = previousTz;
    }
  }, BUILD_TIMEOUT);

  it('builds both book pages', () => {
    expect(result.status, result.output).toBe(0);
    for (const id of bookIds) expect(result.files[pageOf(id)], id).toBeDefined();
  });

  it('takes the heading and the labels from ui.json and escapes them as text', () => {
    for (const id of bookIds) {
      const html = result.files[pageOf(id)] ?? '';
      const details = requireDetails(html, texts.heading, id);
      expect(details.heading.level).toBe(2);
      expect(mainOf(html)).not.toContain('<b>sin negrita</b>');
      expect(details.rows[0]?.[0]).toBe(texts.labels.genre);
      expect(details.rows[1]?.[0]).toBe(texts.labels.stories);
    }
    // Entre los dos libros aparecen las cinco etiquetas, todas de ui.json y escapadas.
    const terms = bookIds.flatMap((id) =>
      requireDetails(result.files[pageOf(id)], texts.heading, id)
        .items.filter(({ tag }) => tag === 'dt')
        .map(({ text }) => text),
    );
    expect([...new Set(terms)].sort()).toEqual(Object.values(texts.labels).sort());
    for (const id of bookIds) expect(result.files[pageOf(id)]).not.toContain('<s>salida</s>');
  });

  it('does not paint the language row when ui.json has no name for the language code', () => {
    const details = requireDetails(
      result.files[pageOf('susurros-de-terror')],
      texts.heading,
      'susurros-de-terror',
    );
    // Las páginas sí, aunque la fecha sea null: cada fila depende solo de su dato.
    expect(sequence(details)).toEqual(
      sequenceOf([
        [texts.labels.genre, 'Relatos de terror'],
        [texts.labels.stories, '10'],
        [texts.labels.pages, String(pages)],
      ]),
    );
    // Ni el código como valor ni el nombre de otro idioma.
    const listText = textOf(details.lists[0] ?? '');
    expect(listText).not.toContain(texts.labels.language);
    expect(listText).not.toMatch(/\bfr\b/);
    expect(listText).not.toContain(texts.languages.es);
  });

  it('names the language by its code with the text of ui.json and escapes the genre', () => {
    const html = result.files[pageOf('lamentos-de-terror')] ?? '';
    const details = requireDetails(html, texts.heading, 'lamentos-de-terror');
    // La fecha sí, aunque no haya páginas: cada fila depende solo de su dato.
    expect(sequence(details)).toEqual(
      sequenceOf([
        [texts.labels.genre, genre],
        [texts.labels.stories, '7'],
        [texts.labels.language, texts.languages.en ?? '—'],
        [texts.labels.publicationDate, spanishDate],
      ]),
    );
    expect(details.lists[0]).not.toContain('<i>gótico</i>');
    expect(details.lists[0]).not.toContain('<u>');
    const listText = textOf(details.lists[0] ?? '');
    expect(listText).not.toContain(date);
    expect(listText).not.toMatch(/February|Feb\b|28 de febrero|1 de marzo|GMT|UTC|00:00/);
  });

  it('keeps none of the original texts of ui.json', () => {
    const original = detailsTextsOf(readUi());
    for (const id of bookIds) {
      const html = result.files[pageOf(id)] ?? '';
      const details = requireDetails(html, texts.heading, id);
      const listText = textOf(details.lists[0] ?? '');
      const pageText = textOf(mainOf(html));
      expect(pageText).not.toContain(original.heading);
      for (const label of Object.values(original.labels))
        expect(
          details.items.filter(({ tag }) => tag === 'dt').map(({ text }) => text),
        ).not.toContain(label);
      for (const name of Object.values(original.languages)) expect(listText).not.toContain(name);
    }
  });
});
