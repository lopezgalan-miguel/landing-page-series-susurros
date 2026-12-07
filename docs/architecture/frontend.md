# Ficheros, páginas y componentes

Los nombres internos van en inglés y lo que ve el visitante, en castellano (ADR-015).

## Ficheros

```text
src/
  content/
    books/             2 entradas (YAML)
    stories/           17 entradas (Markdown con frontmatter)
    series/            1 entrada (YAML)
    legal/             2 entradas (Markdown con frontmatter): aviso-legal y privacidad
    ui.json            textos de interfaz (ADR-017)
  content.config.ts    esquemas de las colecciones y de ui.json
  assets/              imágenes originales: stories/, books/, series/, og/ (Open Graph, 1200 × 630) y tipografías (fonts/)
  components/          Brand, Header, Footer, Seo, MediaBlock, BookDetails, AmazonButton, StoryVideo, Faq, BookSwitcher, StoryCarousel, RichText, LegalPage, Analytics
  layouts/Base.astro
  lib/                 urls.ts (URL absolutas desde site), ui.ts y ui-schema.ts (textos de interfaz), esquemas de las
                       colecciones, validaciones entre entradas (content-validation.ts) y los loaders que las
                       ejecutan al cargar books y stories (validated-loaders.ts), relatos por libro ordenados
                       (stories.ts: `sortStoriesOfBook` pura y `getStoriesByBook(bookId)`),
                       schema.ts (generadores puros de JSON-LD: `WebSite`, `BreadcrumbList`, `BookSeries`, `Book` y `ProfilePage`; omiten el dato que falta)
                       site-pages.ts (páginas indexables, con las 17 de relato, para el sitemap y las migas)
                       robots.ts (lista de bots de `web.md` y generación de `robots.txt`)
                       media-block.ts (variantes de `MediaBlock` y anchos de sus imágenes, `imageWidthsFor`),
                       links.ts (URL de Amazon de un libro, un formato y una posición, con la etiqueta de Attribution si existe),
                       analytics.ts (funciones puras: configuración, host de producción y cuerpos de la visita y de los eventos para `POST /api/send` de Umami)
                       video.ts (URL del Short y del reproductor de `youtube-nocookie.com` a partir del identificador)
                       books.ts (`otherBookOf`: el otro libro de la serie para el enlace del cierre)
                       rich-text.ts (cursiva y salto de línea de los textos, en fragmentos)
                       y legal-schema.ts (esquema estricto de la colección `legal`)
  pages/               index, [book], mic-llorente, relatos/[story], aviso-legal, privacidad, 404, robots.txt.ts y sitemap.xml.ts
  styles/global.css    Tailwind, su tema con los tokens del mockup, @font-face y base mínima
public/                solo el favicon
lighthouserc.json      presupuestos de Lighthouse CI (`pnpm lighthouse`), en la raíz
tests/
  unit/
  e2e/
docs/
mockups/               solo en local, fuera de git
```

Los nombres de `src/pages/` que son URL se quedan en castellano (`mic-llorente`, `aviso-legal`, `privacidad`, la carpeta `relatos/`); los parámetros dinámicos van en inglés.

## Páginas

Las páginas no contienen textos ni rutas de imagen: recorren las colecciones y `ui.json` y pasan cada entrada a los componentes.

| Página | Plantilla | Qué compone |
| --- | --- | --- |
| La serie | `index.astro` | `MediaBlock` (`hero`), sección «Los libros» con la frase fija y dos `MediaBlock` (`book`), autor en dos líneas y `Faq` (solo con preguntas) |
| Libro | `[book].astro`, una plantilla para los dos | `h1` con resumen y frase fija de la serie, `BookSwitcher`, `MediaBlock` (`premise`), lista de `MediaBlock` (`story`), `BookDetails`, `Faq` (solo con preguntas) y `MediaBlock` (`closing`) |
| El autor | `mic-llorente.astro` | `h1` con el nombre, frase fija, biografía (si existe), los dos libros enlazados y perfiles |
| Legales | `aviso-legal.astro` y `privacidad.astro` | `LegalPage` con la entrada de `legal` del mismo id; el aviso legal añade en el slot el bloque del titular |
| No encontrada | `404.astro` | Texto y enlace a la portada |
| Relato | `relatos/[story].astro`, una plantilla para los 17 | `MediaBlock` (`story`, con el `h1`), fragmento (si hay cuerpo), `StoryVideo` (si hay Short) y enlace al libro con `AmazonButton` |

La portada provisional del PR-01 (con `ui.home`) se sustituye en el PR-04 por la portada real que describe «Portada de la serie».

## Componentes

