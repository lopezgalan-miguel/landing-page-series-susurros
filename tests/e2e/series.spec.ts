import { expect, test, type Locator, type Page } from '@playwright/test';
import { books, expectSoundPage, foreignRequests, series, ui } from './support';

// Por debajo de 42rem (672 px) el hero sirve la imagen de móvil.
const mobileBreakpoint = 42 * 16;

// El hero es el bloque de <main> que contiene el único h1.
const heroOf = (page: Page) =>
  page.locator('main > *', { has: page.getByRole('heading', { level: 1 }) });

// La sección «Los libros» es la que lleva el h2 home.booksHeading.
const booksSectionOf = (page: Page) =>
  page.locator('section', {
    has: page.getByRole('heading', { level: 2, name: ui.home.booksHeading, exact: true }),
  });

// Cada tarjeta es el elemento más cercano al h3 del libro que contiene también su cubierta.
const cardsOf = (section: Locator) => section.getByRole('heading', { level: 3 });
const cardOf = (heading: Locator) => heading.locator('xpath=ancestor::*[.//img][1]');

// «Ver los {count} relatos» con el número de relatos del libro.
const seeStoriesOf = (count: number) =>
  String(ui.home.seeStories).replace('{count}', String(count));

const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// URL de gallery en los fondos de la sección «Los libros»: `section` reúne los de la sección y
// de lo que hay fuera de las tarjetas, y `cards`, los de cada tarjeta (sus elementos y sus
// ::before y ::after). La tarjeta es el antepasado más cercano de cada h3 que contiene un img.
const galleryBackgroundsOf = (section: Locator) =>
  section.evaluate((root) => {
    const cards = [...root.querySelectorAll('h3')].map((heading) => {
      let el: Element = heading;
      while (el.parentElement && !el.querySelector('img')) el = el.parentElement;
      return el;
    });
    const urlsOf = (elements: Element[]) =>
      elements.flatMap((el) =>
        [null, '::before', '::after'].flatMap((pseudo) =>
          [...getComputedStyle(el, pseudo).backgroundImage.matchAll(/url\("?([^")]+)"?\)/g)]
            .map(([, url]) => url ?? '')
            .filter((url) => /\/gallery\.[^/]+\.(avif|webp)$/.test(new URL(url).pathname)),
        ),
      );
    const all = [root, ...root.querySelectorAll('*')];
    return {
      section: urlsOf(all.filter((el) => !cards.some((card) => card.contains(el)))),
      cards: cards.map((card) => urlsOf([card, ...card.querySelectorAll('*')])),
    };
  });

// true si a va antes que b en el documento.
const comesBefore = async (a: Locator, b: Locator) =>
  a.evaluate(
    (el, other) =>
      !!other && !!(el.compareDocumentPosition(other) & Node.DOCUMENT_POSITION_FOLLOWING),
    await b.elementHandle(),
  );

