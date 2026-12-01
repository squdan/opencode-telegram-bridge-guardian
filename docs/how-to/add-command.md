# Añadir un comando de Telegram

Los comandos de Telegram se derivan de un manifiesto. No hay listas paralelas para la ayuda y el menú.

1. Crea `telegram/commands/mi-comando.command.ts` y extiende `BaseTelegramCommand`.
2. Declara `names` y `description` e implementa `execute(context)`.
3. Añade una entrada a `telegram/commands/manifest.ts`. De ahí salen el menú y la ayuda.
4. Registra la clase en `telegram/commands/index.ts`.
5. Añade los textos a `shared/i18n/es.ts` y `shared/i18n/en.ts`.
6. Añade un test en `tests/metadata.test.ts` o en el test del comando. El manifiesto y el registro deben
   coincidir.
7. Si el comando usa una capacidad nueva del canal o runtime, amplía el contrato antes de acoplarlo.

No añadas el comando a mano en `help.command.ts` ni en `command-menu.service.ts`: se derivan del manifiesto.

## Reglas

- No afirmar un éxito que OpenCode no haya confirmado.
- No imprimir secretos ni el input crudo de una herramienta.
- Validar IDs y tokens antes de responder.
- Mantener el texto visible en i18n.
- Si el comando abre una interacción, respeta la precedencia de `CommandBus`.
