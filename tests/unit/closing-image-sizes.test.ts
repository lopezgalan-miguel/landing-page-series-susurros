import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { buildProject, fromRoot, type BuildResult } from './support/project';
import { parseYaml } from './support/yaml';

// Nitidez de la imagen del cierre (docs/specs/003-libro.md: «Las imágenes se sirven en AVIF o
// WebP, en varios anchos»; frontend.md, variante closing de MediaBlock). La imagen cubre su caja
// con object-fit: cover (.closing-visual img del mockup): si la proporción del archivo es más
// apaisada que la de la caja, se pinta más ancha que la caja y se recorta por los lados. El sizes
// tiene que describir ese ancho pintado, no el de la caja; si no, el navegador elige un archivo
// más estrecho y lo amplía (se ve borroso).
//
// Incidencia de QA: en /susurros-de-terror/ a 1440 px la imagen de cierre (1280 × 793) se recorta
// en una caja de 518 × 456. Para cubrirla se pinta a 456 × 1280 / 793 ≈ 736 px de ancho, pero el
// sizes «(width < 70rem) 52vw, 33rem» da 528 px y el navegador carga el archivo de 540 px: lo
// amplía cerca de 1,4 veces. En Lamentos (600 × 600, cuadrada) la caja manda y no pasa.
//
// Esta prueba no tiene navegador: lee el HTML compilado (el sizes y el srcset de la fuente AVIF),
// resuelve el sizes para una ventana dada y elige el candidato como Chrome (el más estrecho que
// llega a sizes × DPR; si ninguno llega, el más ancho). Las cajas son las medidas a esas anchuras
// con el contenido actual (la altura la pone el texto de la tarjeta); la e2e
// (tests/e2e/book.spec.ts, «closing on …») las mide en el navegador a varias anchuras.

const BUILD_TIMEOUT = 180_000;
const rem = 16;

interface Box {
  width: number;
  height: number;
}

interface ClosingCase {
  book: string;
  viewport: number;
  box: Box;
}

// Cajas de la imagen del cierre medidas en Chrome con el contenido de este PR. Además de la
// incidencia (1440) y de una ventana ancha (1920): 390 (móvil, la caja en 16/10 manda y un sizes
// desmedido descargaría de más), 672 (justo en 42rem, el primer ancho a dos columnas: la caja es
// estrecha y alta, y es donde más ancho se pinta respecto a la ventana; también en Lamentos, que
// es cuadrada) y 1024 (tableta ancha, por debajo de 70rem).
const cases: ClosingCase[] = [
  { book: 'susurros-de-terror', viewport: 390, box: { width: 343, height: 214 } },
  { book: 'susurros-de-terror', viewport: 672, box: { width: 310, height: 436 } },
  { book: 'susurros-de-terror', viewport: 1024, box: { width: 473, height: 350 } },
  { book: 'susurros-de-terror', viewport: 1440, box: { width: 518, height: 456 } },
  { book: 'susurros-de-terror', viewport: 1920, box: { width: 518, height: 466 } },
  { book: 'lamentos-de-terror', viewport: 390, box: { width: 343, height: 214 } },
  { book: 'lamentos-de-terror', viewport: 672, box: { width: 310, height: 488 } },
  { book: 'lamentos-de-terror', viewport: 1440, box: { width: 518, height: 481 } },
];

// Hasta dónde puede pasarse el sizes del ancho pintado sin descargar de más: un 40 % o 48 px.
const generousSlot = (painted: number): number => Math.max(painted * 1.4, painted + 48);

// ---------------------------------------------------------------------------------------------
// Resolución de un atributo sizes sin navegador: condiciones de anchura de la ventana y longitudes
// en px, rem, em y vw, con calc(), min(), max() y clamp(). Lo que no entiende lo rechaza: la prueba
// falla con un mensaje claro en lugar de dar un valor inventado.

const lengthToPx = (value: number, unit: string, viewport: number): number => {
  switch (unit.toLowerCase()) {
    case 'px':
      return value;
    case 'rem':
    case 'em':
      return value * rem;
    case 'vw':
      return (value * viewport) / 100;
    case '':
      if (value === 0) return 0;
      throw new Error(`número sin unidad en sizes: ${value}`);
    default:
      throw new Error(`unidad no admitida en sizes: ${unit}`);
  }
};

