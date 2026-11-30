import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { z } from 'astro/zod';
import { beforeAll, describe, expect, it } from 'vitest';
import { seriesSchema } from '../../src/lib/series-schema';
import {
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

// Colección `series` (content-model.md): una entrada YAML en src/content/series/ (serie.yaml) con
// los textos del mockup, la portada en src/assets/series/hero.webp y el esquema de
// lib/series-schema.ts declarado en content.config.ts con el loader glob. Los datos de la fase 0
// (nombre, frase fija, biografía, titular, seo) faltan y la entrada compila igual.

const seriesDir = fromRoot('src/content/series');
const assetsDir = fromRoot('src/assets/series');
const entryId = 'serie';
const heroAsset = path.join(assetsDir, 'hero.webp');

// Entrada tal como está en el archivo, antes del esquema (la imagen es una ruta relativa).
interface RawSeries {
  name?: string | null;
  description?: string;
  hero: { image: string; alt: string; eyebrow: string; tagline: string; text: string };
  author: {
    name: string;
    phrase?: string;
    bio?: string;
    profiles: { name: string; url: string }[];
  };
  faq: unknown[];
  owner?: unknown;
  seo?: { title: string; description: string; image?: string };
}

const readSeries = (dir = seriesDir): RawSeries => {
  const file = path.join(dir, `${entryId}.yaml`);
  if (!existsSync(file)) throw new Error(`Falta la entrada ${path.relative(dir, file)}`);
  return parseYaml(readFileSync(file, 'utf8')) as RawSeries;
};

const sha256 = (file: string) => createHash('sha256').update(readFileSync(file)).digest('hex');

// image() simulado: la ruta, relativa al archivo de la entrada, tiene que llevar a un archivo
// que exista, como exige Astro.
type ImageHelper = Parameters<typeof seriesSchema>[0]['image'];
const image = (() =>
  z
    .string()
    .refine((relative) => existsSync(path.resolve(seriesDir, relative)), 'la imagen no existe')
    .transform((relative) => ({
      src: path.resolve(seriesDir, relative),
      width: 1,
      height: 1,
      format: 'webp' as const,
    }))) as unknown as ImageHelper;
const schema = seriesSchema({ image });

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

describe('series collection file', () => {
  it('has exactly one YAML entry in src/content/series/', () => {
    expect(fileNames(seriesDir)).toEqual(['serie.yaml']);
  });

  it('passes the series schema', () => {
    const result = schema.safeParse(readSeries());
    expect(result.error?.issues ?? []).toEqual([]);
    expect(result.success).toBe(true);
  });

  it('only has the fields with data: phase 0 and later fields are omitted', () => {
    const series = readSeries();
    expect(Object.keys(series).sort()).toEqual(['author', 'faq', 'hero']);
    expect(Object.keys(series.hero).sort()).toEqual(['alt', 'eyebrow', 'image', 'tagline', 'text']);
    // La frase fija y la biografía no tienen valor: la clave no aparece (no admiten null).
    expect(Object.keys(series.author).sort()).toEqual(['name', 'profiles']);
    for (const key of ['name', 'description', 'owner', 'seo'])
      expect(series, key).not.toHaveProperty(key);
    expect(series.author).not.toHaveProperty('phrase');
    expect(series.author).not.toHaveProperty('bio');
  });

  it('has an empty faq', () => {
    expect(readSeries().faq).toEqual([]);
  });

  it('has the author name and the official profile of the mockup', () => {
    const { author } = readSeries();
    expect(author.name).toBe('Mic Llorente');
    expect(author.profiles).toHaveLength(1);
    // El nombre del perfil es el texto del enlace del mockup (.author-link): no se inventa otro.
    expect(author.profiles[0]).toEqual({ name: 'Web del autor', url: 'https://micllorente.com/' });
  });

  it('has the hero eyebrow of the mockup', () => {
    expect(readSeries().hero.eyebrow).toBe('Relatos de terror');
  });

  it('stores the hero tagline with the <em> of the mockup h1 as asterisks', () => {
    // content-model.md («Cursiva y salto de línea»): la convención afecta también al lema; el
    // h1 del mockup es «El miedo <em>tiene voz.</em>».
    expect(readSeries().hero.tagline).toBe('El miedo *tiene voz.*');
  });

  it('marks italics only in the hero tagline and text, with balanced asterisks', () => {
    for (const [route, value] of strings(readSeries())) {
      const marks = value.match(/\*/g)?.length ?? 0;
      if (route === 'hero.tagline' || route === 'hero.text') expect(marks % 2, route).toBe(0);
      else expect(marks, route).toBe(0);
    }
  });

  it('has a line break only in the hero text', () => {
    for (const [route, value] of strings(readSeries()))
      if (route !== 'hero.text') expect(value, route).not.toMatch(/[\r\n]/);
    expect(readSeries().hero.text.split('\n')).toHaveLength(2);
  });

  it('stores the hero text with the italics as asterisks and the <br> as a line break', () => {
    const { hero } = readSeries();
    expect(hero.text).toBe(
      '*Susurros de terror* y *Lamentos de terror*.\nDos libros de Mic Llorente.',
    );
  });

  it('stores plain texts: no HTML tags, entities or surrounding spaces', () => {
    for (const [route, value] of strings(readSeries())) {
      expect(value.trim(), route).toBe(value);
      expect(value, route).not.toMatch(/<\/?[a-z][^>]*>/i);
      expect(value, route).not.toMatch(/&(#x?[0-9a-f]+|[a-z]+);/i);
      // Solo el alt de la imagen decorativa puede ir vacío.
      if (route !== 'hero.alt') expect(value.length, route).toBeGreaterThan(0);
    }
  });

  it('keeps the decorative hero image with an empty alt, as in the mockup', () => {
    expect(readSeries().hero.alt).toBe('');
  });

  it('keeps the texts and image paths of the entry out of src/ files outside src/content/', () => {
    // CLAUDE.md: ningún texto ni ruta de imagen de la web fuera de src/content/.
    const values = strings(readSeries())
      .map(([, value]) => value)
      .filter((value) => value.length > 0);
    expect(values.length).toBeGreaterThan(0);
    const sources = (dir: string): string[] =>
      readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory())
          return ['content', 'assets'].includes(entry.name) && dir === fromRoot('src')
            ? []
            : sources(full);
        return [full];
      });
    for (const file of sources(fromRoot('src'))) {
      const code = readFileSync(file, 'utf8');
      for (const value of values)
        for (const line of value.split('\n'))
          expect(code.includes(line), `${path.relative(fromRoot(), file)}: ${line}`).toBe(false);
    }
  });

  it('does not invent texts that are not in the mockup', () => {
    // Sin mockup: los únicos textos de la entrada son los del hero, el autor y el perfil.
    const routes = strings(readSeries()).map(([route]) => route);
    expect(routes.sort()).toEqual(
      [
        'author.name',
        'author.profiles.0.name',
        'author.profiles.0.url',
        'hero.alt',
        'hero.eyebrow',
        'hero.image',
        'hero.tagline',
        'hero.text',
      ].sort(),
    );
  });
});

