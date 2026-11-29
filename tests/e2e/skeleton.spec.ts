import { expect, test } from '@playwright/test';
import {
  attrOf,
  canonicalsOf,
  decodeEntities,
  metaContentOf,
  readSite,
  readUi,
  tagsOf,
  titlesOf,
} from './support/project';

// Esqueleto (docs/specs/001-esqueleto.md) sobre el sitio compilado servido con `pnpm preview`.
// Corre en los cuatro proyectos de playwright.config.ts: 390 y 1440 px, con y sin JavaScript.
// Los textos esperados salen de src/content/ui.json y el dominio, de `site` en astro.config.

const ui = readUi();
const site = readSite();
const homeCanonical = new URL('/', site).href;

test.describe('home page (/)', () => {
  test('responds 200 with an HTML document', async ({ page }) => {
    const response = await page.goto('/');
    expect(response?.status()).toBe(200);
    expect(response?.headers()['content-type']).toMatch(/^text\/html/);
  });

  test('declares Spanish as the document language', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('html')).toHaveAttribute('lang', 'es');
  });

  test('has the title from ui.json, exactly and only once', async ({ page }) => {
    await page.goto('/');
    await expect(page).toHaveTitle(ui.home.title);
    await expect(page.locator('head > title')).toHaveCount(1);
    await expect(page.locator('title')).toHaveCount(1);
  });

  test('has a single meta description with the text from ui.json', async ({ page }) => {
    await page.goto('/');
    const description = page.locator('meta[name="description"]');
    await expect(description).toHaveCount(1);
    await expect(description).toHaveAttribute('content', ui.home.description);
  });

  test('has a single absolute canonical that points to itself on the configured site', async ({
    page,
  }) => {
    await page.goto('/');
    const canonical = page.locator('link[rel="canonical"]');
    await expect(canonical).toHaveCount(1);
    // Literal: el href del atributo, no la propiedad resuelta por el navegador.
    const href = await canonical.getAttribute('href');
    expect(href).toBe(homeCanonical);
    // Absoluto y en el dominio de `site`, no en el del servidor de preview.
    expect(href).toMatch(/^https:\/\//);
    expect(href).not.toContain('localhost');
    expect(href).not.toContain('127.0.0.1');
    expect(new URL(href ?? '').hash).toBe('');
    expect(new URL(href ?? '').search).toBe('');
  });

  test('has charset, viewport and theme-color like the mockup', async ({ page }) => {
    await page.goto('/');
    const charset = page.locator('meta[charset]');
    await expect(charset).toHaveCount(1);
    expect((await charset.getAttribute('charset'))?.toLowerCase()).toBe('utf-8');

    const viewport = page.locator('meta[name="viewport"]');
    await expect(viewport).toHaveCount(1);
    await expect(viewport).toHaveAttribute('content', 'width=device-width, initial-scale=1');

    const themeColor = page.locator('meta[name="theme-color"]');
    await expect(themeColor).toHaveCount(1);
    expect((await themeColor.getAttribute('content'))?.toLowerCase()).toBe('#100c0d');
  });

  test('keeps charset, title, description and canonical inside head', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('head > meta[charset]')).toHaveCount(1);
    await expect(page.locator('head > title')).toHaveCount(1);
    await expect(page.locator('head > meta[name="description"]')).toHaveCount(1);
    await expect(page.locator('head > link[rel="canonical"]')).toHaveCount(1);
    await expect(page.locator('body meta, body link[rel="canonical"], body title')).toHaveCount(0);
  });

  test('has exactly one main landmark', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('main')).toHaveCount(1);
    await expect(page.getByRole('main')).toHaveCount(1);
  });

  test('shows a single h1 with the heading from ui.json inside main', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('h1')).toHaveCount(1);
    const heading = page.getByRole('main').getByRole('heading', { level: 1 });
    await expect(heading).toHaveCount(1);
    await expect(heading).toHaveText(ui.home.heading);
    await expect(heading).toBeVisible();
  });

  test('shows the provisional text from ui.json inside main', async ({ page }) => {
    await page.goto('/');
    const text = page.getByRole('main').getByText(ui.home.text, { exact: true });
    await expect(text).toHaveCount(1);
    await expect(text).toBeVisible();
  });

  test('shows the heading and the text for real: opaque and inside the viewport width', async ({
    page,
  }) => {
    // toBeVisible acepta opacity: 0 o un elemento desplazado fuera de la pantalla: una animación
    // de entrada que dependa de JavaScript dejaría la portada en blanco sin que se notara.
    await page.goto('/');
    const viewport = page.viewportSize();
    expect(viewport).not.toBeNull();
    const main = page.getByRole('main');
    const targets = [
      main.getByRole('heading', { level: 1 }),
      main.getByText(ui.home.text, { exact: true }),
    ];
    for (const target of targets) {
      await expect(target).toHaveCount(1);
      await expect(target).toBeVisible();
      await expect
        .poll(() =>
          target.evaluate((element) => {
            let opacity = 1;
            for (let node: Element | null = element; node; node = node.parentElement) {
              const style = getComputedStyle(node);
              opacity *= Number(style.opacity);
              if (style.visibility !== 'visible' || style.display === 'none') return 0;
            }
            return opacity;
          }),
        )
        .toBe(1);
      await expect
        .poll(async () => {
          const box = await target.boundingBox();
          if (!box || !viewport) return false;
          return (
            box.width > 1 && box.height > 1 && box.x >= 0 && box.x + box.width <= viewport.width
          );
        })
        .toBe(true);
    }
  });

  test('loads the global styles (ink background and DM Sans text)', async ({ page }) => {
    await page.goto('/');
    // Valores del tema (global.css): solo se aplican si Base importa la hoja de estilos.
    const styles = await page.evaluate(() => {
      const html = getComputedStyle(document.documentElement);
      const body = getComputedStyle(document.body);
      return {
        background: html.backgroundColor,
        color: body.color,
        font: body.fontFamily,
      };
    });
    expect(styles.background).toBe('rgb(16, 12, 13)');
    expect(styles.color).toBe('rgb(243, 233, 225)');
    expect(styles.font.split(',')[0].trim().replace(/['"]/g, '')).toBe('DM Sans');
  });

  test('has no horizontal scroll at this width', async ({ page }) => {
    await page.goto('/');
    const { scrollWidth, clientWidth } = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      clientWidth: document.documentElement.clientWidth,
    }));
    expect(scrollWidth).toBeLessThanOrEqual(clientWidth);
  });
});

