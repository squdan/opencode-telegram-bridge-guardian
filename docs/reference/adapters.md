# Adaptadores

## Canal

Contrato: `contracts/channel.ts` (`ChannelPort`).

| Capacidad | Qué permite |
|---|---|
| `edit` | Editar un mensaje ya enviado. |
| `delete` | Borrar mensajes (Telegram actual: no). |
| `inlineActions` | Botones o acciones nativas. |
| `menu` | Publicar un menú de comandos. |
| `pin` | Fijar el panel. |
| `threads` | Responder en hilos. |
| `html` | Interpretar formato HTML. |
| `maxTextLength` | Tamaño máximo de un mensaje. |
| `maxActionBytes` | Tamaño máximo de los datos de una acción. |

Implementación actual: `telegram/adapters/channel.adapter.ts`.
Selección: `GUARDIAN_CHANNEL` (por defecto `telegram`).

## Runtime

Contrato: `contracts/runtime.ts` (`RuntimePort`).

Operaciones: sesiones (`list`, `get`, `create`), prompts, interrupción, cambio
de agente, permisos (`list`, `reply`), almacenamiento y formularios. Los eventos
se normalizan en `RuntimeEvent`; `ingest` recibe un evento nativo y lo entrega al
router.

Implementación actual: `opencode/adapters/runtime.adapter.ts`.
Selección: `GUARDIAN_RUNTIME` (por defecto `opencode`).

## Notificaciones

El dominio no construye tarjetas de Telegram. `opencode/ports/notifications.ts`
define las vistas que necesita y el adaptador de canal las representa.

## Comandos entrantes

`contracts/commands.ts` define `CommandBus`. El canal entrega texto/acción/actor
y el bus decide si es formulario pendiente, decisión directa, comando
registrado, desconocido o texto libre. La implementación actual es
`telegram/command-bus.ts`.

## Añadir uno nuevo

Las guías paso a paso están en [how-to/add-channel.md](../how-to/add-channel.md) y
[how-to/add-runtime.md](../how-to/add-runtime.md). En resumen: implementa el contrato, registra el descriptor y
la fábrica en `kernel/adapter-registry.ts`, añade el caso en `kernel/create-plugin-kernel.ts`, cubre el contrato
con un adaptador falso y documenta las capacidades que degrada.
