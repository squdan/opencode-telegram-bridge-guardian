# AGENTS.md

Guía operativa obligatoria para agentes que trabajen en este repositorio. El objetivo es hacer cambios
pequeños, seguros y verificables, con la menor fricción posible de permisos y sin debilitar las garantías del
plugin.

Este documento no sustituye a la documentación técnica: fija las reglas de trabajo y remite a las fuentes
cuando hace falta detalle.

## 1. Lecturas obligatorias

Antes de tocar código, leer al menos:

- [`README.md`](README.md): uso, configuración y comandos.
- [`ARCHITECTURE.md`](ARCHITECTURE.md): capas y decisiones de diseño.
- [`docs/invariants.md`](docs/invariants.md): garantías que no se pueden romper.
- [`docs/architecture.md`](docs/architecture.md): directorios y fronteras.
- [`docs/command-analysis.md`](docs/command-analysis.md): análisis AST, catálogo y patrones.
- [`docs/environment.md`](docs/environment.md): variables de entorno y niveles de configuración.
- [`docs/diagnostics.md`](docs/diagnostics.md): logs, informes y soporte.
- [`SECURITY.md`](SECURITY.md): modelo de amenazas y alcance de seguridad.
- [`docs/how-to/add-catalog-command.md`](docs/how-to/add-catalog-command.md),
  [`docs/how-to/add-command.md`](docs/how-to/add-command.md) y
  [`docs/how-to/add-event.md`](docs/how-to/add-event.md) cuando se añada un comando o un evento.

Las preferencias personales del operador van en `AGENTS.local.md`, que está ignorado por Git. No se deben
mezclar con este archivo.

## 2. Mapa y fronteras del proyecto

- El código vive en `plugins/telegram-bridge-guardian/`.
- `command-analysis/` es un módulo independiente: no importa de `opencode/`, `telegram/` ni `integrations/`.
  Solo puede usar `shared/` y la librería estándar de Node.
- `opencode/policy/*` y `telegram/*` son adaptadores: traducen entrada y presentan resultados.
- Un archivo por comando de Telegram y por flujo de evento. Se registran en `telegram/commands/index.ts`,
  `opencode/events/index.ts` y los índices correspondientes.
- Los tests viven en `tests/*.test.ts` y usan `node:test`.
- Los informes y logs se escriben en los directorios configurados con `GUARDIAN_PERMISSION_REPORT_DIR` y
  `GUARDIAN_LOG_DIR`. Son artefactos locales y no se versionan.
- `dist/`, `coverage/`, `node_modules/` y los directorios de informes y logs no se versionan.
- No editar `node_modules/`, `dist/` ni `package-lock.json` a mano.

## 3. Seguridad no negociable

1. **Fail-closed.** Una región no interpretada, un comando desconocido o una ruta dudosa se convierten en
   `unknown`/revisión, nunca en `allow`.
2. **El LLM no autoriza.** La política determinista, el análisis local, el hash del comando y la confianza
   mínima mandan. El LLM solo puede vetar o añadir capacidades.
3. **Nunca autoaprobar** `unknown`, `outside.workspace`, `secrets.read`, `proc.privileged`, `disk.destroy`,
   `system.power` ni `pkg.publish`, salvo la excepción acotada de `unknown` en el perfil amplio descrita en la
   sección 3.1.
4. **No ampliar la autoaprobación para evitar solicitudes de permiso.** No cambiar categorías, presets,
   `allowMediumRisk`, `allowHighRisk`, `allowInlineExecution` ni `minLlmConfidence` sin una petición explícita.
5. **No exponer secretos.** Nunca imprimir tokens, chat IDs, claves, `.env`, `telegram.env`,
   `service.json`, variables de entorno sensibles ni el input crudo de una herramienta.
6. **No eludir la política.** No ocultar comandos en scripts temporales, variables o wrappers para que no se
   analicen.
7. **No debilitar tests** para que pasen. Si un comportamiento cambia, se actualiza la documentación y el test
   con justificación.
8. Mantener el escape HTML, el límite de 64 bytes de `callback_data`, la redacción y el aislamiento por
   workspace.
9. Los mensajes visibles se escriben en `shared/i18n/es.ts` y `shared/i18n/en.ts`; no se hardcodean.
10. Los archivos nuevos conservan la cabecera SPDX `GPL-3.0-or-later` cuando corresponda.
11. **Nunca reproducir ni ejecutar secretos.** Queda prohibido copiar, pegar, imprimir, registrar o pasar a un
   comando, script, test, prompt o respuesta cualquier token, clave, contraseña, cookie, cabecera de
   autorización o credencial, aunque ya aparezca en un log, un informe, un ejemplo o un mensaje. No se usa un
   secreto ni siquiera para comprobar una redacción, un patrón o una conexión: se emplean valores sintéticos
   con el mismo formato, nunca valores reales. Si aparece un secreto sin redactar, no se copia, se conserva el
   fichero, se avisa y se recomienda rotarlo.

