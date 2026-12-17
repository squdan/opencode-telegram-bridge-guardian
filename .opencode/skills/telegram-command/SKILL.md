---
name: Comandos de Telegram
description: Úsala al añadir o modificar un comando de Telegram, su manifiesto, handler, botones, callbacks o textos visibles.
---

# Comandos de Telegram

## Antes de empezar

1. Lee [`AGENTS/architecture.md`](../../../AGENTS/architecture.md), [`AGENTS/security.md`](../../../AGENTS/security.md) y [`docs/command-reference.md`](../../../docs/command-reference.md).
2. Revisa `telegram/command-bus.ts`, `telegram/commands/manifest.ts` y un comando existente.

## Procedimiento

1. Crea `telegram/commands/mi-comando.command.ts` y extiende `BaseTelegramCommand`.
2. Declara `names` y `description` e implementa `execute(context)`.
3. Añade una entrada a `telegram/commands/manifest.ts`. De ahí salen el menú y la ayuda.
4. Registra la clase en `telegram/commands/index.ts`.
5. Añade los textos a `shared/i18n/es.ts` y `shared/i18n/en.ts`.
6. Si el comando usa una capacidad nueva del canal o runtime, amplía el contrato antes de acoplarlo.
7. Añade un test en `tests/metadata.test.ts` o en el test del comando. El manifiesto y el registro deben
   coincidir.
8. Añade `tests/command-menu.test.ts`, `tests/presentation.test.ts` o `tests/callback-contract.test.ts` si
   cambian botones, callbacks o textos.

## Reglas

- No añadas el comando a mano en `help.command.ts` ni en `command-menu.service.ts`: se derivan del manifiesto.
- No afirmar un éxito que OpenCode no haya confirmado.
- No imprimir secretos ni el input crudo de una herramienta.
- Validar IDs y tokens antes de responder.
- Mantener el texto visible en i18n.
- Si el comando abre una interacción, respeta la precedencia de `CommandBus`.
- Mantén el escape HTML y el límite de 64 bytes de `callback_data`.

## Documentación

Actualiza [`docs/command-reference.md`](../../../docs/command-reference.md) y [`docs/flows.md`](../../../docs/flows.md) si cambia el flujo o una regla visible.
