---
name: Revisión de seguridad
description: Úsala al tocar permisos, autoaprobación, secretos, redacción, rutas, tarjetas, configuración o dependencias.
---

# Revisión de seguridad

1. Lee [`AGENTS/security.md`](../../../AGENTS/security.md), [`docs/invariants.md`](../../../docs/invariants.md), [`SECURITY.md`](../../../SECURITY.md) y los documentos del área.
2. Comprueba que el análisis local manda, que el LLM solo es consultivo y que un `deny` local no se autoaprueba.
3. Verifica que `unknown`, `outside.workspace`, `secrets.read`, `proc.privileged`, `disk.destroy`,
   `system.power`, `pkg.publish` y `git.write` no se autoaprueban salvo la excepción acotada de `unknown`.
4. Revisa redacción, escape HTML, límite de `callback_data`, aislamiento de workspace y exposición de datos.
5. No copies ni ejecutes secretos; no amplíes presets ni confianza para evitar solicitudes de permiso.
6. Añade tests de regresión y actualiza la matriz mínima de permisos.
7. Actualiza [`docs/invariants.md`](../../../docs/invariants.md), [`SECURITY.md`](../../../SECURITY.md) y el documento del área si cambia una garantía.
