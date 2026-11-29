# 002 · Modelo de contenido

Implementa el PR-02 de `docs/plan.md`. El modelo está en `docs/architecture/content-model.md`.

## Criterios

| Dado | Cuando | Entonces |
| --- | --- | --- |
| Las colecciones | se compilan | hay 2 libros, 1 entrada de serie y 17 relatos: 10 de *Susurros de terror* y 7 de *Lamentos de terror* |
| Un relato | no tiene texto alternativo, o repite `orden` dentro de su libro | la compilación falla y dice qué entrada y qué campo |
| Un relato | referencia un libro que no existe | la compilación falla |
| Un título de `seo` | supera 60 caracteres, o una descripción 155 | la compilación falla |
| Una edición | tiene un ASIN que no mide 10 caracteres o una URL que no es de amazon.es | la compilación falla |
| Un dato de ficha que aún falta (páginas, fecha) | se deja vacío | compila |
| Los textos del mockup | se comparan con las colecciones | coinciden títulos, sinopsis, premisas, cierres y textos alternativos |
| Las imágenes del mockup | se buscan en `src/assets/` | están las 17 de relato, las dos cubiertas, las dos cabeceras, los dos cierres y la portada |
| Una plantilla | necesita los relatos de un libro | los obtiene ya ordenados con una función de `lib/` |

## Pendiente de la fase 0

ISBN, páginas y fechas de cada edición; frase fija de la serie y del autor; revisión de las 17 sinopsis. Mientras no lleguen, van los textos del mockup y los campos opcionales vacíos.

## Pruebas

- Unidad: cada esquema con una entrada válida y una inválida por regla; recuento y orden de los relatos; función de relatos por libro.
