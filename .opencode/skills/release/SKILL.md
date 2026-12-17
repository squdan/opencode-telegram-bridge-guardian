---
name: Release y versión
description: Úsala al cambiar versión, empaquetado, workflows de CI o preparar una release.
---

# Release y versión

1. Lee [`AGENTS/workflow.md`](../../../AGENTS/workflow.md), [`docs/release.md`](../../../docs/release.md), [`docs/repository.md`](../../../docs/repository.md) y [`CHANGELOG.md`](../../../CHANGELOG.md).
2. Aplica la decisión de versión de `AGENTS/workflow.md`: no incrementes si el historial aún no está limpio;
   si está limpio, usa `major`, `minor` o `patch` según el impacto.
3. Actualiza de forma coherente `package.json`, el lockfile, `plugins/telegram-bridge-guardian/VERSION` y
   `CHANGELOG.md` solo si corresponde un incremento.
4. Ejecuta `npm run check`, `npm run check:tests`, `npm test` y `npm run package` si el empaquetado forma parte del cambio.
5. Verifica que el paquete incluye licencia, avisos, versión y que no incluye informes, logs, secretos ni
   artefactos locales.
6. No crees tags, publiques ni hagas push sin petición explícita.