test.describe('skip link', () => {
  test('is a link with the text from ui.json that targets the main content', async ({ page }) => {
    await page.goto('/');
    const skip = page.getByRole('link', { name: ui.skipLink, exact: true });
    await expect(skip).toHaveCount(1);
    await expect(skip).toHaveText(ui.skipLink);

    await expect(page.locator('main')).toHaveCount(1);
    const mainId = await page.locator('main').getAttribute('id');
    expect(mainId).toBeTruthy();
    expect(mainId).toMatch(/^[A-Za-z][\w-]*$/);
    await expect(skip).toHaveAttribute('href', `#${mainId}`);
    // El id es único en la página.
    await expect(page.locator(`[id="${mainId}"]`)).toHaveCount(1);
  });

  test('is the first focusable element of the page', async ({ page }) => {
    await page.goto('/');
    await page.keyboard.press('Tab');
    const focused = await page.evaluate(() => {
      const element = document.activeElement;
      return {
        tag: element?.tagName.toLowerCase(),
        text: element?.textContent?.trim(),
        href: element?.getAttribute('href'),
      };
    });
    expect(focused.tag).toBe('a');
    expect(focused.text).toBe(ui.skipLink);
    expect(focused.href).toMatch(/^#/);
  });

  test('is hidden until focused and fully visible in the viewport when focused', async ({
    page,
  }) => {
    await page.goto('/');
    const viewport = page.viewportSize();
    expect(viewport).not.toBeNull();
    const skip = page.getByRole('link', { name: ui.skipLink, exact: true });
    await expect(skip).toHaveCount(1);

    // Sin foco no se ve: fuera de la pantalla (como el mockup) o reducido a 1 px.
    const hidden = await skip.boundingBox();
    const offscreenOrTiny =
      hidden === null ||
      hidden.y + hidden.height <= 0 ||
      hidden.x + hidden.width <= 0 ||
      hidden.width <= 1 ||
      hidden.height <= 1;
    expect(offscreenOrTiny).toBe(true);

    await page.keyboard.press('Tab');
    await expect(skip).toBeFocused();
    await expect(skip).toBeVisible();
    // Esperar a que termine una posible transición de entrada.
    await expect
      .poll(async () => {
        const box = await skip.boundingBox();
        if (!box || !viewport) return false;
        return (
          box.width > 1 &&
          box.height > 1 &&
          box.x >= 0 &&
          box.y >= 0 &&
          box.x + box.width <= viewport.width &&
          box.y + box.height <= viewport.height
        );
      })
      .toBe(true);
  });

  test('moves to the main content when activated with the keyboard', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('main')).toHaveCount(1);
    const mainId = await page.locator('main').getAttribute('id');
    expect(mainId).toMatch(/^[A-Za-z][\w-]*$/);
    await page.keyboard.press('Tab');
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(new RegExp(`#${mainId}$`));
    await expect(page.locator(`#${mainId}`)).toBeInViewport();
  });
});

