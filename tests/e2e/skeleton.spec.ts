import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Browser, type Locator, type Page } from '@playwright/test';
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
import {
  colors,
  expectColor,
  expectPx,
  hasBottomLine,
  isColor,
  isHeaderGradient,
  parseColor,
  px,
  stylesOf,
  transitionsOff,
} from './support/styles';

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

// ---------------------------------------------------------------------------------------------
// Cabecera y pie (T7): Brand, Header y Footer con los textos de ui.json y las medidas del mockup.
// Valores copiados de mockups/src/landing.template.html (.site-header, .header-inner, .brand,
// .brand-mark, .site-nav, .footer y los cortes de 52rem y 42rem): la CI no tiene el mockup.
// ---------------------------------------------------------------------------------------------

// Medidas del mockup en px (1rem = 16px) según el ancho: hasta 42rem (672 px) la cabecera se
// compacta; hasta 52rem (832 px) solo baja la altura.
const desktopLayout = {
  headerHeight: 82, // 5.125rem
  columns: 3, // 1fr auto 1fr
  columnGap: 19.2, // 1.2rem
  brandFontSize: 12, // .75rem
  brandGap: 12.8, // .8rem
  markSize: 36, // 2.25rem
  markFontSize: 17.92, // 1.12rem
};
const tabletLayout = { ...desktopLayout, headerHeight: 72 }; // 4.5rem
const mobileLayout = {
  headerHeight: 68, // 4.25rem
  columns: 2, // 1fr auto
  columnGap: 9.6, // .6rem
  brandFontSize: 10.88, // .68rem
  brandGap: 8.8, // .55rem
  markSize: 31.2, // 1.95rem
  markFontSize: 16, // 1rem
};
const layoutFor = (width: number) =>
  width <= 672 ? mobileLayout : width <= 832 ? tabletLayout : desktopLayout;

// gutter: clamp(1.25rem, 5.75vw, 6.5rem), sobre el ancho de la ventana.
const gutterFor = (innerWidth: number) => Math.min(104, Math.max(20, 0.0575 * innerWidth));

const touchTarget = 44; // 2.75rem
const navFontSize = 14; // .875rem
const footerPaddingBlock = 18.4; // 1.15rem
const containerWidth = 1200; // 75rem
const headerMaxWidth = 1728; // 108rem
const dotSize = 5.76; // .36rem
const dotBottom = 1.28; // .08rem

const headerOf = (page: Page) => page.getByRole('banner');
const headerBrandOf = (page: Page) =>
  headerOf(page).getByRole('link', { name: ui.brand.label, exact: true });
const navOf = (page: Page) =>
  headerOf(page).getByRole('navigation', { name: ui.nav.label, exact: true });
const footerOf = (page: Page) => page.getByRole('contentinfo');
const footerBrandOf = (page: Page) =>
  footerOf(page).getByRole('link', { name: ui.brand.label, exact: true });
const legalLinksOf = (page: Page) => footerOf(page).locator('a:not([href])');
const markOf = (brand: Locator) => brand.locator('[aria-hidden="true"]');

const isJsProject = () => test.info().project.use.javaScriptEnabled !== false;

// Alarga la página para poder bajar más de 40 px: la portada provisional es corta. No toca la
// cabecera ni depende de los scripts de la página (funciona también sin JavaScript).
const makeScrollable = async (page: Page) => {
  await page.evaluate(() => {
    const spacer = document.createElement('div');
    spacer.style.height = '4000px';
    document.querySelector('main')?.append(spacer);
  });
};

const scrollToY = async (page: Page, y: number) => {
  // «instant»: html tiene scroll-behavior: smooth y la posición tardaría en llegar. Se repite en
  // cada intento por si el navegador recorta la posición antes de recalcular la altura.
  await expect
    .poll(() =>
      page.evaluate((top) => {
        if (window.scrollY !== top) window.scrollTo({ top, behavior: 'instant' });
        return window.scrollY;
      }, y),
    )
    .toBe(y);
};

const headerStyleProps = [
  'background-color',
  'background-image',
  'box-shadow',
  'border-bottom-width',
  'border-bottom-style',
  'border-bottom-color',
];

// Estado visible de la cabecera: con el degradado del mockup y sin línea, u opaca con línea.
const headerStateOf = async (page: Page) =>
  stateOfHeaderStyle(await stylesOf(headerOf(page), headerStyleProps));

const stateOfHeaderStyle = (style: Record<string, string>) => {
  const gradient =
    isHeaderGradient(style['background-image']) &&
    (parseColor(style['background-color'])?.[3] ?? 1) === 0 &&
    !hasBottomLine(style);
  const opaque =
    isColor(style['background-color'], colors.ink) &&
    style['background-image'] === 'none' &&
    hasBottomLine(style);
  return gradient ? 'gradient' : opaque ? 'opaque' : `other: ${JSON.stringify(style)}`;
};

// Punto rosa bajo el enlace actual: ::after (como el mockup), ::before o un hijo decorativo.
// Devuelve tamaño, radio y posición respecto al enlace.
const currentDotOf = (link: Locator) =>
  link.evaluate((element) => {
    const linkBox = element.getBoundingClientRect();
    const isRose = (color: string) => color === 'rgb(237, 157, 153)';
    // Desplazamiento horizontal de translate/transform, en px.
    const shiftOf = (style: CSSStyleDeclaration, width: number) => {
      let shift = 0;
      const translate = style.translate.split(/\s+/)[0] ?? '';
      if (translate.endsWith('%')) shift += (Number.parseFloat(translate) / 100) * width;
      else if (translate && translate !== 'none') shift += Number.parseFloat(translate) || 0;
      const matrix = style.transform.match(/^matrix\(([^)]*)\)$/);
      if (matrix) shift += Number(matrix[1].split(',')[4]);
      return shift;
    };
    for (const pseudo of ['::after', '::before']) {
      const style = getComputedStyle(element, pseudo);
      if (['none', 'normal'].includes(style.content) || style.display === 'none') continue;
      if (!isRose(style.backgroundColor)) continue;
      const width = Number.parseFloat(style.width);
      const left = Number.parseFloat(style.left) + shiftOf(style, width);
      return {
        width,
        height: Number.parseFloat(style.height),
        radius: Number.parseFloat(style.borderTopLeftRadius),
        centerOffset: left + width / 2 - linkBox.width / 2,
        bottom: Number.parseFloat(style.bottom),
      };
    }
    for (const child of element.querySelectorAll('*')) {
      const style = getComputedStyle(child);
      if (!isRose(style.backgroundColor) || style.display === 'none') continue;
      const box = child.getBoundingClientRect();
      return {
        width: box.width,
        height: box.height,
        radius: Number.parseFloat(style.borderTopLeftRadius),
        centerOffset: box.left + box.width / 2 - (linkBox.left + linkBox.width / 2),
        bottom: linkBox.bottom - box.bottom,
      };
    }
    return null;
  });

test.describe('header and footer', () => {
  test('has one header (banner) with the brand and one footer (contentinfo)', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('header')).toHaveCount(1);
    await expect(headerOf(page)).toHaveCount(1);
    await expect(headerOf(page)).toBeVisible();
    await expect(page.locator('footer')).toHaveCount(1);
    await expect(footerOf(page)).toHaveCount(1);
    await expect(footerOf(page)).toBeVisible();
    // Hijos directos de body: enlace de salto, cabecera, main y pie, en ese orden.
    const order = await page.evaluate(() =>
      [...document.body.children]
        .map((element) => element.tagName.toLowerCase())
        .filter((tag) => ['header', 'main', 'footer'].includes(tag)),
    );
    expect(order).toEqual(['header', 'main', 'footer']);
  });

  test('the brand is a link to / with the accessible name from ui.json, in header and footer', async ({
    page,
  }) => {
    await page.goto('/');
    // La misma marca, sin props: el mismo nombre accesible en la cabecera y en el pie.
    await expect(page.getByRole('link', { name: ui.brand.label, exact: true })).toHaveCount(2);
    for (const brand of [headerBrandOf(page), footerBrandOf(page)]) {
      await expect(brand).toHaveCount(1);
      await expect(brand).toBeVisible();
      await expect(brand).toHaveAttribute('href', '/');
      await expect(brand).toHaveAttribute('aria-label', ui.brand.label);
      await expect(brand).not.toHaveAttribute('target', /.*/);
      // El cuadro con las iniciales es decorativo y va aparte del nombre.
      const mark = markOf(brand);
      await expect(mark).toHaveCount(1);
      await expect(mark).toHaveText(ui.brand.initials);
      const visible = (await brand.innerText()).replace(/\s+/g, ' ').trim();
      expect(visible).toBe(`${ui.brand.initials} ${ui.brand.name}`.toUpperCase());
      const text = (await brand.textContent())?.replace(/\s+/g, '');
      expect(text).toBe(`${ui.brand.initials}${ui.brand.name}`.replace(/\s+/g, ''));
    }
  });

  test('the navigation has a single entry, «Inicio», marked as the current page', async ({
    page,
  }) => {
    // Decisión del PR-01: solo «Inicio» (/). Cada PR añade su entrada al crear su página.
    expect(ui.nav.items).toEqual([{ label: 'Inicio', href: '/' }]);
    await page.goto('/');
    await expect(page.getByRole('navigation')).toHaveCount(1);
    const nav = navOf(page);
    await expect(nav).toHaveCount(1);
    await expect(nav).toHaveAttribute('aria-label', ui.nav.label);
    await expect(nav.locator('a')).toHaveCount(1);
    const home = nav.getByRole('link', { name: 'Inicio', exact: true });
    await expect(home).toHaveCount(1);
    await expect(home).toHaveText('Inicio');
    await expect(home).toHaveAttribute('href', '/');
    await expect(home).toHaveAttribute('aria-current', 'page');
    // Nada más de la página está marcado como actual (tampoco la marca).
    await expect(page.locator('[aria-current]')).toHaveCount(1);
  });

  test('the header has only the brand and the navigation (no «Web del autor» link)', async ({
    page,
  }) => {
    await page.goto('/');
    const links = headerOf(page).locator('a');
    await expect(links).toHaveCount(2);
    expect(await links.evaluateAll((all) => all.map((link) => link.getAttribute('href')))).toEqual([
      '/',
      '/',
    ]);
    await expect(page.getByText('Web del autor')).toHaveCount(0);
    // Ningún enlace a otro dominio en toda la página.
    await expect(page.locator('a[href^="http"], a[href^="//"], a[target]')).toHaveCount(0);
  });

  test('the footer shows the brand and the legal texts as <a> without href', async ({ page }) => {
    // Decisión del PR-01: «Aviso legal» y «Privacidad», sin destino hasta el PR-05.
    expect(ui.footer.legalLinks).toEqual([{ label: 'Aviso legal' }, { label: 'Privacidad' }]);
    await page.goto('/');
    const footer = footerOf(page);
    await expect(footer.locator('a')).toHaveCount(1 + ui.footer.legalLinks.length);
    await expect(footer.locator('a[href]')).toHaveCount(1);
    const legal = legalLinksOf(page);
    await expect(legal).toHaveText(ui.footer.legalLinks.map(({ label }) => label));
    for (const link of await legal.all()) {
      await expect(link).toBeVisible();
      await expect(link).not.toHaveAttribute('href', /.*/);
      // Sin destino no son enlaces ni se pueden enfocar.
      await expect(link).not.toHaveAttribute('tabindex', /.*/);
      await expect(link).not.toHaveAttribute('role', /.*/);
    }
    for (const { label } of ui.footer.legalLinks) {
      await expect(page.getByRole('link', { name: label })).toHaveCount(0);
      await expect(footer.getByText(label, { exact: true })).toHaveCount(1);
    }
  });

  test('keyboard focus goes skip link → brand → Inicio → footer brand and skips the legal texts', async ({
    page,
  }) => {
    await page.goto('/');
    const focused: (string | null)[][] = [];
    for (let index = 0; index < 6; index += 1) {
      await page.keyboard.press('Tab');
      focused.push(
        await page.evaluate(() => {
          const element = document.activeElement;
          if (!element || element === document.body) return ['body', null, null];
          const area = element.closest('header, main, footer')?.tagName.toLowerCase() ?? 'body';
          // Sin espacios: entre el cuadro y el nombre puede haber o no un espacio en el HTML.
          const text = element.textContent?.replace(/\s+/g, '') ?? '';
          return [area, text, element.getAttribute('href')];
        }),
      );
    }
    const squash = (text: string) => text.replace(/\s+/g, '');
    const brand = squash(`${ui.brand.initials}${ui.brand.name}`);
    expect(focused.slice(0, 4)).toEqual([
      ['body', squash(ui.skipLink), '#contenido'],
      ['header', brand, '/'],
      ['header', 'Inicio', '/'],
      ['footer', brand, '/'],
    ]);
    // Después solo puede salir del documento: los textos legales no reciben el foco.
    for (const [, text] of focused.slice(4)) {
      expect(ui.footer.legalLinks.map(({ label }) => squash(label))).not.toContain(text);
    }
  });
});

