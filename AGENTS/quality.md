# Calidad de código

## Criterios generales

- TypeScript estricto. Evitar `any` nuevo; tipar las fronteras y los datos externos.
- Mantener la lógica de análisis y política en funciones puras, sin I/O.
- No añadir dependencias si la librería estándar de Node basta.
- No mezclar presentación, transporte y decisión.
- Validar datos externos antes de usarlos (eventos, callbacks, payloads, JSON).
- Manejar errores sin afirmar éxitos que OpenCode no haya confirmado.
- Mantener los límites y truncados existentes; no eliminar controles de tamaño.
- Respetar la redacción centralizada de secretos y el saneamiento de Unicode.
- Conservar el idioma de los comentarios y la documentación en español; identificadores en inglés.

### Registro de errores

- El único destino de errores del plugin es `shared/logger.ts`. No usar `console.*` fuera del fallback interno
  del logger.
- Todo `catch` operativo debe registrar el error o justificar en el código por qué es best-effort.
- Los errores inesperados se registran con `logger.error`, incluyendo el objeto `Error` para conservar el stack y
  el contexto disponible: `sessionID`, `requestID`, tipo de evento, `update_id` u operación.
- El contexto de log viaja con la solicitud. Las continuaciones reutilizan su fichero; una nueva ejecución abre
  uno nuevo.
- El nivel por defecto es `error`. Los avisos recuperables o cosméticos pueden quedarse en `warn`; si el agente
  necesita revisarlos, se sube el nivel de forma temporal.
- No se añaden manejadores globales de `uncaughtException` ni `unhandledRejection`; se cierran los límites
  asíncronos internos con `.catch`.