| Componente | Recibe | Pinta |
| --- | --- | --- |
| `Base` | Título, descripción, `image` (opcional; sin ella, la de la serie) y `structuredData` (lista de objetos JSON-LD) | `html` con `lang="es"`, `Seo`, `Header`, el contenido, `Footer` y `Analytics` |
| `Seo` | Lo mismo que `Base` | `title`, descripción, `canonical`, Open Graph, tarjeta de X y un bloque `<script type="application/ld+json">` con los objetos de `structuredData` (`set:html`); `noindex` si la página lo pide (404) |
| `Brand` | Nada | Cuadro con las iniciales y el nombre del autor, con los textos de `ui.json`, separados por un espacio en el HTML; el enlace se nombra con `brand.label` |
| `Header` | La ruta actual | `Brand` y navegación de cuatro entradas, con la página actual marcada con `aria-current` desde el servidor |
| `Footer` | Nada | `Brand` y enlaces legales, cada uno con su `href` de `ui.json` |
| `LegalPage` | El id de una entrada de `legal`; un slot | `Base` con el título y la descripción de la entrada, el `h1` con el título, el slot y el cuerpo Markdown renderizado |
| `MediaBlock` | `variant`, imagen, `alt`, antetítulo, título, nivel de titular (`headingLevel`: `h2` por defecto, `h3` o, solo en `hero` y `story`, `h1`), texto, `quote` (opcional, solo `premise`), `mobileImage` (opcional, solo `hero`), `href` (opcional, solo `book` y `story`: el título es un enlace estirado a esa dirección) y `priority` (opcional, la cabecera de la página de relato: la imagen se pide ya, con prioridad, y el bloque no lleva `reveal`); las acciones van en un slot | Imagen (`<picture>` compuesto con `getImage` de `astro:assets`) y texto en la composición de su variante; el texto pasa por `rich-text.ts` |
| `BookDetails` | Una entrada de `books` | Lista de definición con las filas de la ficha; una fila sin dato no se pinta |
| `AmazonButton` | Libro, formato (opcional; sin él, la primera edición) y posición (obligatoria: `card`, `closing` o `story`) | Enlace a la edición (`.button` del mockup), en pestaña nueva con `rel="noopener"`, con la URL de `lib/links.ts` para ese formato, el texto `amazon.label` de `ui.json` y un nombre accesible que empieza por ese texto y sigue con el título del libro (WCAG 2.5.3). La posición se pasa a `lib/links.ts`, que añade la etiqueta de Attribution del libro para esa posición, y el enlace lleva `data-analytics-event="amazon_click"`, `data-analytics-book` (id de la entrada), `data-analytics-format` y `data-analytics-position` |
| `Analytics` | Nada | Dentro de `Base`: el script que envía la visita al cargar y los eventos de los elementos con `data-analytics-event`. No pinta marcado |
| `Faq` | Lista de pregunta y respuesta | Cada pregunta como titular, con su respuesta; con la lista vacía no pinta nada |
| `StoryVideo` | Un relato con Short | Fachada del vídeo: figura 9:16 con la imagen del relato (`astro:assets`) y un enlace al Short; con JavaScript, al pulsar se sustituye por el `iframe` del reproductor |
| `BookSwitcher` | El libro actual | Dos enlaces normales entre las páginas de libro (título y número de relatos), con el actual marcado con `aria-current="page"` |
| `StoryCarousel` | El número de relatos de la lista | Flechas y contador del carrusel de relatos (`.story-pager` del mockup), justo después de la `<ol>`, y el script que los activa |
| `RichText` | Un texto de las colecciones | Sus fragmentos de `rich-text.ts` como texto, `<em>` y `<br>`, sin contenedor: el elemento (`p`, `h1`…) lo pone quien lo usa. Lo usan la página de libro (título y resumen) y `MediaBlock` |

`Base` delega los metadatos en `Seo`, que calcula el `canonical` con `absoluteUrl` de `lib/urls.ts`, `Astro.site` y la ruta actual, y la URL absoluta de la imagen. Cada página construye su JSON-LD con las funciones de `lib/schema.ts` y se lo pasa a `Base`: `WebSite` en todas y `BreadcrumbList` en todas salvo la portada y la 404, que solo lleva `WebSite`. Las migas son dos (tres en una página de relato: Inicio, el libro con su título y el relato): la portada, con la etiqueta «Inicio» de `nav.items` (`homeLabel` de `lib/ui.ts`), y la página, con el nombre de su `h1` (título del libro, `author.name` o `title` de la entrada legal). `robots.txt.ts` y `sitemap.xml.ts` son endpoints estáticos que usan `context.site`; el sitemap sale de `lib/site-pages.ts`, incluye las 17 páginas de relato y no incluye la 404, que lleva `noindex`. Además `Base` lleva un enlace de salto, con el texto de `ui.json`, a `<main id="contenido">`, y declara el favicon (`<link rel="icon">` a `/favicon.svg`).

El favicon es un archivo del sitio, no una imagen de contenido: está en `public/` y su ruta es fija en `Base`, igual que las tipografías. No pasa por `src/content/`.

### Portada de la serie

