# Tests y verificación

## Estrategia

1. Ejecutar el test dirigido de la zona tocada.
2. Ejecutar `npm run check`.
3. Ejecutar `npm run check:tests`.
4. Ejecutar `npm test` una vez al final.
5. Ejecutar cobertura solo si el cambio afecta a lógica sensible o se pide expresamente.

## Matriz mínima para cambios de permisos

Cubrir, según el cambio:

- análisis local y capacidades;
- `precheckAutoApproval` y `evaluateAutoApproval`;
- clasificación de capacidades del LLM;
- informe de permisos;
- tarjeta y textos i18n;
- contención de rutas y secretos;
- patrones de «Siempre»;
- los tres modos: básico, medio y amplio.

## Prohibiciones

- No ejecutar la suite completa en paralelo con cobertura o empaquetado.
- No usar tests que dependan de red, Telegram real u OpenCode real.
- No escribir en los directorios configurados de informes o logs, en `dist/` ni en el workspace fuera de un
  directorio temporal.
- No silenciar errores con `|| true` ni comentar asserts.
- No aceptar un test intermitente; corregir la causa.

