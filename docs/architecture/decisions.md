# Decisiones

Cada decisión tiene un estado: **Aceptada** o **Pendiente**. Una pendiente lleva una opción por defecto, que es la que se implementa si nadie la cambia antes del PR que la necesita.

## ADR-001 · Astro con salida estática

**Aceptada.** Cada página se genera como HTML completo en la compilación. Google ejecuta JavaScript, pero los rastreadores de OpenAI, Anthropic y Perplexity no lo hacían en el estudio de Vercel de diciembre de 2024. Lo que no esté en el HTML no existe para ellos.

## ADR-002 · Una URL por cosa que se puede buscar

**Aceptada.** La serie, cada libro y el autor tienen su propia URL. En la v0 cada relato es una sección con ancla dentro de su libro; en la v1 pasa a tener página propia y el ancla se mantiene. Las pestañas del mockup se convierten en enlaces entre las dos páginas de libro.

## ADR-003 · Dominio propio y en un único sitio

**Aceptada.** La landing va en su propio dominio, el gratuito de Hostinger. El dominio solo aparece en `site` de `astro.config`; canonical, sitemap, Open Graph y JSON-LD se derivan de ahí. Si cambia, se actualiza ese valor y las URL antiguas se redirigen con 301 durante al menos un año. micllorente.com cambiará de dominio más adelante y queda fuera de este proyecto.

Mientras no haya dominio, `site` vale `https://susurros.189-105-35-123.sslip.io`, una dirección temporal que apunta al VPS (ADR-010) y que el servidor sirve con `noindex`, como cualquier entorno de prueba. Con el dominio definitivo se cambia ese valor, sin tocar ninguna plantilla, y se quita el `noindex`.

## ADR-004 · Todo el contenido en colecciones

**Aceptada.** Textos, datos e imágenes viven en `src/content/`. Las plantillas no contienen ningún texto de la web. Así el texto visible, los metadatos y el JSON-LD salen del mismo dato y no pueden contradecirse. Los textos de interfaz, que no pertenecen a ningún libro, relato ni a la serie, van en `src/content/ui.json` (ADR-017).

## ADR-005 · Un componente de imagen y texto

**Aceptada.** `MediaBlock` cubre las cinco composiciones del mockup: `hero`, `book`, `premise`, `story` y `closing`. Recibe los mismos datos en todas las variantes, con dos excepciones opcionales (`quote`, solo `premise`, y `mobileImage`, solo `hero`), y la variante solo cambia la composición, con las clases de Tailwind de cada variante (ADR-016). Cinco variantes es el tope: una composición que necesite otro HTML es otro componente.

## ADR-006 · Relatos en carrusel en móvil

**Aceptada.** Por debajo de 42rem los relatos de un libro se muestran en un carrusel horizontal con desplazamiento nativo y ajuste por tarjeta. En lista vertical la página medía 10.142 px y había 7.500 px hasta el botón de compra; con el carrusel son 4.555 y 1.963. Todas las tarjetas siguen en el HTML. Coste asumido: en móvil se ve un relato cada vez.

## ADR-007 · Sin `llms.txt` en la v0

**Aceptada.** Google no lo usa y, en el estudio de Ahrefs sobre 137.210 dominios, el 97 % de estos archivos no recibió ninguna petición en mayo de 2026. Se puede añadir después con un endpoint.

## ADR-008 · Bots de entrenamiento de IA

**Pendiente. Por defecto: permitidos.** GPTBot, ClaudeBot, Google-Extended y CCBot pueden rastrear. El objetivo es que los modelos conozcan los libros, y la web solo publica sinopsis y fragmentos. Los bots de búsqueda y los que abren una página a petición de un usuario se permiten siempre.

## ADR-009 · Analítica

**Aceptada. Umami autoalojado en el VPS del autor (ADR-010), sin cookies.** Sin coste: el VPS ya está contratado y no hace falta otro servidor ni un servicio de pago. Y, si cumple las condiciones de la guía de la AEPD para medición de audiencia, sin banner de consentimiento. Google Analytics obligaría a ponerlo.

Umami se instala en el VPS con su base de datos y Caddy le da HTTPS, como a las webs. Su configuración vive en el VPS y no en este repositorio, igual que la de Caddy (ADR-010). Hasta que exista la instancia, el punto de envío y el identificador del sitio de `astro.config.mjs` son provisionales y la web no envía nada.

El PR-07 aplicó esta opción, entonces por defecto, con un script propio en lugar del de Umami: el de Umami se cargaría desde su servidor (una petición a otro dominio en todas las páginas) y las pruebas dependerían de una instancia. El script propio, empaquetado por Astro, envía la visita y los eventos al punto de envío de Umami y no carga nada ajeno. Si se cambia de herramienta, se sustituye `lib/analytics.ts` y se corrige este ADR.

