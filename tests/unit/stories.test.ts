import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { z } from 'astro/zod';
import { describe, expect, it } from 'vitest';
import { validateContent, type BookInput } from '../../src/lib/content-validation';
import { storySchema } from '../../src/lib/story-schema';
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
  toContentText,
} from './support/mockup';
import { fileNames, fromRoot } from './support/project';
import {
  expectedStories,
  LAMENTOS,
  readStory,
  readStoryFile,
  storiesDir,
  storyAssetName,
  storyAssetPath,
  storyAssetsDir,
  storyIds,
  SUSURROS,
  type ExpectedStory,
  type RawStory,
} from './support/stories';
import { parseYaml } from './support/yaml';

// Colección `stories` (content-model.md): 17 entradas Markdown en src/content/stories/, una por
// relato, con título, libro, orden, sinopsis, imagen y texto alternativo del mockup, sin short,
// sin seo y sin cuerpo todavía; y sus 17 imágenes en src/assets/stories/, copiadas del mockup sin
// recomprimir. Estas pruebas leen los archivos; las de compilación están en content-build.test.ts.

const sha256 = (file: string) => createHash('sha256').update(readFileSync(file)).digest('hex');

// image() simulado: la ruta, relativa al archivo de la entrada, tiene que llevar a un archivo que
// exista, como exige Astro.
type Context = Parameters<typeof storySchema>[0];
const image = (() =>
  z
    .string()
    .refine((relative) => existsSync(path.resolve(storiesDir, relative)), 'la imagen no existe')
    .transform((relative) => ({
      src: path.resolve(storiesDir, relative),
      width: 1,
      height: 1,
      format: 'webp' as const,
    }))) as unknown as Context['image'];
// reference() simulado: como el de Astro, convierte el id en { id, collection }.
const reference = ((collection: string) =>
  z
    .string()
    .min(1)
    .transform((id) => ({ id, collection }))) as unknown as Context['reference'];
const schema = storySchema({ image, reference });

// Todos los textos de la entrada, con su ruta.
const strings = (value: unknown, route = ''): [string, string][] => {
  if (typeof value === 'string') return [[route, value]];
  if (value && typeof value === 'object')
    return Object.entries(value).flatMap(([key, item]) =>
      strings(item, route ? `${route}.${key}` : key),
    );
  return [];
};

const byBook = (book: string) => expectedStories.filter((story) => story.book === book);