// Lo que recibe un buscador o un navegador sin JavaScript: el HTML tal cual, sin ejecutar nada.
test.describe('served HTML of / (no JavaScript involved)', () => {
  test('contains lang, title, description and canonical', async ({ request }) => {
    const response = await request.get('/');
    expect(response.status()).toBe(200);
    const html = await response.text();

    const htmlTags = tagsOf(html, 'html');
    expect(htmlTags).toHaveLength(1);
    expect(attrOf(htmlTags[0], 'lang')).toBe('es');

    expect(titlesOf(html).map((title) => decodeEntities(title.trim()))).toEqual([ui.home.title]);
    expect(metaContentOf(html, 'description').map(decodeEntities)).toEqual([ui.home.description]);
    expect(canonicalsOf(html)).toEqual([homeCanonical]);
  });

  test('declares the charset at the start of the document', async ({ request }) => {
    const html = await (await request.get('/')).text();
    // El navegador solo busca el charset en los primeros 1024 bytes.
    const head = Buffer.from(html, 'utf8').subarray(0, 1024).toString('utf8');
    expect(head).toMatch(/<meta\s+charset\s*=\s*["']?utf-8["']?/i);
  });

  test('contains the h1 and the provisional text inside main', async ({ request }) => {
    const html = await (await request.get('/')).text();
    const main = html.match(/<main\b[^>]*>([\s\S]*?)<\/main>/i);
    expect(main).not.toBeNull();
    const content = decodeEntities(main?.[1] ?? '');
    const headings = [...content.matchAll(/<h1\b[^>]*>([\s\S]*?)<\/h1>/gi)].map((match) =>
      match[1].replace(/<[^>]+>/g, '').trim(),
    );
    expect(headings).toEqual([ui.home.heading]);
    expect(content).toContain(ui.home.text);
    expect(html.match(/<h1\b/gi)).toHaveLength(1);
  });

  test('contains the skip link before the main content', async ({ request }) => {
    const html = await (await request.get('/')).text();
    const skipIndex = decodeEntities(html).indexOf(`>${ui.skipLink}<`);
    const mainIndex = html.search(/<main\b/i);
    expect(skipIndex).toBeGreaterThan(-1);
    expect(mainIndex).toBeGreaterThan(-1);
    expect(skipIndex).toBeLessThan(mainIndex);

    // Sin navegador: el enlace de salto apunta al id que lleva <main> en el propio HTML.
    const mains = tagsOf(html, 'main');
    expect(mains).toHaveLength(1);
    const mainId = attrOf(mains[0], 'id');
    expect(mainId).toBeTruthy();
    const skipTag = html.slice(0, skipIndex + 1).match(/<a\b[^>]*>$/i)?.[0] ?? '';
    expect(attrOf(skipTag, 'href')).toBe(`#${mainId}`);
  });
});

test.describe('without JavaScript', () => {
  // Todo el contenido está en el HTML compilado: sin JS se ve exactamente lo mismo.
  // La prueba abre sus dos contextos al ancho del proyecto; basta con los proyectos con JS.
  test('shows the same texts and metadata as with JavaScript', async ({ browser }) => {
    const { use } = test.info().project;
    test.skip(use.javaScriptEnabled === false, 'la comparación la hacen los proyectos con JS');
    const baseURL = use.baseURL ?? '';
    const viewport = use.viewport ?? null;
    const withJsContext = await browser.newContext({ viewport, javaScriptEnabled: true });
    const noJsContext = await browser.newContext({ viewport, javaScriptEnabled: false });
    try {
      const withJsPage = await withJsContext.newPage();
      const noJsPage = await noJsContext.newPage();
      await withJsPage.goto(new URL('/', baseURL).href);
      await noJsPage.goto(new URL('/', baseURL).href);

      // El contexto sin JS de verdad no ejecuta scripts de la página.
      await noJsPage.setContent('<p id="probe">sin</p><script>probe.textContent = "con"</script>');
      await expect(noJsPage.locator('#probe')).toHaveText('sin');
      await noJsPage.goto(new URL('/', baseURL).href);

      // Antes de comparar, las dos páginas tienen que tener lo que se compara.
      for (const target of [withJsPage, noJsPage]) {
        await expect(target.locator('main')).toHaveCount(1);
        await expect(target.locator('h1')).toHaveCount(1);
        await expect(target.locator('meta[name="description"]')).toHaveCount(1);
        await expect(target.locator('link[rel="canonical"]')).toHaveCount(1);
      }

      const snapshot = async (target: typeof withJsPage) => ({
        lang: await target.locator('html').getAttribute('lang'),
        title: await target.title(),
        description: await target.locator('meta[name="description"]').getAttribute('content'),
        canonical: await target.locator('link[rel="canonical"]').getAttribute('href'),
        h1: await target.locator('h1').allInnerTexts(),
        main: (await target.locator('main').innerText()).replace(/\s+/g, ' ').trim(),
        // Todo el texto de la página, también el del enlace de salto (y, después, cabecera y pie).
        body: (await target.locator('body').textContent())?.replace(/\s+/g, ' ').trim(),
        links: await target
          .locator('a')
          .evaluateAll((links) =>
            links.map((link) => [link.textContent?.trim(), link.getAttribute('href')]),
          ),
      });

      const withJs = await snapshot(withJsPage);
      const withoutJs = await snapshot(noJsPage);
      expect(withoutJs).toEqual(withJs);
      expect(withoutJs.lang).toBe('es');
      expect(withoutJs.title).toBe(ui.home.title);
      expect(withoutJs.description).toBe(ui.home.description);
      expect(withoutJs.h1).toEqual([ui.home.heading]);
      expect(withoutJs.main).toContain(ui.home.text);
      expect(withoutJs.body).toContain(ui.skipLink);
      expect(withoutJs.canonical).toBe(homeCanonical);
    } finally {
      await withJsContext.close();
      await noJsContext.close();
    }
  });
});