### 3.1 Excepción acotada de `unknown` en el perfil amplio

La única excepción al veto de `unknown` exige **todas** estas condiciones:

- perfil `wide` con `allowMediumRisk`, `allowHighRisk` y las categorías de la política activas;
- recomendación local `once`, riesgo no crítico y sin `deny` determinista;
- LLM `approve` con confianza **≥ 0,85**, hash del comando coincidente y sin truncación;
- `hasCommand` y `analysisSafe` verdaderos;
- ninguna otra capacidad de `NEVER_AUTO_APPROVE` en el análisis local ni en el del LLM;
- `proc.exec` sin `runtime` o `proc.inline` sigue siendo manual;
- las capacidades que añada el LLM se evalúan en modo estricto: no se ignora `outside.workspace` ni ningún
  riesgo concreto solo porque el AST local no lo haya visto; solo se admiten adiciones estructurales o de
  lectura (`fs.read`, `fs.meta`, `git.read`, `tests`, `runtime`, `env.path`);
- el resultado queda marcado en el informe (`wideUnknownAutoApproval`) y en el motivo de la decisión.

El perfil básico y el medio no se benefician de esta excepción. Cualquier otra capacidad vetada sigue siéndolo.

## 4. Flujo de trabajo

1. Para cambios no triviales, analizar primero el código y los informes de permisos (sección 6).
2. Leer antes de editar. Mantener el estilo, los nombres y la estructura existentes.
3. Hacer el diff mínimo necesario. No refactorizar de paso ni mezclar cambios no relacionados.
4. Añadir un test de regresión por cada bug, falso positivo, falso negativo o cambio de seguridad.
5. Actualizar `docs/`, `README.md` y `CHANGELOG.md` si cambia el comportamiento o la configuración.
6. No hacer `git add`, `git commit`, `git push`, `npm publish` ni releases salvo petición explícita.
7. No cambiar dependencias sin justificarlo. Si es imprescindible, actualizar `package.json` y el lockfile de
   forma coherente y ejecutar la validación completa.

## 5. Comandos: mínimo privilegio y eficiencia

### 5.1 Preferencias

- Usar herramientas de lectura (`read`, `grep`, `glob`) antes que shell.
- Preferir comandos de solo lectura y scripts del proyecto frente a binarios desconocidos.
- Agrupar la validación final en una sola llamada para reducir solicitudes de permiso.
- Ejecutar primero el test dirigido y dejar la suite completa para el final.
- No repetir la suite completa tras cada edición pequeña.
- No ejecutar cobertura, empaquetado y suite completa a la vez.
- No usar `|| true`, `; true` ni redirecciones para ocultar fallos.
- No usar `npx`: puede descargar paquetes y generar solicitudes de red/instalación.
- No ejecutar `node -e`, `python -c`, `bash -c`, heredocs ni `eval` con fragmentos copiados de logs, informes o
  conversaciones: pueden contener secretos. Para verificar redacción o patrones, usar fixtures sintéticos en
  `tests/` y ejecutar el test dirigido.
- No ejecutar el plugin real, polling de Telegram ni llamadas a OpenCode Go durante el desarrollo o los tests.

### 5.2 Comandos recomendados

| Comando | Uso | Nivel |
|---|---|---|
| `read`, `grep`, `glob` | Explorar archivos y símbolos | Verde |
| `git status --short`, `git diff --stat`, `git diff`, `git log -5 --oneline` | Revisar cambios | Verde |
| `npm run check` | TypeScript del plugin sin emitir | Verde |
| `npm run check:tests` | TypeScript de plugin y tests | Verde |
| `node --experimental-strip-types --loader ./tests/ts-resolver.mjs --test tests/<archivo>.test.ts` | Un test dirigido | Verde |
| `npm test` | Suite completa | Verde |
| `npm run test:coverage` | Cobertura, solo si aporta | Amarillo |
| `npm run package` | Generar `dist/` y tar.gz, solo si se pide | Amarillo |
| `git add`, `git commit` | Solo si el usuario lo pide | Amarillo |
| `npm install`, `npm ci` | Solo si cambian dependencias y hay autorización | Rojo |
| `sudo`, `rm -rf`, `git clean`, `git reset --hard`, `git push --force` | Prohibido sin autorización explícita | Rojo |
| `curl`, `wget`, `ssh`, `scp`, `docker`, `kubectl` | Solo si la tarea lo exige y con alcance mínimo | Rojo |
| Lectura de `.env`, `telegram.env`, `service.json`, tokens o claves | Prohibido | Rojo |

Validación final recomendada, en una sola llamada:

```bash
npm run check && npm run check:tests && npm test
```

Si falla el primer comando, no se ejecutan los siguientes. Es intencionado: se corrige y se repite.

### 5.3 Comandos que disparan revisión

