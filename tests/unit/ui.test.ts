import { spawnSync } from 'node:child_process';
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, expectTypeOf, it } from 'vitest';
import { ui, uiSchema } from '../../src/lib/ui';

// Textos de interfaz en src/content/ui.json (ADR-017): claves en inglés, valores en castellano,
// sin multidioma y validados con un esquema que hace fallar la compilación.

const root = fileURLToPath(new URL('../../', import.meta.url));
const uiPath = path.join(root, 'src/content/ui.json');

type Entry = Record<string, unknown>;
interface RawUi {
  skipLink: unknown;
  brand: Entry;
  nav: Entry & { items: Entry[] };
  footer: Entry & { legalLinks: Entry[] };
  home: Entry;
  notFound: Entry;
  bookSwitcher: Entry;
  carousel: Entry;
  // Opcionales en el tipo: hasta que existan en ui.json, las pruebas fallan con su mensaje.
  amazon?: Entry;
  bookActions?: Entry;
  // Ficha del libro (PR-03): titular, etiquetas de las filas y nombres visibles de los idiomas.
  bookDetails?: Entry & { labels?: Entry; languages?: Entry };
  // Titular de la sección de preguntas (PR-03).
  faq?: Entry;
}
type Path = (string | number)[];

// Lee el archivo real, sin pasar por el módulo tipado, para comparar los dos.
const readRaw = (): RawUi => JSON.parse(readFileSync(uiPath, 'utf8')) as RawUi;

// Recorre todos los textos y todas las claves del objeto.
const collectStrings = (value: unknown, out: string[] = []): string[] => {
  if (typeof value === 'string') out.push(value);
  else if (Array.isArray(value)) value.forEach((item) => collectStrings(item, out));
  else if (value && typeof value === 'object')
    Object.values(value).forEach((item) => collectStrings(item, out));
  return out;
};
const collectKeys = (value: unknown, out: string[] = []): string[] => {
  if (Array.isArray(value)) value.forEach((item) => collectKeys(item, out));
  else if (value && typeof value === 'object')
    for (const [key, item] of Object.entries(value)) {
      out.push(key);
      collectKeys(item, out);
    }
  return out;
};

// Copia del ui.json real con un solo cambio, indicado por una ruta (con índices para arrays).
// Si falta un nivel intermedio, lo dice: así una sección que aún no existe falla con un mensaje
// claro y no con «Cannot read properties of undefined».
const parentOf = (data: unknown, route: Path): Record<string | number, unknown> => {
  let node = data as Record<string | number, unknown>;
  route.slice(0, -1).forEach((step, index) => {
    const next = node[step];
    if (next === null || typeof next !== 'object')
      throw new Error(`ui.json no tiene ${route.slice(0, index + 1).join('.')}`);
    node = next as Record<string | number, unknown>;
  });
  return node;
};
const without = (route: Path): unknown => {
  const data: unknown = readRaw();
  const node = parentOf(data, route);
  const last = route[route.length - 1];
  if (Array.isArray(node)) node.splice(last as number, 1);
  else Reflect.deleteProperty(node, last);
  return data;
};
const withValue = (route: Path, value: unknown): unknown => {
  const data: unknown = readRaw();
  parentOf(data, route)[route[route.length - 1]] = value;
  return data;
};
const accepts = (data: unknown) => uiSchema.safeParse(data).success;

// Todas las rutas de texto obligatorio.
const textPaths: Path[] = [
  ['skipLink'],
  ['brand', 'name'],
  ['brand', 'initials'],
  ['brand', 'label'],
  ['nav', 'label'],
  ['nav', 'items', 0, 'label'],
  ['nav', 'items', 0, 'href'],
  ['footer', 'legalLinks', 0, 'label'],
  ['footer', 'legalLinks', 1, 'label'],
  ['home', 'title'],
  ['home', 'description'],
  ['home', 'heading'],
  ['home', 'text'],
  ['notFound', 'title'],
  ['notFound', 'description'],
  ['notFound', 'heading'],
  ['notFound', 'text'],
  ['notFound', 'homeLink'],
  ['bookSwitcher', 'label'],
  ['bookSwitcher', 'storyCount'],
  ['carousel', 'previous'],
  ['carousel', 'next'],
  ['amazon', 'label'],
  ['bookActions', 'excerpt'],
  ['bookActions', 'nextBook'],
  ['bookActions', 'previousBook'],
  ['bookDetails', 'heading'],
  ['bookDetails', 'labels', 'genre'],
  ['bookDetails', 'labels', 'stories'],
  ['bookDetails', 'labels', 'pages'],
  ['bookDetails', 'labels', 'language'],
  ['bookDetails', 'labels', 'publicationDate'],
  ['faq', 'heading'],
];
// Nombres visibles de los idiomas por código (bookDetails.languages): un mapa, no un objeto de
// claves fijas, así que quitar uno no lo prueba el bucle de textPaths (un código sin nombre no se
// pinta, frontend.md). Sus valores se prueban aparte.
const languagePaths: Path[] = [['bookDetails', 'languages', 'es']];
// Todos los objetos del archivo, para comprobar que el esquema es estricto en cada nivel.
const objectPaths: Path[] = [
  [],
  ['brand'],
  ['nav'],
  ['nav', 'items', 0],
  ['footer'],
  ['footer', 'legalLinks', 0],
  ['home'],
  ['notFound'],
  ['bookSwitcher'],
  ['carousel'],
  ['amazon'],
  ['bookActions'],
  ['bookDetails'],
  ['bookDetails', 'labels'],
  ['faq'],
];
const name = (route: Path) => (route.length ? route.join('.') : '(raíz)');

