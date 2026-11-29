# 001 · Esqueleto

Implementa el PR-01 de `docs/plan.md`.

## Criterios

| Dado | Cuando | Entonces |
| --- | --- | --- |
| El repositorio recién clonado | se ejecuta `pnpm install` y `pnpm build` | se genera `dist/` sin errores |
| Un visitante | abre `/` | 200, `<html lang="es">`, cabecera con la marca y la navegación, y pie |
| Un visitante | abre `/` con JavaScript desactivado | ve lo mismo |
| Un visitante | abre una URL que no existe | ve la página 404 del sitio, con enlace a la portada |
| Cualquier página | se inspecciona | tiene `title`, descripción y un `canonical` absoluto que apunta a sí misma |
| El valor `site` de la configuración | cambia | el `canonical` de todas las páginas cambia sin tocar ninguna plantilla |
| Las tipografías | se cargan | salen del propio sitio; no hay ninguna petición a otros dominios |
| Los estilos | se comparan con el mockup | mismas variables de color, tipografía y espaciado, y misma cabecera y pie a 390 y 1440 px |
| La CI | recibe un PR | ejecuta lint, tipos, unidad, build y e2e, y falla si alguno falla |
| `mockups/` | se intenta añadir a git | está ignorado |

## Fuera de este PR

Colecciones de contenido, páginas reales, sitemap, `robots.txt`, JSON-LD y Open Graph. La portada es provisional y solo sirve para probar el layout.

## Pruebas

- e2e: `tests/e2e/esqueleto.spec.ts`, a 390 y 1440 px, con y sin JavaScript.
- Unidad: construcción de URL absolutas a partir de `site`.
