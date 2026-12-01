# Tests y verificación

## Comandos

```bash
npm run check        # TypeScript del plugin, sin emitir
npm run check:contracts # TypeScript de contracts/ con exactOptionalPropertyTypes
npm run check:tests  # TypeScript del plugin y de los tests
npm test             # suite completa con node:test
npm run test:coverage
```

Un test dirigido:

```bash
node --experimental-strip-types --loader ./tests/ts-resolver.mjs \
  --test tests/command-analysis.test.ts
```

Para varias zonas, pásalas en el mismo comando (`--test tests/a.test.ts tests/b.test.ts`). El runner de Node
solo ejecuta los archivos indicados.

## Reglas

- Node.js 22.22.2 o superior.
- El plugin compila con `noUncheckedIndexedAccess`; `tsconfig.test.json` lo desactiva para no llenar los fixtures
  de aserciones de índice.
- `node:test` y `node:assert/strict`, sin frameworks adicionales.
- Nada de red: ni Telegram, ni OpenCode, ni OpenCode Go. Se usan stubs y `globalThis.fetch` simulado.
- Cada test prepara, actúa y limpia. Usa `fs.mkdtempSync(path.join(os.tmpdir(), ...))` para temporales y
  `t.after(...)` o `finally` para borrarlos.
- No escribir en los directorios configurados de informes o logs, ni en `dist/` ni en el workspace real.
- Restaurar la configuración con `resetConfig({})` y el idioma con `resetLocaleForTests(...)`.
- No depender del orden de ejecución ni de estado compartido.
- No usar `sleep` salvo que el comportamiento lo exija; si se usa, que sea el mínimo.
- No debilitar una aserción para que pase. Si cambia el comportamiento, se actualiza el test y la documentación.

## Tests de contrato

Además de los tests de funciones, hay comprobaciones estáticas sobre el código fuente:

| Archivo | Qué protege |
|---|---|
| `tests/callback-contract.test.ts` | `answerCallback` usa i18n, ≤ 200 caracteres y `callback_data` ≤ 64 bytes y parseable |
| `tests/docs-drift.test.ts` | Toda variable leída en `shared/config.ts` aparece en la documentación y en la referencia canónica `docs/environment.md` |
| `tests/docs-links.test.ts` | Los enlaces relativos de la documentación resuelven |
| `tests/i18n.test.ts` | Claves y placeholders idénticos entre `es` y `en` |
| `tests/command-menu.test.ts` | Todo comando del menú resuelve a un handler registrado |
| `tests/presentation.test.ts` | Tarjetas, escape HTML, límites y acciones tipadas |
| `tests/command-analysis.test.ts` | Catálogo, parser, capacidades y falsos positivos |
| `tests/architecture.test.ts` | Matriz de capas y ausencia de imports del dominio a Telegram |
| `tests/contracts.test.ts` | Contratos de canal/runtime y selección `GUARDIAN_*` |
| `tests/dialects.test.ts` | POSIX, PowerShell, cmd y rutas por plataforma |
| `tests/metadata.test.ts` | Capacidades, manifiesto de comandos y clasificación de eventos |
| `tests/runtime-events.test.ts` | Normalización de eventos nativos a `RuntimeEvent` y puente de compatibilidad |
| `tests/commands.test.ts` | Bus de comandos: registrado, desconocido y formulario pendiente |
| `tests/adapters-contract.test.ts` | `TelegramChannel` y `OpenCodeRuntime` contra sus contratos |
| `tests/config-schema.test.ts` | Esquema declarativo, tipos, rangos y valores por defecto |

Si añades una variable de configuración, un comando o una clave de callback, actualiza el test de contrato
correspondiente. La comprobación debe fallar antes del cambio y pasar después.

## Cobertura

`npm run test:coverage` usa la cobertura experimental de Node. No hay umbral bloqueante: se revisa para detectar
zonas nuevas sin tests, no para perseguir un porcentaje.

## CI

El workflow de CI (`.github/workflows/security.yml`) ejecuta `npm ci`, `npm run check`,
`npm run check:tests`, `npm test` y `npm audit --audit-level=high` con Node 22.22.2. Usa
`concurrency`, `timeout-minutes` y acciones fijadas por SHA.
