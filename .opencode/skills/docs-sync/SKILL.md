---
name: Sincronizar documentación
description: Úsala al cambiar documentación, AGENTS, skills, referencias, enlaces, i18n o changelog.
---

# Sincronizar documentación

1. Lee [`AGENTS/documentation.md`](../../../AGENTS/documentation.md) y [`docs/index.md`](../../../docs/index.md).
2. Identifica el dueño del tema y actualiza solo ese documento; enlaza en vez de duplicar.
3. Mantén `AGENTS.md` como índice y las reglas detalladas en `AGENTS/`; los procedimientos viven en `.opencode/skills/`.
4. Escribe en presente y describe el estado actual. `CHANGELOG.md` es la única excepción histórica.
5. Actualiza i18n si hay texto visible y documenta variables, comandos o garantías en su documento canónico.
6. Comprueba que los enlaces relativos resuelven, que `docs/index.md` sigue siendo el mapa y que no hay reglas duplicadas.
7. Ejecuta los tests documentales dirigidos. Si el cambio solo es documental, no relances builds innecesarios.
8. No incluyas secretos, rutas absolutas personales ni comandos crudos.
