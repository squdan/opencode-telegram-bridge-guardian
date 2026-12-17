# Añadir un comando al catálogo de análisis

Esta tarea cubre el alta de un `CommandSpec`: ubicación en `catalog/`, capacidades, opciones, posicionales,
plataformas, dialectos, motivos y tests. El procedimiento paso a paso está en
[`.opencode/skills/catalog-command/SKILL.md`](../../.opencode/skills/catalog-command/SKILL.md).

Antes de empezar, revisa el modelo de análisis, los ejemplos de `CommandSpec` y las reglas de fail-closed en
[command-analysis.md](../command-analysis.md). Si el comando requiere interpretar sintaxis nueva, usa también
[`.opencode/skills/dialect-platform/SKILL.md`](../../.opencode/skills/dialect-platform/SKILL.md); si cambia una
capacidad o una ruta, revisa [invariants.md](../invariants.md) y [reference/capabilities.md](../reference/capabilities.md).
