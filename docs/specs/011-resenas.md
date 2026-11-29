# 011 · Reseñas de lectores

Implementa el PR-11 de `docs/plan.md`. Es de la v1.

## Criterios

| Dado | Cuando | Entonces |
| --- | --- | --- |
| Un libro | tiene reseñas en su entrada | la página las muestra con texto, nombre y procedencia |
| Un libro | no tiene reseñas | la sección no aparece |
| Una reseña | no tiene nombre o procedencia | la compilación falla |
| Una reseña | lleva enlace a su origen | se abre en pestaña nueva |
| La página de libro | se inspecciona | el JSON-LD no incluye valoración media ni estrellas |

Solo se publican reseñas reales, con permiso de quien las escribió o tomadas de una fuente pública que se cita.

## Pruebas

- Unidad: esquema de reseñas.
- e2e: ampliación de `tests/e2e/libro.spec.ts`.