`index.astro` pinta, en este orden:

1. **Hero.** `MediaBlock` (`hero`) con `series.hero`: el único `h1` de la página, con `hero.tagline`; antetítulo, texto y, en el slot, el botón «Descubrir los libros» (`home.discover`, enlace al ancla de la sección de libros) y el aviso «Desplázate para explorar» (`home.scroll`). La imagen es `hero.image` y `hero.mobileImage` (apaisada, 900 × 507) en móvil; ambas decorativas (`alt` vacío).
2. **Los libros.** Sección con `id` de ancla, `h2` «Los libros» (`home.booksHeading`), la frase fija de la serie (`series.description`, con `RichText`) y las dos tarjetas por `number` (`MediaBlock` `book`), con el título del libro como `h3`. La sección lleva de fondo la imagen decorativa `booksBackground` (`gallery.webp`, `alt` vacío). Medidas de `.library`, `.books` y `.book-card` del mockup.
3. **Autor, en dos líneas.** Línea 1, el nombre (`author.name`); línea 2, la frase fija (`author.phrase`) con el enlace a `/mic-llorente/` (`home.authorLink`). Si falta la frase, solo el nombre y el enlace. Se compone con tokens y medidas vecinas: no está en el mockup.
4. **`Faq`**, solo si la serie tiene preguntas (`series.faq`); hoy no se pinta. Ninguna prueba compila el proyecto (ADR-018) ni cubre este caso: el orden con preguntas se revisa en QA. Su titular es `h2` y las preguntas, `h3`.

Titulares sin saltos: `h1` del hero, `h2` de «Los libros», `h3` de cada tarjeta, `h2` de las preguntas.

**Tarjeta de libro** (`MediaBlock` `book`): antetítulo `premise.eyebrow` («Libro 1 · Diez relatos»), título (`h3`), `summary` y cubierta inclinada (`.cover`; la de Lamentos gira al otro lado), con `book.cover.alt`. Las acciones del slot (`.book-actions`), en este orden: «Ver en Amazon» (`AmazonButton`, posición `card`), «Leer un fragmento» (`bookActions.excerpt`, pestaña nueva con `rel="noopener"`, con `data-analytics-event="excerpt_click"` y `data-analytics-book`) y «Ver los {count} relatos» (`home.seeStories`, con `details.stories`; enlace a la página del libro). Toda la tarjeta lleva a la página del libro (spec 013; la tarjeta de relato de la página de libro hace lo mismo hacia `/relatos/<id>/`, con el `id` de ancla intacto): el título es un enlace (`href` de `MediaBlock`) cuyo `::after` cubre la tarjeta, y las acciones quedan por encima con su propio destino. Al pasar el ratón, o con el foco de teclado en el título, el reborde pasa a `#a83947`. Por debajo de 42rem la tarjeta se apila y el botón de compra ocupa todo el ancho; todo con 44 px de alto como mínimo y sin desplazamiento horizontal a 390 px.

**Título y descripción.** Salen de `series.seo`, obligatorio.

### Página de relato

`relatos/[story].astro` genera una ruta por entrada de `stories` (`getStaticPaths`), así que salen las 17 aunque un relato no tenga fragmento ni Short. `title` y descripción salen de `story.seo`, obligatorio; la imagen de Open Graph es la de la serie. En este orden:

1. **Cabecera.** `MediaBlock` (`story`, con `priority`) con el título como `h1`, la imagen y la sinopsis, sin antetítulo. La imagen va con prioridad (`loading="eager"`, `fetchpriority="high"`, sin `reveal`): es el LCP. Fuera de la lista no hay `group` que alterne el lado: la imagen va a la izquierda. Por debajo de 42rem se apila como una tarjeta del carrusel (borde `#cea29c38` y fondo `#150f11`). En la lista del libro la variante sigue `lazy` y con `mobile:reveal`.
2. **Fragmento.** El cuerpo del Markdown, renderizado con `render()` de `astro:content`, bajo un `h2` con el texto `story.excerptHeading` de `ui.json`; solo si el cuerpo tiene texto.
3. **Vídeo.** `StoryVideo`, solo si el relato tiene `short`.
4. **Enlace al libro.** Enlace a la página del libro con el texto `story.bookLink` de `ui.json`, una plantilla en la que `{book}` es el título del libro en cursiva, de 44 px de alto como los enlaces del cierre, y `AmazonButton` con `position="story"`, separados de lo anterior por la línea del tema.

Titulares sin saltos: `h1` del título, `h2` del fragmento y, en su cuerpo, desde `h3`. Diseño fuera del mockup: se compone con los tokens del tema y las medidas de las secciones vecinas (`gutter`, `container`, `line`, `serif`). 44 px de área táctil, foco visible y sin desplazamiento horizontal a 390 px.

### Página del autor

