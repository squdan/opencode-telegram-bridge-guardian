---
name: Análisis de comandos
description: Úsala al añadir o corregir comandos del catálogo, rutas, dialectos, capacidades, motivos o detección de unknown.
---

# Análisis de comandos

1. Lee [`AGENTS/architecture.md`](../../../AGENTS/architecture.md), [`docs/command-analysis.md`](../../../docs/command-analysis.md) y [`docs/invariants.md`](../../../docs/invariants.md).
2. Mantén `command-analysis/` independiente de `opencode/`, `telegram/` e `integrations/`.
3. Declara un `CommandSpec` en el módulo de dominio adecuado de `catalog/` y regístralo en `catalog/index.ts`.
4. Declara `platforms`, `dialects`, opciones, posicionales o `handler`; resuelve rutas con la semántica de la
   plataforma y no conviertas un patrón POSIX en otro dialecto por accidente.
5. Si añades una capacidad, actualiza `shared/capabilities.ts`, la política, las etiquetas y `tests/metadata.test.ts`.
6. Los códigos de motivo van en `analysis/reason-codes.ts` y en i18n; la presentación no inspecciona textos.
7. Añade tests de regresión sintéticos: lectura/escritura, rutas, wrappers, dialectos, falsos positivos y
   `unknown`. Un caso no verificable sigue siendo `unknown`, nunca `allow`.
8. Actualiza [`docs/command-analysis.md`](../../../docs/command-analysis.md) y [`docs/invariants.md`](../../../docs/invariants.md) si cambia el modelo o una garantía.
