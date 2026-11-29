import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { compile } from 'tailwindcss';
import { beforeAll, describe, expect, it } from 'vitest';

// Pruebas del tema de Tailwind, las @font-face y la base de src/styles/global.css (ADR-016).
// mockups/ no está en la CI: los valores del mockup (:root, @font-face y base de
// mockups/src/landing.template.html) están copiados aquí.

const root = fileURLToPath(new URL('../../', import.meta.url));
const stylesDir = path.join(root, 'src/styles');
const globalCssPath = path.join(stylesDir, 'global.css');
const fontsDir = path.join(root, 'src/assets/fonts');
const require = createRequire(import.meta.url);

// Tokens de :root del mockup, con el nombre del token en el tema de Tailwind.
const colors = {
  paper: '#f3e9e1',
  muted: '#c1aeaa',
  rose: '#ed9d99',
  wine: '#8d2d39',
  ink: '#100c0d',
  line: '#e5c3bd30',
} as const;
const fonts = {
  serif: '"Instrument Serif", Georgia, serif',
  sans: '"DM Sans", system-ui, sans-serif',
} as const;
const gutter = 'clamp(1.25rem, 5.75vw, 6.5rem)';
const container = '75rem';
const header = { base: '5.125rem', below52: '4.5rem', below42: '4.25rem' } as const;
const ease = 'cubic-bezier(.19, 1, .22, 1)';

// Tipografías del mockup (mockups/src/assets/), con el SHA-256 de cada archivo original.
const fontFiles = [
  {
    file: 'instrument-regular.woff2',
    family: 'Instrument Serif',
    style: 'normal',
    weight: '400',
    sha256: '60c06664b5a95c7de6cc3e00d1f9034d78bd1e40b564016b241674449a067d4d',
  },
  {
    file: 'instrument-italic.woff2',
    family: 'Instrument Serif',
    style: 'italic',
    weight: '400',
    sha256: '6ee678c33f388dd7ba59700ebea635deb98821baafd817b09891f7927177f702',
  },
  {
    file: 'dm-sans.woff2',
    family: 'DM Sans',
    style: 'normal',
    weight: '400 600',
    sha256: '468d56b6b25b05b70190b6c233d773f6f1770e8579827ce022a57f03fa8002fb',
  },
] as const;

// ---------------------------------------------------------------------------------------------
// Analizador mínimo de CSS: reglas, at-rules y declaraciones, con anidamiento.
// ---------------------------------------------------------------------------------------------

type Decl = { type: 'decl'; prop: string; value: string };
type Rule = { type: 'rule'; selector: string; children: CssNode[] };
type AtRule = { type: 'atrule'; name: string; params: string; children: CssNode[] | null };
type CssNode = Decl | Rule | AtRule;

type Context = { media: string[]; selector: string | null; layers: string[] };
type Found = Decl & Context & { index: number };

