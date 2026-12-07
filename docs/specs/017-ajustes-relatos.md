# 017 · Ajustes de la página de relato

Recoge lo que quedó pendiente del PR-10 al mergearlo: dos fallos del vídeo y las pruebas que
sobran según ADR-018. No cambia lo que ve el visitante.

## Decisiones

- **`embedUrl` sin `autoplay`.** El `VideoObject` del JSON-LD da la URL del reproductor sin
  parámetros (`https://www.youtube-nocookie.com/embed/<id>`): `autoplay=1` es cosa de la fachada,
  que arranca el vídeo al pulsarla, no un dato del vídeo. `lib/video.ts` da las dos URL: `embedUrl`
  para el JSON-LD y `playerUrl`, con `autoplay=1`, para el `iframe`.
- **Sin `allowfullscreen`.** El `iframe` lleva la pantalla completa en `allow` (`fullscreen`). Con
  los dos, el navegador avisa en la consola de que `allow` manda; sobra `allowFullscreen`.
- **Pruebas mínimas.** El PR-10 metió unas 1500 líneas de pruebas para unas 500 de código. Se
  quedan las de web.md, «Página de relato», y se quitan:
  - las que comparan CSS, medidas o posiciones (contorno de foco, cursor, reborde, 9:16, columnas,
    movimiento reducido);
  - las que repiten un caso por cada variante (cada relato con su Short y su JSON-LD, cada parte de
    la tarjeta, cada ancla);
  - las que fijan datos del contenido o copian tablas de la documentación (la tabla de Shorts, el
    Short de la recepcionista, la forma de los textos SEO);
  - las que prueban la configuración de Lighthouse CI.

## Criterios

| Dado | Cuando | Entonces |
| --- | --- | --- |
| Una página de relato con Short | se lee su JSON-LD | `embedUrl` es `https://www.youtube-nocookie.com/embed/<id>`, sin parámetros |
| La fachada del vídeo | se pulsa | el `iframe` lleva `autoplay=1` en la URL y `fullscreen` en `allow`, sin `allowfullscreen`, y la consola no avisa |
| La suite | se ejecuta | cubre web.md, «Pruebas», sin las pruebas de la lista de arriba |

## Pruebas

- Unidad: en `tests/unit/schema.test.ts`, el `embedUrl` esperado pasa a ser la URL sin parámetros.
- e2e: en `tests/e2e/story.spec.ts`, el `iframe` no lleva `allowfullscreen`. Se recortan
  `story.spec.ts`, `book.spec.ts`, `seo.spec.ts`, `legal.spec.ts`, `content.test.ts`,
  `schema.test.ts` y `rules.test.ts`.
