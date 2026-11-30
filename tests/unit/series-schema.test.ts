import { z } from 'astro/zod';
import { describe, expect, expectTypeOf, it } from 'vitest';
import { seriesSchema, type Series } from '../../src/lib/series-schema';

// Esquema de la colección `series` (content-model.md): claves en inglés, valores en castellano,
// estricto en cada nivel y con las imágenes pasadas por el helper image() de Astro. Varios campos
// pueden faltar hasta la fase 0 (name, description, author.phrase, author.bio, owner y seo).

type Path = (string | number)[];
type Data = Record<string | number, unknown>;
type ImageHelper = Parameters<typeof seriesSchema>[0]['image'];

// image() simulado: solo admite rutas .webp y devuelve unos metadatos fijos, para comprobar que
// el esquema usa el helper y no un z.string() cualquiera.
const metadataOf = (src: string) => ({ src, width: 1600, height: 900, format: 'webp' as const });
const image = (() =>
  z
    .string()
    .regex(/\.webp$/)
    .transform(metadataOf)) as unknown as ImageHelper;

const schema = seriesSchema({ image });

const heroImage = '../../assets/series/hero.webp';

// Entrada mínima válida: los campos de la fase 0 ausentes y la faq vacía, como hoy en el mockup.
const minimalSeries = () => ({
  hero: {
    image: heroImage,
    // La imagen del mockup es decorativa: alt vacío.
    alt: '',
    eyebrow: 'Relatos de terror',
    tagline: 'El miedo\ntiene voz.',
    text: 'Un texto de prueba con *cursiva*.',
  },
  author: {
    name: 'Mic Llorente',
    profiles: [{ name: 'Web', url: 'https://micllorente.com/' }],
  },
  faq: [],
});

// Entrada completa: también los campos que llegan en la fase 0 y en los PR-05 y PR-06.
const fullSeries = () => {
  const base = minimalSeries();
  return {
    ...base,
    name: 'Una serie de prueba',
    description: 'Una frase fija de prueba.',
    author: { ...base.author, phrase: 'Una frase de prueba.', bio: 'Una biografía de prueba.' },
    faq: [{ question: '¿Una pregunta de prueba?', answer: 'Una respuesta de prueba.' }],
    seo: { title: 'El miedo tiene voz · Mic Llorente', description: 'Una descripción de prueba.' },
  };
};

// Copia de una entrada con un solo cambio, indicado por una ruta (con índices en arrays).
const parentOf = (data: unknown, route: Path): Data => {
  let node = data as Data;
  for (const step of route.slice(0, -1)) node = node[step] as Data;
  return node;
};
const without = (route: Path, base: () => unknown = fullSeries): unknown => {
  const data = base();
  Reflect.deleteProperty(parentOf(data, route), route[route.length - 1]);
  return data;
};
const withValue = (route: Path, value: unknown, base: () => unknown = fullSeries): unknown => {
  const data = base();
  parentOf(data, route)[route[route.length - 1]] = value;
  return data;
};
const withProfile = (profile: unknown): unknown =>
  withValue(['author', 'profiles'], [profile], minimalSeries);

const accepts = (data: unknown) => schema.safeParse(data).success;
// Rutas de los errores, en el formato que Astro muestra («author.profiles.0.url»).
const issuePaths = (data: unknown): string[] => {
  const result = schema.safeParse(data);
  return result.success ? [] : result.error.issues.map((issue) => issue.path.join('.'));
};
const name = (route: Path) => (route.length ? route.join('.') : '(raíz)');
const text = (length: number) => 'a'.repeat(length);