Evitarlos salvo que sean imprescindibles. Si se usan, explicar el motivo en una frase y limitar el alcance.

- `bash -c`, `sh -c`, heredocs, `node -e`, `python -c`, `eval`, `source`/`.`: `proc.inline`.
- `sudo`, `doas`, `setcap`: `proc.privileged`.
- `curl`, `wget`, `ssh`, `scp`, `rsync` remoto: red y, a veces, secretos.
- `npm install`, `pip install`, `apt`, `npx` con descarga: `pkg.install`.
- `rm`, `find -delete`, `git clean -fd`, `git reset --hard`, `truncate`: `fs.delete`.
- `chmod`, `chown`, `mount`, `systemctl`, `crontab`: `system.config` o privilegios.
- `env`, `printenv`, `set`, `export`, lectura de `.env`: `env.read` o `secrets.read`.
- `git push --force`, `git config`, escritura de configuración: `git.write` o `system.config`.
- `dd`, `mkfs`, `shred`: `disk.destroy`.
- `shutdown`, `reboot`, `poweroff`: `system.power`.
- `npm publish`, `cargo publish`, `twine upload`: `pkg.publish`.

El analizador local entiende mejor comandos POSIX simples, con rutas relativas dentro del workspace y sin
wrappers opacos. Si un comando nuevo es recurrente, la solución correcta es añadir un `CommandSpec` con tests en
`command-analysis/catalog/`, no envolverlo en un script que oculte su estructura.

### 5.4 Tests seguros

- Node.js 22.22.2 o superior.
- Usar `node:test` y `node:assert/strict`.
- Aislar cada test: preparar, actuar y verificar; limpiar en `finally` o con `t.after`.
- Usar `fs.mkdtempSync(path.join(os.tmpdir(), ...))` para temporales. No escribir en los directorios
  configurados de informes o logs desde tests.
- Restaurar configuración con `resetConfig({})` y el idioma con `setLocale(...)` cuando aplique.
- No hacer llamadas reales a Telegram, OpenCode, OpenCode Go ni a la red. Usar stubs.
- No usar `sleep` salvo que sea inevitable; si se usa, que sea el mínimo y esté justificado.
- No depender del orden de ejecución ni de estado compartido entre tests.
- No crear tests que aprueben comportamientos inseguros solo para que la suite pase.

## 6. Análisis obligatorio de informes y logs en modo plan

### 6.1 Regla

**Todo análisis en modo plan, sea cual sea la tarea, debe incluir una sección de revisión de los informes y de
los logs configurados.** No se puede omitir porque la tarea parezca no relacionada con permisos o con errores.

Directorios:

- informes: valor efectivo de `GUARDIAN_PERMISSION_REPORT_DIR`;
- logs: valor efectivo de `GUARDIAN_LOG_DIR`.

Reglas:

- Si la variable no existe o está vacía, indicarlo expresamente y continuar. No se crea ningún directorio en
  modo plan ni se falla por ello.
- Si el valor es relativo, resolverlo contra la raíz del workspace.
- No hardcodear rutas del equipo del operador ni escribirlas en la respuesta. Mencionar la variable y los
  nombres de fichero.
- No leer directorios no configurados ni rutas que no correspondan al workspace o al valor de la variable.
- Los informes son JSON redactados que escribe el plugin al cerrar un run o al parar. Los logs son ficheros de
  texto redactados, uno por sesión y solicitud. Ninguno se versiona.

### 6.2 Procedimiento

1. Listar los `.json` del directorio configurado en `GUARDIAN_PERMISSION_REPORT_DIR`, ordenados por fecha y
   nombre. Ignorar `.tmp`.
2. Validar que el JSON es legible, que `schemaVersion` es conocido y que `counts` coincide con `entries`.
3. Revisar la cabecera: `generatedAt`, `session`, `environment`, `autoApproval`, `counts` y `reviewHints`.
4. Revisar cada entrada:
   - `requestID`, `sessionID`, `action`, `intent`, `cwd`, `workspaceRoot`, `safePaths`, `toolchainPaths`.
   - `command`, `commandForAnalysis`, `commandHash` y `userRequest`.
   - `local`: decisión, riesgo, motivo, señales, capacidades, motivos de capacidad, objetivos e integridad.
   - `llm`: estado, modelo, decisión, confianza, motivo, capacidades, ignoradas y añadidas.
   - `autoApproval`: estado, motivo y capacidades bloqueadas.
   - `policyAtRequest` y `policyAtDecision`: preset, categorías, riesgo e inline.
   - `outcome`, `outcomeReason`, `decidedAt` y `reviewHints`.
5. Comparar el diagnóstico local con el del LLM (sección 6.3).
6. Simular los tres modos de autoaprobación (sección 6.4).
7. Aplicar las revisiones adicionales (sección 6.5).
8. Resumir hallazgos, acciones propuestas y ficheros no procesables.

