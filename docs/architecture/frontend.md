# Ficheros, páginas y componentes

## Ficheros

```text
src/
  content/
    libros/            2 entradas
    relatos/           17 entradas
    serie/             1 entrada
  content.config.ts    esquemas de las tres colecciones
  assets/              imágenes originales y tipografías
  components/          BloqueMedia, FichaLibro, BotonAmazon, Preguntas, SelectorLibro, Seo, Cabecera, Pie
  layouts/Base.astro
  lib/                 schema.ts (JSON-LD) y enlaces.ts (URL de Amazon con etiqueta)
  pages/               index, [libro], mic-llorente, relatos/[relato], aviso-legal, privacidad, 404, robots.txt
  styles/global.css    variables y estilos base del mockup
public/                favicon e imágenes de Open Graph
tests/
  unit/
  e2e/
docs/
mockups/               solo en local, fuera de git
```

## Páginas

Las páginas no contienen textos ni rutas de imagen: recorren las colecciones y pasan cada entrada a los componentes.

| Página | Plantilla | Qué compone |
| --- | --- | --- |
| La serie | `index.astro` | `BloqueMedia` (`portada`), dos `BloqueMedia` (`libro`), autor en dos líneas y `Preguntas` |
| Libro | `[libro].astro`, una plantilla para los dos | `SelectorLibro`, `BloqueMedia` (`premisa`), lista de `BloqueMedia` (`relato`), `FichaLibro`, `Preguntas` y `BloqueMedia` (`cierre`) |
| El autor | `mic-llorente.astro` | Frase fija, biografía, libros y perfiles |
| Legales | `aviso-legal.astro` y `privacidad.astro` | Texto con el layout |
| Relato (v1) | `relatos/[relato].astro`, una plantilla para los 17 | `BloqueMedia` (`relato`), fragmento, vídeo y enlace al libro |

## Componentes

| Componente | Recibe | Pinta |
| --- | --- | --- |
| `Base` | Título, descripción, imagen y datos estructurados de la página | `html` con `lang="es"`, `Seo`, `Cabecera`, el contenido y `Pie` |
| `Seo` | Lo mismo que `Base` | `title`, descripción, `canonical`, Open Graph y JSON-LD |
| `Cabecera` | La ruta actual | Marca y navegación, con la página actual marcada con `aria-current` |
| `Pie` | Nada | Marca y enlaces legales |
| `BloqueMedia` | `variante`, imagen, `alt`, antetítulo, título, nivel de titular y texto; las acciones van en un slot | Imagen y texto en la composición de su variante |
| `FichaLibro` | Una entrada de `libros` | Tabla de datos; una fila sin dato no se pinta |
| `BotonAmazon` | Libro, formato y posición | Enlace a Amazon con su etiqueta de Attribution y los datos del evento de analítica |
| `Preguntas` | Lista de pregunta y respuesta | Preguntas con la pregunta como titular |
| `SelectorLibro` | El libro actual | Dos enlaces entre las páginas de libro, con el actual marcado |

### Variantes de `BloqueMedia`

| Variante | Dónde | Composición |
| --- | --- | --- |
| `portada` | Portada de la serie | Imagen de fondo a toda pantalla con el texto encima |
| `libro` | Portada de la serie | Tarjeta con la cubierta inclinada, texto y acciones |
| `premisa` | Inicio de cada libro | Imagen apaisada del A+ junto al texto |
| `relato` | Lista de relatos | Imagen cuadrada y texto, alternando el lado en escritorio |
| `cierre` | Final de cada libro | Tarjeta con imagen, texto y acciones |

## Estilos

- Las variables de color, tipografía, espaciado y animación son las de `:root` del mockup.
- Dos cortes: 52rem y 42rem. Por debajo de 42rem la navegación se compacta, las tarjetas se apilan y los relatos pasan a carrusel.
- Cada componente lleva sus estilos; `global.css` solo tiene variables, tipografías y base.

## Comportamiento

Todo funciona sin JavaScript. Con él se añade:

- **Navegación:** marca la sección actual y da fondo a la cabecera al bajar.
- **Carrusel de relatos en móvil:** el desplazamiento y el ajuste por tarjeta son nativos de CSS. El script solo mueve con las flechas y actualiza el contador.
- **Analítica:** envía los eventos de los botones.

El selector de libro, que en el mockup son pestañas con JavaScript, aquí son dos enlaces normales.