describe('seriesSchema', () => {
  describe('valid entry', () => {
    it('is a function of the Astro schema context (it needs the image() helper)', () => {
      expect(typeof seriesSchema).toBe('function');
    });

    it('accepts a valid entry with the phase 0 fields absent', () => {
      const result = schema.safeParse(minimalSeries());
      expect(result.success, JSON.stringify(result.error?.issues)).toBe(true);
      const series = result.data as Data & { author: Data };
      for (const field of ['name', 'description', 'owner', 'seo']) {
        expect(series[field], field).toBeUndefined();
      }
      expect(series.author.phrase).toBeUndefined();
      expect(series.author.bio).toBeUndefined();
    });

    it('accepts a complete valid entry', () => {
      const result = schema.safeParse(fullSeries());
      expect(result.success, JSON.stringify(result.error?.issues)).toBe(true);
    });

    it('keeps every text of the entry unchanged', () => {
      const series = schema.parse(fullSeries());
      const source = fullSeries();
      expect(series.name).toBe(source.name);
      expect(series.description).toBe(source.description);
      expect(series.hero.alt).toBe('');
      expect(series.hero.eyebrow).toBe('Relatos de terror');
      // La marca de salto (\n) y la de cursiva (*…*) se guardan tal cual, en texto plano.
      expect(series.hero.tagline).toBe('El miedo\ntiene voz.');
      expect(series.hero.text).toBe('Un texto de prueba con *cursiva*.');
      expect(series.author).toEqual(source.author);
      expect(series.faq).toEqual(source.faq);
      expect(series.seo).toEqual(source.seo);
    });

    it('resolves the hero image with the image() helper', () => {
      expect(schema.parse(minimalSeries()).hero.image).toEqual(metadataOf(heroImage));
    });

    it('rejects a hero image that the image() helper rejects', () => {
      const data = withValue(['hero', 'image'], '../../assets/series/hero.txt');
      expect(accepts(data)).toBe(false);
      expect(issuePaths(data)).toContain('hero.image');
    });

    it('exports the Series type inferred from the schema', () => {
      expectTypeOf<Series['hero']['tagline']>().toEqualTypeOf<string>();
      expectTypeOf<Series['author']['name']>().toEqualTypeOf<string>();
      expectTypeOf<Series['author']['profiles'][number]['url']>().toEqualTypeOf<string>();
      // La imagen sale como metadatos de image(), no como la ruta en texto.
      expectTypeOf<Series['hero']['image']['src']>().toEqualTypeOf<string>();
      expectTypeOf<Series['hero']['image']['width']>().toEqualTypeOf<number>();
      // Los datos de la fase 0: name admite null; el resto solo puede faltar.
      expectTypeOf<Series['name']>().toEqualTypeOf<string | null | undefined>();
      expectTypeOf<Series['description']>().toEqualTypeOf<string | undefined>();
      expectTypeOf<Series['author']['phrase']>().toEqualTypeOf<string | undefined>();
      expectTypeOf<Series['author']['bio']>().toEqualTypeOf<string | undefined>();
      expectTypeOf<Series['hero']['alt']>().toEqualTypeOf<string>();
      expectTypeOf<keyof NonNullable<Series['seo']>>().toEqualTypeOf<
        'title' | 'description' | 'image'
      >();
    });
  });

  describe('required fields', () => {
    for (const route of [['hero'], ['author'], ['author', 'name'], ['author', 'profiles']]) {
      it(`rejects the entry without ${name(route)}`, () => {
        expect(accepts(without(route, minimalSeries))).toBe(false);
        expect(issuePaths(without(route, minimalSeries))).toEqual([name(route)]);
      });
    }

    // name es opcional hasta la fase 0, pero si se escribe no puede ir vacío.
    it('rejects name empty or blank', () => {
      expect(accepts(withValue(['name'], ''))).toBe(false);
      expect(accepts(withValue(['name'], '   '))).toBe(false);
      expect(issuePaths(withValue(['name'], ''))).toEqual(['name']);
    });

    // Que admita null no lo hace un campo libre: si está, es texto.
    it('rejects a name that is not text', () => {
      for (const value of [1, true, ['Una serie']]) {
        expect(accepts(withValue(['name'], value)), JSON.stringify(value)).toBe(false);
      }
      expect(issuePaths(withValue(['name'], 1))).toEqual(['name']);
    });

    // En YAML, «hero:» o «author:» sin valor llegan como null: no es un objeto.
    for (const route of [['hero'], ['author'], ['author', 'profiles'], ['hero', 'image']]) {
      it(`rejects ${name(route)} left empty (null)`, () => {
        expect(accepts(withValue(route, null, minimalSeries))).toBe(false);
        expect(issuePaths(withValue(route, null, minimalSeries))).toContain(name(route));
      });
    }

    // La faq puede estar vacía, pero la clave es obligatoria: no está entre los datos que se omiten.
    it('rejects the entry without faq', () => {
      expect(accepts(without(['faq'], minimalSeries))).toBe(false);
      expect(issuePaths(without(['faq'], minimalSeries))).toEqual(['faq']);
    });

    it('rejects author.name empty, blank or null', () => {
      expect(accepts(withValue(['author', 'name'], ''))).toBe(false);
      expect(accepts(withValue(['author', 'name'], '   '))).toBe(false);
      expect(accepts(withValue(['author', 'name'], null))).toBe(false);
      expect(issuePaths(withValue(['author', 'name'], ''))).toEqual(['author.name']);
    });
  });

  describe('hero', () => {
    for (const field of ['image', 'alt', 'eyebrow', 'tagline', 'text']) {
      it(`rejects hero without ${field}`, () => {
        expect(accepts(without(['hero', field]))).toBe(false);
        expect(issuePaths(without(['hero', field]))).toEqual([`hero.${field}`]);
      });
    }

    for (const field of ['eyebrow', 'tagline', 'text']) {
      it(`rejects hero.${field} empty, blank or null`, () => {
        expect(accepts(withValue(['hero', field], '')), 'vacío').toBe(false);
        expect(accepts(withValue(['hero', field], '   ')), 'solo espacios').toBe(false);
        expect(accepts(withValue(['hero', field], null)), 'null').toBe(false);
        expect(issuePaths(withValue(['hero', field], ''))).toEqual([`hero.${field}`]);
      });
    }

    // La imagen de la portada es decorativa en el mockup (alt="").
    it('accepts an empty alt for the decorative hero image', () => {
      const result = schema.safeParse(withValue(['hero', 'alt'], ''));
      expect(result.success, JSON.stringify(result.error?.issues)).toBe(true);
      expect(result.data?.hero.alt).toBe('');
    });

    it('accepts and keeps a non-empty hero alt', () => {
      const alt = 'Un pasillo en penumbra';
      expect(schema.parse(withValue(['hero', 'alt'], alt)).hero.alt).toBe(alt);
    });

    // alt es obligatorio como clave: una clave sin valor (null) no es la cadena vacía.
    it('rejects a hero alt left empty (null) or that is not text', () => {
      expect(accepts(withValue(['hero', 'alt'], null))).toBe(false);
      expect(accepts(withValue(['hero', 'alt'], 0))).toBe(false);
      expect(issuePaths(withValue(['hero', 'alt'], null))).toEqual(['hero.alt']);
    });
  });

  describe('fields missing until phase 0', () => {
    it('accepts name absent or left empty (null)', () => {
      expect(accepts(without(['name']))).toBe(true);
      const result = schema.safeParse(withValue(['name'], null));
      expect(result.success, JSON.stringify(result.error?.issues)).toBe(true);
    });

    // Solo admiten omitirse: una clave sin valor (null) se rechaza.
    for (const route of [
      ['description'],
      ['author', 'phrase'],
      ['author', 'bio'],
      ['owner'],
      ['seo'],
    ]) {
      it(`accepts ${name(route)} absent`, () => {
        expect(accepts(without(route))).toBe(true);
      });

      it(`rejects ${name(route)} left empty (null)`, () => {
        expect(accepts(withValue(route, null))).toBe(false);
        expect(issuePaths(withValue(route, null))).toEqual([name(route)]);
      });
    }

    for (const route of [['description'], ['author', 'phrase'], ['author', 'bio']]) {
      it(`rejects ${name(route)} empty or blank when present`, () => {
        expect(accepts(withValue(route, ''))).toBe(false);
        expect(accepts(withValue(route, '   '))).toBe(false);
        expect(issuePaths(withValue(route, ''))).toEqual([name(route)]);
      });
    }
  });

  describe('author profiles', () => {
    it('accepts several profiles with name and web URL', () => {
      const profiles = [
        { name: 'Web', url: 'https://micllorente.com/' },
        { name: 'Goodreads', url: 'https://www.goodreads.com/author/show/1' },
      ];
      const data = withValue(['author', 'profiles'], profiles);
      expect(schema.parse(data).author.profiles).toEqual(profiles);
    });

    it('rejects a profile without name', () => {
      expect(accepts(withProfile({ url: 'https://micllorente.com/' }))).toBe(false);
      expect(issuePaths(withProfile({ url: 'https://micllorente.com/' }))).toEqual([
        'author.profiles.0.name',
      ]);
    });

    it('rejects a profile with an empty, blank or non-text name', () => {
      for (const value of ['', '   ', null, 1]) {
        expect(
          accepts(withProfile({ name: value, url: 'https://micllorente.com/' })),
          String(value),
        ).toBe(false);
      }
      expect(issuePaths(withProfile({ name: '', url: 'https://micllorente.com/' }))).toEqual([
        'author.profiles.0.name',
      ]);
    });

    it('rejects a profile without URL', () => {
      expect(accepts(withProfile({ name: 'Web' }))).toBe(false);
      expect(issuePaths(withProfile({ name: 'Web' }))).toEqual(['author.profiles.0.url']);
    });

    it('rejects a profile URL that is not a URL', () => {
      for (const url of [
        '',
        'micllorente.com',
        'www.micllorente.com',
        '/mic-llorente',
        'no es una url',
      ]) {
        expect(accepts(withProfile({ name: 'Web', url })), url).toBe(false);
      }
      expect(issuePaths(withProfile({ name: 'Web', url: 'micllorente.com' }))).toEqual([
        'author.profiles.0.url',
      ]);
    });

    // Un perfil es un enlace web: ni scripts ni correos.
    it('rejects a profile URL that is not a web address', () => {
      for (const url of [
        'javascript:alert(1)',
        'mailto:autor@micllorente.com',
        'ftp://micllorente.com/',
      ]) {
        expect(accepts(withProfile({ name: 'Web', url })), url).toBe(false);
      }
    });

    it('points the error at the right profile when it is not the first one', () => {
      const profiles = [
        { name: 'Web', url: 'https://micllorente.com/' },
        { name: 'Goodreads', url: 'goodreads' },
      ];
      expect(issuePaths(withValue(['author', 'profiles'], profiles))).toEqual([
        'author.profiles.1.url',
      ]);
    });

    it('rejects an unknown key in a profile', () => {
      const data = withProfile({ name: 'Web', url: 'https://micllorente.com/', extra: 'x' });
      expect(accepts(data)).toBe(false);
      expect(issuePaths(data)).toEqual(['author.profiles.0']);
    });
  });

  describe('faq', () => {
    it('accepts an empty faq', () => {
      const result = schema.safeParse(withValue(['faq'], []));
      expect(result.success, JSON.stringify(result.error?.issues)).toBe(true);
      expect(result.data?.faq).toEqual([]);
    });

    it('rejects a faq item without question or answer', () => {
      expect(accepts(withValue(['faq'], [{ question: '¿Pregunta?' }]))).toBe(false);
      expect(accepts(withValue(['faq'], [{ answer: 'Respuesta.' }]))).toBe(false);
      expect(issuePaths(withValue(['faq'], [{ question: '¿Pregunta?' }]))).toEqual([
        'faq.0.answer',
      ]);
    });

    it('rejects a faq item with an empty or blank question or answer', () => {
      expect(accepts(withValue(['faq'], [{ question: '', answer: 'Respuesta.' }]))).toBe(false);
      expect(accepts(withValue(['faq'], [{ question: '   ', answer: 'Respuesta.' }]))).toBe(false);
      expect(accepts(withValue(['faq'], [{ question: '¿Pregunta?', answer: '   ' }]))).toBe(false);
      expect(issuePaths(withValue(['faq'], [{ question: '', answer: 'Respuesta.' }]))).toEqual([
        'faq.0.question',
      ]);
    });

    it('rejects a faq item with a question or answer left empty (null)', () => {
      expect(accepts(withValue(['faq'], [{ question: null, answer: 'Respuesta.' }]))).toBe(false);
      expect(accepts(withValue(['faq'], [{ question: '¿Pregunta?', answer: null }]))).toBe(false);
      expect(issuePaths(withValue(['faq'], [{ question: '¿Pregunta?', answer: null }]))).toEqual([
        'faq.0.answer',
      ]);
    });

    it('points the error at the right faq item when it is not the first one', () => {
      const faq = [
        { question: '¿Pregunta?', answer: 'Respuesta.' },
        { question: '¿Otra pregunta?', answer: '' },
      ];
      expect(issuePaths(withValue(['faq'], faq))).toEqual(['faq.1.answer']);
    });

    it('rejects a faq that is not a list', () => {
      expect(accepts(withValue(['faq'], null))).toBe(false);
      expect(accepts(withValue(['faq'], { question: '¿Pregunta?', answer: 'Respuesta.' }))).toBe(
        false,
      );
    });
  });

  describe('seo limits', () => {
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
        expect(accepts(withValue(['seo', field], null)), field).toBe(false);
        expect(accepts(withValue(['seo', field], '')), field).toBe(false);
        expect(accepts(withValue(['seo', field], '   ')), field).toBe(false);
        expect(issuePaths(withValue(['seo', field], ''))).toEqual([`seo.${field}`]);
      }
    });

    // Como en books: título, descripción e imagen de Open Graph, resuelta con image().
    it('accepts an Open Graph image and resolves it with the image() helper', () => {
      const result = schema.safeParse(withValue(['seo', 'image'], heroImage));
      expect(result.success, JSON.stringify(result.error?.issues)).toBe(true);
      expect(result.data?.seo?.image).toEqual(metadataOf(heroImage));
    });

    it('rejects an Open Graph image that the image() helper rejects', () => {
      const data = withValue(['seo', 'image'], '../../assets/series/og.txt');
      expect(accepts(data)).toBe(false);
      expect(issuePaths(data)).toContain('seo.image');
    });
  });

  describe('strictness', () => {
    for (const route of [[], ['hero'], ['author'], ['faq', 0], ['seo']] as Path[]) {
      it(`rejects an unknown key in ${name(route)}`, () => {
        const data: unknown = fullSeries();
        const node = route.length ? (parentOf(data, [...route, '']) as Data) : (data as Data);
        node.extra = 'clave desconocida';
        expect(accepts(data)).toBe(false);
        expect(issuePaths(data)).toEqual([route.join('.')]);
      });
    }

    it('rejects a Spanish key instead of the English one', () => {
      const data = without(['hero', 'tagline']) as { hero: Data };
      data.hero.lema = 'El miedo tiene voz.';
      expect(accepts(data)).toBe(false);
    });
  });
});
