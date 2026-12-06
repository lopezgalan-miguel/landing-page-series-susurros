# Modelo de contenido

Cuatro colecciones en `src/content/`, cada una con su esquema, y un archivo de textos de interfaz, `ui.json`. La compilación falla si una entrada no lo cumple. Las imágenes se referencian desde las entradas y viven en `src/assets/`.

Los nombres de las colecciones y de los campos van en inglés; los valores que ve el visitante, en castellano (ADR-015).

## Formato de los archivos

Las cuatro colecciones usan el loader `glob` de Astro 7, que admite Markdown y YAML. El id de la entrada es el nombre del archivo sin extensión y es también la URL o el ancla.

| Colección | Archivos | Formato |
| --- | --- | --- |
| `books` | `src/content/books/<id>.yaml` | YAML |
| `stories` | `src/content/stories/<id>.md` | Markdown con frontmatter; el cuerpo es el fragmento de apertura, opcional |
| `series` | `src/content/series/<id>.yaml` (`serie.yaml`) | YAML |
| `legal` | `src/content/legal/<id>.md` | Markdown con frontmatter; el cuerpo es el texto de la página legal |

## Imágenes

Las imágenes originales viven en `src/assets/`, en carpetas y con nombres en inglés por id de entrada, y se copian del mockup sin recomprimir. Las entradas las referencian con una ruta relativa y el helper `image()` del esquema; ninguna ruta de imagen aparece fuera de `src/content/`.

| Imagen | Ruta |
| --- | --- |
| Relato (17) | `src/assets/stories/<id>.webp` |
| Cubierta de libro | `src/assets/books/<id>-cover.webp` |
| Cabecera (`premise`) | `src/assets/books/<id>-premise.webp` |
| Cierre (`closing`) | `src/assets/books/<id>-closing.webp` |
| Imagen de Open Graph (`seo.image`) | `src/assets/og/<id>.jpg` (la de la serie, `src/assets/og/series.jpg`), JPEG de 1200 × 630 exactos |
| Portada de la serie | `src/assets/series/hero.webp` |
| Portada de la serie en móvil (`hero.mobileImage`, 900 × 507) | `src/assets/series/corridor-mobile.webp` |
| Fondo decorativo de «Los libros» (`booksBackground`, 1740 × 980) | `src/assets/series/gallery.webp` |

`corridor-mobile.webp` y `gallery.webp` son del mockup, copiadas byte a byte, y entran con el PR-04.

Las imágenes de Open Graph se derivan de las del proyecto (recorte y reescalado a 1200 × 630) y se guardan en `src/assets/og/`: `series.jpg` (recorte de `hero.webp`), `susurros-de-terror.jpg` y `lamentos-de-terror.jpg` (recortes de la premisa de cada libro; la de *Lamentos de terror*, ampliada desde 970 × 600). Cada página con imagen propia tiene su archivo, distinto de los demás. Son provisionales, compuestas por un agente en el PR-06, y las revisa Miguel. Se componen aparte porque *Lamentos de terror* no tiene ninguna imagen de 1200 px de ancho y el servicio de imágenes no amplía. El autor, las legales y la 404 usan la de la serie.

## Cursiva y salto de línea

Los textos se guardan en texto plano, sin HTML, para que los metadatos y el JSON-LD salgan del mismo dato. La cursiva que el mockup marca con `<i>` o `<em>` va entre asteriscos (`*Susurros de terror*`); el salto de línea `<br>`, como `\n` dentro del texto. Los componentes convierten estas marcas en `<em>` y `<br>` al pintar; las pruebas que comparan con el mockup normalizan según esta convención. Afecta a la sinopsis de «La mujer», al cierre de *Lamentos de terror*, y al lema y al texto de `hero`. La función de `lib/rich-text.ts` los parte en fragmentos de texto, cursiva y salto de línea, sin HTML intermedio, y `MediaBlock` los pinta como texto, `<em>` y `<br>`.

## `books` · 2 entradas

