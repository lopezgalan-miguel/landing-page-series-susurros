import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { experimental_AstroContainer as AstroContainer } from 'astro/container';
import { beforeAll, describe, expect, it } from 'vitest';
import { buildProject, fromRoot, type BuildResult } from './support/project';
import { parseYaml } from './support/yaml';

// Preguntas del libro (docs/specs/003-libro.md, tarea 12 del plan; frontend.md, «Faq»): Faq recibe
// la lista de pregunta y respuesta y pinta cada pregunta como titular h3 con su respuesta, visibles
// sin JavaScript y sin acordeón. El titular de la sección (h2) sale de ui.json (faq.heading). La
// página la coloca entre la ficha y el cierre y no pinta nada (ni titular ni contenedor) si el
// libro tiene faq: []. Las respuestas pasan por la función de cursiva (*…* es <em>, \n es <br>).
//
// Las pruebas compilan el proyecto real (los dos libros con faq: []) y una copia temporal en la que
// uno de los libros tiene dos preguntas.

const BUILD_TIMEOUT = 180_000;

const componentPath = fromRoot('src/components/Faq.astro');
const templatePath = fromRoot('src/pages/[book].astro');
const booksDir = fromRoot('src/content/books');
const uiPath = fromRoot('src/content/ui.json');

const bookIds = ['susurros-de-terror', 'lamentos-de-terror'] as const;
type BookId = (typeof bookIds)[number];

interface RawBook {
  closing: { heading: string };
  faq: { question: string; answer: string }[];
}

const readBook = (id: BookId): RawBook =>
  parseYaml(readFileSync(path.join(booksDir, `${id}.yaml`), 'utf8')) as RawBook;

const readUi = (): { faq?: { heading?: string }; bookDetails: { heading: string } } =>
  JSON.parse(readFileSync(uiPath, 'utf8')) as {
    faq?: { heading?: string };
    bookDetails: { heading: string };
  };

// Titular de la sección según ui.json; falla con un mensaje claro si aún no existe.
const faqHeadingOf = (): string => {
  const heading = readUi().faq?.heading;
  if (typeof heading !== 'string') throw new Error('ui.json no tiene faq.heading');
  return heading;
};

const pageOf = (id: BookId) => `${id}/index.html`;