// Evaluador de expresiones de longitud (descenso recursivo).
const evaluateLength = (source: string, viewport: number): number => {
  const tokens = source.match(/\d*\.?\d+(?:e[+-]?\d+)?[a-z%]*|[a-z-]+\(|[()+\-*/,]/gi) ?? [];
  const compact = source.replace(/\s+/g, '');
  if (tokens.join('') !== compact) throw new Error(`longitud de sizes no admitida: ${source}`);
  let index = 0;
  const peek = () => tokens[index];
  const next = () => tokens[index++];
  const expectToken = (token: string) => {
    if (next() !== token) throw new Error(`se esperaba «${token}» en ${source}`);
  };
  const argumentsOf = (): number[] => {
    const values = [sum()];
    while (peek() === ',') {
      next();
      values.push(sum());
    }
    expectToken(')');
    return values;
  };
  const primary = (): number => {
    const token = next();
    if (token === undefined) throw new Error(`longitud incompleta: ${source}`);
    if (token === '(') {
      const value = sum();
      expectToken(')');
      return value;
    }
    if (token === '-') return -primary();
    const fn = token.match(/^([a-z-]+)\($/i)?.[1]?.toLowerCase();
    if (fn) {
      const values = argumentsOf();
      if (fn === 'calc' && values.length === 1) return values[0] as number;
      if (fn === 'min') return Math.min(...values);
      if (fn === 'max') return Math.max(...values);
      if (fn === 'clamp' && values.length === 3) {
        const [low, value, high] = values as [number, number, number];
        return Math.max(low, Math.min(value, high));
      }
      throw new Error(`función no admitida en sizes: ${fn}()`);
    }
    const number = token.match(/^(\d*\.?\d+(?:e[+-]?\d+)?)([a-z%]*)$/i);
    if (!number) throw new Error(`token no admitido en sizes: ${token}`);
    return lengthToPx(Number(number[1]), number[2] ?? '', viewport);
  };
  const product = (): number => {
    let value = primary();
    while (peek() === '*' || peek() === '/') {
      const operator = next();
      const factor = primary();
      value = operator === '*' ? value * factor : value / factor;
    }
    return value;
  };
  const sum = (): number => {
    let value = product();
    while (peek() === '+' || peek() === '-') {
      const operator = next();
      const term = product();
      value = operator === '+' ? value + term : value - term;
    }
    return value;
  };
  const value = sum();
  if (index !== tokens.length) throw new Error(`sobra texto en la longitud: ${source}`);
  return value;
};

// Una condición de media de anchura: (width < X), (width <= X), (width > X), (width >= X),
// (min-width: X), (max-width: X), unidas con «and».
const matchesCondition = (condition: string, viewport: number): boolean =>
  condition
    .split(/\s+and\s+/i)
    .map((part) => part.trim())
    .every((part) => {
      const range = part.match(/^\(\s*width\s*(<=|>=|<|>)\s*([^)]+)\)$/i);
      if (range) {
        const limit = evaluateLength(range[2] ?? '', viewport);
        switch (range[1]) {
          case '<':
            return viewport < limit;
          case '<=':
            return viewport <= limit;
          case '>':
            return viewport > limit;
          default:
            return viewport >= limit;
        }
      }
      const legacy = part.match(/^\(\s*(min|max)-width\s*:\s*([^)]+)\)$/i);
      if (legacy) {
        const limit = evaluateLength(legacy[2] ?? '', viewport);
        return legacy[1]?.toLowerCase() === 'min' ? viewport >= limit : viewport <= limit;
      }
      throw new Error(`condición de sizes no admitida: ${part}`);
    });

// Separa por un carácter fuera de paréntesis.
const splitTop = (text: string, separator: string): string[] => {
  const parts: string[] = [];
  let depth = 0;
  let current = '';
  for (const char of text) {
    if (char === '(') depth += 1;
    if (char === ')') depth -= 1;
    if (depth === 0 && char === separator) {
      parts.push(current.trim());
      current = '';
    } else current += char;
  }
  parts.push(current.trim());
  return parts.filter(Boolean);
};

// Ancho en px CSS que da un sizes en una ventana: la primera entrada cuya condición se cumple.
const resolveSizes = (sizes: string, viewport: number): number => {
  for (const entry of splitTop(sizes, ',')) {
    // Sin condición: la entrada es solo la longitud (la última del sizes).
    if (!entry.startsWith('(')) return evaluateLength(entry, viewport);
    // La condición es el prefijo entre paréntesis (con «and»); el resto, la longitud.
    const parts = entry.match(/^((?:\([^()]*\)\s*(?:and\s+)?)*\([^()]*\))\s+(\S.*)$/is);
    if (!parts) throw new Error(`entrada de sizes no admitida: ${entry}`);
    const media = parts[1] ?? '';
    const length = parts[2] ?? '';
    if (matchesCondition(media, viewport)) return evaluateLength(length, viewport);
  }
  return viewport;
};

