# Changelog

Todas las fechas usan el formato AAAA-MM-DD. Cada entrada describe el comportamiento que ofrece el proyecto
y la garantía que mantiene, no un inventario de funciones.

## [1.1.0] - 2026-12-17

### Permisos y análisis

- El veto del LLM es consultivo: nunca produce una denegación automática. Las solicitudes vetadas siguen
  pendientes para decisión manual y la tarjeta muestra la recomendación.
- Los bloqueos de política se registran como `blocked` o manuales; `failed` queda reservado para errores
  técnicos reales.
- `git.write` nunca se autoaprueba. Las lecturas de Git, incluidas las variantes de worktree, reflog, stash,
  notas y configuración, producen `git.read` y pueden autoaprobarse según la política.
- Los metadatos de `.git` no se consideran lectura de secretos; solo las credenciales explícitas de Git y las
  claves sensibles de configuración producen `secrets.read`.
- Las acciones `external_directory` sin ruta verificable añaden `outside.workspace` y `unknown`.
- Las asignaciones locales simples y las rutas creadas con `mktemp` se siguen durante la secuencia para
  resolver su contención sin perder el fail-closed.
- Se reducen los `unknown` en tuberías POSIX sin empate artificial con Nushell, en utilidades de lectura
  (`readlink`, `stat`, `cal`, `npm explain`, `gh`), en filtros de `jq` y en código inline de Perl.
- El informe incluye `pluginFingerprint` y `unknownSummary` para detectar copias desactualizadas y medir la
  reducción de `unknown`.

### Documentación y skills

- `AGENTS.md` queda como índice de reglas duras, mapa de lectura y catálogo de skills.
- Las reglas detalladas viven por tema en `AGENTS/` y los procedimientos paso a paso en `.opencode/skills/`.
- `docs/index.md` es el mapa de documentación; `docs/how-to/` enlaza a las skills canónicas sin duplicar pasos.
- `README.md` queda como portada y uso rápido; el detalle técnico vive en `docs/`.
- `docs/repository.md` separa el mantenimiento del repositorio y `docs/release.md` concentra la decisión de
  versión, empaquetado y publicación.
- Las pruebas documentales comprueban enlaces de `AGENTS/` y `.opencode/skills/`, frontmatter de skills, mapa de
  dueños y ausencia de `AGENTS.md` dentro del plugin.
- Las skills conservan ejemplos, reglas, tests y documentos a actualizar de las guías anteriores; catálogo,
  dialectos, canales y runtimes tienen skills propias.
- `docs/start/instalacion-telegram.md` conserva la creación del bot, obtención de IDs, credenciales y grupos.
- `docs/command-reference.md`, `docs/repository.md`, `docs/release.md` y `AGENTS/workflow.md` recuperan
  comportamiento de comandos, checklist de publicación, release manual y checklist completo de cierre.

## [1.0.0] - 2026-12-01

Primera versión pública. El plugin se distribuye como directorio TypeScript para OpenCode V2 y se instala
copiando `plugins/telegram-bridge-guardian/` en el directorio de plugins de OpenCode.

### Puente con Telegram

- Panel operativo por solicitud y sesión raíz, con estado, duración, último paso, actividad, permisos
  pendientes, decisiones, tokens y coste.
- Notificaciones seleccionables de inicio, progreso, cierre, error, interrupción y cambios de modelo o agente.
- Tarjetas de permiso y de formulario con botones, comandos y respuesta de texto, correlacionadas por
  `requestID`.
- Comandos de sesión, permisos, auditoría, configuración y diagnóstico.
- Entrega con reintentos, backoff, tratamiento de `429` y HTTP 409, y fallback de HTML a texto plano.
- Historial efímero por sesión y limpieza al iniciar otra petición o al parar el plugin.

### Permisos y seguridad

