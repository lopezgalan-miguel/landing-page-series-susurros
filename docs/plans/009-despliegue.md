# Plan 009 · Despliegue

1. Documentación primero: ADR-010 pasa a aceptada con el VPS de Hostinger en lugar del hosting compartido (paquete de `dist/` por SSH, clave que solo puede publicar, revertir y ver el estado, cambio de golpe a cada publicación y Caddy con HTTPS). ADR-003 cambia el valor provisional de `site` por la dirección temporal con `noindex`. `overview.md` y `web.md` describen el alojamiento y los pasos del despliegue, y la spec 009 los criterios nuevos: publicar en el VPS, volver a la anterior si la comprobación falla y no servir nunca una publicación a medias.
2. Comprobación tras desplegar: `scripts/check-deploy.mjs` toma la URL de `site` y las páginas de `dist/`, y comprueba que se sirve lo recién compilado, las redirecciones 301 a `https` sin `www`, la 404, la caché de `/_astro/` y del HTML, la compresión y cada página con cada bot de `web.md`. Tiene que fallar contra el valor provisional de `site`.
3. Dirección temporal: `site` vale `https://susurros.189-105-35-123.sslip.io`. La comprobación pasa contra lo ya publicado en el VPS.
4. Workflow: `ci.yml` se puede llamar desde otro workflow y `deploy.yml`, en cada push a `main` (o a mano), ejecuta la CI, compila, publica, comprueba y, si la comprobación falla, revierte. La clave, la huella del servidor y el host van en el entorno `production` de GitHub, limitado a `main`.
5. Cierre: verificación completa (lint, tipos, unidad, build y e2e) y el Estado del `README`.

Pruebas mínimas (ADR-018): la comprobación tras desplegar es la prueba de este PR; no se escriben pruebas de la propia comprobación.

Fuera del repositorio, ya hecho en el VPS: el usuario `deploy` con su clave limitada a la orden de despliegue, la carpeta de publicaciones del sitio y el bloque de Caddy (redirecciones 301, caché, compresión, 404 y `noindex`). Pendiente de la fase 0: el dominio definitivo (ADR-003) y proteger `main`.
