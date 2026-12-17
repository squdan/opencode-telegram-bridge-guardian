# Análisis genérico de comandos

## Problema

Clasificar un comando por su primer token o por listas de prefijos produce falsos positivos y, peor, falsos
negativos: `$(...)`, `bash -c`, `xargs`, `find -exec`, heredocs o `PATH` alterado pueden ocultar la operación
real. Aprobar con esa información es inseguro.

## Propuesta

`command-analysis/` es un módulo independiente de OpenCode y Telegram. Recibe texto y contexto, construye un AST
POSIX y devuelve capacidades, hallazgos, objetivos y una recomendación determinista. Cualquier adaptador puede
llamarlo; el módulo no conoce ni el chat ni el ciclo de vida.

```ts
import { analyze } from "../command-analysis/index.ts";

const result = analyze({
  action: "shell",
  command: "cd proyecto && PATH=/opt/node/bin:$PATH npm test",
  resources: [],
  workspaceRoot: "/home/usuario/proyecto",
  safeRoots: ["/home/usuario/proyectos"],
  toolchainRoots: ["/opt/node/bin"],
});
```

## Reglas de dependencia

- `command-analysis/**` no importa de `opencode/`, `telegram/` ni `integrations/`.
- Puede importar de `shared/` y de la librería estándar de Node.
- `opencode/policy/*` y `telegram/*` son adaptadores: traducen entrada y presentan resultados.

## Ejes y organización

El analizador combina tres ejes ortogonales y un contexto de invocación:

| Eje | Directorio | Decide |
|---|---|---|
| Sistema operativo | `paths/` | Detección, familias, semántica de rutas, sufijos ejecutables, home/config/temp y contención |
| Dialecto | `dialects/` | Lexer, parser, segmentos y `support()` |
| Aplicación | `catalog/` | Capacidades, opciones, subcomandos, delegación y objetivos |

El contexto de invocación (`platform`, `dialect`, `shell`) elige el perfil y el dialecto; el registro resuelve
el programa por nombre, plataforma y dialecto. Por eso `java` se define una sola vez y funciona bajo `posix`,
`cmd`, `powershell` o `pwsh` sin duplicar el `CommandSpec`. La delegación puede cambiar la plataforma efectiva:
`wsl` analiza como WSL, `wine` como Windows y `docker exec`/`kubectl exec` como Linux, conservando el workspace
del host.

```text
perfil de plataforma -> semántica de rutas, sufijos y directorios del usuario
dialecto elegido     -> parser y segmentos
CommandSpec          -> capacidades y objetivos
```

Organización del catálogo:

```text
catalog/
├── core/       # lectura, escritura, sistema, red, archivos, información y paquetes POSIX
├── apps/       # git, búsqueda, paquetes, toolchains, contenedores y JVM (java, javac, Maven, Gradle, SBT)
├── shells/     # intérpretes y builtins de cmd
├── os/         # comandos nativos: Windows, PowerShell, Darwin, BSD, Android y Linux
└── compat/     # puentes entre plataformas: wsl, wine, cygpath y wslpath
```

Los gestores de paquetes se separan por familia: `apt`/`dnf`/`pacman`/`zypper`/`apk`/`emerge` y
`snap`/`flatpak`/`nix` en Linux/WSL; `brew` en macOS/Linux; `winget`/`choco`/`scoop`/`nuget` en Windows. Los
comandos de sistema también declaran plataforma: `systemctl`, `modprobe`, `iptables`, `mkfs`, `sysctl`,
`journalctl` e `ip` no resuelven fuera de Linux. Los coreutils POSIX (`find`, `sed`, `awk`, `grep`, `sort`...)
se limitan a plataformas POSIX; `rg`, `ag` y `ack` viven en `apps/search.ts` como aplicaciones.

Un módulo de aplicación no importa otro módulo de aplicación ni una implementación de dialecto. Recibe
`CommandContext` con `platform`, `dialect`, `paths`, `analyzeDialect`, `analyzeCode` y `delegate`. La combinación
ocurre en el analizador.