`mic-llorente.astro`: `h1` con `author.name`; justo debajo, la frase fija (`author.phrase`, `RichText`); la biografía (`author.bio`) solo si existe; la lista de los dos libros, enlazados a sus páginas, bajo un `h2` (`author.booksHeading`); y los perfiles oficiales (`author.profiles`) bajo otro `h2` (`author.profilesHeading`), cada uno con pestaña nueva y `rel="noopener"`. Su diseño está fuera del mockup: se compone con los tokens y las medidas de las secciones vecinas (`gutter`, `container`, `line`, `serif` en titulares), como `BookDetails` y `Faq`. Título de la página: el nombre del autor; descripción: su frase fija sin marcas o, si falta, la biografía (`author.bio`) sin marcas; si faltan las dos, la compilación falla para no repetir la descripción de la portada.

### Páginas legales

`aviso-legal.astro` y `privacidad.astro` son páginas finas que pasan su id a `LegalPage`. No hay ruta dinámica, porque `[book].astro` ya ocupa la raíz.

- `h1` con `title` de la entrada; es también el `title` de la página, y la descripción, la de la entrada.
- **Bloque del titular**, solo en el aviso legal: va en el slot, antes del cuerpo, y es una lista de definición con los cuatro datos de `series.owner` (`name`, `taxId`, `address`, `email`) bajo un `h2` (`legal.ownerHeading`) y con las etiquetas de `legal.ownerLabels`. Mientras la fase 0 no dé los datos, se leen los marcadores «Pendiente: …».
- Cuerpo: el Markdown de la entrada, renderizado en el HTML de la compilación; sus titulares empiezan en `h2`, sin saltos.
- Diseño fuera del mockup: se compone con las medidas de la página del autor (márgenes `gutter`, cabecera fija, columna de `62rem` como máximo, titulares en `serif`) y los tokens del tema. Los enlaces sueltos (cabecera, pie) conservan 44 px de área táctil a 390 px; los que van dentro de un párrafo del cuerpo Markdown son de color `paper` y subrayados, con la altura de su línea de texto: como enlaces en línea con el texto, quedan exentos del tamaño de área táctil (WCAG 2.5.8). Sin JavaScript.

### Navegación y pie

- La navegación tiene cuatro entradas, en este orden: «Inicio» (`/`), los dos libros (`/susurros-de-terror/` y `/lamentos-de-terror/`) y el autor (`/mic-llorente/`). Los textos y las rutas están en `ui.json` (`nav.items`). La cabecera no lleva el enlace «Web del autor»; ese enlace está en los perfiles de la página del autor.
- **A 390 px.** Cuatro entradas no caben junto a la marca completa. Las etiquetas son cortas («Inicio», «Susurros», «Lamentos», «Autor») y, por debajo de 42rem, el nombre de la marca («Mic Llorente») se oculta a la vista pero sigue accesible (clase `sr-only` de Tailwind, sin `display: none`), de modo que solo se ve el cuadro «ML». El nombre accesible del enlace (`brand.label`) no cambia. Cada enlace conserva 44 px de área táctil.
- `aria-current="page"` lo pone el servidor, al comparar la ruta de la página con la de cada entrada (rutas normalizadas, con barra final); en la portada solo «Inicio». En una página que no es ninguna entrada (404, relato) no se marca ninguna. Sin JavaScript se lee igual.
- El pie lleva `Brand` y los enlaces legales «Aviso legal» y «Privacidad». Desde el PR-05 son enlaces con `href` (`/aviso-legal/` y `/privacidad/`, de `ui.json`), con 44 px de área táctil, y están en todas las páginas.
- Las entradas de la navegación y del pie, con su texto y su ruta, están en `ui.json`.

### Variantes de `MediaBlock`

Desde el PR-04 el tipo de `variant` admite `hero`, `book`, `premise`, `story` y `closing`; una variante que no existe es un error de tipos. Son cinco, el tope de ADR-005: una sexta exige un ADR nuevo.

| Variante | Dónde | Composición |
| --- | --- | --- |
| `hero` | Portada de la serie | Imagen de fondo a toda pantalla con el texto encima (`.hero` del mockup) |
| `book` | Portada de la serie | Tarjeta con la cubierta inclinada, texto y acciones (`.book-card`, `.book-display`, `.cover`, `.book-body` y `.book-actions` del mockup) |
| `premise` | Inicio de cada libro | Imagen apaisada del A+ junto al texto |
| `story` | Lista de relatos y cabecera de la página de relato | Imagen cuadrada y texto, alternando el lado en escritorio en la lista; en la cabecera de relato lleva el `h1` y la imagen con prioridad |
| `closing` | Final de cada libro | Tarjeta con imagen, texto y acciones |

