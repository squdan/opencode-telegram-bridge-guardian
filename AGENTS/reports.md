# Informes, logs y limpieza

## Análisis obligatorio de informes y logs en modo plan

### Regla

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

### Procedimiento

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
5. Comparar el diagnóstico local con el del LLM.
6. Simular los tres modos de autoaprobación.
7. Aplicar las revisiones adicionales.
8. Resumir hallazgos, acciones propuestas y ficheros no procesables.

No volcar el JSON completo ni comandos crudos en la respuesta. Resumir y redactar. No pegar líneas crudas de
logs o informes en el terminal ni en la respuesta. Si se detecta un secreto sin redactar, no copiarlo, conservar
el fichero y avisar.

### Coherencia local ↔ LLM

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
  excepción acotada del perfil amplio ([security.md](security.md)): confianza ≥ 0,85, hash correcto y ninguna capacidad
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

### Revisión de los tres modos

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

### Otras revisiones de interés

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

### Revisión de logs de aplicación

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

### Plantilla de salida en modo plan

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

### Alerta de permisos peligrosos aceptados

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

### Aptitud para los perfiles medio y amplio

Para cada entrada revisada, además de la coherencia local/LLM, hay que valorar si la acción podría
autoaprobarse en el perfil medio o en el amplio sin debilitar la política. El análisis se registra en la
respuesta y, si se detecta una mejora, se convierte en test o en propuesta de catálogo.

1. Simular el perfil **medio**: categorías `read`, `edit`, `tests`, `install` y `runtime`, riesgo medio y sin
   ejecución inline. La acción es candidata solo si no añade `delete`, `bash`, `network`, `config`,
   `toolchain`, `unknown`, `secrets.read`, `outside.workspace`, `proc.privileged`, `disk.destroy`,
   `system.power` ni `pkg.publish`.
2. Simular el perfil **amplio**: añade `delete`, `bash` y `network`, riesgo alto e inline. Sigue vetando
   `secrets.read`, `outside.workspace`, `proc.privileged`, `disk.destroy`, `system.power`, `pkg.publish`,
   `config` y `toolchain`. `unknown` solo pasa por la excepción acotada de [security.md](security.md).
3. Indicar el motivo exacto por el que una acción no es apta: capacidad vetada, `unknown`, `proc.exec` sin
   contexto, confianza insuficiente, hash distinto, truncación o falta de comando.
4. No proponer ampliar presets, `allowMediumRisk`, `allowHighRisk` ni `minLlmConfidence` para evitar
   solicitudes de permiso. Si la acción es recurrente y segura, la solución es mejorar el análisis local
   (catálogo, resolución de `PATH`, script de proyecto), no relajar la política.
5. Si la acción es apta para medio, añadir un test que lo demuestre con el preset y las capacidades reales.
   Si solo es apta para amplio, dejarlo documentado como decisión deliberada.

## Limpieza de informes y logs tras build

Esta regla se aplica después de ejecutar el modo build que implementa los ajustes derivados del análisis.

### Cuándo un fichero está procesado correctamente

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

### Cómo borrar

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

### Resumen obligatorio

Antes de borrar, registrar en la respuesta final o en el mensaje de commit:

- nombre del informe y del log;
- `requestID`s y sesiones revisados;
- hallazgo y clasificación;
- cambio aplicado y tests añadidos;
- motivo si no se borró.

No incluir comandos completos, secretos, rutas absolutas ni el JSON crudo.

