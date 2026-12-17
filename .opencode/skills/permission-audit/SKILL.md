---
name: Auditoría de permisos
description: Úsala al revisar informes de permisos y logs, validar su estructura, simular los perfiles básico, medio y amplio, clasificar hallazgos o limpiar artefactos procesados.
---

# Auditoría de permisos

## Antes de empezar

1. Lee [`AGENTS/reports.md`](../../../AGENTS/reports.md), [`AGENTS/security.md`](../../../AGENTS/security.md), [`docs/diagnostics.md`](../../../docs/diagnostics.md) y [`docs/environment.md`](../../../docs/environment.md).

## Procedimiento

1. Lista los `.json` y `.log` configurados con `GUARDIAN_PERMISSION_REPORT_DIR` y `GUARDIAN_LOG_DIR`; no leas
   directorios no configurados ni ficheros en escritura.
2. Valida JSON, `schemaVersion`, contadores, duplicados, hashes y redacción. No imprimas comandos crudos.
3. Revisa cada entrada: acción, intención, `cwd`, rutas, análisis local, LLM, precheck, política y resultado.
4. Compara local y LLM; clasifica coherencia, divergencia, falso positivo, falso negativo, política mal aplicada
   o preset incoherente.
5. Simula los tres perfiles y comprueba `allowMediumRisk`, `allowHighRisk`, `allowInlineExecution`, hash,
   confianza y capacidades prohibidas.
6. Revisa logs por mensaje, módulo, stack y contexto; agrupa errores repetidos y clasifica cada error único.
7. Si hay una capacidad sensible o peligrosa aceptada, incluye la alerta de seguridad con `requestID` y sesión,
   clasificación, acción y si el informe se conserva.
8. Tras un build, solo borra archivos exactos que cumplan la limpieza de `AGENTS/reports.md`, con
   `npm run check`, `npm run check:tests` y `npm test` en verde. No uses globs ni borres artefactos nuevos.

## Reglas

- No se reproduce ninguna entrada cruda, comando completo, secreto o ruta absoluta.
- Los informes y logs no se versionan; `.tmp` y ficheros en curso no se borran.
- El borrado se hace con el nombre exacto y verificando permisos, contenido y `mtime`.
