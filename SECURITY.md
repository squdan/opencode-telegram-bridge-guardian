# Política de seguridad

OpenCode Telegram Bridge Guardian es un plugin de código abierto mantenido en tiempo libre. Se distribuye
**tal cual**, sin garantía de ningún tipo, conforme a la licencia **GPL-3.0-or-later** ([LICENSE](LICENSE)).

El mantenedor no se compromete a plazos de respuesta ni a publicar parches. En la medida permitida por la ley,
no asume responsabilidad por daños derivados del uso, la configuración o el despliegue. Cada operador es
responsable de su bot, de sus credenciales y de las sesiones de OpenCode a las que da acceso. El proyecto no
tiene telemetría propia; los flujos de datos se describen en [PRIVACY.md](PRIVACY.md). Para soporte, consulta
[SUPPORT.md](SUPPORT.md).

## Qué protege el proyecto

- **Identidad:** solo el chat autorizado y la allowlist pueden enviar comandos o pulsar botones.
- **Aislamiento:** los eventos y sesiones de otro workspace se ignoran.
- **Permisos:** cada decisión se correlaciona con `sessionID` y `requestID`; un resultado parcial no se presenta
  como completo.
- **Autorización:** la autoaprobación exige política determinista de capacidades, comando completo, hash
  coincidente y confianza suficiente. El LLM solo puede vetar o añadir capacidades. La única excepción es
  `unknown` en el perfil amplio: exige confianza ≥ 0,85, ausencia de otras capacidades vetadas y evaluación
  estricta de lo que añada el LLM. Reduce la garantía fail-closed, por eso queda acotada y marcada en el informe.
- **Secretos:** todo mensaje pasa por redacción; las tarjetas muestran campos seguros truncados y nunca el JSON
  crudo del input. El comando completo solo aparece en la vista explícita `🔎 Comando`.
- **Configuración:** `/config` muestra valores efectivos y presencia de credenciales, nunca el token, el chat ID
  ni claves.
- **Historial:** los snapshots de permisos decididos viven solo en memoria, no se persisten y se borran al
  iniciar otra petición o al parar el plugin.
- **Transporte:** reintentos con backoff, tratamiento de `429` y HTTP 409, y fallback de HTML a texto plano.
- **Procesos auxiliares:** no heredan el token del bot, la clave del LLM ni la contraseña del servicio local.

## Qué no protege

- No es un sandbox. La autoaprobación de riesgo medio puede ejecutar código del workspace, scripts de instalación
  y binarios del proyecto.
- No impide que la cuenta de Telegram autorizada haga un uso indebido.
- No garantiza que un comando sea seguro solo porque el motor no lo deniegue.
- No persiste un historial eterno ni promete recuperar decisiones después de un reinicio.
- No evita que el contenido de una sesión salga por Telegram si el operador lo autoriza.
- No sustituye la revisión humana en operaciones destructivas.

## Modelo de amenazas

El plugin se ejecuta dentro del proceso servidor de OpenCode y puede:

- Leer el token del bot desde el entorno.
- Enviar a Telegram contenido de sesiones, comandos, rutas y errores.
- Incluir en las tarjetas campos seguros truncados (`command`, `path`, `url`, `pattern`, etc.).
- Aprobar, rechazar o reenviar solicitudes de permiso.
- Enviar prompts e interrumpir sesiones si el operador habilita el chat bidireccional.
- Autoaprobar permisos con OpenCode Go **solo si** el usuario los activa explícitamente con el botón `✅ Activar`,
  el botón `🟡 Activar: permitir riesgo medio` o `/autoaprobar on [categorías]`. La opción está desactivada por
  defecto en cada arranque y al cambiar de modelo LLM.
- Mostrar una recomendación local determinista. Es informativa y no concede permisos por sí sola.
- Enviar al LLM la solicitud original y el turno anterior redactados como contexto no confiable. No pueden rebajar
  reglas ni ampliar capacidades.
- Analizar heredocs, shells y wrappers con un AST real. Una región no interpretada se convierte en `unknown`.
- Ignorar eventos y sesiones de otros workspaces atendidos por el mismo servidor OpenCode.

Quien controle la cuenta de Telegram autorizada o el token del bot puede controlar el agente en la medida en que
el plugin lo permita. Protege ambos como credenciales de administración.

## Versiones soportadas

| Versión | OpenCode objetivo | Soporte |
|---|---|---|
| 1.x | 2.3.0+ (API V2; validado con 2.4.3) | Según disponibilidad |

## Cómo reportar una vulnerabilidad

**No abras un issue público.** Usa el canal privado de GitHub:

