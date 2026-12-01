# Referencia de eventos de OpenCode

Cada evento se interpreta por su efecto sobre el operador, no solo por el archivo que lo implementa.

| Evento(s) | Archivo | Cuándo se ejecuta | Resultado para el operador |
|---|---|---|---|
| `session.execution.started` | `execution-started.event.ts` | Inicio de ejecución | Crea/actualiza el run, limpia el historial previo y avisa |
| `session.execution.succeeded` | `execution-succeeded.event.ts` | Fin correcto | Programa el cierre del árbol |
| `session.execution.failed` | `execution-failed.event.ts` | Fin con error | Marca fallo y avisa |
| `session.execution.interrupted` | `execution-interrupted.event.ts` | Interrupción | Marca interrupción y avisa |
| `session.step.started` | `step-started.event.ts` | Inicio de paso | Metadatos, busy y aviso |
| `session.step.failed` | `step-failed.event.ts` | Fallo de paso | Aviso recuperable |
| `session.text.*` | `session-text.event.ts` | Texto del asistente | Acumula y cierra texto |
| `session.tool.input.*` | `tool-input.event.ts` | Input de herramienta | Captura campos seguros |
| `session.tool.called` | `tool-called.event.ts` | Llamada a herramienta | Captura input y progreso |
| `session.tool.success` | `tool-success.event.ts` | Herramienta correcta | Limpia estado de herramienta |
| `session.tool.failed` | `tool-failed.event.ts` | Herramienta fallida | Aviso recuperable |
| `permission.asked` / `permission.v2.asked` | `permission-asked.event.ts` | Solicitud de permiso | Tarjeta de permisos |
| `permission.replied` / `permission.v2.replied` | `permission-replied.event.ts` | Permiso resuelto | Actualiza la tarjeta |
| `form.created` / `question.*` | `form-created.event.ts` | Formulario pendiente | Registra campos, ofrece resultado y publica botones |
| `form.replied` / `form.cancelled` / `question.*` | `form-closed.event.ts` | Formulario cerrado | Limpia pendiente y retira botones |
| `session.created` / `session.viewed` | `session-created-or-viewed.event.ts` | Sesión creada/abierta | Catálogo y ubicación |
| `session.renamed` | `session-renamed.event.ts` | Título cambiado | Actualiza título |
| `session.deleted` | `session-deleted.event.ts` | Sesión eliminada | Limpia estado |
| `session.forked` | `session-forked.event.ts` | Fork | Marca fork independiente |
| `session.moved` | `session-moved.event.ts` | Cambio de ubicación | Actualiza ruta/rama |
| `session.status` / `session.idle` | `session-activity.event.ts` | Cambio de actividad | Estado y reevaluación |
| `session.model.selected` | `model-selected.event.ts` | Cambio de modelo | Actualiza y avisa |
| `session.agent.selected` | `agent-selected.event.ts` | Cambio de agente | Actualiza y avisa |
| `vcs.branch.updated` | `vcs-branch-updated.event.ts` | Cambio de rama | Actualiza rama local |
| `session.shell.*` | `session-shell.event.ts` | Shell inicio/fin | Tracking y aviso opcional |
| `session.inbox.*` | `session-inbox-changed.event.ts` | Cambio de cola | Actualiza inbox, captura la solicitud y limpia historial |
| `session.retry.scheduled` | `retry-scheduled.event.ts` | Reintento programado | Marca retry y avisa |
| `session.compaction.failed` | `compaction-failed.event.ts` | Fallo de compactación | Aviso recuperable |
| `session.usage.*` | `usage-updated.event.ts` | Tokens/coste | Acumula métricas |

## Avisos de inicio y resultado

- El aviso de inicio solo se emite al arrancar la ejecución (`session.execution.started` o
  `session.step.started`). Los handlers terminales nunca reenvían un aviso de inicio.
- Con el dashboard activo, la sesión raíz no envía el mensaje independiente de inicio: el panel ya muestra el
  estado. Los subagentes y el modo sin dashboard conservan el aviso.
- El texto de la solicitud se captura de `session.inbox.enqueued` (`item.payload.text`) o, si el prompt vino de
  Telegram, de `submitPromptToSession`. Si el evento se perdió, se intenta una lectura puntual del último mensaje
  de usuario por la API local.
- El panel de la sesión raíz incluye «📝 Mostrar solicitud» y «🛡️ Auditoría». El aviso de inicio, cuando existe,
  incluye «📝 Mostrar solicitud» y «⏳ Comprobar estado». Los subagentes no los incluyen.
- «Mostrar solicitud» usa un snapshot con token temporal; si caduca, responde que ya no está disponible.
- El aviso de cambio de modo en OpenCode se pospone brevemente. Si en esa ventana arranca una solicitud, se omite
  porque el modo efectivo ya aparece en el panel.
- «Comprobar estado» consulta el estado local del plugin: duración, última actividad, subagentes, shells,
  permisos y formularios pendientes. No afirma un éxito que OpenCode no haya confirmado.
- Los estados idle cancelan el timer pendiente, pero no el hecho de que el aviso ya se envió.
- Si una pregunta interactiva bloquea el cierre y ya existe texto del asistente, `form.created` publica antes
  un aviso «📄 Resultado disponible» con el botón «Mostrar resultado». No finaliza el run.

## Historial

- `session.inbox.enqueued` de un mensaje de usuario abre un nuevo ámbito de solicitud para esa sesión.
- En ese momento se limpia la auditoría visible, los contadores de decisión y los botones de solicitud/resultado
  de la sesión anterior.
- `session.execution.started` de una raíz no continuada vuelve a aplicar la limpieza como respaldo.
- Los permisos y formularios todavía pendientes no se borran.
- Al parar el plugin se limpia todo el historial en memoria.
