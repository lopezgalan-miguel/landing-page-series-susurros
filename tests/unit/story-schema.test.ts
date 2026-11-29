import { z } from 'astro/zod';
import { describe, expect, expectTypeOf, it } from 'vitest';
import { storySchema, type Story } from '../../src/lib/story-schema';

// Esquema de la colección `stories` (content-model.md): claves en inglés, valores en castellano,
// estricto en cada nivel, con la imagen pasada por image() y el libro por reference() de Astro.
// Las validaciones entre entradas (order repetido, libro inexistente) no son de este esquema.

type Path = (string | number)[];
type Data = Record<string | number, unknown>;
type Context = Parameters<typeof storySchema>[0];

// image() simulado: solo admite rutas .webp y devuelve unos metadatos fijos, para comprobar que
// el esquema usa el helper y no un z.string() cualquiera.
const metadataOf = (src: string) => ({ src, width: 600, height: 600, format: 'webp' as const });
const image = (() =>
  z
    .string()
    .regex(/\.webp$/)
    .transform(metadataOf)) as unknown as Context['image'];

// reference() simulado: como el de Astro, convierte el id en { id, collection } con la colección
// que recibe. Se anotan las colecciones pedidas para comprobar que el libro apunta a `books`.
const requested: string[] = [];
const reference = ((collection: string) => {
  requested.push(collection);
  return z
    .string()
    .min(1)
    .transform((id) => ({ id, collection }));
}) as unknown as Context['reference'];

const schema = storySchema({ image, reference });

const storyImage = '../../assets/stories/la-foto.webp';

// Entrada mínima válida: sin short ni seo, que son opcionales.
const minimalStory = () => ({
  title: 'La foto',
  book: 'susurros-de-terror',
  order: 1,
  synopsis: 'Una sinopsis de prueba con *cursiva*.',
  image: storyImage,
  alt: 'Una fotografía antigua sobre una mesa',
});

// Entrada completa, con los opcionales.
const fullStory = () => ({
  ...minimalStory(),
  short: 'dQw4w9WgXcQ',
  seo: { title: 'La foto · Susurros de terror', description: 'Un relato de prueba.' },
});

// Copia de la entrada completa con un solo cambio, indicado por una ruta.
const parentOf = (data: unknown, route: Path): Data => {
  let node = data as Data;
  for (const step of route.slice(0, -1)) node = node[step] as Data;
  return node;
};
const without = (route: Path, base: () => unknown = fullStory): unknown => {
  const data = base();
  Reflect.deleteProperty(parentOf(data, route), route[route.length - 1]);
  return data;
};
const withValue = (route: Path, value: unknown, base: () => unknown = fullStory): unknown => {
  const data = base();
  parentOf(data, route)[route[route.length - 1]] = value;
  return data;
};

const accepts = (data: unknown) => schema.safeParse(data).success;
// Rutas de los errores, en el formato que Astro muestra («seo.title»).
const issuePaths = (data: unknown): string[] => {
  const result = schema.safeParse(data);
  return result.success ? [] : result.error.issues.map((issue) => issue.path.join('.'));
};
const text = (length: number) => 'a'.repeat(length);

