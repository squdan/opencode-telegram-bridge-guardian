---
name: Comandos de Telegram
description: Úsala al añadir o modificar un comando de Telegram, su manifiesto, handler, botones o textos visibles.
---

# Comandos de Telegram

1. Lee [`AGENTS/architecture.md`](../../../AGENTS/architecture.md), [`AGENTS/security.md`](../../../AGENTS/security.md) y [`docs/command-reference.md`](../../../docs/command-reference.md).
2. Crea o modifica un archivo por comando en `telegram/commands/` extendiendo `BaseTelegramCommand`.
3. Declara nombres y descripción en `telegram/commands/manifest.ts` y registra la clase en `telegram/commands/index.ts`.
   El menú y la ayuda se derivan del manifiesto; no los edites a mano.
4. Añade textos visibles a `shared/i18n/es.ts` y `shared/i18n/en.ts`.
5. Respeta autorización, `callback_data` de 64 bytes, escape HTML y la precedencia de `CommandBus`.
6. No afirmes éxito que OpenCode no haya confirmado ni imprimas secretos o input crudo.
7. Añade o actualiza tests del comando, `tests/command-menu.test.ts`, `tests/presentation.test.ts` y
   `tests/callback-contract.test.ts` si aplica.
8. Actualiza [`docs/command-reference.md`](../../../docs/command-reference.md) y [`docs/flows.md`](../../../docs/flows.md) si cambia el flujo.