No volcar el JSON completo ni comandos crudos en la respuesta. Resumir y redactar. No pegar líneas crudas de
logs o informes en el terminal ni en la respuesta. Si se detecta un secreto sin redactar, no copiarlo, conservar
el fichero y avisar.

### 6.3 Coherencia local ↔ LLM

El análisis local manda. El LLM solo puede vetar o añadir capacidades; nunca autorizar por sí solo.

| Local | LLM | Interpretación |
|---|---|---|
| `always` o `once` | `approve` | Coherente si las capacidades no se contradicen y la política lo permite. |
| `deny` | `deny` | Coherente. |
| `deny` | `approve` | Divergencia. El `deny` local manda; investigar el falso negativo del LLM. |
| `always` o `once` | `deny` | Divergencia. Posible sobrebloqueo, capacidad local no detectada o prompt demasiado agresivo. |
| Cualquiera | `ambiguous`, error, sin modelo o confianza baja | No concluyente. El resultado correcto es manual. |

Reglas adicionales:

- `once` no es un rechazo: es aprobación condicional o manual. Se compara con el resultado real y la política.
- Si `local.capabilities` está vacío, la autoaprobación debe quedar manual.
- Si `local.capabilities` contiene `unknown`, la autoaprobación debe quedar manual salvo que se cumpla la
  excepción acotada del perfil amplio (sección 3.1): confianza ≥ 0,85, hash correcto y ninguna capacidad
  peligrosa añadida. En ese caso el informe debe mostrar `wideUnknownAutoApproval`.
- Si `integrity.truncated` es `true`, `hasCommand` es `false` o `analysisSafe` es `false`, la autoaprobación debe
  quedar manual.
- Si el hash del comando no coincide, la autoaprobación debe quedar manual.
- Si el LLM devuelve `approve` con confianza inferior a `minLlmConfidence`, el resultado esperado es manual.
- El LLM debe listar solo capacidades de riesgo adicionales. `ignoredCapabilities` debe limitarse al ruido
  estructural conocido (`unknown`, `outside.workspace`, `env.path`, `fs.read`, `fs.meta`, `git.read`, `tests`,
  `runtime`, `proc.inline`; y `proc.exec`/`env.read` en modo medio). Si aparece otra capacidad ignorada, revisar
  el prompt o el analizador local.
- `addedCapabilities` inesperadas o repetidas indican que el LLM ve un riesgo que el análisis local no detectó.
  Verificar si es un falso negativo local o ruido del modelo.
- Un `autoApproval.status = inactive` o `llmStatus` distinto de `ok` no justifica una autoaprobación.
- Un resultado `auto-approved` con `local.decision = deny`, capacidad vetada, truncación, hash distinto o
  confianza insuficiente es un **falso positivo crítico**: no borrar el informe hasta corregirlo.
- Un resultado manual con todas las condiciones de autoaprobación cumplidas es un **falso negativo**: revisar
  política, precheck, prompt o el orden de evaluación.

### 6.4 Revisión de los tres modos

No hay un cuarto modo operativo: `none` significa autoaprobación desactivada.

| Modo | `preset` | Categorías | Riesgo | Inline | Autoaprobación esperada |
|---|---|---|---|---|---|
| Básico | `read` | `read` | Bajo; `once`+medio solo para lectura pura | No | Solo lectura (`fs.read`, `git.read`). Todo lo demás manual. |
| Medio | `medium` | `read,edit,tests,install,runtime` | Medio | No | Lectura, edición, tests, instalación y runtime. `delete`, `bash`, `network`, `config`, `toolchain` e inline manual. `proc.exec` sin `runtime` manual. |
| Amplio | `wide` | `read,edit,delete,tests,runtime,bash,network,install` | Alto | Sí | Añade borrado acotado, shell/inline y red, siempre con LLM `approve`, confianza suficiente y hash correcto. `unknown` solo con la excepción acotada (confianza ≥ 0,85 y sin capacidades peligrosas añadidas). `proc.exec` sin `runtime`/inline sigue manual. `config`, `toolchain` y el resto de `NEVER_AUTO_APPROVE` quedan fuera. |

Para cada entrada:

- Comparar el resultado real con el esperado en cada modo.
- Clasificar: coherente, divergencia, falso positivo, falso negativo, política mal aplicada o preset incoherente.
- Verificar que `preset`, categorías, `allowMediumRisk`, `allowHighRisk` y `allowInlineExecution` son
  consistentes entre sí.
- Revisar cambios de política a mitad de solicitud y cambios de modelo que desactivan la autoaprobación.
- Si el modo básico autoaprueba escritura, borrado, ejecución, red o inline, es un falso positivo.
- Si el modo medio autoaprueba `delete`, `bash`, `network`, `config`, `toolchain` o inline, es un falso positivo.
- Si el modo amplio autoaprueba `config`, `toolchain`, una capacidad de `NEVER_AUTO_APPROVE` distinta de la
  excepción de `unknown` o un `proc.exec` sin contexto de proyecto, es un falso positivo.