describe('storySchema', () => {
  describe('valid entry', () => {
    it('is a function of the Astro schema context (it needs image() and reference())', () => {
      expect(typeof storySchema).toBe('function');
    });

    it('accepts a minimal valid story, without short nor seo', () => {
      const result = schema.safeParse(minimalStory());
      expect(result.success, JSON.stringify(result.error?.issues)).toBe(true);
      expect(result.data && 'short' in result.data ? result.data.short : undefined).toBeUndefined();
      expect(result.data?.seo).toBeUndefined();
    });

    it('accepts a complete valid story', () => {
      const result = schema.safeParse(fullStory());
      expect(result.success, JSON.stringify(result.error?.issues)).toBe(true);
    });

    it('keeps every text and number of the entry unchanged', () => {
      const story = schema.parse(fullStory());
      const source = fullStory();
      expect(story.title).toBe('La foto');
      expect(story.order).toBe(1);
      expect(story.synopsis).toBe(source.synopsis);
      expect(story.alt).toBe(source.alt);
      expect(story.short).toBe('dQw4w9WgXcQ');
      expect(story.seo).toEqual(source.seo);
    });

    it('keeps the italic and line break marks of the synopsis as plain text', () => {
      const synopsis = 'Primera línea con *cursiva*.\nSegunda línea.';
      expect(schema.parse(withValue(['synopsis'], synopsis)).synopsis).toBe(synopsis);
    });

    it('resolves the image with the image() helper', () => {
      expect(schema.parse(minimalStory()).image).toEqual(metadataOf(storyImage));
    });

    it('rejects an image that the image() helper rejects', () => {
      const data = withValue(['image'], '../../assets/stories/la-foto.txt');
      expect(accepts(data)).toBe(false);
      expect(issuePaths(data)).toContain('image');
    });

    it('resolves the book with reference() to the books collection', () => {
      const story = schema.parse(minimalStory());
      expect(story.book).toEqual({ id: 'susurros-de-terror', collection: 'books' });
      expect(new Set(requested)).toEqual(new Set(['books']));
    });

    it('rejects a book that reference() rejects', () => {
      for (const value of [1, { id: 'susurros-de-terror' }, ['susurros-de-terror']]) {
        expect(accepts(withValue(['book'], value)), JSON.stringify(value)).toBe(false);
      }
      expect(issuePaths(withValue(['book'], ['susurros-de-terror']))).toContain('book');
    });

    it('accepts the second book as reference', () => {
      const story = schema.parse(withValue(['book'], 'lamentos-de-terror'));
      expect(story.book).toEqual({ id: 'lamentos-de-terror', collection: 'books' });
    });

    it('exports the Story type inferred from the schema', () => {
      expectTypeOf<Story['title']>().toEqualTypeOf<string>();
      expectTypeOf<Story['order']>().toEqualTypeOf<number>();
      expectTypeOf<Story['alt']>().toEqualTypeOf<string>();
      // La imagen sale como metadatos de image(), no como la ruta en texto.
      expectTypeOf<Story['image']['src']>().toEqualTypeOf<string>();
      expectTypeOf<Story['image']['width']>().toEqualTypeOf<number>();
      // Los opcionales salen como posibles undefined; el seo de un relato no lleva imagen.
      expectTypeOf<Story['short']>().toEqualTypeOf<string | undefined>();
      expectTypeOf<keyof NonNullable<Story['seo']>>().toEqualTypeOf<'title' | 'description'>();
    });
  });

  describe('required fields', () => {
    for (const field of ['title', 'book', 'order', 'synopsis', 'image', 'alt']) {
      it(`rejects the entry without ${field}`, () => {
        expect(accepts(without([field], minimalStory))).toBe(false);
        expect(issuePaths(without([field], minimalStory))).toEqual([field]);
      });
    }

    for (const field of ['title', 'synopsis']) {
      it(`rejects ${field} empty, blank or null`, () => {
        expect(accepts(withValue([field], '')), 'vacío').toBe(false);
        expect(accepts(withValue([field], '   ')), 'solo espacios').toBe(false);
        // En YAML, una clave sin valor («title:») llega como null.
        expect(accepts(withValue([field], null)), 'null').toBe(false);
        expect(issuePaths(withValue([field], ''))).toEqual([field]);
      });

      // Un texto no se obtiene convirtiendo otro tipo (z.coerce.string() aceptaría 1 como «1»).
      it(`rejects ${field} that is not text`, () => {
        for (const value of [1, true, ['La foto'], { text: 'La foto' }]) {
          expect(accepts(withValue([field], value)), JSON.stringify(value)).toBe(false);
        }
        expect(issuePaths(withValue([field], 1))).toEqual([field]);
      });
    }

    it('rejects an image left empty (null)', () => {
      expect(accepts(withValue(['image'], null))).toBe(false);
      expect(issuePaths(withValue(['image'], null))).toContain('image');
    });
  });

  // Criterio: un relato sin texto alternativo hace fallar la compilación y dice el campo.
  describe('alternative text', () => {
    it('rejects the story without alt and points the error at alt', () => {
      expect(accepts(without(['alt']))).toBe(false);
      expect(issuePaths(without(['alt']))).toEqual(['alt']);
    });

    it('rejects an empty alt', () => {
      expect(accepts(withValue(['alt'], ''))).toBe(false);
      expect(issuePaths(withValue(['alt'], ''))).toEqual(['alt']);
    });

    it('rejects an alt of only spaces', () => {
      expect(accepts(withValue(['alt'], '   '))).toBe(false);
      expect(accepts(withValue(['alt'], '\n\t '))).toBe(false);
      expect(issuePaths(withValue(['alt'], '   '))).toEqual(['alt']);
    });

    it('rejects an alt left empty (null)', () => {
      expect(accepts(withValue(['alt'], null))).toBe(false);
      expect(issuePaths(withValue(['alt'], null))).toEqual(['alt']);
    });

    it('rejects an alt that is not text', () => {
      expect(accepts(withValue(['alt'], 1))).toBe(false);
      expect(accepts(withValue(['alt'], true))).toBe(false);
    });
  });

  describe('order', () => {
    it('accepts 1 and any whole number above it', () => {
      for (const value of [1, 2, 7, 10, 25]) {
        expect(accepts(withValue(['order'], value)), String(value)).toBe(true);
      }
    });

    it('rejects order 0', () => {
      expect(accepts(withValue(['order'], 0))).toBe(false);
      expect(issuePaths(withValue(['order'], 0))).toEqual(['order']);
    });

    it('rejects a negative order', () => {
      expect(accepts(withValue(['order'], -1))).toBe(false);
      expect(accepts(withValue(['order'], -10))).toBe(false);
      expect(issuePaths(withValue(['order'], -1))).toEqual(['order']);
    });

    it('rejects an order that is not a whole number', () => {
      for (const value of [1.5, 0.5, 2.01]) {
        expect(accepts(withValue(['order'], value)), String(value)).toBe(false);
      }
      expect(issuePaths(withValue(['order'], 1.5))).toEqual(['order']);
    });

    it('rejects an order written as text or left empty', () => {
      for (const value of ['1', '', null, Number.NaN, Number.POSITIVE_INFINITY]) {
        expect(accepts(withValue(['order'], value)), String(value)).toBe(false);
      }
    });
  });

  describe('short', () => {
    it('accepts the absence of short', () => {
      expect(accepts(without(['short']))).toBe(true);
    });

    it('keeps the YouTube video id', () => {
      expect(schema.parse(withValue(['short'], 'abc_DEF-123')).short).toBe('abc_DEF-123');
    });

    it('rejects a short that is not text', () => {
      expect(accepts(withValue(['short'], 123))).toBe(false);
      expect(issuePaths(withValue(['short'], 123))).toEqual(['short']);
    });

    // content-model.md: un dato que falta se omite; no se escribe una cadena vacía y solo los
    // campos de la lista admiten null (short no está entre ellos).
    it('rejects a short empty, blank or left empty (null)', () => {
      for (const value of ['', '   ', null]) {
        expect(accepts(withValue(['short'], value)), JSON.stringify(value)).toBe(false);
        expect(issuePaths(withValue(['short'], value)), JSON.stringify(value)).toEqual(['short']);
      }
    });
  });

  describe('seo', () => {
    it('accepts the absence of seo', () => {
      expect(accepts(without(['seo']))).toBe(true);
    });

    // content-model.md: seo de stories solo admite omitirse, no dejarse sin valor.
    it('rejects seo left empty (null)', () => {
      expect(accepts(withValue(['seo'], null))).toBe(false);
      expect(issuePaths(withValue(['seo'], null))).toEqual(['seo']);
    });

    it('accepts a title of 60 characters', () => {
      expect(accepts(withValue(['seo', 'title'], text(60)))).toBe(true);
    });

    it('rejects a title of 61 characters and points the error at seo.title', () => {
      expect(accepts(withValue(['seo', 'title'], text(61)))).toBe(false);
      expect(issuePaths(withValue(['seo', 'title'], text(61)))).toEqual(['seo.title']);
    });

    it('accepts a description of 155 characters', () => {
      expect(accepts(withValue(['seo', 'description'], text(155)))).toBe(true);
    });

    it('rejects a description of 156 characters and points the error at seo.description', () => {
      expect(accepts(withValue(['seo', 'description'], text(156)))).toBe(false);
      expect(issuePaths(withValue(['seo', 'description'], text(156)))).toEqual(['seo.description']);
    });

    it('counts characters, not bytes: accented characters fit up to the limit', () => {
      expect(accepts(withValue(['seo', 'title'], 'é'.repeat(60)))).toBe(true);
      expect(accepts(withValue(['seo', 'title'], 'é'.repeat(61)))).toBe(false);
      expect(accepts(withValue(['seo', 'description'], 'ñ'.repeat(155)))).toBe(true);
      expect(accepts(withValue(['seo', 'description'], 'ñ'.repeat(156)))).toBe(false);
    });

    it('rejects seo without title or without description', () => {
      for (const field of ['title', 'description']) {
        expect(accepts(without(['seo', field])), field).toBe(false);
        expect(issuePaths(without(['seo', field]))).toEqual([`seo.${field}`]);
      }
    });

    it('rejects an empty or blank seo title or description', () => {
      for (const field of ['title', 'description']) {
        expect(accepts(withValue(['seo', field], '')), field).toBe(false);
        expect(accepts(withValue(['seo', field], '   ')), field).toBe(false);
        expect(accepts(withValue(['seo', field], null)), field).toBe(false);
        expect(issuePaths(withValue(['seo', field], ''))).toEqual([`seo.${field}`]);
      }
    });

    // content-model.md: el seo de un relato es título y descripción; la imagen de Open Graph es
    // de books y series. Reutilizar aquí el seo de books (con image) dejaría pasar esta clave.
    it('rejects an Open Graph image in the seo of a story', () => {
      const data = withValue(['seo', 'image'], storyImage);
      expect(accepts(data)).toBe(false);
      expect(issuePaths(data)).toEqual(['seo']);
    });
  });

  describe('strictness', () => {
    it('rejects an unknown key in the entry', () => {
      const data = withValue(['extra'], 'clave desconocida');
      expect(accepts(data)).toBe(false);
      expect(issuePaths(data)).toEqual(['']);
    });

    it('rejects an unknown key in seo', () => {
      const data = withValue(['seo', 'extra'], 'clave desconocida');
      expect(accepts(data)).toBe(false);
      expect(issuePaths(data)).toEqual(['seo']);
    });

    it('rejects a Spanish key instead of the English one', () => {
      const data = without(['synopsis']) as Data;
      data.sinopsis = 'Una sinopsis de prueba.';
      expect(accepts(data)).toBe(false);
    });

    // El cuerpo Markdown es el fragmento de apertura: no es un campo del frontmatter.
    it('rejects the opening fragment written as a frontmatter key', () => {
      expect(accepts(withValue(['body'], 'Fragmento de apertura.'))).toBe(false);
      expect(accepts(withValue(['fragment'], 'Fragmento de apertura.'))).toBe(false);
    });
  });
});