1. Entra en la pestaña **Security** del repositorio.
2. Pulsa **Report a vulnerability**.
3. Describe el problema en el aviso privado.

Incluye, si es posible: versión del plugin y de OpenCode, sistema operativo y WSL, pasos de reproducción,
impacto, prueba de concepto y logs **sin token, IDs de chat, contenido de sesiones ni datos personales**.

Para recoger logs e informes de forma controlada:

1. Activa `GUARDIAN_LOG_DIR` y `GUARDIAN_PERMISSION_REPORT_DIR` en directorios separados y fuera del
   repositorio.
2. Sube `GUARDIAN_LOG_LEVEL` a `warn` o `debug` solo durante la reproducción.
3. Adjunta solo los ficheros necesarios y revisa antes rutas, títulos, comandos y secretos.
4. No adjuntes `.env`, `telegram.env`, `service.json` ni credenciales. El procedimiento está en
   [docs/diagnostics.md](docs/diagnostics.md).

Si el canal de GitHub no está disponible, abre una incidencia pública sin detalles sensibles y se indicará un
canal alternativo.

## Alcance

Se consideran relevantes, entre otros:

- Autenticación de remitentes, chats, callback queries y allowlist.
- Manejo y fuga del token del bot.
- Autoaprobación de permisos, evasión del motor de patrones e inyección de prompts en el LLM.
- Inyección de prompts desde Telegram o desde contenido leído por el agente.
- Rutas sensibles, traversal, symlinks y carreras TOCTOU.
- Envío de secretos a Telegram o a los logs.
- Doble consumidor de `getUpdates`, webhooks y conflictos 409.
- Dependencias y cadena de suministro.

Quedan fuera de alcance: acceso físico, sistemas comprometidos, ingeniería social, denegación de servicio
puramente local y configuraciones inseguras documentadas como responsabilidad del operador.

## Buenas prácticas para el operador

- Guarda `telegram.env` con permisos `600` y no lo subas a Git.
- El control remoto (`TELEGRAM_ENABLE_TWO_WAY_CHAT`) está desactivado por defecto. Actívalo solo si aceptas que
  la cuenta de Telegram pueda enviar prompts y decisiones de permisos.
- Activa 2FA en Telegram y revisa las sesiones abiertas de tu cuenta.
- Usa un bot dedicado y un único consumidor de `getUpdates`.
- Mantén la autoaprobación LLM desactivada salvo que aceptes el riesgo. No la actives en workspaces escribibles
  por terceros ni con secretos en el entorno.
- Usa `GUARDIAN_SAFE_PATHS` solo con rutas absolutas que controles. Una ruta segura no es un sandbox. Se admite
  `*` final como base recursiva; no uses `/home/*`, `/tmp/*` ni rutas UNC amplias. En WSL usa rutas Linux nativas.
- Activa solo las categorías necesarias (`/autoaprobar on read`, `read,edit`, etc.). El modo de riesgo medio es
  opt-in y no elimina la revisión de la tarjeta. `install` ejecuta scripts de ciclo de vida y `runtime` ejecuta
  código del workspace: trátalos como código de confianza.
- Revisa `/audit` para comprobar las decisiones de la última petición de una sesión. Se vacía cuando esa misma
  sesión inicia otra; los cambios de política están en `/audit policy`.
- Si activas `GUARDIAN_LOG_DIR` o `GUARDIAN_PERMISSION_REPORT_DIR`, protege los directorios: el plugin aplica
  redacción y escribe con permisos `0600`, pero siguen siendo datos sensibles que conviene rotar y no
  compartir. Sepáralos del repositorio y revisa los ficheros antes de adjuntarlos a un issue.
- Mantén `~/.local/state/opencode/service.json` con permisos `600`: contiene la contraseña Basic del servicio
  local.
- La recomendación por patrones es una ayuda, no una garantía. Revisa el comando antes de aprobar.
- En grupos, exige allowlist y usa `/prompt`; el plugin ignora el texto libre.
- Revisa los patrones que OpenCode propone guardar antes de elegir «Siempre». Si están redactados, truncados u
  ocultos, consulta los originales en OpenCode.
- El plugin solo usa el servicio local de formularios si su URL es loopback (`127.0.0.1`, `localhost` o `::1`);
  no configures `OPENCODE_SERVER_URL` apuntando a otro host con la contraseña del servidor local.
- Si un permiso queda como «resultado incierto» por un timeout, comprueba el estado real en OpenCode antes de
  actuar.
- No envíes por Telegram datos clínicos, personales o secretos que no deban salir del equipo.
- Revisa los logs de OpenCode y rota el token si sospechas exposición.
