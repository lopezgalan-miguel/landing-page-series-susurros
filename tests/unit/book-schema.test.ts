import { z } from 'astro/zod';
import { describe, expect, expectTypeOf, it } from 'vitest';
import { bookSchema, type Book } from '../../src/lib/book-schema';

// Esquema de la colección `books` (content-model.md): claves en inglés, valores en castellano,
// estricto en cada nivel y con las imágenes pasadas por el helper image() de Astro.

type Path = (string | number)[];
type Data = Record<string | number, unknown>;
type ImageHelper = Parameters<typeof bookSchema>[0]['image'];

// image() simulado: Astro resuelve la ruta relativa y devuelve los metadatos de la imagen. Aquí
// solo admite rutas .webp no vacías y devuelve unos metadatos fijos, para poder comprobar que el
// esquema usa el helper y no un z.string() cualquiera.
const metadataOf = (src: string) => ({ src, width: 600, height: 600, format: 'webp' as const });
const image = (() =>
  z
    .string()
    .regex(/\.webp$/)
    .transform(metadataOf)) as unknown as ImageHelper;

const schema = bookSchema({ image });

const asin = 'B0FVQFTXS6';

// Entrada completa: todos los campos, también los opcionales que hoy faltan hasta la fase 0.
const validBook = () => ({
  title: 'Susurros de terror',
  number: 1,
  summary: 'Diez relatos de terror cotidiano. Cada historia empieza en un lugar conocido.',
  cover: { image: '../../assets/books/susurros-de-terror-cover.webp', alt: 'Cubierta del libro' },
  premise: {
    image: '../../assets/books/susurros-de-terror-premise.webp',
    alt: 'Un pasillo en penumbra',
    eyebrow: 'Libro 1 · Diez relatos',
    heading: 'Un titular de prueba',
    text: 'Un texto de prueba con *cursiva*.',
    quote: 'Una cita de prueba.',
  },
  closing: {
    image: '../../assets/books/susurros-de-terror-closing.webp',
    alt: 'Una puerta entreabierta',
    heading: 'Un cierre de prueba',
    text: 'Primera línea.\nSegunda línea.',
  },
  details: {
    genre: 'Relatos de terror',
    stories: 10,
    pages: 180,
    language: 'Español',
    publicationDate: new Date('2025-10-15'),
  },
  editions: [
    {
      format: 'kindle',
      asin,
      isbn: '9788400000000',
      url: `https://www.amazon.es/dp/${asin}`,
    },
  ],
  excerpt: 'https://micllorente.com/books/susurros-de-terror#fragment',
  faq: [{ question: '¿Una pregunta de prueba?', answer: 'Una respuesta de prueba.' }],
  links: [{ name: 'Goodreads', url: 'https://www.goodreads.com/book/show/1' }],
  seo: {
    title: 'Susurros de terror · Mic Llorente',
    description: 'Diez relatos de terror cotidiano.',
  },
});

// Copia de la entrada válida con un solo cambio, indicado por una ruta (con índices en arrays).
const parentOf = (data: unknown, route: Path): Data => {
  let node = data as Data;
  for (const step of route.slice(0, -1)) node = node[step] as Data;
  return node;
};
const without = (route: Path): unknown => {
  const data: unknown = validBook();
  const node = parentOf(data, route);
  const last = route[route.length - 1];
  if (Array.isArray(node)) node.splice(last as number, 1);
  else Reflect.deleteProperty(node, last);
  return data;
};
const withValue = (route: Path, value: unknown): unknown => {
  const data: unknown = validBook();
  parentOf(data, route)[route[route.length - 1]] = value;
  return data;
};
const withEdition = (changes: Data): unknown =>
  withValue(['editions', 0], { ...validBook().editions[0], ...changes });

const accepts = (data: unknown) => schema.safeParse(data).success;
// Rutas de los errores, en el formato que Astro muestra («editions.0.asin»).
const issuePaths = (data: unknown): string[] => {
  const result = schema.safeParse(data);
  return result.success ? [] : result.error.issues.map((issue) => issue.path.join('.'));
};
const name = (route: Path) => (route.length ? route.join('.') : '(raíz)');

