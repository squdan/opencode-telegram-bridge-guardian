# OpenCode Telegram Bridge Guardian

[![CI](https://github.com/squdan/opencode-telegram-bridge-guardian/actions/workflows/security.yml/badge.svg?branch=master)](https://github.com/squdan/opencode-telegram-bridge-guardian/actions/workflows/security.yml)
[![Release](https://img.shields.io/github/v/release/squdan/opencode-telegram-bridge-guardian?label=release&color=blue)](https://github.com/squdan/opencode-telegram-bridge-guardian/releases/latest)
[![License: GPL v3+](https://img.shields.io/badge/License-GPLv3%2B-blue.svg)](LICENSE)
[![Security policy](https://img.shields.io/badge/security-policy-blue.svg)](SECURITY.md)
[![OpenCode](https://img.shields.io/badge/OpenCode-2.3.0%2B-blue)](docs/compatibility.md)
[![AI-assisted](https://img.shields.io/badge/AI--assisted-OpenCode%20%2B%20DeepSeek-blueviolet.svg)](#uso-de-ia)

Plugin servidor de OpenCode V2 que mantiene una sesión de OpenCode supervisable y controlable desde Telegram,
sin convertir el chat en un flujo de mensajes que hay que leer a mano.

- **Compatibilidad:** OpenCode 2.3.0 o superior (plugins V2; validado con 2.4.3).
- **Entorno de referencia:** Windows + WSL; portable a Linux, macOS, BSD, Android/Termux, Cygwin,
  MSYS/Git Bash y Windows nativo. Plataforma y dialecto se detectan por `support()` en tiempo de análisis.
- **Licencia:** GPL-3.0-or-later. Ver [LICENSE](LICENSE) y [NOTICE](NOTICE).
- **Soporte:** mantenimiento por disponibilidad, sin SLA. Ver [SUPPORT.md](SUPPORT.md),
  [SECURITY.md](SECURITY.md) y [docs/diagnostics.md](docs/diagnostics.md).

## Estado

- Versión `1.1.0`; el tag y la release se generan desde `master`.
- CI con typecheck en Linux, Windows y macOS Intel, tests en Linux y auditoría de dependencias.
- CodeQL, dependency review y Dependabot activos.
- Licencia GPL-3.0-or-later.
- Desarrollo asistido por IA y validado con la suite antes de cada release.
- Mantenimiento por disponibilidad, sin SLA. Ver [SUPPORT.md](SUPPORT.md).

## 1. El problema

OpenCode puede ejecutar durante minutos u horas, cambiar de modelo, abrir subagentes, pedir permisos y bloquearse
esperando una decisión. Cuando el operador no está delante del terminal aparecen varios problemas:

- **Falta de contexto:** los mensajes sueltos obligan a reconstruir qué está pasando.
- **Permisos a ciegas:** aprobar desde el móvil sin ver riesgo, alcance y motivo es peligroso.
- **Ruido:** notificar cada evento convierte Telegram en un log que nadie lee.
- **Pérdida de continuidad:** al volver, no se sabe qué se pidió, qué se respondió ni qué quedó pendiente.
- **Decisiones duplicadas:** varias instancias o consumidores del bot pueden responder dos veces al mismo permiso.
- **Confianza mal depositada:** un LLM no debe ser la única autoridad para ejecutar comandos.
- **Datos sensibles:** comandos, rutas, tokens y errores no deberían acabar en un chat sin control.

## 2. La propuesta

El proyecto propone un **puente de supervisión con identidad y límites claros**:

1. **Un panel operativo por solicitud y sesión raíz.** El estado relevante se concentra en un mensaje fijado y
   editado con throttling: ejecución, duración, último paso, pendientes, decisiones, tokens y coste. Al empezar
   otra solicitud se desfija el panel anterior y se fija el nuevo; el anterior conserva su estado final.
2. **Tarjetas accionables, no notificaciones pasivas.** Los permisos y formularios se resuelven con botones,
   comandos o texto, y cada acción se correlaciona con su `requestID`.
3. **Guardian determinista primero.** Un motor de patrones y capacidades calcula riesgo y recomendación local.
   La autoaprobación LLM es opcional, empieza desactivada y nunca puede anular un `denegar` determinista.
4. **Identidad y aislamiento.** Solo el chat autorizado, la allowlist y el workspace permitido pueden operar.
   Los eventos de otras sesiones o workspaces no se mezclan.
5. **Trazabilidad sin secretos.** Se conserva un resumen redactado de cada decisión, nunca el comando completo
   en la tarjeta ni el JSON crudo del input.
6. **Entrega fiable.** Reintentos con backoff, tratamiento de `429` y HTTP 409, y fallback de HTML a texto plano.
7. **Ciclo de vida completo.** Inicio, progreso, cierre único por árbol, error, interrupción, cambio de modelo o
   agente y reconciliación tras reconectar.

### Funcionalidades clave

- **Seguimiento por Telegram:** panel por solicitud, avisos de inicio, progreso, cierre, error, interrupción,
  permisos y formularios. El operador ve el estado del agente sin leer un flujo infinito de mensajes.
- **Análisis local de comandos:** AST real, capacidades, riesgo y recomendación determinista antes de cualquier
  LLM. Es la autoridad para bloquear y la base de la autoaprobación.
- **Autoaprobación con OpenCode Go:** evaluación LLM consultiva, política explícita de capacidades, hash y
  confianza mínima. El LLM solo puede vetar o añadir riesgos; nunca autoriza por sí solo, salvo la excepción
  acotada de `unknown` en el perfil amplio.

La configuración de estas tres piezas está en [docs/environment.md](docs/environment.md).

## 3. Problemas que resuelve

| Problema | Respuesta del proyecto |
|---|---|
| No saber si OpenCode sigue trabajando | Panel «Ahora», duración, actividad, pasos, shells, subagentes y cola |
| Aprobar permisos sin contexto | Tarjeta con intención, riesgo, recomendación local, decisión LLM y motivo |
| Recibir demasiados mensajes | Avisos seleccionables, agrupación de permisos y tarjetas compactas |
| Perder el hilo de una petición | Botones «Mostrar solicitud», «Comprobar estado», «Mostrar resultado» y detalle de decisiones |
| Resolver permisos desde lejos | Botones, `/approve`, `/always`, `/reject`, `/pending` y respuesta `sí/no/siempre` cuando no hay ambigüedad |
| Duplicar decisiones | Lock de instancia, un solo `getUpdates`, offset seguro y correlación por `requestID` |
| Confiar solo en un LLM | Política determinista de capacidades, precheck, hash y confianza mínima |
| Exponer secretos | Redacción centralizada, campos seguros truncados y comando solo bajo demanda |
| Perder eventos o conexión | Reconciliación al arrancar/reconectar, reintentos y watchdog de cierre |
| Mezclar sesiones o workspaces | Estado aislado por sesión, árbol padre-hijo y aislamiento de workspace |

## 4. Puntos fuertes

- **Operación remota real:** no solo notifica; permite seleccionar sesión, enviar prompts, cambiar `plan/build`,
  interrumpir y decidir permisos.
- **Seguridad por capas:** identidad, allowlist, aislamiento de workspace, redacción, análisis AST de comandos y
  política explícita de capacidades.
- **Control del ruido:** el panel concentra el estado y las tarjetas priorizan lo esencial; los detalles se abren
  bajo demanda.
- **Trazabilidad acotada:** auditoría de la solicitud actual, contadores por sesión y detalle de autoaprobaciones
  sin guardar comandos completos en Telegram. Para desarrollo, un informe JSON opcional guarda el comando
  redactado y todos los motivos de cada decisión.
- **Resiliencia:** reintentos, backoff, fallback de formato, tratamiento de conflictos y reconciliación.
- **Localización:** inglés por defecto, castellano automático según el cliente de Telegram y cambio manual
  persistente con `/language`.
- **Configuración visible:** `/config` muestra la configuración efectiva sin exponer credenciales.
- **Extensibilidad ordenada:** kernel agnóstico, contratos de canal/runtime, adaptadores con registro y un archivo
  por comando o flujo.
- **Análisis multi-SO:** dialectos POSIX, fish, csh, PowerShell, pwsh, cmd y Nushell, con detección dinámica
  por `support()`, semántica de rutas por plataforma (WSL, Cygwin, MSYS, Windows, Android) y degradación
  fail-closed. Si el candidato elegido no interpreta el 100% del comando, se conserva `unknown`.

### Alcance y no objetivos

El plugin es un **puente de supervisión y control de permisos**, no un cliente completo de OpenCode. Para no
ampliar la superficie de ataque ni duplicar funciones del servidor, quedan fuera de alcance:

- voz, transcripción, adjuntos, imágenes y navegador de ficheros;
- tareas programadas (OpenCode ya las ofrece);
- revertir o bifurcar sesiones desde Telegram;
- selección de modelo, agente o variantes más allá de `plan`/`build`;
- endpoints HTTP de salud, proxies SOCKS/HTTP y servidores Bot API alternativos;
- más idiomas que `es`/`en` mientras no haya mantenimiento real para ellos.

Una propuesta que cambie este alcance debe abrir una discusión antes de implementarse. La regla es que cada
función nueva venga con su modelo de amenaza, sus tests y su documentación.

## 5. Requisitos

- OpenCode 2.3.0 o superior.
- Un bot de Telegram dedicado.
- Variables de entorno disponibles en el proceso que inicia OpenCode.
- Node.js 22.22.2 o superior solo para desarrollo, `npm run check` y `npm test`.

## 6. Instalación

La distribución es un directorio TypeScript con `index.ts` como entrada. No se publica en npm ni se instala con
`opencode plugin add`.

```bash
# Global
mkdir -p ~/.config/opencode/plugins
cp -r plugins/telegram-bridge-guardian ~/.config/opencode/plugins/

# Solo el proyecto actual
mkdir -p .opencode/plugins
cp -r plugins/telegram-bridge-guardian .opencode/plugins/
```

OpenCode V2 descubre los directorios de `~/.config/opencode/plugins/` y `.opencode/plugins/`. No hace falta
modificar `opencode.json` para cargarlo: una entrada `plugins` que apunta a un archivo suelto se ignora.

La copia manual incluye el fichero `VERSION`, así que no hace falta ejecutar `npm run package` ni ningún
instalador. Solo se necesita el directorio `plugins/telegram-bridge-guardian/`; el resto del repositorio es
para desarrollo, pruebas, CI y documentación. `npm run package` genera `dist/` y el tar.gz para distribuir,
con la licencia y los avisos incluidos.

Si redistribuyes una copia manual del plugin, incluye también `LICENSE`, `NOTICE` y
`THIRD-PARTY-NOTICES.md`.

Para actualizar, sustituye el directorio y reinicia OpenCode (o `opencode service restart`). Debe llegar el
aviso de conexión y aparecer `telegram-notify` en los logs.

Para desactivarlo:

```jsonc
{ "$schema": "https://opencode.ai/config.json", "plugins": ["-telegram-notify"] }
```

Estructura: `plugins/telegram-bridge-guardian/` contiene `contracts/` (canal, runtime y eventos),
`kernel/` (composición y selección de adaptadores), `shared/` (utilidades), `telegram/` (adaptador y comandos),
`opencode/` (eventos y dominio), `integrations/` (OpenCode Go) y `command-analysis/` (análisis genérico de
comandos). El analizador separa sistema operativo, dialecto y aplicación; incluye perfiles de plataforma,
catálogo nativo por SO y aplicaciones JVM (`java`, `javac`, `mvn`, `gradle`, `sbt`). Ver
[ARCHITECTURE.md](ARCHITECTURE.md) y [docs/architecture.md](docs/architecture.md).

## 7. Configuración de Telegram

### 7.1. Crear el bot

1. Abre Telegram y busca **`@BotFather`**.
2. Envía `/newbot`, indica un nombre visible y un username terminado en `bot`.
3. Copia el **HTTP API token**. Es una contraseña de administración: no la publiques ni la subas a Git. Si se
   expone, revócala con `/token` en BotFather.
4. No hace falta configurar el menú con `/setcommands`: el plugin publica la lista completa y configura el botón
   de menú como lista de comandos al arrancar.

### 7.2. Iniciar la conversación y obtener los IDs

Abre `https://t.me/USERNAME_DEL_BOT`, pulsa **Iniciar** o envía `/start`, envía otro mensaje y detén cualquier
otro consumidor del bot. Un bot no puede iniciar una conversación privada por sí solo. Con la API oficial puedes
obtener los IDs sin dejar el token en el historial:

```bash
python3 - <<'PY'
import getpass, json, urllib.request

token = getpass.getpass("Token de BotFather: ").strip()
if not token:
    raise SystemExit("Token vacío")

def call(method):
    with urllib.request.urlopen(f"https://api.telegram.org/bot{token}/{method}", timeout=20) as r:
        return json.loads(r.read().decode())

me = call("getMe")
if not me.get("ok"):
    raise SystemExit("Token no válido")
print(f"Bot: @{me['result'].get('username', 'sin_username')}")
if (call("getWebhookInfo").get("result") or {}).get("url"):
    print("Aviso: webhook activo; el plugin lo elimina al arrancar por defecto")

seen = []
for update in call("getUpdates").get("result", []):
    message = update.get("message") or update.get("edited_message") or {}
    chat, sender = message.get("chat") or {}, message.get("from") or {}
    if chat.get("id") is None or sender.get("id") is None:
        continue
    item = (chat.get("id"), sender.get("id"), chat.get("type"), chat.get("title") or chat.get("username") or "")
    if item not in seen:
        seen.append(item)

if not seen:
    raise SystemExit("Envía /start y otro mensaje al bot y vuelve a intentarlo.")
for chat_id, user_id, chat_type, label in seen:
    print(f"\n{chat_type} · {label or 'sin nombre'}")
    print(f"TELEGRAM_CHAT_ID={chat_id}")
    print(f"TELEGRAM_ALLOWED_USER_IDS={user_id}")
PY
```

| Dato | Variable | Qué representa |
|---|---|---|
| ID del chat | `TELEGRAM_CHAT_ID` | Conversación donde se reciben avisos y desde donde se aceptan comandos |
| ID del usuario | `TELEGRAM_ALLOWED_USER_IDS` | Cuentas autorizadas para enviar comandos y pulsar botones |

En privado suelen coincidir. En un grupo, el chat ID es negativo (`-100...`) y el user ID positivo. No
compartas la salida de `getUpdates`: puede contener nombres, IDs y mensajes.

### 7.3. Guardar las credenciales

Crea el archivo privado (plantilla completa en [`telegram.env.example`](telegram.env.example)):

```bash
mkdir -p ~/.config/opencode
nano ~/.config/opencode/telegram.env
```

```bash
export TELEGRAM_BOT_TOKEN='TOKEN_COMPLETO_ENTREGADO_POR_BOTFATHER'
export TELEGRAM_CHAT_ID='ID_NUMERICO_DEL_CHAT'
export TELEGRAM_ALLOWED_USER_IDS='ID_NUMERICO_DE_TU_USUARIO'
```

```bash
chmod 600 ~/.config/opencode/telegram.env
```

Añade esta línea a `~/.bashrc` o `~/.zshrc` y abre una shell nueva:

```bash
[[ -f "$HOME/.config/opencode/telegram.env" ]] && source "$HOME/.config/opencode/telegram.env"
```

```bash
test -n "$TELEGRAM_BOT_TOKEN" && echo 'TOKEN configurado' || echo 'FALTA TOKEN'
test -n "$TELEGRAM_CHAT_ID" && echo 'CHAT configurado' || echo 'FALTA CHAT'
test -n "$TELEGRAM_ALLOWED_USER_IDS" && echo 'ALLOWLIST configurada' || echo 'FALTA ALLOWLIST'
```

Si OpenCode se inicia desde un acceso directo de Windows, un servicio o un proceso que no hereda el entorno
WSL, no recibirá estas variables.

### 7.4. Grupos y autorización

En grupos se exige allowlist explícita y solo se aceptan mensajes que empiezan por `/`. El texto libre se ignora;
usa `/prompt <texto>`.

1. Añade el bot al grupo y envía `/start@USERNAME_DEL_BOT`.
2. Obtén el `chat.id` del grupo y los `from.id` de las personas autorizadas.
3. Usa el `chat.id` en `TELEGRAM_CHAT_ID` y los IDs positivos en `TELEGRAM_ALLOWED_USER_IDS`.

- El chat entrante debe coincidir exactamente con `TELEGRAM_CHAT_ID`.
- Con allowlist, solo esos remitentes pueden usar comandos y botones.
- En privado sin allowlist, solo se admite el remitente cuyo ID coincide con `TELEGRAM_CHAT_ID`.
- En grupos y supergrupos la allowlist es obligatoria. Usa IDs numéricos, nunca usernames.

## 8. Configuración

### 8.1. Imprescindibles

| Variable | Efecto |
|---|---|
| `TELEGRAM_BOT_TOKEN` | Token de BotFather |
| `TELEGRAM_CHAT_ID` | Chat de destino y origen autorizado |
| `TELEGRAM_ALLOWED_USER_IDS` | IDs autorizados separados por comas |

Sin estas tres variables el plugin no puede operar. `GUARDIAN_CHANNEL` y `GUARDIAN_RUNTIME` tienen valores por
defecto (`telegram` y `opencode`) y solo se tocan al cambiar de adaptador.

### 8.2. Recomendadas para casi todos

| Variable | Efecto | Predeterminado |
|---|---|---:|
| `TELEGRAM_ENABLE_TWO_WAY_CHAT` | Activa el polling y los comandos entrantes. Desactivado por defecto: actívalo solo si aceptas control remoto | `false` |
| `GUARDIAN_LOCALE` | Fuerza `es` o `en` y desactiva la detección automática del cliente de Telegram | `en` |
| `GUARDIAN_TIMEZONE` | Zona horaria de las fechas; vacío = la del sistema | vacío |
| `TELEGRAM_DASHBOARD_ENABLED` | Publica un panel por solicitud de cada sesión raíz | `true` |
| `TELEGRAM_DASHBOARD_PIN` | Fija el panel de la solicitud actual si el bot puede | `true` |
| `GUARDIAN_LOG_DIR` | Directorio del registro de aplicación. Vacío = sin registro en fichero | vacío |
| `GUARDIAN_LOG_LEVEL` | Nivel de log: `debug`, `info`, `warn` o `error` | `error` |
| `GUARDIAN_PERMISSION_REPORT_DIR` | Directorio del informe JSON por run con solicitudes de permiso. Vacío = desactivado | vacío |
| `OPENCODE_API_KEY` | Token de OpenCode Go. Vacío desactiva el análisis y la autoaprobación | vacío |
| `OPENCODE_MODEL` | Código (`id`) del modelo de análisis. Vacío pide elegirlo por Telegram | vacío |

`GUARDIAN_LOG_DIR` y `GUARDIAN_PERMISSION_REPORT_DIR` son la vía recomendada para adjuntar información a un
issue. Usa directorios separados, fuera del repositorio, y revisa los ficheros antes de compartirlos. El
procedimiento está en [docs/diagnostics.md](docs/diagnostics.md).

La autoaprobación con OpenCode Go necesita `OPENCODE_API_KEY` y un modelo validado. El modelo se elige por
Telegram si `OPENCODE_MODEL` está vacío. La autoaprobación no se activa por entorno: se activa y configura
desde Telegram con `/autoaprobar` o los botones de la tarjeta de conexión. El resto de variables de contexto
(`OPENCODE_LLM_*`) son opcionales.

### 8.2.1. Ajustes de uso y seguridad

Las notificaciones, el panel, las rutas seguras, los toolchains, los límites de permisos y las variables
avanzadas están en la referencia canónica: [docs/environment.md](docs/environment.md). `README.md` solo
resume lo que se toca al instalar.

No cambies `GUARDIAN_SAFE_PATHS` por rutas amplias, no actives el control remoto sin allowlist y no actives la
autoaprobación amplia en workspaces que no controles. La política determinista sigue siendo la que autoriza.

El control remoto está desactivado por defecto: activa `TELEGRAM_ENABLE_TWO_WAY_CHAT=true` de forma explícita si
quieres aceptar comandos, prompts y decisiones de permisos desde Telegram. Sin esa variable el plugin solo envía
notificaciones.

La autoaprobación LLM no se activa con variables de entorno: empieza desactivada y se ofrece con tres botones,
`✅ Activar` (solo lectura), `🟡 Activar: permitir riesgo medio` (lectura, edición, tests, instalación y
ejecución) y `🟠 Activar: permitir ejecución y red` (añade borrado acotado, shell, código inline y red revisados
por el LLM), o con `/autoaprobar on [categorías]` / `/autoaprobar amplio`. La política y las categorías se
gestionan desde Telegram y quedan auditadas. La autoaprobación no caduca por tiempo ni tiene límite de
frecuencia: permanece activa hasta reiniciar el plugin, cambiar de modelo LLM, desactivarla o perder OpenCode Go.
Las autoaprobaciones se contabilizan siempre en el panel, `/audit` y el informe de permisos, pero por defecto no
generan un aviso en el chat. Define `GUARDIAN_NOTIFY_ON_AUTO_APPROVE=true` para recibirlos.

El idioma se resuelve al arrancar antes de enviar el primer mensaje: se respeta `GUARDIAN_LOCALE`, después la
elección guardada con `/language` y, si no existe, el último idioma visto del cliente de Telegram. El código
regional (`es-ES`, `en-US`) se normaliza; `/language auto` vuelve a la detección automática. El aviso de conexión
incluye un botón para cambiar al idioma contrario sin esperar a otro mensaje. `/config` muestra el origen del
idioma.

### 8.3. Ver la configuración efectiva

`/config` muestra en Telegram la configuración que está aplicando el proceso:

- idioma, zona horaria, versión y workspace;
- avisos activos y desactivados;
- chat bidireccional y panel;
- aislamiento, rutas seguras, toolchains y límites de permisos;
- estado de autoaprobación y análisis LLM;
- diagnóstico y soporte: directorio de logs, nivel y directorio del informe;
- presencia de credenciales, sin mostrar su valor.

Los secretos nunca se imprimen. Los cambios de entorno se aplican al reiniciar OpenCode. La referencia completa
está en [docs/environment.md](docs/environment.md) y los ajustes internos en
[docs/advanced-config.md](docs/advanced-config.md).

### 8.4. OpenCode Go (opcional, pero clave para la autoaprobación)

`OPENCODE_API_KEY` activa el análisis y la autoaprobación; `OPENCODE_MODEL` fija el modelo. Si el modelo está
vacío, el plugin pide elegirlo por Telegram. La autoaprobación sigue desactivada hasta que el operador la
activa desde el chat. El contexto (`OPENCODE_LLM_*`) y los límites del cliente están en
[docs/environment.md](docs/environment.md#5-opencode-go).

Ejemplo mínimo:

```bash
export TELEGRAM_ENABLE_TWO_WAY_CHAT='false' # cámbialo a true solo si aceptas control remoto
export GUARDIAN_NOTIFY_ON_PROGRESS='false'
export OPENCODE_API_KEY='<token-de-opencode-go>'
```

Reinicia OpenCode después de cambiar variables: pertenecen al proceso.

### 8.5. Adaptadores de canal y runtime

El plugin separa el **canal** (Telegram) del **runtime** (OpenCode) mediante
contratos comunes. Los valores por defecto son `GUARDIAN_CHANNEL=telegram` y
`GUARDIAN_RUNTIME=opencode`. La selección es estática y fail-closed: si se pide
un adaptador no compilado, el plugin no arranca y explica qué valores hay.

```bash
export GUARDIAN_CHANNEL='telegram'
export GUARDIAN_RUNTIME='opencode'
```

Los contratos viven en `contracts/` y las implementaciones en
`telegram/adapters/` y `opencode/adapters/`. Añadir un canal o runtime no
requiere tocar el dominio ni el analizador; ver
[docs/how-to/add-channel.md](docs/how-to/add-channel.md),
[docs/how-to/add-runtime.md](docs/how-to/add-runtime.md) y
[docs/reference/adapters.md](docs/reference/adapters.md).

### 8.6. Ajustes avanzados

Los timeouts, límites, reintentos y ajustes internos se documentan en
[docs/advanced-config.md](docs/advanced-config.md). `/config` muestra los que afectan al uso diario.

### 8.7. Diagnóstico y soporte

`GUARDIAN_PERMISSION_REPORT_DIR` escribe un JSON por run con solicitudes de permiso: comando redactado, hash,
análisis local, evaluación LLM, política y resultado real. Los runs sin solicitudes no generan fichero.

`GUARDIAN_LOG_DIR` escribe un `.log` por sesión y solicitud, con la misma redacción de secretos y permisos
`0600`. Respeta `GUARDIAN_LOG_LEVEL`.

Ambos son opcionales. Para adjuntarlos a un issue, sigue [docs/diagnostics.md](docs/diagnostics.md): usa
directorios separados fuera del repositorio, sube el nivel a `warn` o `debug` durante la reproducción y no
compartas tokens, IDs de chat ni secretos. `/config` muestra el directorio efectivo y el nivel de log.

## 9. Comandos

| Comando | Acción |
|---|---|
| `/help`, `/start` o `/ayuda` | Ayuda y lista de comandos |
| `/config` o `/configuracion` | Configuración efectiva del plugin, sin secretos |
| `/new [título]` o `/nueva [título]` | Crea una sesión y la selecciona |
| `/sessions` | Últimas sesiones raíz del workspace actual, con estado, `📂` workspace y botones |
| `/use <id>` | Verifica y selecciona una sesión |
| `/prompt <texto>` o `/p <texto>` | Envía una instrucción a la sesión seleccionada |
| `/mode` o `/modo` | Muestra el modo actual y botones Plan/Build para cambiarlo |
| `/mode plan` / `/mode build` | Cambia de modo si el árbol está inactivo |
| `/interrupt` | Solicita interrumpir la sesión seleccionada |
| `/pending` | Bandeja accionable de permisos pendientes, con botones para decidir o ver detalles |
| `/approve <id>` | Aprueba una vez el grupo indicado |
| `/always <id>` | Elige `always`; OpenCode decide y persiste el patrón |
| `/reject <id>` | Rechaza el grupo indicado |
| `/autoaprobar` | Gestiona la política de autoaprobación LLM (`on`, `off`, categorías, `medio`, `amplio`, `status`) |
| `/audit [n]` / `/audit policy` | Sesiones activas y auditoría de su última petición / cambios de política |
| `/language [es\|en\|auto]`, `/lang`, `/idioma` | Cambia el idioma, lo recuerda o vuelve a la detección automática |

El menú de Telegram se publica al arrancar con todos los comandos anteriores y se configura explícitamente como
lista de comandos. No depende de una configuración antigua de BotFather.

`/mode` usa `ctx.session.switchAgent` y solo permite `plan` y `build`. Si la sesión o cualquier subagente tiene
ejecución, shell, entrada en cola, permiso o formulario pendiente, el cambio se rechaza.

Puedes responder `sí`, `siempre` o `no` sin identificador **solo si hay exactamente un grupo pendiente**. En
privado, el texto libre se envía como prompt; en grupos se ignora y debes usar `/prompt`.

## 10. Política de permisos

### 10.1. Autoaprobación asistida por OpenCode Go

**Desactivada por defecto en cada arranque y al cambiar de modelo LLM.** No se activa con variables de
entorno. Si OpenCode Go está conectado y hay un modelo validado, el plugin muestra tres botones:
`✅ Activar` (solo lectura, riesgo bajo), `🟡 Activar: permitir riesgo medio` (lectura, edición, tests/build,
instalación de dependencias y ejecución de scripts/binarios del proyecto) y `🟠 Activar: permitir ejecución y
red` (añade borrado acotado, shell, código inline y red, siempre con revisión del LLM). Si no se pulsa ninguno,
el flujo manual sigue igual.

El perfil medio sigue bloqueando borrado, shell arbitrario, red explícita, configuración, secretos, rutas fuera
del workspace y capacidades desconocidas. El perfil amplio permite borrados y código inline, pero solo si el LLM
los considera no dañinos y con confianza suficiente. También puede autoaprobar un `unknown` local si el LLM lo
aprueba con confianza ≥ 0,85 configurable con `GUARDIAN_WIDE_UNKNOWN_MIN_CONFIDENCE_PERCENT` (80–100), el hash coincide y no añade capacidades fuera de lectura/estructura; el informe
lo marca como `wideUnknownAutoApproval`. Sigue bloqueando secretos, rutas externas, configuración, publicación,
privilegios, discos y apagado. Un `proc.exec` sin contexto de proyecto (por ejemplo `ssh` o `find -exec`) sigue
siendo manual. Ninguno de los perfiles es un sandbox: úsalos solo en proyectos de confianza.
La política determinista sigue siendo la que autoriza y el LLM solo puede vetar o añadir capacidades, salvo esa
excepción acotada de `unknown`.

Al activarla, cada `permission.asked` se evalúa antes de publicar la tarjeta:

1. El motor determinista calcula la decisión local y las capacidades.
2. Con autoaprobación activa, el LLM analiza la solicitud aunque el motor local ya la haya bloqueado; su
   resultado es consultivo y se muestra en la tarjeta.
3. El LLM devuelve JSON con decisión, confianza, riesgos adicionales, hash y motivo. No repite la lista local
   de capacidades: solo añade riesgos concretos que el AST no haya cubierto. El comando que se envía está
   redactado; el hash cubre exactamente ese texto redactado y el valor original nunca sale del proceso.
4. Solo se autoaprueba si el precheck local es conforme, el LLM aprueba con confianza suficiente, el hash
   coincide y todas las capacidades locales y los riesgos adicionales están dentro de la política.
5. Cualquier `denegar` local, precheck no conforme, `NO`, respuesta ambigua, hash distinto o fallo deja la
   solicitud para decisión manual con el motivo visible.

La confianza mínima general es `0,80`. Para `unknown` en el perfil amplio se exige
`max(0,80, GUARDIAN_WIDE_UNKNOWN_MIN_CONFIDENCE_PERCENT / 100)`, con `85` por defecto. El análisis local es la
autoridad para capacidades estructurales (`unknown`,
`outside.workspace`, `env.path`, `tests`, `runtime`…); el LLM solo puede recomendar veto o añadir riesgos
concretos como red, secretos, escritura, borrado, instalación, publicación o privilegios. Así se evita que el
modelo bloquee comandos de proyecto por repetir capacidades que ya ha resuelto el AST. El análisis del LLM se
mantiene también cuando el análisis local deniega o bloquea: sirve como segunda opinión para detectar errores
del analizador local y dar contexto al usuario. Un veto del LLM es consultivo y nunca se convierte en una
denegación automática; la decisión final sigue siendo manual.

La autoaprobación nunca usa `always`, nunca ejecuta comandos y deja un aviso visible. No caduca por tiempo:
permanece activa hasta reiniciar el plugin, cambiar de modelo, perder OpenCode Go o desactivarla manualmente.
Si no está efectiva, la tarjeta indica el motivo real y no simula una evaluación LLM que no se ha realizado.
Si OpenCode Go rechaza la suscripción o el token (`401/403/402`), se desactiva inmediatamente. Los timeouts,
errores de red, `429`, `5xx` o respuestas ambiguas avisan y pasan a decisión manual; tras 3 fallos consecutivos
se desactiva.

### 10.2. Decisión local por patrones

Cada tarjeta muestra la decisión local informativa: `aprobar una vez`, `aprobar siempre` o `denegar`, con el
nivel de riesgo y el motivo. Si la autoaprobación está activa, la tarjeta muestra también la **decisión del LLM**
(aprobar/rechazar/sin decisión clara, confianza y motivo) y el **motivo por el que no se autoaprobó**, sin
necesidad de pulsar «Analizar solicitud». El LLM es consultivo: no puede desbloquear un `denegar` local ni
provocar un rechazo automático; cuando recomienda rechazar, la solicitud sigue pendiente para decisión manual.

El motor analiza la acción, los recursos, el comando y los patrones que OpenCode propone guardar. Deniega
patrones claramente peligrosos: borrados recursivos de raíces amplias, acceso a secretos, exfiltración,
escalada de privilegios, ejecución remota, operaciones Git destructivas, publicaciones, escrituras fuera del
workspace y comandos compuestos o dinámicos no verificables. También deniega opciones que convierten una lectura
aparente en ejecución de otro programa (`rg --pre`, `sort --compress-program`, `git --ext-diff`, `sed -f`/`e`,
pagers, hooks, preprocesadores) y variables de entorno que alteran el comando (`GIT_EXTERNAL_DIFF`, `LD_PRELOAD`,
`NODE_OPTIONS`, `BASH_ENV`, etc.). Ante cualquier ambigüedad recomienda `una vez`.

El plugin calcula además un conjunto de **capacidades** (`fs.read`, `fs.write`, `fs.delete`, `fs.meta`,
`proc.exec`, `proc.privileged`, `net.outbound`, `net.listen`, `tests`, `runtime`, `pkg.install`, `pkg.publish`,
`git.read`, `git.write`, `system.config`, `system.power`, `disk.destroy`, `env.read`, `env.write`, `env.path`,
`secrets.read`, `outside.workspace`, `unknown`). En Telegram se muestran con etiquetas humanas: «leer archivos»,
«ejecutar procesos», «usar toolchain/PATH», «no verificable»… La autoaprobación nunca se basa en «el motor no lo
denegó»: exige que una política explícita permita todas las capacidades locales. `secrets.read`,
`outside.workspace`, `git.write` y el resto de capacidades críticas no se autoaprueban nunca. `unknown` solo se
autoaprueba en el perfil amplio con la excepción acotada descrita en la sección 10.1: confianza suficiente,
hash correcto, comando completo y ninguna capacidad peligrosa añadida.

Las lecturas de Git (`status`, `log`, `diff`, `show`, consulta de configuración, listado de ramas, etiquetas,
remotos, worktrees, reflog, stash y notas) producen `git.read` y pueden autoaprobarse según la política. Las
escrituras de Git producen `git.write` y nunca se autoaprueban. Los metadatos de `.git` no se consideran
secretos por sí solos; solo las credenciales explícitas de Git, como `.git-credentials` o claves sensibles de
configuración, producen `secrets.read`. Una acción `external_directory` sin ruta verificable dentro del
workspace o de las rutas seguras añade `outside.workspace` y `unknown` y no se autoaprueba.

El código inline (`node <<EOF`, `python - <<PY`, `bash -c`), los loaders personalizados y las regiones que el
analizador no puede verificar siguen siendo manuales. La tarjeta explica que deben moverse a un script del
proyecto (`package.json`) para que el análisis pueda inspeccionarlos. Un `PATH` declarado en
`GUARDIAN_TOOLCHAIN_PATHS` deja de generar `env.path`; uno no declarado sigue bloqueando.

Los envoltorios habituales de tests/build no generan falsos positivos: `cd` dentro de rutas permitidas,
tuberías y `&&` de comandos ya analizados, `2>&1`, `>/dev/null` y `find` como lectura. Los heredocs se entienden:
el cuerpo de un intérprete no-shell (`python3`, `node`, etc.) no se segmenta como shell y el intérprete se marca
como `proc.exec`; el cuerpo enviado a un shell (`bash <<EOF`, `cat <<EOF | bash`) sí se analiza como shell. Se
mantienen bloqueados los intérpretes, `xargs`, `find -exec`, variables de entorno peligrosas, red, borrado,
escritura fuera de rutas permitidas y comandos desconocidos. El análisis se hace sobre el AST real, no por
prefijos: `$(...)`, subshells, grupos, `if`, `for`, `while` y `case` no ocultan comandos. Los directorios de
`PATH` se consideran rutas de búsqueda de ejecutables: un `PATH` no declarado genera `env.path` (categoría
`toolchain`), no `outside.workspace`; `$PATH` es una referencia conocida. Las rutas externas de datos siguen
bloqueadas y las tarjetas incluyen pistas para `proc.exec`, `env.path` y `outside.workspace`.

Si «Siempre» no está disponible, la tarjeta muestra un único motivo y cita los patrones concretos que lo
impiden, por ejemplo `npm run check *` o `npm test *`. No afirma que OpenCode no propuso patrones cuando sí lo
hizo, y no repite un aviso genérico al pie.

### 10.3. Tarjetas de permiso

- La tarjeta compacta muestra intención, acción, riesgo, recomendación local, decisión LLM y motivo de bloqueo.
- El comando no aparece en la tarjeta principal; se abre con «🔎 Comando», redactado y truncado.
- «📄 Detalles» abre los análisis local y LLM, el hash y los patrones de «Siempre».
- «🔎 Comando» muestra el comando redactado y permite pedir un análisis LLM directamente desde esa vista.
- La tarjeta se edita al decidir: retira los botones de decisión y muestra el resultado real de OpenCode con
  accesos de auditoría.
- Cuando una solicitud ya se ha aprobado o rechazado, la tarjeta de decisión conserva botones de detalles,
  comando y repetir análisis. Esos botones siguen funcionando sobre el snapshot hasta que empiece otra petición
  o se reinicie el plugin; no caducan por tiempo.
- El cierre, el panel y «Comprobar estado» muestran los contadores de decisiones y un botón de auditoría cuando
  existen.
- Si Telegram no está disponible, la tarjeta crítica se reintenta; un fallo transitorio no la descarta.

## 11. Historial y auditoría

- `/audit` muestra las sesiones activas con un botón por sesión. Al elegir una, devuelve un resumen global de su
  última petición y una lista compacta paginada de decisiones (9 por página) con un botón por decisión. Cada
  botón abre el detalle con comando resumido, decisión local, decisión del LLM, motivos, capacidades y hash.
  Se conserva hasta que esa sesión inicie otra petición o se reinicie el plugin.
- `/audit policy` muestra los cambios de política de autoaprobación.
- El panel muestra contadores de decisiones manuales, automáticas y rechazadas por sesión, y botones para la
  solicitud original y la auditoría.
- La auditoría guarda riesgo, decisión local, LLM, motivo, capacidades y hash; nunca el comando completo.
- Al iniciar una nueva petición se limpia el historial visible de esa sesión: auditoría de solicitud, decisiones,
  botones de solicitud/resultado y snapshots de permisos decididos.
- Al parar el plugin se limpia todo el historial en memoria. No se persiste en disco.
- Los permisos y formularios que siguen pendientes no se borran al iniciar una petición: siguen siendo
  accionables.

## 12. Formularios y preguntas

OpenCode puede pedir datos con formularios. El plugin notifica la interacción, publica opciones y permite
responder por Telegram cuando el campo es seguro. Los campos externos, tipos desconocidos o eventos sin
`sessionID`/ID verificable se derivan a OpenCode; no se simulan respuestas.

Si la pregunta bloquea el cierre y ya existe texto del asistente, se publica antes un aviso «📄 Resultado
disponible» con el botón «Mostrar resultado». La solicitud sigue abierta.

## 13. Análisis opcional con OpenCode Go

Si `OPENCODE_API_KEY` está configurado, se puede elegir un modelo desde Telegram. El análisis manual:

- es informativo: no ejecuta comandos ni aprueba permisos;
- recibe el resumen redactado, las capacidades, la solicitud original y, si aplica, el turno anterior del plan;
- devuelve decisión, confianza, capacidades, hash y motivo;
- se degrada a texto plano si Telegram rechaza el HTML.

La autoaprobación usa el mismo modelo, pero la autorización real es la política determinista de capacidades. El
LLM solo puede vetar o añadir capacidades.

## 14. Progreso y cierre

- El panel incluye «📝 Mostrar solicitud» y «🛡️ Auditoría». Si el panel está desactivado, el aviso de inicio
  conserva «📝 Mostrar solicitud» y «⏳ Comprobar estado».
- El progreso se envía solo cuando hay texto intermedio y el operador lo ha activado.
- El cierre se emite una vez por árbol: espera a la raíz, subagentes, shells, entradas en cola, permisos y
  formularios.
- `session.idle` y `session.status` no se tratan como éxito. La señal de éxito es
  `session.execution.succeeded`, con ventana de quietud y watchdog.
- El mensaje de cierre incluye «📄 Mostrar resultado» para recuperar la respuesta final.
- Un nuevo paso o actividad reinicia la ventana; error e interrupción tienen su propio estado.

## 15. Seguridad y privacidad

- Solo el chat autorizado y la allowlist pueden operar.
- Los eventos de sesiones de otro workspace se ignoran.
- Todo mensaje pasa por redacción de secretos y saneamiento de controles bidi/zero-width.
- Las tarjetas muestran campos seguros truncados; el JSON crudo del input no se envía.
- El comando completo solo se muestra en la vista explícita `🔎 Comando`.
- Los snapshots de permisos decididos solo viven en memoria durante la petición actual.
- El análisis con OpenCode Go es opcional y no recibe credenciales.
- Los procesos auxiliares no heredan secretos del proceso principal.

Quien controle la cuenta de Telegram autorizada o el token del bot puede controlar el agente en la medida en que
el plugin lo permita. Protege ambos como credenciales de administración. Ver [SECURITY.md](SECURITY.md).

## 16. Diagnóstico

| Síntoma | Comprobación |
|---|---|
| No llega nada | Token, chat ID, red y logs `telegram-notify` |
| El bot no responde a comandos | `TELEGRAM_ENABLE_TWO_WAY_CHAT=true`, allowlist y polling |
| El menú no muestra comandos | Reinicia OpenCode; el plugin republica la lista completa |
| Conflicto HTTP 409 | Otra instancia o webhook usa el bot; revisa `/config` y el panel |
| Permiso sin botones | Chat bidireccional desactivado, resultado incierto o token caducado |
| El idioma no cambia | `GUARDIAN_LOCALE` fuerza el idioma; `/language` no lo pisa |
| El panel no se actualiza | `TELEGRAM_DASHBOARD_ENABLED`, permisos de fijado y logs |
| El informe de permisos no aparece | `/config` debe mostrar la ruta absoluta; la variable tiene que estar en el proceso de OpenCode, no solo en otra shell. Busca `Informe de permisos activo` en el log. Un run sin permisos no genera ningún JSON |
| No aparecen logs | `GUARDIAN_LOG_DIR` debe estar en el proceso de OpenCode; reinicia después del cambio. El nivel por defecto `error` solo escribe errores |
| No se ve el comando completo | Usa «🔎 Comando»; la tarjeta principal lo oculta por seguridad |

El panel muestra el estado de la sesión, la actividad, las decisiones y la autoaprobación. `/config` muestra
la configuración efectiva y la sección «Diagnóstico y soporte».

Si abres un issue, adjunta información útil y redactada:

1. Activa `GUARDIAN_LOG_DIR` y `GUARDIAN_PERMISSION_REPORT_DIR` en directorios separados, fuera del
   repositorio.
2. Sube `GUARDIAN_LOG_LEVEL` a `warn` o `debug` solo durante la reproducción.
3. Reinicia OpenCode y reproduce el problema una vez.
4. Adjunta los `.log` y el `.json` del run, si existe.
5. Revisa rutas, títulos y fragmentos de comandos. No adjuntes tokens, IDs de chat, `.env`, `telegram.env`,
   `service.json` ni secretos.

El procedimiento completo está en [docs/diagnostics.md](docs/diagnostics.md).

## 17. Desarrollo

```bash
npm ci              # instala las dependencias del lockfile
npm run check       # TypeScript sin emitir
npm run check:contracts # TypeScript de contracts/ con exactOptionalPropertyTypes
npm run check:tests # TypeScript de los tests
npm test            # tests con Node test runner
npm run package     # copia a dist/ y genera un tar.gz con licencia y avisos
npm audit --omit=dev --audit-level=high   # auditoría de runtime, bloqueante
npm audit --audit-level=critical          # críticos de desarrollo, bloqueante
npm audit --audit-level=high              # altos de desarrollo, informativo
```

Las reglas operativas para agentes, el presupuesto de permisos y el flujo de análisis de informes de
permisos están en [AGENTS.md](AGENTS.md).

Los tests cubren i18n, presentación, permisos, auditoría, redacción, análisis de comandos, rutas seguras,
cliente de Telegram y flujos de eventos. La documentación técnica está en [docs/](docs/); empieza por
[docs/index.md](docs/index.md). Las guías de [tests](docs/testing.md) y
[traducciones](docs/i18n.md) explican cómo añadir cobertura y textos sin romper los contratos.

## Uso de IA

El proyecto se desarrolla con asistencia de **OpenCode** y modelos como **DeepSeek** para redactar y revisar
código, documentación y pruebas. Todo cambio se valida con `npm run check`, `npm run check:tests`, `npm test`,
las auditorías de dependencias y `npm run package`. Las reglas de trabajo están en [AGENTS.md](AGENTS.md).

No se publican conversaciones ni datos de sesiones; la asistencia se limita al desarrollo y la revisión.

## 18. Licencia, comunidad y referencias

- [LICENSE](LICENSE), [NOTICE](NOTICE) y [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md).
- [CHANGELOG.md](CHANGELOG.md).
- [SECURITY.md](SECURITY.md) y [PRIVACY.md](PRIVACY.md).
- [CONTRIBUTING.md](CONTRIBUTING.md), [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md) y [SUPPORT.md](SUPPORT.md).
- [Variables de entorno](docs/environment.md) y [diagnóstico](docs/diagnostics.md).
- [Guía del repositorio](docs/repository.md): publicación, configuración de GitHub y release.
- [OpenCode V2 plugins](https://opencode.ai/v2/docs/build/plugins/).
- [OpenCode Server plugins](https://opencode.ai/docs/build/plugins/server/).
- [Telegram Bot API](https://core.telegram.org/bots/api).
