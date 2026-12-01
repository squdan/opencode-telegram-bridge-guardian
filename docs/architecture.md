# Arquitectura y directorios

## Qué problema resuelve esta forma

El plugin tiene que convivir con dos ciclos de vida distintos: el bus de OpenCode, que puede emitir eventos muy
rápido, y Telegram, que impone latencia, límites de tamaño y errores transitorios. Si ambos mundos se mezclan,
el agente puede bloquearse esperando una respuesta o se pueden enviar decisiones duplicadas. La separación por
capas aísla esos riesgos.

## Capas

```text
index.ts
  -> kernel/create-plugin-services.ts
  -> kernel/create-plugin-kernel.ts
  -> kernel/plugin-kernel.ts
       -> opencode/opencode-adapter.ts
       -> telegram/telegram-adapter.ts
```

- `index.ts`: solo `Plugin.define` y arranque.
- `kernel/`: composición, ciclo de vida y contrato del runtime.
- `shared/`: utilidades sin dependencia de Telegram ni OpenCode.
- `telegram/`: adaptador, comandos, presentación, parsing e infraestructura.
- `opencode/`: adaptador, eventos, estado, políticas y servicios de dominio.
- `integrations/opencode-go/`: cliente y servicio opcional de análisis LLM.
- `command-analysis/`: análisis de comandos independiente de ambos adaptadores.

## Directorios

```text
plugins/telegram-bridge-guardian/
├── index.ts
├── contracts/                    # canal, runtime, comandos y eventos normalizados
│   ├── channel.ts
│   ├── runtime.ts
│   ├── commands.ts
│   └── index.ts
├── kernel/
│   ├── adapter-registry.ts       # selección estática por GUARDIAN_*
│   ├── create-plugin-services.ts
│   ├── create-plugin-kernel.ts
│   ├── plugin-kernel.ts
│   └── plugin-services.ts
├── command-analysis/            # genérico: sin OpenCode ni Telegram
│   ├── index.ts                 # analyze()
│   ├── model.ts                 # capacidades, hallazgos, objetivos
│   ├── analysis/analyzer.ts     # AST -> findings
│   ├── analysis/args.ts         # parseo de opciones y posicionales
│   ├── analysis/reason-codes.ts # códigos estables de los motivos
│   ├── syntax/                  # lexer, parser, heredocs y citas
│   ├── dialects/                # eje 2: sintaxis de shell
│   ├── registry/                # CommandRegistry y contrato
│   ├── selection/               # selección por support()
│   ├── catalog/                 # eje 3: aplicaciones y comandos
│   │   ├── core/                # lectura, escritura, sistema, red, archivos y paquetes POSIX
│   │   ├── apps/                # git, búsqueda, paquetes, toolchains, contenedores y JVM
│   │   ├── shells/              # intérpretes y builtins
│   │   ├── os/                  # Windows, PowerShell, Darwin, BSD, Android y Linux
│   │   └── compat/              # WSL, Wine, Cygwin y wslpath
│   └── paths/                   # eje 1: plataforma, perfil, rutas y secretos
│       ├── platform.ts, platform-groups.ts
│       ├── profile.ts           # PATHEXT, home/config/temp y dialecto por defecto
│       ├── semantics.ts
│       ├── env-paths.ts         # expansión controlada de variables de ruta
│       └── containment.ts
├── shared/
│   ├── config.ts, config-schema.ts, text.ts, time.ts, json.ts, logger.ts
│   ├── i18n/                    # diccionarios es/en y motor de traducción
│   ├── capabilities.ts, capability-labels.ts
│   ├── redaction.ts, version.ts, plugin-version.ts, git.ts, safe-paths.ts, types.ts
│   ├── callback-data.ts        # callback_data y límite de 64 bytes
├── telegram/
│   ├── telegram-adapter.ts, orchestrator.ts, command-bus.ts
│   ├── adapters/                # ChannelPort y NotificationPort de Telegram
│   ├── command-handler.ts, command-registry.ts
│   ├── presentation/            # tarjetas, render HTML, acciones y paginación
│   ├── authorization.ts, formatting.ts, validation.ts, text.ts, types.ts
│   ├── commands/*.command.ts
│   ├── callbacks/
│   ├── services/                # dashboard, menú de comandos, selección
│   └── infrastructure/
├── opencode/
│   ├── opencode-adapter.ts, orchestrator.ts, runtime-event-router.ts
│   ├── adapters/                # RuntimePort y normalizador de eventos
│   ├── ports/                   # NotificationPort del dominio
│   ├── event-handler.ts, event-registry.ts
│   ├── state.ts, labels.ts, payload.ts, types.ts
│   ├── events/*.event.ts
│   ├── forms/                   # tipos y normalización de formularios
│   ├── services/                # árbol, sesiones, permisos, stream y soporte
│   │   ├── session-info.service.ts
│   │   ├── session-prune.service.ts
│   │   ├── experimental-idle.service.ts
│   │   ├── permission-request.service.ts
│   │   ├── permission-audit.service.ts
│   │   ├── permission-session.service.ts
│   │   ├── decision-record.ts
│   │   ├── run-report.service.ts
│   │   └── run-status.service.ts
│   ├── repositories/
│   ├── policy/
│   └── formatting/
└── integrations/opencode-go/
    ├── analysis-prompt.ts
    ├── analysis.service.ts
    ├── client.ts
    └── config.ts
```

