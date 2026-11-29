# Decisiones

Cada decisión tiene un estado: **Aceptada** o **Pendiente**. Una pendiente lleva una opción por defecto, que es la que se implementa si nadie la cambia antes del PR que la necesita.

## ADR-001 · Astro con salida estática

**Aceptada.** Cada página se genera como HTML completo en la compilación. Google ejecuta JavaScript, pero los rastreadores de OpenAI, Anthropic y Perplexity no lo hacían en el estudio de Vercel de diciembre de 2024. Lo que no esté en el HTML no existe para ellos.

## ADR-002 · Una URL por cosa que se puede buscar

**Aceptada.** La serie, cada libro y el autor tienen su propia URL. En la v0 cada relato es una sección con ancla dentro de su libro; en la v1 pasa a tener página propia y el ancla se mantiene. Las pestañas del mockup se convierten en enlaces entre las dos páginas de libro.

## ADR-003 · Dominio propio y en un único sitio

**Aceptada.** La landing va en su propio dominio, el gratuito de Hostinger. El dominio solo aparece en `site` de `astro.config`; canonical, sitemap, Open Graph y JSON-LD se derivan de ahí. Si cambia, se actualiza ese valor y las URL antiguas se redirigen con 301 durante al menos un año. micllorente.com cambiará de dominio más adelante y queda fuera de este proyecto.

## ADR-004 · Todo el contenido en colecciones

**Aceptada.** Textos, datos e imágenes viven en `src/content/`. Las plantillas no contienen ningún texto de la web. Así el texto visible, los metadatos y el JSON-LD salen del mismo dato y no pueden contradecirse.

## ADR-005 · Un componente de imagen y texto

**Aceptada.** `BloqueMedia` cubre las cinco composiciones del mockup: `portada`, `libro`, `premisa`, `relato` y `cierre`. Recibe siempre los mismos datos y la variante solo cambia la composición en CSS. Cinco variantes es el tope: una composición que necesite otro HTML es otro componente.

## ADR-006 · Relatos en carrusel en móvil

**Aceptada.** Por debajo de 42rem los relatos de un libro se muestran en un carrusel horizontal con desplazamiento nativo y ajuste por tarjeta. En lista vertical la página medía 10.142 px y había 7.500 px hasta el botón de compra; con el carrusel son 4.555 y 1.963. Todas las tarjetas siguen en el HTML. Coste asumido: en móvil se ve un relato cada vez.

## ADR-007 · Sin `llms.txt` en la v0

**Aceptada.** Google no lo usa y, en el estudio de Ahrefs sobre 137.210 dominios, el 97 % de estos archivos no recibió ninguna petición en mayo de 2026. Se puede añadir después con un endpoint.

## ADR-008 · Bots de entrenamiento de IA

**Pendiente. Por defecto: permitidos.** GPTBot, ClaudeBot, Google-Extended y CCBot pueden rastrear. El objetivo es que los modelos conozcan los libros, y la web solo publica sinopsis y fragmentos. Los bots de búsqueda y los que abren una página a petición de un usuario se permiten siempre.

## ADR-009 · Analítica

**Pendiente. Por defecto: Umami autoalojado, sin cookies.** Sin coste y, si cumple las condiciones de la guía de la AEPD para medición de audiencia, sin banner de consentimiento. Google Analytics obligaría a ponerlo.

## ADR-010 · Despliegue

**Pendiente del plan de Hostinger. Por defecto: GitHub Actions compila y sube `dist/` por FTP o SFTP.** Hostinger sirve sitios estáticos en todos los planes con hPanel. Su despliegue desde Git está documentado para aplicaciones Node.js y pide plan Business o Cloud.

## ADR-011 · Ramas

**Aceptada.** `feature/NNN-nombre` → PR a `develop` → merge a `main`. `main` es producción y cada merge despliega. No se trabaja directamente en `develop` ni en `main`.

## ADR-012 · Fuente de verdad

**Aceptada.** `docs/architecture/` es la verdad de toda la web y `docs/specs/` la de cada PR. Si el código no coincide, se corrige primero el documento, en el mismo PR. Los planes de `docs/plans/` y `docs/plan.md` se guardan como registro y no se reescriben una vez mergeados. El documento de especificaciones compartido en Claude queda como historial.

## ADR-013 · Datos estructurados, los justos

**Aceptada.** JSON-LD para identificar sin ambigüedad la serie, los libros y el autor. Según la guía de Google, no son necesarios para aparecer en sus respuestas de IA, así que no se marca nada que no esté visible ni se añaden tipos por si acaso.

## ADR-014 · Mockups fuera de git

**Aceptada.** `mockups/` está en `.gitignore`. Es la referencia visual durante el desarrollo y no forma parte de la web.

## Fuentes

- [Optimizing your website for generative AI features on Google Search](https://developers.google.com/search/docs/fundamentals/ai-optimization-guide), Google Search Central
- [The rise of the AI crawler](https://vercel.com/blog/the-rise-of-the-ai-crawler), Vercel, diciembre de 2024
- [We Analyzed 137K Sites: 97% of llms.txt Files Never Get Read](https://ahrefs.com/blog/llmstxt-study/), Ahrefs
- [Deploy your Astro Site to Hostinger](https://docs.astro.build/en/guides/deploy/hostinger/), Astro
- [Guía de la AEPD sobre cookies de medición de audiencia](https://www.iubenda.com/es/blog/understanding-the-spanish-dpa-guide-on-audience-measurement-cookies/), resumen de iubenda
