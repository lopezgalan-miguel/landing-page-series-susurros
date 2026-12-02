import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { imageMetadata } from 'astro/assets/utils';
import { z } from 'astro/zod';
import type { Loader, LoaderContext } from 'astro/loaders';
import { describe, expect, it, vi } from 'vitest';
import { bookSchema } from '../../src/lib/book-schema';
import { missingAttribution, validateContent } from '../../src/lib/content-validation';
import { legalSchema } from '../../src/lib/legal-schema';
import { plainText } from '../../src/lib/rich-text';
import { seriesSchema } from '../../src/lib/series-schema';
import { storySchema } from '../../src/lib/story-schema';
import { uiSchema } from '../../src/lib/ui-schema';
import { withContentValidation } from '../../src/lib/validated-loaders';
import { root } from './support/project';
import { parseMarkdown, parseYaml } from './support/yaml';

// Reglas críticas del contenido: el contenido real cumple los esquemas y las validaciones entre
// entradas, y los errores que más importan hacen fallar la compilación.

type Context = Parameters<typeof storySchema>[0];

// image() simulado, como el de Astro: la ruta tiene que apuntar a un archivo que exista y devuelve
// sus metadatos (src, width, height y format), leídos con la misma función que usa la compilación.
// Es asíncrono, como el de Astro: los esquemas se analizan con parseAsync.
const imageFrom = (dir: string) =>
  (() =>
    z.string().transform(async (src, context) => {
      const file = path.resolve(dir, src);
      if (!existsSync(file)) {
        context.addIssue({ code: 'custom', message: 'la imagen no existe', fatal: true });
        return z.NEVER;
      }
      return { src: file, ...(await imageMetadata(readFileSync(file), file)) };
    })) as unknown as Context['image'];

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

const bookSchemaForTests = bookSchema({ image: imageFrom(contentDir('books')) });
const seriesSchemaForTests = seriesSchema({ image: imageFrom(contentDir('series')) });

const books = await Promise.all(
  entries('books', '.yaml').map(async ({ id, source }) => ({
    id,
    data: await bookSchemaForTests.parseAsync(parseYaml(source)),
  })),
);
const stories = await Promise.all(
  entries('stories', '.md').map(async ({ id, source }) => ({
    id,
    data: await storySchema({ image: imageFrom(contentDir('stories')), reference }).parseAsync(
      parseMarkdown(source).data,
    ),
  })),
);

const rawBook = () => parseYaml(entries('books', '.yaml')[0].source) as Record<string, unknown>;
const rawSeries = () =>
  parseYaml(entries('series', '.yaml')[0].source) as Record<string, unknown> & {
    owner?: Record<string, unknown>;
    author: Record<string, unknown>;
  };

// Rutas de los errores de un análisis fallido («seo.image», «author.updated»…).
const issuePaths = async (schema: z.ZodType, data: unknown) => {
  const result = await schema.safeParseAsync(data);
  return result.success ? [] : result.error.issues.map((issue) => issue.path.join('.'));
};

// PNG mínimo (firma y cabecera IHDR) con las medidas pedidas: basta para leer sus metadatos.
const tempDir = mkdtempSync(path.join(tmpdir(), 'og-'));
const pngOfSize = (width: number, height: number) => {
  const header = Buffer.alloc(33);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(header, 0);
  header.writeUInt32BE(13, 8);
  header.write('IHDR', 12, 'latin1');
  header.writeUInt32BE(width, 16);
  header.writeUInt32BE(height, 20);
  header.set([8, 6, 0, 0, 0], 24);
  const file = path.join(tempDir, `${width}x${height}.png`);
  writeFileSync(file, header);
  return file;
};

