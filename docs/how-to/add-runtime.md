# Añadir un runtime

Esta tarea cubre implementar un `RuntimePort`, normalizar eventos nativos, declarar capacidades y registrar el
adaptador. El procedimiento paso a paso está en
[`.opencode/skills/runtime-adapter/SKILL.md`](../../.opencode/skills/runtime-adapter/SKILL.md).

Antes de empezar, revisa [reference/adapters.md](../reference/adapters.md), [event-reference.md](../event-reference.md)
y [flows.md](../flows.md). Lo que no se pueda interpretar se emite como `unknown`; no se descarta en silencio.
