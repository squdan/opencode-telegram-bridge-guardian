# Arquitectura del plugin

El proyecto necesita tres cosas a la vez: reaccionar al ciclo de vida de OpenCode, hablar con Telegram sin
bloquear el agente y decidir permisos con reglas auditables. La separación por capas aísla esos riesgos.

```text
index.ts
  -> kernel/plugin-kernel.ts
       -> opencode/opencode-adapter.ts
       -> telegram/telegram-adapter.ts
```

- **Kernel:** composición, selección de adaptadores y ciclo de vida.
- **Contratos:** canal, runtime y eventos normalizados; no dependen de Telegram ni OpenCode.
- **Adaptador de OpenCode:** traduce eventos, mantiene el árbol de sesiones y el estado del run.
- **Adaptador de Telegram:** autoriza, despacha comandos y publica tarjetas.
- **Dominio:** permisos, auditoría, formularios, sesiones y workspace.
- **Análisis de comandos:** módulo genérico, con dialectos y rutas por plataforma.

La explicación detallada, el árbol de directorios y las decisiones de diseño están en
[docs/architecture.md](docs/architecture.md).

## Documentación relacionada

- [Arquitectura y directorios](docs/architecture.md)
- [Flujos y diagramas de secuencia](docs/flows.md)
- [Análisis genérico de comandos](docs/command-analysis.md)
- [Variables de entorno](docs/environment.md)
- [Diagnóstico y soporte](docs/diagnostics.md)
- [Compatibilidad y capacidades](docs/compatibility.md)
- [Guía de extensión: comandos de Telegram](docs/how-to/add-command.md)
- [Guía de extensión: eventos](docs/how-to/add-event.md)
- [Guía de extensión: catálogo de comandos](docs/how-to/add-catalog-command.md)
- [Referencia de comandos](docs/command-reference.md)
- [Referencia de eventos](docs/event-reference.md)
- [Garantías e invariantes](docs/invariants.md)