`CommandSpec` puede declarar `platforms` y `dialects`. `platforms` filtra por sistema operativo; `dialects`
filtra por sintaxis. Los builtins de `cmd` y los cmdlets de PowerShell usan `dialects` para no resolverse desde
bash. Los módulos exclusivos de Windows conservan además `platforms: ["win32", "windows"]`.

## Flujo

```text
texto + contexto
  -> extractHeredocs (máscara de cuerpos no-shell)
  -> lex (comillas, escapes, $(), operadores)
  -> parse (secuencia, &&/||, |, subshell, grupo, if, for, while, case, función)
  -> analyzeNode (cwd virtual, asignaciones, redirecciones, sustituciones)
  -> platformProfileFor (rutas, sufijos, home/config/temp)
  -> DialectRegistry.select (support; empate o cobertura incompleta -> unknown)
  -> CommandRegistry (programa + plataforma + dialecto -> CommandSpec)
  -> inspectPath (workspace, safeRoots, toolchainRoots, secretos)
  -> findings -> capabilities / objectives / risk / verdict
```

Los patrones de «Siempre» (`patterns`) **no** forman parte del comando: nunca generan capacidades ni `unknown`.

Los heredocs enviados a un intérprete no-shell (`node - <<'EOF'`, `python - <<'PY'`) se analizan como código
con un extractor de rutas y operaciones. Las cadenas y comentarios se enmascaran para no confundir datos con
código: un literal `"rm -rf /"` no se deniega, pero `execSync("rm -rf /")` u `os.system("rm -rf /")` sí se
analizan como shell y se deniegan. `npm run <script>` resuelve el cuerpo real de `package.json` (incluidos
`pre`/`post`) y `npx` prefiere `node_modules/.bin` antes de asumir una descarga. `basename`, `dirname`, `tr` y
`paste` están catalogados como lectura de texto; `npm --version`/`--help` y `gh --version`/`--help` consultan
metadatos y no se clasifican como instalación ni acceso de red.

El resultado incluye `selection` con la plataforma, el dialecto elegido, las puntuaciones de `support`, las
alternativas y la cobertura del parser. El informe de permisos guarda ese bloque redactado para poder auditar por
qué se eligió cada dialecto.

## Integrar un comando en el catálogo

La guía paso a paso, el ejemplo declarativo y las reglas de `platforms`/`dialects` están en
[how-to/add-catalog-command.md](how-to/add-catalog-command.md). Aquí solo se describe el modelo.

## Reutilización entre comandos

- **Referencia:** `subcommands: { run: "docker-run" }` o `subcommands: { exec: ref }` resuelve el spec global.
  Un comando se define una vez (`pip`) y se reutiliza desde otro (`python -m pip`).
- **Delegación:** `delegate` cede el resto de la línea al registro. Sirve para `sudo`, `env`, `timeout`,
  `xargs`, `ssh`, `docker exec`, `kubectl exec`… sin enumerar cien comandos.
- **Herencia:** `extends: "sed"` + opciones propias para variantes GNU/BSD.
- **Alias por dialecto:** `aliases` mapea nombres alternativos (`python3`, `pwsh`, `gradlew`).

## Rutas y toolchains

- `workspaceRoot + safeRoots`: rutas de datos. Leer fuera genera `outside.workspace` medio; escribir, crítico.
- `toolchainRoots`: directorios de binarios de confianza. Un `PATH` dentro de ellos no genera `env.path`; uno
  no declarado sí (`env.path`, revisión), pero **no** se confunde con `outside.workspace`.
- `PATH` es una ruta de búsqueda de ejecutables, no un acceso a datos.
- `cd` mantiene un cwd virtual por secuencia; un cambio dentro de una subshell no escapa.
- Las asignaciones locales simples y las rutas creadas por `mktemp` se recuerdan durante la secuencia para
  resolver su contención sin perder el fail-closed cuando el valor no es verificable.
