# Variables de entorno

Esta es la referencia canónica de configuración del plugin. `README.md` resume lo imprescindible; este
documento explica cada variable, su valor por defecto y cuándo tocarla. `/config` muestra el valor efectivo
del proceso sin imprimir secretos.

## Funcionalidades clave

| Funcionalidad | Qué aporta | Variables relacionadas |
|---|---|---|
| Seguimiento desde Telegram | Panel por solicitud, avisos de inicio, progreso, cierre, error, interrupción, permisos y formularios | `TELEGRAM_ENABLE_TWO_WAY_CHAT`, `TELEGRAM_DASHBOARD_*`, `GUARDIAN_NOTIFY_ON_*` |
| Análisis local de comandos | AST real, capacidades, riesgo y recomendación determinista antes de cualquier LLM | `GUARDIAN_SAFE_PATHS`, `GUARDIAN_TOOLCHAIN_PATHS`, `GUARDIAN_ENFORCE_WORKSPACE_ISOLATION` |
| Autoaprobación con OpenCode Go | Evaluación LLM consultiva y autoaprobación limitada por política, hash y confianza | `OPENCODE_API_KEY`, `OPENCODE_MODEL`, `OPENCODE_LLM_*`, `GUARDIAN_WIDE_UNKNOWN_MIN_CONFIDENCE_PERCENT` |

La autoaprobación no se activa con variables de entorno. Se activa y configura desde Telegram con los botones
`✅ Activar`, `🟡 Activar: permitir riesgo medio` y `🟠 Activar: permitir ejecución y red`, o con
`/autoaprobar on [categorías]` / `/autoaprobar amplio`. Las variables de OpenCode Go solo habilitan el modelo
que evalúa las solicitudes.

## Niveles de configuración

| Nivel | Para quién | Variables |
|---|---|---|
| 1. Imprescindibles | Todas las instalaciones | `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID`, `TELEGRAM_ALLOWED_USER_IDS` |
| 2. Recomendadas | Casi todos los operadores | `TELEGRAM_ENABLE_TWO_WAY_CHAT`, `GUARDIAN_LOCALE`, `GUARDIAN_TIMEZONE`, `TELEGRAM_DASHBOARD_*`, `GUARDIAN_LOG_DIR`, `GUARDIAN_LOG_LEVEL`, `GUARDIAN_PERMISSION_REPORT_DIR`, `OPENCODE_API_KEY`, `OPENCODE_MODEL` |
| 3. Ajustes de uso | Cambiar ruido, panel o sesiones | `GUARDIAN_NOTIFY_ON_*`, `GUARDIAN_INCLUDE_PROGRESS_TEXT`, `TELEGRAM_MAX_MESSAGE_AGE_SECONDS`, `GUARDIAN_PENDING_REMINDER_MS`, `GUARDIAN_MAX_LISTED_SESSIONS`, `GUARDIAN_MAX_SESSION_LIST_PAGES` |
| 4. Permisos y seguridad | Operadores con requisitos concretos | `GUARDIAN_ENFORCE_WORKSPACE_ISOLATION`, `GUARDIAN_SAFE_PATHS`, `GUARDIAN_TOOLCHAIN_PATHS`, `GUARDIAN_WIDE_UNKNOWN_MIN_CONFIDENCE_PERCENT`, límites de permisos |
| 5. OpenCode Go | Análisis LLM y autoaprobación | `OPENCODE_*` |
| 6. Avanzadas | Redes lentas, muchas sesiones o diagnóstico | timeouts, reintentos, reconciliación, formularios y locks |
| 7. Internas | Mantenimiento | constantes del código, `TELEGRAM_STATUS_ONLY` |

## 1. Imprescindibles

| Variable | Efecto | Predeterminado |
|---|---|---:|
| `TELEGRAM_BOT_TOKEN` | Token entregado por BotFather. Es una credencial de administración | vacío |
| `TELEGRAM_CHAT_ID` | Chat de destino y origen autorizado | vacío |
| `TELEGRAM_ALLOWED_USER_IDS` | IDs autorizados separados por comas | vacío |

Sin estas tres variables el plugin no puede operar. En grupos la allowlist es obligatoria.

## 2. Recomendadas para casi todos

