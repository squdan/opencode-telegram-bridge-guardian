# Configuración avanzada

La referencia completa de variables, valores por defecto y niveles está en
[environment.md](environment.md). Este documento solo explica los ajustes que cambian el comportamiento
interno y que normalmente no se tocan.

`true` activa y `false` desactiva. Los valores indicados entre paréntesis son los límites aceptados. `/config`
muestra los valores efectivos que afectan al uso diario sin imprimir secretos.

## Adaptadores

`GUARDIAN_CHANNEL` y `GUARDIAN_RUNTIME` seleccionan implementaciones compiladas. Un valor no implementado
impide el arranque; no hay fallback silencioso. Los contratos están en `contracts/` y las implementaciones en
`telegram/adapters/` y `opencode/adapters/`. Ver [reference/adapters.md](reference/adapters.md).

## Permisos y autoaprobación

La autoaprobación no se activa por entorno: se gestiona con `/autoaprobar` y una política explícita de
categorías. No caduca por tiempo ni tiene límite de frecuencia: permanece hasta reinicio, cambio de modelo,
pérdida de OpenCode Go o desactivación manual. La confianza mínima general del LLM es `0,80`; para `unknown`
en el perfil amplio se exige el mayor entre `minLlmConfidence` y
`GUARDIAN_WIDE_UNKNOWN_MIN_CONFIDENCE_PERCENT / 100` (`85` por defecto, rango `80–100`). El análisis local decide
las capacidades estructurales y el LLM solo añade riesgos concretos.

Hay tres presets: básico (`read`), medio (`read`, `edit`, `tests`, `install`, `runtime`) y amplio (`read`,
`edit`, `delete`, `tests`, `runtime`, `bash`, `network`, `install`). El amplio permite borrados y código inline
solo si el LLM los considera no dañinos; mantiene vetados secretos, rutas externas, configuración, publicación,
privilegios, discos y apagado. `proc.exec` sin contexto de proyecto sigue siendo manual.

La matriz de capacidades y la excepción de `unknown` están en [reference/capabilities.md](reference/capabilities.md).

## Cierre, reconciliación y entrega

Los valores de `GUARDIAN_SUCCESS_SETTLE_MS`, `GUARDIAN_COMPLETION_POLL_MS`,
`GUARDIAN_COMPLETION_WATCHDOG_MS`, `GUARDIAN_SESSION_WAIT_TIMEOUT_MS`, `GUARDIAN_RECONCILE_TIMEOUT_MS`,
`GUARDIAN_RECONCILE_MAX_PAGES` y `GUARDIAN_PENDING_FORM_TTL_MS` están en
[environment.md](environment.md). No cambian qué se autoriza: ajustan
cuánto se espera antes de confirmar un cierre o reconciliar un evento perdido.

La entrega distingue tarjetas críticas de avisos informativos. Un timeout de `permission.reply` deja el grupo
incierto y bloquea reintentos automáticos. Los detalles están en [flows.md](flows.md).

## Infraestructura de Telegram

`TELEGRAM_DELETE_WEBHOOK_ON_START`, `TELEGRAM_SINGLE_INSTANCE_LOCK`, `TELEGRAM_LOCK_STALE_MS`,
`TELEGRAM_CONFLICT_RETRY_MS` y `TELEGRAM_BOOTSTRAP_RETRY_MAX_MS` se documentan en
[environment.md](environment.md). Solo son necesarios si hay varias
instancias, un webhook residual o una red inestable.

## OpenCode Go interno

El cliente y el catálogo de modelos se documentan en [environment.md](environment.md#5-opencode-go). Los
presupuestos de salida se capan contra `limit.output` del modelo elegido. Si el modelo agota el presupuesto sin
devolver texto o trunca el JSON, el plugin reintenta una vez con el máximo disponible. Un error de presupuesto
no desactiva la autoaprobación: esa solicitud queda en aprobación manual.

El contexto del plan anterior solo se envía cuando el agente anterior era `plan` y hubo un cambio
`plan→build` antes de la solicitud actual. La petición y el resultado se redactan y se reparten bajo el tope
conjunto; el comando analizado y las capacidades quedan fuera de ese tope para no perder la parte que se está
evaluando.

## Informe de permisos y registro

`GUARDIAN_PERMISSION_REPORT_DIR` activa un JSON por run con solicitudes. Incluye el comando redactado, hash,
análisis local, evaluación LLM, resultado real, motivos, preset, categorías, confianza mínima, workspace, rutas
seguras, toolchains, `cwd`, `cwdEffective` y `cwdSource`. Se escribe al cerrar el run, al fallar, al
interrumpirse o al parar el plugin. Los runs sin solicitudes no generan fichero. El fichero se crea con permisos
`0600`.

`GUARDIAN_LOG_DIR` activa un registro adicional a la consola. Escribe un fichero por sesión y solicitud con
permisos `0600`; los errores sin sesión identificable van al fichero de sistema. Respeta `GUARDIAN_LOG_LEVEL`
(por defecto `error`) y aplica la misma redacción de secretos. Un fallo de escritura no detiene el plugin.

Ambos son artefactos sensibles. Para recogerlos y adjuntarlos a un issue, sigue [diagnostics.md](diagnostics.md).

## Servicio local de OpenCode

Normalmente el plugin descubre el servicio en `~/.local/state/opencode/service.json`. `OPENCODE_SERVER_URL` y
`OPENCODE_SERVER_PASSWORD` solo se usan si la autodetección no está disponible. No apuntes la URL a otro host
con la contraseña del servicio local.

## Constantes internas

Estos valores viven en el código y no se leen del entorno:

- `TELEGRAM_SAFE_MSG_LIMIT`
- `PROGRESS_MIN_CHARS`
- `PROGRESS_MAX_CHARS`
- `START_NOTICE_FALLBACK_MS`
- `POLLING_TIMEOUT_SECONDS`
- `HTTP_TIMEOUT_MS`
- `LOCK_HEARTBEAT_MS`
- `LOCK_RETRY_MS`
- `PENDING_PERMISSION_TTL_MS`

`TELEGRAM_STATUS_ONLY` es obsoleta y se ignora.