test.describe('header styles like the mockup', () => {
  test('is fixed at the top, full width, above the content and below the skip link', async ({
    page,
  }) => {
    await page.goto('/');
    const header = headerOf(page);
    const style = await stylesOf(header, ['position', 'top', 'left', 'right', 'z-index']);
    expect(style.position).toBe('fixed');
    expect(style.top).toBe('0px');
    expect(style.left).toBe('0px');
    expect(style.right).toBe('0px');
    const box = await header.boundingBox();
    const clientWidth = await page.evaluate(() => document.documentElement.clientWidth);
    expect(box?.x).toBe(0);
    expect(box?.y).toBe(0);
    expect(Math.abs((box?.width ?? 0) - clientWidth)).toBeLessThanOrEqual(0.5);

    // Al bajar, la cabecera sigue arriba y tapa el contenido que pasa por debajo.
    await makeScrollable(page);
    await scrollToY(page, 300);
    expect((await header.boundingBox())?.y).toBe(0);
    const onTop = await page.evaluate(() => {
      const hit = document.elementFromPoint(window.innerWidth / 2, 5);
      return hit?.closest('header') !== null && hit?.closest('header') !== undefined;
    });
    expect(onTop).toBe(true);
    await scrollToY(page, 0);

    // El enlace de salto, enfocado, queda por encima de la cabecera.
    await page.keyboard.press('Tab');
    const skip = page.getByRole('link', { name: ui.skipLink, exact: true });
    await expect(skip).toBeFocused();
    await expect
      .poll(() =>
        skip.evaluate((element) => {
          const box = element.getBoundingClientRect();
          const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
          return hit === element || element.contains(hit);
        }),
      )
      .toBe(true);
  });

  test('does not cover the h1 of the page at the top', async ({ page }) => {
    await page.goto('/');
    const heading = page.getByRole('main').getByRole('heading', { level: 1 });
    const covered = await heading.evaluate((element) => {
      const box = element.getBoundingClientRect();
      const hit = document.elementFromPoint(box.left + 2, box.top + box.height / 2);
      return hit !== element && !element.contains(hit);
    });
    expect(covered).toBe(false);
    // Entero por debajo de la cabecera: ni la parte transparente del degradado lo pisa.
    await expect(headerOf(page)).toHaveCount(1);
    const header = await headerOf(page).boundingBox();
    const box = await heading.boundingBox();
    expect(header, 'la página no tiene cabecera').not.toBeNull();
    expect(box?.y ?? 0).toBeGreaterThanOrEqual((header?.y ?? 0) + (header?.height ?? 0) - 0.5);
  });

  test('has the height of the mockup for this width', async ({ page }) => {
    await page.goto('/');
    const width = page.viewportSize()?.width ?? 0;
    const expected = layoutFor(width);
    // 82 px a 1440 y 68 px a 390.
    expect(expected.headerHeight).toBe(
      width === 1440 ? 82 : width === 390 ? 68 : expected.headerHeight,
    );
    const box = await headerOf(page).boundingBox();
    expect(Math.abs((box?.height ?? 0) - expected.headerHeight)).toBeLessThanOrEqual(0.5);
    const inner = headerBrandOf(page).locator('xpath=..');
    const style = await stylesOf(inner, ['min-height']);
    expectPx(style['min-height'], expected.headerHeight, 'min-height de la rejilla');
  });

  for (const [width, height] of [
    [1440, 82],
    [833, 82],
    [831, 72],
    [673, 72],
    [671, 68],
    [390, 68],
    [320, 68],
  ] as const) {
    test(`is ${height} px tall at ${width} px wide (cuts at 52rem and 42rem)`, async ({ page }) => {
      await page.setViewportSize({ width, height: 800 });
      await page.goto('/');
      const box = await headerOf(page).boundingBox();
      expect(Math.abs((box?.height ?? 0) - height)).toBeLessThanOrEqual(0.5);
      const expected = layoutFor(width);
      const brand = await stylesOf(headerBrandOf(page), ['font-size']);
      expectPx(brand['font-size'], expected.brandFontSize, `marca a ${width}px`);
      const inner = await stylesOf(headerBrandOf(page).locator('xpath=..'), [
        'grid-template-columns',
      ]);
      expect(inner['grid-template-columns'].trim().split(/\s+/)).toHaveLength(expected.columns);
      // El cuadro de las iniciales no se encoge, ni siquiera a 320 px.
      const mark = await markOf(headerBrandOf(page)).boundingBox();
      expect(
        Math.abs((mark?.width ?? 0) - expected.markSize),
        `cuadro a ${width}px`,
      ).toBeLessThanOrEqual(0.5);
      expect(
        Math.abs((mark?.height ?? 0) - expected.markSize),
        `cuadro a ${width}px`,
      ).toBeLessThanOrEqual(0.5);
      // Nada se sale por la derecha, ni siquiera a 320 px.
      const nav = await navOf(page).boundingBox();
      const clientWidth = await page.evaluate(() => document.documentElement.clientWidth);
      expect((nav?.x ?? 0) + (nav?.width ?? 0)).toBeLessThanOrEqual(clientWidth);
      const scroll = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        clientWidth: document.documentElement.clientWidth,
      }));
      expect(scroll.scrollWidth).toBeLessThanOrEqual(scroll.clientWidth);
    });
  }

  test('at exactly 672 px (42rem) height, grid and brand come from the same cut', async ({
    page,
  }) => {
    // El mockup usa max-width (hasta 42rem incluido); las variantes max-*: de Tailwind usan
    // «width <». Si la altura sale de un corte y la rejilla o la marca del otro, a 672 px la
    // cabecera mezcla los dos diseños. Vale cualquiera de los dos, pero entero.
    await page.setViewportSize({ width: 672, height: 800 });
    await page.goto('/');
    await expect(headerOf(page)).toHaveCount(1);
    const header = await headerOf(page).boundingBox();
    const brand = await stylesOf(headerBrandOf(page), ['font-size']);
    const inner = await stylesOf(headerBrandOf(page).locator('xpath=..'), [
      'grid-template-columns',
    ]);
    const mark = await markOf(headerBrandOf(page)).boundingBox();
    const actual = {
      height: Math.round((header?.height ?? 0) * 10) / 10,
      columns: inner['grid-template-columns'].trim().split(/\s+/).length,
      brandFontSize: px(brand['font-size']),
      markSize: Math.round((mark?.width ?? 0) * 10) / 10,
    };
    const matches = (layout: typeof desktopLayout) =>
      Math.abs(actual.height - layout.headerHeight) <= 0.5 &&
      actual.columns === layout.columns &&
      Math.abs(actual.brandFontSize - layout.brandFontSize) <= 0.05 &&
      Math.abs(actual.markSize - layout.markSize) <= 0.5;
    expect(matches(mobileLayout) || matches(tabletLayout), JSON.stringify(actual)).toBe(true);
  });

  test('centers the header and footer content on screens wider than 108rem (1920 px)', async ({
    page,
  }) => {
    // A 1440 px no se nota el max-width: a 1920 la rejilla (108rem) y el pie (75rem) se centran.
    await page.setViewportSize({ width: 1920, height: 900 });
    await page.goto('/');
    await expect(headerOf(page)).toHaveCount(1);
    const clientWidth = await page.evaluate(() => document.documentElement.clientWidth);
    const gutter = gutterFor(await page.evaluate(() => window.innerWidth));

    const header = await headerOf(page).boundingBox();
    expect(Math.abs((header?.width ?? 0) - clientWidth)).toBeLessThanOrEqual(0.5);
    const inner = await headerBrandOf(page).locator('xpath=..').boundingBox();
    const innerX = (clientWidth - headerMaxWidth) / 2;
    expect(Math.abs((inner?.width ?? 0) - headerMaxWidth)).toBeLessThanOrEqual(0.5);
    expect(Math.abs((inner?.x ?? 0) - innerX)).toBeLessThanOrEqual(0.5);
    // La marca, en el gutter de la rejilla centrada (200 px en el mockup).
    const brand = await headerBrandOf(page).boundingBox();
    expect(Math.abs((brand?.x ?? 0) - (innerX + gutter))).toBeLessThanOrEqual(0.5);
    const nav = await navOf(page).boundingBox();
    expect(Math.abs((nav?.x ?? 0) + (nav?.width ?? 0) / 2 - clientWidth / 2)).toBeLessThanOrEqual(
      1,
    );

    // La marca del pie, al principio del contenedor centrado (360 px en el mockup).
    const footerBrand = await footerBrandOf(page).boundingBox();
    expect(
      Math.abs((footerBrand?.x ?? 0) - (clientWidth - containerWidth) / 2),
    ).toBeLessThanOrEqual(0.5);
  });

  test('lays out brand and navigation on the grid of the mockup', async ({ page }) => {
    await page.goto('/');
    const width = page.viewportSize()?.width ?? 0;
    const expected = layoutFor(width);
    const brand = headerBrandOf(page);
    const inner = brand.locator('xpath=..');
    // La rejilla contiene la marca y la navegación.
    await expect(inner.getByRole('navigation', { name: ui.nav.label, exact: true })).toHaveCount(1);
    const style = await stylesOf(inner, [
      'display',
      'grid-template-columns',
      'align-items',
      'column-gap',
      'max-width',
      'padding-left',
      'padding-right',
    ]);
    expect(style.display).toBe('grid');
    expect(style['align-items']).toBe('center');
    expectPx(style['column-gap'], expected.columnGap, 'gap de la rejilla');
    expectPx(style['max-width'], headerMaxWidth, 'max-width de la rejilla');
    const tracks = style['grid-template-columns'].trim().split(/\s+/).map(px);
    expect(tracks).toHaveLength(expected.columns);
    if (expected.columns === 3) {
      // 1fr auto 1fr: las dos columnas laterales iguales.
      expect(Math.abs(tracks[0] - tracks[2])).toBeLessThanOrEqual(0.5);
    }

    const { innerWidth, clientWidth } = await page.evaluate(() => ({
      innerWidth: window.innerWidth,
      clientWidth: document.documentElement.clientWidth,
    }));
    const gutter = gutterFor(innerWidth);
    expectPx(style['padding-left'], gutter, 'padding-inline izquierdo', 0.5);
    expectPx(style['padding-right'], gutter, 'padding-inline derecho', 0.5);

    const header = await headerOf(page).boundingBox();
    const brandBox = await brand.boundingBox();
    const navBox = await navOf(page).boundingBox();
    if (!header || !brandBox || !navBox) throw new Error('Cabecera, marca o navegación sin caja');
    // Marca a la izquierda, en el gutter.
    expect(Math.abs(brandBox.x - gutter)).toBeLessThanOrEqual(0.5);
    if (expected.columns === 3) {
      // Navegación centrada en la cabecera.
      expect(Math.abs(navBox.x + navBox.width / 2 - clientWidth / 2)).toBeLessThanOrEqual(1);
    } else {
      // En móvil (1fr auto), la navegación queda a la derecha, en el gutter.
      expect(Math.abs(navBox.x + navBox.width - (clientWidth - gutter))).toBeLessThanOrEqual(1);
    }
    // Las dos centradas en vertical.
    const middle = header.y + header.height / 2;
    expect(Math.abs(brandBox.y + brandBox.height / 2 - middle)).toBeLessThanOrEqual(1);
    expect(Math.abs(navBox.y + navBox.height / 2 - middle)).toBeLessThanOrEqual(1);
  });

  test('has the dark gradient of the mockup at the top of the page', async ({ page }) => {
    await page.goto('/');
    await expect.poll(() => headerStateOf(page)).toBe('gradient');
  });

  test('styles the brand like the mockup: uppercase 600 with .17em tracking', async ({ page }) => {
    await page.goto('/');
    const expected = layoutFor(page.viewportSize()?.width ?? 0);
    for (const brand of [headerBrandOf(page), footerBrandOf(page)]) {
      const style = await stylesOf(brand, [
        'display',
        'align-items',
        'column-gap',
        'color',
        'font-family',
        'font-size',
        'font-weight',
        'letter-spacing',
        'text-transform',
        'white-space',
      ]);
      // inline-flex en el mockup; dentro de la rejilla o del flex del pie se calcula como flex.
      expect(['inline-flex', 'flex']).toContain(style.display);
      expect(style['align-items']).toBe('center');
      expectPx(style['column-gap'], expected.brandGap, 'gap de la marca');
      expectColor(style.color, colors.paper, 'color de la marca');
      expect(style['font-family'].split(',')[0].trim().replace(/['"]/g, '')).toBe('DM Sans');
      // 12 px a 1440 y 10.88 px a 390.
      expectPx(style['font-size'], expected.brandFontSize, 'tamaño de la marca');
      expect(style['font-weight']).toBe('600');
      expectPx(
        style['letter-spacing'],
        expected.brandFontSize * 0.17,
        'tracking de la marca',
        0.01,
      );
      expect(style['text-transform']).toBe('uppercase');
      expect(style['white-space']).toBe('nowrap');
    }
  });

  test('styles the «ML» mark like the mockup: rose serif in a bordered square', async ({
    page,
  }) => {
    await page.goto('/');
    const expected = layoutFor(page.viewportSize()?.width ?? 0);
    for (const brand of [headerBrandOf(page), footerBrandOf(page)]) {
      const mark = markOf(brand);
      const style = await stylesOf(mark, [
        'color',
        'font-family',
        'font-size',
        'line-height',
        'letter-spacing',
        'border-top-width',
        'border-right-width',
        'border-bottom-width',
        'border-left-width',
        'border-top-style',
        'border-top-color',
        'border-left-color',
      ]);
      expectColor(style.color, colors.rose, 'color del cuadro');
      expect(style['font-family'].split(',')[0].trim().replace(/['"]/g, '')).toBe(
        'Instrument Serif',
      );
      expectPx(style['font-size'], expected.markFontSize, 'tamaño del cuadro');
      // line-height 1
      expectPx(style['line-height'], expected.markFontSize, 'interlineado del cuadro', 0.1);
      expectPx(style['letter-spacing'], expected.markFontSize * -0.07, 'tracking del cuadro', 0.01);
      for (const side of ['top', 'right', 'bottom', 'left']) {
        expect(style[`border-${side}-width`]).toBe('1px');
      }
      expect(style['border-top-style']).toBe('solid');
      expectColor(style['border-top-color'], colors.markBorder, 'borde del cuadro');
      expectColor(style['border-left-color'], colors.markBorder, 'borde del cuadro');

      const box = await mark.boundingBox();
      expect(Math.abs((box?.width ?? 0) - expected.markSize)).toBeLessThanOrEqual(0.5);
      expect(Math.abs((box?.height ?? 0) - expected.markSize)).toBeLessThanOrEqual(0.5);
      // Las iniciales, centradas en el cuadro.
      const offset = await mark.evaluate((element) => {
        const range = document.createRange();
        range.selectNodeContents(element);
        const text = range.getBoundingClientRect();
        const box = element.getBoundingClientRect();
        return {
          x: text.left + text.width / 2 - (box.left + box.width / 2),
          y: text.top + text.height / 2 - (box.top + box.height / 2),
        };
      });
      expect(Math.abs(offset.x)).toBeLessThanOrEqual(1.5);
      expect(Math.abs(offset.y)).toBeLessThanOrEqual(1.5);
    }
  });

  test('styles the current nav link: paper, 14 px, 44 px tall, with the rose dot', async ({
    page,
  }) => {
    await page.goto('/');
    const home = navOf(page).getByRole('link', { name: 'Inicio', exact: true });
    const style = await stylesOf(home, [
      'display',
      'align-items',
      'position',
      'min-height',
      'padding-left',
      'padding-right',
      'color',
      'font-size',
      'font-family',
      'font-weight',
      'line-height',
      'text-decoration-line',
    ]);
    // Hereda la letra del cuerpo, como en el mockup: DM Sans 400 con interlineado 1.6.
    expect(style['font-family'].split(',')[0].trim().replace(/['"]/g, '')).toBe('DM Sans');
    expect(style['font-weight']).toBe('400');
    expectPx(style['line-height'], navFontSize * 1.6, 'interlineado del enlace', 0.05);
    expect(style['text-decoration-line']).toBe('none');
    expect(style.display).toBe('flex');
    expect(style['align-items']).toBe('center');
    expectPx(style['min-height'], touchTarget, 'min-height del enlace');
    expectPx(style['padding-left'], 4.8, 'padding-inline del enlace');
    expectPx(style['padding-right'], 4.8, 'padding-inline del enlace');
    // El enlace actual va en paper, como en el mockup (.site-nav a[aria-current]).
    expectColor(style.color, colors.paper, 'color del enlace actual');
    expectPx(style['font-size'], navFontSize, 'tamaño del enlace');

    const dot = await currentDotOf(home);
    expect(dot, 'el enlace actual no tiene el punto rosa').not.toBeNull();
    if (!dot) return;
    expect(Math.abs(dot.width - dotSize)).toBeLessThanOrEqual(0.1);
    expect(Math.abs(dot.height - dotSize)).toBeLessThanOrEqual(0.1);
    // Redondo: radio de al menos la mitad del lado.
    expect(dot.radius).toBeGreaterThanOrEqual(dotSize / 2 - 0.01);
    expect(Math.abs(dot.centerOffset)).toBeLessThanOrEqual(0.5);
    expect(Math.abs(dot.bottom - dotBottom)).toBeLessThanOrEqual(0.3);
  });

  test('styles a nav link that is not current: muted, 14 px, paper on hover, without dot', async ({
    page,
  }) => {
    await page.goto('/');
    const home = navOf(page).getByRole('link', { name: 'Inicio', exact: true });
    // El estilo de «actual» depende de aria-current (el script de navegación lo moverá entre
    // secciones): sin el atributo, el enlace es uno normal.
    await home.evaluate((element) => element.removeAttribute('aria-current'));
    await page.mouse.move(0, 0);
    await expect
      .poll(async () => isColor((await stylesOf(home, ['color'])).color, colors.muted))
      .toBe(true);
    expectPx((await stylesOf(home, ['font-size']))['font-size'], navFontSize, 'tamaño del enlace');
    expect(await currentDotOf(home)).toBeNull();

    await home.hover();
    await expect
      .poll(async () => isColor((await stylesOf(home, ['color'])).color, colors.paper))
      .toBe(true);
  });

  test('has touch areas of at least 44 px on the brand and the navigation', async ({ page }) => {
    await page.goto('/');
    const width = page.viewportSize()?.width ?? 0;
    const home = navOf(page).getByRole('link', { name: 'Inicio', exact: true });
    const homeBox = await home.boundingBox();
    expect(homeBox?.height ?? 0).toBeGreaterThanOrEqual(touchTarget - 0.01);
    if (width <= 672) {
      // Por debajo de 42rem: marca y enlaces con 2.75rem como mínimo.
      expect(homeBox?.width ?? 0).toBeGreaterThanOrEqual(touchTarget - 0.01);
      const homeStyle = await stylesOf(home, ['min-width', 'justify-content']);
      expectPx(homeStyle['min-width'], touchTarget, 'min-width del enlace');
      expect(homeStyle['justify-content']).toBe('center');
      for (const brand of [headerBrandOf(page), footerBrandOf(page)]) {
        const box = await brand.boundingBox();
        expect(box?.height ?? 0).toBeGreaterThanOrEqual(touchTarget - 0.01);
        expectPx((await stylesOf(brand, ['min-height']))['min-height'], touchTarget, 'marca');
      }
    }
  });
});

test.describe('footer styles like the mockup', () => {
  test('has the #0c090a background, the top line and the padding of the mockup', async ({
    page,
  }) => {
    await page.goto('/');
    const style = await stylesOf(footerOf(page), [
      'background-color',
      'border-top-width',
      'border-top-style',
      'border-top-color',
      'padding-top',
      'padding-bottom',
      'padding-left',
      'padding-right',
    ]);
    expectColor(style['background-color'], colors.footer, 'fondo del pie');
    expect(style['border-top-width']).toBe('1px');
    expect(style['border-top-style']).toBe('solid');
    expectColor(style['border-top-color'], colors.line, 'borde superior del pie');
    expectPx(style['padding-top'], footerPaddingBlock, 'padding superior del pie');
    expectPx(style['padding-bottom'], footerPaddingBlock, 'padding inferior del pie');
    const innerWidth = await page.evaluate(() => window.innerWidth);
    expectPx(style['padding-left'], gutterFor(innerWidth), 'gutter del pie', 0.5);
    expectPx(style['padding-right'], gutterFor(innerWidth), 'gutter del pie', 0.5);
  });

  test('lays out brand and legal texts in a centered container with space between', async ({
    page,
  }) => {
    await page.goto('/');
    const brand = footerBrandOf(page);
    const inner = brand.locator('xpath=..');
    const style = await stylesOf(inner, [
      'display',
      'justify-content',
      'align-items',
      'flex-wrap',
      'max-width',
      'row-gap',
      'column-gap',
    ]);
    expect(style.display).toBe('flex');
    expect(style['justify-content']).toBe('space-between');
    expect(style['align-items']).toBe('center');
    expect(style['flex-wrap']).toBe('wrap');
    expectPx(style['max-width'], containerWidth, 'max-width del pie');
    expectPx(style['row-gap'], 8, 'gap vertical del pie');
    expectPx(style['column-gap'], 16, 'gap horizontal del pie');

    const footer = await footerOf(page).boundingBox();
    const innerBox = await inner.boundingBox();
    const brandBox = await brand.boundingBox();
    const legal = legalLinksOf(page);
    const lastBox = await legal.last().boundingBox();
    if (!footer || !innerBox || !brandBox || !lastBox) throw new Error('Pie sin caja');
    const innerWidth = await page.evaluate(() => window.innerWidth);
    const gutter = gutterFor(innerWidth);
    // Ancho: el contenedor (75rem) o lo que deja el gutter, centrado en el pie.
    const expectedWidth = Math.min(containerWidth, footer.width - 2 * gutter);
    expect(Math.abs(innerBox.width - expectedWidth)).toBeLessThanOrEqual(0.5);
    expect(
      Math.abs(innerBox.x - (footer.x + (footer.width - expectedWidth) / 2)),
    ).toBeLessThanOrEqual(0.5);
    // Marca al principio y textos legales al final.
    expect(Math.abs(brandBox.x - innerBox.x)).toBeLessThanOrEqual(0.5);
    expect(Math.abs(lastBox.x + lastBox.width - (innerBox.x + innerBox.width))).toBeLessThanOrEqual(
      0.5,
    );
    // El pie va después del contenido, al final de la página.
    const mainBox = await page.getByRole('main').boundingBox();
    expect(footer.y).toBeGreaterThanOrEqual((mainBox?.y ?? 0) + (mainBox?.height ?? 0) - 0.5);
  });

  test('shows the legal texts in muted at 14 px', async ({ page }) => {
    await page.goto('/');
    const legal = legalLinksOf(page);
    await expect(legal).toHaveCount(ui.footer.legalLinks.length);
    for (const link of await legal.all()) {
      const style = await stylesOf(link, [
        'color',
        'font-size',
        'font-family',
        'font-weight',
        'line-height',
        'text-decoration-line',
      ]);
      expectColor(style.color, colors.muted, 'color del texto legal');
      expectPx(style['font-size'], navFontSize, 'tamaño del texto legal');
      expect(style['font-family'].split(',')[0].trim().replace(/['"]/g, '')).toBe('DM Sans');
      expect(style['font-weight']).toBe('400');
      expectPx(style['line-height'], navFontSize * 1.6, 'interlineado del texto legal', 0.05);
      expect(style['text-decoration-line']).toBe('none');
    }
  });

  test('has the height of the mockup: legal texts with .55rem of padding-block', async ({
    page,
  }) => {
    // Mockup (.footer a:last-child): padding-block .55rem y, hasta 42rem, min-height 2.75rem.
    // Pie medido en el mockup: 77.77 px a 1440 y 81.78 px a 390, en una sola fila.
    await page.goto('/');
    const width = page.viewportSize()?.width ?? 0;
    const mobile = width <= 672;
    const legal = legalLinksOf(page);
    await expect(legal).toHaveCount(ui.footer.legalLinks.length);
    for (const link of await legal.all()) {
      const style = await stylesOf(link, ['padding-top', 'padding-bottom']);
      expectPx(style['padding-top'], 8.8, 'padding superior del texto legal');
      expectPx(style['padding-bottom'], 8.8, 'padding inferior del texto legal');
      const box = await link.boundingBox();
      // 22.4 de línea + 17.6 de padding = 40 px; 44 px en móvil.
      expect(Math.abs((box?.height ?? 0) - (mobile ? touchTarget : 40))).toBeLessThanOrEqual(0.5);
    }
    const footer = await footerOf(page).boundingBox();
    expect(Math.abs((footer?.height ?? 0) - (mobile ? 81.78 : 77.77))).toBeLessThanOrEqual(0.5);
  });
});

test.describe('header on scroll', () => {
  test('with JavaScript, turns opaque ink with the bottom line after scrolling more than 40 px', async ({
    page,
  }) => {
    test.skip(!isJsProject(), 'la mejora necesita JavaScript');
    await page.goto('/');
    await makeScrollable(page);
    await expect.poll(() => headerStateOf(page)).toBe('gradient');

    // En el umbral (40 px) todavía no cambia.
    await scrollToY(page, 40);
    await page.waitForTimeout(500);
    expect(await headerStateOf(page)).toBe('gradient');

    await scrollToY(page, 41);
    await expect.poll(() => headerStateOf(page)).toBe('opaque');

    await scrollToY(page, 600);
    await expect.poll(() => headerStateOf(page)).toBe('opaque');
    // Sigue a la vista: no se oculta al bajar ni se desplaza.
    const shown = await stylesOf(headerOf(page), [
      'opacity',
      'visibility',
      'transform',
      'translate',
    ]);
    expect(shown).toEqual({
      opacity: '1',
      visibility: 'visible',
      transform: 'none',
      translate: 'none',
    });
    expect((await headerOf(page).boundingBox())?.y).toBe(0);
    // El script solo cambia un estado (clase o atributo data-*): los colores los ponen las
    // clases de Tailwind, no un style escrito desde JavaScript.
    await expect(headerOf(page)).not.toHaveAttribute('style', /.*/);

    // Al volver arriba recupera el degradado.
    await scrollToY(page, 0);
    await expect.poll(() => headerStateOf(page)).toBe('gradient');
  });

  test('with JavaScript, the opaque header keeps its height and its content', async ({ page }) => {
    test.skip(!isJsProject(), 'la mejora necesita JavaScript');
    await page.goto('/');
    const before = {
      text: await headerOf(page).innerText(),
      height: (await headerOf(page).boundingBox())?.height ?? 0,
    };
    await makeScrollable(page);
    await scrollToY(page, 200);
    await expect.poll(() => headerStateOf(page)).toBe('opaque');
    expect(await headerOf(page).innerText()).toBe(before.text);
    // Como mucho, 1 px más si la línea es un borde.
    const after = (await headerOf(page).boundingBox())?.height ?? 0;
    expect(after - before.height).toBeGreaterThanOrEqual(0);
    expect(after - before.height).toBeLessThanOrEqual(1);
  });

  test('without JavaScript, keeps the gradient when scrolling', async ({ page }) => {
    test.skip(isJsProject(), 'solo sin JavaScript');
    await page.goto('/');
    await makeScrollable(page);
    await scrollToY(page, 600);
    await page.waitForTimeout(500);
    expect(await headerStateOf(page)).toBe('gradient');
  });

  test('loads and scrolls without errors or failed requests, with and without JavaScript', async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('console', (message) => {
      if (message.type() === 'error') errors.push(message.text());
    });
    // Ningún recurso de la página (hoja de estilos, script de la cabecera, tipografías) falla.
    page.on('requestfailed', (request) => errors.push(`falló ${request.url()}`));
    page.on('response', (response) => {
      if (response.status() >= 400) errors.push(`${response.status()} ${response.url()}`);
    });
    await page.goto('/');
    await page.waitForLoadState('networkidle');
    await expect(headerOf(page)).toHaveCount(1);
    await makeScrollable(page);
    for (const y of [10, 41, 300, 0]) await scrollToY(page, y);
    await expect.poll(() => headerStateOf(page)).toBe('gradient');
    await page.waitForLoadState('networkidle');
    expect(errors).toEqual([]);
  });
});

test.describe('reduced motion', () => {
  test('the header animates its background like the mockup when motion is allowed', async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await page.goto('/');
    const style = await stylesOf(headerOf(page), ['transition-property', 'transition-duration']);
    const properties = style['transition-property'].split(',').map((name) => name.trim());
    const durations = style['transition-duration'].split(',').map(px);
    const index = properties.findIndex((name) =>
      ['all', 'background', 'background-color'].includes(name),
    );
    expect(index, `transition-property: ${style['transition-property']}`).toBeGreaterThan(-1);
    // .3s en el mockup.
    expect(durations[index % durations.length]).toBeCloseTo(0.3, 5);

    // El enlace de la navegación cambia de color con .2s (mockup: transition: color .2s).
    const home = navOf(page).getByRole('link', { name: 'Inicio', exact: true });
    const link = await stylesOf(home, ['transition-property', 'transition-duration']);
    const linkProperties = link['transition-property'].split(',').map((name) => name.trim());
    const linkDurations = link['transition-duration'].split(',').map(px);
    const colorIndex = linkProperties.findIndex((name) => ['all', 'color'].includes(name));
    expect(colorIndex, `transition-property: ${link['transition-property']}`).toBeGreaterThan(-1);
    expect(linkDurations[colorIndex % linkDurations.length]).toBeCloseTo(0.2, 5);
  });

  test('header, brand and navigation have no transitions with prefers-reduced-motion', async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/');
    const targets = [
      headerOf(page),
      headerBrandOf(page),
      navOf(page).getByRole('link', { name: 'Inicio', exact: true }),
      footerBrandOf(page),
      ...(await legalLinksOf(page).all()),
    ];
    for (const target of targets) {
      const style = await stylesOf(target, ['transition-property', 'transition-duration']);
      expect(transitionsOff(style), JSON.stringify(style)).toBe(true);
    }
  });

  test('with JavaScript and reduced motion, the opaque header appears at once', async ({
    page,
  }) => {
    test.skip(!isJsProject(), 'la mejora necesita JavaScript');
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/');
    await makeScrollable(page);
    await expect.poll(() => headerStateOf(page)).toBe('gradient');
    // Se baja y se lee el estilo de la cabecera en cada fotograma durante 700 ms. Sin transición
    // (ni animación hecha con JavaScript) solo hay dos estados, el degradado y la cabecera opaca:
    // nunca un color intermedio. Con .3s de transición saldrían varios fotogramas intermedios.
    const frames = await page.evaluate(async (names) => {
      const header = document.querySelector('header');
      if (!header) return [];
      window.scrollTo({ top: 120, behavior: 'instant' });
      const styles: Record<string, string>[] = [];
      const start = performance.now();
      while (performance.now() - start < 700) {
        await new Promise((resolve) => requestAnimationFrame(resolve));
        const style = getComputedStyle(header);
        styles.push(Object.fromEntries(names.map((name) => [name, style.getPropertyValue(name)])));
      }
      return styles;
    }, headerStyleProps);
    const states = frames.map(stateOfHeaderStyle);
    expect(states.length).toBeGreaterThan(5);
    expect(states.at(-1)).toBe('opaque');
    expect(states.filter((state) => state !== 'gradient' && state !== 'opaque')).toEqual([]);
    // Una vez opaca, no vuelve atrás.
    expect(states.slice(states.indexOf('opaque'))).not.toContain('gradient');
  });
});

test.describe('self-hosted fonts', () => {
  test('loads DM Sans and Instrument Serif from the site itself', async ({ page, baseURL }) => {
    const origin = new URL(baseURL ?? '').origin;
    const fonts: { url: string; status: number; type: string }[] = [];
    page.on('response', (response) => {
      if (response.request().resourceType() === 'font')
        fonts.push({
          url: response.url(),
          status: response.status(),
          type: response.headers()['content-type'] ?? '',
        });
    });
    await page.goto('/');
    await page.waitForLoadState('networkidle');
    await page.evaluate(() => document.fonts.ready.then(() => undefined));

    // Las dos familias que usan la cabecera (marca en DM Sans, cuadro en Instrument Serif).
    const loaded = await page.evaluate(() =>
      [...document.fonts]
        .filter((face) => face.status === 'loaded')
        .map((face) => `${face.family.replace(/['"]/g, '')} ${face.style}`),
    );
    expect(loaded).toContain('DM Sans normal');
    expect(loaded).toContain('Instrument Serif normal');

    expect(fonts.length).toBeGreaterThanOrEqual(2);
    for (const font of fonts) {
      expect(new URL(font.url).origin, font.url).toBe(origin);
      expect(font.status, font.url).toBe(200);
      expect(new URL(font.url).pathname, font.url).toMatch(/\.woff2$/);
    }
  });

  test('makes no request to any other domain', async ({ page, baseURL }) => {
    const origin = new URL(baseURL ?? '').origin;
    const requests: string[] = [];
    page.on('request', (request) => requests.push(request.url()));
    await page.goto('/');
    await page.waitForLoadState('networkidle');
    if (isJsProject()) {
      // También después de que actúe el script de la cabecera.
      await makeScrollable(page);
      await scrollToY(page, 200);
      await page.waitForLoadState('networkidle');
    }
    const foreign = requests.filter((url) => {
      const { protocol, origin: requestOrigin } = new URL(url);
      return protocol !== 'data:' && protocol !== 'blob:' && requestOrigin !== origin;
    });
    expect(requests.length).toBeGreaterThan(0);
    expect(foreign).toEqual([]);
  });

  test('the served HTML links no stylesheet, font or script from other domains', async ({
    request,
  }) => {
    const html = await (await request.get('/')).text();
    const external = [...tagsOf(html, 'link'), ...tagsOf(html, 'script'), ...tagsOf(html, 'img')]
      .map((tag) => attrOf(tag, 'href') ?? attrOf(tag, 'src') ?? '')
      .filter((url) => /^(https?:)?\/\//i.test(url))
      // El canonical es absoluto a propósito y no se descarga.
      .filter((url) => url !== homeCanonical);
    expect(external).toEqual([]);
    expect(html).not.toMatch(/fonts\.(googleapis|gstatic)\.com/);
  });
});

// Cabecera y pie en el HTML tal cual lo sirve el sitio: sin ejecutar nada.
const blockOf = (html: string, tag: string): string[] =>
  [...html.matchAll(new RegExp(`<${tag}\\b[^>]*>([\\s\\S]*?)</${tag}>`, 'gi'))].map(
    (match) => match[0],
  );
const anchorsOf = (html: string) =>
  [...html.matchAll(/<a\b((?:[^>"']|"[^"]*"|'[^']*')*)>([\s\S]*?)<\/a>/gi)].map((match) => ({
    tag: `<a${match[1]}>`,
    text: decodeEntities(match[2].replace(/<[^>]+>/g, ' '))
      .replace(/\s+/g, ' ')
      .trim(),
  }));

test.describe('served HTML of the header and footer (no JavaScript involved)', () => {
  test('contains the header with the brand and the navigation before main', async ({ request }) => {
    const html = await (await request.get('/')).text();
    const headers = blockOf(html, 'header');
    expect(headers).toHaveLength(1);
    const header = headers[0];
    expect(html.indexOf(header)).toBeLessThan(html.search(/<main\b/i));

    const links = anchorsOf(header);
    expect(links).toHaveLength(2);
    const [brand, home] = links;
    expect(attrOf(brand.tag, 'href')).toBe('/');
    expect(decodeEntities(attrOf(brand.tag, 'aria-label') ?? '')).toBe(ui.brand.label);
    expect(brand.text.replace(/\s+/g, '')).toBe(
      `${ui.brand.initials}${ui.brand.name}`.replace(/\s+/g, ''),
    );
    expect(brand.tag).not.toMatch(/\saria-current\b/);

    const navs = tagsOf(header, 'nav');
    expect(navs).toHaveLength(1);
    expect(decodeEntities(attrOf(navs[0], 'aria-label') ?? '')).toBe(ui.nav.label);
    expect(home).toEqual({ tag: home.tag, text: 'Inicio' });
    expect(attrOf(home.tag, 'href')).toBe('/');
    expect(attrOf(home.tag, 'aria-current')).toBe('page');
    // El enlace de la navegación está dentro de <nav>.
    const nav = blockOf(header, 'nav')[0] ?? '';
    expect(anchorsOf(nav).map(({ text }) => text)).toEqual(['Inicio']);
  });

  test('contains the footer with the brand and the legal texts without href after main', async ({
    request,
  }) => {
    const html = await (await request.get('/')).text();
    const footers = blockOf(html, 'footer');
    expect(footers).toHaveLength(1);
    const footer = footers[0];
    expect(html.indexOf(footer)).toBeGreaterThan(html.search(/<\/main>/i));

    const links = anchorsOf(footer);
    expect(links).toHaveLength(1 + ui.footer.legalLinks.length);
    const [brand, ...legal] = links;
    expect(attrOf(brand.tag, 'href')).toBe('/');
    expect(decodeEntities(attrOf(brand.tag, 'aria-label') ?? '')).toBe(ui.brand.label);
    expect(brand.text.replace(/\s+/g, '')).toBe(
      `${ui.brand.initials}${ui.brand.name}`.replace(/\s+/g, ''),
    );
    expect(legal.map(({ text }) => text)).toEqual(['Aviso legal', 'Privacidad']);
    for (const { tag } of legal) {
      expect(attrOf(tag, 'href'), tag).toBeUndefined();
      expect(tag).not.toMatch(/\shref\b/i);
    }
  });

  test('the brand mark is hidden from assistive technology', async ({ request }) => {
    const html = await (await request.get('/')).text();
    for (const block of [blockOf(html, 'header')[0] ?? '', blockOf(html, 'footer')[0] ?? '']) {
      const brand = anchorsOf(block)[0];
      expect(brand).toBeDefined();
      const hidden = [
        ...block.matchAll(/<(\w+)\b([^>]*\baria-hidden\s*=\s*["']true["'][^>]*)>([^<]*)</gi),
      ].map((match) => match[3].trim());
      expect(hidden).toContain(ui.brand.initials);
    }
  });
});

test.describe('header and footer without JavaScript', () => {
  test('show the same accessible structure with and without JavaScript', async ({ browser }) => {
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
      for (const target of [withJsPage, noJsPage]) {
        await expect(headerOf(target)).toHaveCount(1);
        await expect(footerOf(target)).toHaveCount(1);
      }
      const snapshot = async (target: Page) => ({
        header: await headerOf(target).ariaSnapshot(),
        footer: await footerOf(target).ariaSnapshot(),
        headerText: await headerOf(target).innerText(),
        footerText: await footerOf(target).innerText(),
      });
      const withJs = await snapshot(withJsPage);
      const withoutJs = await snapshot(noJsPage);
      expect(withoutJs).toEqual(withJs);
      expect(withoutJs.header).toContain(`navigation "${ui.nav.label}"`);
      expect(withoutJs.header).toContain('link "Inicio"');
      expect(withoutJs.header).toContain(`link "${ui.brand.label}"`);
      for (const { label } of ui.footer.legalLinks) expect(withoutJs.footer).toContain(label);
    } finally {
      await withJsContext.close();
      await noJsContext.close();
    }
  });
});

// Página 404 (src/pages/404.astro): `astro preview` sirve dist/404.html con estado 404 para
// cualquier ruta que no existe. Corre en los cuatro proyectos (390 y 1440 px, con y sin JS).
// También sin barra final, con mayúsculas, tilde y parámetros: el canonical no sale de la petición.
const missingPaths = [
  '/esta-pagina-no-existe/',
  '/relatos/no-existe/',
  '/no-existe.html',
  '/Página-Inexistente?origen=enlace-roto',
];
const missingPath = missingPaths[0];
const notFoundCanonical = new URL('/404/', site).href;

test.describe('404 page (a URL that does not exist)', () => {
  test('answers with status 404 and an HTML document', async ({ page }) => {
    const response = await page.goto(missingPath);
    expect(response?.status()).toBe(404);
    expect(response?.headers()['content-type']).toMatch(/^text\/html/);
  });

  test('shows the site 404 page for any missing URL, not a server error text', async ({ page }) => {
    for (const url of missingPaths) {
      const response = await page.goto(url);
      expect(response?.status(), url).toBe(404);
      await expect(page.locator('h1'), url).toHaveText(ui.notFound.heading);
      await expect(page.locator('html'), url).toHaveAttribute('lang', 'es');
    }
  });

  test('has the 404 title from ui.json, different from the home title, only once', async ({
    page,
  }) => {
    await page.goto(missingPath);
    await expect(page).toHaveTitle(ui.notFound.title);
    expect(ui.notFound.title).not.toBe(ui.home.title);
    await expect(page.locator('title')).toHaveCount(1);
  });

  test('has a single meta description with the 404 text from ui.json', async ({ page }) => {
    await page.goto(missingPath);
    const description = page.locator('meta[name="description"]');
    await expect(description).toHaveCount(1);
    await expect(description).toHaveAttribute('content', ui.notFound.description);
    expect(ui.notFound.description).not.toBe(ui.home.description);
  });

  test('has a single absolute canonical that points to the 404 page on the configured site', async ({
    page,
  }) => {
    await page.goto(missingPath);
    const canonical = page.locator('link[rel="canonical"]');
    await expect(canonical).toHaveCount(1);
    const href = await canonical.getAttribute('href');
    expect(href).toBe(notFoundCanonical);
    expect(href).toMatch(/^https:\/\//);
    // No es la URL que se pidió ni la del servidor de preview ni la de la portada.
    expect(href).not.toContain('localhost');
    expect(href).not.toContain('esta-pagina-no-existe');
    expect(href).not.toBe(homeCanonical);
  });

  test('shows a single h1 and the text from ui.json inside main', async ({ page }) => {
    await page.goto(missingPath);
    await expect(page.locator('main')).toHaveCount(1);
    await expect(page.locator('h1')).toHaveCount(1);
    const heading = page.getByRole('main').getByRole('heading', { level: 1 });
    await expect(heading).toHaveText(ui.notFound.heading);
    await expect(heading).toBeVisible();
    const text = page.getByRole('main').getByText(ui.notFound.text, { exact: true });
    await expect(text).toHaveCount(1);
    await expect(text).toBeVisible();
    // No es la portada provisional.
    await expect(page.getByText(ui.home.heading, { exact: true })).toHaveCount(0);
    await expect(page.getByText(ui.home.text, { exact: true })).toHaveCount(0);
  });

  test('shows the heading, the text and the link for real: opaque and inside the viewport', async ({
    page,
  }) => {
    await page.goto(missingPath);
    const width = page.viewportSize()?.width ?? 0;
    const main = page.getByRole('main');
    const targets = [
      main.getByRole('heading', { level: 1 }),
      main.getByText(ui.notFound.text, { exact: true }),
      main.getByRole('link', { name: ui.notFound.homeLink, exact: true }),
    ];
    for (const target of targets) {
      await expect(target).toBeVisible();
      await expect
        .poll(() =>
          target.evaluate((element) => {
            const style = getComputedStyle(element);
            const box = element.getBoundingClientRect();
            return {
              opacity: style.opacity,
              visibility: style.visibility,
              inside: box.left >= 0 && box.right <= window.innerWidth && box.width > 0,
            };
          }),
        )
        .toEqual({ opacity: '1', visibility: 'visible', inside: true });
    }
    expect(width).toBeGreaterThan(0);
  });

  test('has a link to the home page inside main that leads to /', async ({ page }) => {
    await page.goto(missingPath);
    const link = page
      .getByRole('main')
      .getByRole('link', { name: ui.notFound.homeLink, exact: true });
    await expect(link).toHaveCount(1);
    await expect(link).toHaveText(ui.notFound.homeLink);
    // Absoluto desde la raíz: una ruta relativa fallaría en /relatos/no-existe/.
    await expect(link).toHaveAttribute('href', '/');
    await expect(page.getByRole('main').locator('a')).toHaveCount(1);
    await link.click();
    await expect(page).toHaveURL(/\/$/);
    expect(new URL(page.url()).pathname).toBe('/');
    await expect(page).toHaveTitle(ui.home.title);
    await expect(page.locator('h1')).toHaveText(ui.home.heading);
  });

  test('the link to the home page also works from a nested missing URL', async ({ page }) => {
    await page.goto('/relatos/no-existe/');
    await page.getByRole('main').getByRole('link', { name: ui.notFound.homeLink }).click();
    expect(new URL(page.url()).pathname).toBe('/');
    await expect(page.locator('h1')).toHaveText(ui.home.heading);
  });

  test('the link to the home page is reachable with the keyboard after the header and before the footer', async ({
    page,
  }) => {
    await page.goto(missingPath);
    const order = await page.evaluate(() => {
      const link = document.querySelector('main a');
      const focusables = [...document.querySelectorAll('a[href], button')];
      return {
        index: link ? focusables.indexOf(link) : -1,
        total: focusables.length,
        headerLinks: document.querySelectorAll('header a[href]').length,
      };
    });
    // Enlace de salto + marca + «Inicio» antes; marca del pie después.
    expect(order.headerLinks).toBe(2);
    expect(order.index).toBe(3);
    expect(order.total).toBe(5);
  });

  test('carries the site header and footer like any other page', async ({ page }) => {
    await page.goto(missingPath);
    await expect(page.locator('header')).toHaveCount(1);
    await expect(page.locator('footer')).toHaveCount(1);
    const header = headerOf(page);
    const footer = footerOf(page);
    await expect(header).toBeVisible();
    await expect(footer).toBeVisible();
    for (const brand of [headerBrandOf(page), footerBrandOf(page)]) {
      await expect(brand).toHaveCount(1);
      await expect(brand).toHaveAttribute('href', '/');
      await expect(brand).toHaveAttribute('aria-label', ui.brand.label);
    }
    await expect(navOf(page)).toHaveAttribute('aria-label', ui.nav.label);
    await expect(navOf(page).getByRole('link', { name: 'Inicio', exact: true })).toHaveAttribute(
      'href',
      '/',
    );
    // Ninguna entrada es la página actual: la 404 no es «Inicio».
    await expect(page.locator('[aria-current]')).toHaveCount(0);
    for (const { label } of ui.footer.legalLinks) {
      await expect(legalLinksOf(page).filter({ hasText: label })).toHaveCount(1);
    }
    const order = await page.evaluate(() =>
      [...document.body.children]
        .map((element) => element.tagName.toLowerCase())
        .filter((tag) => ['header', 'main', 'footer'].includes(tag)),
    );
    expect(order).toEqual(['header', 'main', 'footer']);
  });

  test('has the skip link to the main content', async ({ page }) => {
    await page.goto(missingPath);
    const skip = page.getByRole('link', { name: ui.skipLink, exact: true });
    await expect(skip).toHaveCount(1);
    const target = await skip.getAttribute('href');
    expect(target).toMatch(/^#.+/);
    await expect(page.locator(`main${target}`)).toHaveCount(1);
  });

  test('has no horizontal scroll and the header does not cover the h1', async ({ page }) => {
    await page.goto(missingPath);
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);
    const header = await headerOf(page).boundingBox();
    const h1 = await page.locator('h1').boundingBox();
    if (!header || !h1) throw new Error('Falta la cabecera o el h1 de la 404');
    expect(h1.y).toBeGreaterThanOrEqual(header.y + header.height);
  });

  test('loads the global styles like the home page (ink background)', async ({ page }) => {
    await page.goto(missingPath);
    const background = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
    expect(background).toBe('rgb(16, 12, 13)');
  });

  test('makes no request to other domains and none fails', async ({ page, baseURL }) => {
    const origin = new URL(baseURL ?? '').origin;
    const foreign: string[] = [];
    const failed: string[] = [];
    page.on('request', (request) => {
      if (!request.url().startsWith('data:') && new URL(request.url()).origin !== origin)
        foreign.push(request.url());
    });
    page.on('response', (response) => {
      // El documento es un 404 esperado; todo lo demás (CSS, tipografías) tiene que cargar.
      if (response.request().resourceType() !== 'document' && response.status() >= 400)
        failed.push(response.url());
    });
    await page.goto(missingPath);
    await expect(page.locator('h1')).toHaveText(ui.notFound.heading);
    await page.waitForLoadState('networkidle');
    expect(foreign).toEqual([]);
    expect(failed).toEqual([]);
  });
});

// Estilos de la cabecera y el pie que tienen que ser los mismos en cualquier página del sitio.
const chromeStylesOf = (page: Page) =>
  page.evaluate(() => {
    // Con `fixed`, además del estilo, la posición y el tamaño (no dependen del contenido); el
    // resto, solo el tamaño o nada, porque su posición vertical depende de lo largo de la página.
    const pick = (
      element: Element | null,
      names: string[],
      box: 'fixed' | 'size' | 'none',
    ): Record<string, string | number> | null => {
      if (!element) return null;
      const style = getComputedStyle(element);
      const rect = element.getBoundingClientRect();
      return {
        ...Object.fromEntries(names.map((name) => [name, style.getPropertyValue(name)])),
        ...(box === 'none'
          ? {}
          : { width: Math.round(rect.width), height: Math.round(rect.height) }),
        ...(box === 'fixed' ? { top: Math.round(rect.top), left: Math.round(rect.left) } : {}),
      };
    };
    const header = document.querySelector('header');
    const footer = document.querySelector('footer');
    return {
      header: pick(
        header,
        [
          'position',
          'display',
          'grid-template-columns',
          'background-image',
          'background-color',
          'padding-left',
          'z-index',
        ],
        'fixed',
      ),
      headerBrand: pick(
        header?.querySelector('a[href="/"]') ?? null,
        ['font-family', 'font-size', 'font-weight', 'letter-spacing', 'text-transform'],
        'fixed',
      ),
      // «Inicio» es la entrada actual en / y no en la 404: solo lo que no depende de eso.
      navLink: pick(
        header?.querySelector('nav a') ?? null,
        ['font-family', 'font-size', 'min-height'],
        'fixed',
      ),
      footer: pick(
        footer,
        ['background-color', 'border-top-width', 'border-top-color', 'padding-top', 'padding-left'],
        'size',
      ),
      legalLink: pick(
        footer?.querySelector('a:not([href])') ?? null,
        ['color', 'font-size', 'font-family'],
        'size',
      ),
      body: pick(document.body, ['background-color', 'color', 'font-family'], 'none'),
    };
  });

test.describe('404 page compared with the rest of the site', () => {
  test('is the same page for every missing URL: same title, description, canonical and h1', async ({
    page,
  }) => {
    for (const url of missingPaths) {
      const response = await page.goto(url);
      expect(response?.status(), url).toBe(404);
      await expect(page, url).toHaveTitle(ui.notFound.title);
      await expect(page.locator('meta[name="description"]'), url).toHaveAttribute(
        'content',
        ui.notFound.description,
      );
      const canonical = page.locator('link[rel="canonical"]');
      await expect(canonical, url).toHaveCount(1);
      // El mismo canonical siempre: ni la ruta pedida, ni sus parámetros, ni la portada.
      expect(await canonical.getAttribute('href'), url).toBe(notFoundCanonical);
      await expect(page.getByRole('main').getByRole('heading', { level: 1 }), url).toHaveText(
        ui.notFound.heading,
      );
    }
  });

  test('carries the same header and footer styles as the home page', async ({ page }) => {
    // Una 404 con otro layout, o sin la hoja de estilos de los componentes, tendría la cabecera y
    // el pie con otro aspecto aunque sus textos coincidieran.
    await page.goto('/');
    const home = await chromeStylesOf(page);
    expect(home.header).not.toBeNull();
    expect(home.footer).not.toBeNull();
    await page.goto(missingPath);
    await expect(page.locator('h1')).toHaveText(ui.notFound.heading);
    const notFound = await chromeStylesOf(page);
    expect(notFound).toEqual(home);
    expect(notFound.header?.position).toBe('fixed');
  });

  test('lays out header, content and footer without overlapping', async ({ page }) => {
    await page.goto(missingPath);
    const header = await headerOf(page).boundingBox();
    const link = await page
      .getByRole('main')
      .getByRole('link', { name: ui.notFound.homeLink, exact: true })
      .boundingBox();
    const footer = await footerOf(page).boundingBox();
    if (!header || !link || !footer) throw new Error('Falta la cabecera, el enlace o el pie');
    // El enlace a la portada queda entre la cabecera y el pie, sin que ninguno lo tape.
    expect(link.y).toBeGreaterThanOrEqual(header.y + header.height);
    expect(footer.y).toBeGreaterThanOrEqual(link.y + link.height);
  });

  test('reaches the home link with the Tab key right after the header and opens / with Enter', async ({
    page,
  }) => {
    // Con el teclado de verdad: enlace de salto, marca, «Inicio» y, al cuarto Tab, el enlace.
    await page.goto(missingPath);
    const link = page
      .getByRole('main')
      .getByRole('link', { name: ui.notFound.homeLink, exact: true });
    await expect(link).toHaveCount(1);
    for (let step = 0; step < 4; step += 1) await page.keyboard.press('Tab');
    await expect(link).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page).toHaveTitle(ui.home.title);
    expect(new URL(page.url()).pathname).toBe('/');
  });

  test('the skip link moves the keyboard to the 404 content', async ({ page }) => {
    await page.goto(missingPath);
    const mainId = await page.locator('main').getAttribute('id');
    expect(mainId).toMatch(/^[A-Za-z][\w-]*$/);
    await page.keyboard.press('Tab');
    await expect(page.getByRole('link', { name: ui.skipLink, exact: true })).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.locator(`#${mainId}`)).toBeInViewport();
    // Seguimos en la 404: el salto no recarga ni lleva a otra página.
    await expect(page.locator('h1')).toHaveText(ui.notFound.heading);
    expect(new URL(page.url()).hash).toBe(`#${mainId}`);
  });
});

test.describe('served HTML of the 404 page (no JavaScript involved)', () => {
  test('contains status 404, lang, title, description, canonical and the texts', async ({
    request,
  }) => {
    const response = await request.get(missingPath);
    expect(response.status()).toBe(404);
    const html = await response.text();
    expect(html).toMatch(/<html[^>]*\blang="es"/);
    expect(titlesOf(html).map(decodeEntities)).toEqual([ui.notFound.title]);
    expect(metaContentOf(html, 'description').map(decodeEntities)).toEqual([
      ui.notFound.description,
    ]);
    expect(canonicalsOf(html)).toEqual([notFoundCanonical]);
    const main = blockOf(html, 'main');
    expect(main).toHaveLength(1);
    expect(decodeEntities(main[0])).toContain(ui.notFound.heading);
    expect(decodeEntities(main[0])).toContain(ui.notFound.text);
    expect(decodeEntities(main[0])).toContain(ui.notFound.homeLink);
    const anchors = anchorsOf(main[0]);
    expect(anchors.map((a) => a.text)).toEqual([ui.notFound.homeLink]);
    expect(attrOf(anchors[0].tag, 'href')).toBe('/');
  });

  test('contains the header before main and the footer after it', async ({ request }) => {
    const html = await (await request.get(missingPath)).text();
    const header = html.indexOf('<header');
    const main = html.indexOf('<main');
    const footer = html.indexOf('<footer');
    expect(header).toBeGreaterThan(-1);
    expect(main).toBeGreaterThan(header);
    expect(footer).toBeGreaterThan(main);
    expect(html.match(/<header\b/g)).toHaveLength(1);
    expect(html.match(/<footer\b/g)).toHaveLength(1);
  });

  test('does not repeat the home texts', async ({ request }) => {
    const html = decodeEntities(await (await request.get(missingPath)).text());
    expect(html).toContain(ui.notFound.heading);
    expect(html).not.toContain(ui.home.text);
    expect(html).not.toContain(ui.home.title);
  });
});

test.describe('404 page without JavaScript', () => {
  test('shows the same texts, link and structure as with JavaScript', async ({ browser }) => {
    const { use } = test.info().project;
    test.skip(use.javaScriptEnabled === false, 'la comparación la hacen los proyectos con JS');
    const baseURL = use.baseURL ?? '';
    const viewport = use.viewport ?? null;
    const withJsContext = await browser.newContext({ viewport, javaScriptEnabled: true });
    const noJsContext = await browser.newContext({ viewport, javaScriptEnabled: false });
    try {
      const withJsPage = await withJsContext.newPage();
      const noJsPage = await noJsContext.newPage();
      for (const target of [withJsPage, noJsPage]) {
        const response = await target.goto(new URL(missingPath, baseURL).href);
        expect(response?.status()).toBe(404);
      }
      await expect(noJsPage.locator('h1')).toHaveText(ui.notFound.heading);
      await expect(
        noJsPage.getByRole('main').getByRole('link', { name: ui.notFound.homeLink }),
      ).toHaveAttribute('href', '/');
      const snapshot = async (target: Page) => ({
        title: await target.title(),
        body: await target.locator('body').ariaSnapshot(),
      });
      expect(await snapshot(noJsPage)).toEqual(await snapshot(withJsPage));
      await noJsPage.getByRole('main').getByRole('link', { name: ui.notFound.homeLink }).click();
      expect(new URL(noJsPage.url()).pathname).toBe('/');
      await expect(noJsPage.locator('h1')).toHaveText(ui.home.heading);
    } finally {
      await withJsContext.close();
      await noJsContext.close();
    }
  });
});

// ---------------------------------------------------------------------------------------------
// Peso del cuadro «ML» (incidencia de QA): en el mockup, .brand-mark usa el atajo
// `font: 1.12rem/1 var(--serif)`, que devuelve el peso a 400. Instrument Serif solo existe en 400:
// si el cuadro hereda el 600 de .brand, Chrome sintetiza la negrita (font-synthesis: weight).
// Solo el navegador calcula la herencia y la síntesis: por eso, además de la unitaria, esta e2e.
// ---------------------------------------------------------------------------------------------

test.describe('brand mark weight like the mockup', () => {
  for (const url of ['/', missingPath]) {
    test(`renders the «ML» mark at 400 and the name at 600 in header and footer of ${url}`, async ({
      page,
    }) => {
      await page.goto(url);
      for (const brand of [headerBrandOf(page), footerBrandOf(page)]) {
        const mark = markOf(brand);
        await expect(mark).toHaveText(ui.brand.initials);
        const markStyle = await stylesOf(mark, ['font-weight', 'font-style', 'font-family']);
        expect(markStyle['font-weight']).toBe('400');
        expect(markStyle['font-style']).toBe('normal');
        expect(markStyle['font-family'].split(',')[0].trim().replace(/['"]/g, '')).toBe(
          'Instrument Serif',
        );
        // El nombre sigue en DM Sans 600, como .brand.
        const name = brand.locator('span:not([aria-hidden="true"])');
        await expect(name).toHaveText(ui.brand.name);
        expect((await stylesOf(name, ['font-weight']))['font-weight']).toBe('600');
      }
    });
  }

  for (const url of ['/', missingPath]) {
    test(`draws the «ML» mark of ${url} with the real Instrument Serif face, not a synthetic bold`, async ({
      page,
    }) => {
      await page.goto(url);
      await page.evaluate(() => document.fonts.ready.then(() => undefined));
      for (const brand of [headerBrandOf(page), footerBrandOf(page)]) {
        // Hay una cara cargada de Instrument Serif normal que coincide con el peso del cuadro:
        // la única declarada es 400, así que un cuadro a 600 no la encuentra y se sintetiza.
        const match = await markOf(brand).evaluate((element) => {
          const style = getComputedStyle(element);
          const weight = Number(style.fontWeight);
          const faces = [...document.fonts].filter(
            (face) =>
              face.family.replace(/['"]/g, '') === 'Instrument Serif' &&
              face.style === style.fontStyle &&
              face.status === 'loaded',
          );
          const covers = (range: string) => {
            const [min, max = min] = range.split(/\s+/).map(Number);
            return weight >= min && weight <= max;
          };
          return {
            weight,
            faces: faces.length,
            covered: faces.some((face) => covers(face.weight)),
          };
        });
        expect(match.faces).toBeGreaterThanOrEqual(1);
        expect(match, 'el peso del cuadro no tiene cara real de Instrument Serif').toEqual({
          weight: 400,
          faces: match.faces,
          covered: true,
        });
      }
    });
  }

  test('no text of the page is drawn in Instrument Serif at a weight other than 400', async ({
    page,
  }) => {
    for (const url of ['/', missingPath]) {
      await page.goto(url);
      const wrong = await page.evaluate(() =>
        [...document.body.querySelectorAll('*')]
          .filter((element) =>
            [...element.childNodes].some(
              (node) => node.nodeType === Node.TEXT_NODE && node.textContent?.trim(),
            ),
          )
          .map((element) => {
            const style = getComputedStyle(element);
            return {
              text: element.textContent?.trim() ?? '',
              family: style.fontFamily.split(',')[0].trim().replace(/['"]/g, ''),
              weight: style.fontWeight,
            };
          })
          .filter((item) => item.family === 'Instrument Serif' && item.weight !== '400'),
      );
      expect(wrong, url).toEqual([]);
    }
  });
});

// ---------------------------------------------------------------------------------------------
// Favicon (incidencia de QA): sin <link rel="icon"> el navegador pide /favicon.ico, que da 404, y
// la consola muestra «Failed to load resource». Chromium sin interfaz no pide el favicon, así que
// la prueba de consola no lo ve: aquí se pide el icono que usaría el navegador (el declarado o,
// si no hay, /favicon.ico). docs/architecture/frontend.md: el favicon está en public/.
// ---------------------------------------------------------------------------------------------

const iconHrefsOf = (html: string) =>
  tagsOf(html.match(/<head\b[^>]*>([\s\S]*?)<\/head>/i)?.[1] ?? '', 'link')
    .filter((tag) => (attrOf(tag, 'rel') ?? '').toLowerCase().split(/\s+/).includes('icon'))
    .map((tag) => attrOf(tag, 'href') ?? '');

// Carga una imagen en un <img> de prueba. Funciona también sin JavaScript: no usa onload.
const probeImage = (page: Page, src: string) =>
  page.evaluate((url) => {
    document.querySelector('#favicon-probe')?.remove();
    const image = document.createElement('img');
    image.id = 'favicon-probe';
    image.alt = '';
    image.src = url;
    document.body.append(image);
  }, src);

const probeStateOf = (page: Page) =>
  page.locator('#favicon-probe').evaluate((element) => {
    const image = element as HTMLImageElement;
    return { complete: image.complete, width: image.naturalWidth, height: image.naturalHeight };
  });

test.describe('favicon', () => {
  for (const url of ['/', missingPath]) {
    test(`the served HTML of ${url} declares a favicon in <head>`, async ({ request }) => {
      const html = await (await request.get(url)).text();
      const hrefs = iconHrefsOf(html);
      expect(hrefs.length).toBeGreaterThanOrEqual(1);
      for (const href of hrefs) {
        // Ruta del propio sitio, no otro dominio.
        expect(href).toMatch(/^\/[^/]/);
      }
    });

    test(`the icon the browser uses on ${url} is served as an image`, async ({ request }) => {
      const html = await (await request.get(url)).text();
      const declared = iconHrefsOf(html);
      // Sin icono declarado, el navegador pide /favicon.ico.
      for (const href of declared.length > 0 ? declared : ['/favicon.ico']) {
        const response = await request.get(href);
        expect(response.status(), href).toBe(200);
        const contentType = response.headers()['content-type'] ?? '';
        expect(contentType, href).toMatch(/^image\/(svg\+xml|x-icon|vnd\.microsoft\.icon|png)\b/);
        // El tipo servido corresponde a la extensión del archivo (un .ico servido como PNG, o
        // un PNG renombrado a .svg, no lo muestran todos los navegadores).
        const ext = new URL(href, 'http://localhost').pathname.match(/\.(svg|ico|png)$/i)?.[1];
        expect(ext, `${href}: extensión de favicon`).toBeDefined();
        const expected = {
          svg: /^image\/svg\+xml\b/,
          ico: /^image\/(x-icon|vnd\.microsoft\.icon)\b/,
          png: /^image\/png\b/,
        }[(ext ?? 'svg').toLowerCase() as 'svg' | 'ico' | 'png'];
        expect(contentType, href).toMatch(expected);
        expect((await response.body()).length, href).toBeGreaterThan(0);
      }
    });
  }

  test('the declared favicon decodes as an image in the browser', async ({ page }) => {
    await page.goto('/');
    const hrefs = await page
      .locator('head link')
      .evaluateAll((links) =>
        links
          .filter((link) => link.getAttribute('rel')?.toLowerCase().split(/\s+/).includes('icon'))
          .map((link) => (link as HTMLLinkElement).href),
      );
    expect(hrefs.length).toBeGreaterThanOrEqual(1);
    for (const href of hrefs) {
      await probeImage(page, href);
      // Sin JavaScript tampoco corren los onload: se consulta el <img> hasta que termina.
      await expect.poll(() => probeStateOf(page), href).toMatchObject({ complete: true });
      const size = await probeStateOf(page);
      expect(size.width, href).toBeGreaterThan(0);
      expect(size.height, href).toBeGreaterThan(0);
    }
  });

  test('loading the page and its favicon logs no 404 or failed request', async ({ page }) => {
    const errors: string[] = [];
    page.on('console', (message) => {
      if (message.type() === 'error') errors.push(message.text());
    });
    page.on('requestfailed', (request) => errors.push(`falló ${request.url()}`));
    page.on('response', (response) => {
      if (response.status() >= 400) errors.push(`${response.status()} ${response.url()}`);
    });
    await page.goto('/');
    await page.waitForLoadState('networkidle');
    // Lo que hace un navegador con interfaz: pedir el icono declarado o, si no hay, /favicon.ico.
    const declared = iconHrefsOf(await page.content());
    for (const href of declared.length > 0 ? declared : ['/favicon.ico']) {
      await probeImage(page, href);
      await expect.poll(() => probeStateOf(page), href).toMatchObject({ complete: true });
    }
    await page.waitForLoadState('networkidle');
    expect(errors).toEqual([]);
  });
});

// Accesibilidad (docs/architecture/web.md): axe sin violaciones serias en cada página. axe corre
// en el navegador sobre el DOM pintado: tiene en cuenta lo que se ve (el cuadro «ML» con
// aria-hidden se ve), los estilos calculados y el estado de la cabecera, cosa que la unitaria no
// puede comprobar. Corre en los cuatro proyectos: 390 y 1440 px, con y sin JavaScript.
const seriousImpacts = new Set(['serious', 'critical']);

type AxeResults = Awaited<ReturnType<AxeBuilder['analyze']>>;

// Palabras normalizadas como en axe (curateTokens): NFKD, minúsculas, sin paréntesis, sin
// signos de puntuación ni símbolos. «Mic Llorente, inicio» da [mic, llorente, inicio].
const axeTokensOf = (text: string): string[] =>
  text
    .normalize('NFKD')
    .toLowerCase()
    .replace(/\([^()]*\)/g, ' ')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .split(/\s+/)
    .filter(Boolean);

const violationsOf = (results: AxeResults, impacts?: Set<string>) =>
  results.violations
    .filter(({ impact }) => !impacts || impacts.has(impact ?? ''))
    .flatMap(({ id, impact, nodes }) =>
      nodes.map((node) => ({
        id,
        impact,
        target: node.target.join(' '),
        summary: node.failureSummary?.replace(/\s+/g, ' ').trim(),
      })),
    );

const axeOf = async (page: Page) => {
  // Las tipografías propias cambian medidas y contraste: se espera a que carguen.
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  return new AxeBuilder({ page }).analyze();
};

// axe es asíncrono y, con javaScriptEnabled: false, Playwright no puede esperarlo. En los
// proyectos sin JavaScript se abre la página en un contexto aparte, con el mismo ancho, en el que
// no corre ningún script de la web: se quitan del HTML servido y se cortan las peticiones de
// scripts. Solo corre axe, sobre el mismo DOM que ve quien navega sin JavaScript.
const withAxePage = async <T>(
  page: Page,
  browser: Browser,
  path: string,
  run: (target: Page, status: number | undefined) => Promise<T>,
): Promise<T> => {
  if (isJsProject()) {
    const response = await page.goto(path);
    return run(page, response?.status());
  }
  const context = await browser.newContext({
    viewport: test.info().project.use.viewport ?? null,
    baseURL: test.info().project.use.baseURL,
    javaScriptEnabled: true,
  });
  try {
    await context.route('**/*', async (route) => {
      const request = route.request();
      if (request.resourceType() === 'script') return route.abort();
      if (request.resourceType() !== 'document') return route.continue();
      const response = await route.fetch();
      const body = (await response.text()).replace(/<script\b[\s\S]*?<\/script>/gi, '');
      return route.fulfill({ response, body });
    });
    const target = await context.newPage();
    const response = await target.goto(path);
    // Ningún script de la web ha llegado a ejecutarse.
    expect(await target.locator('script').count()).toBe(0);
    return await run(target, response?.status());
  } finally {
    await context.close();
  }
};

const axePages = [
  { name: 'home page (/)', path: '/', status: 200 },
  { name: '404 page', path: missingPath, status: 404 },
];

test.describe('accessibility (axe)', () => {
  for (const { name, path, status } of axePages) {
    test(`${name} has no serious or critical axe violations`, async ({ page, browser }) => {
      await withAxePage(page, browser, path, async (target, served) => {
        expect(served).toBe(status);
        const results = await axeOf(target);
        expect(violationsOf(results, seriousImpacts)).toEqual([]);
      });
    });

    test(`${name}: the header and footer brand links pass label-content-name-mismatch`, async ({
      page,
      browser,
    }) => {
      await withAxePage(page, browser, path, async (target) => {
        // Las dos marcas están en la página: si faltaran, la regla no tendría nada que comprobar.
        await expect(headerOf(target).locator('a[href="/"]').first()).toBeVisible();
        await expect(footerOf(target).locator('a[href="/"]').first()).toBeVisible();
        const results = await axeOf(target);
        // Ninguna violación de la regla, sea cual sea su impacto.
        expect(
          violationsOf(results).filter(({ id }) => id === 'label-content-name-mismatch'),
        ).toEqual([]);
        // Y la regla se ejecutó de verdad (pasa o no aplica), no se quedó fuera del análisis.
        const ran = [...results.passes, ...results.inapplicable, ...results.incomplete].map(
          ({ id }) => id,
        );
        expect(ran).toContain('label-content-name-mismatch');
        expect(
          results.incomplete
            .filter(({ id }) => id === 'label-content-name-mismatch')
            .flatMap(({ nodes }) => nodes.map((node) => node.target.join(' '))),
        ).toEqual([]);
      });
    });

    test(`${name}: the brand accessible name starts with its visible text in header and footer`, async ({
      page,
    }) => {
      await page.goto(path);
      const brands = [headerOf(page), footerOf(page)].map((region) =>
        region.locator('a[href="/"]').first(),
      );
      const expected = axeTokensOf(`${ui.brand.initials} ${ui.brand.name}`);
      for (const brand of brands) {
        await expect(brand).toBeVisible();
        // innerText: lo que se pinta (con text-transform y también lo que lleva aria-hidden). Los
        // hijos del inline-flex salen en líneas distintas, así que aquí no se nota si falta el
        // espacio en el HTML.
        expect(axeTokensOf(await brand.innerText())).toEqual(expected);
        // textContent: los nodos de texto unidos tal cual, como los une axe. Sin un espacio en el
        // HTML entre el cuadro y el nombre sale «mlmic llorente».
        expect(axeTokensOf((await brand.textContent()) ?? '')).toEqual(expected);
        const snapshot = await brand.ariaSnapshot();
        const accessibleName = axeTokensOf(snapshot.match(/link "((?:[^"\\]|\\.)*)"/)?.[1] ?? '');
        expect(accessibleName, snapshot).toEqual(axeTokensOf(ui.brand.label));
        // Empieza por el texto visible (WCAG 2.5.3, técnica G208) y conserva el destino del
        // mockup, en castellano.
        expect(accessibleName.slice(0, expected.length), snapshot).toEqual(expected);
        expect(accessibleName.slice(expected.length), snapshot).toContain('inicio');
      }
    });
  }

  test('home page (/) with the header scrolled (opaque) has no serious or critical axe violations', async ({
    page,
  }) => {
    test.skip(!isJsProject(), 'el fondo opaco al bajar necesita JavaScript');
    await page.goto('/');
    await makeScrollable(page);
    await scrollToY(page, 600);
    await expect.poll(() => headerStateOf(page)).toBe('opaque');
    // Se espera a que acaben las transiciones (fondo y sombra) antes de medir el contraste, sin
    // depender de una pausa fija.
    await page.evaluate(() =>
      Promise.all(
        document
          .getAnimations()
          .filter((animation) => animation.effect?.getComputedTiming().endTime !== Infinity)
          .map((animation) => animation.finished),
      ).then(() => undefined),
    );
    const results = await axeOf(page);
    expect(violationsOf(results, seriousImpacts)).toEqual([]);
  });
});
