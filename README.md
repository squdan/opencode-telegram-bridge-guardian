# OpenCode Telegram Bridge Guardian

[![CI](https://github.com/squdan/opencode-telegram-bridge-guardian/actions/workflows/security.yml/badge.svg?branch=master)](https://github.com/squdan/opencode-telegram-bridge-guardian/actions/workflows/security.yml)
[![Release](https://img.shields.io/github/v/release/squdan/opencode-telegram-bridge-guardian?label=release)](https://github.com/squdan/opencode-telegram-bridge-guardian/releases/latest)
[![License](https://img.shields.io/badge/License-GPLv3%2B-blue)](LICENSE)
[![Security policy](https://img.shields.io/badge/security-policy-blue)](SECURITY.md)
[![OpenCode](https://img.shields.io/badge/OpenCode-2.3.0%2B-blue)](docs/compatibility.md)

Plugin servidor de OpenCode V2 que mantiene una sesión de OpenCode supervisable y controlable desde Telegram,
sin convertir el chat en un flujo de mensajes que hay que leer a mano.

- **Compatibilidad:** OpenCode 2.3.0 o superior (plugins V2; validado con 2.4.3).
- **Entorno de referencia:** Windows + WSL; portable a Linux, macOS, BSD, Android/Termux, Cygwin,
  MSYS/Git Bash y Windows nativo.
- **Versión:** `1.1.0`.
- **Licencia:** GPL-3.0-or-later. Ver [LICENSE](LICENSE), [NOTICE](NOTICE) y
  [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md).
- **Soporte:** mantenimiento por disponibilidad, sin SLA. Ver [SUPPORT.md](SUPPORT.md),
  [SECURITY.md](SECURITY.md) y [docs/diagnostics.md](docs/diagnostics.md).

## Qué ofrece

- **Seguimiento por Telegram:** panel por solicitud, avisos de inicio, progreso, cierre, error, interrupción,
  permisos y formularios.
- **Análisis local de comandos:** AST real, capacidades, riesgo y recomendación determinista antes de cualquier
  LLM. Es la autoridad para bloquear y la base de la autoaprobación.
- **Autoaprobación con OpenCode Go:** evaluación LLM consultiva, política explícita de capacidades, hash y
  confianza mínima. El LLM puede recomendar veto o añadir capacidades; nunca autoriza por sí solo ni provoca
  una denegación automática.
- **Identidad y aislamiento:** solo el chat autorizado, la allowlist y el workspace permitido pueden operar.
- **Trazabilidad sin secretos:** resumen redactado de cada decisión, sin comando completo en la tarjeta ni JSON
  crudo del input.
- **Entrega fiable:** reintentos con backoff, tratamiento de `429` y HTTP 409 y fallback de HTML a texto plano.

Los detalles de arquitectura, análisis, política y flujos están en [docs/index.md](docs/index.md). El mapa de
documentación es la entrada recomendada para ampliar cualquier área.

### Alcance y no objetivos

El plugin es un **puente de supervisión y control de permisos**, no un cliente completo de OpenCode. Quedan
fuera de alcance la voz, adjuntos, navegador de archivos, tareas programadas, revertir o bifurcar sesiones,
selección de modelo fuera de `plan`/`build`, endpoints HTTP de salud, proxies y más idiomas que `es`/`en`.

Una propuesta que cambie este alcance debe abrir una discusión antes de implementarse. Cada función nueva
incluye su modelo de amenaza, sus tests y su documentación.

## Requisitos

- OpenCode 2.3.0 o superior.
- Un bot de Telegram dedicado.
- Variables de entorno disponibles en el proceso que inicia OpenCode.
- Node.js 22.22.2 o superior solo para desarrollo, `npm run check` y `npm test`.

## Instalación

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

La copia manual incluye `VERSION`; no hace falta ejecutar `npm run package` ni ningún instalador. `npm run
package` genera `dist/` y el tar.gz para distribuir, con licencia y avisos incluidos. Si redistribuyes una copia
manual, incluye también `LICENSE`, `NOTICE` y `THIRD-PARTY-NOTICES.md`.

Para actualizar, sustituye el directorio y reinicia OpenCode (o `opencode service restart`). Debe llegar el
aviso de conexión y aparecer `telegram-notify` en los logs.

Para desactivarlo:

```jsonc
{ "$schema": "https://opencode.ai/config.json", "plugins": ["-telegram-notify"] }
```

La estructura del plugin vive en `plugins/telegram-bridge-guardian/`: `contracts/`, `kernel/`, `shared/`,
`telegram/`, `opencode/`, `integrations/` y `command-analysis/`. Ver [ARCHITECTURE.md](ARCHITECTURE.md) y
[docs/architecture.md](docs/architecture.md).

## Configuración de Telegram

### Crear el bot y obtener los IDs

1. Abre Telegram, busca `@BotFather` y envía `/newbot`.
2. Copia el token HTTP API; es una credencial de administración. Si se expone, revócala con `/token`.
3. Abre el chat del bot, envía `/start` y otro mensaje. Un bot no puede iniciar una conversación privada.
4. Obtén `TELEGRAM_CHAT_ID` y `TELEGRAM_ALLOWED_USER_IDS` sin dejar el token en el historial. No compartas la
   salida de `getUpdates`: puede contener nombres, IDs y mensajes.
5. Guarda las credenciales en un archivo privado, por ejemplo `~/.config/opencode/telegram.env`, con permisos
   `600`. La plantilla está en [`telegram.env.example`](telegram.env.example).

En grupos se exige allowlist explícita y solo se aceptan mensajes que empiezan por `/`. El chat entrante debe
coincidir exactamente con `TELEGRAM_CHAT_ID`; usa IDs numéricos, nunca usernames.

### Variables imprescindibles

| Variable | Efecto |
|---|---|
| `TELEGRAM_BOT_TOKEN` | Token de BotFather |
| `TELEGRAM_CHAT_ID` | Chat de destino y origen autorizado |
| `TELEGRAM_ALLOWED_USER_IDS` | IDs autorizados separados por comas |

Sin estas tres variables el plugin no puede operar. `GUARDIAN_CHANNEL` y `GUARDIAN_RUNTIME` tienen valores por
defecto (`telegram` y `opencode`). La referencia completa de variables, valores por defecto y niveles está en
[docs/environment.md](docs/environment.md).

### Ajustes recomendados

- `TELEGRAM_ENABLE_TWO_WAY_CHAT`: desactivado por defecto; actívalo solo si aceptas control remoto.
- `GUARDIAN_LOCALE`: fuerza `es` o `en`; `/language` cambia el idioma y `/language auto` vuelve a la detección
  automática.
- `GUARDIAN_LOG_DIR`, `GUARDIAN_LOG_LEVEL` y `GUARDIAN_PERMISSION_REPORT_DIR`: diagnóstico opcional. Usa
  directorios separados fuera del repositorio y revisa los ficheros antes de compartirlos.
- `OPENCODE_API_KEY` y `OPENCODE_MODEL`: habilitan el análisis y la autoaprobación con OpenCode Go. La
  autoaprobación sigue desactivada hasta que el operador la activa desde Telegram.

`/config` muestra la configuración efectiva del proceso sin imprimir secretos. Los cambios de entorno se
aplican al reiniciar OpenCode.

## Comandos

| Comando | Acción |
|---|---|
| `/help`, `/start` o `/ayuda` | Ayuda y lista de comandos |
| `/config` o `/configuracion` | Configuración efectiva del plugin, sin secretos |
| `/new [título]` o `/nueva [título]` | Crea una sesión y la selecciona |
| `/sessions` | Últimas sesiones raíz del workspace actual, con estado, workspace y botones |
| `/use <id>` | Verifica y selecciona una sesión |
| `/prompt <texto>` o `/p <texto>` | Envía una instrucción a la sesión seleccionada |
| `/mode` o `/modo` | Muestra el modo actual y botones Plan/Build |
| `/mode plan` / `/mode build` | Cambia de modo si el árbol está inactivo |
| `/interrupt` | Solicita interrumpir la sesión seleccionada |
| `/pending` | Bandeja accionable de permisos pendientes |
| `/approve <id>`, `/always <id>`, `/reject <id>` | Decide el grupo indicado |
| `/autoaprobar` | Gestiona la política de autoaprobación LLM |
| `/audit [n]` / `/audit policy` | Auditoría de la última petición / cambios de política |
| `/language [es\|en\|auto]`, `/lang`, `/idioma` | Cambia, recuerda o restablece el idioma |

El menú se publica al arrancar desde el manifiesto de comandos. En privado, el texto libre se envía como
prompt; en grupos se ignora y se usa `/prompt`. La referencia completa está en
[docs/command-reference.md](docs/command-reference.md).

## Permisos y seguridad

- La autoaprobación empieza desactivada en cada arranque y al cambiar de modelo LLM; se activa desde Telegram
  con los botones de conexión o `/autoaprobar`.
- La política determinista decide las capacidades permitidas; el LLM solo puede recomendar veto o añadir
  riesgos. Un veto del LLM es consultivo y deja la solicitud pendiente para decisión manual.
- `unknown`, `outside.workspace`, `secrets.read`, `proc.privileged`, `disk.destroy`, `system.power`,
  `pkg.publish` y `git.write` no se autoaprueban nunca, salvo la excepción acotada de `unknown` en el perfil
  amplio descrita en [docs/invariants.md](docs/invariants.md) y [docs/command-analysis.md](docs/command-analysis.md).
- Las lecturas de Git producen `git.read` y pueden autoaprobarse según la política. Las escrituras producen
  `git.write` y nunca se autoaprueban. Los metadatos de `.git` no son secretos por sí solos; solo las
  credenciales explícitas generan `secrets.read`.
- Todo mensaje pasa por redacción de secretos y saneamiento de controles bidi/zero-width. El comando completo
  solo se muestra en la vista explícita «🔎 Comando».
- La autoaprobación amplia no es un sandbox. Úsala solo en proyectos de confianza y revisa las tarjetas.

La matriz de capacidades está en [docs/reference/capabilities.md](docs/reference/capabilities.md), el modelo de
amenazas en [SECURITY.md](SECURITY.md) y las garantías en [docs/invariants.md](docs/invariants.md).

## Diagnóstico

| Síntoma | Comprobación |
|---|---|
| No llega nada | Token, chat ID, red y logs `telegram-notify` |
| El bot no responde a comandos | `TELEGRAM_ENABLE_TWO_WAY_CHAT=true`, allowlist y polling |
| El menú no muestra comandos | Reinicia OpenCode; el plugin republica la lista completa |
| Conflicto HTTP 409 | Otra instancia o webhook usa el bot; revisa `/config` y el panel |
| Permiso sin botones | Chat bidireccional desactivado, resultado incierto o token caducado |
| El idioma no cambia | `GUARDIAN_LOCALE` fuerza el idioma; `/language` no lo pisa |
| El panel no se actualiza | `TELEGRAM_DASHBOARD_ENABLED`, permisos de fijado y logs |
| El informe de permisos no aparece | `/config` debe mostrar la ruta efectiva; un run sin permisos no genera JSON |
| No aparecen logs | `GUARDIAN_LOG_DIR` debe estar en el proceso; el nivel por defecto es `error` |
| No se ve el comando completo | Usa «🔎 Comando»; la tarjeta principal lo oculta por seguridad |

Para un issue, activa logs e informes en directorios separados fuera del repositorio, sube el nivel a `warn` o
`debug` solo durante la reproducción, adjunta `.log` y `.json` redactados y revisa rutas y fragmentos de
comandos. No adjuntes tokens, IDs de chat, `.env`, `telegram.env`, `service.json` ni secretos. El procedimiento
completo está en [docs/diagnostics.md](docs/diagnostics.md).

## Desarrollo

```bash
npm ci
npm run check
npm run check:tests
npm test
npm run package
npm audit --omit=dev --audit-level=high
npm audit --audit-level=critical
```

Node.js 22.22.2 o superior. Los tests cubren i18n, presentación, permisos, auditoría, redacción, análisis de
comandos, rutas seguras, cliente de Telegram y flujos de eventos. La documentación técnica está en
[docs/index.md](docs/index.md); las guías de [tests](docs/testing.md), [i18n](docs/i18n.md) y
[análisis de comandos](docs/command-analysis.md) explican cómo ampliar cada área.

Las reglas operativas para agentes están en [AGENTS.md](AGENTS.md) y las guías paso a paso por tarea en
`.opencode/skills/`.

## Uso de IA

El proyecto se desarrolla con asistencia de OpenCode y modelos como DeepSeek para redactar y revisar código,
documentación y pruebas. Todo cambio se valida con `npm run check`, `npm run check:tests`, `npm test`, las
auditorías de dependencias y `npm run package`. No se publican conversaciones ni datos de sesiones.

## Licencia, comunidad y referencias

- [LICENSE](LICENSE), [NOTICE](NOTICE) y [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md).
- [CHANGELOG.md](CHANGELOG.md).
- [SECURITY.md](SECURITY.md) y [PRIVACY.md](PRIVACY.md).
- [CONTRIBUTING.md](CONTRIBUTING.md), [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md) y [SUPPORT.md](SUPPORT.md).
- [Mapa de documentación](docs/index.md), [variables de entorno](docs/environment.md) y
  [diagnóstico](docs/diagnostics.md).
- [Repositorio y publicación](docs/repository.md) y [release](docs/release.md).
- [OpenCode V2 plugins](https://opencode.ai/v2/docs/build/plugins/).
- [OpenCode Server plugins](https://opencode.ai/docs/build/plugins/server/).
- [Telegram Bot API](https://core.telegram.org/bots/api).
