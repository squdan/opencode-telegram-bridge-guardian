# Garantías e invariantes

Estas reglas describen lo que el proyecto se compromete a mantener. Si una implementación futura las rompe, el
comportamiento deja de ser fiable aunque los tests pasen.

## Identidad y aislamiento

1. Solo un `getUpdates` por bot. El lock es la primera barrera; el HTTP 409, la segunda.
2. El chat entrante debe coincidir con el autorizado. En grupos la allowlist es obligatoria.
3. Los eventos y sesiones de otro workspace se ignoran; `session.viewed` no puede activar una sesión ajena.
4. Cada `requestID` se responde por separado y solo con `sessionID` y `requestID` verificables.
5. Un resultado parcial nunca se presenta como aprobación completa.

## Idioma y arranque

6. El idioma se resuelve antes de enviar el aviso de conexión y la oferta de autoaprobación.
7. Precedencia del idioma: `GUARDIAN_LOCALE` → elección guardada con `/language` → último idioma visto del
   cliente de Telegram → inglés.
8. Una elección manual no se pisa con el idioma del cliente.
9. El aviso de conexión ofrece cambiar al idioma contrario y edita el propio mensaje.
10. El menú de Telegram se publica con todos los comandos principales y se configura como lista de comandos.
11. Los códigos regionales (`es-ES`, `en-US`) se normalizan a `es`/`en`; `/language auto` vuelve a la
    detección automática sin tocar `GUARDIAN_LOCALE`.

## Permisos y autoaprobación

12. La recomendación por patrones es informativa y nunca concede permisos por sí sola.
13. La autoaprobación empieza desactivada en cada arranque y al cambiar de modelo; solo se activa con una acción
    explícita del usuario.
14. Una vez activa no caduca por tiempo: permanece hasta reinicio, cambio de modelo, pérdida de OpenCode Go o
    desactivación manual.
15. La autoaprobación exige política explícita de capacidades, comando completo, hash coincidente y confianza
    suficiente. El hash cubre el texto redactado que ve el LLM; el comando original no se envía. El LLM solo
    puede recomendar veto o añadir capacidades; nunca autoriza por sí solo, con la única excepción acotada de
    `unknown` en el perfil amplio descrita en el punto 19. Un veto del LLM es consultivo y no produce una
    denegación automática.
16. La confianza mínima general del LLM es `0,80`; para `unknown` en el perfil amplio se exige el mayor entre
    `minLlmConfidence` y `GUARDIAN_WIDE_UNKNOWN_MIN_CONFIDENCE_PERCENT / 100` (`85` por defecto, rango `80–100`).
17. El análisis local es la autoridad para capacidades estructurales (`unknown`, `outside.workspace`,
    `env.path`, `fs.read`, `git.read`, `tests`, `runtime`, `proc.inline`). El LLM no puede bloquear por
    repetirlas o inflarlas, salvo en la excepción de `unknown` del punto 19, donde sus adiciones se evalúan en
    modo estricto.
18. En modo de riesgo medio, el LLM tampoco bloquea por `proc.exec` o `env.read` si el análisis local no los ha
    detectado. Sí puede añadir riesgos concretos: red, secretos, escritura, borrado, instalación, publicación,
    configuración o privilegios.
19. Un `deny` del motor determinista no se puede anular. `secrets.read`, `outside.workspace`, `pkg.publish`,
    `proc.privileged`, `disk.destroy`, `system.power` y `unknown` nunca se autoaprueban, salvo la excepción
    acotada de `unknown` en el perfil amplio: exige `preset = wide`, `allowMediumRisk` y `allowHighRisk`,
    recomendación `once`, riesgo no crítico, LLM `approve` con confianza ≥ `max(0,80,
    GUARDIAN_WIDE_UNKNOWN_MIN_CONFIDENCE_PERCENT / 100)` (85 por defecto), hash correcto, comando
    completo, `analysisSafe`, ninguna otra capacidad vetada, ninguna adición del LLM fuera de `fs.read`,
    `fs.meta`, `git.read`, `tests`, `runtime` o `env.path`, y ningún `proc.exec` sin contexto de proyecto. Las
    capacidades del LLM se evalúan en modo estricto y el informe marca `wideUnknownAutoApproval`.
20. El perfil amplio permite borrado y código inline solo si la política lo habilita y el LLM los aprueba con
    confianza suficiente. El perfil básico y el medio los mantienen manuales.
21. En el perfil amplio, `proc.exec` sin `runtime` ni `proc.inline` sigue siendo manual (por ejemplo `ssh`,
    `find -exec` o `xargs sh`).
22. Si `GUARDIAN_PERMISSION_REPORT_DIR` está activo, cada cierre con solicitudes escribe un JSON redactado con
    todos sus datos; un run sin solicitudes no genera fichero. La tarjeta de cierre indica la ruta y el número de
    solicitudes o el error de escritura; sin la variable no se escribe nada.
