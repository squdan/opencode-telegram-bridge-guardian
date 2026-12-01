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

- En grupos solo se aceptan comandos; el texto libre se ignora.
- `sí`, `siempre` y `no` solo se aplican si hay exactamente un grupo pendiente.
- Un token caducado responde con un aviso; no se inventa la decisión.
- El comando completo solo se muestra en la vista explícita `🔎 Comando`.
- Los detalles de una solicitud ya decidida se conservan mientras dure la petición actual.
