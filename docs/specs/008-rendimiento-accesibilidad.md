# 008 · Rendimiento y accesibilidad

Implementa el PR-08 de `docs/plan.md`. Presupuestos en `docs/architecture/web.md`.

## Criterios

| Dado | Cuando | Entonces |
| --- | --- | --- |
| Lighthouse en móvil | mide la portada, un libro y el autor | rendimiento 95 o más, SEO 100 y accesibilidad 95 o más |
| Lighthouse | mide las mismas páginas | LCP de 2,5 s o menos y CLS de 0,1 o menos |
| La portada | se carga por primera vez | pesa 500 KB como máximo |
| El JavaScript propio | se suma | 10 KB comprimidos como máximo |
| axe | analiza cada página a 390 y 1440 px | ninguna violación seria ni crítica |
| Un visitante | recorre una página solo con el teclado | llega a todos los enlaces y botones, con el foco siempre visible |
| Un visitante | usa el carrusel con teclado | las flechas responden y el contador se anuncia |
| El sistema | pide movimiento reducido | no hay animaciones ni desplazamiento suave |
| La CI | recibe un PR que rompe un presupuesto | falla |

## Pruebas

- Lighthouse CI con los presupuestos en `lighthouserc.json`.
- e2e: axe en todas las páginas; `tests/e2e/keyboard.spec.ts`.
