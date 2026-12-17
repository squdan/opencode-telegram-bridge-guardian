# Documentación

Cada tema tiene un documento canónico. `README.md` resume el uso; aquí está el detalle. Las guías paso a
paso de tareas viven en `.opencode/skills/`; este directorio no las duplica.

## Empezar

- [Qué es y qué no es](start/que-es.md).
- [Instalación y configuración de Telegram](start/instalacion-telegram.md).
- [Cómo se decide un permiso](start/como-se-decide-un-permiso.md).
- [README](../README.md): instalación, configuración rápida y comandos.
- [Variables de entorno](environment.md): referencia completa y niveles de configuración.
- [Configuración avanzada](advanced-config.md): timeouts, reintentos y límites internos.
- [Diagnóstico y soporte](diagnostics.md): logs, informes y cómo adjuntarlos a un issue.

## Usar el plugin

- [Compatibilidad](compatibility.md): OpenCode, Node, Telegram, sistemas y dialectos.
- [Referencia de comandos](command-reference.md).
- [Referencia de eventos](event-reference.md).
- [Garantías e invariantes](invariants.md).
- [Capacidades y política](reference/capabilities.md).
- [Preguntas de diagnóstico](../README.md#diagnóstico).

## Entenderlo

- [Arquitectura](architecture.md): capas, directorios y regla de dependencia.
- [Flujos](flows.md): diagramas de secuencia.
- [Análisis de comandos](command-analysis.md): AST, capacidades y dialectos.
- [Seguridad](../SECURITY.md): modelo de amenazas y alcance.
- [Glosario](glossary.md).

## Extenderlo

- [Añadir un comando de Telegram](../.opencode/skills/telegram-command/SKILL.md).
- [Añadir un evento de OpenCode](../.opencode/skills/runtime-event/SKILL.md).
- [Añadir un comando al catálogo](../.opencode/skills/analyze-command/SKILL.md).
- [Añadir un dialecto o sistema operativo](../.opencode/skills/analyze-command/SKILL.md).
- [Añadir un canal](../.opencode/skills/channel-adapter/SKILL.md).
- [Añadir un runtime](../.opencode/skills/runtime-adapter/SKILL.md).
- [Adaptadores](reference/adapters.md).
- [Guías de extensión por tema](how-to/add-command.md).

## Calidad y proyecto

- [Tests](testing.md).
- [i18n](i18n.md).
- [Repositorio y publicación](repository.md).
- [Release y versión](release.md).
- [Contribuir](../CONTRIBUTING.md).
- [Código de conducta](../CODE_OF_CONDUCT.md).
- [Soporte](../SUPPORT.md).
- [Privacidad](../PRIVACY.md).
- [Avisos de terceros](../THIRD-PARTY-NOTICES.md).
- [Reglas para agentes](../AGENTS.md) y [dueños de reglas](../AGENTS/workflow.md).
