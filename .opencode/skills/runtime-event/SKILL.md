---
name: Eventos de OpenCode
description: Úsala al añadir o modificar eventos nativos, su normalización, clasificación o handlers de dominio.
---

# Eventos de OpenCode

1. Lee [`AGENTS/architecture.md`](../../../AGENTS/architecture.md), [`docs/event-reference.md`](../../../docs/event-reference.md) y [`docs/flows.md`](../../../docs/flows.md).
2. Normaliza el evento nativo a `RuntimeEvent` en el adaptador; el handler no recibe el objeto original.
3. Crea o modifica un handler por flujo en `opencode/events/` y regístralo en `opencode/events/index.ts`.
4. Clasifica el tipo de evento en `classification.ts` y actualiza `ACTIVITY_EVENT_TYPES` o
   `ACTIVE_WORK_EVENT_TYPES` si corresponde.
5. Mantén deduplicación por `event.id`, aislamiento por workspace y la regla de no interpretar
   `session.idle` como éxito.
6. Añade textos visibles solo en i18n y tests en `tests/runtime-events.test.ts` o el flujo afectado.
7. Actualiza [`docs/event-reference.md`](../../../docs/event-reference.md) y [`docs/flows.md`](../../../docs/flows.md).
