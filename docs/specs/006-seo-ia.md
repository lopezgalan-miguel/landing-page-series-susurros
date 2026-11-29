# 006 · SEO técnico y visibilidad en IA

Implementa el PR-06 de `docs/plan.md`. Requisitos en `docs/architecture/web.md`.

## Criterios

| Dado | Cuando | Entonces |
| --- | --- | --- |
| Cada página de `dist/` | se analiza | `title` único de 60 caracteres como máximo, descripción única de 155, un solo `h1`, titulares sin saltos de nivel, `lang="es"` y `canonical` absoluto a sí misma |
| Cada página | se abre con JavaScript desactivado | se leen completos su texto, sus enlaces y su JSON-LD |
| `sitemap.xml` | se pide | lista todas las páginas indexables y ninguna más; no incluye la 404 |
| `robots.txt` | se pide | permite los bots de `web.md`, enlaza al sitemap y usa el dominio de `site` |
| La portada | se inspecciona | JSON-LD con `WebSite` y `BookSeries` con los dos libros en orden |
| Una página de libro | se inspecciona | JSON-LD con `Book`: autor, idioma, posición en la serie, una edición por formato con su ISBN si existe y enlaces a Amazon y Goodreads |
| La página del autor | se inspecciona | JSON-LD con `ProfilePage` y `Person` con `sameAs` |
| Todas las páginas salvo la portada | se inspeccionan | JSON-LD con `BreadcrumbList` |
| Un dato | no está en la colección | no aparece en el JSON-LD; no se inventa ni se deja vacío |
| Cada página | se comparte | Open Graph y tarjeta de X con título, descripción e imagen de 1200 × 630 propia |
| La portada, un libro o el autor | se lee | muestra la fecha de última actualización |
| Cada imagen | se inspecciona | es un archivo, con `alt`, `width` y `height` |
| Los enlaces internos | se recorren | ninguno roto |
| El dominio | se busca en el código | solo aparece en `site` |

## Pendiente de la fase 0

ADR-008: si no hay decisión, los bots de entrenamiento se permiten.

## Pruebas

- Unidad: generadores de JSON-LD con datos completos y con datos que faltan.
- e2e: `tests/e2e/seo.spec.ts` sobre el sitio compilado.
