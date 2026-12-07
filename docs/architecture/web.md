# Cómo funciona la web

## URL

| URL | Página | Versión |
| --- | --- | --- |
| `/` | La serie | v0 |
| `/susurros-de-terror/` | Libro 1 | v0 |
| `/lamentos-de-terror/` | Libro 2 | v0 |
| `/mic-llorente/` | El autor | v0 |
| `/aviso-legal/` y `/privacidad/` | Legales | v0 |
| `/relatos/<relato>/` | Un relato (17) | v1 (PR-10) |

- En minúsculas, con guiones, sin fechas y siempre con barra final.
- En la v0 cada relato es un ancla dentro de su libro: `/susurros-de-terror/#la-foto`, con margen para que la cabecera fija no lo tape. El ancla se mantiene con la página de relato, ya publicada en `/relatos/<relato>/` para los 17, aunque algún relato no tenga fragmento ni vídeo. Un libro que no existe da la 404.
- Cualquier página queda a dos clics como máximo de la portada.

## Contenido de cada página

- El primer párrafo responde a la pregunta que trae al visitante, con datos concretos.
- Un solo `h1`; titulares en forma de pregunta donde encaje.
- Sin fecha de última actualización visible en ninguna página (ADR-019).
- La frase fija de la serie y la del autor, sin variaciones: la de la serie aparece idéntica en la portada y en las dos páginas de libro; la del autor, en la portada y en su página.
- Solo reseñas reales, con nombre y procedencia.

## SEO técnico

| Requisito | Cómo se comprueba |
| --- | --- |
| Todo el texto, los enlaces y los metadatos están en el HTML servido | e2e con JavaScript desactivado |
| `title` único de 60 caracteres como máximo y descripción única de 155 | Esquema de las colecciones y prueba sobre `dist/` |
| Un solo `h1` y jerarquía de titulares sin saltos | Prueba sobre `dist/` |
| `canonical` absoluto que apunta a la propia página | Prueba sobre `dist/` |
| `lang="es"` en todas las páginas | Prueba sobre `dist/` |
| Un único `sitemap.xml`, generado por un endpoint propio (no `sitemap-index.xml`), con todas las URL indexables, incluidas las 17 páginas de relato, y sin la 404 | Prueba sobre `dist/` |
| La 404 lleva `noindex` y queda fuera del sitemap | Prueba sobre `dist/` |
| `robots.txt` con el enlace al sitemap y los bots permitidos | Prueba sobre `dist/` |
| Un único host: 301 de `http` a `https` y de `www` a sin `www` | Comprobación tras desplegar |
| La página 404 responde con código 404 | Comprobación tras desplegar |
| Open Graph y tarjeta de X con imagen de 1200 × 630 por página | Prueba sobre `dist/` |
| Imágenes como archivos, con `alt`, `width` y `height` | Prueba sobre `dist/` |
| Ningún enlace interno roto | Prueba sobre `dist/` |

## Visibilidad en buscadores de IA

No hay archivo ni marcado especial que haga aparecer la web: aparece lo que se puede rastrear, está bien posicionado y se menciona en otros sitios.

| Bot | Para qué sirve | En `robots.txt` |
| --- | --- | --- |
| OAI-SearchBot, ChatGPT-User | Búsqueda de ChatGPT y páginas que pide un usuario | Permitido |
| Claude-SearchBot, Claude-User | Búsqueda de Claude y páginas que pide un usuario | Permitido |
| PerplexityBot | Búsqueda de Perplexity | Permitido |
| Googlebot, Bingbot | Búsqueda clásica, AI Overviews, Gemini y Copilot | Permitido |
| GPTBot, ClaudeBot, Google-Extended, CCBot | Entrenamiento de modelos | Permitido (ADR-008, pendiente) |

Tras desplegar se pide cada página con el identificador de cada bot y se comprueba que responde 200: el alojamiento o su CDN pueden bloquearlos por defecto.

Lo que pesa más que cualquier ajuste técnico son las menciones en sitios ajenos: Goodreads, Amazon Author Central, los Shorts de YouTube enlazando a la web y reseñas en blogs y canales de lectura. Eso no es código y va en la última fase del plan.

## Datos estructurados

Un bloque JSON-LD por página, generado desde las colecciones.

| Página | Tipos de schema.org |
| --- | --- |
| Todas | `WebSite` |
| Todas salvo la portada y la 404 | `BreadcrumbList` (la 404 solo lleva `WebSite`) |
| La serie | `BookSeries` con sus dos libros en orden |
| Libro | `Book` con una edición por formato: ISBN, formato, páginas, fecha, idioma, posición en la serie y enlaces a Amazon y Goodreads |
| El autor | `ProfilePage` y `Person` con `sameAs` |
| Relato | `ShortStory` con `isPartOf` al libro y, si el relato tiene Short, `VideoObject` en su propiedad `video`, con la imagen del relato como miniatura, `embedUrl` sin parámetros (`https://www.youtube-nocookie.com/embed/<id>`; el `autoplay=1` es solo del reproductor de la fachada) y sin `uploadDate` ni duración, que no están en la colección. Migas de tres niveles: Inicio, libro y relato |