function stripComments(css: string): string {
  return css.replace(/\/\*[\s\S]*?\*\//g, '');
}

function parseCss(input: string): CssNode[] {
  const src = stripComments(input);
  let i = 0;

  function statement(text: string): CssNode | null {
    const trimmed = text.trim();
    if (!trimmed) return null;
    if (trimmed.startsWith('@')) {
      const match = /^@([\w-]+)\s*([\s\S]*)$/.exec(trimmed);
      return {
        type: 'atrule',
        name: match?.[1] ?? '',
        params: match?.[2]?.trim() ?? '',
        children: null,
      };
    }
    const colon = trimmed.indexOf(':');
    if (colon === -1) return null;
    return {
      type: 'decl',
      prop: trimmed.slice(0, colon).trim().toLowerCase(),
      value: trimmed.slice(colon + 1).trim(),
    };
  }

  function block(): CssNode[] {
    const nodes: CssNode[] = [];
    let buffer = '';
    let parens = 0;
    const flush = () => {
      const node = statement(buffer);
      if (node) nodes.push(node);
      buffer = '';
    };
    while (i < src.length) {
      const ch = src.charAt(i);
      if (ch === '"' || ch === "'") {
        const end = src.indexOf(ch, i + 1);
        const stop = end === -1 ? src.length : end + 1;
        buffer += src.slice(i, stop);
        i = stop;
        continue;
      }
      if (ch === '(') parens++;
      if (ch === ')') parens = Math.max(0, parens - 1);
      if (parens === 0 && ch === '{') {
        i++;
        const head = buffer.trim();
        buffer = '';
        const children = block();
        if (head.startsWith('@')) {
          const match = /^@([\w-]+)\s*([\s\S]*)$/.exec(head);
          nodes.push({
            type: 'atrule',
            name: match?.[1] ?? '',
            params: match?.[2]?.trim() ?? '',
            children,
          });
        } else {
          nodes.push({ type: 'rule', selector: head, children });
        }
        continue;
      }
      if (parens === 0 && ch === '}') {
        i++;
        flush();
        return nodes;
      }
      if (parens === 0 && ch === ';') {
        i++;
        flush();
        continue;
      }
      buffer += ch;
      i++;
    }
    flush();
    return nodes;
  }

  return block();
}

type Visitor = (node: CssNode, context: Context) => void;

function walk(
  nodes: CssNode[],
  visit: Visitor,
  context: Context = { media: [], selector: null, layers: [] },
) {
  for (const node of nodes) {
    visit(node, context);
    if (node.type === 'rule') {
      walk(node.children, visit, { ...context, selector: node.selector });
    } else if (node.type === 'atrule' && node.children) {
      const next: Context = { ...context };
      if (node.name === 'media') next.media = [...context.media, node.params];
      if (node.name === 'layer') next.layers = [...context.layers, node.params];
      walk(node.children, visit, next);
    }
  }
}

function declarations(nodes: CssNode[]): Found[] {
  const found: Found[] = [];
  walk(nodes, (node, context) => {
    if (node.type === 'decl') found.push({ ...node, ...context, index: found.length });
  });
  return found;
}

function atRules(nodes: CssNode[], name?: string): (AtRule & Context)[] {
  const found: (AtRule & Context)[] = [];
  walk(nodes, (node, context) => {
    if (node.type === 'atrule' && (name === undefined || node.name === name)) {
      found.push({ ...context, ...node });
    }
  });
  return found;
}

function rules(nodes: CssNode[]): (Rule & Context)[] {
  const found: (Rule & Context)[] = [];
  walk(nodes, (node, context) => {
    if (node.type === 'rule') found.push({ ...context, ...node });
  });
  return found;
}

const selectorList = (selector: string | null) =>
  (selector ?? '').split(',').map((part) => part.trim().replace(/\s+/g, ' '));

const matchesSelector = (selector: string | null, accepted: readonly string[]) =>
  selectorList(selector).some((part) => accepted.includes(part));

// Normaliza un valor CSS para comparar sin depender de espacios, comillas, mayúsculas o del cero
// inicial (`0.19` y `.19` son el mismo número).
function normalize(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/'/g, '"')
    .replace(/\s+/g, ' ')
    .replace(/\s*([(),/])\s*/g, '$1')
    .replace(/(^|[^\d.])0+\.(\d)/g, '$1.$2');
}

// ---------------------------------------------------------------------------------------------
// Compilación de global.css con el compilador de Tailwind instalado.
// ---------------------------------------------------------------------------------------------

type Compiled = { css: string; ast: CssNode[]; theme: Map<string, string> };

let compiler: Awaited<ReturnType<typeof compile>>;
// Sin el preflight de Tailwind, para que la base que se comprueba sea solo la de global.css.
let compilerWithoutPreflight: Awaited<ReturnType<typeof compile>>;
let source = '';
let sourceAst: CssNode[] = [];

async function load(withPreflight: boolean) {
  return compile(source, {
    base: stylesDir,
    loadStylesheet: async (id: string, base: string) => {
      const file =
        id.startsWith('.') || id.startsWith('/')
          ? path.resolve(base, id)
          : require.resolve(id === 'tailwindcss' ? 'tailwindcss/index.css' : id);
      const isPreflight = file.endsWith(`${path.sep}preflight.css`) && file.includes('tailwindcss');
      const content = !withPreflight && isPreflight ? '' : await readFile(file, 'utf8');
      return { path: file, base: path.dirname(file), content };
    },
  });
}

// Orden de la cascada: las capas en el orden que declara Tailwind y, después, lo que no está en
// ninguna capa, que gana a todas. Dentro de la misma capa gana lo que va después.
const layerOrder = ['theme', 'base', 'components', 'utilities'];
function layerRank(decl: Context) {
  const layer = decl.layers[0];
  if (layer === undefined) return layerOrder.length + 1;
  const rank = layerOrder.indexOf(layer.trim());
  return rank === -1 ? layerOrder.length : rank;
}
function byCascade(a: Found, b: Found) {
  return layerRank(a) - layerRank(b) || a.index - b.index;
}
const winsOver = (a: Found, b: Found) => byCascade(a, b) > 0;

function themeOf(ast: CssNode[]): Map<string, string> {
  const theme = new Map<string, string>();
  const found = declarations(ast).filter(
    (decl) =>
      decl.prop.startsWith('--') &&
      decl.media.length === 0 &&
      matchesSelector(decl.selector, [':root']),
  );
  for (const decl of found.sort(byCascade)) theme.set(decl.prop, decl.value);
  // Valor inicial de las propiedades registradas con @property (por ejemplo, las --tw-* que usan
  // las utilidades cuando la base se escribe con @apply).
  for (const property of atRules(ast, 'property')) {
    const initial = (property.children ?? []).find(
      (child): child is Decl => child.type === 'decl' && child.prop === 'initial-value',
    );
    if (initial && !theme.has(property.params)) theme.set(property.params, initial.value);
  }
  return theme;
}

function build(candidates: string[], withPreflight = true): Compiled {
  const css = (withPreflight ? compiler : compilerWithoutPreflight).build(candidates);
  const ast = parseCss(css);
  return { css, ast, theme: themeOf(ast) };
}

// Sustituye cada var(--x) por su valor en el tema compilado o, si no está, por su valor de reserva.
function resolve(value: string, theme: Map<string, string>, depth = 0): string {
  if (depth > 5) return value;
  const replaced = value.replace(
    /var\(\s*(--[\w-]+)\s*(?:,\s*([^()]*))?\)/g,
    (whole, name: string, fallback: string | undefined) => {
      return theme.get(name) ?? fallback?.trim() ?? whole;
    },
  );
  return replaced === value ? value : resolve(replaced, theme, depth + 1);
}

function escapeClass(candidate: string) {
  return candidate.replace(/[:/[\]().]/g, (ch) => `\\${ch}`);
}

// Valor de una propiedad de la utilidad generada por Tailwind para `candidate`.
function utility(candidate: string, prop: string) {
  const compiled = build([candidate]);
  const decl = declarations(compiled.ast).find(
    (d) => d.prop === prop && d.selector === `.${escapeClass(candidate)}` && d.media.length === 0,
  );
  return {
    raw: decl?.value,
    resolved: decl ? normalize(resolve(decl.value, compiled.theme)) : undefined,
  };
}

// Declaraciones de la base (sin preflight) para un selector, fuera de cualquier @media.
function baseDecls(accepted: readonly string[], prop: string, compiled: Compiled) {
  return declarations(compiled.ast).filter(
    (d) => d.prop === prop && d.media.length === 0 && matchesSelector(d.selector, accepted),
  );
}

// Valor que gana en la cascada (capa y orden) entre varias propiedades de los selectores dados.
function lastBaseValue(accepted: readonly string[], props: readonly string[], compiled: Compiled) {
  const found = props.flatMap((prop) => baseDecls(accepted, prop, compiled));
  found.sort(byCascade);
  const last = found.at(-1);
  return last
    ? { prop: last.prop, value: normalize(resolve(last.value, compiled.theme)) }
    : undefined;
}

// Condición de @media «hasta X» en cualquiera de las sintaxis válidas.
function isMaxWidth(params: string, size: string) {
  const p = params.replace(/\s+/g, '').toLowerCase();
  return [`(max-width:${size})`, `(width<=${size})`, `(width<${size})`].some((form) =>
    p.includes(form),
  );
}

beforeAll(async () => {
  source = readFileSync(globalCssPath, 'utf8');
  sourceAst = parseCss(source);
  compiler = await load(true);
  compilerWithoutPreflight = await load(false);
});

// ---------------------------------------------------------------------------------------------

describe('global.css', () => {
  describe('Tailwind import', () => {
    it('imports Tailwind CSS exactly once', () => {
      const imports = atRules(sourceAst, 'import').map((rule) => normalize(rule.params));
      expect(imports.filter((params) => params === '"tailwindcss"')).toHaveLength(1);
    });

    it('produces the Tailwind layers and preflight when compiled', () => {
      const { css } = build([]);
      expect(css).toContain('@layer theme, base, components, utilities;');
      // Regla del preflight: confirma que se importa Tailwind completo y no solo el tema.
      expect(css).toMatch(/box-sizing:\s*border-box/);
    });

    it('declares the tokens in a @theme block', () => {
      expect(atRules(sourceAst, 'theme').length).toBeGreaterThanOrEqual(1);
    });
  });

  describe('theme colors', () => {
    it.each(Object.entries(colors))('bg-%s uses %s', (name, value) => {
      expect(utility(`bg-${name}`, 'background-color').resolved).toBe(normalize(value));
    });

    it.each(Object.entries(colors))('text-%s uses %s', (name, value) => {
      expect(utility(`text-${name}`, 'color').resolved).toBe(normalize(value));
    });

    it('keeps the alpha channel of line (#e5c3bd30), not the opaque color', () => {
      const { resolved } = utility('border-line', 'border-color');
      expect(resolved).toBe('#e5c3bd30');
      expect(resolved).not.toBe('#e5c3bd');
    });
  });

  describe('theme fonts', () => {
    it.each(Object.entries(fonts))('font-%s uses %s', (name, value) => {
      expect(utility(`font-${name}`, 'font-family').resolved).toBe(normalize(value));
    });

    it('uses the sans family as the default font family of the page', () => {
      const compiled = build(['font-sans']);
      const fallback = compiled.theme.get('--default-font-family');
      expect(fallback && normalize(resolve(fallback, compiled.theme))).toBe(normalize(fonts.sans));
    });
  });

  describe('theme sizes', () => {
    it('px-gutter uses the gutter of the mockup', () => {
      expect(utility('px-gutter', 'padding-inline').resolved).toBe(normalize(gutter));
    });

    it('mx-gutter uses the same gutter', () => {
      expect(utility('mx-gutter', 'margin-inline').resolved).toBe(normalize(gutter));
    });

    it('max-w-container uses 75rem', () => {
      expect(utility('max-w-container', 'max-width').resolved).toBe(container);
    });

    it('min-h-header and h-header use 5.125rem by default', () => {
      expect(utility('min-h-header', 'min-height').resolved).toBe(header.base);
      expect(utility('h-header', 'height').resolved).toBe(header.base);
    });

    it('ease-ease uses the curve of the mockup', () => {
      expect(utility('ease-ease', 'transition-timing-function').resolved).toBe(normalize(ease));
    });
  });

  describe('header height at the breakpoints', () => {
    // La utilidad tiene que leer una variable: con valores fijos (@theme inline) los cambios de
    // altura en los cortes no llegarían a la cabecera.
    const headerVar = () => {
      const { raw } = utility('min-h-header', 'min-height');
      const match = /^var\((--[\w-]+)\)$/.exec(raw ?? '');
      return match?.[1];
    };

    const overrides = () => {
      const name = headerVar();
      const compiled = build(['min-h-header'], false);
      return declarations(compiled.ast).filter(
        (d) => d.prop === name && matchesSelector(d.selector, [':root', 'html']),
      );
    };

    it('min-h-header reads the header height from a CSS variable', () => {
      expect(headerVar() ?? '').toMatch(/^--[\w-]*header$/);
    });

    it('sets the header to 4.5rem up to 52rem', () => {
      const below52 = overrides().filter(
        (d) =>
          d.media.some((m) => isMaxWidth(m, '52rem')) &&
          !d.media.some((m) => isMaxWidth(m, '42rem')),
      );
      expect(below52.map((d) => normalize(d.value))).toEqual([header.below52]);
    });

    it('sets the header to 4.25rem up to 42rem', () => {
      const below42 = overrides().filter((d) => d.media.some((m) => isMaxWidth(m, '42rem')));
      expect(below42.map((d) => normalize(d.value))).toEqual([header.below42]);
    });

    it('declares the 42rem value after the 52rem one, so it wins below 42rem', () => {
      const found = overrides();
      const at52 = found.find(
        (d) =>
          d.media.some((m) => isMaxWidth(m, '52rem')) &&
          !d.media.some((m) => isMaxWidth(m, '42rem')),
      );
      const at42 = found.find((d) => d.media.some((m) => isMaxWidth(m, '42rem')));
      expect(at52).toBeDefined();
      expect(at42).toBeDefined();
      expect((at42?.index ?? -1) > (at52?.index ?? Infinity)).toBe(true);
    });

    it('does not change the header height outside those two breakpoints', () => {
      const found = overrides();
      const unconditional = found
        .filter((d) => d.media.length === 0)
        .map((d) => normalize(d.value));
      expect(unconditional).toEqual([header.base]);
      const values = new Set(found.map((d) => normalize(d.value)));
      expect([...values].sort()).toEqual([header.below42, header.below52, header.base].sort());
    });

    it('only overrides the header inside the 52rem and 42rem max-width media queries', () => {
      const found = overrides();
      // Sin cambios, la prueba no comprobaría nada.
      expect(found.some((d) => d.media.length > 0)).toBe(true);
      const elsewhere = found.filter(
        (d) =>
          d.media.length > 0 &&
          !d.media.every((m) => isMaxWidth(m, '52rem') || isMaxWidth(m, '42rem')),
      );
      expect(elsewhere.map((d) => d.media)).toEqual([]);
    });

    it('lets the 42rem value win in the cascade over the 52rem one', () => {
      const found = overrides();
      const at52 = found.filter(
        (d) =>
          d.media.some((m) => isMaxWidth(m, '52rem')) &&
          !d.media.some((m) => isMaxWidth(m, '42rem')),
      );
      const at42 = found.filter((d) => d.media.some((m) => isMaxWidth(m, '42rem')));
      expect(at52.length * at42.length).toBeGreaterThan(0);
      for (const narrow of at42) {
        for (const wide of at52) expect(winsOver(narrow, wide)).toBe(true);
      }
    });
  });

  describe('breakpoints', () => {
    const breakpointName = (size: string) => {
      const decl = atRules(sourceAst, 'theme')
        .flatMap((theme) => theme.children ?? [])
        .find(
          (node): node is Decl =>
            node.type === 'decl' &&
            node.prop.startsWith('--breakpoint-') &&
            normalize(node.value) === size,
        );
      return decl?.prop.slice('--breakpoint-'.length);
    };

    it.each(['52rem', '42rem'])('the theme has a breakpoint at %s', (size) => {
      expect(breakpointName(size) ?? '').toMatch(/^[\w-]+$/);
    });

    it.each(['52rem', '42rem'])(
      'the max- variant of the %s breakpoint targets widths below it',
      (size) => {
        const name = breakpointName(size);
        const candidate = `max-${name}:hidden`;
        const compiled = build([candidate]);
        const rule = rules(compiled.ast).find((r) => r.selector === `.${escapeClass(candidate)}`);
        expect(rule?.media.map((m) => m.replace(/\s+/g, ''))).toEqual([`(width<${size})`]);
      },
    );
  });

  describe('no plain copies of the mockup variables', () => {
    it.each([
      'paper',
      'muted',
      'rose',
      'wine',
      'ink',
      'line',
      'serif',
      'sans',
      'gutter',
      'container',
      'header',
      'ease',
    ])('does not declare the mockup variable --%s outside the theme', (name) => {
      const plain = declarations(sourceAst).filter((d) => d.prop === `--${name}`);
      expect(plain).toEqual([]);
    });
  });
});

describe('@font-face', () => {
  const faces = () =>
    atRules(sourceAst, 'font-face').map((face) => {
      const decls = new Map<string, string>();
      for (const child of face.children ?? []) {
        if (child.type === 'decl') decls.set(child.prop, child.value);
      }
      return decls;
    });

  const urlsOf = (src: string) =>
    [...src.matchAll(/url\(\s*(['"]?)([^'")]+)\1\s*\)/g)].map((match) => match[2] ?? '');

  const resolveFontUrl = (url: string) =>
    url.startsWith('/') ? path.join(root, url) : path.resolve(stylesDir, url);

  const unquote = (value: string) => normalize(value).replace(/"/g, '');

  const faceFor = (file: string) =>
    faces().find((decls) =>
      urlsOf(decls.get('src') ?? '').some((url) => path.basename(url) === file),
    );

  it('declares exactly three @font-face rules', () => {
    expect(faces()).toHaveLength(3);
  });

  it('keeps the three @font-face rules in the compiled CSS', () => {
    const compiled = build([]);
    expect(atRules(compiled.ast, 'font-face')).toHaveLength(3);
  });

  it.each(fontFiles)('$file: family $family, style $style, weight $weight', (font) => {
    const face = faceFor(font.file);
    expect(face).toBeDefined();
    expect(unquote(face?.get('font-family') ?? '')).toBe(unquote(font.family));
    expect(normalize(face?.get('font-style') ?? '')).toBe(font.style);
    expect(normalize(face?.get('font-weight') ?? '')).toBe(font.weight);
  });

  it.each(fontFiles)('$file uses font-display swap', (font) => {
    expect(normalize(faceFor(font.file)?.get('font-display') ?? '')).toBe('swap');
  });

  it.each(fontFiles)('$file has a single WOFF2 source in src/assets/fonts/', (font) => {
    const src = faceFor(font.file)?.get('src') ?? '';
    const urls = urlsOf(src);
    expect(urls).toHaveLength(1);
    expect(resolveFontUrl(urls[0] ?? '')).toBe(path.join(fontsDir, font.file));
    expect(normalize(src)).toMatch(/format\("?woff2"?\)$/);
    expect(src).not.toMatch(/mockups/);
  });

  it('every @font-face source points to an existing file', () => {
    expect(faces().length).toBeGreaterThan(0);
    for (const face of faces()) {
      for (const url of urlsOf(face.get('src') ?? '')) {
        expect(existsSync(resolveFontUrl(url)), url).toBe(true);
      }
    }
  });

  it('uses the same family names as the theme fonts', () => {
    const families = new Set(faces().map((face) => unquote(face.get('font-family') ?? '')));
    expect([...families].sort()).toEqual(['dm sans', 'instrument serif']);
    // La primera familia de font-sans y font-serif es la de una @font-face.
    for (const value of Object.values(fonts)) {
      expect(families).toContain(unquote(value.split(',')[0] ?? ''));
    }
  });
});

describe('font files', () => {
  it.each(fontFiles)('$file exists in src/assets/fonts/', (font) => {
    expect(existsSync(path.join(fontsDir, font.file))).toBe(true);
  });

  it.each(fontFiles)('$file is a WOFF2 file', (font) => {
    const file = path.join(fontsDir, font.file);
    const signature = existsSync(file) ? readFileSync(file).subarray(0, 4).toString('latin1') : '';
    expect(signature).toBe('wOF2');
  });

  it.each(fontFiles)('$file is the file of the mockup', (font) => {
    const file = path.join(fontsDir, font.file);
    const hash = existsSync(file)
      ? createHash('sha256').update(readFileSync(file)).digest('hex')
      : '';
    expect(hash).toBe(font.sha256);
  });
});

describe('no external URLs', () => {
  const external = /^(?:[a-z][a-z\d+.-]*:)?\/\//i;

  it('has no url() to another domain', () => {
    const urls = [...stripComments(source).matchAll(/url\(\s*(['"]?)([^'")]+)\1\s*\)/g)].map(
      (match) => match[2] ?? '',
    );
    expect(urls.filter((url) => external.test(url.trim()))).toEqual([]);
  });

  it('only imports Tailwind CSS', () => {
    const imports = atRules(sourceAst, 'import').map((rule) => normalize(rule.params));
    expect(imports).toEqual(['"tailwindcss"']);
  });

  it('does not mention http(s) addresses or font services outside comments', () => {
    const code = stripComments(source);
    expect(code).not.toMatch(/https?:/i);
    expect(code).not.toMatch(/fonts\.(googleapis|gstatic)\.com|use\.typekit|fonts\.bunny/i);
  });

  it('has no external url() in the compiled CSS', () => {
    const { css } = build([]);
    const urls = [...css.matchAll(/url\(\s*(['"]?)([^'")]+)\1\s*\)/g)].map(
      (match) => match[2] ?? '',
    );
    expect(urls.filter((url) => external.test(url.trim()))).toEqual([]);
  });
});

describe('base', () => {
  let compiled: Compiled;
  beforeAll(() => {
    compiled = build([], false);
  });

  it('sets color-scheme dark on the root', () => {
    expect(lastBaseValue([':root', 'html'], ['color-scheme'], compiled)?.value).toBe('dark');
  });

  it('paints the html background with ink', () => {
    expect(
      lastBaseValue(['html', ':root'], ['background', 'background-color'], compiled)?.value,
    ).toBe(colors.ink);
  });

  describe('body', () => {
    // Acepta el atajo `font: 1rem/1.6 <familia>` o las propiedades por separado.
    // Gana lo último en la cascada: `font` después de `line-height` pisa el interlineado.
    const bodyFont = () => {
      const part = (longhand: string, group: 1 | 2 | 3) => {
        const winner = lastBaseValue(['body'], ['font', longhand], compiled);
        if (winner?.prop !== 'font') return winner?.value;
        // Sin `/interlineado`, el atajo lo restablece a `normal`.
        const parsed = /^(?:.*\s)?([\d.]+[a-z%]*)(?:\/([\d.]+))?\s(.+)$/.exec(winner.value);
        return parsed && (parsed[group] ?? 'normal');
      };
      return {
        size: part('font-size', 1),
        lineHeight: part('line-height', 2),
        family: part('font-family', 3),
      };
    };

    it('uses 1rem as font size', () => {
      expect(bodyFont().size).toBe('1rem');
    });

    it('uses 1.6 as line height', () => {
      expect(bodyFont().lineHeight).toBe('1.6');
    });

    it('uses the sans family', () => {
      expect(bodyFont().family).toBe(normalize(fonts.sans));
    });

    it('uses paper as text color', () => {
      expect(lastBaseValue(['body'], ['color'], compiled)?.value).toBe(colors.paper);
    });
  });

  it('styles ::selection like the mockup', () => {
    const selection = ['::selection', '*::selection'];
    expect(lastBaseValue(selection, ['background', 'background-color'], compiled)?.value).toBe(
      '#8e3543',
    );
    expect(['#fff', '#ffffff', 'white']).toContain(
      lastBaseValue(selection, ['color'], compiled)?.value,
    );
  });

  describe(':focus-visible', () => {
    const focus = [':focus-visible', '*:focus-visible'];

    it('draws a 2px solid rose outline', () => {
      const shorthand = lastBaseValue(focus, ['outline'], compiled)?.value;
      const parts = shorthand?.split(' ') ?? [];
      const width =
        lastBaseValue(focus, ['outline-width'], compiled)?.value ??
        parts.find((p) => /^\d/.test(p));
      const style =
        lastBaseValue(focus, ['outline-style'], compiled)?.value ??
        parts.find((p) => p === 'solid');
      const color =
        lastBaseValue(focus, ['outline-color'], compiled)?.value ??
        parts.find((p) => p.startsWith('#'));
      expect({ width, style, color }).toEqual({ width: '2px', style: 'solid', color: colors.rose });
    });

    it('offsets the outline by 5px', () => {
      expect(lastBaseValue(focus, ['outline-offset'], compiled)?.value).toBe('5px');
    });
  });

  describe('scroll behavior', () => {
    const scroll = () =>
      declarations(compiled.ast).filter(
        (d) => d.prop === 'scroll-behavior' && matchesSelector(d.selector, ['html', ':root']),
      );
    const motion = (d: Found, preference: 'reduce' | 'no-preference') =>
      d.media.some((m) => {
        const query = m.replace(/\s+/g, '').toLowerCase();
        return !query.startsWith('not') && query.includes(`(prefers-reduced-motion:${preference})`);
      });

    it('scrolls smoothly on html', () => {
      expect(scroll().some((d) => normalize(d.value) === 'smooth')).toBe(true);
    });

    it('does not scroll smoothly when the visitor prefers reduced motion', () => {
      const found = scroll();
      const always = found.filter((d) => normalize(d.value) === 'smooth' && d.media.length === 0);
      const smoothReduce = found.filter(
        (d) => normalize(d.value) === 'smooth' && motion(d, 'reduce'),
      );
      const autoReduce = found.filter((d) => normalize(d.value) === 'auto' && motion(d, 'reduce'));
      expect(smoothReduce).toEqual([]);
      if (always.length > 0) {
        // Suave siempre: hace falta un `auto` con movimiento reducido declarado después.
        expect(autoReduce.some((auto) => always.every((smooth) => winsOver(auto, smooth)))).toBe(
          true,
        );
      } else {
        // Suave solo sin preferencia de movimiento reducido.
        expect(
          found.some((d) => normalize(d.value) === 'smooth' && motion(d, 'no-preference')),
        ).toBe(true);
      }
    });
  });
});

describe('no component styles', () => {
  const allowedAtRules = [
    'import',
    'theme',
    'font-face',
    'layer',
    'media',
    'variant',
    'custom-variant',
    'source',
    'apply',
  ];
  const componentTags = [
    'header',
    'footer',
    'nav',
    'main',
    'section',
    'article',
    'aside',
    'button',
    'form',
    'figure',
    'dialog',
  ];

  it('only uses the at-rules of Tailwind, the theme, @font-face and the base', () => {
    const names = atRules(sourceAst).map((rule) => rule.name);
    expect(names.filter((name) => !allowedAtRules.includes(name))).toEqual([]);
  });

  it('only declares the base layer', () => {
    const layers = atRules(sourceAst, 'layer').map((rule) => rule.params.trim());
    expect(layers.filter((name) => name !== 'base')).toEqual([]);
  });

  it('has no class, id or attribute selectors', () => {
    const selectors = rules(sourceAst).map((rule) => rule.selector);
    expect(selectors.filter((selector) => /[.#[]/.test(selector))).toEqual([]);
  });

  it('has no selectors for component elements', () => {
    const offending = rules(sourceAst)
      .flatMap((rule) => selectorList(rule.selector))
      .filter((part) =>
        part.split(/[\s>+~:]+/).some((piece) => componentTags.includes(piece.toLowerCase())),
      );
    expect(offending).toEqual([]);
  });

  it('does not lay out or decorate components from the base', () => {
    // La base del mockup solo da color, tipografía, selección, foco y desplazamiento. La
    // maquetación (rejillas, posiciones, medidas, espaciado) va en clases de utilidad.
    const layout =
      /^(?:display|position|inset|top|right|bottom|left|z-index|float|grid(?:-.*)?|flex(?:-.*)?|gap|row-gap|column-gap|order|justify-.*|align-.*|place-.*|padding(?:-.*)?|width|height|max-width|max-height|min-width|inline-size|block-size|transform|translate|overflow(?:-.*)?|border(?:-.*)?|box-shadow|backdrop-filter|background-image|content)$/;
    const offending = declarations(sourceAst).filter(
      (d) => d.selector !== null && !d.prop.startsWith('--') && layout.test(d.prop),
    );
    expect(offending.map((d) => `${d.selector} { ${d.prop} }`)).toEqual([]);
  });

  it('does not lay out components through @apply in the base', () => {
    const layout =
      /^(?:[\w-]+:)*-?(?:block|inline|inline-block|flex|inline-flex|grid|inline-grid|hidden|contents|fixed|absolute|relative|sticky|static|inset-.*|top-.*|right-.*|bottom-.*|left-.*|z-.*|grid-.*|col-.*|row-.*|flex-.*|gap-.*|justify-.*|items-.*|content-.*|self-.*|place-.*|p[xytrblse]?-.*|w-.*|h-.*|size-.*|max-w-.*|max-h-.*|min-w-.*|min-h-.*|border(?:-.*)?|rounded(?:-.*)?|shadow(?:-.*)?|translate-.*|overflow-.*)$/;
    const applied = atRules(sourceAst, 'apply').flatMap((rule) => rule.params.split(/\s+/));
    expect(applied.filter((name) => layout.test(name))).toEqual([]);
  });

  it('only styles root, body, selection and focus in the base', () => {
    const allowed =
      /^(?:\*|\*::before|\*::after|::before|::after|html|:root|:host|body|\*?::selection|\*?:focus-visible|&)$/;
    const parts = rules(sourceAst).flatMap((rule) => selectorList(rule.selector));
    expect(parts.filter((part) => !allowed.test(part))).toEqual([]);
  });
});
