# Privacidad

OpenCode Telegram Bridge Guardian es un plugin autoalojado. **El mantenedor del proyecto no recibe ni trata
los datos de las instalaciones.** Quien instala, configura y opera el plugin es el responsable de los datos
que decide enviar a Telegram, a OpenCode Go o a los logs locales.

## Qué procesa el plugin

- Variables de entorno del proceso de OpenCode: token del bot, chat autorizado, allowlist, rutas seguras,
  directorios de logs e informes y credenciales opcionales de OpenCode Go.
- Eventos de sesión de OpenCode: inicio, progreso, cierre, error, interrupción, cambios de modelo o agente,
  subagentes, shells, formularios y solicitudes de permiso.
- Contenido necesario para las tarjetas: intención, comando, rutas, recursos, capacidades, riesgo,
  recomendación local y decisión del LLM.
- Texto de la solicitud del usuario y, si se activa, el turno anterior del plan, siempre redactados.
- Errores internos y metadatos de diagnóstico.

## A dónde se envía

- **Telegram:** al chat autorizado, mediante la Bot API. El operador configura el bot y el chat.
- **OpenCode Go:** solo si el operador define la clave y activa el análisis o la autoaprobación. Se envían
  el comando redactado, la solicitud redactada, las capacidades y el contexto acotado.
- **Servicio local de OpenCode:** solo en loopback, para consultar formularios, sesiones y estado.
- **Logs e informes locales:** solo si el operador define `GUARDIAN_LOG_DIR` o
  `GUARDIAN_PERMISSION_REPORT_DIR`. Son opcionales, se escriben con permisos restrictivos y se redactan. Si el
  operador los adjunta a un issue, la revisión y el saneamiento previo son responsabilidad suya.

## Redacción y conservación

- Los secretos se redactan antes de enviar mensajes, escribir logs o generar informes.
- Las tarjetas muestran campos seguros truncados; el JSON crudo del input no se envía.
- El comando completo solo aparece en la vista explícita `🔎 Comando`.
- Los snapshots de permisos decididos viven en memoria y se descartan al iniciar otra petición o al parar el
  plugin.
- Los logs y los informes son artefactos locales del operador. Su conservación, rotación y borrado dependen
  de él.
- El proyecto no incluye telemetría, analítica ni envío de datos al mantenedor.

## Terceros

- **Telegram** aplica sus propias políticas y conserva los mensajes según su configuración.
- **OpenCode Go** aplica las condiciones del servicio configurado por el operador.
- **OpenCode** y **Node.js** se ejecutan en el equipo del operador; el plugin no los redistribuye.

## Responsabilidad del operador

- No envíes por Telegram datos clínicos, personales o secretos que no deban salir del equipo.
- Protege el token del bot, el chat autorizado, la allowlist y las credenciales de OpenCode Go.
- Revisa los permisos que concede y mantén la autoaprobación desactivada salvo que aceptes el riesgo.
- Protege y rota los logs y los informes si los activas.
- Si sospechas que un secreto ha salido del equipo, rota la credencial correspondiente.

## Contacto

Para asuntos de privacidad del proyecto, usa el canal indicado en [SECURITY.md](SECURITY.md). Para los datos
de una instalación concreta, contacta con el responsable que la opera.

## Descargo

El software se distribuye **tal cual**, sin garantía, conforme a GPL-3.0-or-later. En la medida permitida por
la ley, el mantenedor no asume responsabilidad por el tratamiento que haga cada operador.
