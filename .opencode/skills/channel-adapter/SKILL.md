---
name: Canal de notificación
description: Úsala al añadir o modificar un canal, su ChannelPort, NotificationPort, CommandBus o la selección de adaptadores de canal.
---

# Canal de notificación

## Antes de empezar

1. Lee [`AGENTS/architecture.md`](../../../AGENTS/architecture.md), [`docs/architecture.md`](../../../docs/architecture.md) y [`docs/reference/adapters.md`](../../../docs/reference/adapters.md).
2. Revisa `contracts/channel.ts` y `contracts/commands.ts`.
3. Mantén el dominio sin conocimiento del canal concreto.

## Procedimiento

1. Implementa `ChannelPort` de `contracts/channel.ts`.
2. Declara sus capacidades reales: edición, borrado, botones, menú, pin, hilos, HTML y límites.
3. Añade el descriptor y la fábrica en `kernel/adapter-registry.ts`.
4. Añade el caso en `kernel/create-plugin-kernel.ts`.
5. Implementa `CommandBus` o reutiliza el bus común para la precedencia de comandos.
6. Implementa `NotificationPort` si el renderer de las tarjetas es específico.
7. Añade un test de contrato con un canal falso y otro con el canal real usando stubs de red.
8. Documenta qué funciones degrada el canal; por ejemplo, sin edición se reenvía el panel.

## Reglas

- El dominio no debe cambiar. Si necesitas tocar `opencode/`, el contrato es insuficiente: amplía el contrato
  o el puerto, no acoples el adaptador.
- Respeta `callback_data` de 64 bytes, escape HTML y la redacción de secretos.
- No simules capacidades que el canal no tiene; degrada de forma explícita y documentada.

## Documentación

Actualiza [`docs/reference/adapters.md`](../../../docs/reference/adapters.md) y [`docs/architecture.md`](../../../docs/architecture.md) si cambia el contrato o una capacidad.
