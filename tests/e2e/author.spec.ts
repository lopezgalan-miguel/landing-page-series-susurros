import { expect, test, type Locator } from '@playwright/test';
import { books, expectSoundPage, foreignRequests, series, ui } from './support';

const path = '/mic-llorente/';
const { author } = series;

const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// true si a va antes que b en el documento.
const comesBefore = async (a: Locator, b: Locator) =>
  a.evaluate(
    (el, other) =>
      !!other && !!(el.compareDocumentPosition(other) & Node.DOCUMENT_POSITION_FOLLOWING),
    await b.elementHandle(),
  );

test.describe('author page', () => {
  test('shows the name, the fixed phrase, both books and the official profiles @no-js', async ({
    page,
  }) => {
    // Los dos titulares salen de ui.json y tienen texto: un h2 vacío no se ve.
    expect(ui.author?.booksHeading, 'falta author.booksHeading en ui.json').toMatch(/\S/);
    expect(ui.author?.profilesHeading, 'falta author.profilesHeading en ui.json').toMatch(/\S/);
    const foreign = foreignRequests(page);
    const response = await page.goto(path);
    expect(response?.status()).toBe(200);

    // Título: el nombre; descripción: la frase fija sin marcas (no las de la portada).
    await expect(page).toHaveTitle(author.name);
    await expect(page.locator('meta[name="description"]')).toHaveAttribute(
      'content',
      author.phrase,
    );

    const main = page.getByRole('main');
    const h1 = main.getByRole('heading', { level: 1 });
    await expect(h1).toHaveText(author.name);

    // La cabecera es fija: el h1 empieza por debajo de ella, no tapado.
    const [title, bar] = await Promise.all([
      h1.boundingBox(),
      page.getByRole('banner').boundingBox(),
    ]);
    expect(
      (title?.y ?? 0) >= (bar?.y ?? 0) + (bar?.height ?? 0) - 1,
      'la cabecera fija tapa el nombre del autor',
    ).toBe(true);

    // La frase fija, una sola vez y por RichText: las dos cursivas son <em> y sin asteriscos.
    const phrase = main.getByText(author.phrase, { exact: true });
    await expect(phrase).toHaveCount(1);
    await expect(phrase).toBeVisible();
    await expect(phrase.locator('em')).toHaveText(books.map((book) => book.title));
    await expect(main).not.toContainText('*');

    // Sin biografía (falta hasta la fase 0): solo el h1 y los dos h2, sin saltos de nivel.
    const headings = main.getByRole('heading');
    await expect(headings).toHaveText([
      author.name,
      ui.author.booksHeading,
      ui.author.profilesHeading,
    ]);
    expect(await headings.evaluateAll((els) => els.map((el) => el.tagName))).toEqual([
      'H1',
      'H2',
      'H2',
    ]);
    const booksHeading = main.getByRole('heading', { level: 2, name: ui.author.booksHeading });
    const profilesHeading = main.getByRole('heading', {
      level: 2,
      name: ui.author.profilesHeading,
    });

    // Sin biografía no queda su hueco: ningún párrafo vacío en main.
    const emptyParagraphs = await main
      .locator('p')
      .evaluateAll((els) => els.filter((el) => !el.textContent?.trim()).length);
    expect(emptyParagraphs, 'hay un párrafo vacío (¿la biografía que falta?)').toBe(0);

    // Los dos libros por number, enlazados a su página en la misma pestaña.
    const bookLinks = books.map((book) => {
      const link = main.getByRole('link', { name: new RegExp(`^${escapeRegExp(book.title)}`) });
      return { book, link };
    });
    for (const { book, link } of bookLinks) {
      await expect(link, `falta el enlace a ${book.title}`).toHaveCount(1);
      await expect(link).toBeVisible();
      await expect(link).toHaveAttribute('href', `/${book.slug}/`);
      expect(await link.getAttribute('target')).toBeNull();
    }

    // «La lista de los dos libros»: una lista con un elemento por libro, cada uno con su enlace.
    // `has` se busca dentro de cada lista: los localizadores parten de la página, no de main.
    const bookNamed = (title: string) =>
      page.getByRole('link', { name: new RegExp(`^${escapeRegExp(title)}`) });
    const bookList = books.reduce(
      (list, book) => list.filter({ has: bookNamed(book.title) }),
      main.getByRole('list'),
    );
    await expect(bookList, 'los dos libros no están en una misma lista').toHaveCount(1);
    await expect(bookList.getByRole('listitem')).toHaveCount(books.length);
    for (const [index, book] of books.entries()) {
      await expect(bookList.getByRole('listitem').nth(index).getByRole('link')).toHaveAttribute(
        'href',
        `/${book.slug}/`,
      );
    }

    // Los perfiles oficiales, cada uno en pestaña nueva y con rel="noopener".
    const profileLinks = author.profiles.map((profile) => {
      const link = main.getByRole('link', { name: new RegExp(`^${escapeRegExp(profile.name)}`) });
      return { profile, link };
    });
    for (const { profile, link } of profileLinks) {
      await expect(link, `falta el perfil ${profile.name}`).toHaveCount(1);
      await expect(link).toBeVisible();
      await expect(link).toHaveAttribute('href', profile.url);
      await expect(link).toHaveAttribute('target', '_blank');
      await expect(link).toHaveAttribute('rel', /\bnoopener\b/);
    }

    // Orden: nombre, frase, «libros» con Susurros y Lamentos, «perfiles» con sus enlaces.
    const links = [...bookLinks, ...profileLinks].map(({ link }) => link);
    const sequence = [
      h1,
      phrase,
      booksHeading,
      ...bookLinks.map(({ link }) => link),
      profilesHeading,
      ...profileLinks.map(({ link }) => link),
    ];
    for (const [index, current] of sequence.slice(1).entries()) {
      const previous = sequence[index] ?? current;
      expect(await comesBefore(previous, current), `orden roto en el paso ${index + 1}`).toBe(true);
    }

    // main no lleva más enlaces que los dos libros (por number) y los perfiles, en ese orden.
    expect(
      await main.getByRole('link').evaluateAll((els) => els.map((el) => el.getAttribute('href'))),
    ).toEqual([
      ...books.map((book) => `/${book.slug}/`),
      ...author.profiles.map((profile) => profile.url),
    ]);

    // Con los márgenes de la página (gutter): nada pegado al borde de la ventana.
    const width = page.viewportSize()?.width ?? 0;
    for (const element of [h1, phrase, booksHeading, profilesHeading, ...links]) {
      const box = await element.boundingBox();
      expect(box, 'un elemento de la página del autor no se pinta').not.toBeNull();
      expect(
        (box?.x ?? 0) >= 16 && (box?.x ?? 0) + (box?.width ?? 0) <= width - 16,
        'un elemento de la página del autor toca el borde de la ventana',
      ).toBe(true);
    }

    // Enlaces de 44 px de alto como mínimo, a 390 y a 1440 px.
    for (const link of links) {
      const box = await link.boundingBox();
      expect(
        box?.height ?? 0,
        'un enlace de la página del autor mide menos de 44 px',
      ).toBeGreaterThanOrEqual(44);
    }

    await expectSoundPage(page, path);
    expect(foreign).toEqual([]);
  });

  test('each book link opens its book page', async ({ page }) => {
    for (const book of books) {
      const response = await page.goto(path);
      expect(response?.status()).toBe(200);
      const link = page
        .getByRole('main')
        .getByRole('link', { name: new RegExp(`^${escapeRegExp(book.title)}`) });
      await expect(link, `falta el enlace a ${book.title}`).toHaveCount(1, { timeout: 2_000 });
      await link.click();
      await expect(page).toHaveURL(`/${book.slug}/`);
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(book.title);
    }
  });
});
