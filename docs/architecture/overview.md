# Visión general

## Objetivos

Por este orden:

1. Que quien busque la serie, sus libros, sus relatos o a Mic Llorente encuentre esta web, en Google y en los asistentes de IA (ChatGPT, Claude, Perplexity, Gemini).
2. Que esos asistentes describan los libros con datos correctos tomados de aquí.
3. Que se pueda medir cuántas visitas acaban en clic a Amazon y en venta.

Alcance realista: una web nueva de un libro autopublicado puede dominar las búsquedas de marca (títulos, autor, relatos). Las búsquedas genéricas dependen sobre todo de menciones en sitios ajenos, que quedan fuera del código.

## Piezas

| Pieza | Elección |
| --- | --- |
| Framework | Astro 7 con salida estática |
| Lenguaje | TypeScript en modo estricto |
| Gestor de paquetes | pnpm, con Node 24 |
| Contenido | Cuatro colecciones con esquema, `books`, `stories`, `series` y `legal`, y los textos de interfaz en `ui.json` |
| Estilos | Tailwind CSS con el tema del mockup |
| Tipografías | Instrument Serif y DM Sans, autoalojadas en WOFF2 |
| Imágenes | `astro:assets`, en AVIF y WebP y en varios anchos |
| JavaScript | Ninguno para el contenido; solo navegación, carrusel, vídeo del relato y analítica |
| Idioma | Código en inglés; textos y URL en castellano (ADR-015) |
| Pruebas | Vitest, Playwright sobre el sitio compilado, axe y Lighthouse CI |
| Alojamiento | VPS de Hostinger: Caddy sirve los archivos de `dist/` |
| Despliegue | Woodpecker CI, en el VPS, compila y publica en cada merge a `main` (ADR-021) |
| Medición | Umami autoalojado en el VPS, sin cookies, y Amazon Attribution |

## Qué queda fuera

- Gestor de contenidos, base de datos y cualquier código de servidor.
- Formularios, newsletter, comentarios y buscador.
- Otros idiomas: la web está solo en español.
- Blog.

## Versiones

- **v0:** portada de la serie, una página por libro, autor, legales, SEO, medición y despliegue. PR-01 a PR-09.
- **v1:** una página por relato (las 17, con fragmento y vídeo si los tienen; PR-10) y reseñas de lectores (PR-11).
