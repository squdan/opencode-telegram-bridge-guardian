---
name: Release y versión
description: Úsala al cambiar versión, empaquetado, workflows de CI o preparar y verificar una release.
---

# Release y versión

## Antes de empezar

1. Lee [`AGENTS/workflow.md`](../../../AGENTS/workflow.md), [`docs/release.md`](../../../docs/release.md), [`docs/repository.md`](../../../docs/repository.md) y [`CHANGELOG.md`](../../../CHANGELOG.md).

## Procedimiento

1. Comprueba el historial de Git: no incrementes la versión si aún contiene commits del repositorio antiguo o
   privado; si está limpio, aplica `major`, `minor` o `patch` según el impacto.
2. Actualiza de forma coherente `package.json`, el lockfile, `plugins/telegram-bridge-guardian/VERSION` y
   `CHANGELOG.md` solo si corresponde un incremento.
3. Ejecuta `npm run check`, `npm run check:tests`, `npm test` y `npm run package` si el empaquetado forma parte
   del cambio.
4. Verifica que el paquete incluye licencia, avisos, versión y que no incluye informes, logs, secretos ni
   artefactos locales.
5. Si se publica una release, sigue [`docs/release.md`](../../../docs/release.md) y verifica el tag, el
   artefacto y el checksum.

## Reglas

- No crees tags, publiques ni hagas push sin petición explícita.
- No edites `package-lock.json` a mano; si cambia la versión, usa una actualización coherente.
- No incluyas credenciales, rutas personales ni informes en el paquete.