**Cita de la premisa.** `premise.quote` (obligatorio en `books`) llega a `MediaBlock` en la prop opcional `quote`, que no usan todas las variantes: solo `premise` la pinta, como un `<p>` en cursiva con la tipografía `serif`, justo debajo del texto (`.preface-voice` del mockup, color `#ead9d2`, `clamp(1.3rem, 1.75vw, 1.55rem)`). Las demás variantes ignoran `quote`. No va en el slot, que se reserva para las acciones, ni se mezcla con `text`, para que la cita conserve su propio párrafo y su estilo. Pasa por `rich-text.ts` como el resto de textos.

**Imagen de móvil del hero.** `mobileImage` es la segunda excepción a «los mismos datos» de ADR-005, junto a `quote`: prop opcional que solo usa `hero` (`series.hero.mobileImage`, apaisada, 900 × 507). Se sirve por debajo de 42rem, en lugar de `image`, con un `<picture>` cuyo `<source media>` (`(width < 42rem)`, en AVIF y WebP) cambia de imagen en ese corte. Como el componente `Picture` de Astro no admite `<source media>`, `MediaBlock` compone el `<picture>` de todas las variantes con `getImage`. De la imagen de móvil solo se sirve el original: al cubrir una pantalla vertical siempre se pinta más ancha que sus 900 px. Solo tienen prioridad (`loading="eager"` y `fetchpriority="high"`) la imagen del hero y la de la cabecera de la página de relato. Las demás variantes ignoran `mobileImage`.

**Fondo de la tarjeta de libro.** Como en el mockup, `.book-display` lleva `gallery.webp` bajo un degradado radial (Susurros: `ellipse at 50% 58%, #75242b99, #2c1618a8 41%, #100c0dd6 82%` y la imagen en `left center / cover`; Lamentos: `ellipse at 61% 53%, #68262cbd, #27171aca 45%, #110c10de 81%` y la imagen en `right center / cover`). `MediaBlock` no recibe una tercera prop: `index.astro` resuelve `series.booksBackground` una sola vez y la expone como propiedad CSS personalizada en la sección «Los libros»; la usan el `::before` de la sección y el `.book-display` de cada tarjeta, así que `gallery.webp` es la misma URL y se descarga una sola vez.

### Página de libro

