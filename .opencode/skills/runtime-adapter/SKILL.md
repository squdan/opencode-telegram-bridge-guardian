---
name: Runtime de OpenCode
description: Úsala al añadir o modificar un runtime, su RuntimePort, la normalización de eventos o la selección de adaptadores de runtime.
---

# Runtime de OpenCode

## Antes de empezar

1. Lee [`AGENTS/architecture.md`](../../../AGENTS/architecture.md), [`docs/architecture.md`](../../../docs/architecture.md) y [`docs/reference/adapters.md`](../../../docs/reference/adapters.md).
2. Revisa `contracts/runtime.ts` y la normalización de eventos.
3. Mantén el dominio sin conocimiento del runtime concreto.

## Procedimiento

1. Implementa `RuntimePort` de `contracts/runtime.ts`.
2. Traduce los eventos nativos a `RuntimeEvent`. Lo que no puedas interpretar se emite como `unknown`, nunca se
   descarta en silencio.
3. Declara capacidades reales: sesiones, prompts, interrupción, agentes, permisos, formularios, uso,
   almacenamiento y stream.
4. Añade el descriptor y la fábrica en `kernel/adapter-registry.ts`.
5. Añade el caso en `kernel/create-plugin-kernel.ts`.
6. Añade tests de contrato y un test de flujo con un runtime falso.
7. Documenta las operaciones no soportadas y cómo degrada el dominio.

## Reglas

- El dominio no debe importar el runtime concreto.
- Si una operación no existe, el handler responde que debe resolverse en el runtime; no se simula.
- No interpretes `session.idle` o `session.status` como éxito.
- Mantén la deduplicación por `event.id` y el aislamiento por workspace.

## Documentación

Actualiza [`docs/reference/adapters.md`](../../../docs/reference/adapters.md), [`docs/event-reference.md`](../../../docs/event-reference.md) y [`docs/flows.md`](../../../docs/flows.md) si cambia el comportamiento.
