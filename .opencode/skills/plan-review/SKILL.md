---
name: Análisis en modo plan
description: Úsala al analizar el proyecto sin editar, revisar informes o logs, diagnosticar fallos, revisar documentación o preparar un plan de cambio.
---

# Análisis en modo plan

## Antes de empezar

1. Lee [`AGENTS.md`](../../../AGENTS.md), [`AGENTS/workflow.md`](../../../AGENTS/workflow.md), [`AGENTS/reports.md`](../../../AGENTS/reports.md) y el dueño del área en `AGENTS/`.
2. No edites archivos ni ejecutes comandos que modifiquen el workspace.

## Procedimiento

1. Revisa los informes y logs configurados por `GUARDIAN_PERMISSION_REPORT_DIR` y `GUARDIAN_LOG_DIR` aunque la
   tarea no sea de permisos.
2. Usa un corte de análisis: no proceses informes que se estén escribiendo.
3. Distingue error del proyecto, error externo o transitorio, configuración/entorno y best-effort esperado.
4. Contrasta hallazgos con código, tests y documentación; no vuelques comandos crudos, JSON ni secretos.
5. Propón un plan por fases con archivos afectados, riesgos y verificación concreta.
6. Si detectas un secreto sin redactar, no lo copies: avisa y recomienda rotarlo.
7. Incluye la sección de informes revisados, la alerta de seguridad si aplica y no borres nada.

## Reglas

- En modo plan no se edita, no se borra y no se ejecutan comandos que cambien el workspace.
- No se inventan datos ni se escriben rutas absolutas del equipo.
- La revisión de informes y logs no se omite aunque la tarea parezca no relacionada.
