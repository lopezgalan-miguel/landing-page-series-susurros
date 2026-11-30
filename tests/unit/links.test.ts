import { readFileSync } from 'node:fs';
import { describe, expect, expectTypeOf, it } from 'vitest';
import type { Book } from '../../src/lib/book-schema';
import { amazonLink } from '../../src/lib/links';
import { fromRoot } from './support/project';
import { parseYaml } from './support/yaml';

// lib/links.ts: función pura que devuelve la URL de Amazon de una edición tal como está en la
// colección, sin etiqueta de Attribution (PR-07). Recibe datos, no importa astro:content.

type Format = 'kindle' | 'paperback' | 'hardcover';
interface Edition {
  format: Format;
  asin: string;
  url: string;
}
interface BookData {
  title: string;
  editions: Edition[];
}

const readBook = (id: string): BookData =>
  parseYaml(readFileSync(fromRoot(`src/content/books/${id}.yaml`), 'utf8')) as BookData;

const escape = (value: string): string => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Congela el objeto y todo lo que contiene: cualquier escritura lanza en modo estricto.
const deepFreeze = <T>(value: T): T => {
  if (value && typeof value === 'object') {
    for (const inner of Object.values(value)) deepFreeze(inner);
    Object.freeze(value);
  }
  return value;
};

const multi = (): BookData => ({
  title: 'Libro de prueba',
  editions: [
    { format: 'paperback', asin: 'B000000001', url: 'https://www.amazon.es/dp/B000000001' },
    { format: 'kindle', asin: 'B000000002', url: 'https://www.amazon.es/dp/B000000002' },
    { format: 'hardcover', asin: 'B000000003', url: 'https://www.amazon.es/dp/B000000003' },
  ],
});