El nombre del archivo es la URL: `susurros-de-terror` y `lamentos-de-terror`.

Subcampos, en inglés:

- `cover`: `image`, `alt`.
- `premise`: `image`, `alt`, `eyebrow`, `heading`, `text`, `quote`.
- `closing`: `image`, `alt`, `heading`, `text`.
- `details`: `genre`, `stories` (número de relatos), `pages`, `language`, `publicationDate`.
- `editions`: lista de `format`, `asin`, `isbn`, `url`.
- `attribution`: `card` (tarjeta de la portada), `closing` (cierre del libro) y `story` (enlace al libro de la página de relato), cada una opcional. Cada una es la cadena de parámetros de consulta que da la consola de Amazon Attribution, sin `?` (`maas=…&ref_=aa_maas&tag=maas`), no una URL.
- `faq`: lista de `question` y `answer`.
- `links`: lista de `name` y `url`.
- `seo`: `title`, `description`, `image`.

| Campo | Contenido | Regla |
| --- | --- | --- |
| `title` | Título del libro | Obligatorio; no vale vacío, solo espacios ni `null` (clave YAML sin valor), como en todos los textos obligatorios |
| `number` | Posición en la serie | 1 o 2, sin repetir |
| `summary` | Dos o tres frases con datos, para el primer párrafo y la tarjeta | Obligatorio |
| `cover` | Imagen de la cubierta y su texto alternativo | Obligatorio |
| `premise` | Imagen, texto alternativo, antetítulo, titular, texto y cita | Obligatorio |
| `closing` | Imagen, texto alternativo, titular y texto | Obligatorio |
| `details` | Género, número de relatos, páginas, idioma y fecha de publicación | Obligatorio, con género, relatos e idioma; páginas y fecha pueden faltar hasta la fase 0 (se omiten las claves o se dejan sin valor, `null`). Relatos y páginas, enteros positivos; la fecha, una fecha |
| `editions` | Lista: formato (`kindle`, `paperback`, `hardcover`), ASIN, ISBN y URL de Amazon | Al menos una; ASIN de 10 letras mayúsculas o cifras; URL `https` cuyo host es exactamente `amazon.es` o `www.amazon.es`; ISBN opcional hasta la fase 0 (se omite o se deja sin valor) |
| `excerpt` | URL del fragmento | Obligatorio en la v0; dirección web (`http` o `https`) |
| `attribution` | Etiqueta de Amazon Attribution por posición del botón (`card`, `closing`, `story`) | Opcional; cada etiqueta, parámetros `clave=valor` unidos por `&`, sin `?`. `amazonLink` los añade a la URL de la edición, sin cambiar su destino. Sin etiqueta el botón enlaza a la ficha tal cual y la compilación avisa de cada libro y posición sin ella, sin fallar |
| `faq` | Lista de pregunta y respuesta | Puede estar vacía; pregunta y respuesta no pueden ir vacías |
| `links` | Goodreads y otros perfiles del libro, con nombre y URL web | Opcional |
| `seo` | Título, descripción e imagen de Open Graph | Obligatorio: título (1 a 60 caracteres), descripción (1 a 155) e `image`, resuelta con `image()` y de 1200 × 630 exactos (el esquema rechaza otra medida; ver «Validaciones»). Título y descripción en texto plano, sin marcas; la descripción sale del `summary`. Valores provisionales del PR-06, preparados por un agente y pendientes de revisión de Miguel |

## `stories` · 17 entradas

El nombre del archivo es el ancla en su libro y la URL de su página (`/relatos/la-foto/`): `la-foto`, `el-restaurante`…