## ADR-010 · Despliegue

**Aceptada.** La web se publica en el VPS de Hostinger del autor, no en un plan de hosting compartido: el VPS ya existe, lo comparten otras webs y no exige un plan aparte. GitHub Actions ejecuta la CI, compila y envía `dist/` por SSH en un único paquete, con una clave que solo puede ejecutar la orden de despliegue del servidor: publicar, revertir y ver el estado. Cada publicación va a una carpeta nueva y el sitio cambia a ella de golpe, así que nunca se sirve una mezcla de dos versiones, desaparece lo que ya no está en `dist/` y se puede volver a la anterior. Caddy sirve los archivos con HTTPS automático.

La configuración del servidor (Caddy y la orden de despliegue) vive en el VPS y no en este repositorio: el repositorio es público y esa configuración es común a todas las webs del VPS.

## ADR-011 · Ramas

**Aceptada.** `feature/NNN-nombre` → PR a `develop` → merge a `main`. `main` es producción y cada merge despliega. No se trabaja directamente en `develop` ni en `main`.

## ADR-012 · Fuente de verdad

**Aceptada.** `docs/architecture/` es la verdad de toda la web y `docs/specs/` la de cada PR. Si el código no coincide, se corrige primero el documento, en el mismo PR. Los planes de `docs/plans/` y `docs/plan.md` se guardan como registro y no se reescriben una vez mergeados. El documento de especificaciones compartido en Claude queda como historial.

## ADR-013 · Datos estructurados, los justos

**Aceptada.** JSON-LD para identificar sin ambigüedad la serie, los libros y el autor. Según la guía de Google, no son necesarios para aparecer en sus respuestas de IA, así que no se marca nada que no esté visible ni se añaden tipos por si acaso.

## ADR-014 · Mockups fuera de git

**Aceptada.** `mockups/` está en `.gitignore`. Es la referencia visual durante el desarrollo y no forma parte de la web.

## ADR-015 · Código en inglés, web en castellano

**Aceptada.** Todo lo interno va en inglés: carpetas, archivos, componentes, funciones, variables, tipos, clases, claves de los JSON y de las colecciones, archivos de prueba y títulos de `describe` e `it`. Va en castellano lo que ve el visitante, es decir, los textos y las URL, y también los comentarios, la documentación y los commits.

Excepción: un archivo de `src/pages/` cuyo nombre es la URL se queda en castellano (`aviso-legal.astro`, `mic-llorente.astro`, la carpeta `relatos/`). Los parámetros dinámicos van en inglés (`[book].astro`, `relatos/[story].astro`). Las URL públicas no cambian.

`docs/plan.md` y `docs/plans/001-esqueleto.md` están mergeados y no se reescriben (ADR-012), así que siguen usando los nombres antiguos. Equivalencias:

| Nombre antiguo | Nombre actual |
| --- | --- |
| `Cabecera` | `Header` |
| `Pie` | `Footer` |
| Marca de la cabecera y del pie | `Brand` |
| `BloqueMedia` | `MediaBlock` |
| Variantes `portada`, `libro`, `premisa`, `relato` y `cierre` | `hero`, `book`, `premise`, `story` y `closing` |
| `FichaLibro` | `BookDetails` |
| `BotonAmazon` | `AmazonButton` |
| `Preguntas` | `Faq` |
| `SelectorLibro` | `BookSwitcher` |
| `lib/enlaces.ts` | `lib/links.ts` |
| `[libro].astro` | `[book].astro` |
| `relatos/[relato].astro` | `relatos/[story].astro` |
| Colecciones `libros`, `relatos` y `serie` | `books`, `stories` y `series` |
| Variables de `:root` en `global.css` | Tema de Tailwind (ADR-016) |
| `tests/e2e/esqueleto.spec.ts` | `tests/e2e/skeleton.spec.ts` |
| Eventos `clic_amazon` y `clic_fragmento` | `amazon_click` y `excerpt_click` |

Los campos de cada colección están en [content-model.md](content-model.md).

## ADR-016 · Tailwind CSS

