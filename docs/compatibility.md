# Compatibilidad y degradación

## OpenCode

| Elemento | Requisito | Verificado |
|---|---|---:|
| API de plugins | V2, `Plugin.define({ id, setup })` | 2.3.0 |
| Versión validada | 2.3.0 o superior | 2.4.3 |
| Bus de eventos | `ctx.event.subscribe` | 2.3.0+ |
| Permisos | `ctx.permission.get/list/reply` | 2.3.0+ |
| Sesiones | `ctx.session.prompt/interrupt/switchAgent` | 2.3.0+ |
| Persistencia | `ctx.storage.get/set` | 2.3.0+ |
| Formularios | API local `/api/session/:id/form` | 2.4.x |

El plugin **detecta capacidades en tiempo de ejecución** (`opencode/capabilities.ts`). Cuando una API no
existe, el proyecto no simula la operación:

- responde con un mensaje localizado que indica que debe resolverse en OpenCode;
- mantiene operativas las funciones que no dependen de esa API;
- deja constancia del motivo en la tarjeta o en el log, según el caso.

## Node.js

| Entorno | Versión |
|---|---|
| Desarrollo, `npm run check` y tests | Node.js 22.22.2 o superior |
| OpenCode | El runtime que ejecuta el plugin |
| Tipos de desarrollo | `@types/node` 22.x, alineado con el Node mínimo soportado |

Un salto de major en `@types/node` puede declarar APIs que no existen en el Node mínimo. Dependabot ignora esos
saltos mientras el proyecto soporte Node 22.

## Telegram

| Elemento | Comportamiento |
|---|---|
| Transporte | Long polling, sin webhook (se elimina al arrancar) |
| Formato | HTML seguro con fallback a texto plano |
| Límite de texto | 4096 caracteres; se reserva margen y se divide sin romper emojis |
| `callback_data` | Máximo 64 bytes; validado antes de enviar |
| Edición | `editMessageText` / `editMessageReplyMarkup` |
| Panel | `pinChatMessage`, con degradación si el bot no es administrador |
| Menú | `setMyCommands` para `en` y `es`, botón de menú configurado como comandos |
| Idiomas | Inglés por defecto; castellano automático o manual |

## Idiomas

- El idioma se resuelve al arrancar, antes del aviso de conexión.
- Precedencia: `GUARDIAN_LOCALE` → elección guardada con `/language` → último idioma del cliente → inglés.
- Los códigos regionales (`es-ES`, `en-US`) se normalizan a `es`/`en`.
- `/language auto` vuelve a la detección automática; `/config` muestra el origen.
- El aviso de conexión permite cambiar al idioma contrario.
- Los mensajes, fechas, números y descripciones del menú usan la locale activa.
- Si se incorpora un idioma, debe implementar todas las claves de `shared/i18n/es.ts`, registrarse en
  `shared/i18n/index.ts` y pasar los tests de paridad (`tests/i18n.test.ts`).

## Sistemas operativos y dialectos

La plataforma y el shell no se configuran: se detectan en tiempo de análisis combinando el host, las variables
del proceso (`WSL_DISTRO_NAME`, `MSYSTEM`, `OSTYPE`, `TERMUX_VERSION`, `ComSpec`, `SHELL` y `PSModulePath`
solo en Windows) y la forma del workspace. Después, cada dialecto registrado declara `support()` con un porcentaje de compatibilidad;
se elige el mayor y, si hay empate o la cobertura no es completa, el comando conserva `unknown`.

