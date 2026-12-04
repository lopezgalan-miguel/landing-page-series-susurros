# 013 · Tarjeta de libro pulsable

Hoy, para ir a un libro desde la portada hay que usar la cabecera o el enlace «Ver los {count}
relatos». Con este cambio, pulsar en cualquier parte de la tarjeta lleva a la página del libro
(`/susurros-de-terror/`, `/lamentos-de-terror/`); «Ver en Amazon» y «Leer un fragmento» conservan su
destino y su medición. Se apila sobre el PR-08.

## Enfoque

- **Elegido: enlace estirado, solo HTML y CSS.** El título (`h3`) de la tarjeta es un enlace a la
  página del libro; su `::after` cubre la tarjeta entera. Las acciones del slot quedan por encima
  (`relative` con `z-index`) y siguen siendo enlaces propios. Funciona sin JavaScript, con
  Ctrl/Cmd+clic, clic central y teclado, y un lector de pantalla oye un solo enlace con el título.
- Descartado: clic con JavaScript sobre la tarjeta. Rompe abrir en pestaña nueva y la
  accesibilidad, y el JavaScript es solo para mejoras.
- Descartado: envolver la tarjeta en un `<a>`. Un enlace no puede contener otros; Amazon y el
  fragmento tendrían que salir de la tarjeta y cambiaría el diseño.

## Decisiones

- «Ver los {count} relatos» se queda: misma página, llamada visible.
- Al pasar el ratón por la tarjeta: cursor de mano y el reborde de la tarjeta pasa a rojo
  `#a83947` (el del botón de Amazon al pasar el ratón), con la transición del botón (`.25s`, solo
  con `motion-safe`). El mismo reborde rojo cuando el enlace del título tiene el foco del teclado.
- Coste aceptado: el resumen ya no se puede seleccionar arrastrando, porque queda bajo el enlace.
- `MediaBlock` recibe una prop opcional `href`, solo para `book`: si llega, el titular envuelve el
  título en el enlace estirado. Las demás variantes no cambian.

## Criterios

| Dado | Cuando | Entonces |
| --- | --- | --- |
| Una tarjeta de libro de la portada | se pulsa en la cubierta, el título o el resumen | se abre la página de ese libro |
| Una tarjeta de libro | se pulsa «Ver en Amazon» o «Leer un fragmento» | va a su destino de siempre, no a la página del libro |
| Una tarjeta de libro | se pasa el ratón por encima | cursor de mano y reborde rojo |
| El enlace del título | recibe el foco con el teclado | foco visible y reborde rojo; el nombre accesible es el título del libro |

## Pruebas

- e2e: en `tests/e2e/series.spec.ts`, una prueba `@no-js`: pulsar el resumen de cada tarjeta lleva
  a su libro, y en el centro de «Ver en Amazon» y de «Leer un fragmento» el elemento pulsable es
  ese enlace, no el del título. El color del reborde y el cursor se revisan en QA (ADR-018).
