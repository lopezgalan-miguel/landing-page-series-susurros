import { experimental_AstroContainer as AstroContainer } from 'astro/container';
import { beforeAll, describe, expect, it } from 'vitest';
import Brand from '../../src/components/Brand.astro';
import { ui } from '../../src/lib/ui';

// Nombre accesible del enlace de la marca frente a su texto visible (WCAG 2.5.3, «Label in Name»).
// axe (regla label-content-name-mismatch, seria) exige que el nombre accesible contenga el texto
// que se ve. El cuadro «ML» lleva aria-hidden, pero se ve en pantalla: cuenta como texto visible.
// Con aria-label="Mic Llorente, inicio" el texto visible «ML Mic Llorente» no está dentro del
// nombre y axe lo marca en la cabecera y en el pie. El mockup tiene el mismo fallo.
//
// Además, axe une los nodos de texto sin añadir espacios entre elementos: si el HTML no deja un
// espacio entre el cuadro y el nombre, el texto visible es «MLMic Llorente».
//
// Estas pruebas reproducen la comprobación de axe sobre el HTML que genera Brand. La e2e de
// tests/e2e/skeleton.spec.ts ejecuta axe de verdad en el navegador.

// ---------------------------------------------------------------------------------------------
// Árbol mínimo del HTML de un componente: elementos con atributos y nodos de texto.
// ---------------------------------------------------------------------------------------------

type TextNode = { kind: 'text'; text: string };
type ElementNode = {
  kind: 'element';
  tag: string;
  attrs: Record<string, string>;
  children: TreeNode[];
};
type TreeNode = TextNode | ElementNode;

const voidTags = new Set(['br', 'img', 'input', 'meta', 'link', 'hr', 'source', 'wbr']);

