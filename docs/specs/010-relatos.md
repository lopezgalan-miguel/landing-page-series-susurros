# 010 · Páginas de relato

Implementa el PR-10 de `docs/plan.md`. Es de la v1.

## Criterios

| Dado | Cuando | Entonces |
| --- | --- | --- |
| Un visitante | abre `/relatos/la-foto/` | 200, un `h1` con el título, imagen, sinopsis, fragmento de apertura y vídeo, si los tiene, y enlace a su libro con botón a Amazon |
| Las 17 páginas | se generan | salen de una sola plantilla |
| Un relato | no tiene fragmento | su página se genera sin él y su tarjeta enlaza a ella |
| Un relato | no tiene Short | la página se genera sin vídeo |
| El vídeo | no se ha pulsado | no se carga nada de YouTube; solo una imagen con botón |
| Una tarjeta de relato en la página de libro | se pulsa | lleva a la página del relato; el ancla `#la-foto` sigue funcionando |
| Una página de relato | se inspecciona | JSON-LD con `ShortStory` enlazado a su libro y, si hay vídeo, `VideoObject` |
| El sitemap | se pide | incluye las páginas de relato generadas |
| Una página de relato | se analiza | cumple los criterios de la especificación 006 y los presupuestos de la 008 |

## Requisito

Identificador del Short de 15 relatos, del canal de YouTube `@MicLlorenteEscritor`. «El viaje» y «La hermana» no tienen Short: sus páginas salen sin vídeo. El fragmento de apertura es opcional y no condiciona la página.

| Relato | Short |
| --- | --- |
| `la-foto` | `cACK2tbX4Bc` |
| `el-restaurante` | `pfaHLOJvKlM` |
| `la-habitacion-301` | `8bq4HzXDXGg` |
| `el-tren` | `XnFx4Dx5ryE` |
| `hasta-que-la-muerte-nos-reclame` | `n7o3pTF8kVE` |
| `la-companera-de-piso` | `_rs5xxF-zYM` |
| `el-amor` | `ogVf7pF3Uog` |
| `el-cafe` | `Gx04FtwnJcA` |
| `la-hora-de-comer` | `GT81Vt5PJes` |
| `el-manuscrito-perfecto` | `vc5Wpa3bMPI` |
| `carne-para-el-diablo` | `XOtcF8jUUVU` |
| `el-precio-del-exito` | `icLlqsZDFIk` |
| `el-peso-de-la-culpa` | `-Tk2PzQqxPA` |
| `la-ultima-pasajera` | `YCZmdavnYrI` |
| `la-mujer` | `piB0B9pj_IY` |

El Short `piB0B9pj_IY` («La recepcionista cambió de rostro por un segundo | Lamentos de terror») es el de «La mujer», cuya imagen es la recepcionista; no el de «El viaje», de *Susurros de terror*. La sinopsis, la imagen y el texto alternativo de «El viaje» no se tocan.

## Pruebas

- e2e: `tests/e2e/story.spec.ts`, a 390 y 1440 px, con y sin JavaScript.
- Unidad: generador de JSON-LD de relato.