23. Los snapshots de permisos decididos no caducan por tiempo: siguen disponibles para detalles, comando y
    análisis hasta que empiece otra petición o se reinicie el plugin.
24. «Siempre» solo se ofrece si OpenCode entrega patrones explícitos, completos y revisables.
25. Si «Siempre» no está disponible, se explica un único motivo y se citan los patrones amplios concretos.
26. Si la autoaprobación no está efectiva, la tarjeta indica el motivo real y no simula una evaluación LLM.
27. Las capacidades se muestran con etiquetas humanas; nunca con identificadores técnicos como `fs.read`.

## Presentación y detalle

28. La tarjeta compacta no incluye el comando ni el token de Telegram. El comando solo aparece en la vista
    explícita `🔎 Comando`, escapado, redactado y truncado.
29. La tarjeta de decisión conserva botones de detalles, comando y repetir análisis de la solicitud aprobada o
    rechazada.
30. El snapshot de una solicitud decidida vive solo en memoria, no se persiste, no caduca por tiempo y se borra
    al iniciar otra petición o al parar el plugin.
31. Todo dato no confiable insertado en HTML se escapa. Si Telegram rechaza el HTML, se reenvía en texto plano.
32. Todo `callback_data` se valida contra el límite de 64 bytes y un prefijo conocido antes de enviarse.
33. `/config` muestra valores efectivos y presencia de credenciales, nunca tokens, chat IDs ni claves.

## Entrega y resiliencia

34. Los reintentos distinguen tarjetas críticas (permisos, formularios) de avisos informativos; una tarjeta
    crítica no se descarta silenciosamente por un 5xx o un corte de red.
35. Un timeout de `permission.reply` deja el grupo incierto y bloquea reintentos automáticos.
36. El cierre se emite una sola vez por árbol, cuando la raíz y todos sus descendientes están inactivos.
37. `session.idle` y `session.status` no son señales de éxito.
38. Los eventos antiguos no anuncian ciclos nuevos.
39. Un nuevo paso o actividad reinicia la ventana de quietud.

## Historial y auditoría

40. `/audit` muestra las sesiones activas y, para la elegida, las decisiones de su última petición. La auditoría
    de una sesión se vacía solo cuando esa misma sesión inicia otra petición; los cambios de política se
    consultan aparte con `/audit policy`.
41. Al iniciar una nueva petición se limpia el historial visible de esa sesión, no el de las demás: auditoría de
    solicitud, decisiones, botones de solicitud/resultado y snapshots de permisos decididos.
42. Los permisos y formularios que siguen pendientes no se borran al iniciar una petición.
43. Al parar el plugin se limpia todo el historial en memoria, incluido el de políticas.
44. La auditoría de autoaprobaciones guarda un resumen redactado y metadatos, nunca el comando completo.
45. El panel muestra contadores por sesión y se reinician con la sesión o el plugin.

## Análisis de comandos

46. El análisis recorre la estructura real: `$()`, backticks, subshells, grupos, `if`, `for`, `while`, `case`,
    funciones, tuberías y redirecciones. Una región no interpretada se convierte en `unknown`, nunca en `allow`.
47. Los patrones de «Siempre» (`patterns`) no son objetivos del comando: no generan capacidades ni `unknown`.
48. Las rutas de `PATH` son búsqueda de ejecutables, no acceso a datos. Un `PATH` fuera de workspace/safeRoots/
    toolchainRoots genera `env.path`, nunca `outside.workspace`.
49. `GUARDIAN_TOOLCHAIN_PATHS` es una lista separada de `GUARDIAN_SAFE_PATHS`.
50. `~`, `~usuario`, `cwd`, `../`, rutas absolutas y symlinks que escapan cuentan como fuera del workspace,
    salvo que queden dentro de una ruta de `GUARDIAN_SAFE_PATHS`. Esas rutas son workspace ampliado solo para
    contención de permisos; no amplían el aislamiento de sesiones ni autorizan operaciones por sí solas.
51. Las capacidades se propagan a `bash -c`, `env`, `command`, wrappers de tiempo/prioridad, `xargs` y
    `find -exec`.
52. Los cambios amplios de permisos y las escrituras con comodines no se autoaprueban.
53. Un binario o script explícito del workspace es `runtime`; un programa desconocido del `PATH` es `unknown`.
54. `command-analysis/` no importa de `opencode/`, `telegram/` ni `integrations/`; una prueba de frontera lo
    verifica.
55. Un comando se define una vez en el catálogo y se reutiliza por referencia, delegación o herencia. Las
    aplicaciones JVM (`java`, `javac`, `mvn`, `gradle`, `sbt`) viven en `catalog/apps/jvm.ts`; `mvn deploy`,
    `gradle publish` y `sbt publish` añaden `pkg.publish` crítico y se deniegan.