describe('real content', () => {
  it('has the two books and their stories', () => {
    expect(books.map(({ id }) => id).sort()).toEqual(['lamentos-de-terror', 'susurros-de-terror']);
    expect(stories.length).toBe(books.reduce((sum, book) => sum + book.data.details.stories, 0));
  });

  it('passes the checks between entries', () => {
    expect(validateContent(books, stories)).toEqual([]);
  });

  it('has a valid series entry and valid interface texts', async () => {
    const [series] = entries('series', '.yaml');
    await expect(seriesSchemaForTests.parseAsync(parseYaml(series.source))).resolves.toBeDefined();
    const ui = JSON.parse(readFileSync(path.join(root, 'src/content/ui.json'), 'utf8'));
    expect(() => uiSchema.parse(ui)).not.toThrow();
  });

  it('gives the series and each book an SEO image of 1200 × 630 and an update date', async () => {
    const series = await seriesSchemaForTests.parseAsync(rawSeries());
    const withSeo = [
      { id: 'series', data: series },
      ...[...books].sort((a, b) => a.id.localeCompare(b.id)),
    ];
    // Cada página con imagen propia tiene su archivo en src/assets/og/, con su nombre.
    expect(
      withSeo.map(({ data }) => {
        const image = data.seo?.image;
        return (
          image && {
            file: path.relative(root, image.src),
            format: image.format,
            width: image.width,
            height: image.height,
          }
        );
      }),
    ).toEqual([
      { file: 'src/assets/og/series.jpg', format: 'jpg', width: 1200, height: 630 },
      { file: 'src/assets/og/lamentos-de-terror.jpg', format: 'jpg', width: 1200, height: 630 },
      { file: 'src/assets/og/susurros-de-terror.jpg', format: 'jpg', width: 1200, height: 630 },
    ]);
    // Imagen propia: tres archivos distintos, no la misma imagen copiada con tres nombres.
    const hashes = withSeo.map(({ data }) =>
      createHash('sha256').update(readFileSync(data.seo.image.src)).digest('hex'),
    );
    expect(new Set(hashes).size).toBe(withSeo.length);
    for (const updated of [
      series.updated,
      series.author.updated,
      ...books.map((b) => b.data.updated),
    ]) {
      expect(updated).toBeInstanceOf(Date);
      expect(Number.isNaN((updated as Date).getTime())).toBe(false);
    }
  });

  it('does not repeat a title or a description between pages', async () => {
    const series = await seriesSchemaForTests.parseAsync(rawSeries());
    const legal = entries('legal', '.md').map(({ source }) =>
      legalSchema.parse(parseMarkdown(source).data),
    );
    const ui = uiSchema.parse(
      JSON.parse(readFileSync(path.join(root, 'src/content/ui.json'), 'utf8')),
    );
    const authorDescription = series.author.phrase ?? series.author.bio ?? '';
    // Portada, libros, autor, legales y 404: lo que cada página pone en <title> y en la descripción.
    const pages = [
      { title: series.seo?.title, description: series.seo?.description },
      ...books.map(({ data }) => ({ title: data.seo?.title, description: data.seo?.description })),
      { title: series.author.name, description: plainText(authorDescription) },
      ...legal.map(({ title, description }) => ({ title, description })),
      { title: ui.notFound.title, description: ui.notFound.description },
    ];
    expect(pages).toHaveLength(7);
    const normalized = (values: (string | undefined)[]) =>
      values.map((value) => value?.trim().toLocaleLowerCase('es'));
    const titles = normalized(pages.map(({ title }) => title));
    const descriptions = normalized(pages.map(({ description }) => description));
    expect(titles).not.toContain(undefined);
    expect(descriptions).not.toContain(undefined);
    expect(new Set(titles).size).toBe(titles.length);
    expect(new Set(descriptions).size).toBe(descriptions.length);
    // Límites de los buscadores en todas las páginas, no solo en las que validan con seo, y texto
    // plano: ni marcas de cursiva (*…*) ni saltos de línea en <title> ni en la descripción.
    for (const { title, description } of pages) {
      expect(title?.trim().length).toBeGreaterThan(0);
      expect(title?.length).toBeLessThanOrEqual(60);
      expect(description?.trim().length).toBeGreaterThan(0);
      expect(description?.length).toBeLessThanOrEqual(155);
      expect(title).not.toMatch(/[*\n]/);
      expect(description).not.toMatch(/[*\n]/);
    }
  });
});

