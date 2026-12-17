# Referencia de comandos

Los comandos existen para resolver una operación concreta sin escribir IDs a mano cuando hay una alternativa
segura. La tabla indica qué entrada activa cada flujo y qué efecto tiene para el operador.

| Comando | Archivo | Cuándo se ejecuta | Efecto principal |
|---|---|---|---|
| `/help`, `/start`, `/ayuda` | `help.command.ts` | Llega el comando desde el chat autorizado | Envía la ayuda y la lista de comandos |
| `/config`, `/configuracion` | `config.command.ts` | Llega el comando | Configuración efectiva, sin secretos |
| `/new`, `/nueva` | `new-session.command.ts` | Llega el comando | Crea y selecciona una sesión |
| `/sessions` | `list-sessions.command.ts` | Llega `/sessions` | Lista sesiones del workspace actual con estado, `📂` y botones |
| `/use <id>` | `use-session.command.ts` | Llega `/use` con ID | Verifica y selecciona la sesión |
| Botones de `/sessions` | `callbacks/session-select-callback.ts` | Callback `sess:<sessionID>` | Verifica y selecciona la sesión |
| `/prompt`, `/p` | `send-prompt.command.ts` | Llega el comando con texto | Envía un prompt |
| Texto libre | `free-text-prompt.command.ts` | Chat privado sin comando | Envía un prompt |
| `/mode`, `/modo` | `switch-mode.command.ts` | Llega el comando | Consulta el modo actual y ofrece botones Plan/Build |
| Botones de modo | `callbacks/mode-callback.ts` | Callback `mode:plan\|build` | Cambia el modo si el árbol está inactivo |
| `/interrupt` | `interrupt-session.command.ts` | Llega `/interrupt` | Solicita interrumpir |
| `/pending` | `list-pending-permissions.command.ts` | Llega `/pending` | Bandeja accionable de permisos pendientes |
| `/approve`, `/always`, `/reject` | `permission-decision.command.ts` | Llega el comando con token | Envía una decisión |
| `/language`, `/lang`, `/idioma` | `language.command.ts` | Llega el comando | Cambia el idioma, lo persiste o vuelve al modo automático (`auto`) |
| Botones de idioma | `callbacks/language-callback.ts` | Callback `lang:es\|en` | Cambia y persiste el idioma |
| Botón del aviso de conexión | `callbacks/language-callback.ts` | Callback `langconn:es\|en` | Cambia el idioma y edita el aviso |
| `/autoaprobar`, `/autoaprobacion`, `/autoseguridad` | `auto-approval.command.ts` | Llega el comando | Gestiona la política de autoaprobación LLM; `amplio` activa el perfil de ejecución y red |
| `/audit` | `audit.command.ts` | Llega el comando | Sesiones activas; `/audit policy` para políticas |
| Botones de `/audit` | `callbacks/audit-callback.ts` | Callback `audit:<sesión>` | Resumen global y lista paginada de la última petición |
| Paginación de auditoría | `callbacks/audit-page-callback.ts` | Callback `auditp:<sesión>:<offset>` | Repinta la página de decisiones |
| Detalle de auditoría | `callbacks/audit-detail-callback.ts` | Callback `auditd:<id>` | Comando resumido, decisión local, LLM, motivos y hash |
| Botones de autoaprobación | `callbacks/auto-approval-callback.ts` | Callback `aa:on/on-medium/on-wide/off:<token>` | Activa un preset o desactiva la autoaprobación |
| Botones de permisos | `permission-callback.command.ts` | Llega el callback del botón | Envía una decisión |
| «Detalles» del permiso | `callbacks/permission-detail-callback.ts` | Callback `permdetail:<token>` | Resumen, análisis y botones de decisión o consulta |
| «Comando» del permiso | `callbacks/permission-detail-callback.ts` | Callback `permcmd:<token>:<índice>` | Única vista que muestra el comando; incluye botón de análisis LLM cuando está disponible |
| «Análisis local» del permiso | `callbacks/permission-detail-callback.ts` | Callback `permlocal:<token>:<índice>` | Riesgo, recomendación, capacidades y bloqueos |
| «Análisis LLM» del permiso | `callbacks/permission-detail-callback.ts` | Callback `permllm:<token>:<índice>` | Modelo, decisión, confianza, capacidades y motivo |
| Panel de la solicitud | `callbacks/dashboard-callback.ts` | Callback `dash:refresh\|pending\|details\|auto` | Refresca, abre bandeja, detalles o auditoría completa |
| Detalle de autoaprobación | `callbacks/dashboard-callback.ts` | Callback `aad:<id>` | Detalle de una entrada de auditoría |
| Interrumpir desde el panel | `callbacks/dashboard-callback.ts` | Callback `sessint:<sesión>` / `sessintok:<sesión>` | Pide confirmación y ejecuta la interrupción |
| `sí/no/siempre` | `direct-permission-decision.command.ts` | Hay exactamente un grupo pendiente | Envía una decisión |
| Botones de modelo | `callbacks/llm-callback.ts` | Callback `llm:<índice>` | Valida y selecciona el modelo |
| «Mostrar solicitud» | `callbacks/request-callback.ts` | Callback `request:<token>` | Envía el texto que originó la ejecución |
| «Comprobar estado» | `callbacks/run-status-callback.ts` | Callback `runstatus:<token>` | Envía el estado actual de la solicitud |
| «Mostrar resultado» | `callbacks/result-callback.ts` | Callback `result:<token>` | Envía el resultado final guardado |
| «Analizar solicitud» | `callbacks/analyze-callback.ts` | Callback `analyze:<token>` | Analiza el permiso con OpenCode Go |
| Comando desconocido | `unknown-command.command.ts` | Comando `/` no registrado | Responde con ayuda |

