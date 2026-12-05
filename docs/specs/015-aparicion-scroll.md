# 015 · Aparición al hacer scroll

Petición de Miguel: conforme se hace scroll, las imágenes y el texto van apareciendo. Hoy la web no
tiene ninguna animación. Se apila sobre el PR-14.

## Enfoque

- **Elegido: solo CSS, con animaciones ligadas al scroll** (`animation-timeline: view()`). Cada
  bloque pasa de transparente y 1,25rem más abajo a su sitio mientras entra en pantalla. Sin
  JavaScript: no toca el presupuesto de 10 KB, no cambia la regla de «JavaScript solo para
  navegación, carrusel y analítica» y el contenido nunca depende de un script para verse. Va dentro
  de `@supports (animation-timeline: view())` y de `prefers-reduced-motion: no-preference`: un
  navegador que no lo soporta (hoy, Firefox) o un sistema con movimiento reducido lo ve todo
  directamente, sin animación.
- Descartado: `IntersectionObserver` con JavaScript. Funciona también en Firefox y la aparición va
  por tiempo, no ligada al scroll, pero añade un script fuera de los usos permitidos (haría falta un
  ADR) y, si el script falla, hay que asegurarse de que nada quede oculto.

## Decisiones

- Aparecen, cada uno como un bloque: en la portada, las dos tarjetas de libro y el bloque del autor;
  en la página de libro, cada relato, la ficha, las preguntas y el cierre; en la página
  del autor, cada sección bajo su `h2`.
- No se animan: la cabecera, el pie, el hero de la portada y la entrada y la premisa de la página de
  libro (lo primero que se ve; animarlo retrasaría el LCP, y la imagen de la premisa se carga sin
  espera), las páginas legales (texto largo) y los relatos en
  el carrusel de móvil (se desplaza en horizontal: allí no hay scroll vertical que seguir).
- Recorrido de la animación: desde que el bloque asoma por abajo hasta que ha subido 10rem
  (`entry 0%` → `entry 10rem`), igual para un bloque alto que para uno bajo. Como va ligada al
  scroll, al volver hacia arriba se deshace.
- Una sola utilidad de Tailwind (`reveal`) en `global.css`, que se añade a cada bloque.

## Criterios

| Dado | Cuando | Entonces |
| --- | --- | --- |
| Un navegador con animaciones ligadas al scroll | se baja por la portada, un libro o el autor | cada bloque de la lista aparece con un fundido y sube a su sitio al entrar en pantalla |
| El sistema | pide movimiento reducido | ningún bloque se anima; todo se ve directamente |
| Un navegador sin soporte, o sin JavaScript | se abre cualquier página | todo el contenido se ve, sin animación |
| Lo primero que se ve (cabecera, hero, entrada y premisa del libro, título del autor) | se carga la página | se ve entero desde el principio, sin animación |

## Pruebas

- e2e, en `tests/e2e/keyboard.spec.ts` (movimiento): con movimiento reducido, ningún elemento tiene
  animación (la prueba del PR-08 ya lo cubre y tiene que seguir en verde); sin movimiento reducido,
  los bloques de la lista llevan una animación con `animation-timeline` de vista y el hero no.
- El aspecto de la aparición se revisa en QA (ADR-018).
