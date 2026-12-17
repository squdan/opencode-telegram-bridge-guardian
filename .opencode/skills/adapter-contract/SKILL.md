---
name: Contratos de adaptador
description: Úsala al añadir o modificar un canal, un runtime, sus puertos o la selección de adaptadores.
---

# Contratos de adaptador

1. Lee [`AGENTS/architecture.md`](../../../AGENTS/architecture.md), [`docs/architecture.md`](../../../docs/architecture.md) y [`docs/reference/adapters.md`](../../../docs/reference/adapters.md).
2. Implementa el contrato de `contracts/` (`ChannelPort` o `RuntimePort`) sin acoplar el dominio a Telegram u
   OpenCode.
3. Declara capacidades reales, límites y degradaciones del adaptador.
4. Registra descriptor y fábrica en `kernel/adapter-registry.ts` y el caso de composición en
   `kernel/create-plugin-kernel.ts`.
5. Mantén la precedencia de comandos en `CommandBus` y no dupliques lógica de dominio en el adaptador.
6. Añade tests de contrato con dobles y, si hay red, stubs; nunca llames a servicios reales.
7. Actualiza [`docs/reference/adapters.md`](../../../docs/reference/adapters.md) y [`docs/architecture.md`](../../../docs/architecture.md) si cambia el contrato.