| Campo | Contenido | Regla |
| --- | --- | --- |
| `title` | Título del relato | Obligatorio |
| `book` | Referencia a una entrada de `books` | Obligatorio |
| `order` | Posición dentro del libro | Sin repetir dentro del mismo libro |
| `synopsis` | Una primera mirada, sin destripes | Obligatorio |
| `image` y `alt` | Imagen cuadrada y su texto alternativo | Obligatorios |
| `short` | Identificador del Short de YouTube | Opcional; 11 caracteres de `A-Z`, `a-z`, `0-9`, `-` y `_` (no vale una URL). Lo tienen 15 relatos; «La mujer» y «La hermana» no, y su página sale sin vídeo |
| Cuerpo | Fragmento de apertura | Opcional; no condiciona la página: sin cuerpo la página se genera igual y no pinta el fragmento. Hoy ningún relato lo tiene |
| `seo` | Título y descripción | Obligatorio desde el PR-10: título de 1 a 60 caracteres y descripción de 1 a 155, sin imagen de Open Graph (la página usa la de la serie). Las 17 sinopsis pasan de 155 caracteres y no valen como descripción. Valores provisionales, escritos por un agente a partir de la sinopsis, que revisa Miguel; no se repiten con los de ninguna otra página |

Recuento que comprueba la compilación: 10 relatos de *Susurros de terror* y 7 de *Lamentos de terror*, con órdenes consecutivos desde 1.

`image` es la imagen cuadrada de `src/assets/stories/` y `alt` su texto alternativo.

## `series` · 1 entrada

| Campo | Contenido | Regla |
| --- | --- | --- |
| `name` | Nombre de la serie | Opcional hasta la fase 0 (se omite o se deja sin valor): el mockup no contiene ningún nombre de serie (su `<title>` es «El miedo tiene voz · Mic Llorente») y no se inventa; si está, no vacío |
| `description` | Frase fija que define la serie | Opcional (se omite si falta); si está, no vacía, y se usa sin variaciones en la portada y en las dos páginas de libro. Valor provisional del PR-04, tomado del párrafo de `.library-intro` del mockup y pendiente de la fase 0: «Del miedo que se esconde en lo cotidiano al horror psicológico y sobrenatural.» |
| `hero` | Imagen, imagen de móvil, texto alternativo, antetítulo, lema y texto de la portada | Obligatorio; `mobileImage` es obligatoria y se resuelve con `image()`. `alt` es obligatorio como clave pero admite la cadena vacía: la imagen del mockup es decorativa (`alt=""`) y se carga tal cual, sin inventar texto; el resto de textos de `hero` no pueden ir vacíos |
| `booksBackground` | Imagen decorativa de fondo de la sección «Los libros» | Obligatoria, resuelta con `image()`; sin texto alternativo, porque es decorativa. La usan el fondo de la sección y el `.book-display` de las tarjetas de libro, como en el mockup (una sola URL, ver frontend.md) |
| `author` | Nombre, frase fija, biografía, lista de perfiles oficiales con nombre y URL | Obligatorio, con nombre y perfiles; `bio` opcional hasta la fase 0 (se omite y no se pinta). `phrase` es opcional, y el PR-04 la rellena con un valor provisional compuesto solo con datos del hero del mockup: «Mic Llorente es el autor de *Susurros de terror* y *Lamentos de terror*, dos libros de relatos de terror.» (pendiente de la fase 0) |
| `faq` | Lista de pregunta y respuesta sobre la serie | Puede estar vacía |
| `owner` | Datos del titular de la web para el aviso legal | Obligatorio desde el PR-05: si falta, la compilación falla. Objeto estricto con `name` (nombre y apellidos o razón social), `taxId` (NIF), `address` (domicilio) y `email` (correo de contacto), los cuatro textos obligatorios y no vacíos. `email` es texto y no formato de correo, para admitir los marcadores provisionales. Valores de la fase 0: «Pendiente: nombre y apellidos o razón social del titular», «Pendiente: NIF del titular», «Pendiente: domicilio del titular» y «Pendiente: correo electrónico de contacto»; no se inventa ningún dato real |
| `seo` | Título, descripción e imagen de Open Graph de la portada | Obligatorio, con los mismos límites y la misma regla de imagen de 1200 × 630 que en `books`. El PR-04 lo rellena con el título del mockup, «El miedo tiene voz · Mic Llorente», y la descripción de su `<meta>`: «Descubre Susurros de terror y Lamentos de terror, dos libros de Mic Llorente. Lee un fragmento y encuentra tu próxima lectura de terror.» |