| Variable | Efecto | Predeterminado |
|---|---|---:|
| `TELEGRAM_ENABLE_TWO_WAY_CHAT` | Activa el polling y los comandos entrantes. Desactivado por defecto: actívalo solo si aceptas control remoto | `false` |
| `GUARDIAN_LOCALE` | Fuerza `es` o `en` y desactiva la detección automática del cliente de Telegram | `en` |
| `GUARDIAN_TIMEZONE` | Zona horaria de las fechas; vacío usa la del sistema | vacío |
| `TELEGRAM_DASHBOARD_ENABLED` | Publica un panel por solicitud de cada sesión raíz | `true` |
| `TELEGRAM_DASHBOARD_PIN` | Fija el panel de la solicitud actual si el bot puede | `true` |
| `GUARDIAN_LOG_DIR` | Directorio del registro de aplicación. Vacío = sin registro en fichero | vacío |
| `GUARDIAN_LOG_LEVEL` | Nivel de log: `debug`, `info`, `warn` o `error` | `error` |
| `GUARDIAN_PERMISSION_REPORT_DIR` | Directorio del informe JSON por run con solicitudes de permiso. Vacío = desactivado | vacío |
| `OPENCODE_API_KEY` | Token de OpenCode Go. Vacío desactiva el análisis y la autoaprobación | vacío |
| `OPENCODE_MODEL` | Código (`id`) del modelo de análisis. Vacío pide elegirlo por Telegram | vacío |

`GUARDIAN_LOG_DIR` y `GUARDIAN_PERMISSION_REPORT_DIR` son la vía recomendada para adjuntar información a un
issue. Usa directorios separados, fuera del repositorio, y revisa los ficheros antes de compartirlos. El
procedimiento está en [diagnostics.md](diagnostics.md).

La autoaprobación con OpenCode Go necesita `OPENCODE_API_KEY` y un modelo validado. El modelo se elige por
Telegram si `OPENCODE_MODEL` está vacío. El resto de variables de contexto (`OPENCODE_LLM_*`) son opcionales.

## 3. Ajustes de uso

### Avisos

`true` activa y `false` desactiva.

| Variable | Efecto | Predeterminado |
|---|---|---:|
| `GUARDIAN_NOTIFY_ON_CONNECT` | Aviso de conexión | `true` |
| `GUARDIAN_NOTIFY_ON_START` | Inicio de cada solicitud. La sesión raíz lo omite si el panel está activo | `true` |
| `GUARDIAN_NOTIFY_ON_SUBAGENT_START` | Inicio de subagentes y sus metadatos | `false` |
| `GUARDIAN_NOTIFY_ON_PROGRESS` | Bloques de progreso | `false` |
| `GUARDIAN_INCLUDE_PROGRESS_TEXT` | Incluye el texto de los bloques de progreso | `true` |
| `GUARDIAN_NOTIFY_ON_SUCCESS` | Solicitud completada | `true` |
| `GUARDIAN_NOTIFY_ON_ERROR` | Error final | `true` |
| `GUARDIAN_NOTIFY_ON_INTERRUPT` | Ejecución interrumpida | `true` |
| `GUARDIAN_NOTIFY_ON_PERMISSIONS` | Solicitudes de permiso | `true` |
| `GUARDIAN_NOTIFY_ON_INTERACTIONS` | Formularios y preguntas | `true` |
| `GUARDIAN_NOTIFY_ON_MODEL_CHANGE` | Cambios de modelo | `true` |
| `GUARDIAN_NOTIFY_ON_AGENT_CHANGE` | Cambios de modo/agente (`plan`/`build`) | `true` |
| `GUARDIAN_NOTIFY_ON_AUTO_APPROVE` | Avisos de permisos autoaprobados. Se contabilizan siempre; este flag solo controla el mensaje | `false` |
| `GUARDIAN_NOTIFY_ON_RECOVERABLE_ERRORS` | Errores recuperables, reintentos y compactaciones | `true` |
| `GUARDIAN_NOTIFY_ON_TOOL_FAILURES` | Fallos de herramienta (`edit`, `bash`, etc.) | `false` |
| `GUARDIAN_NOTIFY_ON_SHELL_ACTIVITY` | Inicio y fin de procesos shell | `false` |
| `GUARDIAN_NOTIFY_ON_METADATA_WARNINGS` | Metadatos incompletos de modelo o agente | `true` |
| `GUARDIAN_NOTIFY_ON_INTERNAL_ERRORS` | Errores internos del plugin y del stream | `true` |

