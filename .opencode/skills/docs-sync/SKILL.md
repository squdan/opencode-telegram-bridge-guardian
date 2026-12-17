---
name: Sincronizar documentación
description: Úsala al cambiar documentación, AGENTS, skills, referencias, enlaces, i18n o changelog, o al recuperar contenido perdido entre documentos.
---

# Sincronizar documentación

## Antes de empezar

1. Lee [`AGENTS/documentation.md`](../../../AGENTS/documentation.md), [`docs/index.md`](../../../docs/index.md) y [`AGENTS/workflow.md`](../../../AGENTS/workflow.md).
2. Identifica el dueño del tema y evita duplicar reglas o procedimientos.

## Procedimiento

1. Mantén `AGENTS.md` como índice y las reglas detalladas en `AGENTS/`; los procedimientos viven en
   `.opencode/skills/`.
2. Coloca el conocimiento técnico y de uso en `docs/` y usa `README.md` solo como portada y uso rápido.
3. Al mover contenido, comprueba que no se pierden ejemplos, reglas, comandos, tablas, enlaces ni tests
   asociados; si un documento queda como redirección, conserva contexto de orientación.
4. Escribe en presente y describe el estado actual. `CHANGELOG.md` es la única excepción histórica.
5. Actualiza i18n si hay texto visible y documenta variables, comandos o garantías en su documento canónico.
6. Comprueba enlaces relativos, que `docs/index.md` sigue siendo el mapa y que no hay reglas duplicadas.
7. Ejecuta los tests documentales dirigidos. Si el cambio solo es documental, no relances builds innecesarios;
   si cambian tests o la estructura, ejecuta la verificación acordada.

## Reglas

- No incluyas secretos, rutas absolutas personales ni comandos crudos.
- No sustituyas una guía completa por un enlace vacío sin conservar su contenido en el dueño correcto.
- `docs/how-to/` orienta y enlaza; la skill contiene el procedimiento paso a paso.