Un dato que no está en la colección no aparece en el JSON-LD: no se inventa ni se deja vacío (ninguna clave con `null`, cadena vacía o `undefined`). Hoy faltan, y por tanto se omiten, el nombre de la serie, la biografía del autor, las páginas, la fecha de publicación, el ISBN de las ediciones y los enlaces a Goodreads. La imagen de cada página es la de `seo.image`; el autor, las legales, los relatos (que no tienen `seo.image`) y la 404 usan la de la serie.

No se marca nada que no esté visible. Las valoraciones con estrellas solo se marcan si son reseñas reales mostradas en la página.

## Medición

| Qué se mide | Con qué |
| --- | --- |
| Ventas, páginas leídas y regalías que vienen de la web | Amazon Attribution: una etiqueta por libro y por posición del botón (`card`, `closing` y `story`) |
| Visitas, procedencia y clics | Analítica sin cookies: la visita y los eventos `amazon_click` (libro, formato, posición) y `excerpt_click` (libro) |
| Búsquedas y posiciones | Google Search Console y Bing Webmaster Tools |
| Visitas desde asistentes de IA | La analítica, por procedencia |
| Cómo describen la serie los asistentes | Auditoría mensual de preguntas, fuera del código |

Desde el PR-07 la web mide con Umami autoalojado en el VPS (ADR-009). Un script propio envía la visita al cargar la página y los eventos al pulsar los botones, con un `POST` al punto de envío de Umami (`/api/send`), y solo cuando la página se sirve desde el host de `site`: en desarrollo, en `pnpm preview` y en cualquier otro host no se envía nada. No se usan cookies, `localStorage` ni `sessionStorage`, ni propias ni de terceros, y no se carga ningún script de otro dominio. La página de privacidad describe la herramienta, los datos y el plazo. Sin punto de envío o sin identificador del sitio no hay analítica. Dominios ajenos: antes de pulsar el vídeo de un relato no se pide nada a YouTube (la imagen de la fachada es la del relato, no una miniatura de YouTube). Al pulsarlo se carga el reproductor desde `youtube-nocookie.com`, y la página de privacidad lo dice. Los enlaces a Amazon, a YouTube y a la web del autor salen a sitios con sus propias políticas, y el alojamiento puede guardar registros técnicos de acceso.

## Rendimiento y accesibilidad

| Métrica | Presupuesto |
| --- | --- |
| LCP | 2,5 s o menos en móvil |
| INP | 200 ms o menos (no se afirma en las pruebas: es una métrica de campo) |
| CLS | 0,1 o menos |
| Lighthouse en móvil | Rendimiento 95 o más, SEO 100, accesibilidad 95 o más |
| JavaScript propio | 10 KB comprimidos como máximo |
| Peso de la portada en la primera carga | 500 KB como máximo |

Accesibilidad: WCAG 2.2 nivel AA. Contraste suficiente sobre el fondo oscuro, foco visible, navegación completa con teclado, áreas táctiles de 44 px (salvo los enlaces dentro de un párrafo, exentos como en WCAG 2.5.8), texto alternativo en todas las imágenes y respeto de la preferencia de movimiento reducido.

Movimiento reducido (`prefers-reduced-motion: reduce`) significa ninguna animación ni transición y ningún desplazamiento suave, ni en CSS (`scroll-behavior`) ni en los scripts (`scrollBy` y similares con `behavior: 'auto'`). Tampoco la aparición al hacer scroll (`reveal`, spec 015): todo se ve directamente.

Cómo se comprueba cada presupuesto: Lighthouse CI (`pnpm lighthouse`) mide en móvil la portada, `/susurros-de-terror/`, `/mic-llorente/` y `/relatos/la-foto/` sobre `dist/`, con los umbrales en `lighthouserc.json`: LCP, CLS, las tres puntuaciones, el peso de la portada en la primera carga y el JavaScript propio. El INP no se afirma: es una métrica de campo y un laboratorio no la mide. La accesibilidad se prueba además con axe en todas las páginas con `Base` (también la 404), a 390 y 1440 px, y con las pruebas de teclado.

## Despliegue