### Panel, mensajes y sesiones

| Variable | Efecto | Predeterminado |
|---|---|---:|
| `TELEGRAM_DASHBOARD_UPDATE_MS` | Throttling de edición del panel (1000–60000) | `3000` |
| `TELEGRAM_DASHBOARD_MAX_PINNED` | Máximo de paneles fijados simultáneamente (1–100) | `10` |
| `TELEGRAM_DASHBOARD_HISTORY_LIMIT` | Paneles conservados en el registro persistido (5–500) | `50` |
| `GUARDIAN_PENDING_REMINDER_MS` | Recordatorio único para permisos que esperan demasiado (60000–86400000) | `600000` |
| `TELEGRAM_MAX_MESSAGE_AGE_SECONDS` | Descarta mensajes más antiguos que este valor; `0` desactiva el filtro (0–900) | `120` |
| `GUARDIAN_MAX_LISTED_SESSIONS` | Sesiones mostradas por `/sessions` (1–20) | `5` |
| `GUARDIAN_MAX_SESSION_LIST_PAGES` | Páginas que `/sessions` recorre para ordenar (1–100) | `10` |

## 4. Permisos y seguridad

Estas variables cambian el alcance del análisis. Tócalas solo si entiendes la consecuencia.

| Variable | Efecto | Predeterminado |
|---|---|---:|
| `GUARDIAN_CHANNEL` | Canal activo. Un valor no implementado impide el arranque | `telegram` |
| `GUARDIAN_RUNTIME` | Runtime activo. Un valor no implementado impide el arranque | `opencode` |
| `GUARDIAN_ENFORCE_WORKSPACE_ISOLATION` | Ignora sesiones de otros workspaces del mismo servidor | `true` |
| `GUARDIAN_SAFE_PATHS` | Directorios absolutos adicionales que cuentan como workspace para permisos, separados por comas. Admite `*` final y rutas `C:\...` en WSL | vacío |
| `GUARDIAN_TOOLCHAIN_PATHS` | Directorios de binarios de confianza. Autorizan `PATH` y ejecutables, no el acceso a datos | vacío |
| `GUARDIAN_WIDE_UNKNOWN_MIN_CONFIDENCE_PERCENT` | Confianza mínima del LLM para autoaprobar `unknown` en el perfil amplio (80–100). Acepta `85`, `85%` o `0.85` | `85` |

Advertencias:

