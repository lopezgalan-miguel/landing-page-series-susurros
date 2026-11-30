import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { z } from 'astro/zod';
import { beforeAll, describe, expect, it } from 'vitest';
import { bookSchema } from '../../src/lib/book-schema';
import {
  all,
  first,
  hasMockupAssets,
  hasMockupTemplate,
  imageAlt,
  imageSource,
  mockupAssetsDir,
  readMockupTemplate,
  slice,
  textOf,
} from './support/mockup';
import {
  BUILD_TIMEOUT,
  addCollectionProbe,
  buildProject,
  fileNames,
  fromRoot,
  probePath,
  type BuildResult,
} from './support/project';
import { parseYaml } from './support/yaml';

// Colección `books` (content-model.md): dos entradas YAML en src/content/books/ con los textos
// del mockup, sus seis imágenes en src/assets/books/ y el esquema de lib/book-schema.ts declarado
// en content.config.ts con el loader glob. Los datos de la fase 0 (páginas, fecha, ISBN, seo)
// faltan y la entrada compila igual.

const booksDir = fromRoot('src/content/books');
const assetsDir = fromRoot('src/assets/books');

type ImageKind = 'cover' | 'premise' | 'closing';
const imageKinds: ImageKind[] = ['cover', 'premise', 'closing'];

// Datos fijos de cada libro: id (= archivo = URL), posición, clave del mockup (aria-labelledby de
// la tarjeta e id del panel de relatos), relatos, ASIN de los enlaces del mockup e imágenes de
// mockups/src/assets/ de las que sale cada una de src/assets/books/.
const expectedBooks = [
  {
    id: 'susurros-de-terror',
    number: 1,
    key: 'susurros',
    stories: 10,
    asin: 'B0FVQFTXS6',
    sources: {
      cover: 'susurros.webp',
      premise: 'aplus-susurros-cabecera.webp',
      closing: 'aplus-susurros-conexiones.webp',
    },
  },
  {
    id: 'lamentos-de-terror',
    number: 2,
    key: 'lamentos',
    stories: 7,
    asin: 'B0HN65S3HJ',
    sources: {
      cover: 'lamentos.webp',
      premise: 'aplus-lamentos-cabecera.webp',
      closing: 'aplus-lamentos-llegada.webp',
    },
  },
] as const;
type ExpectedBook = (typeof expectedBooks)[number];
const bookIds = expectedBooks.map(({ id }) => id);

// Entrada tal como está en el archivo, antes del esquema (las imágenes son rutas relativas).
interface RawBook {
  title: string;
  number: number;
  summary: string;
  cover: { image: string; alt: string };
  premise: {
    image: string;
    alt: string;
    eyebrow: string;
    heading: string;
    text: string;
    quote: string;
  };
  closing: { image: string; alt: string; heading: string; text: string };
  details: {
    genre: string;
    stories: number;
    pages?: number | null;
    language: string;
    publicationDate?: Date | null;
  };
  editions: { format: string; asin: string; isbn?: string | null; url: string }[];
  excerpt: string;
  attribution?: unknown;
  faq: unknown[];
  links?: unknown[];
  seo?: { title: string; description: string; image?: string };
}

const entryPath = (id: string, dir = booksDir) => path.join(dir, `${id}.yaml`);
const readBook = (id: string, dir = booksDir): RawBook => {
  const file = entryPath(id, dir);
  if (!existsSync(file)) throw new Error(`Falta la entrada ${path.relative(dir, file)}`);
  return parseYaml(readFileSync(file, 'utf8')) as RawBook;
};

// Imagen esperada en src/assets/books/ y ruta a la que apunta la entrada (relativa a su archivo).
const assetName = (id: string, kind: ImageKind) => `${id}-${kind}.webp`;
const assetPath = (id: string, kind: ImageKind) => path.join(assetsDir, assetName(id, kind));
const referencedImage = (book: RawBook, kind: ImageKind) => book[kind].image;
const resolvedImage = (book: RawBook, kind: ImageKind) =>
  path.resolve(booksDir, referencedImage(book, kind));

