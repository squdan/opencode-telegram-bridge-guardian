---
name: Análisis de comandos
description: Úsala al corregir el analizador local, AST, capacidades, rutas, secretos, motivos o falsos unknown, o al revisar una regresión de análisis.
---

# Análisis de comandos

## Cuándo usarla

Cuando el problema esté en el analizador local: AST, propagación de capacidades, contención de rutas,
secretos, motivos, prioridad local/LLM o `unknown`. Para añadir un comando usa `catalog-command`; para un
dialecto o plataforma usa `dialect-platform`.

## Antes de empezar

1. Lee [`AGENTS/architecture.md`](../../../AGENTS/architecture.md), [`AGENTS/security.md`](../../../AGENTS/security.md), [`docs/command-analysis.md`](../../../docs/command-analysis.md) y [`docs/invariants.md`](../../../docs/invariants.md).
2. Identifica la capa responsable: parser, analizador, catálogo, rutas o política.
3. No cambies presets ni confianza para evitar una solicitud de permiso; corrige el análisis.

## Procedimiento

1. Reproduce el caso con un fixture sintético en `tests/command-analysis.test.ts`,
   `tests/command-analysis-regressions.test.ts` o el test de la familia.
2. Corrige la causa en `command-analysis/` sin importar de `opencode/`, `telegram/` o `integrations/`.
3. Mantén las rutas y variables: `cd`, asignaciones locales simples, `mktemp`, `$HOME`, `PATH`, globs y
   symlinks se resuelven con la semántica de plataforma; lo no verificable sigue siendo `unknown`.
4. Revisa la propagación por `bash -c`, `env`, `command`, wrappers, `xargs`, `find -exec`, heredocs y
   sustituciones.
5. Mantén los códigos de motivo en `analysis/reason-codes.ts` y i18n; no presentes textos técnicos al usuario.
6. Añade tests de regresión para falso positivo, falso negativo, ruta externa, secreto y capacidad crítica.
7. Actualiza [`docs/command-analysis.md`](../../../docs/command-analysis.md) y [`docs/invariants.md`](../../../docs/invariants.md) si cambia una garantía.

## Reglas

- Fail-closed: una región no interpretada o un comando desconocido se convierte en `unknown`, nunca en `allow`.
- `unknown`, `outside.workspace`, `secrets.read`, privilegios, disco, apagado, publicación y `git.write` no se
  autoaprueban salvo la excepción acotada de `unknown`.
- No ocultes errores del analizador convirtiendo un caso en `allow` o relajando un test.
- Comprueba que un comando reconocido conserva sus capacidades aunque una parte no se analice.