describe('series hero image', () => {
  it('has only hero.webp in src/assets/series/', () => {
    expect(fileNames(assetsDir)).toEqual(['hero.webp']);
  });

  it('is a WebP file', () => {
    expect(existsSync(heroAsset)).toBe(true);
    const bytes = readFileSync(heroAsset);
    expect(bytes.length).toBeGreaterThan(1024);
    expect(bytes.subarray(0, 4).toString('latin1')).toBe('RIFF');
    expect(bytes.subarray(8, 12).toString('latin1')).toBe('WEBP');
  });

  it('is referenced by the entry with a relative path that resolves to the file', () => {
    const { hero } = readSeries();
    expect(hero.image).toBe('../../assets/series/hero.webp');
    expect(path.resolve(seriesDir, hero.image)).toBe(heroAsset);
    expect(existsSync(path.resolve(seriesDir, hero.image))).toBe(true);
  });

  it('is not a copy of any book image', () => {
    const bookImages = fileNames(fromRoot('src/assets/books')).map((name) =>
      sha256(fromRoot('src/assets/books', name)),
    );
    expect(bookImages.length).toBeGreaterThan(0);
    expect(bookImages).not.toContain(sha256(heroAsset));
  });

  describe.skipIf(!hasMockupAssets)('compared with mockups/src/assets/', () => {
    it('has the same bytes as corridor.webp (not recompressed)', () => {
      const original = path.join(mockupAssetsDir, 'corridor.webp');
      expect(existsSync(original), original).toBe(true);
      expect(readFileSync(heroAsset).equals(readFileSync(original))).toBe(true);
    });

    it('is not the mobile variant corridor-mobile.webp', () => {
      const mobile = path.join(mockupAssetsDir, 'corridor-mobile.webp');
      expect(readFileSync(heroAsset).equals(readFileSync(mobile))).toBe(false);
    });
  });
});