const sha256 = (file: string) => createHash('sha256').update(readFileSync(file)).digest('hex');

// image() simulado para validar las entradas reales: la ruta, relativa al archivo de la entrada,
// tiene que llevar a un archivo que exista, como exige Astro.
type ImageHelper = Parameters<typeof bookSchema>[0]['image'];
const image = (() =>
  z
    .string()
    .refine((relative) => existsSync(path.resolve(booksDir, relative)), 'la imagen no existe')
    .transform((relative) => ({
      src: path.resolve(booksDir, relative),
      width: 1,
      height: 1,
      format: 'webp' as const,
    }))) as unknown as ImageHelper;
const schema = bookSchema({ image });

// Todos los textos de la entrada, con su ruta.
const strings = (value: unknown, route = ''): [string, string][] => {
  if (typeof value === 'string') return [[route, value]];
  if (Array.isArray(value))
    return value.flatMap((item, index) => strings(item, `${route}.${index}`));
  if (value && typeof value === 'object')
    return Object.entries(value).flatMap(([key, item]) =>
      strings(item, route ? `${route}.${key}` : key),
    );
  return [];
};

describe('books collection files', () => {
  it('has exactly the two YAML entries in src/content/books/', () => {
    expect(fileNames(booksDir)).toEqual(['lamentos-de-terror.yaml', 'susurros-de-terror.yaml']);
  });

  it.each(expectedBooks)('$id has number $number', ({ id, number }) => {
    expect(readBook(id).number).toBe(number);
  });

  it.each(expectedBooks)('$id passes the books schema', ({ id }) => {
    const result = schema.safeParse(readBook(id));
    expect(result.error?.issues ?? []).toEqual([]);
    expect(result.success).toBe(true);
  });

  it.each(expectedBooks)(
    '$id only has the fields with data: phase 0 and later fields are omitted',
    ({ id }) => {
      const book = readBook(id);
      expect(Object.keys(book).sort()).toEqual(
        [
          'closing',
          'cover',
          'details',
          'editions',
          'excerpt',
          'faq',
          'number',
          'premise',
          'summary',
          'title',
        ].sort(),
      );
      expect(Object.keys(book.cover).sort()).toEqual(['alt', 'image']);
      expect(Object.keys(book.premise).sort()).toEqual(
        ['alt', 'eyebrow', 'heading', 'image', 'quote', 'text'].sort(),
      );
      expect(Object.keys(book.closing).sort()).toEqual(['alt', 'heading', 'image', 'text']);
      // seo, attribution y links no tienen datos todavía: la clave no aparece (no admiten null).
      expect(book).not.toHaveProperty('seo');
      expect(book).not.toHaveProperty('attribution');
      expect(book).not.toHaveProperty('links');
    },
  );

  it.each(expectedBooks)(
    '$id has no pages nor publication date yet (omitted or null)',
    ({ id }) => {
      const { details } = readBook(id);
      expect(details.pages ?? null).toBeNull();
      expect(details.publicationDate ?? null).toBeNull();
      // Solo esas dos claves pueden faltar en la ficha.
      for (const key of Object.keys(details))
        expect(['genre', 'stories', 'pages', 'language', 'publicationDate']).toContain(key);
    },
  );

  it.each(expectedBooks)(
    '$id has the details from the mockup: genre, number of stories and language',
    ({ id, stories }) => {
      const { details } = readBook(id);
      expect(details.genre).toBe('Relatos de terror');
      expect(details.stories).toBe(stories);
      expect(details.language).toBe('es');
    },
  );

  it.each(expectedBooks)(
    '$id has one kindle edition with the ASIN and amazon.es URL of the mockup',
    ({ id, asin }) => {
      const { editions } = readBook(id);
      expect(editions).toHaveLength(1);
      const [edition] = editions;
      expect(edition.format).toBe('kindle');
      expect(edition.asin).toBe(asin);
      expect(edition.url).toBe(`https://www.amazon.es/dp/${asin}`);
      // El ISBN llega en la fase 0: se omite o se deja sin valor.
      expect(edition.isbn ?? null).toBeNull();
      expect(
        Object.keys(edition)
          .filter((key) => key !== 'isbn')
          .sort(),
      ).toEqual(['asin', 'format', 'url']);
    },
  );

  it('uses a different ASIN in each book', () => {
    const [first, second] = bookIds.map((id) => readBook(id).editions[0].asin);
    expect(first).not.toBe(second);
  });

  it.each(expectedBooks)('$id links to its own excerpt and has an empty faq', ({ id }) => {
    const book = readBook(id);
    expect(book.excerpt).toBe(`https://micllorente.com/books/${id}#fragment`);
    expect(book.faq).toEqual([]);
  });

  it.each(expectedBooks)(
    '$id stores plain texts: no empty strings, HTML tags or entities',
    ({ id }) => {
      for (const [route, value] of strings(readBook(id))) {
        expect(value.trim(), route).toBe(value);
        expect(value.length, route).toBeGreaterThan(0);
        expect(value, route).not.toMatch(/<\/?[a-z][^>]*>/i);
        expect(value, route).not.toMatch(/&(#x?[0-9a-f]+|[a-z]+);/i);
      }
    },
  );

  it('marks italics only in the Lamentos closing, with balanced asterisks', () => {
    // content-model.md, «Cursiva y salto de línea»: en books solo el cierre de Lamentos lleva
    // cursiva (<i> en el mockup), que se guarda entre asteriscos. Sin mockup, como en la CI.
    const withAsterisks = bookIds.flatMap((id) =>
      strings(readBook(id))
        .filter(([, value]) => value.includes('*'))
        .map(([route]) => `${id}:${route}`),
    );
    expect(withAsterisks).toEqual(['lamentos-de-terror:closing.text']);
    const text = readBook('lamentos-de-terror').closing.text;
    expect(text.match(/\*/g)).toHaveLength(4);
    expect(
      text.startsWith('*Lamentos de terror* continúa la noche que empezó en *Susurros de terror*.'),
    ).toBe(true);
  });

  it.each(expectedBooks)(
    '$id has no line breaks in its texts (the mockup has no <br> in books)',
    ({ id }) => {
      // Un bloque YAML literal (|) o plegado (>) dejaría saltos que el mockup no tiene.
      for (const [route, value] of strings(readBook(id)))
        expect(value, route).not.toMatch(/[\r\n]/);
    },
  );

  it('does not repeat texts between the two books', () => {
    const [susurros, lamentos] = bookIds.map((id) => readBook(id));
    for (const field of ['title', 'summary', 'excerpt'] as const)
      expect(susurros[field], field).not.toBe(lamentos[field]);
    expect(susurros.cover.alt).not.toBe(lamentos.cover.alt);
    expect(susurros.premise.heading).not.toBe(lamentos.premise.heading);
    expect(susurros.premise.text).not.toBe(lamentos.premise.text);
    expect(susurros.closing.heading).not.toBe(lamentos.closing.heading);
    expect(susurros.closing.text).not.toBe(lamentos.closing.text);
  });
});

describe('books images', () => {
  it('has exactly the six book images in src/assets/books/', () => {
    expect(fileNames(assetsDir)).toEqual(
      expectedBooks.flatMap(({ id }) => imageKinds.map((kind) => assetName(id, kind))).sort(),
    );
  });

  it.each(expectedBooks.flatMap(({ id }) => imageKinds.map((kind) => [id, kind] as const)))(
    '%s %s is a WebP file',
    (id, kind) => {
      const file = assetPath(id, kind);
      expect(existsSync(file)).toBe(true);
      const bytes = readFileSync(file);
      expect(bytes.length).toBeGreaterThan(1024);
      expect(bytes.subarray(0, 4).toString('latin1')).toBe('RIFF');
      expect(bytes.subarray(8, 12).toString('latin1')).toBe('WEBP');
    },
  );

  it('has six different images (none is a copy of another)', () => {
    const hashes = expectedBooks.flatMap(({ id }) =>
      imageKinds.map((kind) => sha256(assetPath(id, kind))),
    );
    expect(new Set(hashes).size).toBe(6);
  });

  it.each(expectedBooks)(
    '$id references its own cover, premise and closing images with a relative path',
    ({ id }) => {
      const book = readBook(id);
      for (const kind of imageKinds) {
        // Ruta relativa al archivo de la entrada, la que resuelve image() de Astro.
        expect(referencedImage(book, kind), kind).toBe(`../../assets/books/${assetName(id, kind)}`);
        expect(resolvedImage(book, kind), kind).toBe(assetPath(id, kind));
        expect(existsSync(resolvedImage(book, kind)), kind).toBe(true);
      }
    },
  );

  describe.skipIf(!hasMockupAssets)('compared with mockups/src/assets/', () => {
    it.each(
      expectedBooks.flatMap((book) => imageKinds.map((kind) => [book.id, kind, book] as const)),
    )('%s %s has the same bytes as the mockup image', (id, kind, book: ExpectedBook) => {
      const original = path.join(mockupAssetsDir, book.sources[kind]);
      expect(existsSync(original), original).toBe(true);
      // Copiada sin recomprimir: mismos bytes.
      expect(readFileSync(assetPath(id, kind)).equals(readFileSync(original))).toBe(true);
    });
  });
});

// Textos y enlaces de cada libro en landing.template.html: la tarjeta de «Los libros» y su panel
// de «Explora los relatos», con cabecera (premise) y cierre (closing).
const mockupBook = (html: string, key: string) => {
  const card = slice(html, `aria-labelledby="${key}">`, '</article>');
  const body = slice(card, '<div class="book-body">', '<div class="book-actions">');
  const panel = slice(html, `<section class="story-panel" id="relatos-${key}"`, '</section>');
  const preface = slice(panel, '<div class="book-preface">', '<ol class="story-list"');
  const closing = slice(panel, '<div class="book-closing">', '<div class="book-actions">');
  const closingCopy = slice(panel, '<div class="closing-copy">', '<div class="book-actions">');
  const prefaceCopy = slice(preface, '<div class="preface-copy">', '</div>');
  const links = card + panel;
  return {
    cardTitle: textOf(body, /<h3[^>]*>([\s\S]*?)<\/h3>/, `h3 de ${key}`),
    panelTitle: textOf(panel, /<h3[^>]*>([\s\S]*?)<\/h3>/, `h3 del panel ${key}`),
    cardEyebrow: textOf(body, /<p class="eyebrow[^"]*">([\s\S]*?)<\/p>/, `eyebrow de ${key}`),
    summary: textOf(body, /<p>([\s\S]*?)<\/p>/, `sinopsis de ${key}`),
    cover: { alt: imageAlt(card, `cubierta ${key}`), source: imageSource(card, `cubierta ${key}`) },
    premise: {
      alt: imageAlt(preface, `cabecera ${key}`),
      source: imageSource(preface, `cabecera ${key}`),
      eyebrow: textOf(prefaceCopy, /<p class="eyebrow[^"]*">([\s\S]*?)<\/p>/, `antetítulo ${key}`),
      heading: textOf(prefaceCopy, /<h4[^>]*>([\s\S]*?)<\/h4>/, `titular ${key}`),
      text: textOf(prefaceCopy, /<p>([\s\S]*?)<\/p>/, `texto ${key}`),
      quote: textOf(prefaceCopy, /<p class="preface-voice">([\s\S]*?)<\/p>/, `cita ${key}`),
    },
    closing: {
      alt: imageAlt(closing, `cierre ${key}`),
      source: imageSource(closing, `cierre ${key}`),
      heading: textOf(closingCopy, /<h4[^>]*>([\s\S]*?)<\/h4>/, `titular del cierre ${key}`),
      text: textOf(closingCopy, /<p>([\s\S]*?)<\/p>/, `texto del cierre ${key}`),
    },
    storiesLink: textOf(
      card,
      /<a [^>]*class="sample-link story-link"[^>]*>([\s\S]*?)<\/a>/,
      `enlace a los relatos de ${key}`,
    ),
    amazonUrls: all(links, /href="(https:\/\/(?:www\.)?amazon\.[^"]+)"/),
    excerptUrls: all(links, /href="(https:\/\/micllorente\.com\/books\/[^"]+)"/),
    stories: all(panel, /<li (class="story-entry")/).length,
  };
};

