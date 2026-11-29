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
| El cuadro «ML» de la marca | se pinta | en Instrument Serif a peso 400, como `.brand-mark` del mockup, sin negrita sintética; el nombre sigue a 600 |
| El enlace de la marca, en la cabecera y en el pie | se lee con un lector de pantalla o se pasa axe | su nombre accesible es `brand.label` de `ui.json` y empieza por el texto visible, «ML Mic Llorente», seguido del destino, «inicio» (WCAG 2.5.3); entre el cuadro y el nombre hay un espacio en el HTML |
| Cualquier página | se carga | declara un favicon de `public/` en `<head>` y no hay ninguna petición con error, tampoco a `/favicon.ico` |
| La CI | recibe un PR | ejecuta lint, tipos, unidad, build y e2e, y falla si alguno falla |
| `mockups/` | se intenta añadir a git | está ignorado |

## Decisiones

- Nombres internos en inglés y textos y URL en castellano (ADR-015); estilos con Tailwind CSS y los tokens del mockup como tema (ADR-016).
- La navegación solo muestra «Inicio» (`/`). Cada PR añade su entrada al crear su página.
- Los textos de interfaz están en `src/content/ui.json`, con claves en inglés, valores en castellano y esquema (ADR-017).
- El pie lleva la marca y los enlaces «Aviso legal» y «Privacidad», con texto y sin destino (`<a>` sin `href`) hasta el PR-05.
- El nombre accesible de la marca es «ML Mic Llorente, inicio». El «Mic Llorente, inicio» del mockup no contiene el cuadro «ML», que se ve aunque lleve `aria-hidden`, y axe lo marca como fallo serio (`label-content-name-mismatch`).
- El favicon es `public/favicon.svg`, el cuadro «ML» dibujado con trazos (sin `<text>`: un favicon no carga las `@font-face` de la página). Lo declara `Base`.
- `site` vale `https://example.com` hasta el PR-09. El dominio solo aparece ahí y el `canonical` se deriva de ese valor.

## Fuera de este PR

Las colecciones de contenido `books`, `stories` y `series`, las páginas reales, el sitemap, `robots.txt`, el JSON-LD y Open Graph. La portada es provisional y solo sirve para probar el layout.

## Pruebas

- e2e: `tests/e2e/skeleton.spec.ts`, a 390 y 1440 px, con y sin JavaScript.
- Unidad: construcción de URL absolutas a partir de `site`, peso de la marca, nombre accesible de la marca y favicon.