Subcampos de `series`, en inglés:

- `hero`: `image`, `mobileImage`, `alt` (puede ser `""`, imagen decorativa), `eyebrow`, `tagline` (lema), `text`.
- `author`: `name`, `phrase` (frase fija), `bio`, `profiles` (lista de `name` y `url`).
- `booksBackground`: imagen decorativa (`gallery.webp`).
- `owner`: `name`, `taxId`, `address`, `email`.
- `seo`: como en la tabla.

**Título y descripción de las páginas.** `Base` exige título y descripción como cadenas, así que cada página fija sus reservas, siempre con datos de `src/content/` (ninguna plantilla escribe separadores ni textos). Las reservas nunca repiten el título ni la descripción de otra página (`web.md`, «title único»). Portada y libros: su `seo`, obligatorio, sin reservas. Página del autor: título `author.name`; descripción `author.phrase` sin marcas o, si falta, `author.bio` sin marcas; si faltan las dos, la compilación falla, porque cualquier otra reserva coincidiría con la de la portada. El título con separador del mockup («El miedo tiene voz · Mic Llorente») solo existe como valor de `series.seo`.

## `legal` · 2 entradas

El nombre del archivo es la URL: `aviso-legal` y `privacidad` (`/aviso-legal/` y `/privacidad/`). Las entradas se validan con `src/lib/legal-schema.ts`, un objeto estricto.

| Campo | Contenido | Regla |
| --- | --- | --- |
| `title` | Título de la página: es el `h1` y el `title` | Obligatorio; de 1 a 60 caracteres |
| `description` | Descripción de la página | Obligatoria; de 1 a 155 caracteres |
| Cuerpo | El texto, en Markdown | Los titulares empiezan en `h2` (el `h1` es `title`) y no saltan de nivel |

Los textos no nombran el dominio: dicen «este sitio web». El bloque con los datos del titular no va en el cuerpo, sino que lo pinta `aviso-legal.astro` desde `series.owner` y las etiquetas de `ui.legal`, para que el dato tenga una sola fuente.

## `ui` · `src/content/ui.json`

Textos de interfaz que no pertenecen a ningún libro, relato ni a la serie (ADR-017). Un único archivo, con claves en inglés y valores en castellano, sin multidioma. Se valida con un esquema declarado en `content.config.ts`: si falta un texto, la compilación falla.

| Clave | Contenido | Desde |
| --- | --- | --- |
| `brand` | Iniciales del cuadro («ML»), nombre del autor («Mic Llorente») y nombre accesible del enlace (`label`: «ML Mic Llorente, inicio»). `label` empieza por el texto visible, las iniciales y el nombre, y sigue con el destino, «inicio» (WCAG 2.5.3, «Label in Name») | PR-01 |
| `nav` | Etiqueta accesible de la navegación y lista de entradas con texto y ruta: «Inicio» (`/`), «Susurros», «Lamentos» y «Autor» (etiquetas cortas, por la anchura de 390 px) | PR-01; cuatro entradas desde el PR-04 |
| `footer` | Enlaces legales (`legalLinks`) con su texto («Aviso legal» y «Privacidad») y su ruta interna `href` (`/aviso-legal/` y `/privacidad/`), obligatoria desde el PR-05 | PR-01; `href` desde el PR-05 |
| `home` | Textos de interfaz de la portada: titular de la sección de libros (`booksHeading`: «Los libros»), botón del hero (`discover`: «Descubrir los libros»), aviso (`scroll`: «Desplázate para explorar»), plantilla del enlace de la tarjeta (`seeStories`: «Ver los {count} relatos») y enlace al autor (`authorLink`). Dejan de ser la portada provisional: título, descripción y texto salen de `series` | PR-01 (provisional); interfaz de la portada desde el PR-04 |
| `author` | Titulares de la página del autor: libros (`booksHeading`) y perfiles (`profilesHeading`) | PR-04 |
| `notFound` | Título, descripción, titular, texto y enlace a la portada de la página 404 | PR-01 |
| `legal` | Textos de interfaz de las páginas legales: titular del bloque del titular (`ownerHeading`) y etiqueta de cada dato de `series.owner` (`ownerLabels`: `name`, `taxId`, `address` y `email`). | PR-05 |

