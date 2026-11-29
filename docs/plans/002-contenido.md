# Plan 002 · Modelo de contenido

1. Documentación primero: `content-model.md` y `frontend.md` recogen el formato de los archivos de cada colección, la carpeta y el nombre de las imágenes en `src/assets/`, cómo se escribe la cursiva de los textos, los campos que pueden faltar hasta la fase 0, dónde se ejecutan las validaciones entre entradas y los módulos nuevos de `lib/`.
2. Esquema de `books` en `lib/`, con una entrada válida y una inválida por regla: ASIN de 10 caracteres, URL de amazon.es, límites de `seo`, páginas y fecha opcionales.
3. Esquemas de `stories` y `series` en `lib/`, con una entrada válida y una inválida por regla: texto alternativo obligatorio y límites de `seo`.
4. Validaciones entre entradas en `lib/`, como funciones puras: `order` sin repetir y consecutivo desde 1 dentro de cada libro, libro referenciado que existe, 10 y 7 relatos, `number` sin repetir. Cada error dice la entrada y el campo.
5. Colección `books`: las dos entradas con los textos del mockup, sus seis imágenes (cubierta, cabecera y cierre) en `src/assets/` y la colección declarada en `content.config.ts`. Pruebas de compilación y comparación con el mockup.
6. Colección `series`: la entrada con los textos del mockup y la imagen de la portada. Pruebas de compilación y comparación con el mockup.
7. Colección `stories`: las 17 entradas con los textos del mockup, sus 17 imágenes y las validaciones entre entradas dentro de la compilación. Pruebas de recuento, de compilación fallida y comparación con el mockup.
8. Función de `lib/` que devuelve los relatos de un libro ya ordenados, con su prueba de orden.

La comparación con el mockup lee `mockups/src/`, que está solo en local: sin esa carpeta, como en la CI, esas pruebas se saltan.
