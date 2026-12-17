---
name: Auditoría de permisos
description: Úsala al revisar informes de permisos y logs, simular los perfiles básico, medio y amplio, clasificar hallazgos o limpiar artefactos procesados.
---

# Auditoría de permisos

1. Lee [`AGENTS/reports.md`](../../../AGENTS/reports.md), [`AGENTS/security.md`](../../../AGENTS/security.md), [`docs/diagnostics.md`](../../../docs/diagnostics.md) y [`docs/environment.md`](../../../docs/environment.md).
2. Lista los `.json` y `.log` configurados con `GUARDIAN_PERMISSION_REPORT_DIR` y `GUARDIAN_LOG_DIR`; no
   leas directorios no configurados ni ficheros en escritura.
3. Valida JSON, `schemaVersion`, contadores, duplicados, hashes y redacción. No imprimas comandos crudos.
4. Revisa cada entrada y compara análisis local, LLM, precheck y resultado real.
5. Simula los tres perfiles y clasifica: coherente, divergencia, falso positivo, falso negativo, política mal
   aplicada o preset incoherente.
6. Revisa logs por mensaje, módulo, stack y contexto; clasifica cada error único.
7. Si hay una capacidad sensible o peligrosa aceptada, incluye la alerta de seguridad con `requestID` y sesión,
   clasificación, acción y si el informe se conserva.
8. Tras un build, solo borra archivos exactos que cumplan la limpieza de `AGENTS/reports.md`, con `npm run check`,
   `npm run check:tests` y `npm test` en verde. No uses globs ni borres artefactos nuevos.