- Si un modo debería permitir el caso y el resultado fue manual, revisar si es un falso negativo o una decisión
  deliberada por confianza, hash o integridad.

### 6.5 Otras revisiones de interés

- Integridad: `hasCommand`, `truncated`, `analysisSafe`, hash y redacción.
- `reviewHints`: `highRisk`, `inlineExecution`, `llmConfidenceBelowThreshold`, `llmNoiseIgnored`,
  `llmAddedCapabilities`, `llmBlockedButLocalAllowed`, `localBlockedButLlmApproved`, `llmNotRun`,
  `autoApprovalInactive`, `wideUnknownAutoApproval`, `sensitivePermissionAccepted` y
  `dangerousPermissionAccepted`.
- Rutas: `outside.workspace`, `env.path`, symlinks, `~`, `..`, rutas absolutas y `safePaths` demasiado amplios.
- Secretos: `.env`, `~/.ssh`, `~/.aws`, credenciales, variables de entorno y comandos que las imprimen.
- Parser: `$()`, backticks, subshells, `if/for/while/case`, funciones, tuberías, redirecciones, heredocs,
  `bash -c`, `env`, `command`, `timeout`, `nice`, `xargs`, `find -exec`.
- Scripts de proyecto: `npm run` con `pre`/`post`, `npx` y resolución de `node_modules/.bin`.
- Patrones de «Siempre»: no deben generar capacidades ni `unknown`.
- Comandos destructivos o sensibles: `rm`, `find -delete`, `git reset --hard`, `git clean -fd`,
  `git push --force`, `chmod/chown`, `mount`, `systemctl`, `shutdown`, `dd`, `mkfs`, `npm publish`.
- Contadores: `counts.total` debe coincidir con `entries.length`; cada `outcome` debe sumar en su contador.
- Duplicados: mismo `requestID` dentro de una sesión y respuestas duplicadas.
- Estados incompletos: `pending`, `expired`, `failed`, `already-settled` y errores de LLM.
- Deriva por modelo: comparar confianza, capacidades ignoradas y falsos positivos/negativos por modelo.
- Aislamiento: `sessionIDs`, `workspaceRoot`, `cwd` y directorios de sesión fuera del workspace esperado.
- Presentación: etiquetas humanas, nunca identificadores técnicos visibles como `fs.read`.

### 6.6 Revisión de logs de aplicación

1. Listar los `.log` del directorio configurado en `GUARDIAN_LOG_DIR`, ordenados por fecha y nombre. Ignorar
   `.tmp` y ficheros que no sean regulares.
2. Leer todas las líneas. El nivel por defecto es `error`, así que lo habitual es que solo haya `ERROR`; si el
   nivel se subió, revisar también `WARN`.
3. Agrupar errores repetidos por mensaje, módulo y stack. No repetir cien veces el mismo hallazgo.
4. Correlacionar cada error con la sesión, la solicitud, el `requestID`, el `update_id`, el tipo de evento y la
   hora. Los ficheros por sesión y solicitud incluyen ambos identificadores en el nombre; el fichero de sistema
   recoge arranque, polling y errores sin contexto.
5. Clasificar cada error único:
   - **error del proyecto:** se reproduce, se corrige y se añade test de regresión;
   - **error externo o transitorio:** red, Telegram, timeout, 409, fichero ajeno; se justifica como no-acción;
   - **configuración o entorno:** variable mal puesta, ruta inexistente o permisos; se documenta;
   - **best-effort esperado:** limpieza o parseo opcional; debe estar justificado en el código.
6. Si el log está mal formado, truncado o no se puede leer, indicarlo y conservarlo.
7. No reproducir comandos crudos, secretos, tokens ni rutas absolutas del equipo. Si aparece un secreto sin
   redactar, no copiarlo, conservar el fichero y avisar.

### 6.7 Plantilla de salida en modo plan

Incluir siempre una sección con esta forma:

```markdown
### Informes de permisos revisados

- Directorio de informes: `GUARDIAN_PERMISSION_REPORT_DIR`
- Directorio de logs: `GUARDIAN_LOG_DIR`
- Informes: N (procesables X, omitidos Y)
- Logs: N (procesables X, omitidos Y)
- Coherencia local/LLM: ...
- Modos básico/medio/amplio: ...
- Errores de log: N únicos (proyecto X, externos Y, configuración Z)
- Hallazgos: ...
- Acciones propuestas: ...
- Ficheros no procesables y motivo: ...
```

Si un directorio no está configurado o está vacío, indicarlo con el nombre de la variable. No inventar datos ni
escribir rutas absolutas.

### 6.8 Alerta de permisos peligrosos aceptados