- **Estructura.** `[book].astro` genera una ruta por entrada de `books` (`getStaticPaths`); un libro que no existe da la 404. `title`, descripción e imagen salen de `book.seo`, que es obligatorio y cumple los límites de web.md (60 y 155).
- **Frase fija de la serie.** Un párrafo propio debajo del resumen, dentro de la cabecera de la página, pintado con `RichText` desde `series.description`; es idéntico al de la portada (la misma fuente, sin variaciones). Si el dato falta, no se pinta.
- **Orden.** `h1` con el título, el resumen y la frase fija debajo, `BookSwitcher`, `premise`, relatos, `BookDetails`, `Faq` (solo si el libro tiene preguntas), `closing`.
- **Titulares sin saltos.** El título del libro es el único `h1`. El titular de `premise`, de la ficha, de las preguntas y del cierre es `h2`; el título de cada relato, también `h2` dentro de la lista, y cada pregunta de `Faq`, `h3`.
- **Anclas.** Cada relato es un elemento con `id` igual al id de la entrada (`la-foto`) y `scroll-margin-top` de la altura de la cabecera fija (`--spacing-header`), para que no quede tapado.
- **Faq vacía.** Los dos libros tienen hoy `faq: []`: la sección no se pinta. Ninguna prueba compila el proyecto (ADR-018) ni cubre este caso: el orden con preguntas se revisa en QA.
- **Relatos.** Una lista ordenada (`<ol>`, con `role="list"` para Safari y sin el marcador del navegador), de `62rem` como máximo, con un `<li>` por relato de `getStoriesByBook`. El `<li>` lleva el ancla, la línea de arriba (y la de abajo en el último), el relleno vertical y la clase `group`; dentro, `MediaBlock` (`story`). En escritorio y tableta (desde 42rem), filas de imagen cuadrada y texto en rejilla `.82fr/1fr` que alterna con `nth-child(even)`: en los pares la rejilla pasa a `1fr/.82fr` y el texto se coloca primero solo con CSS (`order`), así que el HTML es el mismo en todas las filas y se lee imagen, número, titular y sinopsis. El número del relato es `order` a dos cifras (`01`), pasa como antetítulo y la variante `story` lo pinta como `.story-number`, decorativo (`aria-hidden="true"`). Las imágenes de Lamentos son de 600 × 600.
- **Enlace de la tarjeta de relato.** Desde el PR-10 toda la tarjeta lleva a `/relatos/<id>/`: el título es un enlace estirado (`href` de `MediaBlock`, como en la tarjeta de libro, spec 013) cuyo `::after` cubre la tarjeta. El carrusel sigue deslizándose con el dedo y el teclado, y el ancla `#<id>` sigue llevando a la tarjeta.
- **Imágenes.** `<picture>` con AVIF y WebP, compuesto en `MediaBlock` con `getImage` de `astro:assets` (el mismo HTML que daría `Picture`, que no admite un `<source media>` para la imagen de móvil del hero), varios anchos que nunca superan el del original, `alt`, `width` y `height`. Los anchos salen del original (`imageWidthsFor` de `src/lib/media-block.ts`): los de referencia que quedan claramente por debajo de él y el propio original, así que una imagen de 600 px también tiene varios. El `<img>` de reserva va en WebP, nunca en PNG ni JPEG, y cada variante da su `sizes`.
- **`BookDetails`.** Filas, en este orden: género, relatos, páginas, idioma y fecha de publicación. Las etiquetas y el titular salen de `ui.json`. `details.language` guarda el código (`es`): el nombre visible («Español») es un texto de interfaz de `ui.json`, no de la colección; un código sin nombre en `ui.json` no se pinta. La fecha se formatea con la localización `es` en formato largo («1 de octubre de 2025») y en UTC, la zona en que YAML lee la fecha, para que no salga el día anterior al compilar al oeste de UTC. Una fila sin dato no se pinta (hoy faltan páginas y fecha).
- **`Faq` y ficha.** No están en el mockup: se componen con los tokens y las medidas de las secciones vecinas (márgenes `gutter`, ancho `container`, `line` para separadores, `serif` en titulares).
- **Cierre.** `MediaBlock` (`closing`) con los datos de `book.closing`, sin antetítulo, después de los relatos y de `StoryCarousel` (`.book-closing` del mockup): tarjeta de `62rem` como máximo con borde `#cea29c38` y fondo `#150f11`, separada `clamp(2.25rem, 5vw, 4.5rem)` de lo anterior (`2rem` por debajo de 42rem). Imagen y texto en `1.1fr/1fr`; la figura mide `21rem` de alto como mínimo y la imagen la cubre (`object-fit: cover`, `loading="lazy"`). Como la cubre, una imagen más apaisada que la figura se pinta más ancha que ella y se recorta por los lados: el `sizes` describe ese ancho pintado, no el de la figura (`sizes="auto"` no vale, mide la figura). Por debajo de 42rem es el ancho de la página menos los márgenes; desde 42rem, `47rem`: con Susurros (1280 × 793) la imagen se pinta entre unos 35rem y 47rem según la ventana (justo en 42rem la figura es estrecha y alta), y con Lamentos, cuadrada, el archivo mayor es el original de 600 px, así que no descarga de más. El texto, con relleno `clamp(1.5rem, 3.4vw, 3.25rem)`, va centrado en la altura de la tarjeta, y el titular, sin margen arriba. Por debajo de 42rem se apila: la figura en `16/10` y el texto debajo.
- **Acciones del cierre** (slot de `closing`, `.book-actions` del mockup), en este orden: «Ver en Amazon» (`AmazonButton`), el fragmento (`excerpt`, pestaña nueva con `rel="noopener"`, texto `bookActions.excerpt`, con `data-analytics-event="excerpt_click"` y `data-analytics-book`) y el enlace al otro libro, por su ruta interna. Ese enlace va al siguiente de la serie por `number` («Seguir con», `bookActions.nextBook`) o, desde el último, al primero («Empezar por», `bookActions.previousBook`), seguido del título del otro libro en cursiva (`<em>`). Los dos enlaces de texto son `.sample-link` (`#eac5be`, subrayados, `.875rem` y 500) y el del otro libro, en `rose`. Todas con 44 px de alto como mínimo; por debajo de 42rem el botón ocupa todo el ancho y los dos enlaces van debajo.
- **Carrusel, estilos.** Por debajo de 42rem la misma lista es un carrusel horizontal solo con CSS (`.story-list` del mockup en ese corte): rejilla en columna con `grid-auto-columns: 84%` y `.9rem` de separación, sangrada hasta los bordes de la pantalla (margen negativo y relleno del `gutter`, `.25rem` arriba y `1rem` abajo), `overflow-x: auto`, `scroll-snap-type: x mandatory`, `scroll-padding-inline` del `gutter`, `overscroll-behavior-x: contain` (la rueda vertical sigue moviendo la página) y sin barra (`scrollbar-width: none` y `::-webkit-scrollbar` oculto para los Safari que solo leen ese). Cada `<li>` es una tarjeta: borde de 1 px `#cea29c38`, fondo `#150f11`, sin relleno ni las líneas de la lista, `scroll-snap-align: start`; dentro, la imagen arriba sin marco ni sombra (solo la línea `line` debajo) y el texto con el relleno de `.story-copy` (`1.05rem 1.1rem 1.35rem`), el número a `.55rem` y el titular de `2.15rem` a `.65rem` de la sinopsis. La `<ol>` lleva `tabindex="0"`: es una sola parada de tabulación, se desplaza con las flechas del teclado y muestra el foco por dentro. Las anclas siguen funcionando: al abrir `#la-foto` la página baja y la lista se desplaza hasta la tarjeta.
- **Carrusel, marcado.** `StoryCarousel` va justo después de la `<ol>` (el script toma la lista como su hermano anterior) y pinta `.story-pager`: botón anterior, contador y botón siguiente, en ese orden. Los botones son `type="button"`, de `2.75rem` (44 px), con borde de 1 px `#c0757b54`, sin fondo, en `paper`, con el icono SVG del mockup (`viewBox` de 16, trazo de 1.5 en `currentColor`, `aria-hidden="true"`) y el nombre en `aria-label` desde `ui.json` (`carousel.previous` y `carousel.next`); desactivados, `disabled` y opacidad `.35`. El contador (`.pager-count`) es `serif` de `1.4rem` en `muted`, cifras tabulares, centrado y de `4.75rem` como mínimo; el número actual va en su propio `<span>` en `rose` y el total sale del número de relatos (`01 / 10`). El contador lleva `role="status"`: al cambiar de relato el lector de pantalla lo anuncia. La fila está centrada, con `1.1rem` de separación y `.1rem` por encima. Todo está en el HTML con el atributo `hidden` (que gana con `!important` en la base de Tailwind): sin JavaScript no aparece ni recibe el foco y el carrusel se desliza igual. El script quita `hidden` y desde ahí el CSS decide: `display: none` desde 42rem y `flex` por debajo, así que la fila sigue a la ventana sin más JavaScript.