**Aceptada.** Sustituye a «cada componente lleva sus estilos; `global.css` solo tiene variables». Los estilos se escriben con Tailwind CSS siempre que se pueda. Los tokens de `:root` del mockup (colores, tipografías, espaciado, alturas y curva de animación) son el tema de Tailwind, y los componentes usan clases de utilidad. Solo hay CSS propio donde Tailwind no llega: `@font-face` y una base mínima. Los valores están en [frontend.md](frontend.md#estilos). Antes de usar su API o su integración con Astro 7 se consulta la documentación de la versión instalada.

## ADR-017 · Textos de interfaz en `src/content/ui.json`

**Aceptada.** Matiza ADR-004. Los textos de interfaz, como la marca, la navegación, el pie y la página 404, viven en un único archivo, `src/content/ui.json`, validado con un esquema. Las claves van en inglés y los valores en castellano. La web solo está en castellano, así que no hay multidioma ni claves por idioma. Ningún texto ni ruta de imagen de la web queda fuera de `src/content/`.

## ADR-018 · Pruebas mínimas

**Aceptada.** Las pruebas cubren solo el comportamiento visible y las reglas críticas: que cada página se pinte entera (también sin JavaScript), el selector de libro, el carrusel, la navegación, la 404, axe, las reglas del contenido que harían publicar algo roto y las reglas del repositorio. No se comparan estilos con el mockup (eso se revisa en QA), no se prueba cada variante de un esquema, ninguna prueba unitaria compila el proyecto (ya lo hace `pnpm build`) y no se prueban los helpers de prueba. Cada tarea añade pocas pruebas. Sustituye a la batería que se había acumulado en los PR-01 a PR-03: unas 3000 pruebas y 22 900 líneas para unas 1400 de código, con una CI de 18 minutos. El detalle está en [web.md](web.md#pruebas).

## ADR-019 · Sin fecha de última actualización

**Aceptada.** Ninguna página muestra la fecha de última actualización. Se había puesto en el PR-06 como señal de contenido al día para buscadores y respuestas de IA, pero el autor no le ve sentido para el lector y no le gusta cómo queda. La señal que se pierde es menor: la fecha no iba ni al JSON-LD (ADR-013) ni al sitemap. Desaparecen `UpdatedDate`, la etiqueta `updated` de `ui.json` y los campos `updated` del contenido. Sustituye al criterio del PR-06 y a la regla de `web.md` que pedía la fecha visible.

## ADR-020 · Página de relato sin fragmento y vídeo con fachada

**Aceptada.** Cada uno de los 17 relatos tiene su página, `/relatos/<id>/`, aunque no tenga fragmento de apertura: el cuerpo del Markdown es opcional y no condiciona la página ni el enlace de su tarjeta. Sustituye al criterio de la especificación 010 según el cual el relato sin fragmento no tenía página. El vídeo del Short es una fachada: la imagen del relato con un enlace al Short y, con JavaScript, el reproductor de `youtube-nocookie.com` al pulsar. Antes de pulsar no se pide nada a YouTube, para mantener la web sin dominios ajenos y sin cookies. Sin Short (dos relatos), la página sale sin vídeo. `MediaBlock` sigue en cinco variantes (ADR-005): `story` admite `h1` y `href`. Detalle en [frontend.md](frontend.md#página-de-relato) y [web.md](web.md).

## ADR-021 · CI y despliegue con Woodpecker en el VPS

**Aceptada.** La CI y el despliegue salen de GitHub Actions y pasan a Woodpecker CI en el VPS del autor (ADR-010); el código sigue en GitHub. El plan gratuito de Actions se quedaba corto y el autor no quiere los secretos de despliegue en GitHub. Cada paso corre en un contenedor del Docker sin privilegios del usuario `ci`, que no ve el Docker de root ni `/srv/www`: solo se publica con `deploy-gate`. Los secretos viven en Woodpecker y nunca están disponibles en un PR. Se pierde el correo de GitHub cuando algo falla y los informes guardados de Playwright y Lighthouse: el resultado se consulta en el panel de Woodpecker. Sustituye, en el ADR-010, a «GitHub Actions ejecuta la CI, compila y envía `dist/`»: ahora lo hace Woodpecker, y la clave de despliegue solo está en los pasos que publican y revierten, nunca mientras se instalan dependencias o se compila. Detalle en la especificación 018 y en [web.md](web.md#despliegue).

## Fuentes

- [Optimizing your website for generative AI features on Google Search](https://developers.google.com/search/docs/fundamentals/ai-optimization-guide), Google Search Central
- [The rise of the AI crawler](https://vercel.com/blog/the-rise-of-the-ai-crawler), Vercel, diciembre de 2024
- [We Analyzed 137K Sites: 97% of llms.txt Files Never Get Read](https://ahrefs.com/blog/llmstxt-study/), Ahrefs
- [Deploy your Astro Site to Hostinger](https://docs.astro.build/en/guides/deploy/hostinger/), Astro
- [Guía de la AEPD sobre cookies de medición de audiencia](https://www.iubenda.com/es/blog/understanding-the-spanish-dpa-guide-on-audience-measurement-cookies/), resumen de iubenda