## Decisiones de diseño

1. **Kernel sin negocio.** El kernel compone y arranca; no sabe qué es un permiso ni un comando.
2. **Un adaptador, un registro, un orquestador.** OpenCode y Telegram evolucionan por separado.
3. **Un archivo por comando o flujo.** El efecto de cada entrada se revisa en un sitio concreto.
4. **Contextos estrechos.** Los handlers reciben solo lo que necesitan, no el runtime completo.
5. **Utilidades por responsabilidad.** No hay un `utils.ts` genérico que atraiga dependencias.
6. **Estado mutable encapsulado.** Los registros tipados documentan intención, límites y caducidad.
7. **Análisis de comandos agnóstico.** `command-analysis/` no importa de `opencode/`, `telegram/` ni
   `integrations/`. Los adaptadores traducen la solicitud y presentan el resultado.
8. **Catálogo antes que heurística.** Un comando nuevo se declara en `catalog/`; no se usan prefijos sueltos
   al parser. El catálogo separa `os/`, `apps/`, `shells/`, `core/` y `compat/`; `paths/profile.ts` centraliza
   las peculiaridades del SO y `dialects/` solo interpreta sintaxis.
9. **Despacho por evento normalizado.** Varios eventos nativos comparten tipo; la clave añade fase o cambio
   (`step.failed`, `tool.input`, `session.renamed`) para no perder el handler específico.
10. **Bus de comandos.** El canal no decide la precedencia entre formulario, decisión directa, comando o texto
    libre; lo hace `CommandBus`.
11. **Dominio sin payload nativo.** Los adaptadores normalizan permisos, formularios y sesiones a contratos
    tipados. El dominio no recibe el objeto original del runtime.

## Regla de dependencia

```text
shared  <-  command-analysis  <-  opencode (dominio)  <-  telegram (adaptador)  <-  kernel
```

- `contracts/` no importa de ninguna capa del plugin.
- `shared/` no importa de `opencode/`, `telegram/` ni `kernel/`.
- `command-analysis/` no importa de adaptadores ni del kernel.
- `opencode/` no importa de `telegram/`; usa `opencode/ports/notifications.ts`.
- `telegram/` puede importar del dominio para traducir datos, nunca al revés.
- `kernel/` compone y selecciona adaptadores.

`tests/architecture.test.ts` verifica estas reglas sobre el código fuente.

## Costes aceptados

- Más archivos y exports que una implementación monolítica.
- El estado se mantiene en memoria y se reconstruye al arrancar.
- La presentación y la seguridad se mantienen separadas: una tarjeta no decide, solo muestra y delega.
- Los snapshots de permisos decididos no se persisten: priorizan privacidad y limpieza sobre historial eterno.

Los diagramas de secuencia están en [flows.md](flows.md).