## Seguridad del proceso

56. Todo mensaje enviado a Telegram pasa por redacción de secretos y saneamiento de controles bidi/zero-width.
57. Los procesos auxiliares no heredan secretos del proceso principal.
58. Los patrones de formulario no seguros se rechazan por ReDoS y se derivan a OpenCode.
59. Los handlers no afirman un éxito que OpenCode no haya confirmado.
60. Un mensaje entrante más antiguo que `TELEGRAM_MAX_MESSAGE_AGE_SECONDS` no se procesa. Los callbacks no se
    filtran por la fecha de la tarjeta, que no es la de la pulsación.
61. Un `sendMessage` no se reintenta cuando el error de red no demuestra que la petición no salió; las ediciones
    y la configuración sí pueden reintentarse.

## Adaptadores y plataformas

62. `GUARDIAN_CHANNEL` y `GUARDIAN_RUNTIME` seleccionan adaptadores compilados. Un valor desconocido impide el
    arranque; no hay fallback silencioso.
63. El dominio no importa de `telegram/` ni de `integrations/`; usa `contracts/` y sus puertos.
64. El analizador no asume POSIX: recibe dialecto y perfil de plataforma. Un dialecto o plataforma desconocidos
    se convierten en `unknown`. La semántica de rutas, los sufijos ejecutables y los directorios del usuario
    (`%APPDATA%`, `$XDG_CONFIG_HOME`, `$PREFIX`, `%TEMP%`) salen del perfil, no de listas duplicadas.
65. Un `CommandSpec` con `platforms` solo se aplica en esas plataformas; con `dialects`, solo en esos dialectos.
    En el resto, el comando es `unknown`. Los cmdlets comunes de PowerShell declaran `dialects:
    ["powershell", "pwsh"]`; los módulos exclusivos de Windows conservan `platforms: ["win32", "windows"]`.
    Los gestores de paquetes y los comandos de sistema declaran su familia: `apt` no resuelve en macOS y
    `brew` no resuelve en Windows. La delegación de WSL, Wine y contenedores puede cambiar la plataforma efectiva
    del comando interno sin cambiar el workspace del host.
66. Las capacidades tienen una única fuente de verdad. Añadir una exige política y etiqueta; el compilador y los
    meta-tests lo verifican.
67. El menú, la ayuda y la clasificación de eventos se derivan de manifiestos; no se mantienen listas paralelas.
68. La configuración se declara en `shared/config-schema.ts`; el parseo y la documentación se derivan de ahí.
69. Todo evento nativo del runtime pasa por `RuntimePort.ingest` y se normaliza antes de llegar al router. Lo no
    reconocido se emite como `unknown`, no se descarta.
70. La selección de handler usa una clave normalizada que conserva la fase o el cambio; no depende del nombre
    nativo para enrutar.
71. La precedencia entre formulario pendiente, decisión directa, comando, comando desconocido y texto libre vive
    en `CommandBus`, no en el transporte.
72. `RuntimeEvent` no conserva el evento nativo ni el orquestador hace fallback por tipo nativo. Permisos,
    formularios y sesiones se normalizan a contratos tipados; el dominio no recibe el objeto original del
    runtime.

## Paneles por solicitud

73. Cada solicitud de una sesión raíz tiene su propio dashboard. Al empezar otra solicitud de la misma sesión se
    desfija el panel anterior y se fija el nuevo; el anterior conserva su estado final en el chat.
74. Varias sesiones raíz pueden mantener un dashboard cada una. El número de paneles fijados y el historial en
    memoria se limitan por configuración; los mensajes antiguos no se borran.
75. El registro de dashboards persiste solo `sessionID`, inicio de la solicitud, `messageID`, estado y orden de
    fijado. Nunca guarda comandos, resultados ni secretos.
76. Un fallo al fijar, desfijar o editar un dashboard no bloquea el run ni se presenta como éxito. El panel
    finalizado deja de editarse para conservar su estado.
77. `GUARDIAN_LOG_DIR` es opcional. El registro en fichero aplica la misma redacción que la consola, escribe un
    fichero por sesión y solicitud con permisos `0600`, respeta `GUARDIAN_LOG_LEVEL` (por defecto `error`) y un
    fallo de escritura no detiene el plugin. Los errores sin sesión identificable usan un fichero de sistema.

## Compatibilidad dinámica

78. La plataforma se detecta en tiempo de análisis con el host, las variables del proceso y la forma del
    workspace. No hay una variable de configuración que pueda ampliar el dialecto por sí sola.
79. Cada dialecto y cada variante de comando declara `support()` con una compatibilidad de 0 a 1. Se elige el
    mayor; un empate, una puntuación baja o una cobertura incompleta del parser producen `unknown`.