describe('ui.json file', () => {
  it('exists in src/content/', () => {
    expect(existsSync(uiPath)).toBe(true);
  });

  it('has exactly the expected keys at every level, in English', () => {
    const raw = readRaw();
    expect(Object.keys(raw).sort()).toEqual(
      [
        'amazon',
        'bookActions',
        'bookDetails',
        'bookSwitcher',
        'brand',
        'carousel',
        'faq',
        'footer',
        'home',
        'nav',
        'notFound',
        'skipLink',
      ].sort(),
    );
    expect(Object.keys(raw.brand).sort()).toEqual(['initials', 'label', 'name']);
    expect(Object.keys(raw.nav).sort()).toEqual(['items', 'label']);
    expect(Object.keys(raw.footer)).toEqual(['legalLinks']);
    expect(Object.keys(raw.home).sort()).toEqual(['description', 'heading', 'text', 'title']);
    expect(Object.keys(raw.notFound).sort()).toEqual([
      'description',
      'heading',
      'homeLink',
      'text',
      'title',
    ]);
    expect(Object.keys(raw.bookSwitcher).sort()).toEqual(['label', 'storyCount']);
    expect(Object.keys(raw.carousel).sort()).toEqual(['next', 'previous']);
    expect(Object.keys(raw.amazon ?? {})).toEqual(['label']);
    expect(Object.keys(raw.bookActions ?? {}).sort()).toEqual([
      'excerpt',
      'nextBook',
      'previousBook',
    ]);
    expect(Object.keys(raw.bookDetails ?? {}).sort()).toEqual(['heading', 'labels', 'languages']);
    // Una etiqueta por fila de la ficha, con el nombre del campo de details en la colección.
    expect(Object.keys(raw.bookDetails?.labels ?? {}).sort()).toEqual([
      'genre',
      'language',
      'pages',
      'publicationDate',
      'stories',
    ]);
    expect(Object.keys(raw.bookDetails?.languages ?? {})).toEqual(['es']);
    expect(Object.keys(raw.faq ?? {})).toEqual(['heading']);
  });

  it('only uses ASCII camelCase keys (no Spanish names, no accents)', () => {
    for (const key of collectKeys(readRaw())) {
      expect(key, key).toMatch(/^[a-z][A-Za-z0-9]*$/);
    }
  });

  it('has no language keys or multilingual structure', () => {
    const forbidden = [
      'es',
      'en',
      'ca',
      'gl',
      'eu',
      'esES',
      'enUS',
      'lang',
      'language',
      'languages',
      'locale',
      'locales',
      'i18n',
      'translations',
    ];
    // Única excepción, documentada en content-model.md: la ficha del libro tiene la etiqueta de la
    // fila del idioma (bookDetails.labels.language) y los nombres visibles de los idiomas por su
    // código (bookDetails.languages: { es: «Español» }). No son textos por idioma de la web, sino
    // el nombre del idioma en que está escrito cada libro.
    const raw = readRaw();
    const details = raw.bookDetails;
    expect(details, 'ui.json no tiene bookDetails').toBeDefined();
    const rest: Record<string, unknown> = { ...raw };
    Reflect.deleteProperty(rest, 'bookDetails');
    const labels = { ...details?.labels };
    Reflect.deleteProperty(labels, 'language');
    const keys = [
      ...collectKeys(rest),
      ...collectKeys({ heading: details?.heading, labels }),
      ...Object.keys(details ?? {}).filter((key) => key !== 'languages'),
    ];
    for (const word of forbidden) expect(keys, word).not.toContain(word);
  });

  it('names the language of every book, by the code that the books collection stores', () => {
    const languages = readRaw().bookDetails?.languages ?? {};
    const booksDir = path.join(root, 'src/content/books');
    const codes = readdirSync(booksDir)
      .filter((file) => file.endsWith('.yaml'))
      .map((file) => readFileSync(path.join(booksDir, file), 'utf8').match(/^ {2}language: (.+)$/m))
      .map((match) => match?.[1]?.trim());
    expect(codes).toEqual(['es', 'es']);
    for (const code of codes) expect(languages, String(code)).toHaveProperty(String(code));
    // Solo los idiomas que usa algún libro: sin nombres de reserva.
    expect(Object.keys(languages)).toEqual([...new Set(codes)]);
  });

  it('has only non-empty trimmed strings as values (no numbers, nulls or blanks)', () => {
    const strings = collectStrings(readRaw());
    // Recuento exacto en el PR-01: cada PR que añada textos amplía textPaths.
    expect(strings.length).toBe(textPaths.length + languagePaths.length);
    for (const text of strings) {
      expect(text.trim(), JSON.stringify(text)).toBe(text);
      expect(text.length).toBeGreaterThan(0);
    }
  });

  it('has Spanish texts, not English placeholders', () => {
    const english =
      /\b(lorem|ipsum|todo|tbd|fixme|placeholder|page|not found|home|welcome|skip|main navigation|privacy|legal notice|go back)\b/i;
    for (const text of collectStrings(readRaw())) expect(text, text).not.toMatch(english);
  });

  it('has the Spanish brand texts from the mockup', () => {
    const brand = readRaw().brand;
    expect(Object.keys(brand).sort()).toEqual(['initials', 'label', 'name']);
    expect(brand.name).toBe('Mic Llorente');
    expect(brand.initials).toBe('ML');
    // El «Mic Llorente, inicio» del mockup no contiene el texto visible («ML Mic Llorente») y
    // axe lo marca (WCAG 2.5.3). Su redacción la comprueba brand-accessible-name.test.ts.
    expect(typeof brand.label).toBe('string');
    expect(brand.label).toContain('Mic Llorente');
  });

  it('has the skip link and main navigation label in Spanish', () => {
    const raw = readRaw();
    expect(raw.skipLink).toBe('Saltar al contenido');
    expect(raw.nav.label).toBe('Navegación principal');
  });

  it('has a navigation with exactly one entry: Inicio pointing to /', () => {
    expect(readRaw().nav.items).toEqual([{ label: 'Inicio', href: '/' }]);
  });

  it('has no navigation entries for pages that do not exist yet', () => {
    const text = JSON.stringify(readRaw().nav);
    for (const word of ['Libros', 'Relatos', 'Web del autor', 'micllorente.com', '#']) {
      expect(text).not.toContain(word);
    }
  });

  // Selector de libro del PR-03 (content-model.md, clave bookSwitcher): la etiqueta accesible y la
  // plantilla del recuento salen del mockup (.story-tabs aria-label y «10 relatos»).
  it('has the book switcher label and story count template from the mockup', () => {
    const raw = readRaw();
    expect(raw.bookSwitcher).toEqual({ label: 'Elige un libro', storyCount: '{count} relatos' });
    // La etiqueta del selector no es la de la navegación principal: son dos navegaciones
    // distintas en la misma página y cada una necesita su propio nombre.
    expect(raw.bookSwitcher.label).not.toBe(raw.nav.label);
  });

  // Flechas del carrusel de relatos del PR-03 (content-model.md, clave carousel): son las
  // etiquetas accesibles (aria-label) de los dos botones de .story-pager del mockup, que solo
  // llevan un icono. Sin ellas, un lector de pantalla anunciaría dos botones sin nombre.
  it('has the carousel arrow labels from the mockup', () => {
    const raw = readRaw();
    expect(raw.carousel).toEqual({ previous: 'Relato anterior', next: 'Relato siguiente' });
    // Dos botones distintos: no pueden llamarse igual.
    expect(raw.carousel.previous).not.toBe(raw.carousel.next);
    // Ni repetir otra etiqueta de la página.
    for (const label of [raw.carousel.previous, raw.carousel.next]) {
      expect(label).not.toBe(raw.nav.label);
      expect(label).not.toBe(raw.bookSwitcher.label);
    }
  });

  // Acciones del cierre del libro del PR-03 (content-model.md, claves amazon y bookActions): el
  // texto del botón de Amazon, el del enlace al fragmento y el comienzo del enlace al otro libro,
  // al que la página añade el título del libro en cursiva. Los valores salen del mockup: «Seguir
  // con *Lamentos de terror*» en el cierre de Susurros (hacia el siguiente de la serie) y «Empezar
  // por *Susurros de terror*» en el de Lamentos (hacia el anterior).
  it('has the Amazon button text and the closing action texts from the mockup', () => {
    const raw = readRaw();
    expect(raw.amazon).toEqual({ label: 'Ver en Amazon' });
    expect(raw.bookActions).toEqual({
      excerpt: 'Leer un fragmento',
      nextBook: 'Seguir con',
      previousBook: 'Empezar por',
    });
  });

  it('keeps the book titles out of the closing action texts (they come from the collection)', () => {
    const raw = readRaw();
    const texts = [raw.amazon?.label, ...Object.values(raw.bookActions ?? {})];
    expect(texts).toHaveLength(4);
    for (const text of texts) {
      expect(typeof text).toBe('string');
      expect(text).not.toMatch(/susurros|lamentos|terror|\*/i);
      // Sin marcas de plantilla: el título se añade detrás, en su propio <em>.
      expect(text).not.toMatch(/[{}]/);
    }
    // Cuatro textos distintos: cada acción se distingue de las demás.
    expect(new Set(texts).size).toBe(4);
    expect(raw.bookActions?.nextBook).not.toBe(raw.bookActions?.previousBook);
  });

  // Ficha del libro del PR-03 (content-model.md, clave bookDetails): el mockup no la tiene y los
  // textos los fija la implementación. El titular de la sección, la etiqueta de cada fila con el
  // nombre del campo de details y el nombre visible del idioma por su código.
  it('has the book details heading, the label of each row and the visible name of Spanish', () => {
    expect(readRaw().bookDetails).toEqual({
      heading: 'Ficha del libro',
      labels: {
        genre: 'Género',
        stories: 'Número de relatos',
        pages: 'Páginas',
        language: 'Idioma',
        publicationDate: 'Fecha de publicación',
      },
      languages: { es: 'Español' },
    });
  });

  it('keeps the book data and the other texts of the page out of the book details texts', () => {
    const raw = readRaw();
    const details = raw.bookDetails;
    const texts = [
      details?.heading,
      ...Object.values(details?.labels ?? {}),
      ...Object.values(details?.languages ?? {}),
    ];
    expect(texts).toHaveLength(7);
    for (const text of texts) {
      expect(typeof text).toBe('string');
      // Ni el dato (el género, un número, una fecha) ni marcas de plantilla o de cursiva.
      expect(text).not.toMatch(/relatos de terror|susurros|lamentos|\d|[{}*:]/i);
    }
    // Siete textos distintos: cada fila se distingue y el titular no repite una etiqueta.
    expect(new Set(texts).size).toBe(7);
    // El titular de la ficha no es el de otra sección ni la etiqueta de otra navegación.
    expect(details?.heading).not.toBe(raw.bookSwitcher.label);
    expect(details?.heading).not.toBe(raw.nav.label);
  });

  it('has the two legal links with text and without any destination', () => {
    const links = readRaw().footer.legalLinks;
    expect(links).toEqual([{ label: 'Aviso legal' }, { label: 'Privacidad' }]);
    for (const link of links) expect(Object.keys(link)).toEqual(['label']);
  });

  it('has the provisional home and the 404 page texts in Spanish', () => {
    const raw = readRaw();
    expect(raw.notFound.homeLink).toMatch(/portada|inicio/i);
    expect(raw.notFound.title).toMatch(/no encontrada|no existe|404/i);
    // La 404 no reutiliza los textos de la portada.
    expect(raw.notFound.title).not.toBe(raw.home.title);
    expect(raw.notFound.description).not.toBe(raw.home.description);
  });

  it('does not contain URLs, domains or image paths', () => {
    const text = JSON.stringify(readRaw());
    expect(text).not.toMatch(/https?:\/\//);
    expect(text).not.toMatch(/example\.com/);
    expect(text).not.toMatch(/\.(png|jpe?g|webp|avif|gif|svg|woff2?)\b/i);
  });
});

describe('uiSchema', () => {
  it('accepts the real ui.json', () => {
    const result = uiSchema.safeParse(readRaw());
    expect(result.error).toBeUndefined();
    expect(result.success).toBe(true);
  });

  it('returns the same data it was given (no key is lost, renamed or added)', () => {
    const result = uiSchema.safeParse(readRaw());
    expect(result.success && result.data).toEqual(readRaw());
  });

  it('validates the shape, not the current texts (other texts are accepted)', () => {
    const data = readRaw();
    data.brand.name = 'Otro autor';
    data.home.heading = 'Otro titular';
    expect(accepts(data)).toBe(true);
    expect(accepts(withValue(['notFound', 'homeLink'], 'Ir a la portada del sitio'))).toBe(true);
    expect(
      accepts(withValue(['footer', 'legalLinks', 1], { label: 'Política de privacidad' })),
    ).toBe(true);
  });

  it('accepts more navigation entries with internal routes (each PR adds its own)', () => {
    const items = [
      { label: 'Inicio', href: '/' },
      { label: 'Susurros de terror', href: '/susurros-de-terror/' },
      { label: 'Relatos', href: '/relatos/' },
    ];
    expect(accepts(withValue(['nav', 'items'], items))).toBe(true);
  });

  describe.each(textPaths.map((route) => [name(route), route] as const))(
    'field %s',
    (_label, route) => {
      it('is rejected when the key is missing', () => {
        expect(accepts(without(route))).toBe(false);
      });

      it('is rejected when the text is empty', () => {
        expect(accepts(withValue(route, ''))).toBe(false);
      });

      it('is rejected when the text is only whitespace', () => {
        expect(accepts(withValue(route, '   '))).toBe(false);
        expect(accepts(withValue(route, '\n\t'))).toBe(false);
      });

      it('is rejected when the value is not a string', () => {
        expect(accepts(withValue(route, 42))).toBe(false);
        expect(accepts(withValue(route, null))).toBe(false);
        expect(accepts(withValue(route, true))).toBe(false);
        expect(accepts(withValue(route, ['texto']))).toBe(false);
        expect(accepts(withValue(route, { label: 'texto' }))).toBe(false);
      });
    },
  );

  it.each([
    'skipLink',
    'brand',
    'nav',
    'footer',
    'home',
    'notFound',
    'bookSwitcher',
    'carousel',
    'amazon',
    'bookActions',
    'bookDetails',
    'faq',
  ])('rejects a missing section %s', (section) => {
    expect(accepts(without([section]))).toBe(false);
  });

  it.each([
    'brand',
    'nav',
    'footer',
    'home',
    'notFound',
    'bookSwitcher',
    'carousel',
    'amazon',
    'bookActions',
    'bookDetails',
    'faq',
  ])('rejects section %s when it is empty, a string or a list', (section) => {
    expect(accepts(withValue([section], {}))).toBe(false);
    expect(accepts(withValue([section], 'texto'))).toBe(false);
    expect(accepts(withValue([section], []))).toBe(false);
  });

  // La plantilla del recuento lleva {count} una sola vez: es donde el selector pone el número de
  // relatos del libro. Sin él, el selector diría «relatos» sin número.
  it.each(['{count} relatos', 'Relatos: {count}', '{count} historias de terror'])(
    'accepts a story count template with exactly one {count}: %s',
    (template) => {
      expect(accepts(withValue(['bookSwitcher', 'storyCount'], template))).toBe(true);
    },
  );

  it.each([
    'relatos',
    '10 relatos',
    '{n} relatos',
    '{ count } relatos',
    '{Count} relatos',
    '{{count}} relatos',
    'count relatos',
    '{count} relatos de {count}',
    '{count}{count}',
  ])('rejects a story count template without exactly one {count}: %s', (template) => {
    expect(accepts(withValue(['bookSwitcher', 'storyCount'], template))).toBe(false);
  });

  // Solo el número no dice qué se cuenta: el selector mostraría «10» bajo el título.
  it.each(['{count}', ' {count} ', '{count} ·', '{count} 10'])(
    'rejects a story count template with no words besides {count}: %j',
    (template) => {
      expect(accepts(withValue(['bookSwitcher', 'storyCount'], template))).toBe(false);
    },
  );

  it('does not accept the story count as a number or a list of forms', () => {
    expect(accepts(withValue(['bookSwitcher', 'storyCount'], 10))).toBe(false);
    expect(
      accepts(
        withValue(['bookSwitcher', 'storyCount'], {
          one: '{count} relato',
          other: '{count} relatos',
        }),
      ),
    ).toBe(false);
  });

  it('accepts other switcher labels (it validates the shape, not the text)', () => {
    expect(accepts(withValue(['bookSwitcher', 'label'], 'Libros de la serie'))).toBe(true);
  });

  it('rejects an unknown key or a missing text in the book switcher', () => {
    expect(accepts(withValue(['bookSwitcher'], { label: 'Elige un libro' }))).toBe(false);
    expect(accepts(withValue(['bookSwitcher'], { storyCount: '{count} relatos' }))).toBe(false);
    expect(
      accepts(
        withValue(['bookSwitcher'], {
          label: 'Elige un libro',
          storyCount: '{count} relatos',
          href: '/susurros-de-terror/',
        }),
      ),
    ).toBe(false);
  });

  // Las dos flechas del carrusel tienen su etiqueta: el esquema exige las dos, por separado.
  it('requires both carousel arrow labels: neither one alone is accepted', () => {
    expect(accepts(withValue(['carousel'], { previous: 'Relato anterior' }))).toBe(false);
    expect(accepts(withValue(['carousel'], { next: 'Relato siguiente' }))).toBe(false);
    expect(
      accepts(withValue(['carousel'], { previous: 'Relato anterior', next: 'Relato siguiente' })),
    ).toBe(true);
  });

  it('accepts other carousel arrow labels (it validates the shape, not the text)', () => {
    expect(
      accepts(withValue(['carousel'], { previous: 'Historia previa', next: 'Historia posterior' })),
    ).toBe(true);
  });

  // Los botones solo muestran un icono: la etiqueta es un texto, no una lista ni un objeto por
  // dirección, y no admite claves que no use la página (el esquema es estricto).
  it('rejects carousel labels that are not plain texts or carry unknown keys', () => {
    expect(
      accepts(
        withValue(['carousel'], {
          previous: { label: 'Relato anterior' },
          next: 'Relato siguiente',
        }),
      ),
    ).toBe(false);
    expect(
      accepts(withValue(['carousel'], { previous: ['Relato anterior'], next: 'Relato siguiente' })),
    ).toBe(false);
    expect(
      accepts(
        withValue(['carousel'], {
          previous: 'Relato anterior',
          next: 'Relato siguiente',
          icon: 'flecha',
        }),
      ),
    ).toBe(false);
    expect(
      accepts(withValue(['carousel'], { prev: 'Relato anterior', next: 'Relato siguiente' })),
    ).toBe(false);
  });

  // El esquema exige los textos del botón de Amazon, del fragmento y de los dos comienzos del enlace
  // al otro libro: ninguno basta solo.
  it('requires the Amazon button text as { label }', () => {
    expect(accepts(withValue(['amazon'], { label: 'Comprar en Amazon' }))).toBe(true);
    expect(accepts(withValue(['amazon'], 'Ver en Amazon'))).toBe(false);
    expect(accepts(withValue(['amazon'], { text: 'Ver en Amazon' }))).toBe(false);
    expect(accepts(withValue(['amazon'], { label: 'Ver en Amazon', aria: 'x' }))).toBe(false);
  });

  it('requires the three closing action texts: no subset is accepted', () => {
    const full = {
      excerpt: 'Leer un fragmento',
      nextBook: 'Seguir con',
      previousBook: 'Empezar por',
    };
    expect(accepts(withValue(['bookActions'], full))).toBe(true);
    for (const key of Object.keys(full)) {
      const partial: Record<string, string> = { ...full };
      Reflect.deleteProperty(partial, key);
      expect(accepts(withValue(['bookActions'], partial)), `sin ${key}`).toBe(false);
    }
    expect(accepts(withValue(['bookActions'], { excerpt: 'Leer un fragmento' }))).toBe(false);
  });

  it('accepts other closing action texts (it validates the shape, not the text)', () => {
    expect(
      accepts(
        withValue(['bookActions'], {
          excerpt: 'Abrir la muestra',
          nextBook: 'Continuar con',
          previousBook: 'Volver a',
        }),
      ),
    ).toBe(true);
  });

  it('rejects closing action texts that are not plain texts, use other keys or add a language', () => {
    const full = {
      excerpt: 'Leer un fragmento',
      nextBook: 'Seguir con',
      previousBook: 'Empezar por',
    };
    expect(accepts(withValue(['bookActions'], { ...full, otherBook: 'Seguir con' }))).toBe(false);
    expect(
      accepts(
        withValue(['bookActions'], {
          excerpt: 'Leer un fragmento',
          otherBook: 'Seguir con',
        }),
      ),
    ).toBe(false);
    expect(accepts(withValue(['bookActions'], { ...full, excerpt: ['Leer un fragmento'] }))).toBe(
      false,
    );
    expect(accepts(withValue(['bookActions'], { ...full, nextBook: { es: 'Seguir con' } }))).toBe(
      false,
    );
    expect(accepts(withValue(['bookActions'], { ...full, previousBook: 7 }))).toBe(false);
  });

  // Ficha del libro: titular, una etiqueta por fila y los nombres de los idiomas por código. Las
  // etiquetas de páginas y fecha son obligatorias aunque hoy falte el dato: la ficha las usa en
  // cuanto el libro lo tenga.
  const fullDetails = {
    heading: 'Ficha del libro',
    labels: {
      genre: 'Género',
      stories: 'Número de relatos',
      pages: 'Páginas',
      language: 'Idioma',
      publicationDate: 'Fecha de publicación',
    },
    languages: { es: 'Español' },
  };

  it('requires the book details heading, labels and languages: no subset is accepted', () => {
    expect(accepts(withValue(['bookDetails'], fullDetails))).toBe(true);
    for (const key of Object.keys(fullDetails)) {
      const partial: Record<string, unknown> = { ...fullDetails };
      Reflect.deleteProperty(partial, key);
      expect(accepts(withValue(['bookDetails'], partial)), `sin ${key}`).toBe(false);
    }
    for (const key of Object.keys(fullDetails.labels)) {
      const labels: Record<string, string> = { ...fullDetails.labels };
      Reflect.deleteProperty(labels, key);
      expect(accepts(withValue(['bookDetails'], { ...fullDetails, labels })), `sin ${key}`).toBe(
        false,
      );
    }
  });

  // Preguntas del libro (PR-03): solo el titular de la sección; las preguntas salen de books.
  it('requires the faq heading as a non-empty text and nothing else in faq', () => {
    expect(accepts(withValue(['faq'], { heading: 'Preguntas frecuentes' }))).toBe(true);
    expect(accepts(withValue(['faq'], { heading: 'Dudas' }))).toBe(true);
    expect(accepts(without(['faq']))).toBe(false);
    expect(accepts(withValue(['faq'], {}))).toBe(false);
    expect(accepts(withValue(['faq'], { heading: '' }))).toBe(false);
    expect(accepts(withValue(['faq'], { heading: '   ' }))).toBe(false);
    expect(accepts(withValue(['faq'], { heading: ['Preguntas'] }))).toBe(false);
    expect(accepts(withValue(['faq'], { heading: { es: 'Preguntas' } }))).toBe(false);
    expect(accepts(withValue(['faq'], { heading: 'Preguntas', questions: [] }))).toBe(false);
    expect(accepts(withValue(['faq'], 'Preguntas frecuentes'))).toBe(false);
  });

  it('has a faq heading in ui.json that differs from the other section headings', () => {
    const heading = readRaw().faq?.heading;
    expect(typeof heading, 'ui.json no tiene faq.heading').toBe('string');
    expect(heading).not.toBe(readRaw().bookDetails?.heading);
  });

  it('accepts other book details texts and more languages (it validates the shape, not the text)', () => {
    expect(
      accepts(
        withValue(['bookDetails'], {
          heading: 'Datos del libro',
          labels: {
            genre: 'Tipo',
            stories: 'Cantidad de relatos',
            pages: 'Extensión',
            language: 'Lengua',
            publicationDate: 'Publicado',
          },
          languages: { es: 'Castellano', en: 'Inglés', ca: 'Catalán' },
        }),
      ),
    ).toBe(true);
  });

  it('rejects labels or languages that are not plain texts, lists or other shapes', () => {
    expect(accepts(withValue(['bookDetails', 'labels'], 'Género'))).toBe(false);
    expect(accepts(withValue(['bookDetails', 'labels'], ['Género', 'Relatos']))).toBe(false);
    expect(accepts(withValue(['bookDetails', 'languages'], 'Español'))).toBe(false);
    expect(accepts(withValue(['bookDetails', 'languages'], ['Español']))).toBe(false);
    expect(accepts(withValue(['bookDetails', 'languages'], [{ es: 'Español' }]))).toBe(false);
    expect(accepts(withValue(['bookDetails', 'languages'], null))).toBe(false);
    expect(accepts(withValue(['bookDetails', 'labels', 'genre'], { es: 'Género' }))).toBe(false);
  });

  describe.each(languagePaths.map((route) => [name(route), route] as const))(
    'language name %s',
    (_label, route) => {
      it('is rejected when the text is empty or only whitespace', () => {
        expect(accepts(withValue(route, ''))).toBe(false);
        expect(accepts(withValue(route, '   '))).toBe(false);
        expect(accepts(withValue(route, '\n\t'))).toBe(false);
      });

      it('is rejected when the value is not a string', () => {
        expect(accepts(withValue(route, 42))).toBe(false);
        expect(accepts(withValue(route, null))).toBe(false);
        expect(accepts(withValue(route, true))).toBe(false);
        expect(accepts(withValue(route, ['Español']))).toBe(false);
        expect(accepts(withValue(route, { label: 'Español' }))).toBe(false);
      });
    },
  );

  // Las claves del mapa son códigos de idioma como el de details.language (es), no nombres.
  it.each(['Español', 'español', 'Spanish language', 'e s', ''])(
    'rejects a language key that is not a language code: %j',
    (key) => {
      expect(accepts(withValue(['bookDetails', 'languages'], { es: 'Español', [key]: 'x' }))).toBe(
        false,
      );
    },
  );

  it('rejects an empty object and non-objects', () => {
    expect(accepts({})).toBe(false);
    expect(accepts(null)).toBe(false);
    expect(accepts(undefined)).toBe(false);
    expect(accepts('texto')).toBe(false);
    expect(accepts([])).toBe(false);
  });

  it('rejects a missing, empty or non-list navigation', () => {
    expect(accepts(without(['nav', 'items']))).toBe(false);
    expect(accepts(withValue(['nav', 'items'], []))).toBe(false);
    expect(accepts(withValue(['nav', 'items'], { label: 'Inicio', href: '/' }))).toBe(false);
    expect(accepts(withValue(['nav', 'items'], ['Inicio']))).toBe(false);
  });

  it('rejects a missing, empty or non-list set of legal links', () => {
    expect(accepts(without(['footer', 'legalLinks']))).toBe(false);
    expect(accepts(withValue(['footer', 'legalLinks'], []))).toBe(false);
    expect(accepts(withValue(['footer', 'legalLinks'], { label: 'Aviso legal' }))).toBe(false);
    expect(accepts(withValue(['footer', 'legalLinks'], ['Aviso legal', 'Privacidad']))).toBe(false);
  });

  it.each([
    ['href', '/aviso-legal/'],
    ['href', ''],
    ['url', '/privacidad/'],
  ])('rejects a legal link with a destination in %s (it only arrives in PR-05)', (key, value) => {
    expect(
      accepts(withValue(['footer', 'legalLinks', 0], { label: 'Aviso legal', [key]: value })),
    ).toBe(false);
  });

  it.each([
    'inicio',
    'aviso-legal/',
    '#inicio',
    'https://otro.dominio/',
    'http://example.com/',
    '//otro.dominio/',
    'mailto:autor@correo.es',
    'javascript:alert(1)',
  ])('rejects a navigation href that is not an internal route: %s', (href) => {
    expect(accepts(withValue(['nav', 'items', 0, 'href'], href))).toBe(false);
  });

  it.each(objectPaths.map((route) => [name(route), route] as const))(
    'rejects an unknown key in %s',
    (_label, route) => {
      expect(accepts(withValue([...route, 'extra'], 'x'))).toBe(false);
      expect(accepts(withValue([...route, 'es'], 'x'))).toBe(false);
    },
  );

  it('rejects unknown top-level keys such as a language key', () => {
    expect(accepts({ ...readRaw(), es: readRaw() })).toBe(false);
    expect(accepts({ ...readRaw(), lang: 'es' })).toBe(false);
  });

  it('rejects a structure keyed by language instead of the flat one', () => {
    expect(accepts({ es: readRaw() })).toBe(false);
    expect(accepts({ es: readRaw(), en: readRaw() })).toBe(false);
  });

  it('rejects texts keyed by language inside a field', () => {
    expect(accepts(withValue(['skipLink'], { es: 'Saltar al contenido' }))).toBe(false);
    expect(accepts(withValue(['brand', 'name'], { es: 'Mic Llorente' }))).toBe(false);
  });
});

describe('ui (typed access)', () => {
  it('exposes exactly the content of ui.json', () => {
    expect(ui).toEqual(readRaw());
  });

  it('gives access to the brand, skip link and navigation texts', () => {
    expect(ui.brand.name).toBe('Mic Llorente');
    expect(ui.brand.initials).toBe('ML');
    // La etiqueta del enlace de la marca tiene que contener el texto visible («ML Mic Llorente»,
    // WCAG 2.5.3): no se fija aquí su redacción, la comprueba brand-accessible-name.test.ts.
    expect(ui.brand.label).toContain(ui.brand.name);
    expect(ui.skipLink).toBe('Saltar al contenido');
    expect(ui.nav.label).toBe('Navegación principal');
    expect(ui.nav.items).toEqual([{ label: 'Inicio', href: '/' }]);
  });

  it('gives access to the book switcher texts', () => {
    expect(ui.bookSwitcher.label).toBe('Elige un libro');
    expect(ui.bookSwitcher.storyCount).toBe('{count} relatos');
  });

  it('gives access to the carousel arrow labels', () => {
    expect(ui.carousel.previous).toBe('Relato anterior');
    expect(ui.carousel.next).toBe('Relato siguiente');
  });

  it('gives access to the Amazon button and closing action texts', () => {
    expect(ui.amazon.label).toBe('Ver en Amazon');
    expect(ui.bookActions.excerpt).toBe('Leer un fragmento');
    expect(ui.bookActions.nextBook).toBe('Seguir con');
    expect(ui.bookActions.previousBook).toBe('Empezar por');
  });

  it('gives access to the book details heading, labels and language names', () => {
    expect(ui.bookDetails.heading).toBe('Ficha del libro');
    expect(ui.bookDetails.labels).toEqual({
      genre: 'Género',
      stories: 'Número de relatos',
      pages: 'Páginas',
      language: 'Idioma',
      publicationDate: 'Fecha de publicación',
    });
    expect(ui.bookDetails.languages).toEqual({ es: 'Español' });
  });

  it('gives access to legal links without href', () => {
    expect(ui.footer.legalLinks.map((link) => link.label)).toEqual(['Aviso legal', 'Privacidad']);
    for (const link of ui.footer.legalLinks) expect(link).not.toHaveProperty('href');
  });

  it('is typed (not any): texts are strings and legal links have no href', () => {
    // Estas aserciones las comprueba `pnpm typecheck`; en Vitest no hacen nada.
    expectTypeOf(ui.brand.name).toEqualTypeOf<string>();
    expectTypeOf(ui.skipLink).toEqualTypeOf<string>();
    expectTypeOf(ui.nav.items[0].href).toEqualTypeOf<string>();
    expectTypeOf(ui.notFound.homeLink).toEqualTypeOf<string>();
    expectTypeOf(ui.bookSwitcher.label).toEqualTypeOf<string>();
    expectTypeOf(ui.bookSwitcher.storyCount).toEqualTypeOf<string>();
    expectTypeOf(ui.carousel.previous).toEqualTypeOf<string>();
    expectTypeOf(ui.carousel.next).toEqualTypeOf<string>();
    expectTypeOf(ui.amazon.label).toEqualTypeOf<string>();
    expectTypeOf(ui.bookActions.excerpt).toEqualTypeOf<string>();
    expectTypeOf(ui.bookActions.nextBook).toEqualTypeOf<string>();
    expectTypeOf(ui.bookActions.previousBook).toEqualTypeOf<string>();
    expectTypeOf(ui.bookDetails.heading).toEqualTypeOf<string>();
    expectTypeOf(ui.bookDetails.labels.genre).toEqualTypeOf<string>();
    expectTypeOf(ui.bookDetails.labels.stories).toEqualTypeOf<string>();
    expectTypeOf(ui.bookDetails.labels.pages).toEqualTypeOf<string>();
    expectTypeOf(ui.bookDetails.labels.language).toEqualTypeOf<string>();
    expectTypeOf(ui.bookDetails.labels.publicationDate).toEqualTypeOf<string>();
    // Un mapa por código: el nombre de un código cualquiera puede no estar.
    expectTypeOf(ui.bookDetails.languages).toExtend<Partial<Record<string, string>>>();
    expectTypeOf(ui.footer.legalLinks[0]).not.toHaveProperty('href');
  });
});

// Compila una copia del proyecto con otro ui.json, para comprobar que el esquema actúa en la
// compilación real y no solo en Vitest. Con el esqueleto, cada compilación tarda alrededor de 1 s.
const buildWith = (data: unknown) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'ui-build-'));
  try {
    for (const entry of readdirSync(root)) {
      if (
        /^astro\.config\./.test(entry) ||
        ['package.json', 'tsconfig.json', 'src', 'public'].includes(entry)
      )
        cpSync(path.join(root, entry), path.join(dir, entry), { recursive: true });
    }
    symlinkSync(path.join(root, 'node_modules'), path.join(dir, 'node_modules'), 'dir');
    mkdirSync(path.join(dir, 'src/content'), { recursive: true });
    writeFileSync(path.join(dir, 'src/content/ui.json'), JSON.stringify(data, null, 2));
    // Sin las variables de Vitest, para que Astro compile como en `pnpm build`.
    const env: NodeJS.ProcessEnv = {
      ...Object.fromEntries(
        Object.entries(process.env).filter(([key]) => !key.startsWith('VITEST')),
      ),
      NODE_ENV: 'production',
      ASTRO_TELEMETRY_DISABLED: '1',
    };
    const result = spawnSync(
      process.execPath,
      [path.join(root, 'node_modules/astro/bin/astro.mjs'), 'build'],
      { cwd: dir, encoding: 'utf8', env },
    );
    return {
      status: result.status,
      output: `${result.stdout}\n${result.stderr}`,
      built: existsSync(path.join(dir, 'dist/index.html')),
    };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
};

