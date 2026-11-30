import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { beforeAll, describe, expect, expectTypeOf, it } from 'vitest';
import type { MediaBlockVariant } from '../../src/lib/media-block';
import {
  buildProject,
  checkProject,
  fromRoot,
  writeInCopy,
  type BuildResult,
} from './support/project';

// MediaBlock (frontend.md, «Variantes de MediaBlock»; ADR-005): un solo componente cuyo `variant`
// es una unión exportada desde src/lib/media-block.ts. En el PR-03 la unión admite premise, story y
// closing; hero y book llegan con el PR-04. Una variante que no existe es un error de tipos de
// `astro check` (lo que ejecuta `pnpm typecheck`), y la variante solo elige las clases: el HTML es
// el mismo en todas.
//
// Contrato que fijan estas pruebas: src/lib/media-block.ts exporta `mediaBlockVariants` (la lista
// de variantes, de la que sale el tipo) y `MediaBlockVariant`; MediaBlock declara
// `variant: MediaBlockVariant` y [book].astro le pasa `variant="premise"` literal.

const CHECK_TIMEOUT = 60_000;
const BUILD_TIMEOUT = 180_000;

const bookPage = 'src/pages/[book].astro';

// Uso literal de la variante premise en la plantilla del libro: variant="premise" o
// variant={'premise'}.
const premiseVariant = /\bvariant=(?:"premise"|\{\s*(['"])premise\1\s*\})/;

const loadVariants = async (): Promise<readonly string[]> =>
  (await import('../../src/lib/media-block')).mediaBlockVariants;

describe('mediaBlockVariants (src/lib/media-block.ts)', () => {
  it('lists premise, story and closing and nothing else', async () => {
    const variants = await loadVariants();
    expect(variants).toHaveLength(3);
    expect(new Set(variants).size).toBe(3);
    expect([...variants].sort()).toEqual(['closing', 'premise', 'story']);
  });

  it('does not include hero nor book yet (PR-04) nor any unknown variant', async () => {
    const variants = await loadVariants();
    for (const missing of ['hero', 'book', 'poster', 'Premise', 'premisa', ''])
      expect(variants, missing).not.toContain(missing);
    // ADR-005: cinco variantes como mucho, también cuando lleguen hero y book.
    expect(variants.length + ['hero', 'book'].length).toBeLessThanOrEqual(5);
  });

  it('exports MediaBlockVariant as exactly the union of the list (checked by pnpm typecheck)', async () => {
    const { mediaBlockVariants } = await import('../../src/lib/media-block');
    expectTypeOf<MediaBlockVariant>().toEqualTypeOf<'premise' | 'story' | 'closing'>();
    expectTypeOf<(typeof mediaBlockVariants)[number]>().toEqualTypeOf<MediaBlockVariant>();
    // Si alguna de estas fuera válida, @ts-expect-error sobraría y `pnpm typecheck` fallaría.
    // @ts-expect-error hero llega con el PR-04
    const hero: MediaBlockVariant = 'hero';
    // @ts-expect-error book llega con el PR-04
    const book: MediaBlockVariant = 'book';
    // @ts-expect-error variante inventada
    const poster: MediaBlockVariant = 'poster';
    // @ts-expect-error las variantes distinguen mayúsculas
    const capitalised: MediaBlockVariant = 'Premise';
    const valid: MediaBlockVariant[] = ['premise', 'story', 'closing'];
    expect(valid.every((variant) => mediaBlockVariants.includes(variant))).toBe(true);
    expect(
      [hero, book, poster, capitalised].filter((variant) => mediaBlockVariants.includes(variant)),
    ).toEqual([]);
  });
});

// Cambia la variante del primer uso de premise en [book].astro de la copia.
const setPremiseVariant =
  (value: string) =>
  (dir: string): void => {
    const file = path.join(dir, bookPage);
    const source = readFileSync(file, 'utf8');
    expect(source, `${bookPage} no usa MediaBlock con variant="premise"`).toMatch(premiseVariant);
    writeFileSync(file, source.replace(premiseVariant, `variant="${value}"`));
  };

const escape = (value: string): string => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Componente de prueba, solo en la copia, que lee el tipo de las props de MediaBlock.
const variantProbe = (body: string) => (dir: string) =>
  writeInCopy(
    dir,
    'src/components/VariantProbe.astro',
    [
      '---',
      "import type { ComponentProps } from 'astro/types';",
      "import MediaBlock from './MediaBlock.astro';",
      "import type { MediaBlockVariant } from '../lib/media-block';",
      'type P = ComponentProps<typeof MediaBlock>;',
      "type Variant = P['variant'];",
      body,
      '---',
      '',
    ].join('\n'),
  );

// Nivel de titular (frontend.md: «nivel de titular (h2 o h3)»). Las pruebas no fijan el nombre de
// la prop: lo descubren con astro check. LevelKey es la prop, distinta de variant, que admite h3
// (o 3) y no h1 (ni 1); un string o un number no cuentan. Dos asignaciones imposibles hacen que
// astro check escriba en su error el nombre de la prop y los valores que admite (con una plantilla
// `${…}` para que salgan como literales y no como el nombre de un alias).
interface LevelProp {
  key: string | null;
  values: string;
  optional: boolean;
  output: string;
}

let levelProp: LevelProp | undefined;
const discoverLevelProp = (): LevelProp => {
  if (levelProp) return levelProp;
  const result = checkProject({
    prepare: variantProbe(
      [
        'type Accepts<T, V> = [V] extends [T] ? true : false;',
        'type LevelKey = {',
        "  [K in keyof P]-?: K extends 'variant'",
        '    ? never',
        "    : Accepts<NonNullable<P[K]>, 'h3'> extends true",
        "      ? Accepts<NonNullable<P[K]>, 'h1'> extends true ? never : K",
        '      : Accepts<NonNullable<P[K]>, 3> extends true',
        '        ? Accepts<NonNullable<P[K]>, 1> extends true ? never : K',
        '        : never;',
        '}[keyof P];',
        'type IsOptional<K extends keyof P> = {} extends Pick<P, K> ? true : false;',
        'export const revealKey: `key:${LevelKey}` = { revealKey: true } as never as { reveal: 1 };',
        'export const revealValues: `values:${NonNullable<P[LevelKey]>}` = { reveal: 1 } as never as { reveal: 2 };',
        'export const revealOptional: `optional:${IsOptional<LevelKey>}` = { reveal: 1 } as never as { reveal: 3 };',
      ].join('\n'),
    ),
  });
  // eslint-disable-next-line no-control-regex
  const output = result.output.replace(/\u001b\[[0-9;]*m/g, '');
  const keys = [...output.matchAll(/'"key:([A-Za-z_$][\w$]*)"'/g)].map((match) => match[1] ?? '');
  const values = [...output.matchAll(/'("values:[^']*)'/g)].map((match) => match[1] ?? '');
  const optional = /'"optional:true"'/.test(output);
  levelProp = {
    key: new Set(keys).size === 1 ? (keys[0] ?? null) : null,
    values: values.join(' '),
    optional,
    output,
  };
  return levelProp;
};

// Valor con que se pide un h3 a la prop del nivel: 'h3' o 3, según el tipo.
const h3ValueOf = (prop: LevelProp): string => (prop.values.includes('"values:h3"') ? "'h3'" : '3');

describe('MediaBlock variant checked by astro check on a copy of the project', () => {
  it(
    'the book page uses <MediaBlock variant="premise"> and the copy passes astro check as is',
    { timeout: CHECK_TIMEOUT },
    () => {
      const source = readFileSync(fromRoot(bookPage), 'utf8');
      expect(source).toMatch(
        /import\s+MediaBlock\s+from\s+['"][./]*components\/MediaBlock(\.astro)?['"]/,
      );
      const markup = source.replace(/^---[\s\S]*?\n---/, '');
      expect(markup).toMatch(
        /<MediaBlock\b[^>]*?\bvariant=(?:"premise"|\{\s*['"]premise['"]\s*\})/,
      );
      const result = checkProject();
      expect(result.status, result.output).toBe(0);
      expect(result.output).toMatch(/- 0 errors/);
    },
  );

  it.each(['poster', 'hero', 'book', 'Premise', ''])(
    'fails astro check when the book page passes variant="%s"',
    { timeout: CHECK_TIMEOUT },
    (value) => {
      const result = checkProject({ prepare: setPremiseVariant(value) });
      expect(result.status, result.output).not.toBe(0);
      // Un solo error, en la plantilla del libro y por la variante.
      expect(result.output).toMatch(/- 1 error\b/);
      expect(result.output).toMatch(/src\/pages\/\[book\]\.astro/);
      expect(result.output).toMatch(new RegExp(`Type '"${escape(value)}"' is not assignable`));
    },
  );

  it.each(['story', 'closing'])(
    'passes astro check when the book page passes the valid variant="%s"',
    { timeout: CHECK_TIMEOUT },
    (value) => {
      const result = checkProject({ prepare: setPremiseVariant(value) });
      expect(result.status, result.output).toBe(0);
      expect(result.output).toMatch(/- 0 errors/);
    },
  );

  it(
    'types the variant prop of MediaBlock as exactly MediaBlockVariant, and required',
    { timeout: CHECK_TIMEOUT },
    () => {
      // El tipo de la prop y la unión se asignan en los dos sentidos (string, una unión más corta
      // o una prop opcional no pasarían).
      const probe = variantProbe;
      const valid = checkProject({
        prepare: probe(
          [
            'const fromUnion = (value: MediaBlockVariant): Variant => value;',
            'const toUnion = (value: Variant): MediaBlockVariant => value;',
            'export const probe = [fromUnion, toUnion];',
          ].join('\n'),
        ),
      });
      expect(valid.status, valid.output).toBe(0);
      // La prop es obligatoria: sin variant, el uso no pasa.
      const missing = checkProject({
        prepare: probe(
          [
            "type WithoutVariant = Omit<P, 'variant'>;",
            'const check = (props: WithoutVariant): P => props;',
            'export const probe = check;',
          ].join('\n'),
        ),
      });
      expect(missing.status, missing.output).not.toBe(0);
      expect(missing.output).toMatch(/VariantProbe\.astro/);
    },
  );

  it(
    'has one optional heading level prop that admits h2 and h3 (or 2 and 3) and nothing else',
    { timeout: CHECK_TIMEOUT },
    () => {
      const prop = discoverLevelProp();
      expect(
        prop.key,
        `MediaBlock no tiene una única prop de nivel de titular:\n${prop.output}`,
      ).not.toBeNull();
      // Exactamente los dos niveles: ni h1 ni h4 (frontend.md, «Titulares sin saltos»).
      expect(
        [
          ['"values:h2" | "values:h3"', '"values:h3" | "values:h2"'],
          ['"values:2" | "values:3"', '"values:3" | "values:2"'],
        ].flat(),
      ).toContain(prop.values);
      // Opcional: la premisa, los relatos y el cierre son h2 sin pedirlo.
      expect(prop.optional, 'la prop del nivel de titular es obligatoria').toBe(true);
    },
  );
});

// Página de prueba, solo en la copia: pinta MediaBlock con cada variante y los mismos datos, con
// cursiva y saltos de línea, con y sin cita y con y sin antetítulo. Cada caso va dentro de un
// <probe-case>, una etiqueta que el componente no usa, para poder separarlos en el HTML.
const probePage = 'media-block-probe/index.html';

// Casos extra: `level` pide un h3 con la prop del nivel que descubre astro check (si no la hay,
// el caso no se pinta y su prueba falla); `small` usa una imagen de 600 × 600 (las de Lamentos), más
// estrecha que los anchos habituales; `escape` lleva caracteres de HTML que deben salir como texto.
const smallImageWidth = 600;

const probeSourceOf = (level: { key: string; value: string } | null): string =>
  [
    '---',
    "import MediaBlock from '../components/MediaBlock.astro';",
    "import image from '../assets/books/susurros-de-terror-premise.webp';",
    "import small from '../assets/books/lamentos-de-terror-closing.webp';",
    "import { mediaBlockVariants } from '../lib/media-block';",
    'const full = {',
    '  image,',
    "  alt: 'Alt de sonda',",
    "  eyebrow: 'Antetítulo de sonda',",
    "  heading: 'Titular *en cursiva* de\\nsonda',",
    "  text: 'Texto *con cursiva*\\ny salto de sonda.',",
    '};',
    'const bare = {',
    '  image,',
    "  alt: 'Alt de sonda',",
    "  heading: 'Titular sin antetítulo',",
    "  text: 'Texto sin antetítulo.',",
    '};',
    "const escaped = { ...full, heading: 'Uno & dos <b>no</b>', text: 'Menor < mayor <script>x</script> *sí*', quote: 'Cita <i>no</i> & *sí*' };",
    `const level = ${level ? `{ ${JSON.stringify(level.key)}: ${level.value} }` : 'null'};`,
    '---',
    '<html lang="es"><head><title>Sonda</title></head><body>',
    '{mediaBlockVariants.map((variant) => (',
    '  <probe-case data-case={`full-${variant}`}><MediaBlock variant={variant} {...full} /></probe-case>',
    '))}',
    '{mediaBlockVariants.map((variant) => (',
    "  <probe-case data-case={`quote-${variant}`}><MediaBlock variant={variant} {...full} quote={'Una cita *de sonda*'} /></probe-case>",
    '))}',
    '{mediaBlockVariants.map((variant) => (',
    '  <probe-case data-case={`bare-${variant}`}><MediaBlock variant={variant} {...bare} /></probe-case>',
    '))}',
    '{mediaBlockVariants.map((variant) => (',
    "  <probe-case data-case={`small-${variant}`}><MediaBlock variant={variant} {...full} image={small} alt={'Alt pequeña'} /></probe-case>",
    '))}',
    '{mediaBlockVariants.map((variant) => (',
    '  <probe-case data-case={`escape-${variant}`}><MediaBlock variant={variant} {...escaped} /></probe-case>',
    '))}',
    '{level && mediaBlockVariants.map((variant) => (',
    '  <probe-case data-case={`level-${variant}`}><MediaBlock variant={variant} {...full} {...level} /></probe-case>',
    '))}',
    '</body></html>',
    '',
  ].join('\n');

const variants = ['premise', 'story', 'closing'] as const;

const decode = (text: string): string =>
  text
    .replace(/&#(\d+);/g, (_m, code: string) => String.fromCodePoint(Number(code)))
    .replace(/&#x([0-9a-f]+);/gi, (_m, code: string) => String.fromCodePoint(parseInt(code, 16)))
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');

// Texto legible de un fragmento: sin etiquetas y con los espacios colapsados.
const plainOf = (html: string): string =>
  decode(html.replace(/<[^>]+>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim();

// Esqueleto de un fragmento: las etiquetas sin atributos y los textos, en orden. Dos variantes con
// el mismo esqueleto pintan el mismo HTML con otras clases (o tamaños de imagen).
const skeletonOf = (html: string): string[] =>
  html
    .split(/(<\/?[a-z][a-z0-9-]*\b(?:[^>"']|"[^"]*"|'[^']*')*>)/gi)
    .map((piece) => {
      const tag = piece.match(/^<(\/?)([a-z][a-z0-9-]*)/i);
      if (tag) return `<${tag[1]}${tag[2]?.toLowerCase()}>`;
      return decode(piece).replace(/\s+/g, ' ').trim();
    })
    .filter(Boolean);

describe('MediaBlock rendered by a probe page in a built copy', () => {
  let result: BuildResult;
  let html = '';
  const caseOf = (name: string): string => {
    const match = html.match(
      new RegExp(`<probe-case\\b[^>]*\\bdata-case="${name}"[^>]*>([\\s\\S]*?)</probe-case>`),
    );
    expect(match, `no se generó el caso ${name}`).not.toBeNull();
    return match?.[1] ?? '';
  };

  beforeAll(() => {
    // La prop del nivel de titular sale de astro check (unos segundos más).
    const prop = discoverLevelProp();
    const level = prop.key ? { key: prop.key, value: h3ValueOf(prop) } : null;
    result = buildProject({
      prepare: (dir) => writeInCopy(dir, 'src/pages/media-block-probe.astro', probeSourceOf(level)),
      read: [probePage],
    });
    html = result.files[probePage] ?? '';
  }, BUILD_TIMEOUT);

  it('builds the probe page with every variant of the union', () => {
    expect(result.status, result.output).toBe(0);
    expect(result.files[probePage], 'no se generó la página de prueba').toBeDefined();
    for (const prefix of ['full', 'quote', 'bare', 'small', 'escape'])
      for (const variant of variants) caseOf(`${prefix}-${variant}`);
  });

  it('gives each variant its own classes: same HTML, different composition', () => {
    // La variante elige las clases (frontend.md): con las mismas clases en dos variantes, la
    // variante no haría nada.
    const classesOf = (fragment: string) =>
      [...fragment.matchAll(/\sclass="([^"]*)"/g)].map((match) => match[1] ?? '').join(' | ');
    const byVariant = variants.map((variant) => classesOf(caseOf(`full-${variant}`)));
    for (const classes of byVariant) expect(classes.length).toBeGreaterThan(0);
    for (const [index, classes] of byVariant.entries())
      for (const other of byVariant.slice(index + 1)) expect(classes).not.toBe(other);
  });

  it('paints the same HTML for every variant: the variant only chooses the classes', () => {
    const [first, ...rest] = variants.map((variant) => skeletonOf(caseOf(`full-${variant}`)));
    expect(first?.length).toBeGreaterThan(0);
    for (const [index, skeleton] of rest.entries())
      expect(skeleton, `${variants[index + 1]} frente a premise`).toEqual(first);
    const bare = variants.map((variant) => skeletonOf(caseOf(`bare-${variant}`)));
    for (const skeleton of bare.slice(1)) expect(skeleton).toEqual(bare[0]);
  });

  it.each(variants)(
    '%s: renders the image with Picture in AVIF and WebP, with its alt, width and height',
    (variant) => {
      const fragment = caseOf(`full-${variant}`);
      expect(fragment.match(/<picture\b/g) ?? []).toHaveLength(1);
      const sources = fragment.match(/<source\b[^>]*>/g) ?? [];
      expect(sources.map((tag) => tag.match(/\stype="([^"]*)"/)?.[1])).toEqual([
        'image/avif',
        'image/webp',
      ]);
      const imgs = fragment.match(/<img\b[^>]*>/g) ?? [];
      expect(imgs).toHaveLength(1);
      const img = imgs[0] ?? '';
      expect(img).toMatch(/\salt="Alt de sonda"/);
      expect(img).toMatch(/\swidth="\d+"/);
      expect(img).toMatch(/\sheight="\d+"/);
      // La reserva también en WebP o AVIF, nunca en PNG ni JPEG.
      expect(img.match(/\ssrc="([^"]*)"/)?.[1] ?? '').toMatch(/\.(webp|avif)(\?|$)/);
      expect(fragment).not.toMatch(/\.(png|jpe?g)\b/i);
    },
  );

  it.each(variants)(
    '%s: turns *…* into <em> and \\n into <br> in heading and text, without asterisks',
    (variant) => {
      const fragment = caseOf(`full-${variant}`);
      expect(fragment).toMatch(/<em\b[^>]*>en cursiva<\/em>/);
      expect(fragment).toMatch(/<em\b[^>]*>con cursiva<\/em>/);
      expect(fragment.match(/<br\b[^>]*>/g) ?? []).toHaveLength(2);
      const text = plainOf(fragment);
      expect(text).not.toContain('*');
      expect(text).not.toContain('\\n');
      expect(text).toContain('Antetítulo de sonda');
      expect(text).toContain('Titular en cursiva de sonda');
      expect(text).toContain('Texto con cursiva y salto de sonda.');
      // El titular es un titular (h2 o h3) y el texto, un párrafo, cada uno con su cursiva y su salto.
      const headings = [...fragment.matchAll(/<h([1-6])\b[^>]*>([\s\S]*?)<\/h\1>/g)];
      // Sin pedir otro nivel, el titular es un h2 (premisa, relatos y cierre son h2).
      expect(headings.map((match) => match[1])).toEqual(['2']);
      const heading = headings[0]?.[2] ?? '';
      expect(plainOf(heading)).toBe('Titular en cursiva de sonda');
      expect(heading).toMatch(/<em\b[^>]*>en cursiva<\/em>/);
      expect(heading).toMatch(/<br\b/);
      const paragraph = [...fragment.matchAll(/<p\b[^>]*>([\s\S]*?)<\/p>/g)]
        .map((match) => match[1] ?? '')
        .find((inner) => plainOf(inner) === 'Texto con cursiva y salto de sonda.');
      expect(paragraph, 'el texto no está en su propio <p>').toBeDefined();
      expect(paragraph).toMatch(/<em\b[^>]*>con cursiva<\/em>/);
      expect(paragraph).toMatch(/<br\b/);
    },
  );

  it('paints the quote only in premise, as its own paragraph with rich text', () => {
    const premise = caseOf('quote-premise');
    const quote = [...premise.matchAll(/<p\b[^>]*>([\s\S]*?)<\/p>/g)]
      .map((match) => match[1] ?? '')
      .find((inner) => plainOf(inner) === 'Una cita de sonda');
    expect(quote, 'la cita no está en su propio <p>').toBeDefined();
    expect(quote).toMatch(/<em\b[^>]*>de sonda<\/em>/);
    // La cita va después del texto.
    expect(premise.indexOf('Una cita')).toBeGreaterThan(premise.indexOf('y salto de sonda.'));
    for (const variant of ['story', 'closing'] as const) {
      const fragment = caseOf(`quote-${variant}`);
      expect(plainOf(fragment), variant).not.toContain('Una cita');
      // Sin la cita, el HTML es el mismo que sin la prop.
      expect(skeletonOf(fragment), variant).toEqual(skeletonOf(caseOf(`full-${variant}`)));
    }
  });

  it.each(variants)(
    '%s: without eyebrow paints no eyebrow element at all, not an empty one',
    (variant) => {
      const bare = caseOf(`bare-${variant}`);
      const full = caseOf(`full-${variant}`);
      expect(plainOf(bare)).not.toContain('Antetítulo de sonda');
      expect(plainOf(bare)).toBe(['Titular sin antetítulo', 'Texto sin antetítulo.'].join(' '));
      expect(bare).not.toMatch(/<(p|span|small|strong|div)\b[^>]*>\s*<\/\1>/);
      const elements = (fragment: string) => (fragment.match(/<[a-z][a-z0-9-]*\b/gi) ?? []).length;
      expect(elements(bare)).toBeLessThan(elements(full));
    },
  );

  it.each(variants)(
    '%s: paints an h3 instead of the h2 when the heading level asks for it',
    (variant) => {
      const prop = discoverLevelProp();
      expect(prop.key, 'MediaBlock no tiene una prop de nivel de titular').not.toBeNull();
      const fragment = caseOf(`level-${variant}`);
      const headings = [...fragment.matchAll(/<h([1-6])\b[^>]*>([\s\S]*?)<\/h\1>/g)];
      expect(headings.map((match) => match[1])).toEqual(['3']);
      expect(plainOf(headings[0]?.[2] ?? '')).toBe('Titular en cursiva de sonda');
      expect(headings[0]?.[2]).toMatch(/<em\b[^>]*>en cursiva<\/em>/);
      // Solo cambia la etiqueta del titular: el resto del HTML es el mismo.
      const normalize = (skeleton: string[]) =>
        skeleton.map((piece) => piece.replace(/^<(\/?)h[23]>$/, '<$1heading>'));
      expect(normalize(skeletonOf(fragment))).toEqual(
        normalize(skeletonOf(caseOf(`full-${variant}`))),
      );
    },
  );

  it.each(variants)(
    '%s: with a 600 px wide image still offers several widths, none wider than the original',
    (variant) => {
      const fragment = caseOf(`small-${variant}`);
      const sources = fragment.match(/<source\b[^>]*>/g) ?? [];
      expect(sources).toHaveLength(2);
      for (const source of sources) {
        const srcset = decode(source.match(/\ssrcset="([^"]*)"/)?.[1] ?? '');
        const widths = srcset
          .split(',')
          .map((candidate) => candidate.trim().match(/\s(\d+)w$/)?.[1])
          .map(Number);
        expect(
          widths.every((width) => Number.isInteger(width) && width > 0),
          srcset,
        ).toBe(true);
        expect(new Set(widths).size, srcset).toBeGreaterThanOrEqual(2);
        expect(Math.max(...widths), srcset).toBeLessThanOrEqual(smallImageWidth);
      }
      const img = fragment.match(/<img\b[^>]*>/)?.[0] ?? '';
      expect(img).toMatch(/\salt="Alt pequeña"/);
      const width = Number(img.match(/\swidth="(\d+)"/)?.[1]);
      const height = Number(img.match(/\sheight="(\d+)"/)?.[1]);
      expect(width).toBeGreaterThan(0);
      expect(width).toBeLessThanOrEqual(smallImageWidth);
      // 600 × 600: cuadrada.
      expect(height).toBe(width);
    },
  );

  it.each(variants)(
    '%s: paints HTML characters of the texts as text, never as markup',
    (variant) => {
      const fragment = caseOf(`escape-${variant}`);
      // Ningún elemento salido de los textos: ni <b>, ni <i>, ni <script>.
      expect(fragment).not.toMatch(/<(b|i|script)\b/i);
      const text = plainOf(fragment);
      expect(text).toContain('Uno & dos <b>no</b>');
      expect(text).toContain('Menor < mayor <script>x</script> sí');
      if (variant === 'premise') expect(text).toContain('Cita <i>no</i> & sí');
      // La cursiva sigue funcionando junto a los caracteres escapados.
      expect(fragment).toMatch(/<em\b[^>]*>sí<\/em>/);
    },
  );
});