test.describe('series home page', () => {
  test('opens with the tagline as the only h1 over the hero image @no-js', async ({ page }) => {
    expect(ui.home.scroll, 'falta home.scroll en ui.json').toEqual(expect.any(String));
    expect(ui.home.discover, 'falta home.discover en ui.json').toEqual(expect.any(String));
    const foreign = foreignRequests(page);
    const response = await page.goto('/');
    expect(response?.status()).toBe(200);

    await expect(page).toHaveTitle(series.seo.title);
    await expect(page.locator('meta[name="description"]')).toHaveAttribute(
      'content',
      series.seo.description,
    );

    const hero = heroOf(page);
    await expect(hero).toHaveCount(1);
    const h1 = hero.getByRole('heading', { level: 1 });
    await expect(h1).toHaveText(series.tagline);
    // El lema y el texto pasan por RichText: la cursiva es <em> y no queda ningún asterisco.
    await expect(h1.locator('em')).toHaveCount(1);
    await expect(hero).not.toContainText('*');
    await expect(hero.getByText(series.eyebrow, { exact: true })).toBeVisible();
    await expect(hero).toContainText(series.heroText, { useInnerText: true });

    // El hero es la primera pantalla: el lema, el botón y el aviso se ven sin desplazarse.
    await expect(h1).toBeInViewport();
    await expect(hero.getByRole('link', { name: ui.home.discover, exact: true })).toBeInViewport();
    await expect(hero.getByText(ui.home.scroll)).toBeInViewport();

    // Imagen decorativa a toda pantalla; la de móvil por debajo de 42rem y la apaisada encima.
    const image = hero.locator('img');
    await expect(image).toHaveCount(1);
    await expect(image).toHaveAttribute('alt', '');
    const width = page.viewportSize()?.width ?? 0;
    const expected =
      width < mobileBreakpoint
        ? /\/_astro\/corridor-mobile\.[^/]+\.(avif|webp)$/
        : /\/_astro\/hero\.[^/]+\.(avif|webp)$/;
    await expect
      .poll(() => image.evaluate((img: HTMLImageElement) => img.currentSrc))
      .toMatch(expected);

    // De fondo y con el texto encima: cubre el ancho y el alto de la ventana y, en el centro
    // del lema, lo que se ve es el lema, no la imagen ni otra capa.
    const screen = await page.evaluate(() => ({
      width: document.documentElement.clientWidth,
      height: window.innerHeight,
    }));
    const box = await image.boundingBox();
    expect(box?.width ?? 0).toBeGreaterThanOrEqual(screen.width - 1);
    expect(box?.height ?? 0).toBeGreaterThanOrEqual(screen.height - 1);
    const taglineOnTop = await h1.evaluate((el) => {
      const rect = el.getBoundingClientRect();
      const hit = document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2);
      return el.contains(hit);
    });
    expect(taglineOnTop, 'la imagen u otra capa tapa el lema').toBe(true);

    await expectSoundPage(page, '/');
    expect(foreign).toEqual([]);
  });

  test('the discover button takes the visitor to the books section @no-js', async ({ page }) => {
    expect(ui.home.discover, 'falta home.discover en ui.json').toEqual(expect.any(String));
    expect(ui.home.booksHeading, 'falta home.booksHeading en ui.json').toEqual(expect.any(String));
    // Sin desplazamiento suave el salto es inmediato y la posición final se mide sin esperas.
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/');

    const discover = heroOf(page).getByRole('link', { name: ui.home.discover, exact: true });
    const href = await discover.getAttribute('href');
    expect(href).toMatch(/^#[\w-]+$/);

    // El ancla es la sección de los libros, con su h2, y está por debajo del hero.
    const section = page.locator(href ?? '#');
    const heading = section.getByRole('heading', { level: 2, name: ui.home.booksHeading });
    await expect(heading).toHaveCount(1);
    await expect(heading).not.toBeInViewport();

    await discover.click();
    await expect(page).toHaveURL(`/${href}`);
    await expect(heading).toBeInViewport();

    // La cabecera es fija: al llegar, el titular queda entero en pantalla y por debajo de ella.
    const header = page.getByRole('banner');
    await expect
      .poll(async () => {
        const [title, bar] = await Promise.all([heading.boundingBox(), header.boundingBox()]);
        if (!title || !bar) return false;
        const height = await page.evaluate(() => window.innerHeight);
        return title.y >= bar.y + bar.height - 1 && title.y + title.height <= height;
      }, 'la cabecera fija tapa el titular «Los libros»')
      .toBe(true);
  });
});