Claves nuevas previstas en el PR-03 (el esquema de `ui-schema.ts` es estricto: cada una se declara allí). Los valores salen del mockup salvo los de la ficha y las preguntas, que el mockup no tiene: titular de la ficha, etiquetas de fila, nombre visible del idioma y titular de preguntas los fija la implementación (decisión del PR-03) y viven solo en `ui.json`.

| Clave | Contenido | Desde |
| --- | --- | --- |
| `bookSwitcher` | Etiqueta accesible del selector de libro y plantilla del recuento de relatos | PR-03 |
| `amazon` | Texto del botón («Ver en Amazon») | PR-03 |
| `bookActions` | Texto del enlace al fragmento (`excerpt`: «Leer un fragmento») y comienzo del enlace al otro libro del cierre, al que la página añade su título en cursiva: hacia el siguiente de la serie (`nextBook`: «Seguir con») y hacia el anterior (`previousBook`: «Empezar por») | PR-03 |
| `carousel` | Etiquetas accesibles de las flechas anterior y siguiente (`previous` y `next`); el contador son números y no lleva texto | PR-03 |
| `bookDetails` | Titular de la ficha (`heading`: «Ficha del libro»), etiqueta de cada fila con el nombre del campo de `details` (`labels`: `genre`, `stories`, `pages`, `language` y `publicationDate`; las de páginas y fecha son obligatorias aunque hoy falte el dato) y nombres visibles de los idiomas por código (`languages`: `{ "es": "Español" }`, un mapa con claves ISO 639 en minúsculas y solo los idiomas que usa algún libro). Es la única clave con nombres de idioma: no son textos por idioma de la web, sino el nombre del idioma en que está escrito cada libro | PR-03 |
| `faq` | Titular de la sección de preguntas | PR-03 |
| `story` | Textos de la página de relato: enlace al libro (`bookLink`, plantilla con `{book}` una sola vez, donde va el título del libro), titular del fragmento (`excerptHeading`), nombre accesible del enlace al Short (`videoLink`) y `title` del reproductor (`playerTitle`), las dos plantillas con `{story}` una sola vez, donde va el título del relato | PR-10 |

Los PR siguientes añaden aquí los textos de interfaz que necesiten.

## Validaciones

- **De una entrada:** en el esquema Zod de `src/lib/`, importado por `content.config.ts` y sin datos. Astro dice la entrada y el campo al fallar.
- **Medidas de la imagen de Open Graph:** `seoWithImage` (`schema-fields.ts`) rechaza una imagen que no mida 1200 × 630 cuando `image()` le da sus metadatos, como en las pruebas unitarias. Con el loader `glob`, `image()` de Astro 7 solo devuelve la referencia al archivo, sin medidas, así que en `astro build` la regla la comprueba la prueba e2e de Open Graph sobre `dist/` (`web.md`).
- **Entre entradas:** funciones puras en `src/lib/` que se ejecutan en la compilación aunque ninguna página use la colección, de modo que `astro build` falla. Comprueban: `order` sin repetir y consecutivo desde 1 en cada libro, `number` sin repetir, libro referenciado existente (`reference()` de Astro 7 solo registra un error si la entrada no existe y la compilación sigue) y que cada libro tenga los relatos que dice su `details.stories` (10 y 7). Cada error dice la entrada y el campo, y salen todos a la vez.
- **Dónde se ejecutan:** en `content.config.ts`, los loaders `glob` de `books` y `stories` van envueltos (`src/lib/validated-loaders.ts`). Astro carga las colecciones en paralelo; el último de los dos en terminar valida el almacén entero de ambas, también las entradas que `glob` no vuelve a analizar porque no han cambiado desde la compilación anterior.
- La función de `lib/` que devuelve los relatos de un libro los entrega ya ordenados por `order`.

