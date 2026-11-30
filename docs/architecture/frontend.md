# Ficheros, páginas y componentes

Los nombres internos van en inglés y lo que ve el visitante, en castellano (ADR-015).

## Ficheros

```text
src/
  content/
    books/             2 entradas (YAML)
    stories/           17 entradas (Markdown con frontmatter)
    series/            1 entrada (YAML)
    ui.json            textos de interfaz (ADR-017)
  content.config.ts    esquemas de las colecciones y de ui.json
  assets/              imágenes originales: stories/, books/, series/ y tipografías (fonts/)
  components/          Brand, Header, Footer, Seo, MediaBlock, BookDetails, AmazonButton, Faq, BookSwitcher
  layouts/Base.astro
  lib/                 urls.ts (URL absolutas desde site), ui.ts y ui-schema.ts (textos de interfaz), esquemas de las
                       colecciones, validaciones entre entradas (content-validation.ts) y los loaders que las
                       ejecutan al cargar books y stories (validated-loaders.ts), relatos por libro ordenados
                       (stories.ts: `sortStoriesOfBook` pura y `getStoriesByBook(bookId)`),
                       schema.ts (JSON-LD)
                       y links.ts (URL de Amazon con etiqueta)
  pages/               index, [book], mic-llorente, relatos/[story], aviso-legal, privacidad, 404, robots.txt
  styles/global.css    Tailwind, su tema con los tokens del mockup, @font-face y base mínima
public/                favicon e imágenes de Open Graph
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
| La serie | `index.astro` | `MediaBlock` (`hero`), dos `MediaBlock` (`book`), autor en dos líneas y `Faq` |
| Libro | `[book].astro`, una plantilla para los dos | `BookSwitcher`, `MediaBlock` (`premise`), lista de `MediaBlock` (`story`), `BookDetails`, `Faq` y `MediaBlock` (`closing`) |
| El autor | `mic-llorente.astro` | Frase fija, biografía, libros y perfiles |
| Legales | `aviso-legal.astro` y `privacidad.astro` | Texto con el layout |
| No encontrada | `404.astro` | Texto y enlace a la portada |
| Relato (v1) | `relatos/[story].astro`, una plantilla para los 17 | `MediaBlock` (`story`), fragmento, vídeo y enlace al libro |

En el PR-01 la portada es provisional: solo sirve para probar el layout.

## Componentes

| Componente | Recibe | Pinta |
| --- | --- | --- |
| `Base` | Título, descripción, imagen y datos estructurados de la página | `html` con `lang="es"`, `Seo`, `Header`, el contenido y `Footer` |
| `Seo` | Lo mismo que `Base` | `title`, descripción, `canonical`, Open Graph y JSON-LD |
| `Brand` | Nada | Cuadro con las iniciales y el nombre del autor, con los textos de `ui.json`, separados por un espacio en el HTML; el enlace se nombra con `brand.label` |
| `Header` | La ruta actual | `Brand` y navegación, con la página actual marcada con `aria-current` |
| `Footer` | Nada | `Brand` y enlaces legales |
| `MediaBlock` | `variant`, imagen, `alt`, antetítulo, título, nivel de titular y texto; las acciones van en un slot | Imagen y texto en la composición de su variante |
| `BookDetails` | Una entrada de `books` | Tabla de datos; una fila sin dato no se pinta |
| `AmazonButton` | Libro, formato y posición | Enlace a Amazon con su etiqueta de Attribution y los datos del evento de analítica |
| `Faq` | Lista de pregunta y respuesta | Cada pregunta como titular, con su respuesta |
| `BookSwitcher` | El libro actual | Dos enlaces entre las páginas de libro, con el actual marcado |

Hasta el PR-06, que crea `Seo`, `Base` recibe solo título y descripción y pinta él mismo `title`, descripción y `canonical` (con `absoluteUrl` de `lib/urls.ts`, `Astro.site` y la ruta actual). Además lleva un enlace de salto, con el texto de `ui.json`, a `<main id="contenido">`, y declara el favicon (`<link rel="icon">` a `/favicon.svg`).

El favicon es un archivo del sitio, no una imagen de contenido: está en `public/` y su ruta es fija en `Base`, igual que las tipografías. No pasa por `src/content/`.

### Navegación y pie

- La navegación solo muestra «Inicio» (`/`). Cada PR añade su entrada al crear su página. La cabecera no lleva el enlace «Web del autor» en el PR-01.
- El pie lleva `Brand` y los enlaces legales «Aviso legal» y «Privacidad». Hasta el PR-05, que crea esas páginas, son elementos `<a>` con texto y sin atributo `href`.
- Las entradas de la navegación y del pie, con su texto y su ruta, están en `ui.json`.

### Variantes de `MediaBlock`

| Variante | Dónde | Composición |
| --- | --- | --- |
| `hero` | Portada de la serie | Imagen de fondo a toda pantalla con el texto encima |
| `book` | Portada de la serie | Tarjeta con la cubierta inclinada, texto y acciones |
| `premise` | Inicio de cada libro | Imagen apaisada del A+ junto al texto |
| `story` | Lista de relatos | Imagen cuadrada y texto, alternando el lado en escritorio |
| `closing` | Final de cada libro | Tarjeta con imagen, texto y acciones |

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
- Tipografías: Instrument Serif (normal y cursiva) y DM Sans, autoalojadas en WOFF2 en `src/assets/fonts/`. `Base` precarga DM Sans y Instrument Serif normal (`rel="preload"`) para que la cabecera no cambie de medida al cargarlas, y `body` lleva el fondo `ink`.
- En el tema de Tailwind (`@theme` de `global.css`) los tokens son `--color-*`, `--font-serif`, `--font-sans`, `--spacing-gutter`, `--spacing-header`, `--container-container` y `--ease-ease`, y se usan como `bg-ink`, `text-paper`, `font-serif`, `px-gutter`, `min-h-header`, `max-w-container` y `ease-ease`. La altura de la cabecera cambia en los cortes sobrescribiendo `--spacing-header` en la base.
- Dos cortes: 52rem y 42rem, como breakpoints `tablet` y `mobile` del tema (variantes `max-tablet:` y `max-mobile:`). Por debajo de 42rem la navegación se compacta, las tarjetas se apilan y los relatos pasan a carrusel.
- Los cortes excluyen el valor límite (`width < 52rem`, `width < 42rem`), como las variantes `max-*:` de Tailwind; las `@media` de la base usan la misma forma para que a 672 px la altura de la cabecera y su rejilla salgan del mismo corte. El mockup usa `max-width` (lo incluye): solo difiere en ese píxel.
- Las medidas que no estén aquí se toman del mockup.

## Comportamiento

Todo funciona sin JavaScript. Con él se añade:

- **Navegación:** marca la sección actual y da fondo a la cabecera al bajar más de 40 px. El script solo pone o quita el atributo `data-scrolled` en la cabecera; el fondo opaco y la línea inferior salen de clases de Tailwind (`data-scrolled:`), y sus transiciones solo se aplican sin movimiento reducido. Sin JavaScript la cabecera conserva el degradado.
- **Carrusel de relatos en móvil:** el desplazamiento y el ajuste por tarjeta son nativos de CSS. El script solo mueve con las flechas y actualiza el contador.
- **Analítica:** envía los eventos de los botones.

El selector de libro, que en el mockup son pestañas con JavaScript, aquí son dos enlaces normales.
