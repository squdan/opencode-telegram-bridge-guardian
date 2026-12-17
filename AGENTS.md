# AGENTS.md

Reglas de trabajo para agentes en OpenCode Telegram Bridge Guardian. `AGENTS.md` es el índice y las reglas
duras; el detalle canónico de cada tema vive en un único fichero de [`AGENTS/`](AGENTS/workflow.md).

Si dos reglas chocan o una skill contradice una regla, manda la regla de `AGENTS/` y se corrige la skill en el
mismo cambio. `AGENTS.local.md` solo contiene preferencias de la máquina o del operador y nunca puede
contradecir este contrato.

## 0. Skills

Carga la skill que corresponda antes de empezar una tarea que encaje con su descripción:

| Tarea | Skill |
|---|---|
| Analizar sin editar, revisar informes, diagnosticar o planificar | [`plan-review`](.opencode/skills/plan-review/SKILL.md) |
| Revisar informes de permisos y logs, simular perfiles y limpiar artefactos | [`permission-audit`](.opencode/skills/permission-audit/SKILL.md) |
| Corregir analizador, AST, rutas, secretos, capacidades o `unknown` | [`analyze-command`](.opencode/skills/analyze-command/SKILL.md) |
| Añadir o corregir un `CommandSpec` del catálogo | [`catalog-command`](.opencode/skills/catalog-command/SKILL.md) |
| Añadir o modificar un dialecto, plataforma o rutas por SO | [`dialect-platform`](.opencode/skills/dialect-platform/SKILL.md) |
| Añadir o modificar comandos de Telegram | [`telegram-command`](.opencode/skills/telegram-command/SKILL.md) |
| Añadir o modificar eventos de OpenCode | [`runtime-event`](.opencode/skills/runtime-event/SKILL.md) |
| Añadir o modificar un canal de notificación | [`channel-adapter`](.opencode/skills/channel-adapter/SKILL.md) |
| Añadir o modificar un runtime | [`runtime-adapter`](.opencode/skills/runtime-adapter/SKILL.md) |
| Tocar permisos, autoaprobación, secretos, rutas o tarjetas | [`security-review`](.opencode/skills/security-review/SKILL.md) |
| Cambiar documentación, referencias, enlaces o changelog | [`docs-sync`](.opencode/skills/docs-sync/SKILL.md) |
| Elegir y ejecutar la verificación del build | [`build-verify`](.opencode/skills/build-verify/SKILL.md) |
| Cambiar versión, empaquetado, CI o release | [`release`](.opencode/skills/release/SKILL.md) |

Las skills contienen el procedimiento paso a paso; las reglas de `AGENTS/` son el contrato que aplican.

## 1. Reglas duras

| ID | Regla | Verificación |
|---|---|---|
| R1 | **Fail-closed:** lo no interpretado, desconocido o dudoso se convierte en `unknown`/revisión, nunca en `allow`. | `tests/command-analysis.test.ts`, `tests/compatibility.test.ts` |
| R2 | **El LLM no autoriza.** Solo puede recomendar veto o añadir capacidades; nunca desbloquea un `deny` local. | `tests/auto-approval-policy.test.ts` |
| R3 | **Nunca autoaprobar** `unknown`, `outside.workspace`, `secrets.read`, `proc.privileged`, `disk.destroy`, `system.power`, `pkg.publish` ni `git.write`, salvo la excepción acotada de `unknown` del perfil amplio. | `tests/auto-approval-policy.test.ts` |
| R4 | **No ampliar la autoaprobación ni debilitar tests** para evitar solicitudes de permiso. | Revisión y suite |
| R5 | **No exponer ni ejecutar secretos**, tampoco desde logs, informes o ejemplos; usar valores sintéticos. | `tests/redaction.test.ts` |
| R6 | Mantener redacción, escape HTML, límite de 64 bytes de `callback_data` y aislamiento por workspace. | `tests/presentation.test.ts`, `tests/callback-contract.test.ts` |
| R7 | **Un único logger:** no usar `console.*` fuera del fallback de `shared/logger.ts`. | `tests/architecture.test.ts` |
| R8 | **Fronteras:** `command-analysis/` no importa de `opencode/`, `telegram/` ni `integrations/`; `opencode/` no importa de `telegram/`. | `tests/architecture.test.ts` |
| R9 | **Cada bug o cambio de seguridad lleva test de regresión**; no comentar asserts ni silenciar fallos. | Revisión y suite |
| R10 | **Documentación en presente y con un único dueño**; actualizar el documento del área y el changelog si aplica. | `tests/docs-links.test.ts`, `tests/agents-structure.test.ts` |
| R11 | Informes y logs son artefactos locales redactados; no se versionan y su limpieza sigue `AGENTS/reports.md`. | Revisión |
| R12 | **No hacer `git add`, `git commit`, `git push`, `npm publish` ni releases** sin petición explícita. | Revisión |