| Plataforma | Familia | Dialectos por defecto | Rutas |
|---|---|---|---|
| Linux | POSIX | `posix`, `fish`, `csh`, `nushell` | POSIX |
| macOS | POSIX | `posix`, `fish`, `csh`, `nushell` | POSIX |
| FreeBSD/OpenBSD/NetBSD | POSIX | `posix`, `fish`, `csh`, `nushell` | POSIX |
| Solaris/illumos/AIX/Haiku | POSIX | `posix` | POSIX |
| WSL | POSIX con equivalencias | `posix`, `fish`, `csh`, `nushell`; `pwsh` si se invoca | `/mnt/c` y `C:\` equivalentes |
| Cygwin | POSIX con equivalencias | `posix`, `fish`, `csh`; `pwsh` si se invoca | `/cygdrive/c` y `C:\` |
| MSYS/Git Bash | POSIX con equivalencias | `posix`, `fish`, `csh`; `pwsh` si se invoca | `/c` y `C:\` |
| Windows nativo | Windows | `cmd`, `powershell`, `pwsh`, `nushell` | Win32, UNC, dispositivos |
| Android/Termux | Android/POSIX | `posix`, `fish`; `pwsh` si se invoca | POSIX y `/data` |
| Desconocida | — | se conserva `unknown` | POSIX fail-closed |

El perfil de plataforma (`command-analysis/paths/profile.ts`) centraliza lo que no es sintaxis: semántica de
rutas, separador de listas, sufijos ejecutables (`PATHEXT` en Windows), dialecto por defecto y variables de
home/config/temp (`%APPDATA%`, `%LOCALAPPDATA%`, `%TEMP%`, `$XDG_CONFIG_HOME`, `$PREFIX` de Termux). Los grupos
de plataformas viven en `paths/platform-groups.ts` y los comparten catálogo y dialectos.

`CommandSpec` declara `platforms` y, cuando hace falta, `dialects`. `platforms` impide aplicar un comando nativo
en otro sistema; `dialects` impide resolver un builtin de `cmd` o un cmdlet de PowerShell desde bash. Un comando
de aplicación (`git`, `java`, `mvn`, `gradle`...) no declara dialecto: se resuelve igual bajo `posix` o `cmd`.
Los gestores de paquetes y los comandos de sistema declaran su familia: `apt`/`dnf`/`pacman`/`zypper`/`apk`/
`emerge`/`snap`/`flatpak`/`nix` en Linux/WSL, `brew` en macOS/Linux y `winget`/`choco`/`scoop`/`nuget` en
Windows; `systemctl`, `modprobe`, `iptables`, `mkfs`, `sysctl`, `journalctl` e `ip` no resuelven fuera de Linux.

`wsl`, `wine`, `docker exec` y `kubectl exec` cambian la plataforma efectiva del comando delegado sin cambiar el
workspace del host: WSL se analiza como WSL/POSIX, Wine como Windows y los contenedores como Linux. En cmd,
`cd /d C:\ruta` trata `/d` como opción y no como una ruta.

Las variables de entorno que contienen rutas se expanden con la sintaxis de cada plataforma: `$HOME`/`${HOME}`
en POSIX, `%USERPROFILE%` en cmd y `$env:USERPROFILE` en PowerShell. La expansión solo se aplica a valores que
parecen rutas y a nombres que no parecen credenciales; después se comprueba la contención y los secretos. Las
variables desconocidas, las listas `PATH` y las sustituciones de comandos siguen siendo `unknown`.

Dialectos registrados:

| Dialecto | Cobertura | Degradación |
|---|---|---|
| `posix` | sh/bash/zsh/dash/ksh/ash/mksh | construcciones no verificables → `unknown` |
| `fish` | comandos simples, `and/or`, tuberías | `begin/end`, `function`, `switch`, `while`, `( ... )` → `unknown` |
| `csh`/`tcsh` | comandos simples y tuberías | `setenv`, `foreach`, `if`, `switch`, `source` → `unknown` |
| `powershell` | Windows PowerShell, `;`, `|`, `&&`, `||`, `$env:` | bloques, here-strings, `-EncodedCommand` → `unknown` |
| `pwsh` | PowerShell 7 en cualquier plataforma | igual que `powershell`, con rutas de la plataforma |
| `cmd` | `&`, `&&`, `||`, `|`, `%VAR%`, opciones `/` | `for`, `if`, `call`, `start`, `^`, `!VAR!` → `unknown` |
| `nushell` | secuencias y tuberías simples | `def`, `let`, `mut`, `use`, bloques `{ }` → `unknown` |

Un comando de otra plataforma no se aplica por accidente: el catálogo declara `platforms` y el registro exige
coincidencia. Un dialecto o plataforma desconocidos se convierten en `unknown`. Los cmdlets comunes de
PowerShell se limitan a `dialects: ["powershell", "pwsh"]`; los módulos exclusivos de Windows conservan
`platforms`. Las aplicaciones JVM (`java`, `javac`, `mvn`, `gradle`, `sbt`) se modelan una sola vez en
`catalog/apps/jvm.ts` y funcionan bajo cualquier dialecto.


## Qué no se promete

- No se garantiza que una API futura de OpenCode mantenga el mismo nombre o forma.
- No se simulan formularios, permisos ni prompts si falta la información mínima verificable.
- No se persiste el historial de decisiones ni los snapshots de permisos.
- No se garantiza la entrega si Telegram está caído; se reintenta y se informa.
- No se garantiza que un comando sea seguro solo porque el motor no lo deniegue: la autoaprobación exige
  política explícita y capacidades permitidas.