describe.skipIf(!hasMockupTemplate)('books compared with landing.template.html', () => {
  const html = hasMockupTemplate ? readMockupTemplate() : '';

  it('the mockup lists the books in the order of their number', () => {
    const positions = expectedBooks.map(({ key }) => html.indexOf(`aria-labelledby="${key}">`));
    expect(positions.every((position) => position >= 0)).toBe(true);
    expect(positions).toEqual([...positions].sort((a, b) => a - b));
  });

  it.each(expectedBooks)(
    '$id has the number and stories that the mockup card announces',
    ({ id, key }) => {
      // «Libro 1 · Diez relatos» y «Ver los 10 relatos» en la tarjeta; el antetítulo de la
      // cabecera es el mismo texto.
      const book = readBook(id);
      const mockup = mockupBook(html, key);
      expect(mockup.cardEyebrow.startsWith(`Libro ${book.number} · `), mockup.cardEyebrow).toBe(
        true,
      );
      expect(book.premise.eyebrow).toBe(mockup.cardEyebrow);
      expect(mockup.storiesLink).toBe(`Ver los ${book.details.stories} relatos`);
    },
  );

  it.each(expectedBooks)('$id has the title of the mockup card and panel', ({ id, key }) => {
    const mockup = mockupBook(html, key);
    expect(readBook(id).title).toBe(mockup.cardTitle);
    expect(readBook(id).title).toBe(mockup.panelTitle);
  });

  it.each(expectedBooks)('$id has the summary of the mockup card', ({ id, key }) => {
    expect(readBook(id).summary).toBe(mockupBook(html, key).summary);
  });

  it.each(expectedBooks)('$id has the cover alt text of the mockup', ({ id, key }) => {
    expect(readBook(id).cover.alt).toBe(mockupBook(html, key).cover.alt);
  });

  it.each(expectedBooks)('$id has the premise of the mockup panel', ({ id, key }) => {
    const { premise } = readBook(id);
    const mockup = mockupBook(html, key).premise;
    expect(premise.alt).toBe(mockup.alt);
    expect(premise.eyebrow).toBe(mockup.eyebrow);
    expect(premise.heading).toBe(mockup.heading);
    expect(premise.text).toBe(mockup.text);
    expect(premise.quote).toBe(mockup.quote);
  });

  it.each(expectedBooks)('$id has the closing of the mockup panel', ({ id, key }) => {
    const { closing } = readBook(id);
    const mockup = mockupBook(html, key).closing;
    expect(closing.alt).toBe(mockup.alt);
    expect(closing.heading).toBe(mockup.heading);
    expect(closing.text).toBe(mockup.text);
  });

  it('keeps the italics of the Lamentos closing as asterisks, without HTML', () => {
    // El cierre de Lamentos es el único texto de books con cursiva en el mockup (<i>).
    const text = readBook('lamentos-de-terror').closing.text;
    const original = slice(
      slice(html, '<section class="story-panel" id="relatos-lamentos"', '</section>'),
      '<div class="closing-copy">',
      '<div class="book-actions">',
    );
    // El mockup lo marca con <i>: la normalización da exactamente el texto guardado.
    expect(original).toMatch(/<i>Lamentos de terror<\/i>/);
    expect(text).toBe(mockupBook(html, 'lamentos').closing.text);
  });

  it.each(expectedBooks)(
    '$id has the genre of the hero, the stories of its panel and the language of the page',
    ({ id, key }) => {
      const { details } = readBook(id);
      const hero = slice(html, '<section class="hero"', '</section>');
      expect(details.genre).toBe(
        textOf(hero, /<p class="eyebrow[^"]*">([\s\S]*?)<\/p>/, 'antetítulo del hero'),
      );
      expect(details.stories).toBe(mockupBook(html, key).stories);
      expect(details.language).toBe(first(html, /<html[^>]*\blang="([^"]+)"/, 'lang'));
    },
  );

  it.each(expectedBooks)(
    '$id has the ASIN, Amazon URL and excerpt URL of the mockup links',
    ({ id, key }) => {
      const book = readBook(id);
      const mockup = mockupBook(html, key);
      // La tarjeta y el cierre enlazan a la misma ficha y al mismo fragmento.
      expect(new Set(mockup.amazonUrls).size).toBe(1);
      expect(new Set(mockup.excerptUrls).size).toBe(1);
      expect(book.editions.map(({ url }) => url)).toEqual([mockup.amazonUrls[0]]);
      expect(book.editions[0].asin).toBe(mockup.amazonUrls[0].split('/dp/')[1]);
      expect(book.excerpt).toBe(mockup.excerptUrls[0]);
    },
  );

  it.each(expectedBooks)(
    '$id images come from the files the mockup uses in the same places',
    ({ key, sources }) => {
      const mockup = mockupBook(html, key);
      expect(mockup.cover.source).toBe(sources.cover);
      expect(mockup.premise.source).toBe(sources.premise);
      expect(mockup.closing.source).toBe(sources.closing);
    },
  );
});

