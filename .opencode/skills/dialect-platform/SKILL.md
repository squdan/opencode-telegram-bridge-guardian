---
name: Dialectos y plataformas
description: Úsala al añadir o corregir un dialecto de shell, un sistema operativo, la semántica de rutas o la detección de plataforma.
---

# Dialectos y plataformas

## Cuándo usarla

Cuando cambie la sintaxis de shell, la detección de plataforma, los grupos de plataformas, la semántica de
rutas o el perfil de usuario. Para añadir un `CommandSpec` usa `catalog-command`.

## Antes de empezar

1. Lee [`AGENTS/architecture.md`](../../../AGENTS/architecture.md), [`docs/command-analysis.md`](../../../docs/command-analysis.md), [`docs/compatibility.md`](../../../docs/compatibility.md) y [`docs/invariants.md`](../../../docs/invariants.md).
2. Revisa `command-analysis/paths/platform-groups.ts` y `command-analysis/paths/profile.ts`.
3. No dupliques listas de plataformas ni peculiaridades del sistema fuera de esos módulos.

## Procedimiento

1. Implementa `ShellDialect` en `command-analysis/dialects/<id>.ts`:
   - `id` y `aliases`: nombre canónico y pistas de shell.
   - `platforms`: usa los grupos de `command-analysis/paths/platform-groups.ts`; no dupliques listas.
   - `pathsFor(platform)`: elige `POSIX_PATH_SEMANTICS`, `WIN32_PATH_SEMANTICS`, `WSL_PATH_SEMANTICS`,
     `CYGWIN_PATH_SEMANTICS` o `MSYS_PATH_SEMANTICS`. Es un fallback: la fuente de verdad de rutas, sufijos y
     directorios del usuario es `command-analysis/paths/profile.ts`.
   - `parse`: devuelve un AST; lo no verificable debe ser `unparsed`.
   - `segments`: separa comandos con la sintaxis del shell.
   - `support`: compatibilidad de 0 a 1 con el texto, la plataforma y la pista de shell.
   - `detect`: puede delegar en `support`.
2. Regístralo en `createDefaultAnalysisDependencies()`.
3. Añade los comandos en el directorio de dominio que corresponda y declara `platforms` y, si aplica,
   `dialects`.
4. Añade pruebas en `tests/dialects.test.ts`, `tests/compatibility.test.ts` y
   `tests/platform-profile.test.ts`: comandos válidos, rutas fuera del workspace, construcciones no
   verificables, ambigüedad, empates de `support`, sufijos y directorios del usuario.
5. Actualiza [`docs/compatibility.md`](../../../docs/compatibility.md) y [`docs/command-analysis.md`](../../../docs/command-analysis.md).

## Reglas

- Si no puedes interpretar una construcción, devuelve `unparsed`; el analizador la convertirá en `unknown`.
- No traduzcas un comando de otra plataforma como si fuera el mismo. Usa `platforms` o un id distinto.
- Las rutas se resuelven con la semántica de la plataforma, no con el sistema anfitrión.
- Un dialecto no decide sufijos ejecutables ni directorios del usuario: eso vive en `paths/profile.ts`.
- Un `CommandSpec` con `dialects` solo se resuelve en esos shells; el resto queda `unknown`.
- `support` no hace fuzzy matching de nombres de comando: un nombre desconocido sigue siendo `unknown`.
- Un empate o una puntuación baja no se desempata a favor del dialecto más permisivo.
