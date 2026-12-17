---
name: Revisión de seguridad
description: Úsala al tocar permisos, autoaprobación, secretos, redacción, rutas, tarjetas, configuración, callback_data o dependencias.
---

# Revisión de seguridad

## Antes de empezar

1. Lee [`AGENTS/security.md`](../../../AGENTS/security.md), [`docs/invariants.md`](../../../docs/invariants.md), [`SECURITY.md`](../../../SECURITY.md) y los documentos del área.
2. Revisa qué pruebas cubren identidad, redacción, permisos y presentación.

## Procedimiento

1. Comprueba que el análisis local manda, que el LLM solo es consultivo y que un `deny` local no se
   autoaprueba.
2. Verifica que `unknown`, `outside.workspace`, `secrets.read`, `proc.privileged`, `disk.destroy`,
   `system.power`, `pkg.publish` y `git.write` no se autoaprueban salvo la excepción acotada de `unknown` del
   perfil amplio.
3. Revisa redacción, escape HTML, límite de `callback_data`, aislamiento de workspace y exposición de datos.
4. Comprueba la matriz mínima de permisos: análisis local, `precheckAutoApproval`, `evaluateAutoApproval`,
   clasificación de capacidades del LLM, informe, tarjeta, i18n, rutas y secretos.
5. Revisa que un veto del LLM no produzca denegación automática y que un bloqueo de política sea `blocked` o
   manual, no `failed`.
6. No copies ni ejecutes secretos; usa fixtures sintéticos. No amplíes presets ni confianza para evitar
   solicitudes de permiso.
7. Añade tests de regresión y actualiza [`docs/invariants.md`](../../../docs/invariants.md), [`SECURITY.md`](../../../SECURITY.md) y el documento del área si cambia una garantía.

## Reglas

- Fail-closed siempre; ninguna ruta dudosa o región no interpretada se convierte en `allow`.
- Nunca se exponen tokens, claves, `telegram.env`, `service.json` ni el input crudo de una herramienta.
- No se debilitan tests ni comprobaciones para que pase un caso.