## 2. Mapa de lectura

| Tema | Dueño |
|---|---|
| Flujo, comandos, permisos de herramientas, cierre de build y versión | [`AGENTS/workflow.md`](AGENTS/workflow.md) |
| Arquitectura, directorios y fronteras | [`AGENTS/architecture.md`](AGENTS/architecture.md) |
| Seguridad, autoaprobación y excepción de `unknown` | [`AGENTS/security.md`](AGENTS/security.md) |
| Revisión de informes/logs en modo plan y limpieza tras build | [`AGENTS/reports.md`](AGENTS/reports.md) |
| Calidad de código y registro de errores | [`AGENTS/quality.md`](AGENTS/quality.md) |
| Tests, matriz de permisos y verificación | [`AGENTS/testing.md`](AGENTS/testing.md) |
| Documentación, dueños, redacción, i18n y changelog | [`AGENTS/documentation.md`](AGENTS/documentation.md) |
| Conocimiento técnico y de uso | [`docs/index.md`](docs/index.md) |
| Invariantes que no se pueden romper | [`docs/invariants.md`](docs/invariants.md) |
| Política de seguridad y alcance | [`SECURITY.md`](SECURITY.md) |

## 3. Lecturas mínimas antes de tocar código

1. [`README.md`](README.md) y [`docs/index.md`](docs/index.md).
2. El fichero de `AGENTS/` del área afectada.
3. [`docs/invariants.md`](docs/invariants.md), [`docs/architecture.md`](docs/architecture.md),
   [`docs/command-analysis.md`](docs/command-analysis.md), [`docs/environment.md`](docs/environment.md),
   [`docs/diagnostics.md`](docs/diagnostics.md) y [`SECURITY.md`](SECURITY.md) cuando el cambio los afecte.
4. La skill correspondiente de `.opencode/skills/`.

## 4. Comandos principales

| Uso | Comando |
|---|---|
| TypeScript del plugin | `npm run check` |
| TypeScript de plugin y tests | `npm run check:tests` |
| Test dirigido | `node --experimental-strip-types --loader ./tests/ts-resolver.mjs --test tests/<archivo>.test.ts` |
| Suite completa | `npm test` |
| Cobertura | `npm run test:coverage` |
| Paquete | `npm run package` |

El detalle de niveles, comandos prohibidos y verificación proporcional vive en
[`AGENTS/workflow.md`](AGENTS/workflow.md).

## 5. Acciones que requieren consulta

- `git add`, `git commit`, `git push`, `npm publish` o publicar una release.
- Cambiar dependencias, versiones mayores o el lockfile.
- Eliminar informes, logs u otros artefactos locales.
- Ejecutar el plugin real, polling de Telegram o llamadas a OpenCode Go durante desarrollo o tests.
- Acceder a `.env`, `telegram.env`, `service.json`, tokens o claves.

## 6. Cierre

Antes de entregar:

- [ ] He leído las reglas y la documentación del área.
- [ ] He cargado la skill correspondiente.
- [ ] No he copiado ni ejecutado secretos.
- [ ] He añadido el test de regresión.
- [ ] He actualizado documentación, i18n y changelog si aplica.
- [ ] He ejecutado la verificación proporcional.
- [ ] He revisado informes y logs si estaba en modo plan.
- [ ] He incluido el resumen, el commit recomendado, la decisión de versión y los próximos pasos cuando sea un build.
- [ ] No hay secretos, rutas absolutas ni comandos completos en la respuesta.

El checklist completo de cierre y versión vive en [`AGENTS/workflow.md`](AGENTS/workflow.md#checklist-antes-de-entregar).
