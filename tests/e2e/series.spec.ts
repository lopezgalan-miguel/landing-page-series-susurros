import { expect, test } from '@playwright/test';
import { books, expectSoundPage, foreignRequests, series, ui } from './support';

test.describe('series home page', () => {
  test('shows the hero, both books and the author @no-js', async ({ page }) => {
    const foreign = foreignRequests(page);
    expect((await page.goto('/'))?.status()).toBe(200);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(series.tagline);

    const section = page.locator('section', {
      has: page.getByRole('heading', { level: 2, name: ui.home.booksHeading }),
    });
    await expect(section.getByText(series.phrase)).toBeVisible();
    await expect(section.getByRole('heading', { level: 3 })).toHaveText(books.map((b) => b.title));
    for (const book of books) {
      await expect(
        section.getByRole('link', { name: `${ui.amazon.label} ${book.title}` }),
      ).toHaveAttribute('href', /^https:\/\/www\.amazon\.es\//);
      await expect(
        section.getByRole('link', { name: ui.home.seeStories.replace('{count}', book.stories) }),
      ).toHaveAttribute('href', `/${book.slug}/`);
    }

    await expect(page.getByRole('link', { name: ui.home.authorLink })).toHaveAttribute(
      'href',
      '/mic-llorente/',
    );
    // Sin preguntas en la serie, la sección no aparece.
    await expect(page.getByRole('heading', { name: ui.faq.heading })).toHaveCount(0);

    await expectSoundPage(page, '/');
    expect(foreign).toEqual([]);
  });

  test('each book card leads to its book page, except Amazon and the excerpt @no-js', async ({
    page,
  }) => {
    for (const book of books) {
      await page.goto('/');
      const titleLink = page
        .getByRole('heading', { level: 3, name: book.title })
        .getByRole('link', { name: book.title });
      await expect(titleLink).toHaveAttribute('href', `/${book.slug}/`);

      // Lo que hay en el centro de Amazon y del fragmento es ese enlace, no el del título.
      for (const action of [
        page.getByRole('link', { name: `${ui.amazon.label} ${book.title}` }),
        page.locator(`a[data-analytics-event="excerpt_click"][data-analytics-book="${book.slug}"]`),
      ]) {
        await action.scrollIntoViewIfNeeded();
        const onTop = await action.evaluate((el) => {
          const r = el.getBoundingClientRect();
          const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
          return hit?.closest('a') === el;
        });
        expect(onTop).toBe(true);
      }

      // Pulsar en el centro de la cubierta lleva al libro. Con el ratón: el enlace estirado tapa
      // la imagen y click() sobre ella no se daría por bueno.
      const cover = page.getByRole('img', { name: `Portada de ${book.title}` });
      await cover.scrollIntoViewIfNeeded();
      const box = await cover.boundingBox();
      if (!box) throw new Error(`Sin cubierta para ${book.title}`);
      await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
      await expect(page).toHaveURL(`/${book.slug}/`);
    }
  });

  test('the discover button leads to the books section @no-js', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('link', { name: ui.home.discover }).click();
    await expect(
      page.getByRole('heading', { level: 2, name: ui.home.booksHeading }),
    ).toBeInViewport();
  });
});