## Datos que faltan hasta la fase 0

Un dato que falta se **omite** (la clave no aparece en el archivo) y, solo en los campos que lo indican abajo, también puede dejarse **sin valor** (clave YAML con `null`). La entrada compila y no se inventa su texto. «Dejarlo vacío» en la especificación significa esto. No se escribe una cadena vacía. Los textos obligatorios (por ejemplo `title`) rechazan `null`, la cadena vacía y los espacios.

Campo a campo:

- **Admiten omitir o `null`** (`nullish()` en el esquema): `details.pages`, `details.publicationDate`, el `isbn` de cada edición y `series.name`.
- **Solo admiten omitir** (`optional()`, rechazan `null`): `series.description`, `author.phrase`, `author.bio` y `short` de `stories`. El `seo` de `books` y de `series` es obligatorio desde el PR-06.

- El `seo` de `stories` es obligatorio desde el PR-10, con valores provisionales que revisa Miguel. Pendientes de Miguel: los fragmentos de apertura (ningún relato tiene cuerpo), la sinopsis de «El viaje» (no coincide con su Short) y las etiquetas de Attribution de la posición `story`.
- `series.name` (el mockup no tiene nombre de serie), y `author.bio` (biografía). `series.owner` ya no se omite: es obligatorio desde el PR-05 y entra con marcadores «Pendiente: …» hasta que la fase 0 dé los datos reales. `series.description` y `author.phrase` tienen valor provisional del mockup en el PR-04 y siguen pendientes de la fase 0.
- `details.pages`, `details.publicationDate`, el `isbn` de cada edición y `books.links` (Goodreads).

Un dato que falta no aparece en el JSON-LD (ver `web.md`, «Datos estructurados»).

Salen del mockup:

- `author.name` («Mic Llorente») y el perfil `https://micllorente.com/`.
- El ASIN y la URL de Amazon (`https://www.amazon.es/dp/<ASIN>`). El ASIN del mockup se registra como edición `kindle` hasta que la fase 0 dé el ASIN por formato.
- `excerpt` (`https://micllorente.com/books/<id>#fragment`).
- `details.genre`: «Relatos de terror», del antetítulo del hero.
- `details.stories`: un número entero, 10 en *Susurros de terror* y 7 en *Lamentos de terror*.
- `details.language`: el código `es`, tomado del atributo `lang` de `<html>`. El dato de la colección es el código; el nombre visible («Español») es un texto de interfaz de `ui.json` (clave `bookDetails`, decisión del PR-03), no del mockup ni de la colección.

## Origen de los datos

- Textos, imágenes y textos alternativos: los del mockup, sin cambios.
- ISBN, ASIN por formato, páginas y fechas: los reúne Miguel en la fase 0.
- Datos del titular (`series.owner`): los aporta Miguel en la fase 0; hasta entonces, marcadores «Pendiente: …» (ver `series`). Los textos de `legal` los escribe el proyecto; la privacidad describe la analítica desde el PR-07 y la revisa Miguel (herramienta, datos y plazo de 25 meses). Las etiquetas de Attribution (una por libro y posición: `card`, `closing` y `story`) las crea Miguel en la consola de Amazon Ads; hasta entonces faltan y la compilación avisa.
- Frase fija de la serie y frase fija del autor: las escribe Miguel en la fase 0; hasta entonces, valores provisionales del mockup (ver `series`), anotados como pendientes en el PR-04.
- «El viaje» lleva una imagen provisional y las siete de *Lamentos de terror* están a 600 × 600. Se sustituyen cuando aparezcan los originales, sin tocar código.