- Una acción `external_directory` debe resolver sus rutas dentro del workspace o de las rutas seguras; si no
  hay ruta verificable añade `outside.workspace` y `unknown`.
- `~`, `..`, symlinks, comodines y rutas dinámicas se degradan a `unknown`/revisión, nunca a `allow`.
- Las variables de entorno que contienen rutas (`$HOME`, `${HOME}`, `%USERPROFILE%`, `$env:VAR`) se expanden
  antes de comprobar la contención. Solo se expanden valores que parecen rutas y nombres que no parecen
  credenciales; la ruta expandida vuelve a pasar por la comprobación de secretos. Una variable desconocida, una
  lista `PATH` o una sustitución de comandos siguen siendo `unknown`.

## Git y credenciales

- Las lecturas de Git (`status`, `log`, `diff`, `show`, `config` de consulta, listado de ramas, etiquetas,
  remotos, worktrees, reflog, stash y notas) producen `git.read` y riesgo bajo.
- Las escrituras de Git producen `git.write`, nunca se autoaprueban y no se convierten en una denegación
  automática. Las operaciones destructivas conservan su señal crítica y el usuario recibe el aviso.
- Los metadatos bajo `.git` no son secretos por sí solos. Solo `.git-credentials`, `.git/config` cuando se lee
  como archivo sensible, las claves sensibles de configuración y las URLs con credenciales embebidas producen
  `secrets.read`.
- `git config --list` es una lectura de configuración; no se considera lectura de secretos por el mero hecho
  de listar las claves.

## Motivos y códigos

Cada hallazgo y cada recomendación llevan un `ReasonCode` estable y sus parámetros. El catálogo vive en
`analysis/reason-codes.ts`: `path.read`, `path.write`, `path.delete`, `tests`, `runtime`, `proc.exec`,
`command.unknown`, `secrets.read`, `outside.workspace`, etc. El texto en castellano se conserva como respaldo
para los informes históricos; la presentación traduce el código con `shared/i18n` y no depende de expresiones
regulares sobre el texto.

## Aplicaciones JVM

`catalog/apps/jvm.ts` define `java`, `javac`, `mvn`/`mvnw`, `gradle`/`gradlew` y `sbt` una sola vez. El mismo
spec se resuelve bajo `posix`, `cmd`, `powershell` o `pwsh`.

- `java`: `-jar`, `-cp`/`--class-path`, `--module-path`, `@argfile`, versión y clase principal.
- `javac`: compilación, `-d`/`-s`/`-h` como escritura, classpath y fuentes `.java`.
- Maven: fases (`clean`, `compile`, `test`, `package`, `verify`, `install`, `deploy`), goals (`dependency:*`,
  `exec:*`, `surefire:*`, `release:*`) y lectura de `pom.xml`/`settings.xml`.
- Gradle: tareas (`build`, `test`, `check`, `clean`, `publish`, `publishToMavenLocal`, `run`...) y lectura de
  `build.gradle`, `settings.gradle` y `gradle.properties`.
- SBT: `compile`, `test`, `package`, `publish`, `publishLocal` y lectura de `build.sbt`.

`mvn deploy`, `gradle publish` y `sbt publish` añaden `pkg.publish` crítico y deniegan. `install` y
`publishToMavenLocal` se clasifican como `pkg.install`; `clean` como `fs.delete`. Una tarea o un goal
desconocido añade `runtime` además de `unknown`: el comando sigue siendo Maven, Gradle o SBT y esa capacidad no
se pierde.

## Dialectos y límites

El analizador recibe un `DialectRegistry` y un `PlatformProfile`; no asume el sistema anfitrión. El perfil
(`paths/profile.ts`) aporta la semántica de rutas, los sufijos ejecutables, el separador de listas y las
variables de home/config/temp. Los dialectos solo interpretan sintaxis; `pathsFor()` queda como compatibilidad
para cambios de dialecto anidados. Los grupos de plataformas viven en `paths/platform-groups.ts` para que el
catálogo y los dialectos no dupliquen listas.

