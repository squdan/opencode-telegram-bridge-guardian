# Documentación

Skill asociada: [`docs-sync`](../.opencode/skills/docs-sync/SKILL.md).

## Responsabilidad y dueños

La documentación técnica y de uso vive en `docs/`; `README.md` es la portada. `AGENTS.md` y `AGENTS/`
contienen solo reglas para agentes. Las guías paso a paso de tareas viven en `.opencode/skills/`; no se
duplican en `docs/`.

| Documento | Responsabilidad |
|---|---|
| [`README.md`](../README.md) | Portada: qué ofrece, instalación, uso rápido y referencias. |
| [`docs/index.md`](../docs/index.md) | Mapa de la documentación y punto de entrada del lector. |
| [`docs/environment.md`](../docs/environment.md) | Referencia canónica de variables de entorno y niveles de configuración. |
| [`docs/invariants.md`](../docs/invariants.md) | Garantías que no se pueden romper. |
| [`docs/architecture.md`](../docs/architecture.md) | Capas, directorios y fronteras. |
| [`docs/command-analysis.md`](../docs/command-analysis.md) | AST, catálogo, capacidades, rutas, dialectos y Git. |
| [`docs/flows.md`](../docs/flows.md) | Flujos y diagramas de secuencia. |
| [`docs/diagnostics.md`](../docs/diagnostics.md) | Logs, informes, soporte y diagnóstico. |
| [`docs/testing.md`](../docs/testing.md) | Comandos, reglas y tests de contrato. |
| [`docs/repository.md`](../docs/repository.md) | Configuración y mantenimiento del repositorio público. |
| [`docs/release.md`](../docs/release.md) | Decisión de versión, empaquetado y publicación de releases. |
| [`SECURITY.md`](../SECURITY.md) | Modelo de amenazas, alcance y divulgación. |
| [`AGENTS.md`](../AGENTS.md) y [`AGENTS/`](workflow.md) | Reglas de trabajo de los agentes. |
| [`.opencode/skills/`](../.opencode/skills/plan-review/SKILL.md) | Procedimientos paso a paso por tarea. |

## Qué actualizar

| Si cambias… | Actualiza |
|---|---|
| Variables, valores por defecto o parseo de configuración | [`docs/environment.md`](../docs/environment.md) y `docs-drift` |
| Catálogo, parser, capacidades, dialectos o análisis de comandos | [`docs/command-analysis.md`](../docs/command-analysis.md) y [`docs/invariants.md`](../docs/invariants.md) si cambia una garantía |
| Comandos de Telegram, callbacks o textos visibles | [`docs/command-reference.md`](../docs/command-reference.md), i18n y tests correspondientes |
| Eventos de OpenCode o flujos | [`docs/event-reference.md`](../docs/event-reference.md), [`docs/flows.md`](../docs/flows.md) y tests de eventos |
| Arquitectura, capas o fronteras | [`docs/architecture.md`](../docs/architecture.md) y [`AGENTS/architecture.md`](architecture.md) |
| Permisos, autoaprobación, redacción o seguridad | [`docs/invariants.md`](../docs/invariants.md), [`SECURITY.md`](../SECURITY.md) y [`AGENTS/security.md`](security.md) |
| Comportamiento visible o instalación | [`README.md`](../README.md) y el documento técnico del área |
| Versión, empaquetado, CI o release | `CHANGELOG.md`, `package.json`, `plugins/telegram-bridge-guardian/VERSION`, [`docs/release.md`](../docs/release.md) y [`docs/repository.md`](../docs/repository.md) |
| Reglas para agentes | [`AGENTS.md`](../AGENTS.md) y el fichero dueño de `AGENTS/` |
| Procedimiento de una tarea | La skill correspondiente en `.opencode/skills/` |

No dupliques una regla que ya tenga dueño: enlázala.

## Reglas de redacción

`README.md`, `docs/*.md`, `AGENTS.md` y `AGENTS/*.md` describen el estado actual del proyecto, no su historia.
La documentación se redacta en presente y como si todo el comportamiento descrito existiera desde la primera
versión.

- No se escribe «Añadido», «nuevo», «ahora», «antes», «anteriormente», «se ha cambiado», «se elimina»,
  «se reemplaza», «en esta versión» ni fórmulas equivalentes.
- Al modificar una sección, se reescribe completa y coherente; no se deja una nota de cambio al lado.
- Los ejemplos y tablas muestran solo el estado vigente, sin comparar con versiones anteriores.
- `CHANGELOG.md` es la única excepción: su función es registrar los cambios por versión.
- Usa enlaces relativos y comprueba que resuelven.
- Los textos visibles nuevos van en `shared/i18n/es.ts` y `shared/i18n/en.ts`.

La documentación se actualiza en el mismo cambio que el comportamiento. No commitear los directorios
configurados de informes o logs, `dist/`, `coverage/`, `.env`, `telegram.env` ni archivos locales.

`tests/docs-drift.test.ts`, `tests/docs-links.test.ts` y `tests/agents-structure.test.ts` vigilan variables,
enlaces, dueños y skills.