80. `support` solo elige parser, catálogo y variante: nunca concede capacidades ni convierte un nombre
    desconocido en uno conocido.
81. La semántica de rutas se elige por plataforma. WSL, Cygwin y MSYS declaran equivalencias explícitas; en un
    host POSIX resuelven los symlinks de su forma nativa y mantienen la forma Windows en resolución léxica. Una
    plataforma extranjera no consulta el FS del anfitrión.
82. Las capacidades nuevas (`proc.read`, `proc.signal`, `service.control`, `scheduled_task`, `registry.write`,
    `system.info`, `pkg.read`, `pkg.remove`, `clipboard.read`, `clipboard.write`, `net.scan`, `android.control`)
    no amplían los presets. La categoría `inspect` no está en `read`, `medium` ni `wide`; las peligrosas son
    `neverAutoApprove`.
83. Un comando que el mejor candidato no interpreta al 100% sigue siendo `unknown`; no se inventan capacidades
    para reducir el ruido.
84. El resultado expone `selection` con plataforma, dialecto, puntuaciones, alternativas y cobertura. La elección
    se guarda redactada en el informe; no concede permisos.
85. En código inline, las cadenas y comentarios se enmascaran antes de buscar operaciones destructivas. Solo las
    cadenas que se pasan a APIs de ejecución (`execSync`, `spawn`, `os.system`, `subprocess`...) se analizan como
    shell. Un literal de prueba no se convierte en `fs.delete`.
86. En PowerShell, los parámetros de ruta se inspeccionan con su efecto real (`-Path` lectura, `-Destination`
    escritura, `Remove-Item` borrado). Las construcciones no verificables (`-EncodedCommand`, here-strings,
    bloques) siguen siendo `unknown`. En cmd, `robocopy /MIR` y `/PURGE` añaden `fs.delete`.
87. Las variables de entorno que contienen rutas se expanden antes de comprobar la contención: `$HOME`,
    `${HOME}`, `%USERPROFILE%` y `$env:VAR`. Solo se expanden variables cuyo valor es una ruta y cuyo nombre no
    parece una credencial. La ruta expandida vuelve a pasar por la comprobación de secretos, `workspace`,
    `safePaths` y `toolchainPaths`; una variable desconocida, una lista `PATH` o una sustitución de comandos
    siguen siendo `unknown`.
88. Un comando reconocido conserva su capacidad aunque parte de su contenido no se analice. `mvn`, `gradle`,
    `sbt`, `npm run` y `terraform` con una tarea, script o subcomando desconocido añaden `runtime`; `docker` con
    un subcomando desconocido añade `proc.exec`; los wrappers que delegan (`env`, `time`, `nohup`, `nice`,
    `stdbuf`, `timeout`) añaden `proc.exec` cuando ejecutan otro comando. El `unknown` se suma, nunca sustituye a
    la capacidad detectada.
89. Cada hallazgo y cada recomendación llevan un `ReasonCode` estable y sus parámetros. El informe guarda
    `local.reasonCode`, `local.reasonParams`, `local.reasonCodes` y `local.signalCodes`; la presentación traduce
    el código y usa el texto original solo como respaldo para informes históricos.
90. El informe distingue el `cwd` aportado por el evento (`cwdSource = event`) del que usa el análisis cuando
    falta (`cwdEffective = workspaceRoot`, `cwdSource = workspace-fallback`). La ausencia de `cwd` no cambia la
    contención: las rutas relativas se resuelven contra la raíz del workspace.

## Decisiones consultivas, Git y reportes

91. Un veto del LLM es una recomendación consultiva: no se envía una respuesta automática de rechazo y la
    solicitud sigue pendiente para que el usuario decida. Un bloqueo de política se registra como `blocked` o
    manual; `failed` se reserva para errores técnicos reales.
92. Las lecturas de Git producen `git.read` y pueden autoaprobarse según la política. Las escrituras producen
    `git.write` y nunca se autoaprueban, incluidas las categorías personalizadas.
93. Acceder a metadatos de `.git` no es `secrets.read` por sí solo. Solo las credenciales explícitas de Git
    (`.git-credentials`, claves sensibles de configuración o URLs con credenciales embebidas) generan
    `secrets.read`.
94. Una acción `external_directory` sin ruta verificable dentro del workspace o de las rutas seguras añade
    `outside.workspace` y `unknown`; no puede usar la excepción amplia de `unknown` para autoaprobarse.
95. Las asignaciones locales simples y las rutas creadas por `mktemp` se siguen durante la secuencia para
    resolver su contención. Las variables no resolubles, los comodines de escritura y las rutas dinámicas no
    verificables siguen siendo `unknown`.
96. El informe incluye la huella del código instalado y un resumen de entradas `unknown` por motivo, además del
    `pluginVersion`, para detectar copias desactualizadas y medir la reducción de `unknown`.