test.describe('books section', () => {
  test('shows the series phrase and both book cards in order @no-js', async ({ page }) => {
    expect(ui.home.seeStories, 'falta home.seeStories en ui.json').toEqual(
      expect.stringContaining('{count}'),
    );
    const foreign = foreignRequests(page);
    const response = await page.goto('/');
    expect(response?.status()).toBe(200);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(series.tagline);

    const section = booksSectionOf(page);
    await expect(section).toHaveCount(1);
    // La frase fija de la serie, una sola vez y dentro de la sección, antes de las tarjetas.
    const phrase = section.getByText(series.description, { exact: true });
    await expect(phrase).toHaveCount(1);
    await expect(phrase).toBeVisible();
    await expect(section).not.toContainText('*');

    // Dos tarjetas, por number: Susurros y luego Lamentos, con el título como h3.
    const headings = cardsOf(section);
    await expect(headings).toHaveText(books.map((book) => book.title));
    expect(await comesBefore(phrase, headings.first())).toBe(true);

    for (const [index, book] of books.entries()) {
      const card = cardOf(headings.nth(index));
      // La tarjeta es solo de este libro: un título y una cubierta.
      await expect(card.getByRole('heading', { level: 3 })).toHaveText([book.title]);
      const cover = card.locator('img');
      await expect(cover).toHaveCount(1);
      await expect(cover).toHaveAttribute('alt', book.coverAlt);
      await expect(cover).toBeVisible();
      // Es la cubierta de este libro, no la del otro, y llega a cargarse.
      await cover.scrollIntoViewIfNeeded();
      await expect
        .poll(
          () =>
            cover.evaluate((img: HTMLImageElement) =>
              img.complete && img.naturalWidth > 0 ? img.currentSrc : '',
            ),
          `la cubierta de ${book.title} no carga o no es la suya`,
        )
        .toMatch(new RegExp(`/_astro/${book.slug}-cover\\.[^/]+\\.(avif|webp)$`));
      await expect(card.getByText(book.eyebrow, { exact: true })).toBeVisible();
      await expect(card.getByText(book.summary, { exact: true })).toBeVisible();

      const amazon = card.getByRole('link', {
        name: `${ui.amazon.label} ${book.title}`,
        exact: true,
      });
      await expect(amazon).toHaveAttribute('href', book.amazon);
      await expect(amazon).toHaveAttribute('target', '_blank');
      await expect(amazon).toHaveAttribute('rel', /\bnoopener\b/);

      const excerpt = card.getByRole('link', {
        name: new RegExp(`^${escapeRegExp(ui.bookActions.excerpt)}`),
      });
      await expect(excerpt).toHaveCount(1);
      await expect(excerpt).toHaveAttribute('href', book.excerpt);
      await expect(excerpt).toHaveAttribute('target', '_blank');
      await expect(excerpt).toHaveAttribute('rel', /\bnoopener\b/);

      // Enlace interno a la página del libro, en la misma pestaña.
      const stories = card.getByRole('link', { name: seeStoriesOf(book.stories), exact: true });
      await expect(stories).toHaveAttribute('href', `/${book.slug}/`);
      expect(await stories.getAttribute('target')).toBeNull();

      // Acciones en este orden: Amazon, fragmento y relatos.
      expect(await comesBefore(amazon, excerpt), 'el fragmento va antes que Amazon').toBe(true);
      expect(await comesBefore(excerpt, stories), 'los relatos van antes que el fragmento').toBe(
        true,
      );

      // Las tres acciones tienen 44 px de alto como mínimo, a 390 y a 1440 px.
      for (const action of [amazon, excerpt, stories]) {
        const box = await action.boundingBox();
        expect(
          box?.height ?? 0,
          'una acción de la tarjeta mide menos de 44 px',
        ).toBeGreaterThanOrEqual(44);
      }
    }

    await expectSoundPage(page, '/');
    expect(foreign).toEqual([]);
  });

  test('the see-stories link of the first card opens its book page', async ({ page }) => {
    expect(ui.home.seeStories, 'falta home.seeStories en ui.json').toEqual(
      expect.stringContaining('{count}'),
    );
    // El fondo de la sección y de las tarjetas es una sola imagen (gallery), descargada una vez.
    const gallery: string[] = [];
    page.on('request', (request) => {
      if (/\/_astro\/gallery\.[^/]+\.(avif|webp)$/.test(new URL(request.url()).pathname))
        gallery.push(request.url());
    });
    await page.goto('/');
    const [first] = books;
    const section = booksSectionOf(page);
    const card = cardOf(cardsOf(section).first());
    const link = card.getByRole('link', { name: seeStoriesOf(first.stories), exact: true });
    await link.scrollIntoViewIfNeeded();

    // La sección y cada una de las dos tarjetas pintan gallery de fondo, con la misma URL.
    const backgrounds = await galleryBackgroundsOf(section);
    expect(backgrounds.section, 'la sección no lleva gallery de fondo').not.toEqual([]);
    expect(backgrounds.cards).toHaveLength(books.length);
    for (const urls of backgrounds.cards)
      expect(urls, 'una tarjeta no lleva gallery de fondo').not.toEqual([]);
    const urls = new Set([...backgrounds.section, ...backgrounds.cards.flat()]);
    expect([...urls], 'el fondo no es una sola URL de gallery').toHaveLength(1);

    await expect.poll(() => gallery.length).toBeGreaterThan(0);
    await page.waitForLoadState('networkidle');
    expect(gallery, 'gallery.webp no se descarga una sola vez').toHaveLength(1);

    await link.click();
    await expect(page).toHaveURL(`/${first.slug}/`);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(first.title);
  });

  test('on mobile the buy button fills its row and nothing overflows', async ({ page }, {
    project,
  }) => {
    test.skip(project.name !== 'mobile', 'Solo a 390 px');
    expect(ui.home.seeStories, 'falta home.seeStories en ui.json').toEqual(
      expect.stringContaining('{count}'),
    );
    await page.goto('/');
    const headings = cardsOf(booksSectionOf(page));
    await expect(headings).toHaveCount(books.length);

    for (const [index, book] of books.entries()) {
      const heading = headings.nth(index);
      const card = cardOf(heading);
      const amazon = card.getByRole('link', {
        name: `${ui.amazon.label} ${book.title}`,
        exact: true,
      });
      await amazon.scrollIntoViewIfNeeded();

      // El botón ocupa todo el ancho del texto de la tarjeta: mide lo mismo que el título, que es
      // un bloque a lo ancho del cuerpo. Medirlo contra su padre directo dejaría pasar un botón
      // envuelto en un contenedor tan estrecho como él.
      const [button, title, cover, box, screen] = await Promise.all([
        amazon.boundingBox(),
        heading.boundingBox(),
        card.locator('img').boundingBox(),
        card.boundingBox(),
        page.evaluate(() => document.documentElement.clientWidth),
      ]);
      expect(title?.width ?? 0).toBeGreaterThan(250);
      expect(
        Math.abs((button?.width ?? 0) - (title?.width ?? 0)),
        'el botón de compra no ocupa todo el ancho',
      ).toBeLessThanOrEqual(1);

      // Nada se sale de la pantalla, aunque un overflow oculto evitara la barra horizontal.
      for (const [name, rect] of [
        ['la tarjeta', box],
        ['el botón de compra', button],
      ] as const) {
        expect(rect, `${name} no se ve`).not.toBeNull();
        expect(rect?.x ?? -1, `${name} se sale por la izquierda`).toBeGreaterThanOrEqual(0);
        expect(
          (rect?.x ?? 0) + (rect?.width ?? 0),
          `${name} se sale por la derecha`,
        ).toBeLessThanOrEqual(screen + 0.5);
      }

      // Apilada: la cubierta arriba y el título debajo.
      expect(cover && title && cover.y + cover.height <= title.y, 'la tarjeta no se apila').toBe(
        true,
      );
    }

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);
  });
});

