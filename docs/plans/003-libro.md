# Plan 003 · Página de libro

1. Documentación primero: `frontend.md` y `content-model.md` recogen la estructura de la página de libro (el `h1` y el resumen, el orden de las secciones, los niveles de titular y las anclas de los relatos), las variantes de `MediaBlock` que llegan en este PR, lo que hace cada componente nuevo, el marcado y el comportamiento del carrusel, cómo se sirven las imágenes, los textos de interfaz nuevos de `ui.json` y lo que queda para otros PR: etiquetas de Attribution y eventos (PR-07) y entradas de la navegación (PR-04).
2. `lib/links.ts`: construcción del enlace a Amazon de un libro y un formato, sin etiqueta hasta el PR-07, con su prueba unitaria.
3. Función de `lib/` que convierte la cursiva entre asteriscos y los saltos de línea de los textos en fragmentos para pintar `<em>` y `<br>`, con su prueba unitaria.
4. Página `[book].astro`: una ruta por cada entrada de `books`, con `title`, descripción, `h1` y resumen; un libro que no existe da la página 404. Primeras pruebas de `tests/e2e/book.spec.ts`.
5. `BookSwitcher`: dos enlaces normales entre las páginas de libro, con el actual marcado, que funcionan sin JavaScript.
6. `MediaBlock` con la variante `premise` y las imágenes en AVIF y WebP, en varios anchos, con `alt`, `width` y `height`. Una variante que no existe es un error de tipos, con su prueba.
7. Variante `story` y lista de relatos en escritorio: filas de imagen cuadrada y texto que alternan de lado, cada una con su ancla.
8. Carrusel en móvil solo con CSS: una tarjeta, la siguiente asomando, desplazamiento y ajuste nativos; funciona sin JavaScript.
9. Flechas y contador del carrusel: el script los muestra, mueve con las flechas, actualiza el contador y desactiva la flecha del extremo. Sin JavaScript no aparecen.
10. `AmazonButton` y variante `closing` con sus acciones: «Ver en Amazon», el fragmento y el enlace al otro libro.
11. `BookDetails`: ficha del libro; una fila sin dato no se pinta. Pruebas con una copia que sí tiene el dato.
12. `Faq`: preguntas del libro entre la ficha y el cierre; sin preguntas la sección no aparece. Pruebas con una copia que sí tiene preguntas.
13. Cierre: orden completo de las secciones en los dos libros, áreas táctiles de 44 px a 390 px, axe, lectura completa sin JavaScript y el Estado del `README`.

El diseño de la ficha y de las preguntas no está en el mockup: se componen con los tokens y las medidas de sus secciones vecinas. La comparación con el mockup lee `mockups/`, que está solo en local.