- `GUARDIAN_SAFE_PATHS` no es un sandbox. No uses `/`, `/home/*`, `/tmp/*`, `C:\` ni rutas UNC amplias.
- `GUARDIAN_TOOLCHAIN_PATHS` debe apuntar solo a directorios de binarios que controlas.
- Un `PATH` no declarado genera `env.path` y queda fuera de la autoaprobación.
- `secrets.read`, `outside.workspace`, `proc.privileged`, `disk.destroy`, `system.power` y `pkg.publish` no se
  autoaprueban nunca.
- `unknown` solo se autoaprueba en el perfil amplio con la excepción acotada: confianza suficiente, hash
  correcto, comando completo y ninguna capacidad peligrosa añadida.

### Límites de permisos

| Variable | Efecto | Predeterminado |
|---|---|---:|
| `GUARDIAN_PERMISSION_GROUP_WINDOW_MS` | Ventana para agrupar permisos del mismo origen (250–5000) | `1500` |
| `GUARDIAN_PERMISSION_SEND_MAX_ATTEMPTS` | Intentos máximos de entrega de una tarjeta (1–20) | `5` |
| `GUARDIAN_PERMISSION_TIMEOUT_MS` | Timeout de `permission.get` y `permission.reply` (1000–60000) | `10000` |
| `GUARDIAN_TOOL_INPUT_MAX_CHARS` | Tamaño máximo del input conservado (1000–200000) | `32000` |
| `GUARDIAN_TOOL_INPUT_FIELD_MAX_CHARS` | Tamaño máximo por campo seguro (1000–200000) | `32000` |
| `GUARDIAN_PERMISSION_DETAIL_MAX_CHARS` | Barrera máxima del detalle de una tarjeta (2000–200000) | `32000` |
| `GUARDIAN_PERMISSION_SAVE_PATTERN_MAX_CHARS` | Tamaño máximo de un patrón de «Siempre» (100–10000) | `1000` |
| `GUARDIAN_PERMISSION_SAVE_PATTERNS_MAX` | Número máximo de patrones mostrados (1–500) | `100` |
| `GUARDIAN_PERMISSION_SAVE_PATTERNS_TOTAL_MAX_CHARS` | Tamaño máximo del conjunto de patrones (1000–200000) | `32000` |

No subas estos límites para «ver más»: aumentan la cantidad de datos que pueden acabar en una tarjeta o en un
informe. No los bajes sin comprobar que el detalle sigue siendo útil.

## 5. OpenCode Go

`OPENCODE_API_KEY` activa el cliente. `OPENCODE_MODEL` fija el modelo; si está vacío, el plugin pide elegirlo
por Telegram. La autoaprobación sigue desactivada hasta que el operador la activa desde el chat.

### Contexto del análisis

| Variable | Efecto | Predeterminado |
|---|---|---:|
| `OPENCODE_LLM_INCLUDE_USER_REQUEST` | Incluye la solicitud original de la sesión como contexto no confiable | `true` |
| `OPENCODE_LLM_USER_REQUEST_MAX_CHARS` | `0` = sin truncar; un valor positivo trunca conservando inicio y final (0–200000) | `0` |
| `OPENCODE_LLM_INCLUDE_PREVIOUS_TURN` | Incluye el turno anterior tras un cambio `plan→build` | `true` |
| `OPENCODE_LLM_PREVIOUS_TURN_MAX_CHARS` | `0` = sin truncar; trunca el turno anterior (0–200000) | `12000` |
| `OPENCODE_LLM_CONTEXT_MAX_CHARS` | Tope conjunto para solicitud actual y turno anterior; `0` = sin tope global (0–200000) | `24000` |

### Cliente e infraestructura

| Variable | Efecto | Predeterminado |
|---|---|---:|
| `OPENCODE_BASE_URL` | Base de Chat Completions de OpenCode Go | `https://opencode.ai/inference/go/openai/v1` |
| `OPENCODE_MODELS_URL` | Catálogo de modelos | `https://opencode.ai/inference/go/v1/models` |
| `OPENCODE_SESSION_ID` | Identificador de sesión del cliente de análisis | aleatorio |
| `OPENCODE_CLIENT_NAME` | Cabecera `x-opencode-client` | `opencode-telegram-bridge-guardian` |
| `OPENCODE_USER_AGENT` | `User-Agent` de las peticiones | `opencode-telegram-bridge-guardian/<versión del plugin>` |
| `OPENCODE_ANALYSIS_MAX_TOKENS` | Límite de tokens del análisis manual, razonamiento incluido. `0` = máximo del modelo (0–384000) | `0` |
| `OPENCODE_ANALYSIS_TEMPERATURE` | Temperatura del análisis manual (0–2) | `0.2` |
| `OPENCODE_ANALYSIS_TIMEOUT_MS` | Timeout de las llamadas al LLM (5000–600000) | `120000` |
| `OPENCODE_AUTOAPPROVAL_MAX_TOKENS` | Límite de tokens de la evaluación JSON. `0` = máximo del modelo (0–384000) | `0` |
| `OPENCODE_AUTOAPPROVAL_TEMPERATURE` | Temperatura de la evaluación JSON (0–2) | `0` |

### Servicio local de OpenCode

| Variable | Efecto | Predeterminado |
|---|---|---:|
| `OPENCODE_SERVER_URL` | URL del servicio local de OpenCode | autodetectada |
| `OPENCODE_SERVER_PASSWORD` | Contraseña Basic del servicio local | autodetectada |

Normalmente el plugin descubre el servicio en `~/.local/state/opencode/service.json`. No configures
`OPENCODE_SERVER_URL` apuntando a otro host con la contraseña del servicio local.

## 6. Avanzadas de entrega y reconciliación