describe('build-time validation', () => {
  it('builds with the real ui.json', { timeout: 60_000 }, () => {
    const result = buildWith(readRaw());
    expect(result.status, result.output).toBe(0);
    expect(result.built).toBe(true);
  });

  it('fails the build when a required text is missing', { timeout: 60_000 }, () => {
    const result = buildWith(without(['notFound', 'homeLink']));
    expect(result.status).not.toBe(0);
    expect(result.built).toBe(false);
    expect(result.output).toMatch(/homeLink/);
  });

  it('fails the build when a text is empty', { timeout: 60_000 }, () => {
    const result = buildWith(withValue(['brand', 'name'], ''));
    expect(result.status).not.toBe(0);
    expect(result.built).toBe(false);
    expect(result.output).toMatch(/brand/);
  });

  it('fails the build when a book switcher text is missing', { timeout: 60_000 }, () => {
    const result = buildWith(without(['bookSwitcher', 'storyCount']));
    expect(result.status).not.toBe(0);
    expect(result.built).toBe(false);
    expect(result.output).toMatch(/storyCount/);
  });

  it('fails the build when a carousel arrow label is missing', { timeout: 60_000 }, () => {
    const result = buildWith(without(['carousel', 'next']));
    expect(result.status).not.toBe(0);
    expect(result.built).toBe(false);
    expect(result.output).toMatch(/carousel|next/);
  });

  it('fails the build when the Amazon button text is missing', { timeout: 60_000 }, () => {
    const result = buildWith(without(['amazon', 'label']));
    expect(result.status).not.toBe(0);
    expect(result.built).toBe(false);
    expect(result.output).toMatch(/amazon|label/);
  });

  it('fails the build when a closing action text is missing', { timeout: 60_000 }, () => {
    const result = buildWith(without(['bookActions', 'previousBook']));
    expect(result.status).not.toBe(0);
    expect(result.built).toBe(false);
    expect(result.output).toMatch(/bookActions|previousBook/);
  });

  it('fails the build when a book details label is missing', { timeout: 60_000 }, () => {
    const result = buildWith(without(['bookDetails', 'labels', 'publicationDate']));
    expect(result.status).not.toBe(0);
    expect(result.built).toBe(false);
    expect(result.output).toMatch(/bookDetails|publicationDate/);
  });

  it('fails the build when the language names are missing', { timeout: 60_000 }, () => {
    const result = buildWith(without(['bookDetails', 'languages']));
    expect(result.status).not.toBe(0);
    expect(result.built).toBe(false);
    expect(result.output).toMatch(/bookDetails|languages/);
  });

  it('fails the build when a legal link has a destination', { timeout: 60_000 }, () => {
    const data = withValue(['footer', 'legalLinks', 0], {
      label: 'Aviso legal',
      href: '/aviso-legal/',
    });
    const result = buildWith(data);
    expect(result.status).not.toBe(0);
    expect(result.built).toBe(false);
    expect(result.output).toMatch(/legalLinks|href/);
  });
});
