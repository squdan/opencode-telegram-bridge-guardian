# Flujos y diagramas de secuencia

Cada flujo responde a un problema concreto. Los diagramas muestran el camino principal; debajo se indican las
garantías y los fallos previstos.

## Selección de adaptadores

**Problema:** cambiar de canal o runtime no debe obligar a reescribir el dominio.

```mermaid
flowchart TD
    A[setup ctx] --> B[assertSupportedAdapters]
    B -->|GUARDIAN_CHANNEL/RUNTIME válidos| C[createPluginServices]
    B -->|desconocido| X[Error de arranque]
    C --> D[createPluginKernel]
    D --> E[RuntimeAdapter]
    D --> F[ChannelAdapter]
    E --> G[RuntimePort]
    F --> H[ChannelPort]
    G --> I[Dominio]
    H --> I
```

- La selección es estática; no hay carga dinámica de adaptadores.
- Un valor desconocido falla antes de abrir red, locks o timers.
- El dominio solo ve `contracts/` y sus puertos.

## Arranque

**Problema:** el primer mensaje no debe salir en un idioma distinto al del operador ni anunciar un estado que
todavía no existe.

```mermaid
sequenceDiagram
    participant CLI as OpenCode
    participant Index as index.ts
    participant Kernel as PluginKernel
    participant OC as OpenCodeAdapter
    participant TG as TelegramAdapter
    participant Poll as PollingController

    CLI->>Index: setup(ctx)
    Index->>Index: createPluginServices + createPluginKernel
    Index->>Kernel: start()
    Kernel->>OC: start()
    OC->>OC: hook de permisos + experimental.idle
    OC->>OC: stream, hidratación y reconciliación
    Kernel->>TG: start()
    TG->>Poll: bootstrapTelegram(onLocaleReady)
    Poll->>Poll: validar bot, webhook y locale
    Poll->>TG: publicar menú completo
    Poll-->>CLI: polling + aviso de conexión localizado
```

- El locale se resuelve antes del aviso: `GUARDIAN_LOCALE`, elección guardada o último idioma del cliente.
- Los códigos regionales se normalizan a `es`/`en`.
- El aviso incluye un botón para cambiar al idioma contrario.
- El menú se publica antes del aviso y se configura como lista de comandos.

## Apagado

**Problema:** un reinicio no debe dejar timers, tarjetas, auditoría ni historial de la sesión anterior.

```mermaid
sequenceDiagram
    participant CLI as OpenCode
    participant Kernel as PluginKernel
    participant TG as TelegramAdapter
    participant OC as OpenCodeAdapter

    CLI->>Kernel: cleanup()
    Kernel->>TG: stop() (abort + liberar lock)
    Kernel->>OC: stop() (timers, sesiones, runs e historial)
```

## Comando y texto libre

**Problema:** un mensaje entrante no debe confundirse con una respuesta a un permiso o formulario.

```mermaid
sequenceDiagram
    participant TG as Telegram
    participant Poll as PollingController
    participant Orch as TelegramUpdateOrchestrator
    participant Auth as authorization
    participant Reg as TelegramCommandRegistry
    participant Cmd as Command
    participant Prompt as prompt-submission.service
    participant OC as OpenCode
    participant Client as TelegramClient

    TG-->>Poll: getUpdates
    Poll->>Orch: dispatchTelegramUpdate(update)
    Orch->>Auth: isAuthorizedTelegramUpdate(update)
    Auth-->>Orch: authorized
    Orch->>Reg: find(command)
    Reg-->>Orch: Command
    Orch->>Cmd: execute(context)
    opt texto libre en chat privado
        Cmd->>Prompt: submitPromptToSession(...)
        Prompt->>OC: session.prompt
        OC-->>Prompt: admitted
    end
    Cmd->>Client: sendMessage(...)
```

- En grupos solo se aceptan comandos.
- Un mensaje con `date` más antiguo que `TELEGRAM_MAX_MESSAGE_AGE_SECONDS` se descarta antes de interpretarse.
  Los callbacks no se filtran por la fecha de la tarjeta, que no es la de la pulsación.
- Si hay un formulario o permiso pendiente en la sesión, el texto no se envía como prompt.
- Un comando desconocido responde con ayuda, no inventa una acción.

## Evento y ciclo de ejecución

**Problema:** los eventos de OpenCode llegan fuera de orden y no todos significan éxito.