| Variable | Efecto | Predeterminado |
|---|---|---:|
| `GUARDIAN_SUCCESS_SETTLE_MS` | Quietud antes de confirmar el éxito (1000–60000) | `8000` |
| `GUARDIAN_COMPLETION_POLL_MS` | Reverificación con un cierre pendiente (1000–30000) | `3000` |
| `GUARDIAN_COMPLETION_WATCHDOG_MS` | Comprobación para recuperar eventos perdidos (5000–120000) | `15000` |
| `GUARDIAN_SESSION_WAIT_TIMEOUT_MS` | Límite de espera de `ctx.session.wait` (1000–300000) | `30000` |
| `GUARDIAN_RECONCILE_TIMEOUT_MS` | Timeout de las consultas de reconciliación (1000–60000) | `10000` |
| `GUARDIAN_RECONCILE_MAX_PAGES` | Páginas de sesiones escaneadas al reconciliar (0–20) | `2` |
| `GUARDIAN_PENDING_FORM_TTL_MS` | Caducidad local de formularios sin cierre (60000–86400000) | `1800000` |
| `TELEGRAM_DELETE_WEBHOOK_ON_START` | Elimina el webhook antes de usar long polling | `true` |
| `TELEGRAM_SINGLE_INSTANCE_LOCK` | Evita dos procesos con long polling del mismo bot | `true` |
| `TELEGRAM_LOCK_STALE_MS` | Antigüedad para considerar obsoleto un lock sin heartbeat (30000–600000) | `120000` |
| `TELEGRAM_CONFLICT_RETRY_MS` | Espera entre reintentos tras HTTP 409 (10000–600000) | `60000` |
| `TELEGRAM_BOOTSTRAP_RETRY_MAX_MS` | Backoff máximo de los reintentos de arranque (5000–300000) | `60000` |

## 7. Internas y obsoletas

Estos valores viven en el código y no se leen del entorno:

`TELEGRAM_SAFE_MSG_LIMIT`, `PROGRESS_MIN_CHARS`, `PROGRESS_MAX_CHARS`, `START_NOTICE_FALLBACK_MS`,
`POLLING_TIMEOUT_SECONDS`, `HTTP_TIMEOUT_MS`, `LOCK_HEARTBEAT_MS`, `LOCK_RETRY_MS` y
`PENDING_PERMISSION_TTL_MS`.

`TELEGRAM_STATUS_ONLY` es obsoleta y se ignora. Las notificaciones se controlan con `GUARDIAN_NOTIFY_ON_*`.

## 8. Parseo y precedencia

- Un valor vacío aplica el valor por defecto o deja la función desactivada.
- Los booleanos aceptan `1`, `true`, `yes` y `on`.
- Los enteros se recortan al rango documentado.
- Los porcentajes aceptan `85`, `85%` y `0.85`.
- Las rutas relativas de logs e informes se resuelven contra el workspace.
- `~`, las rutas UNC y las unidades no montadas se rechazan en logs e informes.
- Los cambios de entorno se aplican al reiniciar OpenCode; `/config` muestra el valor efectivo.
- `GUARDIAN_LOCALE` tiene prioridad sobre `/language`.
- La política de autoaprobación no se configura por entorno: se activa desde Telegram y se reinicia al
  arrancar el plugin o cambiar de modelo.

## 9. Diagnóstico y soporte

Para adjuntar información a un issue:

1. Define `GUARDIAN_LOG_DIR` y `GUARDIAN_PERMISSION_REPORT_DIR` en directorios separados, fuera del
   repositorio.
2. Sube `GUARDIAN_LOG_LEVEL` a `warn` o `debug` solo durante la reproducción.
3. Reinicia OpenCode y reproduce el problema una vez.
4. Adjunta los `.log` de la sesión y el `.json` del run, si existe.
5. Revisa rutas, títulos y fragmentos de comandos antes de compartirlos.
6. No adjuntes tokens, IDs de chat, `.env`, `telegram.env`, `service.json` ni secretos.

El procedimiento detallado está en [diagnostics.md](diagnostics.md).

## 10. Seguridad

- Los secretos nunca se imprimen en `/config`.
- Los logs y los informes se escriben con permisos `0600` y aplican redacción, pero siguen siendo datos
  sensibles.
- `GUARDIAN_SAFE_PATHS` amplía la contención de rutas, no autoriza operaciones por sí solo.
- La autoaprobación amplia no es un sandbox. Úsala solo en proyectos de confianza.
- Si sospechas que un secreto ha salido del equipo, rota la credencial.