const decode = (text: string) =>
  text
    .replace(/&#(\d+);/g, (_, code: string) => String.fromCodePoint(Number(code)))
    .replace(/&#x([\da-f]+);/gi, (_, code: string) => String.fromCodePoint(parseInt(code, 16)))
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&');

function parse(html: string): ElementNode {
  const rootNode: ElementNode = { kind: 'element', tag: '#root', attrs: {}, children: [] };
  const stack: ElementNode[] = [rootNode];
  const token = /<!--[\s\S]*?-->|<\/([\w-]+)\s*>|<([\w-]+)((?:[^>"']|"[^"]*"|'[^']*')*)>|([^<]+)/g;
  for (const match of html.matchAll(token)) {
    const [whole, closing, opening, rawAttrs, text] = match;
    const parent = stack[stack.length - 1];
    if (whole.startsWith('<!--')) continue;
    if (text !== undefined) {
      parent.children.push({ kind: 'text', text: decode(text) });
    } else if (closing) {
      const index = stack.map((node) => node.tag).lastIndexOf(closing.toLowerCase());
      if (index > 0) stack.length = index;
    } else if (opening) {
      const attrs: Record<string, string> = {};
      for (const attr of (rawAttrs ?? '').matchAll(
        /([^\s=/"']+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g,
      )) {
        attrs[attr[1].toLowerCase()] = decode(attr[2] ?? attr[3] ?? attr[4] ?? '');
      }
      const node: ElementNode = {
        kind: 'element',
        tag: opening.toLowerCase(),
        attrs,
        children: [],
      };
      parent.children.push(node);
      if (!voidTags.has(node.tag) && !/\/\s*$/.test(rawAttrs ?? '')) stack.push(node);
    }
  }
  return rootNode;
}

const elementsOf = (node: ElementNode): ElementNode[] =>
  node.children.flatMap((child) => (child.kind === 'element' ? [child, ...elementsOf(child)] : []));

const classesOf = (node: ElementNode) => (node.attrs.class ?? '').split(/\s+/).filter(Boolean);

// Oculto para todos (no se ve ni se lee): atributo hidden, display:none o visibility:hidden, ya
// sea en línea o con las utilidades de Tailwind sin variante.
const isHiddenForEveryone = (node: ElementNode) =>
  'hidden' in node.attrs ||
  /(^|;)\s*(display\s*:\s*none|visibility\s*:\s*hidden)/i.test(node.attrs.style ?? '') ||
  classesOf(node).some((name) => name === 'hidden' || name === 'invisible');

// Solo para lectores de pantalla: se lee pero no se ve (sr-only de Tailwind).
const isVisuallyHidden = (node: ElementNode) => classesOf(node).includes('sr-only');

const isAriaHidden = (node: ElementNode) => node.attrs['aria-hidden'] === 'true';

// Texto que se ve en pantalla, como lo calcula axe (visibleVirtual): incluye lo que lleva
// aria-hidden (se ve aunque no se lea) y une los nodos de texto tal cual, sin añadir espacios
// entre elementos; solo <br> cuenta como espacio. <span>ML</span><span>Mic Llorente</span> es
// «MLMic Llorente» aunque en pantalla los separe un hueco del flex.
function visibleTextOf(node: ElementNode): string {
  return node.children
    .map((child) => {
      if (child.kind === 'text') return child.text;
      if (child.tag === 'br') return ' ';
      if (isHiddenForEveryone(child) || isVisuallyHidden(child)) return '';
      return visibleTextOf(child);
    })
    .join('');
}

// Texto del contenido para el nombre accesible: sin lo que lleva aria-hidden ni lo oculto.
function contentNameOf(node: ElementNode): string {
  return node.children
    .map((child) => {
      if (child.kind === 'text') return child.text;
      if (child.tag === 'br') return ' ';
      if (isHiddenForEveryone(child) || isAriaHidden(child)) return '';
      if (child.attrs['aria-label']?.trim()) return child.attrs['aria-label'];
      return contentNameOf(child);
    })
    .join('');
}

// Nombre accesible de un enlace (cálculo simplificado de accname): aria-labelledby, aria-label
// y, si no hay ninguno, el contenido.
function accessibleNameOf(link: ElementNode, all: ElementNode[]): string {
  const labelledBy = link.attrs['aria-labelledby']?.trim();
  if (labelledBy) {
    return labelledBy
      .split(/\s+/)
      .map((id) => all.find((node) => node.attrs.id === id))
      .map((node) => (node ? contentNameOf(node) : ''))
      .join(' ');
  }
  const label = link.attrs['aria-label'];
  if (label?.trim()) return label;
  return contentNameOf(link);
}

// Palabras normalizadas como en axe (curateTokens): NFKD, minúsculas, sin paréntesis, sin
// signos de puntuación ni símbolos. Así «Mic Llorente, inicio» da [mic, llorente, inicio].
const tokensOf = (text: string): string[] =>
  text
    .normalize('NFKD')
    .toLowerCase()
    .replace(/\([^()]*\)/g, ' ')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .split(/\s+/)
    .filter(Boolean);

type Check = { visible: string[]; name: string[] };

function checkLink(html: string): Check {
  const tree = parse(html);
  const all = elementsOf(tree);
  const links = all.filter((node) => node.tag === 'a');
  expect(links, 'Brand tiene que generar un único enlace').toHaveLength(1);
  const [link] = links;
  return { visible: tokensOf(visibleTextOf(link)), name: tokensOf(accessibleNameOf(link, all)) };
}

// Regla de axe (isLabelContainedInName): las palabras del texto visible aparecen seguidas y en
// el mismo orden dentro del nombre accesible.
const nameContainsVisibleText = ({ visible, name }: Check) =>
  visible.length > 0 &&
  name.length >= visible.length &&
  name.some((_, start) => visible.every((word, offset) => name[start + offset] === word));

// Técnica G208 de WCAG: el nombre accesible empieza por el texto visible.
const nameStartsWithVisibleText = ({ visible, name }: Check) =>
  visible.length > 0 && visible.every((word, offset) => name[offset] === word);

// ---------------------------------------------------------------------------------------------
// El comprobador distingue el fallo del mockup de las marcas correctas.
// ---------------------------------------------------------------------------------------------

describe('label-in-name checker (self-test)', () => {
  const mark = '<span class="grid" aria-hidden="true">ML</span>';

  it('flags the reference markup: «Mic Llorente, inicio» lacks the visible «ML»', () => {
    const check = checkLink(
      `<a href="/" aria-label="Mic Llorente, inicio">${mark} <span>Mic Llorente</span></a>`,
    );
    expect(check).toEqual({
      visible: ['ml', 'mic', 'llorente'],
      name: ['mic', 'llorente', 'inicio'],
    });
    expect(nameContainsVisibleText(check)).toBe(false);
    expect(nameStartsWithVisibleText(check)).toBe(false);
  });

  it('flags adjacent spans with no whitespace: axe reads them as one word «mlmic»', () => {
    // Aunque la etiqueta ya incluya «ML», el texto visible es «MLMic Llorente».
    const check = checkLink(
      `<a href="/" aria-label="ML Mic Llorente, inicio">${mark}<span>Mic Llorente</span></a>`,
    );
    expect(check).toEqual({
      visible: ['mlmic', 'llorente'],
      name: ['ml', 'mic', 'llorente', 'inicio'],
    });
    expect(nameContainsVisibleText(check)).toBe(false);
  });

  it('flags a name that only differs in word order from the visible text', () => {
    const check = checkLink(
      `<a href="/" aria-label="Mic Llorente ML, inicio">${mark} <span>Mic Llorente</span></a>`,
    );
    expect(nameContainsVisibleText(check)).toBe(false);
  });

  it('flags a name with the visible words separated by other words', () => {
    const check = checkLink(
      `<a href="/" aria-label="ML, inicio de Mic Llorente">${mark} <span>Mic Llorente</span></a>`,
    );
    expect(nameContainsVisibleText(check)).toBe(false);
  });

  it('counts aria-hidden text as visible but not as part of the content name', () => {
    const check = checkLink(`<a href="/">${mark} <span>Mic Llorente</span></a>`);
    expect(check).toEqual({ visible: ['ml', 'mic', 'llorente'], name: ['mic', 'llorente'] });
    expect(nameContainsVisibleText(check)).toBe(false);
  });

  it('accepts an aria-label that contains the visible text, ignoring case and punctuation', () => {
    const check = checkLink(
      `<a href="/" aria-label="ML · Mic Llorente, inicio">${mark}\n  <span class="uppercase">Mic Llorente</span></a>`,
    );
    expect(check).toEqual({
      visible: ['ml', 'mic', 'llorente'],
      name: ['ml', 'mic', 'llorente', 'inicio'],
    });
    expect(nameContainsVisibleText(check)).toBe(true);
    expect(nameStartsWithVisibleText(check)).toBe(true);
  });

  it('accepts the visible text in the middle of the name, but it does not start with it', () => {
    const check = checkLink(
      `<a href="/" aria-label="Inicio: ML Mic Llorente">${mark} <span>Mic Llorente</span></a>`,
    );
    expect(nameContainsVisibleText(check)).toBe(true);
    expect(nameStartsWithVisibleText(check)).toBe(false);
  });

  it('accepts a content name with screen-reader-only text after the visible text', () => {
    const check = checkLink(
      `<a href="/"><span>ML</span> <span>Mic Llorente</span><span class="sr-only">, inicio</span></a>`,
    );
    expect(check).toEqual({
      visible: ['ml', 'mic', 'llorente'],
      name: ['ml', 'mic', 'llorente', 'inicio'],
    });
    expect(nameContainsVisibleText(check)).toBe(true);
  });

  it('ignores text hidden for everyone in both the visible text and the name', () => {
    const check = checkLink(
      `<a href="/" aria-label="Mic Llorente"><span hidden>ML</span><span>Mic Llorente</span></a>`,
    );
    expect(check).toEqual({ visible: ['mic', 'llorente'], name: ['mic', 'llorente'] });
    expect(nameContainsVisibleText(check)).toBe(true);
  });

  it('rejects an empty name or an empty visible text', () => {
    expect(nameContainsVisibleText({ visible: ['ml', 'mic', 'llorente'], name: [] })).toBe(false);
    expect(nameContainsVisibleText({ visible: [], name: ['mic', 'llorente'] })).toBe(false);
    expect(nameStartsWithVisibleText({ visible: [], name: ['mic', 'llorente'] })).toBe(false);
  });
});

// ---------------------------------------------------------------------------------------------
// La marca real, con los textos de ui.json.
// ---------------------------------------------------------------------------------------------

describe('Brand accessible name (WCAG 2.5.3 Label in Name, axe label-content-name-mismatch)', () => {
  let html = '';
  let check: Check;

  beforeAll(async () => {
    const container = await AstroContainer.create();
    html = await container.renderToString(Brand);
    check = checkLink(html);
  });

  it('shows the initials and the author name as separate words, in this order', () => {
    // El arreglo no puede quitar el cuadro «ML» ni el nombre del diseño, y entre los dos tiene
    // que haber un espacio en el HTML: sin él, axe lee «MLMic».
    expect(check.visible).toEqual(tokensOf(`${ui.brand.initials} ${ui.brand.name}`));
  });

  it('has a non-empty accessible name that includes the author name', () => {
    expect(check.name.length).toBeGreaterThan(0);
    expect(
      nameContainsVisibleText({ visible: tokensOf(ui.brand.name), name: check.name }),
      check.name.join(' '),
    ).toBe(true);
  });

  it('has an accessible name that contains the whole visible text', () => {
    expect(
      nameContainsVisibleText(check),
      `nombre accesible «${check.name.join(' ')}» sin el texto visible «${check.visible.join(' ')}»`,
    ).toBe(true);
  });

  it('has an accessible name that starts with the visible text (WCAG technique G208)', () => {
    expect(
      nameStartsWithVisibleText(check),
      `«${check.name.join(' ')}» / «${check.visible.join(' ')}»`,
    ).toBe(true);
  });

  it('takes the accessible name from ui.json (brand.label), not from text in the component', () => {
    // Ningún texto fuera de src/content/: el nombre que se lee es el de ui.json, palabra por
    // palabra, aunque el componente lo ponga con aria-label, aria-labelledby o texto sr-only.
    expect(check.name).toEqual(tokensOf(ui.brand.label));
  });

  it('keeps the destination of the mockup label («inicio») right after the visible text', () => {
    // El mockup dice adónde lleva el enlace («Mic Llorente, inicio»). El arreglo antepone el texto
    // visible; no quita el destino ni lo traduce (lo que oye el visitante va en castellano).
    expect(check.name.slice(0, check.visible.length)).toEqual(check.visible);
    expect(check.name.slice(check.visible.length)).toContain('inicio');
  });

  it('keeps the link pointing to the home page', () => {
    const link = elementsOf(parse(html)).find((node) => node.tag === 'a');
    expect(link?.attrs.href).toBe('/');
  });
});