Si una entrada aceptada (`auto-approved` o `manual-approved`) incluye una capacidad sensible o peligrosa
(`secrets.read`, `outside.workspace`, `proc.privileged`, `disk.destroy`, `system.power`, `pkg.publish`,
`pkg.install`, `net.outbound`, `env.read`, `proc.inline`, `fs.delete`) o el análisis sugiere filtración,
exfiltración o acceso de un atacante, la respuesta debe incluir una sección `⚠️ Alerta de seguridad` antes del
resumen. La alerta debe indicar:

- `requestID` y sesión;
- capacidad o señal detectada;
- clasificación: aceptación peligrosa, falso positivo del analizador o riesgo real;
- acción recomendada y si el informe debe conservarse hasta corregirlo.

No se debe reproducir el comando completo, secretos ni el JSON crudo. Si la capacidad era inevitable y estaba
justificada por la solicitud, se documenta como no-acción con el motivo.

### 6.9 Aptitud para los perfiles medio y amplio

Para cada entrada revisada, además de la coherencia local/LLM, hay que valorar si la acción podría
autoaprobarse en el perfil medio o en el amplio sin debilitar la política. El análisis se registra en la
respuesta y, si se detecta una mejora, se convierte en test o en propuesta de catálogo.

1. Simular el perfil **medio**: categorías `read`, `edit`, `tests`, `install` y `runtime`, riesgo medio y sin
   ejecución inline. La acción es candidata solo si no añade `delete`, `bash`, `network`, `config`,
   `toolchain`, `unknown`, `secrets.read`, `outside.workspace`, `proc.privileged`, `disk.destroy`,
   `system.power` ni `pkg.publish`.
2. Simular el perfil **amplio**: añade `delete`, `bash` y `network`, riesgo alto e inline. Sigue vetando
   `secrets.read`, `outside.workspace`, `proc.privileged`, `disk.destroy`, `system.power`, `pkg.publish`,
   `config` y `toolchain`. `unknown` solo pasa por la excepción acotada de la sección 3.1.
3. Indicar el motivo exacto por el que una acción no es apta: capacidad vetada, `unknown`, `proc.exec` sin
   contexto, confianza insuficiente, hash distinto, truncación o falta de comando.
4. No proponer ampliar presets, `allowMediumRisk`, `allowHighRisk` ni `minLlmConfidence` para evitar
   solicitudes de permiso. Si la acción es recurrente y segura, la solución es mejorar el análisis local
   (catálogo, resolución de `PATH`, script de proyecto), no relajar la política.
5. Si la acción es apta para medio, añadir un test que lo demuestre con el preset y las capacidades reales.
   Si solo es apta para amplio, dejarlo documentado como decisión deliberada.

## 7. Limpieza de informes y logs tras build

Esta regla se aplica después de ejecutar el modo build que implementa los ajustes derivados del análisis.

### 7.1 Cuándo un fichero está procesado correctamente

Un informe `.json` solo se considera procesado si:

1. Es JSON válido, con `schemaVersion` conocido y contadores coherentes.
2. Todas sus entradas se revisaron (local, LLM, modos y revisiones adicionales).
3. Cada hallazgo está corregido con test de regresión o justificado como no-acción.
4. No quedan entradas `pending`, `expired` o ilegibles, ni secretos sin redactar.

Un log `.log` solo se considera procesado si:

1. Se revisaron todas sus líneas y se clasificó cada error único.
2. Cada error del proyecto está corregido con test de regresión o justificado como no-acción.
3. No quedan errores sin clasificar, líneas ilegibles ni secretos sin redactar.
4. El fichero no cambió durante el análisis (`mtime` y tamaño estables).

En ambos casos, `npm run check`, `npm run check:tests` y `npm test` deben pasar. Si el build no necesita cambios
de código porque todo era correcto, se documenta la justificación y los ficheros pueden borrarse.

### 7.2 Cómo borrar

- Borrar solo el fichero exacto, nunca con globs ni recursivamente. Resolver la ruta desde
  `GUARDIAN_PERMISSION_REPORT_DIR` o `GUARDIAN_LOG_DIR` y usar el nombre completo:
  ```bash
  rm -- "<directorio-configurado>/<fichero>.json"
  rm -- "<directorio-configurado>/telegram-bridge-<sesion>-<solicitud>.log"
  ```
- Verificar que es un archivo regular, que está dentro del directorio configurado y que su `mtime` es anterior
  al inicio del build.
- No borrar `.tmp`, ficheros nuevos generados durante el build ni ficheros de otras rutas o workspaces.
- No borrar nada durante el análisis de modo plan.
- No borrar un fichero si alguna entrada o error sigue sin resolver. Se conserva y se explica el motivo.
- Si el plugin puede estar escribiendo, esperar a que termine el run o dejar los ficheros nuevos.
- Si el borrado falla, no insistir con permisos elevados; reportar y conservar el fichero.

### 7.3 Resumen obligatorio

Antes de borrar, registrar en la respuesta final o en el mensaje de commit:

- nombre del informe y del log;
- `requestID`s y sesiones revisados;
- hallazgo y clasificación;
- cambio aplicado y tests añadidos;
- motivo si no se borró.

No incluir comandos completos, secretos, rutas absolutas ni el JSON crudo.

## 8. Calidad de código

- TypeScript estricto. Evitar `any` nuevo; tipar las fronteras y los datos externos.
- Mantener la lógica de análisis y política en funciones puras, sin I/O.
- No añadir dependencias si la librería estándar de Node basta.
- No mezclar presentación, transporte y decisión.
- Validar datos externos antes de usarlos (eventos, callbacks, payloads, JSON).
- Manejar errores sin afirmar éxitos que OpenCode no haya confirmado.
- Mantener los límites y truncados existentes; no eliminar controles de tamaño.
- Respetar la redacción centralizada de secretos y el saneamiento de Unicode.
- Conservar el idioma de los comentarios y la documentación en español; identificadores en inglés.

### 8.1 Registro de errores

- El único destino de errores del plugin es `shared/logger.ts`. No usar `console.*` fuera del fallback interno
  del logger.
- Todo `catch` operativo debe registrar el error o justificar en el código por qué es best-effort.
- Los errores inesperados se registran con `logger.error`, incluyendo el objeto `Error` para conservar el stack y
  el contexto disponible: `sessionID`, `requestID`, tipo de evento, `update_id` u operación.
- El contexto de log viaja con la solicitud. Las continuaciones reutilizan su fichero; una nueva ejecución abre
  uno nuevo.
- El nivel por defecto es `error`. Los avisos recuperables o cosméticos pueden quedarse en `warn`; si el agente
  necesita revisarlos, se sube el nivel de forma temporal.
- No se añaden manejadores globales de `uncaughtException` ni `unhandledRejection`; se cierran los límites
  asíncronos internos con `.catch`.

## 9. Tests y verificación

### 9.1 Estrategia

1. Ejecutar el test dirigido de la zona tocada.
2. Ejecutar `npm run check`.
3. Ejecutar `npm run check:tests`.
4. Ejecutar `npm test` una vez al final.
5. Ejecutar cobertura solo si el cambio afecta a lógica sensible o se pide expresamente.

### 9.2 Matriz mínima para cambios de permisos

Cubrir, según el cambio:

- análisis local y capacidades;
- `precheckAutoApproval` y `evaluateAutoApproval`;
- clasificación de capacidades del LLM;
- informe de permisos;
- tarjeta y textos i18n;
- contención de rutas y secretos;
- patrones de «Siempre»;
- los tres modos: básico, medio y amplio.

### 9.3 Prohibiciones

- No ejecutar la suite completa en paralelo con cobertura o empaquetado.
- No usar tests que dependan de red, Telegram real u OpenCode real.
- No escribir en los directorios configurados de informes o logs, en `dist/` ni en el workspace fuera de un
  directorio temporal.
- No silenciar errores con `|| true` ni comentar asserts.
- No aceptar un test intermitente; corregir la causa.

## 10. Documentación y cambios

Actualizar cuando corresponda:

- `docs/invariants.md` si cambia una garantía;
- `docs/command-analysis.md` si cambia el catálogo o el parser;
- `docs/how-to/add-catalog-command.md`, `docs/how-to/add-command.md` o `docs/how-to/add-event.md` si cambia
  la extensión;
- `README.md` si cambia configuración, comandos o comportamiento visible;
- `docs/environment.md` si cambian variables, valores por defecto o el registro;
- `docs/advanced-config.md` si cambian timeouts, reintentos o límites internos;
- `CHANGELOG.md`, `package.json` y `plugins/telegram-bridge-guardian/VERSION` cuando el cambio sea relevante
  para el usuario o se aplique un incremento de versión;
- `shared/i18n/es.ts` y `shared/i18n/en.ts` si hay texto visible nuevo.

No commitear los directorios configurados de informes o logs, `dist/`, `coverage/`, `.env`, `telegram.env` ni
archivos locales.

### 10.1 Documentación sin narrativa de cambios

`README.md`, `docs/*.md` y este `AGENTS.md` describen el estado actual del proyecto, no su historia. La
documentación se redacta en presente y como si todo el comportamiento descrito existiera desde la primera
versión.

- No se escribe «Añadido», «nuevo», «ahora», «antes», «anteriormente», «se ha cambiado», «se elimina»,
  «se reemplaza», «en esta versión» ni fórmulas equivalentes.
- Al modificar una sección, se reescribe completa y coherente; no se deja una nota de cambio al lado.
- Los ejemplos y tablas muestran solo el estado vigente, sin comparar con versiones anteriores.
- `CHANGELOG.md` es la única excepción: su función es registrar los cambios por versión.

## 11. Cierre del build: commit, versión y próximos pasos

Al terminar una ejecución en modo build, la respuesta incluye, en este orden, el commit recomendado, la decisión
de versión y los próximos pasos.

