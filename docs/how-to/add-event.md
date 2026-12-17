# Añadir un evento de OpenCode

Esta tarea cubre añadir o modificar un evento nativo, su normalización a `RuntimeEvent`, la clasificación de
actividad y el handler de dominio. El procedimiento paso a paso y el ejemplo de handler están en
[`.opencode/skills/runtime-event/SKILL.md`](../../.opencode/skills/runtime-event/SKILL.md).

Antes de empezar, revisa [event-reference.md](../event-reference.md), [flows.md](../flows.md) y las reglas de
[invariants.md](../invariants.md). Un evento desconocido no se descarta: se emite como `unknown`.
