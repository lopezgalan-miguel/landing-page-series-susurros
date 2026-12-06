# 009 · Despliegue

Implementa el PR-09 de `docs/plan.md`.

## Criterios

| Dado | Cuando | Entonces |
| --- | --- | --- |
| Un merge | llega a `main` | el workflow ejecuta las pruebas, compila y publica `dist/` en el VPS |
| Las pruebas | fallan | no se publica nada |
| El sitio publicado | se pide por `http` o con `www` | responde con un 301 a `https` sin `www` |
| Una URL que no existe | se pide | responde con código 404 y la página 404 del sitio |
| Un archivo con huella de `/_astro/` | se pide | lleva caché de un año |
| Una página HTML | se pide | lleva caché corta y va comprimida |
| Cada página | se pide con el identificador de cada bot de `web.md` | responde 200 |
| La comprobación tras desplegar | encuentra un fallo | el workflow falla, lo dice y vuelve a la publicación anterior |
| Una publicación | se está subiendo | el sitio sigue sirviendo la anterior entera y cambia de golpe al terminar |
| Las credenciales | se buscan en el repositorio | no están; solo en los secretos de GitHub |
| Un archivo que ya no existe en `dist/` | se despliega de nuevo | desaparece del servidor |

## Pendiente de la fase 0

ADR-003: el dominio definitivo. Hasta tenerlo, la web se publica en la dirección temporal, con `noindex`. Proteger `main` en GitHub.

## Después del PR

Alta en Google Search Console y Bing Webmaster Tools y envío del sitemap.

## Pruebas

- `scripts/check-deploy.mjs`: redirecciones, códigos, cabeceras de caché y bots contra el sitio publicado.
