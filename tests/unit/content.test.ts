import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { z } from 'astro/zod';
import { describe, expect, it } from 'vitest';
import { bookSchema } from '../../src/lib/book-schema';
import { validateContent } from '../../src/lib/content-validation';
import { seriesSchema } from '../../src/lib/series-schema';
import { storySchema } from '../../src/lib/story-schema';
import { uiSchema } from '../../src/lib/ui-schema';
import { root } from './support/project';
import { parseMarkdown, parseYaml } from './support/yaml';

// Reglas críticas del contenido: el contenido real cumple los esquemas y las validaciones entre
// entradas, y los errores que más importan hacen fallar la compilación.

type Context = Parameters<typeof storySchema>[0];

// image() simulado: la ruta tiene que apuntar a un archivo que exista, como en la compilación.
const imageFrom = (dir: string) =>
  (() =>
    z
      .string()
      .refine(
        (src) => existsSync(path.resolve(dir, src)),
        'la imagen no existe',
      )) as unknown as Context['image'];

// reference() simulado: convierte el id en { id, collection }, como Astro.
const reference = ((collection: string) =>
  z.string().transform((id) => ({ id, collection }))) as unknown as Context['reference'];

const contentDir = (collection: string) => path.join(root, 'src/content', collection);
const entries = (collection: string, extension: string) =>
  readdirSync(contentDir(collection))
    .filter((file) => file.endsWith(extension))
    .map((file) => ({
      id: path.basename(file, extension),
      source: readFileSync(path.join(contentDir(collection), file), 'utf8'),
    }));

const books = entries('books', '.yaml').map(({ id, source }) => ({
  id,
  data: bookSchema({ image: imageFrom(contentDir('books')) }).parse(parseYaml(source)),
}));
const stories = entries('stories', '.md').map(({ id, source }) => ({
  id,
  data: storySchema({ image: imageFrom(contentDir('stories')), reference }).parse(
    parseMarkdown(source).data,
  ),
}));

describe('real content', () => {
  it('has the two books and their stories', () => {
    expect(books.map(({ id }) => id).sort()).toEqual(['lamentos-de-terror', 'susurros-de-terror']);
    expect(stories.length).toBe(books.reduce((sum, book) => sum + book.data.details.stories, 0));
  });

  it('passes the checks between entries', () => {
    expect(validateContent(books, stories)).toEqual([]);
  });

  it('has a valid series entry and valid interface texts', () => {
    const [series] = entries('series', '.yaml');
    expect(() =>
      seriesSchema({ image: imageFrom(contentDir('series')) }).parse(parseYaml(series.source)),
    ).not.toThrow();
    const ui = JSON.parse(readFileSync(path.join(root, 'src/content/ui.json'), 'utf8'));
    expect(() => uiSchema.parse(ui)).not.toThrow();
  });
});

describe('content that must fail', () => {
  const book = () => parseYaml(entries('books', '.yaml')[0].source) as Record<string, unknown>;
  const schema = bookSchema({ image: imageFrom(contentDir('books')) });

  it('rejects an Amazon link outside amazon.es', () => {
    const data = book();
    data.editions = [
      { format: 'kindle', asin: 'B0FVQFTXS6', url: 'https://www.amazon.com/dp/B0FVQFTXS6' },
    ];
    expect(schema.safeParse(data).success).toBe(false);
  });

  it('rejects an image that does not exist', () => {
    const data = book();
    data.cover = { image: '../../assets/books/no-existe.webp', alt: 'Portada' };
    expect(schema.safeParse(data).success).toBe(false);
  });

  it('rejects a story whose book does not exist or whose order is repeated', () => {
    const [first, second] = stories;
    const broken = [
      { ...first, data: { ...first.data, book: { id: 'no-existe' } } },
      { ...second, data: { ...second.data, order: 99 } },
      ...stories.slice(2),
    ];
    const fields = validateContent(books, broken).map((issue) => issue.field);
    expect(fields).toContain('book');
    expect(fields).toContain('order');
  });

  it('rejects a series entry without the owner data', () => {
    const series = () =>
      parseYaml(entries('series', '.yaml')[0].source) as Record<string, unknown> & {
        owner?: Record<string, unknown>;
      };
    const schema = seriesSchema({ image: imageFrom(contentDir('series')) });
    // La serie real tiene que traer los cuatro datos del titular: si no, esta prueba no prueba nada.
    expect(Object.keys(series().owner ?? {}).sort()).toEqual(['address', 'email', 'name', 'taxId']);
    const withoutOwner = series();
    delete withoutOwner.owner;
    expect(schema.safeParse(withoutOwner).success).toBe(false);
    // Un dato que falta o queda vacío también hace fallar la compilación.
    for (const key of ['name', 'taxId', 'address', 'email']) {
      const missing = series();
      delete missing.owner?.[key];
      const empty = series();
      if (empty.owner) empty.owner[key] = '  ';
      expect(schema.safeParse(missing).success, `owner.${key} missing`).toBe(false);
      expect(schema.safeParse(empty).success, `owner.${key} empty`).toBe(false);
    }
  });

  it('rejects interface texts with a missing key', () => {
    const ui = JSON.parse(readFileSync(path.join(root, 'src/content/ui.json'), 'utf8'));
    delete ui.notFound.homeLink;
    expect(uiSchema.safeParse(ui).success).toBe(false);
  });
});
