# Qué es OpenCode Telegram Bridge Guardian

Es un plugin que conecta OpenCode con Telegram para que puedas **supervisar y
decidir** desde el móvil sin leer un flujo infinito de mensajes.

## Qué hace

- Muestra un panel único con el estado de la ejecución.
- Envía una tarjeta cuando OpenCode pide permiso, con riesgo, motivo y botones.
- Permite aprobar una vez, aprobar siempre o rechazar.
- Avisa del inicio, el progreso, el cierre, los errores y las interrupciones.
- Mantiene separadas las sesiones y los workspaces.
- Puede analizar el comando con un LLM, pero **el LLM no autoriza por sí solo**.

## Qué no hace

- No es un sandbox.
- No ejecuta comandos por su cuenta.
- No sustituye la revisión humana en operaciones destructivas.
- No guarda un historial eterno de permisos.
- No controla tu cuenta de Telegram ni protege el token del bot: eso es tu
  responsabilidad.

## La idea en una frase

OpenCode trabaja; Telegram te avisa y te deja decidir; el motor determinista
decide qué es seguro y el LLM solo puede vetar o añadir riesgos.