- Motor determinista de capacidades, riesgo y recomendación local antes de publicar una tarjeta.
- Autoaprobación opcional con OpenCode Go, desactivada por defecto y reiniciada al cambiar de modelo.
- Precheck con comando completo, hash coincidente, confianza mínima y política de capacidades.
- El LLM solo puede vetar o añadir capacidades; nunca autoriza por sí solo.
- Excepción acotada de `unknown` en el perfil amplio, marcada en el informe y limitada por confianza,
  integridad y capacidades prohibidas.
- Identidad por chat autorizado, allowlist y aislamiento por workspace.
- Redacción centralizada de secretos, truncado de campos y saneamiento de controles bidi y zero-width.
- Límite de 64 bytes en `callback_data` y escape HTML en todos los mensajes.

### Análisis de comandos

- AST real para shells POSIX, PowerShell, cmd y Nushell, con herencia de plataforma y dialecto.
- Catálogo por sistema operativo, aplicación y herramienta, con capacidades, riesgo y motivos.
- Detección de tuberías, redirecciones, subshells, heredocs, wrappers, `find -exec`, `xargs` y scripts de
  proyecto.
- Fail-closed: una región no interpretada, un comando desconocido o una ruta dudosa se convierten en
  `unknown` o revisión.
- La detección de shell no confunde `PSModulePath` de un Linux con PowerShell instalado con el shell efectivo.
- Contención de rutas, symlinks y rutas sensibles, con aislamiento por workspace y rutas seguras explícitas.
- `git tag`, `git tag -l`, `git tag --list`, `git tag -n` y `git tag -v` se tratan como lectura. Crear,
  forzar o borrar etiquetas se trata como escritura; el borrado añade `fs.delete`.
- `gh --version`, `gh --help` y sus alias cortos se tratan como lectura sin red; las operaciones reales
  conservan `net.outbound`.
- Un `PATH` entrecomillado con `$PATH` y encadenado con `&&` no genera `unknown`.

### Compatibilidad

- OpenCode 2.3.0 o superior; validado con 2.4.3.
- Windows nativo, WSL, Linux, macOS, BSD, Android/Termux, Cygwin y MSYS/Git Bash.
- Node.js 22.22.2 o superior para desarrollo, typecheck y tests.
- Adaptadores de canal y runtime separados de la lógica de dominio.

### Desarrollo y documentación

- TypeScript estricto, tests con `node:test` y contratos de tipos separados.
- Tipos de Node alineados con el mínimo soportado (22.x) y compatibilidad con `@types/node` recientes.
- CI con typecheck en Linux, Windows y macOS (runner Intel), tests en Linux y auditoría de dependencias.
- La auditoría de CI separa runtime (bloqueante), críticos de desarrollo (bloqueante) y altos de desarrollo
  (informativo, visible en el log y en Dependabot).
- La publicación de un tag `v*` valida la versión y publica la release con el `.tar.gz` y `SHA256SUMS`.
- README con badges de CI, release, licencia, seguridad, compatibilidad y desarrollo asistido por IA.
- `Security and tests` y `CodeQL` no se duplican en ramas con PR: `push` solo en `master` y `pull_request` para PR.
- El test de `git config` fija POSIX para no depender de variables de PowerShell del runner.
- El `User-Agent` de OpenCode Go se deriva de la versión efectiva del plugin.
- El fallback de texto plano usa `htmlToPlainText`, documentado como conversión y no como saneador HTML.
- Los tests de expresiones regulares no incluyen patrones catastróficos que CodeQL confunda con código de
  producción.
- CodeQL, dependency review y Dependabot para el repositorio público.
- Documentación de arquitectura, comandos, eventos, seguridad, privacidad, soporte y publicación.
- Referencia canónica de variables de entorno por niveles, con las funcionalidades clave destacadas.
- Guía de diagnóstico y soporte para activar logs e informes, revisarlos y adjuntarlos sin secretos.
- Guías de extensión sin duplicados para comandos de Telegram, eventos y catálogo de comandos.
- Tests de deriva documental y de enlaces relativos.
- Empaquetado con `VERSION`, licencia, avisos de terceros y README del plugin.
