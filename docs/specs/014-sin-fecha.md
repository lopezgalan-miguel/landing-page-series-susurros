# 014 · Sin fecha de última actualización

Quita la línea «Última actualización …» de todas las páginas: portada, libros, autor, aviso legal y
privacidad. Miguel no le ve sentido para el lector y no le gusta cómo queda. Deja sin efecto el
criterio del PR-06 «La portada, un libro o el autor | se lee | muestra la fecha de última
actualización» (ADR-019). Se apila sobre el PR-13.

## Decisiones

- Fuera de todas las páginas, también de las legales.
- Se borran `UpdatedDate`, la etiqueta `updated` de `ui.json` y los campos `updated` de `books`,
  `series`, `series.author` y `legal`, con sus esquemas: nadie más los usa (ni el JSON-LD, sin
  `dateModified` por ADR-013, ni el sitemap).
- No se sustituye por nada: ni fecha en el JSON-LD ni `lastmod` en el sitemap.

## Criterios

| Dado | Cuando | Entonces |
| --- | --- | --- |
| Cualquier página | se lee | no aparece «Última actualización» ni ningún `<time>` de actualización |
| Una entrada de contenido | lleva aún `updated` | la compilación falla: los esquemas son estrictos |

## Pruebas

- e2e: en `tests/e2e/site.spec.ts`, una prueba `@no-js` que recorre todas las páginas y comprueba
  que el texto «Última actualización» no aparece. Se borran las pruebas de la fecha de
  `seo.spec.ts` y `legal.spec.ts` y las de `updated` de `tests/unit/content.test.ts`.