// Candidato que carga Chrome: el más estrecho que llega a sizes × DPR; si ninguno, el más ancho.
const pickCandidate = (widths: number[], slot: number, dpr: number): number => {
  const sorted = [...widths].sort((a, b) => a - b);
  return sorted.find((width) => width >= slot * dpr) ?? (sorted.at(-1) as number);
};

// Ancho con que se pinta una imagen que cubre su caja (object-fit: cover).
const coverWidth = (box: Box, aspect: number): number => Math.max(box.width, box.height * aspect);

// ---------------------------------------------------------------------------------------------
// HTML compilado.

const decode = (text: string): string =>
  text
    .replace(/&#(\d+);/g, (_m, code: string) => String.fromCodePoint(Number(code)))
    .replace(/&#x([0-9a-f]+);/gi, (_m, code: string) => String.fromCodePoint(parseInt(code, 16)))
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');

const attrOf = (tag: string, name: string): string | undefined => {
  const match = tag.match(new RegExp(`\\s${name}="([^"]*)"`, 'i'));
  return match ? decode(match[1] ?? '') : undefined;
};

interface ClosingPicture {
  sizes: string;
  widths: number[];
  aspect: number;
  // sizes de cada <source> y del <img>, por orden.
  allSizes: (string | undefined)[];
}

const closingAltOf = (book: string): string => {
  const data = parseYaml(readFileSync(fromRoot('src/content/books', `${book}.yaml`), 'utf8')) as {
    closing: { alt: string };
  };
  return data.closing.alt;
};

// El <picture> cuyo <img> lleva el alt del cierre: sizes y anchos de la fuente AVIF y proporción
// del <img> (width / height, la del original).
const closingPictureOf = (html: string, alt: string): ClosingPicture => {
  const pictures = [...html.matchAll(/<picture\b[^>]*>([\s\S]*?)<\/picture>/gi)].map(
    (match) => match[1] ?? '',
  );
  const matching = pictures.filter((inner) =>
    (inner.match(/<img\b[^>]*>/gi) ?? []).some((img) => attrOf(img, 'alt') === alt),
  );
  expect(matching, `no hay un único <picture> con el alt del cierre «${alt}»`).toHaveLength(1);
  const inner = matching[0] ?? '';
  const avif = (inner.match(/<source\b[^>]*>/gi) ?? []).find(
    (tag) => attrOf(tag, 'type') === 'image/avif',
  );
  expect(avif, 'el cierre no tiene fuente AVIF').toBeDefined();
  const sizes = attrOf(avif ?? '', 'sizes') ?? '';
  const widths = (attrOf(avif ?? '', 'srcset') ?? '')
    .split(',')
    .map((candidate) => Number(candidate.trim().match(/\s(\d+)w$/)?.[1]));
  const img = (inner.match(/<img\b[^>]*>/gi) ?? [])[0] ?? '';
  const aspect = Number(attrOf(img, 'width')) / Number(attrOf(img, 'height'));
  const allSizes = [...(inner.match(/<source\b[^>]*>/gi) ?? []), img].map((tag) =>
    attrOf(tag, 'sizes'),
  );
  return { sizes, widths, aspect, allSizes };
};

// ---------------------------------------------------------------------------------------------

describe('sizes resolver used by these tests', () => {
  it('resolves the current closing sizes as a browser would', () => {
    const sizes = '(width < 42rem) calc(100vw - 2.5rem), (width < 70rem) 52vw, 33rem';
    expect(resolveSizes(sizes, 390)).toBe(350);
    expect(resolveSizes(sizes, 1024)).toBeCloseTo(532.48, 2);
    expect(resolveSizes(sizes, 1120)).toBe(528);
    expect(resolveSizes(sizes, 1440)).toBe(528);
    expect(resolveSizes('(min-width: 70rem) 46rem, 100vw', 1440)).toBe(736);
    expect(resolveSizes('(min-width: 70rem) 46rem, 100vw', 700)).toBe(700);
    expect(resolveSizes('(width >= 42rem) and (width < 70rem) 60vw, 46rem', 1000)).toBe(600);
    expect(resolveSizes('min(100vw, 46rem)', 1440)).toBe(736);
    expect(resolveSizes('clamp(20rem, 50vw, 46rem)', 1440)).toBe(720);
    expect(() => resolveSizes('(orientation: portrait) 50vw, 33rem', 1440)).toThrow();
    // sizes="auto" mide la caja, no lo pintado con cover: lo rechaza en lugar de inventar un ancho.
    expect(() => resolveSizes('auto', 1440)).toThrow();
    expect(() => resolveSizes('auto, 33rem', 1440)).toThrow();
  });

  it('picks the narrowest candidate that reaches sizes × DPR, or the widest one', () => {
    const widths = [360, 540, 720, 960, 1280];
    expect(pickCandidate(widths, 528, 1)).toBe(540);
    expect(pickCandidate(widths, 736, 1)).toBe(960);
    expect(pickCandidate(widths, 736, 2)).toBe(1280);
    expect(pickCandidate([360, 540, 600], 528, 2)).toBe(600);
  });

  it('measures the painted width of a cover image: the box or the height times the aspect', () => {
    expect(coverWidth({ width: 518, height: 456 }, 1280 / 793)).toBeCloseTo(736.03, 1);
    expect(coverWidth({ width: 518, height: 481 }, 1)).toBe(518);
  });
});

describe('closing image of the built book pages: a file wide enough for what is painted', () => {
  let result: BuildResult;
  const pageOf = (book: string) => `${book}/index.html`;

  beforeAll(() => {
    result = buildProject({
      read: [...new Set(cases.map(({ book }) => pageOf(book)))],
    });
  }, BUILD_TIMEOUT);

  it('builds both book pages', () => {
    expect(result.status, result.output).toBe(0);
    for (const { book } of cases) expect(result.files[pageOf(book)], book).toBeDefined();
  });

  it('keeps the originals used by these cases: Susurros landscape 1280 × 793, Lamentos square 600 × 600', () => {
    const susurros = closingPictureOf(
      result.files[pageOf('susurros-de-terror')] ?? '',
      closingAltOf('susurros-de-terror'),
    );
    const lamentos = closingPictureOf(
      result.files[pageOf('lamentos-de-terror')] ?? '',
      closingAltOf('lamentos-de-terror'),
    );
    expect(Math.max(...susurros.widths)).toBe(1280);
    expect(susurros.aspect).toBeCloseTo(1280 / 793, 2);
    expect(Math.max(...lamentos.widths)).toBe(600);
    expect(lamentos.aspect).toBe(1);
  });

  // Un navegador sin AVIF usa la fuente WebP y uno sin <picture>, el <img>: la corrección del sizes
  // tiene que llegar a todos, no solo a la primera fuente.
  it.each(['susurros-de-terror', 'lamentos-de-terror'])(
    '%s: every source and the img of the closing picture carry the same sizes',
    (book) => {
      const picture = closingPictureOf(result.files[pageOf(book)] ?? '', closingAltOf(book));
      expect(picture.allSizes.length).toBeGreaterThanOrEqual(3);
      for (const sizes of picture.allSizes) expect(sizes).toBe(picture.sizes);
    },
  );

  it.each(cases)(
    '$book at $viewport px: sizes covers the painted width of the cover image, without going far beyond it',
    ({ book, viewport, box }) => {
      const picture = closingPictureOf(result.files[pageOf(book)] ?? '', closingAltOf(book));
      const painted = coverWidth(box, picture.aspect);
      const slot = resolveSizes(picture.sizes, viewport);
      const detail = `sizes «${picture.sizes}» da ${slot} px; se pintan ${painted.toFixed(1)} px`;
      // Ni menos (el navegador elegiría un archivo estrecho y lo ampliaría) …
      expect(slot, detail).toBeGreaterThanOrEqual(painted * 0.99);
      // … ni mucho más: con DPR 1 y 2, el archivo que elige con este sizes no es más ancho que el
      // que elegiría con un sizes holgado (40 % o 48 px más que lo pintado). Si el exceso lo corta
      // el ancho del original (Lamentos, 600 px), da igual; un sizes fijo y enorme (p. ej. 80rem)
      // haría descargar el archivo de 1280 px en un móvil que pinta 345.
      for (const dpr of [1, 2]) {
        const picked = pickCandidate(picture.widths, slot, dpr);
        const allowed = pickCandidate(picture.widths, generousSlot(painted), dpr);
        expect(
          picked,
          `${detail}; DPR ${dpr}: carga ${picked}w y bastaba ${allowed}w`,
        ).toBeLessThanOrEqual(allowed);
      }
    },
  );

  it.each(cases)(
    '$book at $viewport px: the file the browser picks is at least as wide as what is painted, at DPR 1 and 2',
    ({ book, viewport, box }) => {
      const picture = closingPictureOf(result.files[pageOf(book)] ?? '', closingAltOf(book));
      const painted = coverWidth(box, picture.aspect);
      const slot = resolveSizes(picture.sizes, viewport);
      const widest = Math.max(...picture.widths);
      for (const dpr of [1, 2]) {
        const picked = pickCandidate(picture.widths, slot, dpr);
        const needed = Math.min(painted * dpr, widest);
        expect(
          picked,
          `DPR ${dpr}: carga ${picked}w para pintar ${(painted * dpr).toFixed(0)} px (sizes «${picture.sizes}»)`,
        ).toBeGreaterThanOrEqual(needed * 0.98);
      }
    },
  );
});