// Enlace del bloque del autor en la portada: el único de <main> con el texto home.authorLink.
const authorLinkOf = (page: Page) =>
  page.getByRole('main').getByRole('link', { name: ui.home.authorLink, exact: true });

// El bloque del autor es el elemento más hondo de <main> que contiene el enlace, la frase fija y
// un elemento con solo el nombre. Sirve igual si nombre y frase van en elementos hermanos o en el
// mismo párrafo separados por un salto. Los localizadores de `has` se buscan dentro de cada
// candidato, así que no pueden partir de <main>.
const authorBlockOf = (page: Page) =>
  page
    .locator('main *')
    .filter({ has: page.getByRole('link', { name: ui.home.authorLink, exact: true }) })
    .filter({ hasText: series.author.phrase })
    .filter({ has: page.getByText(series.author.name, { exact: true }) })
    .last();

// Lo que hay en <main> después del bloque del autor y fuera de él: texto, imágenes o titulares.
const contentAfter = (block: Locator) =>
  block.evaluate((root) => {
    const main = root.closest('main');
    if (!main) return ['<sin main>'];
    return [...main.querySelectorAll('*')]
      .filter(
        (el) =>
          !root.contains(el) &&
          !!(root.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING) &&
          (/\S/.test(el.textContent ?? '') ||
            el.matches('img, picture, svg, video, h1, h2, h3, h4, h5, h6, [aria-labelledby]')),
      )
      .map((el) => el.outerHTML.slice(0, 120));
  });

// Margen lateral mínimo del texto (--spacing-gutter: clamp(1.25rem, …)).
const minGutter = 1.25 * 16;