```mermaid
sequenceDiagram
    participant OC as OpenCode
    participant Stream as StreamController
    participant Orch as OpenCodeEventOrchestrator
    participant Reg as OpenCodeEventRegistry
    participant Evt as Event handler
    participant Tree as SessionTree
    participant TG as TelegramClient

    OC-->>Stream: event
    Stream->>Stream: deduplicar por event.id
    Stream->>Orch: dispatchOpenCodeEvent(event)
    Orch->>Orch: sessionID, sesión, staleness, actividad
    Orch->>Reg: find(event.type)
    Reg-->>Orch: handler
    Orch->>Evt: handle(context)
    Evt->>Tree: actualizar estado / evaluar árbol
    alt ejecución en curso
        Tree->>TG: aviso de inicio o progreso
    else árbol inactivo
        Tree->>TG: sendRunFinalNotification
    end
```

- Los eventos antiguos no anuncian ciclos nuevos.
- `session.idle` no se trata como éxito.
- El cierre espera al árbol completo.

## Solicitud y estado de la ejecución

**Problema:** al volver al chat hay que poder recuperar qué se pidió y cómo va.

```mermaid
sequenceDiagram
    participant User as Usuario
    participant OC as OpenCode
    participant Evt as Event handlers
    participant Track as RequestTracking
    participant TG as TelegramClient
    participant Cb as Callbacks

    OC-->>Evt: session.inbox.enqueued (item user)
    Evt->>Evt: guarda item.payload.text y limpia historial previo
    OC-->>Evt: session.execution.started
    Evt->>Evt: snapshot runRequestText
    Evt->>Track: storeStartedRequest(...)
    Evt->>TG: panel con Mostrar solicitud + auditoría (o aviso si el panel está desactivado)
    User->>Cb: request:<token>
    Cb->>Track: getStartedRequest(token)
    Cb->>TG: texto de la solicitud
    User->>Cb: runstatus:<token>
    Cb->>Evt: describeRunStatus(request)
    Cb->>TG: estado actual + actualizar
```

- Una nueva petición limpia el historial visible de esa sesión.
- «Mostrar solicitud» usa un snapshot; si no existe, lo dice, no lo inventa.
- «Comprobar estado» consulta el estado real y no afirma un éxito no confirmado.

## Permisos

**Problema:** cada decisión debe corresponder a una solicitud exacta y no duplicarse.

```mermaid
sequenceDiagram
    participant OC as OpenCode
    participant Evt as PermissionAskedEvent
    participant Perm as PermissionManager
    participant TG as TelegramClient
    participant User as Telegram user
    participant Cb as PermissionCallbackCommand

    OC-->>Evt: permission.asked
    Evt->>Perm: announcePendingPermission
    Perm->>Perm: canonicalizar + agrupar
    Perm->>TG: deliverPermissionCard
    TG-->>User: tarjeta con botones
    User->>Cb: callback perm:token:decision
    Cb->>Perm: submitPermissionDecision
    Perm->>OC: permission.reply
    OC-->>Evt: permission.replied
    Evt->>Perm: retirar request de la tarjeta
```

- Se agrupa solo con el mismo `sessionID`, `source.messageID` y acción.
- Cada `requestID` se responde por separado.
- Un timeout deja el grupo incierto y bloquea reintentos automáticos.

## Formularios

**Problema:** una pregunta interactiva no debe bloquear para siempre ni aceptar respuestas no verificables.

```mermaid
sequenceDiagram
    participant OC as OpenCode
    participant Created as FormCreatedEvent
    participant Forms as FormInteractionService
    participant Local as LocalOpenCodeFormClient
    participant Closed as FormClosedEvent
    participant TG as TelegramClient
    participant User as Usuario

    OC-->>Created: form.created
    Created->>Forms: registerForm(fields)
    Forms->>TG: tarjetas y botones por campo
    User->>Forms: callback form:token:...
    Forms->>TG: confirmaciones parciales
    User->>Forms: ✅ Enviar respuestas
    Forms->>Local: POST /api/session/:id/form/:id/reply
    Local-->>Forms: 200
    Forms->>TG: respuestas enviadas
    OC-->>Closed: form.replied / form.cancelled
    Closed->>Forms: handleFormClosed
    Closed->>TG: confirmación
```

Si el servicio local no está disponible, el campo es `external` obligatorio o el evento no trae un ID
verificable, el flujo termina en un aviso para continuar en OpenCode.

## Análisis de permisos con OpenCode Go

**Problema:** el operador necesita una segunda opinión sin que el LLM ejecute nada.