describe('bookSchema', () => {
  describe('valid entry', () => {
    it('is a function of the Astro schema context (it needs the image() helper)', () => {
      expect(typeof bookSchema).toBe('function');
    });

    it('accepts a complete valid book', () => {
      const result = schema.safeParse(validBook());
      expect(result.success, JSON.stringify(result.error?.issues)).toBe(true);
    });

    it('keeps every text and number of the entry unchanged', () => {
      const book = schema.parse(validBook());
      const source = validBook();
      expect(book.title).toBe(source.title);
      expect(book.number).toBe(1);
      expect(book.summary).toBe(source.summary);
      expect(book.excerpt).toBe(source.excerpt);
      expect(book.premise.eyebrow).toBe(source.premise.eyebrow);
      expect(book.premise.heading).toBe(source.premise.heading);
      expect(book.premise.text).toBe(source.premise.text);
      expect(book.premise.quote).toBe(source.premise.quote);
      expect(book.closing.heading).toBe(source.closing.heading);
      expect(book.closing.text).toBe(source.closing.text);
      expect(book.details.genre).toBe('Relatos de terror');
      expect(book.details.stories).toBe(10);
      expect(book.details.pages).toBe(180);
      expect(book.details.language).toBe('Español');
      expect(book.editions).toEqual(source.editions);
      expect(book.faq).toEqual(source.faq);
      expect(book.seo).toEqual(source.seo);
    });

    it('resolves cover, premise and closing images with the image() helper', () => {
      const book = schema.parse(validBook());
      const source = validBook();
      expect(book.cover.image).toEqual(metadataOf(source.cover.image));
      expect(book.premise.image).toEqual(metadataOf(source.premise.image));
      expect(book.closing.image).toEqual(metadataOf(source.closing.image));
      expect(book.cover.alt).toBe(source.cover.alt);
      expect(book.premise.alt).toBe(source.premise.alt);
      expect(book.closing.alt).toBe(source.closing.alt);
    });

    it('rejects an image that the image() helper rejects', () => {
      for (const route of [
        ['cover', 'image'],
        ['premise', 'image'],
        ['closing', 'image'],
      ]) {
        expect(accepts(withValue(route, '../../assets/books/cubierta.txt')), name(route)).toBe(
          false,
        );
        expect(issuePaths(withValue(route, '../../assets/books/cubierta.txt'))).toContain(
          name(route),
        );
      }
    });

    it('exports the Book type inferred from the schema', () => {
      expectTypeOf<Book['title']>().toEqualTypeOf<string>();
      expectTypeOf<Book['editions'][number]['format']>().toEqualTypeOf<
        'kindle' | 'paperback' | 'hardcover'
      >();
      // Las imágenes salen como metadatos de image(), no como la ruta en texto.
      expectTypeOf<Book['cover']['image']['src']>().toEqualTypeOf<string>();
      expectTypeOf<Book['premise']['image']['width']>().toEqualTypeOf<number>();
      expectTypeOf<Book['closing']['image']['height']>().toEqualTypeOf<number>();
    });
  });

  describe('required fields', () => {
    const required: Path[] = [
      ['title'],
      ['number'],
      ['summary'],
      ['cover'],
      ['premise'],
      ['closing'],
      ['editions'],
      ['excerpt'],
    ];

    for (const route of required) {
      it(`rejects the entry without ${name(route)}`, () => {
        expect(accepts(without(route))).toBe(false);
        expect(issuePaths(without(route))).toContain(name(route));
      });
    }

    const requiredTexts: Path[] = [
      ['title'],
      ['summary'],
      ['premise', 'eyebrow'],
      ['premise', 'heading'],
      ['premise', 'text'],
      ['premise', 'quote'],
      ['closing', 'heading'],
      ['closing', 'text'],
    ];

    for (const route of requiredTexts) {
      it(`rejects ${name(route)} missing, empty or blank`, () => {
        expect(accepts(without(route)), 'sin la clave').toBe(false);
        expect(accepts(withValue(route, '')), 'vacío').toBe(false);
        expect(accepts(withValue(route, '   ')), 'solo espacios').toBe(false);
        // En YAML, una clave sin valor («title:») llega como null.
        expect(accepts(withValue(route, null)), 'null').toBe(false);
        expect(issuePaths(withValue(route, ''))).toContain(name(route));
      });
    }

    for (const route of [
      ['cover', 'image'],
      ['premise', 'image'],
      ['closing', 'image'],
    ]) {
      it(`rejects ${name(route)} missing`, () => {
        expect(accepts(without(route))).toBe(false);
        expect(issuePaths(without(route))).toContain(name(route));
      });
    }
  });

  describe('number', () => {
    it('accepts 1 and 2', () => {
      expect(accepts(withValue(['number'], 1))).toBe(true);
      expect(accepts(withValue(['number'], 2))).toBe(true);
    });

    it('rejects any other position in the series', () => {
      for (const value of [0, 3, -1, 1.5, 10]) {
        expect(accepts(withValue(['number'], value)), String(value)).toBe(false);
      }
    });

    it('rejects a number written as text', () => {
      expect(accepts(withValue(['number'], '1'))).toBe(false);
      expect(accepts(withValue(['number'], '2'))).toBe(false);
    });

    it('points the error at number', () => {
      expect(issuePaths(withValue(['number'], 3))).toEqual(['number']);
    });
  });

  describe('alternative text', () => {
    for (const block of ['cover', 'premise', 'closing']) {
      it(`rejects ${block} without alt`, () => {
        expect(accepts(without([block, 'alt']))).toBe(false);
        expect(issuePaths(without([block, 'alt']))).toEqual([`${block}.alt`]);
      });

      it(`rejects ${block} with an empty or blank alt`, () => {
        expect(accepts(withValue([block, 'alt'], ''))).toBe(false);
        expect(accepts(withValue([block, 'alt'], '   '))).toBe(false);
        expect(issuePaths(withValue([block, 'alt'], ''))).toEqual([`${block}.alt`]);
      });
    }
  });

  describe('editions', () => {
    it('rejects an empty list of editions', () => {
      expect(accepts(withValue(['editions'], []))).toBe(false);
      expect(issuePaths(withValue(['editions'], []))).toEqual(['editions']);
    });

    it('accepts several editions', () => {
      const kindle = validBook().editions[0];
      const paperback = {
        format: 'paperback',
        asin: 'B0AAAAAAAA',
        url: 'https://www.amazon.es/dp/B0AAAAAAAA',
      };
      expect(accepts(withValue(['editions'], [kindle, paperback]))).toBe(true);
    });

    it('accepts the formats kindle, paperback and hardcover', () => {
      for (const format of ['kindle', 'paperback', 'hardcover']) {
        expect(accepts(withEdition({ format })), format).toBe(true);
      }
    });

    it('rejects an unknown or misspelled format', () => {
      for (const format of ['audiobook', 'ebook', 'Kindle', 'tapa blanda', '']) {
        expect(accepts(withEdition({ format })), format).toBe(false);
      }
      expect(issuePaths(withEdition({ format: 'audiobook' }))).toEqual(['editions.0.format']);
    });

    it('rejects an edition without format, ASIN or URL', () => {
      for (const field of ['format', 'asin', 'url']) {
        const route = ['editions', 0, field];
        expect(accepts(without(route)), field).toBe(false);
        expect(issuePaths(without(route))).toEqual([name(route)]);
      }
    });

    describe('ASIN', () => {
      it('accepts an ASIN of exactly 10 characters', () => {
        expect(accepts(withEdition({ asin: 'B0FVQFTXS6' }))).toBe(true);
        expect(accepts(withEdition({ asin: 'B0HN65S3HJ' }))).toBe(true);
      });

      it('rejects an ASIN of 9 characters', () => {
        expect(accepts(withEdition({ asin: 'B0FVQFTXS' }))).toBe(false);
      });

      it('rejects an ASIN of 11 characters', () => {
        expect(accepts(withEdition({ asin: 'B0FVQFTXS6X' }))).toBe(false);
      });

      it('rejects an empty ASIN', () => {
        expect(accepts(withEdition({ asin: '' }))).toBe(false);
      });

      it('rejects an ASIN of 10 blank characters', () => {
        expect(accepts(withEdition({ asin: ' '.repeat(10) }))).toBe(false);
      });

      it('points the error at editions.0.asin', () => {
        expect(issuePaths(withEdition({ asin: 'B0FVQFTXS' }))).toEqual(['editions.0.asin']);
      });

      it('points the error at the right edition when it is not the first one', () => {
        const kindle = validBook().editions[0];
        const wrong = { ...kindle, format: 'paperback', asin: 'B0FVQFTXS6X' };
        expect(issuePaths(withValue(['editions'], [kindle, wrong]))).toEqual(['editions.1.asin']);
      });
    });

    describe('Amazon URL', () => {
      it('accepts https://www.amazon.es/dp/<ASIN>', () => {
        expect(accepts(withEdition({ url: `https://www.amazon.es/dp/${asin}` }))).toBe(true);
      });

      it('accepts https://amazon.es without www', () => {
        expect(accepts(withEdition({ url: `https://amazon.es/dp/${asin}` }))).toBe(true);
      });

      it('rejects amazon.com and other Amazon stores', () => {
        for (const url of [
          `https://www.amazon.com/dp/${asin}`,
          `https://amazon.com/dp/${asin}`,
          `https://www.amazon.co.uk/dp/${asin}`,
          `https://www.amazon.de/dp/${asin}`,
        ]) {
          expect(accepts(withEdition({ url })), url).toBe(false);
        }
      });

      it('rejects http without s', () => {
        expect(accepts(withEdition({ url: `http://www.amazon.es/dp/${asin}` }))).toBe(false);
        expect(accepts(withEdition({ url: `http://amazon.es/dp/${asin}` }))).toBe(false);
      });

      it('rejects domains that only contain amazon.es', () => {
        for (const url of [
          `https://amazon.es.otro.com/dp/${asin}`,
          `https://www.amazon.es.evil.com/dp/${asin}`,
          `https://notamazon.es/dp/${asin}`,
          `https://evil-amazon.es/dp/${asin}`,
          `https://tienda.amazon.es.example.com/dp/${asin}`,
          `https://www.amazon.es@evil.com/dp/${asin}`,
          `https://evil.com/?r=https://www.amazon.es/dp/${asin}`,
          `https://evil.com/www.amazon.es/dp/${asin}`,
        ]) {
          expect(accepts(withEdition({ url })), url).toBe(false);
        }
      });

      it('rejects other subdomains of amazon.es', () => {
        expect(accepts(withEdition({ url: `https://evil.amazon.es/dp/${asin}` }))).toBe(false);
      });

      it('rejects a text that is not a URL', () => {
        for (const url of ['', 'www.amazon.es/dp/B0FVQFTXS6', 'amazon.es', 'no es una url']) {
          expect(accepts(withEdition({ url })), url).toBe(false);
        }
      });

      it('points the error at editions.0.url', () => {
        expect(issuePaths(withEdition({ url: `https://www.amazon.com/dp/${asin}` }))).toEqual([
          'editions.0.url',
        ]);
      });
    });

    describe('ISBN', () => {
      it('accepts an edition without ISBN', () => {
        expect(accepts(without(['editions', 0, 'isbn']))).toBe(true);
      });

      it('accepts an edition with an empty (null) ISBN until phase 0', () => {
        expect(accepts(withEdition({ isbn: null }))).toBe(true);
      });
    });
  });

  describe('excerpt', () => {
    it('accepts the excerpt URL of the mockup', () => {
      expect(
        accepts(
          withValue(['excerpt'], 'https://micllorente.com/books/lamentos-de-terror#fragment'),
        ),
      ).toBe(true);
    });

    it('rejects an excerpt that is not a URL', () => {
      for (const value of ['', 'fragmento', '/books/susurros-de-terror#fragment']) {
        expect(accepts(withValue(['excerpt'], value)), value).toBe(false);
      }
      expect(issuePaths(withValue(['excerpt'], 'fragmento'))).toEqual(['excerpt']);
    });

    // z.url() admite cualquier esquema; el fragmento es un enlace de la web, no un script ni un correo.
    it('rejects an excerpt URL that is not a web address', () => {
      for (const value of ['javascript:alert(1)', 'mailto:autor@micllorente.com']) {
        expect(accepts(withValue(['excerpt'], value)), value).toBe(false);
      }
      expect(issuePaths(withValue(['excerpt'], 'javascript:alert(1)'))).toEqual(['excerpt']);
    });
  });

  describe('details', () => {
    it('accepts details without pages nor publication date', () => {
      const data = without(['details', 'pages']) as { details: Data };
      Reflect.deleteProperty(data.details, 'publicationDate');
      const result = schema.safeParse(data);
      expect(result.success, JSON.stringify(result.error?.issues)).toBe(true);
      expect(result.data?.details.pages).toBeUndefined();
      expect(result.data?.details.publicationDate).toBeUndefined();
    });

    it('accepts details with pages and publication date left empty (null) until phase 0', () => {
      const data = withValue(['details', 'pages'], null) as { details: Data };
      data.details.publicationDate = null;
      const result = schema.safeParse(data);
      expect(result.success, JSON.stringify(result.error?.issues)).toBe(true);
    });

    it('accepts details without pages only, and without publication date only', () => {
      expect(accepts(without(['details', 'pages']))).toBe(true);
      expect(accepts(without(['details', 'publicationDate']))).toBe(true);
    });

    it('keeps the publication date when it is present', () => {
      const book = schema.parse(validBook());
      expect(book.details.publicationDate).toEqual(new Date('2025-10-15'));
    });

    it('rejects a publication date that is not a date', () => {
      expect(accepts(withValue(['details', 'publicationDate'], 'pronto'))).toBe(false);
      expect(issuePaths(withValue(['details', 'publicationDate'], 'pronto'))).toEqual([
        'details.publicationDate',
      ]);
    });

    // Solo páginas y fecha pueden faltar hasta la fase 0; el resto de la ficha sale del mockup.
    it('rejects the entry without details', () => {
      expect(accepts(without(['details']))).toBe(false);
      expect(issuePaths(without(['details']))).toContain('details');
    });

    for (const field of ['genre', 'stories', 'language']) {
      it(`rejects details without ${field}`, () => {
        expect(accepts(without(['details', field]))).toBe(false);
        expect(issuePaths(without(['details', field]))).toEqual([`details.${field}`]);
      });
    }

    for (const field of ['genre', 'language']) {
      it(`rejects details.${field} empty or blank`, () => {
        expect(accepts(withValue(['details', field], ''))).toBe(false);
        expect(accepts(withValue(['details', field], '   '))).toBe(false);
        expect(issuePaths(withValue(['details', field], ''))).toEqual([`details.${field}`]);
      });
    }

    for (const field of ['stories', 'pages']) {
      it(`rejects details.${field} that is not a positive whole number`, () => {
        for (const value of [0, -1, 1.5, '10']) {
          expect(accepts(withValue(['details', field], value)), String(value)).toBe(false);
        }
        expect(issuePaths(withValue(['details', field], 0))).toEqual([`details.${field}`]);
      });
    }

    it('accepts the number of stories of each book', () => {
      expect(accepts(withValue(['details', 'stories'], 10))).toBe(true);
      expect(accepts(withValue(['details', 'stories'], 7))).toBe(true);
    });
  });

  describe('optional fields', () => {
    it('accepts an empty faq', () => {
      expect(accepts(withValue(['faq'], []))).toBe(true);
    });

    // La entrada válida ya va sin attribution: sin etiqueta, el botón enlaza sin ella.
    it('accepts the absence of attribution and links', () => {
      expect('attribution' in validBook()).toBe(false);
      const result = schema.safeParse(without(['links']));
      expect(result.success, JSON.stringify(result.error?.issues)).toBe(true);
      expect(result.data && 'links' in result.data ? result.data.links : undefined).toBeUndefined();
    });

    it('accepts the absence of seo until PR-06', () => {
      expect(accepts(without(['seo']))).toBe(true);
    });

    it('rejects a faq item without question or answer', () => {
      expect(accepts(withValue(['faq'], [{ question: '¿Pregunta?' }]))).toBe(false);
      expect(accepts(withValue(['faq'], [{ answer: 'Respuesta.' }]))).toBe(false);
      expect(accepts(withValue(['faq'], [{ question: '', answer: 'Respuesta.' }]))).toBe(false);
    });

    it('rejects a faq item with an empty or blank answer, or a blank question', () => {
      expect(accepts(withValue(['faq'], [{ question: '¿Pregunta?', answer: '' }]))).toBe(false);
      expect(accepts(withValue(['faq'], [{ question: '¿Pregunta?', answer: '   ' }]))).toBe(false);
      expect(accepts(withValue(['faq'], [{ question: '   ', answer: 'Respuesta.' }]))).toBe(false);
      expect(issuePaths(withValue(['faq'], [{ question: '¿Pregunta?', answer: '' }]))).toEqual([
        'faq.0.answer',
      ]);
    });
  });

  describe('seo limits', () => {
    const text = (length: number) => 'a'.repeat(length);

    it('accepts a title of 60 characters', () => {
      expect(accepts(withValue(['seo', 'title'], text(60)))).toBe(true);
    });

    it('rejects a title of 61 characters', () => {
      expect(accepts(withValue(['seo', 'title'], text(61)))).toBe(false);
      expect(issuePaths(withValue(['seo', 'title'], text(61)))).toEqual(['seo.title']);
    });

    it('accepts a description of 155 characters', () => {
      expect(accepts(withValue(['seo', 'description'], text(155)))).toBe(true);
    });

    it('rejects a description of 156 characters', () => {
      expect(accepts(withValue(['seo', 'description'], text(156)))).toBe(false);
      expect(issuePaths(withValue(['seo', 'description'], text(156)))).toEqual(['seo.description']);
    });

    it('rejects an empty or blank seo title or description', () => {
      for (const field of ['title', 'description']) {
        expect(accepts(withValue(['seo', field], '')), field).toBe(false);
        expect(accepts(withValue(['seo', field], '   ')), field).toBe(false);
        expect(issuePaths(withValue(['seo', field], ''))).toEqual([`seo.${field}`]);
      }
    });

    it('counts characters, not bytes: 60 accented characters fit in the title', () => {
      expect(accepts(withValue(['seo', 'title'], 'é'.repeat(60)))).toBe(true);
      expect(accepts(withValue(['seo', 'description'], 'ñ'.repeat(155)))).toBe(true);
    });
  });

  // content-model.md: `seo` lleva título, descripción e imagen de Open Graph.
  describe('seo image', () => {
    const ogImage = '../../assets/books/susurros-de-terror-cover.webp';

    it('accepts an Open Graph image and resolves it with the image() helper', () => {
      const result = schema.safeParse(withValue(['seo', 'image'], ogImage));
      expect(result.success, JSON.stringify(result.error?.issues)).toBe(true);
      expect(result.data?.seo?.image).toEqual(metadataOf(ogImage));
    });

    it('rejects an Open Graph image that the image() helper rejects', () => {
      const data = withValue(['seo', 'image'], '../../assets/books/og.txt');
      expect(accepts(data)).toBe(false);
      expect(issuePaths(data)).toContain('seo.image');
    });
  });

  describe('strictness', () => {
    const objects: Path[] = [
      [],
      ['cover'],
      ['premise'],
      ['closing'],
      ['details'],
      ['editions', 0],
      ['faq', 0],
      ['seo'],
    ];

    for (const route of objects) {
      it(`rejects an unknown key in ${name(route)}`, () => {
        const data: unknown = validBook();
        const node = route.length ? (parentOf(data, [...route, '']) as Data) : (data as Data);
        node.extra = 'clave desconocida';
        expect(accepts(data)).toBe(false);
        expect(issuePaths(data)).toEqual([name(route) === '(raíz)' ? '' : name(route)]);
      });
    }

    it('rejects a Spanish key instead of the English one', () => {
      const data = without(['title']) as Data;
      data.titulo = 'Susurros de terror';
      expect(accepts(data)).toBe(false);
    });
  });
});