describe('stories collection files', () => {
  it('has exactly the 17 Markdown entries in src/content/stories/, named by id', () => {
    expect(fileNames(storiesDir)).toEqual(storyIds.map((id) => `${id}.md`).sort());
    expect(fileNames(storiesDir)).toHaveLength(17);
  });

  it('has 10 stories of Susurros de terror and 7 of Lamentos de terror', () => {
    const books = fileNames(storiesDir).map((name) => readStory(path.basename(name, '.md')).book);
    expect(books.filter((book) => book === SUSURROS)).toHaveLength(10);
    expect(books.filter((book) => book === LAMENTOS)).toHaveLength(7);
    expect(books).toHaveLength(17);
  });

  it.each(expectedStories)('$id belongs to $book with order $order', ({ id, book, order }) => {
    const story = readStory(id);
    // El libro va por su id, el nombre del archivo de books, como lo resuelve reference().
    expect(story.book).toBe(book);
    expect(story.order).toBe(order);
  });

  it.each([
    [SUSURROS, 10],
    [LAMENTOS, 7],
  ] as const)('%s has the orders 1 to %i, without gaps or repeats', (book, total) => {
    const orders = byBook(book)
      .map(({ id }) => readStory(id).order)
      .sort((a, b) => a - b);
    expect(orders).toEqual(Array.from({ length: total }, (_, index) => index + 1));
  });

  it.each(expectedStories)('$id has the title «$title»', ({ id, title }) => {
    expect(readStory(id).title).toBe(title);
  });

  it.each(expectedStories)('$id passes the stories schema', ({ id }) => {
    const result = schema.safeParse(readStory(id));
    expect(result.error?.issues ?? []).toEqual([]);
    expect(result.success).toBe(true);
    expect(result.data?.book).toEqual({ id: readStory(id).book, collection: 'books' });
  });

  it.each(expectedStories)(
    '$id only has the fields with data: no short, no seo and no body yet',
    ({ id }) => {
      const { data, body } = readStoryFile(id);
      expect(Object.keys(data).sort()).toEqual(
        ['alt', 'book', 'image', 'order', 'synopsis', 'title'].sort(),
      );
      expect(data).not.toHaveProperty('short');
      expect(data).not.toHaveProperty('seo');
      // El cuerpo es el fragmento de apertura de la v1: todavía vacío.
      expect(body.trim()).toBe('');
    },
  );

  it.each(expectedStories)(
    '$id stores plain texts: no empty strings, HTML, entities or line breaks',
    ({ id }) => {
      for (const [route, value] of strings(readStory(id))) {
        expect(value.trim(), route).toBe(value);
        expect(value.length, route).toBeGreaterThan(0);
        expect(value, route).not.toMatch(/<\/?[a-z][^>]*>/i);
        expect(value, route).not.toMatch(/&(#x?[0-9a-f]+|[a-z]+);/i);
        // El mockup no tiene <br> en los relatos: un bloque YAML (| o >) dejaría saltos.
        expect(value, route).not.toMatch(/[\r\n]/);
      }
    },
  );

  it('marks italics only in the synopsis of «La mujer», as *Susurros de terror*', () => {
    // content-model.md, «Cursiva y salto de línea»: el <i> del mockup va entre asteriscos.
    const withAsterisks = storyIds.flatMap((id) =>
      strings(readStory(id))
        .filter(([, value]) => value.includes('*'))
        .map(([route]) => `${id}:${route}`),
    );
    expect(withAsterisks).toEqual(['la-mujer:synopsis']);
    const { synopsis } = readStory('la-mujer');
    expect(synopsis.match(/\*/g)).toHaveLength(2);
    expect(synopsis).toContain('un ejemplar de *Susurros de terror*, escrito por su exmarido.');
  });

  it('does not repeat titles, synopses or alt texts between stories', () => {
    const stories = storyIds.map((id) => readStory(id));
    for (const field of ['title', 'synopsis', 'alt'] as const)
      expect(new Set(stories.map((story) => story[field])).size, field).toBe(17);
  });

  it('the real entries pass the validations between entries', () => {
    // Los dos libros reales, con su details.stories, y los 17 relatos con el libro resuelto
    // como lo entrega reference(): { id }.
    const books: BookInput[] = [SUSURROS, LAMENTOS].map((id) => ({
      id,
      data: parseYaml(readFileSync(fromRoot('src/content/books', `${id}.yaml`), 'utf8')) as {
        number: number;
        details: { stories: number };
      },
    }));
    const stories = storyIds.map((id) => {
      const { book, order } = readStory(id);
      return { id, data: { book: { id: book }, order } };
    });
    expect(validateContent(books, stories)).toEqual([]);
    expect(books.map(({ data }) => data.details.stories)).toEqual([10, 7]);
  });
});

describe('stories images', () => {
  it('has exactly the 17 story images in src/assets/stories/, one per id', () => {
    expect(fileNames(storyAssetsDir)).toEqual(storyIds.map(storyAssetName).sort());
  });

  it.each(storyIds)('%s image is a WebP file', (id) => {
    const file = storyAssetPath(id);
    expect(existsSync(file)).toBe(true);
    const bytes = readFileSync(file);
    expect(bytes.length).toBeGreaterThan(1024);
    expect(bytes.subarray(0, 4).toString('latin1')).toBe('RIFF');
    expect(bytes.subarray(8, 12).toString('latin1')).toBe('WEBP');
  });

  it('has 17 different images (none is a copy of another)', () => {
    expect(new Set(storyIds.map((id) => sha256(storyAssetPath(id)))).size).toBe(17);
  });

  it.each(storyIds)('%s references its own image with a relative path', (id) => {
    const story = readStory(id);
    // Ruta relativa al archivo de la entrada, la que resuelve image() de Astro.
    expect(story.image).toBe(`../../assets/stories/${storyAssetName(id)}`);
    expect(path.resolve(storiesDir, story.image)).toBe(storyAssetPath(id));
    expect(existsSync(path.resolve(storiesDir, story.image))).toBe(true);
  });

  describe.skipIf(!hasMockupAssets)('compared with mockups/src/assets/', () => {
    it.each(expectedStories)(
      '$id has the same bytes as $source (not recompressed)',
      ({ id, source }) => {
        const original = path.join(mockupAssetsDir, source);
        expect(existsSync(original), original).toBe(true);
        expect(readFileSync(storyAssetPath(id)).equals(readFileSync(original))).toBe(true);
      },
    );
  });
});

// Imágenes de contenido de src/assets/ (todo menos las tipografías), con su ruta relativa.
const contentImages = (): string[] => {
  const assetsDir = fromRoot('src/assets');
  return readdirSync(assetsDir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => path.relative(assetsDir, path.join(entry.parentPath, entry.name)))
    .filter((file) => !file.startsWith(`fonts${path.sep}`))
    .sort();
};

// Las 24 imágenes de contenido y el archivo del mockup del que sale cada una.
const expectedImages: [string, string][] = [
  ...expectedStories.map(({ id, source }): [string, string] => [`stories/${id}.webp`, source]),
  ['books/susurros-de-terror-cover.webp', 'susurros.webp'],
  ['books/susurros-de-terror-premise.webp', 'aplus-susurros-cabecera.webp'],
  ['books/susurros-de-terror-closing.webp', 'aplus-susurros-conexiones.webp'],
  ['books/lamentos-de-terror-cover.webp', 'lamentos.webp'],
  ['books/lamentos-de-terror-premise.webp', 'aplus-lamentos-cabecera.webp'],
  ['books/lamentos-de-terror-closing.webp', 'aplus-lamentos-llegada.webp'],
  ['series/hero.webp', 'corridor.webp'],
];

describe('content images in src/assets/', () => {
  it('has exactly 24: 17 stories, 2 covers, 2 premises, 2 closings and the series hero', () => {
    const images = contentImages();
    expect(images).toEqual(expectedImages.map(([file]) => file.split('/').join(path.sep)).sort());
    expect(images).toHaveLength(24);
    expect(images.filter((file) => file.startsWith(`stories${path.sep}`))).toHaveLength(17);
  });

  it('has 24 different images (no story image is a copy of a book or series one)', () => {
    const hashes = expectedImages.map(([file]) => sha256(fromRoot('src/assets', file)));
    expect(new Set(hashes).size).toBe(24);
  });

  describe.skipIf(!hasMockupAssets)('compared with mockups/src/assets/', () => {
    it('finds each of the 24 mockup content images in src/assets/ with the same bytes', () => {
      const byHash = new Map(
        contentImages().map((file) => [sha256(fromRoot('src/assets', file)), file]),
      );
      for (const [file, source] of expectedImages) {
        const original = path.join(mockupAssetsDir, source);
        expect(existsSync(original), original).toBe(true);
        expect(byHash.get(sha256(original)), source).toBe(file.split('/').join(path.sep));
      }
    });
  });
});

// Relatos de un panel del mockup («Explora los relatos»), en el orden en que aparecen.
interface MockupStory {
  number: string;
  title: string;
  synopsis: string;
  alt: string;
  source: string;
}
const mockupStories = (html: string, key: string): MockupStory[] => {
  const panel = slice(html, `<section class="story-panel" id="relatos-${key}"`, '</section>');
  const list = slice(panel, '<ol class="story-list"', '</ol>');
  const items = list.split('<li class="story-entry">').slice(1);
  return items.map((item, index) => {
    const what = `relato ${index + 1} de ${key}`;
    const copy = slice(item, '<div class="story-copy">', '</div>');
    return {
      number: textOf(copy, /<span class="story-number"[^>]*>([\s\S]*?)<\/span>/, `número ${what}`),
      title: textOf(copy, /<h4[^>]*>([\s\S]*?)<\/h4>/, `título ${what}`),
      synopsis: textOf(copy, /<p[^>]*>([\s\S]*?)<\/p>/, `sinopsis ${what}`),
      alt: imageAlt(item, what),
      source: imageSource(item, what),
    };
  });
};

// Relatos de un libro en las entradas, ordenados por order.
const entriesOf = (book: string) =>
  byBook(book)
    .map(({ id }) => ({ id, ...readStory(id) }))
    .sort((a, b) => a.order - b.order);

describe.skipIf(!hasMockupTemplate)('stories compared with landing.template.html', () => {
  const html = hasMockupTemplate ? readMockupTemplate() : '';
  const books = [
    [SUSURROS, 'susurros', 10],
    [LAMENTOS, 'lamentos', 7],
  ] as const;

  it.each(books)('%s: the mockup panel relatos-%s lists %i stories', (_book, key, total) => {
    expect(mockupStories(html, key)).toHaveLength(total);
    expect(
      all(slice(html, `id="relatos-${key}"`, '</section>'), /<li (class="story-entry")/),
    ).toHaveLength(total);
  });

  it.each(books)('%s: the mockup titles are those of the expected ids, in order', (book, key) => {
    // Comprueba la tabla de ids y títulos de support/stories.ts, que usan las pruebas sin mockup.
    expect(mockupStories(html, key).map(({ title }) => title)).toEqual(
      expectedStories.filter((story) => story.book === book).map(({ title }) => title),
    );
  });

  it.each(books)('%s stories have the titles of the mockup, in the same order', (book, key) => {
    expect(entriesOf(book).map(({ title }) => title)).toEqual(
      mockupStories(html, key).map(({ title }) => title),
    );
  });

  it.each(books)('%s stories have the synopses of the mockup, in the same order', (book, key) => {
    expect(entriesOf(book).map(({ synopsis }) => synopsis)).toEqual(
      mockupStories(html, key).map(({ synopsis }) => synopsis),
    );
  });

  it.each(books)('%s stories have the alt texts of the mockup, in the same order', (book, key) => {
    expect(entriesOf(book).map(({ alt }) => alt)).toEqual(
      mockupStories(html, key).map(({ alt }) => alt),
    );
  });

  it.each(books)('%s stories have the order of the mockup number (01, 02…)', (book, key) => {
    expect(entriesOf(book).map(({ order }) => order)).toEqual(
      mockupStories(html, key).map(({ number }) => Number(number)),
    );
  });

  it.each(expectedStories)(
    '$id comes from the mockup image $source, in the place of its order',
    ({ key, order, source }: ExpectedStory) => {
      expect(mockupStories(html, key)[order - 1].source).toBe(source);
    },
  );

  it('keeps the italics of «La mujer» as asterisks, without HTML', () => {
    const item = mockupStories(html, 'lamentos')[6];
    const original = slice(
      slice(html, '<section class="story-panel" id="relatos-lamentos"', '</section>'),
      '<h4>La mujer</h4>',
      '</li>',
    );
    // El mockup lo marca con <i>: la normalización da exactamente el texto guardado.
    expect(original).toMatch(/<i>Susurros de terror<\/i>/);
    expect(readStory('la-mujer').synopsis).toBe(item.synopsis);
    expect(readStory('la-mujer').synopsis).toBe(
      toContentText(first(original, /<p>([\s\S]*?)<\/p>/, 'sinopsis de La mujer')),
    );
  });

  it('every story text of the entries is in the mockup (no invented text)', () => {
    const texts = (['susurros', 'lamentos'] as const).flatMap((key) =>
      mockupStories(html, key).flatMap(({ title, synopsis, alt }) => [title, synopsis, alt]),
    );
    for (const id of storyIds) {
      const story: RawStory = readStory(id);
      for (const field of ['title', 'synopsis', 'alt'] as const)
        expect(texts, `${id}.${field}`).toContain(story[field]);
    }
  });
});
