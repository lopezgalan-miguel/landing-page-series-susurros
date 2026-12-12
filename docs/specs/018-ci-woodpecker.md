# 018 · CI y despliegue con Woodpecker en el VPS

Petición de Miguel: dejar GitHub Actions (el plan gratuito se queda corto y le ha dado problemas de
seguridad) y ejecutar la CI y el despliegue en su VPS. El código sigue en GitHub (ADR-021).

## Enfoque

- **Elegido: Woodpecker CI en el VPS.** GitHub avisa de cada push y PR; Woodpecker ejecuta cada paso
  en un contenedor del Docker sin privilegios del usuario `ci`, separado del Docker de root que mueve
  Caddy, y devuelve el estado al commit. Los secretos se guardan en Woodpecker, no en GitHub.
- Descartados: Forgejo (mover el código), un runner autoalojado de Actions (sigue siendo Actions) y
  publicar a mano (sin pruebas en cada push).

## Decisiones

- `.woodpecker/ci.yaml` hace lo mismo que el antiguo `ci.yml`: lint, tipos, unidad, build, e2e y
  Lighthouse, en cada PR y en cada push a `develop` y `main`.
- `.woodpecker/deploy.yaml` depende de `ci` y solo corre en push a `main` (o a mano sobre `main`):
  compila, publica con `deploy-gate`, ejecuta `pnpm check:deploy` y, si falla, revierte. Cada cosa
  en su paso: la clave solo entra en publicar, revertir y estado, nunca mientras se instalan
  dependencias o se compila (una dependencia comprometida no puede leerla).
- Secretos `deploy_ssh_key`, `deploy_known_hosts` y `deploy_host`, solo para los eventos `push` y
  `manual`: un PR nunca los ve. Los PR desde forks necesitan aprobación de Miguel.
- Se borran `.github/workflows/` y el entorno `production` de GitHub, y se desactiva Actions.
- Sin avisos activos ni informes guardados: el resultado se consulta en el panel de Woodpecker y en
  el commit.

## Criterios

| Dado | Cuando | Entonces |
| --- | --- | --- |
| Un PR a `develop` | se abre o se actualiza | Woodpecker ejecuta `ci` y su estado aparece en el PR |
| Un push a `main` | `ci` pasa | se publica, se comprueba y la versión activa del servidor es la del commit |
| Un push a `main` | la comprobación tras publicar falla | se vuelve a la publicación anterior y el flujo falla |
| Un PR | se ejecuta | no tiene acceso a ningún secreto |
| El repositorio | se revisa | no queda `.github/workflows/` ni ningún secreto |
| Un paso que instala o compila | se ejecuta | no tiene la clave de despliegue (`tests/unit/rules.test.ts`) |