// Compilaciones de una copia temporal del proyecto, con un cambio en una entrada.
const editBook =
  (id: string, change: (book: RawBook) => void) =>
  (dir: string): void => {
    const contentDir = path.join(dir, 'src/content/books');
    const book = readBook(id, contentDir);
    change(book);
    // JSON es YAML válido: el loader lo lee igual.
    writeFileSync(entryPath(id, contentDir), JSON.stringify(book, null, 2));
  };

const buildWithBook = (id: string, change: (book: RawBook) => void): BuildResult =>
  buildProject({ prepare: editBook(id, change) });

// Mensaje de Astro al fallar el esquema: «books → <id> data does not match collection schema».
const schemaErrorOf = (id: string) => new RegExp(`books → ${id}\\b`);

interface ProbedImage {
  src: string;
  width: number;
  height: number;
  format: string;
}
interface ProbedBook {
  id: string;
  data: Omit<RawBook, ImageKind> & {
    cover: { image: ProbedImage; alt: string };
    premise: Omit<RawBook['premise'], 'image'> & { image: ProbedImage };
    closing: Omit<RawBook['closing'], 'image'> & { image: ProbedImage };
  };
}

describe('books build', () => {
  // La compilación real, con una página de prueba que vuelca getCollection('books').
  let real: BuildResult;
  let probed: ProbedBook[] = [];
  beforeAll(() => {
    real = buildProject({
      prepare: (dir) => addCollectionProbe(dir, 'books'),
      read: [probePath('books'), '404.html'],
    });
    const json = real.files[probePath('books')];
    probed = json ? (JSON.parse(json) as ProbedBook[]) : [];
  }, BUILD_TIMEOUT);

  it('builds the real project with the books collection', () => {
    expect(real.status, real.output).toBe(0);
    expect(real.built).toBe(true);
    expect(real.files[probePath('books')], real.output).toBeDefined();
    // Sin la colección declarada, getCollection('books') solo avisa y devuelve una lista vacía.
    expect(real.output).not.toMatch(/collection "?books"? does not exist|not defined/i);
    expect(probed).toHaveLength(2);
    // La portada provisional y la 404 se siguen generando.
    expect(real.files['404.html'], real.output).toBeDefined();
  });

  it('getCollection("books") returns the two entries with their file name as id', () => {
    expect(probed.map(({ id }) => id).sort()).toEqual([...bookIds].sort());
    for (const { id, number } of expectedBooks)
      expect(probed.find((entry) => entry.id === id)?.data.number).toBe(number);
  });

  it('the built entries keep every field of the files unchanged, except the resolved images', () => {
    expect(probed).toHaveLength(2);
    // Sin las imágenes, que image() convierte en metadatos, lo que entrega getCollection es lo
    // mismo que hay en el archivo: el esquema no transforma textos (asteriscos, espacios) ni
    // añade valores por defecto.
    const withoutImages = (data: unknown): unknown => {
      const copy = JSON.parse(JSON.stringify(data)) as Record<string, Record<string, unknown>>;
      for (const kind of imageKinds) delete copy[kind].image;
      return copy;
    };
    for (const id of bookIds) {
      const built = probed.find((entry) => entry.id === id);
      expect(built, id).toBeDefined();
      expect(withoutImages(built?.data), id).toEqual(withoutImages(readBook(id)));
      expect(built?.data.faq).toEqual([]);
    }
  });

  it('the built entries have no pages nor publication date', () => {
    expect(probed).toHaveLength(2);
    for (const { data } of probed) {
      expect(data.details.pages ?? null).toBeNull();
      expect(data.details.publicationDate ?? null).toBeNull();
    }
  });

  it('resolves cover, premise and closing with image() to their own WebP files', () => {
    expect(probed).toHaveLength(2);
    for (const { id, data } of probed) {
      for (const kind of imageKinds) {
        const resolved = data[kind].image;
        // Astro entrega los metadatos de la imagen, no la ruta en texto.
        expect(typeof resolved, `${id} ${kind}`).toBe('object');
        expect(resolved.src, `${id} ${kind}`).toMatch(
          new RegExp(`/${id}-${kind}\\.[\\w-]+\\.webp$`),
        );
        expect(resolved.format).toBe('webp');
        expect(Number.isInteger(resolved.width) && resolved.width > 0).toBe(true);
        expect(Number.isInteger(resolved.height) && resolved.height > 0).toBe(true);
      }
    }
  });

  it('resolves each cover as a portrait image and each premise as a landscape one', () => {
    // Sin mockup, como en la CI: una cubierta cambiada por una cabecera se nota en la forma.
    expect(probed).toHaveLength(2);
    for (const { id, data } of probed) {
      expect(data.cover.image.height, `${id} cover`).toBeGreaterThan(data.cover.image.width);
      expect(data.premise.image.width, `${id} premise`).toBeGreaterThan(data.premise.image.height);
    }
  });

  it.skipIf(!hasMockupTemplate)(
    'resolves each image with the width and height that the mockup declares for it',
    () => {
      expect(probed).toHaveLength(2);
      const html = readMockupTemplate();
      for (const { id, key } of expectedBooks) {
        const built = probed.find((entry) => entry.id === id);
        const card = slice(html, `aria-labelledby="${key}">`, '</article>');
        const panel = slice(html, `<section class="story-panel" id="relatos-${key}"`, '</section>');
        const places: Record<ImageKind, string> = {
          cover: card,
          premise: slice(panel, '<div class="book-preface">', '<ol class="story-list"'),
          closing: slice(panel, '<div class="book-closing">', '<div class="book-actions">'),
        };
        for (const kind of imageKinds) {
          const img = first(places[kind], /(<img\b[^>]*>)/, `img ${kind} de ${key}`);
          const size = {
            width: Number(first(img, /\bwidth="(\d+)"/, `width ${kind} de ${key}`)),
            height: Number(first(img, /\bheight="(\d+)"/, `height ${kind} de ${key}`)),
          };
          const resolved = built?.data[kind].image;
          expect({ width: resolved?.width, height: resolved?.height }, `${id} ${kind}`).toEqual(
            size,
          );
        }
      }
    },
  );

  it(
    'builds when pages and publication date are left without value (null)',
    { timeout: BUILD_TIMEOUT },
    () => {
      const result = buildWithBook('susurros-de-terror', (book) => {
        book.details.pages = null;
        book.details.publicationDate = null;
      });
      expect(result.status, result.output).toBe(0);
      expect(result.built).toBe(true);
    },
  );

  it('builds when pages and publication date are omitted', { timeout: BUILD_TIMEOUT }, () => {
    const result = buildWithBook('lamentos-de-terror', (book) => {
      delete book.details.pages;
      delete book.details.publicationDate;
    });
    expect(result.status, result.output).toBe(0);
    expect(result.built).toBe(true);
  });

  it.each([
    ['9 characters', 'B0FVQFTXS'],
    ['11 characters', 'B0FVQFTXS6X'],
  ])(
    'fails and names the entry and field when an ASIN has %s',
    (_label, asin) => {
      const result = buildWithBook('susurros-de-terror', (book) => {
        book.editions[0].asin = asin;
      });
      expect(result.status).not.toBe(0);
      expect(result.built).toBe(false);
      expect(result.output).toMatch(schemaErrorOf('susurros-de-terror'));
      expect(result.output).toMatch(/editions\.0\.asin/);
    },
    BUILD_TIMEOUT,
  );

  it.each([
    ['amazon.com', 'https://www.amazon.com/dp/B0HN65S3HJ'],
    ['a domain that only contains amazon.es', 'https://www.amazon.es.example.org/dp/B0HN65S3HJ'],
  ])(
    'fails when an edition URL is from %s',
    (_label, url) => {
      const result = buildWithBook('lamentos-de-terror', (book) => {
        book.editions[0].url = url;
      });
      expect(result.status).not.toBe(0);
      expect(result.built).toBe(false);
      expect(result.output).toMatch(schemaErrorOf('lamentos-de-terror'));
      expect(result.output).toMatch(/editions\.0\.url/);
    },
    BUILD_TIMEOUT,
  );

  it('fails when seo.title has 61 characters', { timeout: BUILD_TIMEOUT }, () => {
    const result = buildWithBook('susurros-de-terror', (book) => {
      book.seo = { title: 'é'.repeat(61), description: 'Descripción de prueba.' };
    });
    expect(result.status).not.toBe(0);
    expect(result.built).toBe(false);
    expect(result.output).toMatch(schemaErrorOf('susurros-de-terror'));
    expect(result.output).toMatch(/seo\.title/);
  });

  it('fails when seo.description has 156 characters', { timeout: BUILD_TIMEOUT }, () => {
    const result = buildWithBook('lamentos-de-terror', (book) => {
      book.seo = { title: 'Título de prueba', description: 'é'.repeat(156) };
    });
    expect(result.status).not.toBe(0);
    expect(result.built).toBe(false);
    expect(result.output).toMatch(schemaErrorOf('lamentos-de-terror'));
    expect(result.output).toMatch(/seo\.description/);
  });

  it(
    'builds with seo at the limits: a 60-character title and a 155-character description',
    { timeout: BUILD_TIMEOUT },
    () => {
      const result = buildWithBook('susurros-de-terror', (book) => {
        book.seo = { title: 'é'.repeat(60), description: 'é'.repeat(155) };
      });
      expect(result.status, result.output).toBe(0);
      expect(result.built).toBe(true);
    },
  );

  it.each([
    [
      'an unknown key',
      'subtitle',
      (book: RawBook) => Object.assign(book, { subtitle: 'Clave que el modelo no tiene' }),
    ],
    [
      'an unknown key in details',
      'details',
      (book: RawBook) => Object.assign(book.details, { format: 'ebook' }),
    ],
    [
      'the premise quote missing',
      'premise.quote',
      (book: RawBook) => {
        delete (book.premise as Partial<RawBook['premise']>).quote;
      },
    ],
    [
      'an empty summary',
      'summary',
      (book: RawBook) => {
        book.summary = '   ';
      },
    ],
  ])(
    'fails with %s, naming the entry and %s: the build uses the strict books schema',
    (_label, field, change) => {
      const result = buildWithBook('susurros-de-terror', change);
      expect(result.status).not.toBe(0);
      expect(result.built).toBe(false);
      expect(result.output).toMatch(schemaErrorOf('susurros-de-terror'));
      expect(result.output).toContain(field);
    },
    BUILD_TIMEOUT,
  );

  it(
    'fails when an entry references an image that does not exist',
    { timeout: BUILD_TIMEOUT },
    () => {
      // image() de Astro resuelve la ruta al compilar: con una cadena cualquiera compilaría.
      const result = buildProject({
        prepare: (dir) => {
          editBook('lamentos-de-terror', (book) => {
            book.cover.image = '../../assets/books/no-existe.webp';
          })(dir);
          addCollectionProbe(dir, 'books');
        },
      });
      expect(result.status).not.toBe(0);
      expect(result.output).toMatch(/no-existe\.webp/);
    },
  );
});
