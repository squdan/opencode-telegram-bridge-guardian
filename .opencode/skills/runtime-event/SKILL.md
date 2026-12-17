---
name: Eventos de OpenCode
description: Úsala al añadir o modificar eventos nativos, su normalización, clasificación o handlers de dominio.
---

# Eventos de OpenCode

## Antes de empezar

1. Lee [`AGENTS/architecture.md`](../../../AGENTS/architecture.md), [`docs/event-reference.md`](../../../docs/event-reference.md) y [`docs/flows.md`](../../../docs/flows.md).
2. Revisa la normalización en `opencode/adapters/event-normalizer.ts`.

## Procedimiento

1. Crea `opencode/events/mi-evento.event.ts` y extiende `BaseOpenCodeEventHandler`.
2. Declara los `types` que activan el handler e implementa `handle(context)`.
3. Si el evento representa actividad, inclúyelo en `ACTIVITY_EVENT_TYPES` en `opencode/orchestrator.ts`.
4. Si implica trabajo activo, inclúyelo también en `ACTIVE_WORK_EVENT_TYPES`.
5. Regístralo en `opencode/events/index.ts` y clasifícalo en `classification.ts`.
6. Añade el texto visible a `shared/i18n/es.ts` y `shared/i18n/en.ts`.
7. Documenta el flujo en [`docs/flows.md`](../../../docs/flows.md) y el efecto en [`docs/event-reference.md`](../../../docs/event-reference.md).
8. Añade un test en `tests/runtime-events.test.ts` o en el test del flujo correspondiente.

## Ejemplo

```ts
import { BaseOpenCodeEventHandler, type OpenCodeEventContext } from "../event-handler";

export class MyEvent extends BaseOpenCodeEventHandler {
  readonly types = ["session.my.event"] as const;

  async handle(context: OpenCodeEventContext): Promise<void> {
    if (!context.session) return;
    await this.services.telegramClient.sendMessage("Evento recibido");
  }
}
```

## Reglas

- No interpretar `session.idle` como éxito. La señal de éxito es `session.execution.succeeded`.
- No reenviar avisos de inicio desde un handler terminal.
- Respetar la deduplicación por `event.id` y el aislamiento por workspace.
- No introducir texto visible fuera de `shared/i18n`.
- Si el evento abre una petición de usuario, limpiar el historial previo de esa sesión antes de capturar la
  nueva.
- Lo que no se pueda interpretar se emite como `unknown`; no se descarta en silencio.