describe.skipIf(!hasMockupTemplate)('series compared with landing.template.html', () => {
  const html = hasMockupTemplate ? readMockupTemplate() : '';
  const hero = hasMockupTemplate ? slice(html, '<section class="hero"', '</section>') : '';

  it('has the hero eyebrow of the mockup', () => {
    expect(readSeries().hero.eyebrow).toBe(
      textOf(hero, /<p class="eyebrow[^"]*">([\s\S]*?)<\/p>/, 'antetítulo del hero'),
    );
  });

  it('has the hero tagline of the mockup h1, with its <em> as asterisks by convention', () => {
    const h1 = first(hero, /<h1[^>]*>([\s\S]*?)<\/h1>/, 'h1 del hero');
    expect(h1).toMatch(/<em>/);
    expect(readSeries().hero.tagline).toBe(
      textOf(hero, /<h1[^>]*>([\s\S]*?)<\/h1>/, 'h1 del hero'),
    );
  });

  it('has the hero text of the mockup, with italics and line break by convention', () => {
    expect(readSeries().hero.text).toBe(
      textOf(hero, /<p class="hero-description">([\s\S]*?)<\/p>/, 'texto del hero'),
    );
  });

  it('has the alt text of the mockup hero image (decorative)', () => {
    expect(readSeries().hero.alt).toBe(imageAlt(hero, 'imagen del hero'));
  });

  it.skipIf(!hasMockupAssets)(
    'has as hero image a byte copy of the image that the mockup hero uses',
    () => {
      const source = imageSource(hero, 'imagen del hero');
      expect(source).toBe('corridor.webp');
      expect(sha256(heroAsset)).toBe(sha256(path.join(mockupAssetsDir, source)));
    },
  );

  it('has the author name and profile of the mockup', () => {
    const { author } = readSeries();
    const link = first(html, /(<a class="author-link"[^>]*>[\s\S]*?<\/a>)/, 'enlace al autor');
    expect(author.profiles.map(({ url }) => url)).toEqual([
      first(link, /href="([^"]+)"/, 'href del autor'),
    ]);
    expect(author.profiles[0].name).toBe(
      textOf(link, /<a [^>]*>([\s\S]*?)<\/a>/, 'texto del autor'),
    );
    expect(author.name).toBe(
      textOf(html, /<a class="brand"[\s\S]*?<span>([\s\S]*?)<\/span>/, 'nombre en la marca'),
    );
  });
});

// Compilaciones de una copia temporal del proyecto, con un cambio en la entrada.
// Con `probe`, una página de la copia usa la colección (getCollection), como hará la portada.
const buildWithSeries = (
  change: (series: RawSeries) => void,
  { probe = false }: { probe?: boolean } = {},
): BuildResult =>
  buildProject({
    prepare: (dir) => {
      const contentDir = path.join(dir, 'src/content/series');
      const series = readSeries(contentDir);
      change(series);
      // JSON es YAML válido: el loader lo lee igual.
      writeFileSync(path.join(contentDir, `${entryId}.yaml`), JSON.stringify(series, null, 2));
      if (probe) addCollectionProbe(dir, 'series');
    },
  });

// Mensaje de Astro al fallar el esquema: «series → <id> data does not match collection schema».
const schemaError = new RegExp(`series → ${entryId}\\b`);

interface ProbedSeries {
  id: string;
  data: Omit<RawSeries, 'hero'> & {
    hero: Omit<RawSeries['hero'], 'image'> & {
      image: { src: string; width: number; height: number; format: string };
    };
  };
}