## Estilos

Tailwind CSS (ADR-016). Los tokens de `:root` del mockup son el tema de Tailwind y los componentes usan clases de utilidad. `global.css` importa Tailwind y define el tema, las `@font-face` y una base mínima; no hay más CSS propio que el que Tailwind no puede expresar.

| Token | Valor |
| --- | --- |
| `paper` | `#f3e9e1` |
| `muted` | `#c1aeaa` |
| `rose` | `#ed9d99` |
| `wine` | `#8d2d39` |
| `ink` | `#100c0d` |
| `line` | `#e5c3bd30` |
| `serif` | `"Instrument Serif", Georgia, serif` |
| `sans` | `"DM Sans", system-ui, sans-serif` |
| `gutter` | `clamp(1.25rem, 5.75vw, 6.5rem)` |
| `container` | `75rem` |
| `header` | `5.125rem`; `4.5rem` por debajo de 52rem y `4.25rem` por debajo de 42rem |
| `ease` | `cubic-bezier(.19, 1, .22, 1)` |

- El cuadro de `Brand` va en Instrument Serif a peso 400 (`font-normal`), como el atajo `font` de `.brand-mark` en el mockup. Instrument Serif solo existe en 400: si heredara el 600 del enlace, el navegador sintetizaría la negrita.
- Tipografías: Instrument Serif (normal y cursiva) y DM Sans, autoalojadas en WOFF2 en `src/assets/fonts/`. `Base` precarga las tres (`rel="preload"`): DM Sans e Instrument Serif normal, para que la cabecera no cambie de medida al cargarlas, y la cursiva, que usan la cita de la premisa y las cursivas de los textos: sin ella, al abrir el ancla de un relato sin JavaScript el navegador calcula el desplazamiento con la tipografía de reserva y el relato queda bajo la cabecera. `body` lleva el fondo `ink`.
- En el tema de Tailwind (`@theme` de `global.css`) los tokens son `--color-*`, `--font-serif`, `--font-sans`, `--spacing-gutter`, `--spacing-header`, `--container-container` y `--ease-ease`, y se usan como `bg-ink`, `text-paper`, `font-serif`, `px-gutter`, `min-h-header`, `max-w-container` y `ease-ease`. La altura de la cabecera cambia en los cortes sobrescribiendo `--spacing-header` en la base.
- Dos cortes: 52rem y 42rem, como breakpoints `tablet` y `mobile` del tema (variantes `max-tablet:` y `max-mobile:`). Por debajo de 42rem la navegación se compacta, las tarjetas se apilan y los relatos pasan a carrusel.
- Los cortes excluyen el valor límite (`width < 52rem`, `width < 42rem`), como las variantes `max-*:` de Tailwind; las `@media` de la base usan la misma forma para que a 672 px la altura de la cabecera y su rejilla salgan del mismo corte. El mockup usa `max-width` (lo incluye): solo difiere en ese píxel.
- Las medidas que no estén aquí se toman del mockup.

## Comportamiento

Todo funciona sin JavaScript. Con él se añade:

