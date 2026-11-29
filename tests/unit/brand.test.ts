import { readFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { experimental_AstroContainer as AstroContainer } from 'astro/container';
import { compile } from 'tailwindcss';
import { beforeAll, describe, expect, it } from 'vitest';
import Brand from '../../src/components/Brand.astro';

// Peso de la marca (Brand.astro) frente al mockup. En mockups/src/landing.template.html:
//   .brand      { font-size: .75rem; font-weight: 600; letter-spacing: .17em; … }
//   .brand-mark { font: 1.12rem/1 var(--serif); letter-spacing: -.07em; … }
// El atajo `font` de .brand-mark devuelve font-weight a 400: el «ML» va en Instrument Serif
// normal, que solo existe en 400. Si el cuadro hereda el 600 del enlace, el navegador sintetiza
// la negrita. mockups/ no está en la CI: los valores están copiados aquí.

const root = fileURLToPath(new URL('../../', import.meta.url));
const stylesDir = path.join(root, 'src/styles');
const require = createRequire(import.meta.url);

const mockup = { brandWeight: '600', markWeight: '400' } as const;

// ---------------------------------------------------------------------------------------------
// HTML de Brand renderizado con la API de contenedor de Astro.
// ---------------------------------------------------------------------------------------------

let html = '';

const classesOf = (tag: string): string[] =>
  (tag.match(/\sclass="([^"]*)"/)?.[1] ?? '').split(/\s+/).filter(Boolean);

// Etiqueta de apertura del enlace de la marca, del cuadro «ML» (aria-hidden) y del nombre.
const brandTag = () => html.match(/<a\b[^>]*>/)?.[0] ?? '';
const markTag = () => html.match(/<span\b[^>]*aria-hidden="true"[^>]*>/)?.[0] ?? '';
const nameTags = () =>
  [...html.matchAll(/<span\b[^>]*>/g)].map((match) => match[0]).filter((tag) => tag !== markTag());

// ---------------------------------------------------------------------------------------------
// CSS que genera Tailwind para esas clases, con el global.css del proyecto.
// ---------------------------------------------------------------------------------------------

type Decl = { prop: string; value: string; selector: string; media: string[]; index: number };

// Analizador mínimo: declaraciones con su selector y las @media que las envuelven.
function declarationsOf(css: string): Decl[] {
  const src = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const found: Decl[] = [];
  const stack: { kind: 'rule' | 'media' | 'other'; text: string }[] = [];
  let buffer = '';
  let index = 0;
  const flush = () => {
    const text = buffer.trim();
    buffer = '';
    if (!text) return;
    const colon = text.indexOf(':');
    if (colon === -1) return;
    const rule = [...stack].reverse().find((entry) => entry.kind === 'rule');
    found.push({
      prop: text.slice(0, colon).trim(),
      value: text.slice(colon + 1).trim(),
      selector: rule?.text ?? '',
      media: stack.filter((entry) => entry.kind === 'media').map((entry) => entry.text),
      index: index++,
    });
  };
  for (const ch of src) {
    if (ch === '{') {
      const head = buffer.trim();
      buffer = '';
      const kind = head.startsWith('@media') ? 'media' : head.startsWith('@') ? 'other' : 'rule';
      stack.push({ kind, text: kind === 'media' ? head.slice(6).trim() : head });
    } else if (ch === '}') {
      flush();
      stack.pop();
    } else if (ch === ';') {
      flush();
    } else {
      buffer += ch;
    }
  }
  return found;
}

let compiler: Awaited<ReturnType<typeof compile>>;

beforeAll(async () => {
  const container = await AstroContainer.create();
  html = await container.renderToString(Brand);
  compiler = await compile(readFileSync(path.join(stylesDir, 'global.css'), 'utf8'), {
    base: stylesDir,
    loadStylesheet: async (id: string, base: string) => {
      const file =
        id.startsWith('.') || id.startsWith('/')
          ? path.resolve(base, id)
          : require.resolve(id === 'tailwindcss' ? 'tailwindcss/index.css' : id);
      return { path: file, base: path.dirname(file), content: await readFile(file, 'utf8') };
    },
  });
});

const escapeClass = (candidate: string) =>
  candidate.replace(/[^\w-]/g, (ch) => `\\${ch === ' ' ? '20 ' : ch}`);

// Variables del tema (:root, :host) para resolver var(--x).
function themeOf(decls: Decl[]): Map<string, string> {
  const theme = new Map<string, string>();
  for (const decl of decls) {
    if (decl.prop.startsWith('--') && /(^|,)\s*:(root|host)\b/.test(decl.selector))
      theme.set(decl.prop, decl.value);
  }
  return theme;
}

function resolve(value: string, theme: Map<string, string>, depth = 0): string {
  if (depth > 5) return value;
  const replaced = value.replace(
    /var\(\s*(--[\w-]+)\s*(?:,\s*([^()]*))?\)/g,
    (whole, name: string, fallback: string | undefined) =>
      theme.get(name) ?? fallback?.trim() ?? whole,
  );
  return replaced === value ? value : resolve(replaced, theme, depth + 1);
}

// Peso que fija el atajo `font`: el número o palabra clave de peso que lleve, o 400 si no lleva.
function weightOfShorthand(value: string): string {
  const keyword = value.match(/(^|\s)(bold|bolder|lighter)(\s|$)/)?.[2];
  if (keyword === 'bold') return '700';
  if (keyword) return keyword;
  const numeric = value
    .replace(/\d*\.?\d+(px|rem|em|%)?\/\S+/g, ' ')
    .split(/\s+/)
    .find((part) => /^[1-9]00$/.test(part));
  return numeric ?? '400';
}

const normalizeWeight = (value: string) =>
  value.trim() === 'normal' ? '400' : value.trim() === 'bold' ? '700' : value.trim();

// Entorno en el que se evalúan las @media: ancho del viewport en px (1rem = 16px) y si se cumplen
// las preferencias del usuario (prefers-*, hover…). El peso tiene que salir igual con y sin ellas.
type Env = { width: number; preferences: boolean };

const toPx = (value: string, unit: string) => Number(value) * (unit === 'px' ? 1 : 16);

const compare = (left: number, op: string, right: number) =>
  op === '<'
    ? left < right
    : op === '<='
      ? left <= right
      : op === '>'
        ? left > right
        : left >= right;

// Una condición entre paréntesis o una palabra de tipo de medio.
function featureMatches(feature: string, env: Env): boolean {
  const text = feature.trim();
  if (/^(all|screen)$/i.test(text)) return true;
  if (/^print$/i.test(text)) return false;
  const minMax = text.match(/^\(\s*(min|max)-width\s*:\s*([\d.]+)(rem|em|px)\s*\)$/);
  if (minMax)
    return minMax[1] === 'min'
      ? env.width >= toPx(minMax[2], minMax[3])
      : env.width <= toPx(minMax[2], minMax[3]);
  const range = text.match(/^\(\s*width\s*(<=|>=|<|>)\s*([\d.]+)(rem|em|px)\s*\)$/);
  if (range) return compare(env.width, range[1], toPx(range[2], range[3]));
  const between = text.match(
    /^\(\s*([\d.]+)(rem|em|px)\s*(<=|<)\s*width\s*(<=|<)\s*([\d.]+)(rem|em|px)\s*\)$/,
  );
  if (between)
    return (
      compare(toPx(between[1], between[2]), between[3], env.width) &&
      compare(env.width, between[4], toPx(between[5], between[6]))
    );
  // prefers-reduced-motion, prefers-color-scheme, hover, pointer…
  return env.preferences;
}

// @media con listas («,» = o), «and» y «not». Basta para lo que genera Tailwind.
function mediaMatches(query: string, env: Env): boolean {
  return query.split(',').some((part) => {
    let text = part.trim();
    let negate = false;
    if (/^not\s/i.test(text)) {
      negate = true;
      text = text.replace(/^not\s+/i, '').replace(/^all\s+and\s+/i, '');
    }
    const result = text
      .split(/\s+and\s+/i)
      .every((feature) => featureMatches(feature.replace(/^only\s+/i, ''), env));
    return negate ? !result : result;
  });
}

// Peso propio de un elemento con esas clases: la última declaración de font-weight (o del atajo
// font) que le aplica en ese entorno, teniendo en cuenta todas las @media (max-mobile:, tablet:,
// xl:…), no solo el corte de 42rem. Devuelve undefined si el elemento no fija peso y lo hereda.
function ownWeight(classes: string[], env: Env): string | undefined {
  const decls = declarationsOf(compiler.build(classes));
  const theme = themeOf(decls);
  const selectors = new Set(classes.map((name) => `.${escapeClass(name)}`));
  const applies = (decl: Decl) =>
    selectors.has(decl.selector.trim()) && decl.media.every((media) => mediaMatches(media, env));
  const last = decls
    .filter((decl) => (decl.prop === 'font-weight' || decl.prop === 'font') && applies(decl))
    .sort((a, b) => a.index - b.index)
    .at(-1);
  if (!last) return undefined;
  const value = resolve(last.value, theme);
  return last.prop === 'font' ? weightOfShorthand(value) : normalizeWeight(value);
}

// Reglas de peso que generan esas clases con un selector que no es la clase sola: variantes de
// hijos (*:, [&>span]:, [&_span]:), de estado (hover:, group-hover:…) o arbitrarias. ownWeight no
// las evalúa, así que no puede haber ninguna: el peso de la marca solo sale de utilidades simples.
function weightRulesWithVariants(classes: string[]): string[] {
  const decls = declarationsOf(compiler.build(classes));
  const selectors = classes.map((name) => `.${escapeClass(name)}`);
  return decls
    .filter((decl) => decl.prop === 'font-weight' || decl.prop === 'font')
    .filter((decl) => {
      const selector = decl.selector.trim();
      return selectors.some((own) => selector.includes(own)) && !selectors.includes(selector);
    })
    .map((decl) => `${decl.selector} { ${decl.prop}: ${decl.value} }`);
}

// Peso calculado: el propio o, si no lo fija, el del enlace de la marca (herencia).
const computedWeight = (classes: string[], env: Env) =>
  ownWeight(classes, env) ?? ownWeight(classesOf(brandTag()), env) ?? '400';

// 1440 y 390 px son los anchos de la especificación; 800 px cae entre los cortes de 42rem y 52rem
// y 320 px por debajo del de 22rem del mockup. En todos, .brand pesa 600 y .brand-mark 400.
const widths = [
  { name: 'at 1440 px', width: 1440 },
  { name: 'at 800 px (between 42rem and 52rem)', width: 800 },
  { name: 'at 390 px (max-mobile)', width: 390 },
  { name: 'at 320 px (below 22rem)', width: 320 },
] as const;

const envsAt = (width: number): Env[] => [
  { width, preferences: false },
  { width, preferences: true },
];

describe('Brand markup', () => {
  it('renders the brand link with the «ML» mark and the name', () => {
    expect(brandTag()).not.toBe('');
    expect(markTag()).not.toBe('');
    expect(nameTags()).toHaveLength(1);
  });
});

describe('Brand font weight like the mockup', () => {
  for (const width of widths) {
    describe(width.name, () => {
      it('keeps the brand link at 600 (.brand of the mockup)', () => {
        for (const env of envsAt(width.width))
          expect(ownWeight(classesOf(brandTag()), env), JSON.stringify(env)).toBe(
            mockup.brandWeight,
          );
      });

      it('keeps the name at 600, inherited from the brand link', () => {
        for (const env of envsAt(width.width))
          expect(computedWeight(classesOf(nameTags()[0] ?? ''), env), JSON.stringify(env)).toBe(
            mockup.brandWeight,
          );
      });

      it('sets its own weight on the «ML» mark instead of inheriting 600 from the link', () => {
        // Sin peso propio, el cuadro hereda el 600 de .brand y Chrome sintetiza la negrita.
        for (const env of envsAt(width.width))
          expect(ownWeight(classesOf(markTag()), env), JSON.stringify(env)).toBe(mockup.markWeight);
      });

      it('renders the «ML» mark at weight 400, the only weight of Instrument Serif', () => {
        for (const env of envsAt(width.width))
          expect(computedWeight(classesOf(markTag()), env), JSON.stringify(env)).toBe(
            mockup.markWeight,
          );
      });
    });
  }

  it('sets no weight through child, state or arbitrary variants (*:, [&>span]:, hover:…)', () => {
    // Un `*:font-semibold` o `[&>span]:font-semibold` en el enlace gana al `font-normal` del
    // cuadro y vuelve a la negrita sintética; un `hover:font-bold` engorda el «ML» al pasar.
    for (const tag of [brandTag(), markTag(), ...nameTags()])
      expect(weightRulesWithVariants(classesOf(tag)), tag).toEqual([]);
  });

  it('the media analysis sees every breakpoint, not only max-mobile (self-check)', () => {
    // Comprueba el propio analizador con clases que el componente no debe usar.
    const at = (width: number) => ({ width, preferences: false });
    expect(ownWeight(['font-normal', 'xl:font-bold'], at(1440))).toBe('700');
    expect(ownWeight(['font-normal', 'tablet:font-bold'], at(1440))).toBe('700');
    expect(ownWeight(['font-normal', 'max-tablet:font-bold'], at(390))).toBe('700');
    expect(ownWeight(['font-normal', 'max-tablet:font-bold'], at(1440))).toBe('400');
    expect(ownWeight(['font-normal', 'mobile:font-bold'], at(390))).toBe('400');
    expect(ownWeight(['font-normal', 'motion-safe:font-bold'], at(1440))).toBe('400');
    expect(
      ownWeight(['font-normal', 'motion-safe:font-bold'], { width: 1440, preferences: true }),
    ).toBe('700');
    expect(ownWeight(['font-[400]'], at(390))).toBe('400');
    expect(ownWeight(['[font:1.12rem/1_var(--font-serif)]'], at(390))).toBe('400');
    expect(weightRulesWithVariants(['*:font-semibold'])).toHaveLength(1);
    expect(weightRulesWithVariants(['[&>span]:font-semibold'])).toHaveLength(1);
    expect(weightRulesWithVariants(['hover:font-bold'])).toHaveLength(1);
    expect(weightRulesWithVariants(['font-normal', 'max-mobile:font-normal'])).toEqual([]);
  });

  it('Instrument Serif is only declared at weight 400 (a bold mark would be synthetic)', () => {
    const css = readFileSync(path.join(stylesDir, 'global.css'), 'utf8');
    const faces = [...css.matchAll(/@font-face\s*{([^}]*)}/g)].map((match) => match[1]);
    const serif = faces.filter((face) => /font-family:\s*['"]?Instrument Serif/.test(face));
    expect(serif).toHaveLength(2);
    expect(serif.map((face) => face.match(/font-weight:\s*([^;]+);/)?.[1]?.trim())).toEqual([
      '400',
      '400',
    ]);
  });
});