const decode = (text: string): string =>
  text
    .replace(/&#(\d+);/g, (_m, code: string) => String.fromCodePoint(Number(code)))
    .replace(/&#x([0-9a-f]+);/gi, (_m, code: string) => String.fromCodePoint(parseInt(code, 16)))
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&');

// Las etiquetas de línea (em, span…) se quitan sin espacio, para que «*uno*.» se lea «uno.»; el
// resto de etiquetas, br incluido, separan palabras.
const textOf = (html: string): string =>
  decode(
    html
      .replace(/<!--[\s\S]*?-->/g, '')
      .replace(/<\/?(?:em|i|strong|b|span|a|abbr|cite|q)\b[^>]*>/gi, '')
      .replace(/<[^>]+>/g, ' '),
  )
    .replace(/\s+/g, ' ')
    .trim();

const mainOf = (html: string): string => html.match(/<main\b[^>]*>([\s\S]*?)<\/main>/i)?.[1] ?? '';

interface Heading {
  level: number;
  text: string;
  start: number;
  end: number;
}

const headingsOf = (html: string): Heading[] =>
  [...html.matchAll(/<h([1-6])\b[^>]*>([\s\S]*?)<\/h\1>/gi)].map((match) => ({
    level: Number(match[1]),
    text: textOf(match[2] ?? ''),
    start: match.index,
    end: match.index + match[0].length,
  }));

const plain = (text: string): string => textOf(text.replace(/\*/g, '').replace(/\n/g, ' '));

// Titular h2 del cierre del libro y de la ficha en main.
const closingStart = (main: string, book: RawBook): number =>
  headingsOf(main).find(({ level, text }) => level === 2 && text === plain(book.closing.heading))
    ?.start ?? -1;

const withoutComments = (source: string): string =>
  source
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/(^|[^:'"`])\/\/.*$/gm, '$1');

describe('Faq component source', () => {
  const readComponent = () => {
    expect(existsSync(componentPath), 'no existe src/components/Faq.astro').toBe(true);
    return readFileSync(componentPath, 'utf8');
  };

  it('takes its heading from ui.json through lib/ui and writes no text of its own', () => {
    const source = readComponent();
    expect(source).toMatch(/import\s*\{[^}]*\bui\b[^}]*\}\s*from\s*['"][./]*lib\/ui(\.ts)?['"]/);
    expect(source).toMatch(/ui\.faq\b/);
    const code = withoutComments(source);
    for (const text of ['Preguntas', 'Preguntas frecuentes', 'FAQ', 'Dudas'])
      expect(code, text).not.toContain(text);
    const markup = code
      .replace(/^---[\s\S]*?\n---/, '')
      .replace(/<script\b[\s\S]*?<\/script>/gi, '')
      .replace(/<style\b[\s\S]*?<\/style>/gi, '')
      .replace(/\{[^{}]*\}/g, '{}');
    const literal = [...markup.matchAll(/>([^<>]*)</g)]
      .map((match) => (match[1] ?? '').replace(/\{\}/g, '').trim())
      .filter((text) => /\p{L}/u.test(text));
    expect(literal).toEqual([]);
  });

  it('pasa las respuestas por la función de cursiva (RichText o richTextParts)', () => {
    expect(withoutComments(readComponent())).toMatch(/RichText|richTextParts/);
  });

  it('does not hide the answers: no details, hidden or aria-hidden in its markup', () => {
    const markup = withoutComments(readComponent()).replace(/^---[\s\S]*?\n---/, '');
    expect(markup).not.toMatch(/<details\b|<summary\b/i);
    expect(markup).not.toMatch(/\shidden(\s|=|>)|aria-hidden|aria-expanded/i);
  });
});

// Faq por sí solo, fuera de la página (lo reutiliza la portada en el PR-04 con las preguntas de la
// serie). Recibe una lista: el nombre de la prop es el único campo de su Props. Se importa al
// ejecutar para que la falta del archivo haga fallar estas pruebas y no el archivo entero.
const listPropOf = (source: string): string => {
  const body =
    source.match(/(?:interface\s+Props\b[^{]*|type\s+Props\s*=\s*)\{([\s\S]*?)\n\}/)?.[1] ?? '';
  let flat = body;
  while (/\{[^{}]*\}/.test(flat)) flat = flat.replace(/\{[^{}]*\}/g, '');
  const names = [...flat.matchAll(/^\s*(?:readonly\s+)?([A-Za-z_$][\w$]*)\??\s*:/gm)].map(
    (match) => match[1] ?? '',
  );
  expect(names, 'Props de Faq debe tener un solo campo: la lista de preguntas').toHaveLength(1);
  return names[0] ?? '';
};

const renderFaq = async (items: { question: string; answer: string }[]): Promise<string> => {
  expect(existsSync(componentPath), 'no existe src/components/Faq.astro').toBe(true);
  const prop = listPropOf(readFileSync(componentPath, 'utf8'));
  const modulePath = componentPath;
  const { default: Faq } = (await import(/* @vite-ignore */ modulePath)) as {
    default: Parameters<Awaited<ReturnType<typeof AstroContainer.create>>['renderToString']>[0];
  };
  const container = await AstroContainer.create();
  return container.renderToString(Faq, { props: { [prop]: items } });
};

describe('Faq component rendered alone', () => {
  it('renders nothing at all with an empty list: no heading, no wrapper, no text', async () => {
    const html = await renderFaq([]);
    expect(html.replace(/<!--[\s\S]*?-->/g, '').trim()).toBe('');
  });

  it('renders the ui.json heading as h2 and each question as h3 followed by its answer', async () => {
    const html = await renderFaq([
      { question: 'Segunda en el alfabeto, primera aquí', answer: 'Respuesta *uno*.' },
      { question: 'A la cola', answer: 'Línea uno.\nLínea dos.' },
    ]);
    const headings = headingsOf(html);
    expect(headings.map(({ level, text }) => [level, text])).toEqual([
      [2, faqHeadingOf()],
      [3, 'Segunda en el alfabeto, primera aquí'],
      [3, 'A la cola'],
    ]);
    // Nada entre el titular de la sección y la primera pregunta.
    expect(textOf(html.slice(headings[0]?.end, headings[1]?.start))).toBe('');
    const first = html.slice(headings[1]?.end, headings[2]?.start);
    const second = html.slice(headings[2]?.end);
    expect(textOf(first)).toBe('Respuesta uno.');
    expect(first).toContain('<em>uno</em>');
    expect(textOf(second)).toBe('Línea uno. Línea dos.');
    expect(second).toMatch(/Línea uno\.<br\s*\/?>\s*Línea dos\./);
    expect(html).not.toContain('*');
  });

  it('renders a single question as one h3 with its answer', async () => {
    const html = await renderFaq([{ question: '¿Sola?', answer: 'Sí.' }]);
    const headings = headingsOf(html);
    expect(headings.map(({ level, text }) => [level, text])).toEqual([
      [2, faqHeadingOf()],
      [3, '¿Sola?'],
    ]);
    expect(textOf(html.slice(headings[1]?.end))).toBe('Sí.');
  });

  it('keeps every answer visible: no hiding attributes or utility classes', async () => {
    const html = await renderFaq([
      { question: 'Una', answer: 'Uno.' },
      { question: 'Dos', answer: 'Dos.' },
    ]);
    expect(html).not.toMatch(/<details\b|<summary\b|<button\b/i);
    expect(html).not.toMatch(/\shidden(\s|=|>)|aria-hidden|aria-expanded|\sinert\b/i);
    const classes = [...html.matchAll(/class="([^"]*)"/g)].flatMap((match) =>
      (match[1] ?? '').split(/\s+/),
    );
    for (const name of classes)
      expect(name, 'clase que oculta contenido').not.toMatch(
        /^(?:[\w-]+:)*(?:hidden|sr-only|invisible|collapse|opacity-0|h-0|max-h-0)$/,
      );
    expect(html).not.toMatch(/display:\s*none|visibility:\s*hidden/i);
  });
});

describe('[book].astro places Faq between the details and the closing', () => {
  it('imports Faq and renders it once, after BookDetails and before the closing MediaBlock', () => {
    const source = readFileSync(templatePath, 'utf8');
    expect(source).toMatch(/import\s+Faq\s+from\s+['"]\.\.\/components\/Faq\.astro['"]/);
    const uses = [...source.matchAll(/<Faq\b/g)];
    expect(uses).toHaveLength(1);
    const faq = uses[0]?.index ?? -1;
    expect(faq, 'Faq no va detrás de BookDetails').toBeGreaterThan(source.search(/<BookDetails\b/));
    expect(faq, 'Faq no va delante del cierre').toBeLessThan(source.search(/variant="closing"/));
  });

  // Que no se pinte nada sin preguntas puede decidirlo la página o el propio Faq (frontend.md:
  // «con la lista vacía no pinta nada»): lo prueban el render del componente y las compilaciones,
  // no el texto de la plantilla. Aquí solo se exige que la página le pase las del libro.
  it('passes the questions of the current book to Faq', () => {
    const source = withoutComments(readFileSync(templatePath, 'utf8'));
    const use = source.match(/<Faq\b[^>]*>/)?.[0] ?? '';
    expect(use, 'no se usa <Faq>').not.toBe('');
    expect(use).toMatch(/\{[^}]*\bfaq\b[^}]*\}/);
  });
});

describe('ui.json faq heading', () => {
  it('exists, is plain text and is not the details heading', () => {
    const heading = faqHeadingOf();
    expect(heading.trim()).toBe(heading);
    expect(heading.length).toBeGreaterThan(0);
    expect(heading).not.toBe(readUi().bookDetails.heading);
  });
});

describe('faq in the real build (faq: [] in both books)', () => {
  let result: BuildResult;
  beforeAll(() => {
    result = buildProject({ read: bookIds.map(pageOf) });
  }, BUILD_TIMEOUT);

  it('builds both book pages', () => {
    expect(result.status, result.output).toBe(0);
    for (const id of bookIds) expect(result.files[pageOf(id)], id).toBeDefined();
  });

  it('has faq: [] in both books', () => {
    for (const id of bookIds) expect(readBook(id).faq, id).toEqual([]);
  });

  it.each(bookIds)('%s: has neither the faq heading nor any h3 in main', (id) => {
    const heading = faqHeadingOf();
    const main = mainOf(result.files[pageOf(id)] ?? '');
    expect(main, 'la página no tiene main').not.toBe('');
    const headings = headingsOf(main);
    expect(headings.map(({ text }) => text)).not.toContain(heading);
    expect(headings.filter(({ level }) => level === 3)).toEqual([]);
    expect(textOf(main)).not.toContain(heading);
  });

  it.each(bookIds)('%s: has no faq container and no empty section', (id) => {
    const main = mainOf(result.files[pageOf(id)] ?? '');
    expect(main).not.toMatch(/(?:id|class|aria-labelledby)="[^"]*faq[^"]*"/i);
    for (const match of main.matchAll(/<section\b[^>]*>([\s\S]*?)<\/section>/gi))
      expect(textOf(match[1] ?? ''), 'sección sin texto').not.toBe('');
    // Los h2 de la página: premisa, relatos, ficha y cierre, sin uno más.
    const h2 = headingsOf(main).filter(({ level }) => level === 2);
    const book = readBook(bookIds[bookIds.indexOf(id)] as BookId);
    expect(h2.map(({ text }) => text)).toContain(plain(book.closing.heading));
    expect(h2.map(({ text }) => text)).toContain(readUi().bookDetails.heading);
    // Ficha y cierre, juntos: ningún h2 entre ellos.
    const detailsIndex = h2.findIndex(({ text }) => text === readUi().bookDetails.heading);
    expect(h2[detailsIndex + 1]?.text).toBe(plain(book.closing.heading));
  });
});

describe('faq built from a copy where one book has two questions', () => {
  let result: BuildResult;
  const heading = 'Dudas de la copia';
  // El orden alfabético sería el contrario al del archivo; la segunda lleva & y comillas.
  const questions = [
    {
      question: '¿Zombis o fantasmas?',
      yaml: '"¿Zombis o fantasmas?"',
      answer: 'Ninguno de los dos.',
      answerYaml: '"Ninguno de los dos."',
    },
    {
      question: '¿Hay que leerlos "en orden" & de noche?',
      yaml: '"¿Hay que leerlos \\"en orden\\" & de noche?"',
      answer: 'No. Cada relato es *independiente*.\nPero mejor con luz.',
      answerYaml: '"No. Cada relato es *independiente*.\\nPero mejor con luz."',
    },
  ];

  beforeAll(() => {
    result = buildProject({
      prepare: (dir) => {
        const book = path.join(dir, 'src/content/books/susurros-de-terror.yaml');
        const source = readFileSync(book, 'utf8');
        const faq = [
          'faq:',
          ...questions.flatMap(({ yaml, answerYaml }) => [
            `  - question: ${yaml}`,
            `    answer: ${answerYaml}`,
          ]),
        ].join('\n');
        const changed = source.replace(/^faq: \[\]$/m, faq);
        if (changed === source) throw new Error('El YAML no tiene «faq: []»');
        writeFileSync(book, changed);
        const uiFile = path.join(dir, 'src/content/ui.json');
        const ui = JSON.parse(readFileSync(uiFile, 'utf8')) as Record<string, unknown>;
        ui.faq = { heading };
        writeFileSync(uiFile, JSON.stringify(ui, null, 2));
      },
      read: bookIds.map(pageOf),
    });
  }, BUILD_TIMEOUT);

  const html = () => result.files[pageOf('susurros-de-terror')] ?? '';

  it('builds both book pages', () => {
    expect(result.status, result.output).toBe(0);
    for (const id of bookIds) expect(result.files[pageOf(id)], id).toBeDefined();
  });

  it('paints the section with an h2 heading and each question as an h3 in the file order', () => {
    const headings = headingsOf(mainOf(html()));
    const section = headings.filter(({ text }) => text === heading);
    expect(section).toHaveLength(1);
    expect(section[0]?.level).toBe(2);
    const h3 = headings.filter(({ level }) => level === 3);
    expect(h3.map(({ text }) => text)).toEqual(questions.map(({ question }) => question));
    const sectionStart = section[0]?.start ?? Infinity;
    for (const item of h3) expect(item.start).toBeGreaterThan(sectionStart);
  });

  it('paints each answer after its question and before the next, with italics and line breaks', () => {
    const main = mainOf(html());
    const h3 = headingsOf(main).filter(({ level }) => level === 3);
    const close = closingStart(main, readBook('susurros-de-terror'));
    expect(close).toBeGreaterThan(-1);
    const first = main.slice(h3[0]?.end, h3[1]?.start);
    const second = main.slice(h3[1]?.end, close);
    expect(textOf(first)).toBe('Ninguno de los dos.');
    expect(textOf(second)).toBe('No. Cada relato es independiente. Pero mejor con luz.');
    expect(second).toContain('<em>independiente</em>');
    expect(second).toMatch(/<br\s*\/?>/);
    expect(second).not.toContain('*');
    expect(first).not.toMatch(/<em>|<br/);
    expect(main).not.toContain('\\n');
  });

  it('keeps the answers visible: no details, hidden or collapsed state', () => {
    const main = mainOf(html());
    const start = headingsOf(main).find(({ text }) => text === heading)?.start ?? 0;
    const end = closingStart(main, readBook('susurros-de-terror'));
    const faq = main.slice(start, end);
    expect(faq).toContain(questions[0]?.answer);
    expect(faq).not.toMatch(/<details\b|<summary\b|<button\b/i);
    expect(faq).not.toMatch(/\shidden(\s|=|>)|aria-hidden|aria-expanded|\sinert\b/i);
    const classes = [...faq.matchAll(/class="([^"]*)"/g)].flatMap((match) =>
      (match[1] ?? '').split(/\s+/),
    );
    for (const name of classes)
      expect(name, 'clase que oculta contenido').not.toMatch(
        /^(?:[\w-]+:)*(?:hidden|sr-only|invisible|collapse|opacity-0|h-0|max-h-0)$/,
      );
  });

  it('has the section heading once and nothing between it and the first question', () => {
    const main = mainOf(html());
    const headings = headingsOf(main);
    const index = headings.findIndex(({ text }) => text === heading);
    expect(index, 'no hay titular de preguntas').toBeGreaterThan(-1);
    expect(headings[index + 1]?.level).toBe(3);
    expect(textOf(main.slice(headings[index]?.end, headings[index + 1]?.start))).toBe('');
    expect(textOf(main).split(heading)).toHaveLength(2);
  });

  it('places the section after the details and before the closing', () => {
    const main = mainOf(html());
    const headings = headingsOf(main);
    const details = headings.find(({ text }) => text === readUi().bookDetails.heading);
    const faq = headings.find(({ text }) => text === heading);
    const close = closingStart(main, readBook('susurros-de-terror'));
    expect(details, 'no hay ficha').toBeDefined();
    expect(faq, 'no hay preguntas').toBeDefined();
    expect(faq?.start ?? -1).toBeGreaterThan(main.indexOf('</dl>'));
    expect(faq?.start ?? -1).toBeGreaterThan(details?.end ?? Infinity);
    expect(faq?.start ?? Infinity).toBeLessThan(close);
    // La ficha sigue entera antes de las preguntas.
    expect(main.indexOf('</dl>')).toBeLessThan(faq?.start ?? -1);
    // Ningún h2 entre la ficha y las preguntas, ni entre las preguntas y el cierre.
    const h2 = headings.filter(({ level }) => level === 2).map(({ text }) => text);
    const closeText = plain(readBook('susurros-de-terror').closing.heading);
    expect(h2.slice(h2.indexOf(details?.text ?? '')).slice(0, 3)).toEqual([
      readUi().bookDetails.heading,
      heading,
      closeText,
    ]);
  });

  it('does not skip heading levels in the whole page', () => {
    const levels = headingsOf(mainOf(html())).map(({ level }) => level);
    expect(levels[0]).toBe(1);
    expect(levels.filter((level) => level === 1)).toHaveLength(1);
    levels.forEach((level, index) => {
      if (index > 0)
        expect(level, `salto en el titular ${index}`).toBeLessThanOrEqual(
          (levels[index - 1] ?? 0) + 1,
        );
    });
  });

  it('leaves the other book, without questions, with no section', () => {
    const main = mainOf(result.files[pageOf('lamentos-de-terror')] ?? '');
    expect(main).not.toBe('');
    const headings = headingsOf(main);
    expect(headings.map(({ text }) => text)).not.toContain(heading);
    expect(headings.filter(({ level }) => level === 3)).toEqual([]);
    expect(textOf(main)).not.toContain(questions[0]?.question);
    expect(textOf(main)).not.toContain(questions[0]?.answer);
    expect(main).not.toMatch(/(?:id|class|aria-labelledby)="[^"]*faq[^"]*"/i);
    // Tras la ficha, directamente el cierre.
    const h2 = headings.filter(({ level }) => level === 2).map(({ text }) => text);
    const details = h2.indexOf(readUi().bookDetails.heading);
    expect(details, 'no hay ficha').toBeGreaterThan(-1);
    expect(h2.slice(details + 1)).toEqual([plain(readBook('lamentos-de-terror').closing.heading)]);
  });
});
