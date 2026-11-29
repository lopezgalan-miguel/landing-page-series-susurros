# Modelo de contenido

Tres colecciones en `src/content/`, cada una con su esquema, y un archivo de textos de interfaz, `ui.json`. La compilación falla si una entrada no lo cumple. Las imágenes se referencian desde las entradas y viven en `src/assets/`.

Los nombres de las colecciones y de los campos van en inglés; los valores que ve el visitante, en castellano (ADR-015).

## `books` · 2 entradas

El nombre del archivo es la URL: `susurros-de-terror` y `lamentos-de-terror`.

| Campo | Contenido | Regla |
| --- | --- | --- |
| `title` | Título del libro | Obligatorio |
| `number` | Posición en la serie | 1 o 2, sin repetir |
| `summary` | Dos o tres frases con datos, para el primer párrafo y la tarjeta | Obligatorio |
| `cover` | Imagen de la cubierta y su texto alternativo | Obligatorio |
| `premise` | Imagen, texto alternativo, antetítulo, titular, texto y cita | Obligatorio |
| `closing` | Imagen, texto alternativo, titular y texto | Obligatorio |
| `details` | Género, número de relatos, páginas, idioma y fecha de publicación | Páginas y fecha pueden faltar hasta la fase 0 |
| `editions` | Lista: formato (`kindle`, `paperback`, `hardcover`), ASIN, ISBN y URL de Amazon | Al menos una; ASIN de 10 caracteres; URL de amazon.es |
| `excerpt` | URL del fragmento | Obligatorio en la v0 |
| `attribution` | Etiqueta de Amazon Attribution por posición del botón | Opcional; sin etiqueta el botón enlaza sin ella |
| `faq` | Lista de pregunta y respuesta | Puede estar vacía |
| `links` | Goodreads y otros perfiles del libro | Opcional |
| `seo` | Título, descripción e imagen de Open Graph | Título de 60 caracteres como máximo; descripción de 155 |

## `stories` · 17 entradas

El nombre del archivo es el ancla y, en la v1, la URL: `la-foto`, `el-restaurante`…

| Campo | Contenido | Regla |
| --- | --- | --- |
| `title` | Título del relato | Obligatorio |
| `book` | Referencia a una entrada de `books` | Obligatorio |
| `order` | Posición dentro del libro | Sin repetir dentro del mismo libro |
| `synopsis` | Una primera mirada, sin destripes | Obligatorio |
| `image` y `alt` | Imagen cuadrada y su texto alternativo | Obligatorios |
| `short` | Identificador del vídeo de YouTube | Opcional; se usa en la v1 |
| Cuerpo | Fragmento de apertura | Opcional; se usa en la v1 |
| `seo` | Título y descripción | Opcional; se usa en la v1 |

Recuento que comprueba la compilación: 10 relatos de *Susurros de terror* y 7 de *Lamentos de terror*, con órdenes consecutivos desde 1.

## `series` · 1 entrada

| Campo | Contenido | Regla |
| --- | --- | --- |
| `name` | Nombre de la serie | Obligatorio |
| `description` | Frase fija que define la serie | Obligatoria; se usa sin variaciones en toda la web |
| `hero` | Imagen, antetítulo, lema y texto de la portada | Obligatorio |
| `author` | Nombre, frase fija, biografía y lista de perfiles oficiales con nombre y URL | Obligatorio |
| `faq` | Lista de pregunta y respuesta sobre la serie | Puede estar vacía |
| `owner` | Datos del titular de la web para el aviso legal | Obligatorio antes del PR-05 |
| `seo` | Título, descripción e imagen de Open Graph de la portada | Mismos límites que en `books` |

## `ui` · `src/content/ui.json`

Textos de interfaz que no pertenecen a ningún libro, relato ni a la serie (ADR-017). Un único archivo, con claves en inglés y valores en castellano, sin multidioma. Se valida con un esquema declarado en `content.config.ts`: si falta un texto, la compilación falla.

| Clave | Contenido | Desde |
| --- | --- | --- |
| `brand` | Iniciales del cuadro («ML»), nombre del autor («Mic Llorente») y nombre accesible del enlace (`label`: «ML Mic Llorente, inicio»). `label` empieza por el texto visible, las iniciales y el nombre, y sigue con el destino, «inicio» (WCAG 2.5.3, «Label in Name») | PR-01 |
| `nav` | Etiqueta accesible de la navegación y lista de entradas con texto y ruta; solo «Inicio» (`/`) en el PR-01 | PR-01; cada PR añade su entrada |
| `footer` | Enlaces legales con su texto («Aviso legal» y «Privacidad»); la ruta se añade en el PR-05 | PR-01 |
| `home` | Título, descripción y textos de la portada provisional | PR-01; la sustituye la colección `series` en el PR-04 |
| `notFound` | Título, descripción, titular, texto y enlace a la portada de la página 404 | PR-01 |

Los PR siguientes añaden aquí los textos de interfaz que necesiten, como las etiquetas de los botones o del carrusel.

## Origen de los datos

- Textos, imágenes y textos alternativos: los del mockup, sin cambios.
- ISBN, ASIN por formato, páginas y fechas: los reúne Miguel en la fase 0.
- Frase fija de la serie y frase fija del autor: las escribe Miguel en la fase 0.
- «El viaje» lleva una imagen provisional y las siete de *Lamentos de terror* están a 600 × 600. Se sustituyen cuando aparezcan los originales, sin tocar código.