1. Un cambio llega a `main` desde `develop`.
2. GitHub Actions ejecuta la CI completa (el mismo `ci.yml` de los PR) y compila.
3. Si todo pasa, envía `dist/` al VPS por SSH (ADR-010). La clave y la huella del servidor son secretos del entorno `production` de GitHub, y la clave solo puede publicar, revertir y ver el estado.
4. Una comprobación final (`scripts/check-deploy.mjs`) pide las URL publicadas y verifica que se sirve lo recién compilado, los códigos de respuesta, las redirecciones, la caché, la compresión y los bots. Si algo falla, el workflow vuelve a la publicación anterior y falla.

Servidor: HTTPS forzado, un único host, caché larga para los archivos con huella, caché corta para el HTML y compresión activada. Los entornos de prueba llevan `noindex`, y también la dirección temporal mientras no haya dominio (ADR-003).

## Pruebas

Solo comportamiento visible y reglas críticas (ADR-018). Pocas pruebas por tarea: si una prueba no detectaría un fallo que vería un visitante o que publicaría algo roto, no se escribe.

| Tipo | Qué cubre | Dónde |
| --- | --- | --- |
| Unidad | El contenido real cumple los esquemas y las validaciones entre entradas; fallan un enlace a Amazon fuera de amazon.es, una imagen que no existe, un relato sin libro o con `order` repetido y un texto de interfaz que falta. Las funciones de `lib/` con lógica: URL absolutas, enlaces a Amazon, cursiva, el otro libro. Reglas del repositorio: dominio solo en `astro.config`, `mockups/` fuera de git | `tests/unit/` con Vitest, sin compilar el proyecto |
| e2e | Cada página responde, tiene su `h1`, sus secciones y su contenido completo; `seo.spec.ts`: Open Graph, tarjeta de X, JSON-LD (`WebSite`, `BreadcrumbList` salvo en la portada y en la 404, que solo lleva `WebSite`), sitemap, robots y `noindex` de la 404, y una auditoría de todas las páginas del sitemap (titulares sin saltos de nivel, imágenes como archivo con `alt`, `width` y `height`, enlaces internos y anclas sin romper); selector de libro, carrusel en móvil, navegación con `aria-current`, páginas legales enlazadas desde el pie, 404 y enlaces que llevan a su sitio | `tests/e2e/` con Playwright sobre el sitio compilado, a 390 y 1440 px con JavaScript; las pruebas marcadas `@no-js` corren además sin JavaScript |
| Comunes a cada página | Un solo `h1`, `lang="es"`, cabecera y pie, `title`, descripción, `canonical` a sí misma, sin desplazamiento horizontal, sin peticiones a otros dominios (fuera de producción: la analítica solo envía desde el host de `site`) y axe sin violaciones serias (también en la 404, a 390 y 1440 px) | `expectSoundPage` de `tests/e2e/support.ts` |
| Analítica | Sirviendo el sitio bajo el host de `site` con las peticiones interceptadas: la visita se envía sin cookies; `amazon_click` lleva libro, formato y posición y `excerpt_click`, el libro; con el punto de envío bloqueado los botones siguen abriendo su destino; en `localhost` no sale ninguna petición; el JavaScript propio pesa 10 KB comprimidos como máximo | `tests/e2e/analytics.spec.ts` |
| Teclado y movimiento | Enlace de salto, orden de tabulación y foco visible; en móvil, el carrusel se desplaza con el teclado, las flechas responden a Intro y Espacio y el contador se anuncia al cambiar de relato; con movimiento reducido no hay desplazamiento suave | `tests/e2e/keyboard.spec.ts` |
| Página de relato | `/relatos/la-foto/` con `h1`, imagen, sinopsis, enlace al libro y botón a Amazon; las 17 rutas responden; sin vídeo antes de pulsar y sin peticiones a otros dominios; el `iframe` de `youtube-nocookie.com` al pulsar; «El viaje» y «La hermana» sin vídeo; la tarjeta de la página de libro lleva al relato | `tests/e2e/story.spec.ts` |
| Rendimiento | Presupuestos de esta página | `pnpm lighthouse` (Lighthouse CI) con los umbrales de `lighthouserc.json` |

Qué no se prueba: valores CSS uno a uno contra el mockup (se revisa en QA, a 390 y 1440 px), cada caso de cada campo de un esquema, compilaciones reales dentro de las pruebas unitarias y los propios helpers de prueba.

Playwright arranca `astro preview --ignore-lock` en el puerto 4390, propio de las e2e: el 4321 es el de `astro dev` y, con un servidor de desarrollo abierto, las e2e no llegarían a arrancar (nunca reutilizan otro servidor, van siempre contra el `dist/` recién compilado). Sin `--ignore-lock`, Astro 7 pasa el servidor a segundo plano cuando lo lanza un agente de IA, Playwright cree que ha terminado y el servidor queda huérfano. Cada prueba tiene 30 s y la ejecución entera, 10 min.

Los archivos de prueba y los títulos de `describe` e `it` van en inglés (ADR-015). Las URL que visitan las pruebas son las públicas, en castellano.
