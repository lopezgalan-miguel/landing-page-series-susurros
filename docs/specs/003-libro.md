# 003 · Página de libro

Implementa el PR-03 de `docs/plan.md`. Componentes y variantes en `docs/architecture/frontend.md`.

## Criterios

| Dado | Cuando | Entonces |
| --- | --- | --- |
| Un visitante | abre `/susurros-de-terror/` | 200, un `h1` con el título y, en este orden: selector de libro, premisa, 10 relatos, ficha, preguntas y cierre |
| Un visitante | abre `/lamentos-de-terror/` | lo mismo con sus 7 relatos |
| Un visitante | abre un libro que no existe | la página 404 |
| Un visitante | pulsa el otro libro en el selector | va a su URL; es un enlace normal y funciona sin JavaScript |
| Un visitante | abre `/susurros-de-terror/#la-foto` | la página baja hasta ese relato |
| A 1440 px | se ven los relatos | filas de imagen cuadrada y texto que alternan de lado, como en el mockup |
| A 390 px | se ven los relatos | carrusel horizontal: una tarjeta, la siguiente asomando, flechas y contador |
| A 390 px | se desliza el carrusel o se pulsa una flecha | el contador cambia y la flecha del extremo se desactiva |
| A 390 px con JavaScript desactivado | se ven los relatos | el carrusel se desliza igual; flechas y contador no aparecen |
| Un botón «Ver en Amazon» | se inspecciona | apunta a la edición del libro correcto, se abre en pestaña nueva y lleva `rel="noopener"` |
| Un dato de la ficha | está vacío | su fila no aparece |
| El libro | no tiene preguntas | la sección de preguntas no aparece |
| `BloqueMedia` | recibe una variante que no existe | error de tipos |
| Las imágenes | se sirven | en AVIF o WebP, en varios anchos, con `alt`, `width` y `height` |
| Cualquier enlace o botón | se mide a 390 px | tiene al menos 44 px de alto y de ancho |

## Fuera de este PR

Etiquetas de Attribution y eventos de analítica (PR-07), JSON-LD y Open Graph (PR-06).

## Pruebas

- e2e: `tests/e2e/libro.spec.ts`, a 390 y 1440 px, con y sin JavaScript, para los dos libros.
- Unidad: construcción del enlace a Amazon.
