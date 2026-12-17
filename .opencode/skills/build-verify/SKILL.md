---
name: Verificación del build
description: Úsala para elegir la verificación proporcional, interpretar fallos de TypeScript o tests y cerrar un build.
---

# Verificación del build

1. Lee [`AGENTS/workflow.md`](../../../AGENTS/workflow.md), [`AGENTS/testing.md`](../../../AGENTS/testing.md) y [`docs/testing.md`](../../../docs/testing.md).
2. Ejecuta primero el test dirigido de la zona tocada.
3. Para cerrar un cambio de código o configuración ejecuta, en una sola llamada:
   `npm run check && npm run check:tests && npm test`.
4. Si falla, muestra el error exacto, no lo ocultes con `|| true`, corrige y repite.
5. Ejecuta `npm run package` solo si la tarea lo pide o lo exige la release.
6. Al terminar entrega el resumen de verificación, el commit recomendado con `Signed-off-by`, la decisión de
   versión y los próximos pasos según [`AGENTS/workflow.md`](../../../AGENTS/workflow.md).
7. No ejecutes `git add`, `git commit` ni `git push` sin petición explícita.