```mermaid
sequenceDiagram
    participant User as Usuario
    participant Perm as AnalyzeCallback
    participant LLM as LlmAnalysisService
    participant Go as OpenCode Go

    User->>Perm: callback analyze:token
    Perm->>LLM: analyzePermission(token)
    LLM->>LLM: resumen y solicitud original redactados
    LLM->>LLM: resolver solicitud (inbox o API local)
    LLM->>Go: POST /chat/completions
    Go-->>LLM: análisis
    LLM-->>User: mensaje con el análisis
```

Sin `OPENCODE_API_KEY` no se inicializa el cliente. Sin modelo validado no se publica el botón. El análisis es
informativo y no aprueba.

## Autoaprobación de permisos con OpenCode Go

**Problema:** automatizar decisiones sin ceder la autoridad real a un modelo.

```mermaid
sequenceDiagram
    participant OC as OpenCode
    participant Perm as PermissionManager
    participant Risk as Motor de patrones
    participant Auto as AutoApproval
    participant Go as OpenCode Go
    participant TG as Telegram

    OC->>Perm: permission.asked
    Perm->>Risk: recomendar(action, recursos, comando, patrones, rutas seguras)
    Risk-->>Perm: una vez / siempre / denegar
    Perm->>Perm: resolver solicitud original de la sesión
    alt autoaprobación activa
        Perm->>Auto: precheck(política + capacidades + integridad)
        Auto->>Go: POST /chat/completions (JSON con capacidades, hash y contexto)
        Go-->>Auto: decisión + confianza + capacidades + hash
        alt precheck conforme y approve y hash coincide y capacidades dentro de política
            Auto->>OC: permission.reply("once")
            OC-->>Auto: confirmación
            Auto-->>TG: registro en /audit y aviso opcional
        else denegar local, precheck no conforme, deny o ambiguo
            Auto-->>TG: tarjeta con decisión local + decisión LLM + motivo del bloqueo
        end
    else autoaprobación desactivada
        Perm-->>TG: tarjeta manual con decisión local
    end
```

La autoaprobación se activa con el botón `Activar` (solo lectura), `Activar: permitir riesgo medio`
(`read`, `edit`, `tests`, `install`, `runtime`) o `Activar: permitir ejecución y red` (`read`, `edit`, `delete`,
`tests`, `runtime`, `bash`, `network`, `install`), o con `/autoaprobar on [categorías]` / `/autoaprobar amplio`.
Empieza desactivada en cada arranque y al cambiar de modelo; una vez activa no caduca por tiempo. La política
determinista de capacidades es la que autoriza; el LLM solo puede vetar o añadir riesgos adicionales. Las
autoaprobaciones se contabilizan siempre en el panel, `/audit` y el informe de permisos, pero el aviso en el chat
está desactivado por defecto y solo se envía con `GUARDIAN_NOTIFY_ON_AUTO_APPROVE=true`. Con
autoaprobación activa el LLM analiza también las solicitudes bloqueadas localmente para mostrar su opinión y el
motivo del bloqueo en la tarjeta. El análisis local es la autoridad para capacidades estructurales; el LLM no
bloquea por repetir `unknown`, `outside.workspace`, `env.path`, `tests`, `runtime`, etc. La confianza mínima
general es `0,80`; para `unknown` en el perfil amplio se exige el mayor entre `minLlmConfidence` y
`GUARDIAN_WIDE_UNKNOWN_MIN_CONFIDENCE_PERCENT / 100` (`85` por defecto, rango `80–100`).

El perfil amplio permite borrado acotado y código inline (`node <<EOF`, `python - <<PY`, `bash -c`...) solo si el
LLM confirma que no son dañinos. Sigue bloqueando secretos, rutas externas, configuración, publicación,
privilegios, discos, apagado y `proc.exec` sin contexto de proyecto. Comando truncado, sin hash coincidente,
`unknown` local, `secrets.read` u `outside.workspace` también pasan a decisión manual.

Si `GUARDIAN_PERMISSION_REPORT_DIR` está definido, al cerrar un run con solicitudes se escribe un JSON con sus
análisis local y LLM, la política y el resultado. Los runs sin solicitudes no generan fichero. La tarjeta de
cierre indica la ruta y el número de solicitudes, o el error de escritura. Para recogerlo junto con el log,
sigue [diagnostics.md](diagnostics.md).

La solicitud original se resuelve desde el snapshot de `session.inbox.*` o, si se perdió, desde la API local de
OpenCode. Puede haberse escrito en la TUI, en Telegram o por API. Se envía redactada y marcada como contexto no
confiable: sirve para valorar si la acción es coherente con lo pedido, pero no autoriza secretos, borrado
destructivo, red no relacionada ni rutas no confiables.