- **Navegación:** da fondo a la cabecera al bajar más de 40 px; `aria-current` no lo pone el script, sino el servidor. El script solo pone o quita el atributo `data-scrolled` en la cabecera; el fondo opaco y la línea inferior salen de clases de Tailwind (`data-scrolled:`), y sus transiciones solo se aplican sin movimiento reducido. Sin JavaScript la cabecera conserva el degradado.
- **Carrusel de relatos en móvil:** el desplazamiento y el ajuste por tarjeta son nativos de CSS (rejilla en columna, `grid-auto-columns: 84%`, `scroll-snap-type: x mandatory`, sin barra). El script de `StoryCarousel` muestra las flechas y el contador, calcula el índice con `scrollLeft` entre el paso de una tarjeta, escribe el contador a dos cifras, desactiva la flecha del extremo y mueve la lista al pulsar una flecha con `scrollBy` (`smooth`, o sin animación con movimiento reducido). El paso es la diferencia de `offsetLeft` entre las dos primeras tarjetas y se mide cada vez que se usa, porque cambia con el ancho; con la lista en vertical (desde 42rem) o con un solo relato vale 0 y el índice es el primero. En el extremo derecho de la lista el índice es el último. El estado se sincroniza al arrancar, en cada `scroll` de la lista (agrupado con `requestAnimationFrame`, así que el contador sigue a la lista mientras se desliza, con el dedo, la rueda o el teclado) y al cambiar el tamaño de la ventana; además se sincroniza en el acto, sin `requestAnimationFrame`, cuando un enlace de tarjeta recibe el foco (`focusin` de la lista), para que el siguiente Tab ya encuentre la flecha activada. Solo cambia el número del `<span>`, no el contador entero, y solo se reescribe cuando el número cambia (así `role="status"` anuncia cada relato una vez). Las flechas son botones nativos: responden a Intro y Espacio. Si la flecha que se desactiva al llegar al extremo tiene el foco, el script lo pasa a la flecha contraria (o a la lista, si las dos quedan desactivadas) sin desplazar la página (`preventScroll`), para que el foco no caiga en el `<body>`; si el foco estaba en otro sitio, por ejemplo al deslizar con el dedo, no lo toca. Con movimiento reducido el desplazamiento no es suave.
- **Analítica:** el componente `Analytics` (en `Base`) lleva un script propio, empaquetado por Astro, que solo actúa si `location.host` es el host de `site` (que le llega de la compilación) y hay punto de envío e identificador del sitio. Al cargar envía la visita; al pulsar un elemento con `data-analytics-event` (o algo dentro de él: escucha `click` y `auxclick` por delegación en `document`, así que cuentan el clic, Intro, Ctrl o Cmd + clic y el botón central, pero no el derecho) envía el evento con los `data-analytics-*` que tenga en ese momento (`amazon_click`: libro, formato y posición; `excerpt_click`: libro). Es un `POST` con `fetch` (`keepalive`, `credentials: 'omit'`) al punto de envío de Umami, con el cuerpo `{type, payload}` de `lib/analytics.ts`. Nunca cancela el clic: los botones abren su destino aunque el envío falle. No usa cookies, `localStorage` ni `sessionStorage`. El punto de envío y el identificador salen de `PUBLIC_ANALYTICS_ENDPOINT` y `PUBLIC_ANALYTICS_WEBSITE_ID`, declaradas en `astro.config.mjs` junto a `site` (datos de despliegue públicos, no secretos; valores provisionales hasta que exista la instancia, con un host reservado `.invalid`); se pueden sustituir con variables de entorno al compilar.

- **Vídeo del relato:** sin JavaScript, `StoryVideo` es la imagen del relato con un enlace al Short en YouTube (`https://www.youtube.com/shorts/<id>`, pestaña nueva con `rel="noopener"`, 44 px, nombre accesible de `ui.json`). Con JavaScript, al pulsar se sustituye por un `iframe` 9:16 de `https://www.youtube-nocookie.com/embed/<id>?autoplay=1` con `title` de `ui.json` y la pantalla completa en `allow` (sin `allowfullscreen`, que el navegador da por repetido). Antes de pulsar no se carga nada de YouTube y la imagen nunca es una miniatura suya. Las URL salen de `lib/video.ts`.

**Aparición al hacer scroll** (spec 015), solo con CSS y sin JavaScript: la utilidad `reveal` de `global.css` anima cada bloque, de transparente y `1.25rem` más abajo a su sitio, con una línea de tiempo de vista (`animation-timeline: view()`, `animation-range: entry 0% entry 10rem`), así que va ligada al scroll y se deshace al subir. Solo en pantalla (`@media screen`: al imprimir, lo que no se ha visto saldría en blanco), dentro de `prefers-reduced-motion: no-preference` y de `@supports (animation-timeline: view())`: sin soporte (hoy, Firefox), con movimiento reducido o al imprimir todo se ve directamente. La llevan las tarjetas de libro y el bloque del autor de la portada; en la página de libro, cada relato (solo desde 42rem: en móvil el carrusel se desplaza en horizontal), la ficha, las preguntas y el cierre; en la página del autor, cada sección bajo su `h2`. No la llevan la cabecera, el pie, el hero, la entrada y la premisa del libro (primera pantalla y LCP) ni las páginas legales.

El selector de libro, que en el mockup son pestañas con JavaScript, aquí son dos enlaces normales.