describe('amazonLink', () => {
  it('returns the kindle URL of each real book read from the YAML', () => {
    expect(amazonLink(readBook('susurros-de-terror'), 'kindle')).toBe(
      'https://www.amazon.es/dp/B0FVQFTXS6',
    );
    expect(amazonLink(readBook('lamentos-de-terror'), 'kindle')).toBe(
      'https://www.amazon.es/dp/B0HN65S3HJ',
    );
  });

  it('returns the first edition of each real book when the format is omitted', () => {
    expect(amazonLink(readBook('susurros-de-terror'))).toBe('https://www.amazon.es/dp/B0FVQFTXS6');
    expect(amazonLink(readBook('lamentos-de-terror'))).toBe('https://www.amazon.es/dp/B0HN65S3HJ');
  });

  it('returns the edition of the requested format and no other', () => {
    const book = multi();
    expect(amazonLink(book, 'kindle')).toBe('https://www.amazon.es/dp/B000000002');
    expect(amazonLink(book, 'hardcover')).toBe('https://www.amazon.es/dp/B000000003');
    expect(amazonLink(book, 'paperback')).toBe('https://www.amazon.es/dp/B000000001');
  });

  it('returns the first edition in collection order, not the kindle one, without a format', () => {
    expect(amazonLink(multi())).toBe('https://www.amazon.es/dp/B000000001');
  });

  it('uses the first edition of the requested format when it appears twice', () => {
    const book = multi();
    book.editions.push({
      format: 'kindle',
      asin: 'B000000009',
      url: 'https://www.amazon.es/dp/B000000009',
    });
    expect(amazonLink(book, 'kindle')).toBe('https://www.amazon.es/dp/B000000002');
  });

  it('throws an Error naming the book and the format when a real book lacks that edition', () => {
    for (const id of ['susurros-de-terror', 'lamentos-de-terror']) {
      const book = readBook(id);
      for (const format of ['hardcover', 'paperback'] as const) {
        let thrown: unknown;
        try {
          amazonLink(book, format);
        } catch (error) {
          thrown = error;
        }
        // Un Error de verdad (no una cadena ni undefined) y el mismo mensaje nombra ambas cosas.
        expect(thrown).toBeInstanceOf(Error);
        const { message } = thrown as Error;
        expect(message).toMatch(new RegExp(escape(book.title)));
        expect(message).toContain(format);
      }
    }
  });

  it('does not fall back to another edition when the format is missing', () => {
    const book: BookData = {
      title: 'Solo tapa dura',
      editions: [
        { format: 'hardcover', asin: 'B000000003', url: 'https://www.amazon.es/dp/B000000003' },
      ],
    };
    expect(() => amazonLink(book, 'kindle')).toThrowError(
      /Solo tapa dura.*kindle|kindle.*Solo tapa dura/s,
    );
  });

  it('throws a clear error naming the book when there are no editions at all', () => {
    expect(() => amazonLink({ title: 'Sin ediciones', editions: [] })).toThrowError(
      /Sin ediciones/,
    );
  });

  it('returns the url field of the edition, not one rebuilt from the ASIN', () => {
    // La URL de la colección no coincide con /dp/{asin}: si la función la reconstruye, falla.
    const book: BookData = {
      title: 'URL propia',
      editions: [
        {
          format: 'paperback',
          asin: 'B000000001',
          url: 'https://amazon.es/Libro-Prueba-Tapa-Blanda/dp/B000000001/',
        },
        {
          format: 'kindle',
          asin: 'B000000002',
          url: 'https://www.amazon.es/Libro-Prueba-ebook/dp/B000000002?_encoding=UTF8',
        },
      ],
    };
    expect(amazonLink(book, 'kindle')).toBe(
      'https://www.amazon.es/Libro-Prueba-ebook/dp/B000000002?_encoding=UTF8',
    );
    expect(amazonLink(book, 'paperback')).toBe(
      'https://amazon.es/Libro-Prueba-Tapa-Blanda/dp/B000000001/',
    );
    expect(amazonLink(book)).toBe('https://amazon.es/Libro-Prueba-Tapa-Blanda/dp/B000000001/');
  });

  it('treats an explicit undefined format like an omitted one', () => {
    expect(amazonLink(multi(), undefined)).toBe('https://www.amazon.es/dp/B000000001');
  });

  it('returns the collection URL untouched: no query parameters, no tag, no changes', () => {
    const url = 'https://www.amazon.es/dp/B000000001?ref=x#reseñas';
    const book: BookData = {
      title: 'T',
      editions: [{ format: 'kindle', asin: 'B000000001', url }],
    };
    const result = amazonLink(book);
    expect(result).toBe(url);
    for (const book of ['susurros-de-terror', 'lamentos-de-terror']) {
      const value = amazonLink(readBook(book), 'kindle');
      expect(value).not.toContain('?');
      expect(value).not.toContain('tag=');
    }
  });

  it('does not mutate the book it receives', () => {
    const book = multi();
    const frozen = JSON.parse(JSON.stringify(book)) as BookData;
    amazonLink(book, 'kindle');
    amazonLink(book);
    expect(book).toEqual(frozen);
  });

  it('works on a deeply frozen book, so it never writes to it, not even temporarily', () => {
    const book = deepFreeze(multi());
    expect(amazonLink(book, 'hardcover')).toBe('https://www.amazon.es/dp/B000000003');
    expect(amazonLink(book)).toBe('https://www.amazon.es/dp/B000000001');
    expect(() => amazonLink(book, 'kindle')).not.toThrow();
  });

  it('accepts the data of a real collection entry and the three formats of the schema', () => {
    // Comprobación de tipos (pnpm typecheck): la página le pasará `entry.data`, de tipo Book.
    expectTypeOf<Book>().toExtend<Parameters<typeof amazonLink>[0]>();
    expectTypeOf(amazonLink).parameter(1).toEqualTypeOf<Format | undefined>();
    expectTypeOf(amazonLink).returns.toEqualTypeOf<string>();
  });

  it('is a pure module that does not import astro:content', () => {
    // vitest usa la configuración de Vite de Astro, así que importarlo no fallaría por sí solo.
    const source = readFileSync(fromRoot('src/lib/links.ts'), 'utf8');
    expect(source).not.toMatch(/astro:content/);
  });
});