Si el run actual se abrió tras un cambio `plan→build`, se recupera también el turno anterior. Se redacta, se
reparte bajo un tope conjunto y se marca como contexto no confiable. No se envía en runs normales de build ni si
el agente anterior no era `plan`. `GUARDIAN_SAFE_PATHS` solo amplía la contención de rutas; no cambia las
capacidades ni activa la autoaprobación.

`/audit` se vacía al comenzar una nueva solicitud de usuario; los cambios de política se consultan aparte con
`/audit policy`. Al iniciar una petición también se limpian los contadores y snapshots de decisiones de esa
sesión. Al parar el plugin se limpia todo el historial en memoria.

## Lock y conflicto 409

**Problema:** dos consumidores del mismo bot pueden duplicar decisiones.

```mermaid
sequenceDiagram
    participant TGAdapter as TelegramAdapter
    participant Poll as PollingController
    participant Lock as PollingLock
    participant TG as Telegram API

    TGAdapter->>Poll: bootstrapTelegram
    Poll->>Poll: validateBot + ensureNoWebhook + locale
    Poll->>Lock: acquire
    alt lock ocupado
        Lock-->>Poll: wait
        Poll->>Poll: reintentar cada LOCK_RETRY_MS
    else lock adquirido
        Poll->>TG: getUpdates
        alt HTTP 409
            TG-->>Poll: conflict
            Poll->>TG: un solo aviso
            Poll->>Poll: esperar CONFLICT_RETRY_MS y reajustar offset
        else ok
            TG-->>Poll: updates
        end
    end
```

## Cierre del árbol

**Problema:** cerrar antes de que terminen subagentes o shells produce un resultado falso.

```mermaid
sequenceDiagram
    participant Run as RunRegistry
    participant Tree as SessionTree
    participant Perm as PermissionManager
    participant TG as TelegramClient

    Tree->>Run: get root run
    Tree->>Tree: hydrate tree
    Tree->>Perm: sessionHasOpenPermissionRequest
    Tree->>Tree: comprobar shells, inbox y background
    Tree->>Tree: esperar SUCCESS_SETTLE_MS
    alt árbol ocupado
        Tree->>Tree: reprogramar evaluación
    else árbol inactivo
        Tree->>Tree: guardar resultado si existe texto final
        Tree->>TG: cierre + botón «Mostrar resultado»
        Tree->>Run: mark finalized
    end
```

## Presentación y panel

**Problema:** notificar cada evento convierte el chat en un log.

```mermaid
sequenceDiagram
    participant Evt as Evento de dominio
    participant View as SessionView
    participant Policy as NotificationPolicy
    participant Card as CardBuilder + i18n
    participant Render as HTML seguro
    participant Out as Outbox / Telegram

    Evt->>View: actualizar estado de sesión/run
    View->>Policy: ¿notificar? ¿prioridad? ¿coalescer?
    Policy->>Card: vista compacta
    Card->>Render: escapar, truncar, botones
    Render->>Out: send/edit con reintentos
    Evt->>View: panel fijado (debounced)
    View->>Out: editar el mismo mensaje con throttling
```

- Las tarjetas accionables nunca se sustituyen por el panel.
- El panel resume; los detalles se piden con un botón.
- Si Telegram rechaza el HTML, el contenido se reenvía en texto plano.

## Permisos: tarjeta, detalles y auditoría

**Problema:** decidir sin ver el contexto y perder la información al retirar la tarjeta.

```mermaid
sequenceDiagram
    participant OC as OpenCode
    participant PM as PermissionManager
    participant Card as Tarjeta compacta
    participant Detail as Sub-vistas
    participant Audit as DecisionAudit
    participant TG as Telegram

    OC->>PM: permission.asked
    PM->>PM: analizar, agrupar y decidir autoaprobación
    PM->>Card: intención + recomendación local + LLM + motivo
    Card->>TG: tarjeta sin comando
    TG->>Detail: 🔎 Comando / 🧭 Local / 🧠 LLM
    Detail->>TG: vista ampliada con botones de vuelta
    PM->>Audit: registrar decisión (resumen redactado)
    TG->>PM: ✅ / ♾️ / 🚫
    PM->>TG: editar tarjeta con resultado + 📄 Detalles
    TG->>Detail: snapshot de la solicitud decidida
    TG->>Audit: 🛡️ Autoaprobaciones
    Audit->>TG: lista + detalle por entrada
```

- El comando solo se muestra en `🔎 Comando`.
- La tarjeta de decisión conserva un botón de detalles mientras dure la petición actual.
- La auditoría por sesión no guarda el comando completo.