## Reglas de uso

- En privado, el texto libre se envía como prompt; en grupos se ignora y se usa `/prompt`.
- `sí`, `siempre` y `no` solo se aplican si hay exactamente un grupo pendiente.
- Un token caducado responde con un aviso; no se inventa la decisión.
- El comando completo solo se muestra en la vista explícita `🔎 Comando`.
- Los detalles de una solicitud ya decidida se conservan mientras dure la petición actual.
- El menú se publica al arrancar desde el manifiesto; no depende de una configuración antigua de BotFather.

## Modo y sesiones

- `/mode` usa `ctx.session.switchAgent` y solo permite `plan` y `build`.
- Si la sesión o cualquier subagente tiene ejecución, shell, entrada en cola, permiso o formulario pendiente, el
  cambio de modo se rechaza.
- `/sessions` muestra solo sesiones raíz del workspace actual, con estado, workspace y botones.
- `/use` verifica el ID antes de seleccionar una sesión.

## Historial y auditoría

- `/audit` muestra las sesiones activas con un botón por sesión. Al elegir una, devuelve un resumen global de su
  última petición y una lista compacta paginada de decisiones (9 por página) con un botón por decisión.
- Cada detalle muestra comando resumido, decisión local, decisión del LLM, motivos, capacidades y hash.
- `/audit policy` muestra los cambios de política de autoaprobación.
- El panel muestra contadores de decisiones manuales, automáticas y rechazadas por sesión, y botones para la
  solicitud original y la auditoría.
- La auditoría guarda riesgo, decisión local, LLM, motivo, capacidades y hash; nunca el comando completo.
- Al iniciar una nueva petición se limpia el historial visible de esa sesión: auditoría de solicitud,
  decisiones, botones de solicitud/resultado y snapshots de permisos decididos.
- Al parar el plugin se limpia todo el historial en memoria; no se persiste en disco.
- Los permisos y formularios que siguen pendientes no se borran al iniciar una petición.

## Formularios, progreso y cierre

- OpenCode puede pedir datos con formularios. El plugin notifica la interacción, publica opciones y permite
  responder por Telegram cuando el campo es seguro.
- Los campos externos, tipos desconocidos o eventos sin `sessionID`/ID verificable se derivan a OpenCode; no se
  simulan respuestas.
- Si la pregunta bloquea el cierre y ya existe texto del asistente, se publica antes un aviso «📄 Resultado
  disponible» con el botón «Mostrar resultado»; la solicitud sigue abierta.
- El panel incluye «📝 Mostrar solicitud» y «🛡️ Auditoría». Si el panel está desactivado, el aviso de inicio
  conserva «📝 Mostrar solicitud» y «⏳ Comprobar estado».
- El progreso se envía solo cuando hay texto intermedio y el operador lo ha activado.
- El cierre se emite una vez por árbol: espera a la raíz, subagentes, shells, entradas en cola, permisos y
  formularios.
- `session.idle` y `session.status` no se tratan como éxito. La señal de éxito es
  `session.execution.succeeded`, con ventana de quietud y watchdog.
- El mensaje de cierre incluye «📄 Mostrar resultado» para recuperar la respuesta final.
- Un nuevo paso o actividad reinicia la ventana; error e interrupción tienen su propio estado.

## Seguridad visible

- Solo el chat autorizado y la allowlist pueden operar; los eventos de otro workspace se ignoran.
- Todo mensaje pasa por redacción de secretos y saneamiento de controles bidi/zero-width.
- Las tarjetas muestran campos seguros truncados; el JSON crudo del input no se envía.
- El comando completo solo se muestra en `🔎 Comando`.
- Los snapshots de permisos decididos viven en memoria durante la petición actual.
- El análisis con OpenCode Go es opcional y no recibe credenciales.
- Los procesos auxiliares no heredan secretos del proceso principal.
