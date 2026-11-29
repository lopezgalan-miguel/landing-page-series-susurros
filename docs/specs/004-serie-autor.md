# 004 · Portada de la serie y autor

Implementa el PR-04 de `docs/plan.md`.

## Criterios

| Dado | Cuando | Entonces |
| --- | --- | --- |
| Un visitante | abre `/` | 200, un `h1` con el lema, la frase fija de la serie y las dos tarjetas de libro en orden |
| Cada tarjeta de libro | se inspecciona | lleva cubierta, título, resumen, botón a Amazon, enlace al fragmento y enlace a la página del libro |
| Un visitante | abre `/mic-llorente/` | 200, un `h1` con el nombre, la frase fija del autor, sus dos libros enlazados y sus perfiles oficiales |
| La frase fija de la serie | se busca en la portada y en las dos páginas de libro | aparece idéntica en las tres |
| La navegación de la cabecera | se usa | lleva a la serie, a cada libro y al autor, con la página actual marcada con `aria-current` |
| Cualquier página | se cuenta desde la portada | está a dos clics como máximo |
| A 390 px | se abre la portada | el botón de compra de cada tarjeta ocupa todo el ancho y no hay desplazamiento horizontal |
| La serie | no tiene preguntas | la sección no aparece |

## Pruebas

- e2e: `tests/e2e/series.spec.ts` y `tests/e2e/author.spec.ts`, a 390 y 1440 px, con y sin JavaScript.