describe('series build', () => {
  let real: BuildResult;
  let probed: ProbedSeries[] = [];
  beforeAll(() => {
    real = buildProject({
      prepare: (dir) => addCollectionProbe(dir, 'series'),
      read: [probePath('series'), '404.html'],
    });
    const json = real.files[probePath('series')];
    probed = json ? (JSON.parse(json) as ProbedSeries[]) : [];
  }, BUILD_TIMEOUT);

  it('builds the real project with the series collection and the phase 0 fields empty', () => {
    expect(real.status, real.output).toBe(0);
    expect(real.built).toBe(true);
    expect(real.files[probePath('series')], real.output).toBeDefined();
    // Sin la colección declarada, getCollection('series') solo avisa y devuelve una lista vacía.
    expect(real.output).not.toMatch(/collection "?series"? does not exist|not defined/i);
    expect(real.files['404.html'], real.output).toBeDefined();
  });

  it('getCollection("series") returns the single entry with its file name as id', () => {
    expect(probed.map(({ id }) => id)).toEqual([entryId]);
  });

  it('the built entry keeps every field of the file unchanged, except the resolved image', () => {
    expect(probed).toHaveLength(1);
    const withoutImage = (data: unknown): unknown => {
      const copy = JSON.parse(JSON.stringify(data)) as { hero: Record<string, unknown> };
      delete copy.hero.image;
      return copy;
    };
    expect(withoutImage(probed[0].data)).toEqual(withoutImage(readSeries()));
  });

  it('resolves hero.image with image() to hero.webp as a landscape image', () => {
    expect(probed).toHaveLength(1);
    const resolved = probed[0].data.hero.image;
    expect(typeof resolved).toBe('object');
    expect(resolved.src).toMatch(/\/hero\.[\w-]+\.webp$/);
    expect(resolved.format).toBe('webp');
    expect(resolved.width).toBeGreaterThan(resolved.height);
  });

  it.skipIf(!hasMockupTemplate)(
    'resolves the hero image with the width and height that the mockup declares',
    () => {
      expect(probed).toHaveLength(1);
      const hero = slice(readMockupTemplate(), '<section class="hero"', '</section>');
      const img = first(hero, /(<img\b[^>]*>)/, 'img del hero');
      const resolved = probed[0].data.hero.image;
      expect({ width: resolved.width, height: resolved.height }).toEqual({
        width: Number(first(img, /\bwidth="(\d+)"/, 'width del hero')),
        height: Number(first(img, /\bheight="(\d+)"/, 'height del hero')),
      });
    },
  );

  it(
    'fails when seo.title has 61 characters, naming the entry and the field',
    { timeout: BUILD_TIMEOUT },
    () => {
      const result = buildWithSeries((series) => {
        series.seo = { title: 'é'.repeat(61), description: 'Descripción de prueba.' };
      });
      expect(result.status).not.toBe(0);
      expect(result.built).toBe(false);
      expect(result.output).toMatch(schemaError);
      expect(result.output).toMatch(/seo\.title/);
    },
  );

  it('fails when seo.description has 156 characters', { timeout: BUILD_TIMEOUT }, () => {
    const result = buildWithSeries((series) => {
      series.seo = { title: 'Título de prueba', description: 'é'.repeat(156) };
    });
    expect(result.status).not.toBe(0);
    expect(result.built).toBe(false);
    expect(result.output).toMatch(schemaError);
    expect(result.output).toMatch(/seo\.description/);
  });

  it(
    'builds with seo at the limits: a 60-character title and a 155-character description',
    { timeout: BUILD_TIMEOUT },
    () => {
      const result = buildWithSeries((series) => {
        series.seo = { title: 'é'.repeat(60), description: 'é'.repeat(155) };
      });
      expect(result.status, result.output).toBe(0);
      expect(result.built).toBe(true);
    },
  );

  it.each([
    [
      'an unknown key',
      'subtitle',
      (series: RawSeries) => Object.assign(series, { subtitle: 'Clave que el modelo no tiene' }),
    ],
    [
      'the hero tagline missing',
      'hero.tagline',
      (series: RawSeries) => {
        delete (series.hero as Partial<RawSeries['hero']>).tagline;
      },
    ],
    [
      'an empty author name',
      'author.name',
      (series: RawSeries) => {
        series.author.name = '   ';
      },
    ],
  ])(
    'fails with %s, naming the entry and %s: the build uses the strict series schema',
    (_label, field, change) => {
      const result = buildWithSeries(change);
      expect(result.status).not.toBe(0);
      expect(result.built).toBe(false);
      expect(result.output).toMatch(schemaError);
      expect(result.output).toContain(field);
    },
    BUILD_TIMEOUT,
  );

  it(
    'builds when the optional name is left without value (null)',
    { timeout: BUILD_TIMEOUT },
    () => {
      const result = buildWithSeries((series) => {
        series.name = null;
      });
      expect(result.status, result.output).toBe(0);
      expect(result.built).toBe(true);
    },
  );

  it(
    'fails when the entry references a hero image that does not exist',
    { timeout: BUILD_TIMEOUT },
    () => {
      // image() de Astro resuelve la ruta cuando una página usa la colección: sin ella, una ruta
      // inexistente compila (como en books.test.ts). Con la portada usándola, falla.
      const result = buildWithSeries(
        (series) => {
          series.hero.image = '../../assets/series/no-existe.webp';
        },
        { probe: true },
      );
      expect(result.status).not.toBe(0);
      expect(result.output).toMatch(/no-existe\.webp/);
    },
  );

  it(
    'fails naming each field when the omit-only phase 0 fields are null, owner has a value and hero.alt is missing',
    { timeout: BUILD_TIMEOUT },
    () => {
      const result = buildWithSeries((series) => {
        // Solo admiten que la clave falte (content-model.md): null no vale, y owner no admite
        // ningún valor hasta el PR-05. alt es obligatorio como clave aunque admita "".
        Object.assign(series, { description: null, owner: { name: 'Titular de prueba' } });
        Object.assign(series.author, { phrase: null, bio: null });
        delete (series.hero as Partial<RawSeries['hero']>).alt;
      });
      expect(result.status).not.toBe(0);
      expect(result.built).toBe(false);
      expect(result.output).toMatch(schemaError);
      for (const field of ['description', 'owner', 'author.phrase', 'author.bio', 'hero.alt'])
        expect(result.output, field).toMatch(
          new RegExp(`^\\s*${field.replace('.', '\\.')}(\\*\\*)?:`, 'm'),
        );
    },
  );

  it(
    'builds a complete entry with the phase 0 fields filled and resolves seo.image with image()',
    { timeout: BUILD_TIMEOUT },
    () => {
      const result = buildProject({
        prepare: (dir) => {
          const contentDir = path.join(dir, 'src/content/series');
          const series = readSeries(contentDir);
          Object.assign(series, {
            name: 'Serie de prueba',
            description: 'Frase fija de prueba.',
            faq: [{ question: '¿Pregunta de prueba?', answer: 'Respuesta de prueba.' }],
            seo: {
              title: 'Título de prueba',
              description: 'Descripción de prueba.',
              image: series.hero.image,
            },
          });
          Object.assign(series.author, {
            phrase: 'Frase de prueba.',
            bio: 'Biografía de prueba.',
            profiles: [
              ...series.author.profiles,
              { name: 'Perfil de prueba', url: 'https://perfil.test/' },
            ],
          });
          writeFileSync(path.join(contentDir, `${entryId}.yaml`), JSON.stringify(series, null, 2));
          addCollectionProbe(dir, 'series');
        },
        read: [probePath('series')],
      });
      expect(result.status, result.output).toBe(0);
      const json = result.files[probePath('series')];
      expect(json, result.output).toBeDefined();
      const [entry] = JSON.parse(json ?? '[]') as {
        data: { seo: { image: { src: string; format: string } }; author: { profiles: unknown[] } };
      }[];
      expect(entry.data.author.profiles).toHaveLength(2);
      expect(typeof entry.data.seo.image).toBe('object');
      expect(entry.data.seo.image.src).toMatch(/\/hero\.[\w-]+\.webp$/);
      expect(entry.data.seo.image.format).toBe('webp');
    },
  );

  it(
    'uses the file name as id: a renamed entry file changes the id',
    { timeout: BUILD_TIMEOUT },
    () => {
      const result = buildProject({
        prepare: (dir) => {
          const contentDir = path.join(dir, 'src/content/series');
          renameSync(
            path.join(contentDir, `${entryId}.yaml`),
            path.join(contentDir, 'portada.yaml'),
          );
          addCollectionProbe(dir, 'series');
        },
        read: [probePath('series')],
      });
      expect(result.status, result.output).toBe(0);
      const json = result.files[probePath('series')];
      expect(json, result.output).toBeDefined();
      expect((JSON.parse(json ?? '[]') as { id: string }[]).map(({ id }) => id)).toEqual([
        'portada',
      ]);
    },
  );
});