test.describe('author block and questions', () => {
  test('shows the author name, the fixed phrase and a link to the author page @no-js', async ({
    page,
  }) => {
    expect(ui.home.authorLink, 'falta home.authorLink en ui.json').toEqual(expect.any(String));
    const foreign = foreignRequests(page);
    const response = await page.goto('/');
    expect(response?.status()).toBe(200);

    // Un solo enlace con ese texto, a la página del autor y en la misma pestaña.
    const link = authorLinkOf(page);
    await expect(link).toHaveCount(1);
    await expect(link).toBeVisible();
    await expect(link).toHaveAttribute('href', '/mic-llorente/');
    expect(await link.getAttribute('target')).toBeNull();
    await link.scrollIntoViewIfNeeded();
    const box = await link.boundingBox();
    expect(box?.height ?? 0, 'el enlace del autor mide menos de 44 px').toBeGreaterThanOrEqual(44);

    const block = authorBlockOf(page);
    await expect(block, 'el enlace no está junto a la frase fija del autor').toHaveCount(1);

    // Línea 1: el nombre, solo, visible y no como titular.
    const name = block.getByText(series.author.name, { exact: true });
    await expect(name).toHaveCount(1);
    await expect(name).toBeVisible();
    await expect(page.getByRole('heading', { name: series.author.name, exact: true })).toHaveCount(
      0,
    );

    // Línea 2: la frase fija, una sola vez en la portada y visible. Pasa por RichText: dos
    // cursivas (los títulos de los libros) y ningún asterisco.
    const phrase = block.getByText(series.author.phrase);
    await expect(phrase).toHaveCount(1);
    await expect(phrase).toBeVisible();
    await expect(page.getByRole('main').getByText(series.author.phrase)).toHaveCount(1);
    await expect(phrase.locator('em')).toHaveText(books.map((book) => book.title));
    await expect(block).not.toContainText('*');

    // Dos líneas: el nombre arriba; la frase y el enlace, debajo de él, en ese orden. La línea de
    // la frase se mide por su primera cursiva: el elemento de la frase puede contener el nombre.
    const [nameBox, phraseBox, phraseLineBox, linkBox] = await Promise.all([
      name.boundingBox(),
      phrase.boundingBox(),
      phrase.locator('em').first().boundingBox(),
      link.boundingBox(),
    ]);
    expect(
      nameBox && phraseLineBox && nameBox.y + nameBox.height <= phraseLineBox.y + 1,
      'la frase no va debajo del nombre',
    ).toBe(true);
    expect(
      nameBox && linkBox && nameBox.y + nameBox.height <= linkBox.y + 1,
      'el enlace no va debajo del nombre',
    ).toBe(true);
    expect(await comesBefore(name, link), 'el enlace va antes que el nombre').toBe(true);

    // Con margen lateral, sin pegarse a los bordes de la pantalla (390 y 1440 px).
    const screen = await page.evaluate(() => document.documentElement.clientWidth);
    for (const [what, rect] of [
      ['el nombre', nameBox],
      ['la frase', phraseBox],
      ['el enlace', linkBox],
    ] as const) {
      expect(rect?.x ?? 0, `${what} se pega al borde izquierdo`).toBeGreaterThanOrEqual(
        minGutter - 1,
      );
      expect(
        (rect?.x ?? 0) + (rect?.width ?? screen),
        `${what} se pega al borde derecho`,
      ).toBeLessThanOrEqual(screen - minGutter + 1);
    }

    // El bloque va después de «Los libros», fuera de la sección.
    const booksSection = booksSectionOf(page);
    expect(await comesBefore(booksSection, block), 'el autor va antes que «Los libros»').toBe(true);
    expect(
      await booksSection.evaluate((el, other) => el.contains(other), await block.elementHandle()),
    ).toBe(false);

    // Titulares de <main> sin saltos: h1 → h2 → h3 y vuelta atrás libre.
    const levels = await page
      .locator('main h1, main h2, main h3, main h4, main h5, main h6')
      .evaluateAll((els) => els.map((el) => Number(el.tagName[1])));
    expect(levels[0]).toBe(1);
    levels.forEach((level, i) => {
      if (i > 0)
        expect(level - (levels[i - 1] ?? 0), 'salto en la jerarquía').toBeLessThanOrEqual(1);
    });

    await expectSoundPage(page, '/');
    expect(foreign).toEqual([]);

    // El enlace lleva a la página del autor, que abre con su nombre como h1.
    await link.click();
    await expect(page).toHaveURL('/mic-llorente/');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(series.author.name);
  });

  test('has no questions section while the series has no questions @no-js', async ({ page }) => {
    expect(ui.home.authorLink, 'falta home.authorLink en ui.json').toEqual(expect.any(String));
    const response = await page.goto('/');
    expect(response?.status()).toBe(200);

    // Ni el titular de las preguntas ni la sección que lo nombra.
    await expect(page.getByRole('heading', { name: ui.faq.heading })).toHaveCount(0);
    await expect(page.getByText(ui.faq.heading)).toHaveCount(0);
    await expect(page.locator('#faq-heading, [aria-labelledby="faq-heading"]')).toHaveCount(0);

    // La portada sí está entera: con la lista vacía, el bloque del autor es lo último de <main>
    // y después no queda ningún contenedor de preguntas vacío ni a medias.
    const block = authorBlockOf(page);
    await expect(block, 'falta el bloque del autor').toHaveCount(1);
    expect(await contentAfter(block), 'hay contenido después del bloque del autor').toEqual([]);
  });
});