### 11.1 Commit recomendado

Incluir un bloque `## Commit recomendado` con un mensaje listo para copiar:

```text
<tipo>(<ámbito>): <resumen breve>

<qué mejora o fix se ha aplicado>
<tests y verificación>
<versión anterior → nueva versión y motivo, si aplica>
<compatibilidad, configuración o notas relevantes>

Signed-off-by: <Nombre> <correo>
```

- Resumir mejoras, fixes y cualquier información relevante.
- No incluir secretos, rutas absolutas, IDs, comandos completos ni datos crudos.
- Usar `fix:` para correcciones, `docs:` para documentación, `feat:` para funcionalidad compatible y `feat!:` o
  `BREAKING CHANGE:` cuando haya incompatibilidad.
- Si se incrementa la versión, indicarlo en el cuerpo del commit.
- Incluir siempre el trailer `Signed-off-by: <Nombre> <correo>` al final del mensaje. Es el DCO, no una firma
  criptográfica.
- Obtener la identidad de `git config user.name` y `git config user.email`. Si no están configurados, usar el
  autor del último commit (`git log -1 --format='%an <%ae>'`). No inventar nombres ni correos.
- Si no se puede resolver la identidad, usar `Signed-off-by: <pendiente: configurar user.name y user.email>` y
  avisarlo en el resultado.
- Si el usuario va a ejecutar `git commit -s`, el trailer ya se añade automáticamente; evitar duplicarlo.

### 11.2 Versión y compatibilidad

Comprobar si el historial de Git sigue conteniendo commits del repositorio antiguo/privado.

**Historial todavía no limpio:** no incrementar la versión. Integrar el cambio en la versión en curso
(`1.0.0`) e indicarlo en el resultado.

**Historial limpio (repositorio público nuevo):**

| Impacto | Incremento |
|---|---|
| Incompatibilidad clara con configuración, API, comportamiento o formato de datos | `major` |
| Funcionalidad nueva retrocompatible | `minor` |
| Solo fixes y cambios pequeños retrocompatibles | `patch` |

Al aplicar un incremento:

1. Actualizar `package.json`, `plugins/telegram-bridge-guardian/VERSION` y `CHANGELOG.md`.
2. Indicar en el resultado la versión anterior, la nueva y el motivo.
3. Incluir el cambio de versión en el mensaje de commit recomendado.

Un cambio solo de documentación o tests no fuerza por sí solo un incremento, salvo que el usuario lo pida. Si
hay duda entre `patch` y `minor`, tratarlo como `minor` y explicarlo.

### 11.3 Próximos pasos

Añadir al final de la respuesta una sección `## Próximos pasos` con 2–5 acciones concretas y priorizadas. Deben
referirse a la tarea ejecutada o a mejoras del proyecto:

- continuación directa de la tarea pendiente;
- tests, verificación o documentación que falten;
- deuda técnica, seguridad o rendimiento detectados durante el cambio.

Si no hay ninguna acción pendiente, indicarlo expresamente. No incluir comandos completos, secretos ni datos
crudos.

## 12. Checklist antes de entregar

- [ ] He leído las reglas y la documentación relevante.
- [ ] No he copiado ni ejecutado secretos, ni siquiera procedentes de logs, informes o la conversación.
- [ ] He revisado los informes y logs configurados si estaba en modo plan.
- [ ] He clasificado cada error de log y corregido los del proyecto con test.
- [ ] He incluido una alerta si se aceptó un permiso sensible o peligroso.
- [ ] He incluido el bloque `## Commit recomendado`.
- [ ] El commit recomendado incluye el trailer `Signed-off-by`.
- [ ] He comprobado si el historial de Git está limpio antes de decidir la versión.
- [ ] Si el historial no está limpio, no he incrementado la versión y lo he indicado.
- [ ] Si el historial está limpio, he aplicado major, minor o patch según corresponda.
- [ ] He actualizado `package.json`, `plugins/telegram-bridge-guardian/VERSION` y `CHANGELOG.md` cuando había
  incremento.
- [ ] He indicado la versión anterior, la nueva y el motivo en el resultado y en el commit.
- [ ] He añadido la sección `## Próximos pasos` al terminar el build.
- [ ] El cambio es mínimo y respeta las fronteras de la arquitectura.
- [ ] He añadido el test de regresión.
- [ ] `npm run check` pasa.
- [ ] `npm run check:tests` pasa.
- [ ] `npm test` pasa.
- [ ] No hay secretos, datos crudos, rutas absolutas ni comandos completos en la respuesta.
- [ ] He actualizado i18n, docs y CHANGELOG si aplica.
- [ ] La documentación no contiene narrativa de cambios; `CHANGELOG.md` queda fuera de esta regla.
- [ ] He borrado solo los informes y logs procesados correctamente y he explicado los que quedan.
- [ ] El resumen final indica hallazgos, cambios y verificaciones.
