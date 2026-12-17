---
name: Análisis en modo plan
description: Úsala al analizar el proyecto sin editar, revisar informes o logs, diagnosticar fallos o preparar un plan de cambio.
---

# Análisis en modo plan

1. Lee [`AGENTS.md`](../../../AGENTS.md), [`AGENTS/workflow.md`](../../../AGENTS/workflow.md) y el dueño del área en `AGENTS/`.
2. No edites archivos ni ejecutes comandos que modifiquen el workspace.
3. Revisa los informes y logs configurados por `GUARDIAN_PERMISSION_REPORT_DIR` y `GUARDIAN_LOG_DIR` según
   [`AGENTS/reports.md`](../../../AGENTS/reports.md), aunque la tarea no sea de permisos.
4. Usa un corte de análisis: no proceses informes que se estén escribiendo. Distingue error del proyecto,
   error externo o transitorio, configuración o best-effort esperado.
5. Contrasta hallazgos con código, tests y documentación. No vuelques comandos crudos, JSON ni secretos.
6. Propón un plan por fases con archivos afectados, riesgos y verificación concreta.
7. Si detectas un secreto sin redactar, no lo copies: avisa y recomienda rotarlo.
8. Incluye la sección de informes revisados, la alerta de seguridad si aplica y no borres nada.
