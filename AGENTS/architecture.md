# Arquitectura y fronteras


- El código vive en `plugins/telegram-bridge-guardian/`.
- `command-analysis/` es un módulo independiente: no importa de `opencode/`, `telegram/` ni `integrations/`.
  Solo puede usar `shared/` y la librería estándar de Node.
- `opencode/policy/*` y `telegram/*` son adaptadores: traducen entrada y presentan resultados.
- Un archivo por comando de Telegram y por flujo de evento. Se registran en `telegram/commands/index.ts`,
  `opencode/events/index.ts` y los índices correspondientes.
- Los tests viven en `tests/*.test.ts` y usan `node:test`.
- Los informes y logs se escriben en los directorios configurados con `GUARDIAN_PERMISSION_REPORT_DIR` y
  `GUARDIAN_LOG_DIR`. Son artefactos locales y no se versionan.
- `dist/`, `coverage/`, `node_modules/` y los directorios de informes y logs no se versionan.
- No editar `node_modules/`, `dist/` ni `package-lock.json` a mano.