Cada dialecto implementa `support(text, platform, hint)`, devuelve una compatibilidad de 0 a 1 y declara las
rutas efectivas con `pathsFor(platform)`. Se elige el mayor; un empate o una puntuación insuficiente añaden
`unknown`.

Dialectos registrados:

- `posix`: sh/bash/zsh/dash/ksh/ash/mksh, parser completo y rutas POSIX (MSYS en Windows).
- `fish`: comandos simples, `and/or` y tuberías; bloques y sustituciones `( ... )` se marcan como no verificables.
- `csh`/`tcsh`: comandos simples; `setenv`, `foreach`, `if`, `switch` y `source` se marcan como no verificables.
- `powershell`: subconjunto verificable de Windows PowerShell; rutas Win32 en Windows y POSIX en el resto.
  Inspecciona parámetros `-Path`, `-LiteralPath`, `-Destination` y `-OutFile`; here-strings, `-EncodedCommand`,
  bloques y expresiones dinámicas se conservan como no verificables.
- `pwsh`: PowerShell 7 multiplataforma; mismas limitaciones que `powershell`. Los cmdlets comunes
  (`Get-Content`, `Get-ChildItem`, `Set-Content`, `Invoke-WebRequest`...) se ofrecen en todas las plataformas
  bajo `dialects: ["powershell", "pwsh"]`; los módulos exclusivos de Windows (`Get-Disk`, `Get-Volume`,
  `Test-NetConnection`, `Register-ScheduledTask`...) conservan `platforms: ["win32", "windows"]`.
- `cmd`: separadores `&`, `&&`, `||`, `|`, variables `%VAR%` y opciones `/`; `for`, `if`, `call`, `start`,
  `^` y `!VAR!` se marcan como no verificables. `robocopy /MIR` y `/PURGE` añaden borrado además de escritura.
- `nushell`: secuencias y tuberías simples; `def`, `let`, `mut`, `use` y bloques se marcan como no verificables.
  Una tubería genérica no suma compatibilidad suficiente para empatar con POSIX; solo la sintaxis específica de
  Nushell (`$env.`, `let`, `mut`, `def`, `use`, `module` o verbos de tubería propios) eleva su puntuación.
- Un dialecto desconocido o ambiguo añade `unknown` y se revisa. Nunca se convierte en `allow`.

La cobertura se mide sobre las regiones significativas del comando. Si el dialecto elegido no interpreta el
100%, se añade `unknown`; no se inventan capacidades para ocultar el hueco.

Añadir un dialecto consiste en implementar `ShellDialect`, registrar la clase y añadir un catálogo con
`platforms` y, si aplica, `dialects`. Ver [how-to/add-dialect.md](how-to/add-dialect.md).

## Pruebas

`npm test` incluye `tests/command-analysis.test.ts`: catálogo válido, reutilización por referencia, comandos
reales (check/test con PATH), `$()`, subshells, `if/for`, tuberías, heredocs, rutas externas, secretos y una
prueba de frontera que impide importar adaptadores desde `command-analysis/`. `tests/git-operations.test.ts`
cubre lecturas, escrituras y credenciales de Git; `tests/command-analysis-regressions.test.ts` cubre las
regresiones de `unknown`, variables locales y utilidades de lectura. `tests/compatibility.test.ts`
cubre plataformas, dialectos y el límite de los cmdlets de PowerShell; `tests/platform-profile.test.ts` cubre
sufijos, rutas de usuario y perfiles; `tests/app-jvm.test.ts` cubre Java, Maven, Gradle y SBT; y
`tests/catalog-coverage.test.ts` impide que una reorganización elimine las aplicaciones habituales y comprueba
que `apt`, `brew`, `systemctl`, `journalctl`, `ip` o `find` no resuelven fuera de su plataforma.