describe('content that must fail', () => {
  const book = rawBook;
  const schema = bookSchemaForTests;

  it('rejects an Amazon link outside amazon.es', async () => {
    const data = book();
    data.editions = [
      { format: 'kindle', asin: 'B0FVQFTXS6', url: 'https://www.amazon.com/dp/B0FVQFTXS6' },
    ];
    expect((await schema.safeParseAsync(data)).success).toBe(false);
  });

  it('accepts an attribution tag made of parameters and rejects anything else', async () => {
    const withTag = (tag: unknown) => ({ ...book(), attribution: { card: tag } });
    // Forma real de la consola de Amazon Ads: mayúsculas, cifras y guiones bajos.
    const real = 'maas=maas_adg_92547F5A3B7DB5E3E0C3F4BE8C0A1B01_afap_abs&ref_=aa_maas&tag=maas';
    expect(await issuePaths(schema, withTag(real))).toEqual([]);
    const both = { ...book(), attribution: { card: real, closing: 'maas=b&tag=maas' } };
    expect(await issuePaths(schema, both)).toEqual([]);
    expect(await issuePaths(schema, { ...book(), attribution: {} })).toEqual([]);
    for (const bad of [
      'https://www.amazon.es/dp/B0FVQFTXS6?maas=abc&tag=maas',
      '?maas=abc&tag=maas',
      'maas=abc#frag',
      'maas=abc& tag=maas',
      'maas',
      'maas=abc&&tag=maas',
      'maas=abc&',
      '=abc',
    ]) {
      expect(await issuePaths(schema, withTag(bad)), bad).toEqual(['attribution.card']);
    }
    const closing = { ...book(), attribution: { closing: 'https://amazon.es/?tag=maas' } };
    expect(await issuePaths(schema, closing)).toEqual(['attribution.closing']);
  });

  it('rejects an image that does not exist', async () => {
    const data = book();
    data.cover = { image: '../../assets/books/no-existe.webp', alt: 'Portada' };
    expect((await schema.safeParseAsync(data)).success).toBe(false);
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

  it('rejects a series entry without the owner data', async () => {
    // La serie real tiene que traer los cuatro datos del titular: si no, esta prueba no prueba nada.
    expect(Object.keys(rawSeries().owner ?? {}).sort()).toEqual([
      'address',
      'email',
      'name',
      'taxId',
    ]);
    const withoutOwner = rawSeries();
    delete withoutOwner.owner;
    expect((await seriesSchemaForTests.safeParseAsync(withoutOwner)).success).toBe(false);
  });

  it('rejects a book or a series entry without seo or without an update date', async () => {
    const without = (data: Record<string, unknown>, key: string) =>
      Object.fromEntries(Object.entries(data).filter(([name]) => name !== key));
    const bookWithout = (key: string) => without(book(), key);
    const seriesWithout = (key: string) => without(rawSeries(), key);
    const seriesWithoutAuthorDate = rawSeries();
    delete seriesWithoutAuthorDate.author.updated;
    expect(await issuePaths(schema, bookWithout('seo'))).toEqual(['seo']);
    expect(await issuePaths(schema, bookWithout('updated'))).toEqual(['updated']);
    expect(await issuePaths(seriesSchemaForTests, seriesWithout('seo'))).toEqual(['seo']);
    expect(await issuePaths(seriesSchemaForTests, seriesWithout('updated'))).toEqual(['updated']);
    expect(await issuePaths(seriesSchemaForTests, seriesWithoutAuthorDate)).toEqual([
      'author.updated',
    ]);
  });

  it('rejects an SEO image that does not measure exactly 1200 × 630', async () => {
    const withSeoImage = (image: string) => ({
      ...book(),
      seo: { title: 'Título de prueba', description: 'Descripción de prueba', image },
    });
    // Control: la misma entrada con una imagen de 1200 × 630 sí cumple el esquema.
    expect(await issuePaths(schema, withSeoImage(pngOfSize(1200, 630)))).toEqual([]);
    // Sin imagen, la portada (640 × 1025), una más alta y una más ancha: todas fallan en seo.
    for (const data of [
      { ...book(), seo: { title: 'Título de prueba', description: 'Descripción de prueba' } },
      withSeoImage('../../assets/books/susurros-de-terror-cover.webp'),
      withSeoImage(pngOfSize(1200, 631)),
      withSeoImage(pngOfSize(1201, 630)),
      withSeoImage(pngOfSize(2400, 1260)),
    ]) {
      const paths = await issuePaths(schema, data);
      expect(paths).toEqual([expect.stringMatching(/^seo(\.image)?$/)]);
    }
    // La serie valida igual: la regla vale para todo seo con imagen, no solo para los libros.
    const seriesSeo = { title: 'Título de prueba', description: 'Descripción de prueba' };
    expect(
      await issuePaths(seriesSchemaForTests, {
        ...rawSeries(),
        seo: { ...seriesSeo, image: pngOfSize(1200, 630) },
      }),
    ).toEqual([]);
    for (const seo of [seriesSeo, { ...seriesSeo, image: pngOfSize(1200, 631) }]) {
      expect(await issuePaths(seriesSchemaForTests, { ...rawSeries(), seo })).toEqual([
        expect.stringMatching(/^seo(\.image)?$/),
      ]);
    }
  });

  it('rejects interface texts with a missing key', () => {
    const ui = JSON.parse(readFileSync(path.join(root, 'src/content/ui.json'), 'utf8'));
    delete ui.notFound.homeLink;
    expect(uiSchema.safeParse(ui).success).toBe(false);
  });
});

describe('missing attribution tags', () => {
  type Tags = { card?: string; closing?: string };
  type Book = {
    id: string;
    data: { number: number; details: { stories: number }; attribution?: Tags };
  };
  const book = (id: string, attribution?: Tags): Book => ({
    id,
    data: { number: 1, details: { stories: 0 }, attribution },
  });
  // Sin depender del orden: libro y campo de cada aviso, ordenados.
  const found = (input: Book[]) =>
    missingAttribution(input)
      .map(({ entries, field }) => ({ entries, field }))
      .sort((x, y) => (x.entries[0] + x.field).localeCompare(y.entries[0] + y.field));

  it('reports nothing when every book has both tags', () => {
    expect(
      missingAttribution([book('a', { card: 'maas=1&tag=maas', closing: 'maas=2&tag=maas' })]),
    ).toEqual([]);
    expect(missingAttribution([])).toEqual([]);
  });

  it('reports the book and position of each tag that is missing', () => {
    expect(found([book('a')])).toEqual([
      { entries: ['a'], field: 'attribution.card' },
      { entries: ['a'], field: 'attribution.closing' },
    ]);
    expect(found([book('a', {})])).toEqual(found([book('a')]));
    expect(found([book('a', { card: 'maas=1&tag=maas' })])).toEqual([
      { entries: ['a'], field: 'attribution.closing' },
    ]);
    expect(found([book('a', { closing: 'maas=1&tag=maas' })])).toEqual([
      { entries: ['a'], field: 'attribution.card' },
    ]);
  });

  it('treats an empty tag as missing', () => {
    expect(found([book('a', { card: '', closing: 'maas=1&tag=maas' })])).toEqual([
      { entries: ['a'], field: 'attribution.card' },
    ]);
  });

  // Cada libro con sus propias etiquetas: no se arrastran las de otro libro ni se para en el primero.
  it('checks every book against its own tags', () => {
    expect(
      found([
        book('a', { closing: 'x=1' }),
        book('b', { card: 'x=1', closing: 'x=2' }),
        book('c', { card: 'x=1' }),
        book('d'),
      ]),
    ).toEqual([
      { entries: ['a'], field: 'attribution.card' },
      { entries: ['c'], field: 'attribution.closing' },
      { entries: ['d'], field: 'attribution.card' },
      { entries: ['d'], field: 'attribution.closing' },
    ]);
  });

  // El mensaje es lo que sale en la compilación: tiene que decir qué libro y qué posición.
  it('names the book and the position in each message', () => {
    const [card, closing] = [...missingAttribution([book('b')])].sort((x, y) =>
      x.field.localeCompare(y.field),
    );
    expect(card.message).toContain('«b»');
    expect(card.message).toContain('card');
    expect(closing.message).toContain('«b»');
    expect(closing.message).toContain('closing');
  });

  // Con el contenido real: un aviso por cada libro y posición sin etiqueta, sin fijar cuántas hay,
  // porque las etiquetas llegarán con la fase 0. Hoy no hay ninguna: cuatro avisos.
  it('reports every tag missing from the real content', () => {
    const expected = books
      .flatMap(({ id, data }) =>
        (['card', 'closing'] as const)
          .filter((position) => !data.attribution?.[position])
          .map((position) => ({ entries: [id], field: `attribution.${position}` })),
      )
      .sort((x, y) => (x.entries[0] + x.field).localeCompare(y.entries[0] + y.field));
    expect(found(books)).toEqual(expected);
  });

  // La compilación avisa con el logger del loader y no falla: los dos loaders envueltos, con
  // libros válidos a los que les faltan etiquetas, terminan sin error y escriben un aviso por
  // cada etiqueta que falta, una sola vez aunque se carguen las dos colecciones.
  it('warns once per missing tag while loading, without failing', async () => {
    const tagged = books.map((entry, index) => ({
      ...entry,
      data: {
        ...entry.data,
        attribution: index === 0 ? { card: 'maas=1&tag=maas', closing: 'maas=2&tag=maas' } : {},
      },
    }));
    const untagged = tagged.slice(1).map(({ id }) => id);
    const warn = vi.fn();
    const context = (values: unknown[]) =>
      ({
        store: { values: () => values },
        logger: { warn, info: vi.fn(), error: vi.fn(), debug: vi.fn() },
      }) as unknown as LoaderContext;
    const noop: Loader = { name: 'noop', load: async () => {} };
    const loaders = withContentValidation({ books: noop, stories: noop });

    await loaders.books.load(context(tagged));
    await loaders.stories.load(context(stories));

    const messages = warn.mock.calls.map(([message]) => String(message));
    expect(messages).toHaveLength(untagged.length * 2);
    for (const id of untagged) {
      expect(messages.filter((message) => message.includes(`«${id}»`))).toHaveLength(2);
    }
  });
});
