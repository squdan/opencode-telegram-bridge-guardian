# Flujo de trabajo y comandos

## Antes de empezar

1. Lee `AGENTS.md`, este fichero y el dueño del área en `AGENTS/`.
2. Carga la skill correspondiente de `.opencode/skills/`.
3. Si existe `AGENTS.local.md`, léelo: solo contiene preferencias de la máquina o del operador.
4. Lee el documento dueño del área en `docs/` y `README.md`.

## Flujo de trabajo

1. Para cambios no triviales, analizar primero el código y los informes de permisos ([reports.md](reports.md)).
2. Leer antes de editar. Mantener el estilo, los nombres y la estructura existentes.
3. Hacer el diff mínimo necesario. No refactorizar de paso ni mezclar cambios no relacionados.
4. Añadir un test de regresión por cada bug, falso positivo, falso negativo o cambio de seguridad.
5. Actualizar `docs/`, `README.md` y `CHANGELOG.md` si cambia el comportamiento o la configuración.
6. No hacer `git add`, `git commit`, `git push`, `npm publish` ni releases salvo petición explícita.
7. No cambiar dependencias sin justificarlo. Si es imprescindible, actualizar `package.json` y el lockfile de
   forma coherente y ejecutar la validación completa.

## Comandos: mínimo privilegio y eficiencia

### Preferencias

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

### Comandos recomendados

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

### Comandos que disparan revisión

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

### Tests seguros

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


## Cierre del build: commit, versión y próximos pasos

Al terminar una ejecución en modo build, la respuesta incluye, en este orden, el commit recomendado, la decisión
de versión y los próximos pasos.

### Commit recomendado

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

### Versión y compatibilidad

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

### Próximos pasos

Añadir al final de la respuesta una sección `## Próximos pasos` con 2–5 acciones concretas y priorizadas. Deben
referirse a la tarea ejecutada o a mejoras del proyecto:

- continuación directa de la tarea pendiente;
- tests, verificación o documentación que falten;
- deuda técnica, seguridad o rendimiento detectados durante el cambio.

Si no hay ninguna acción pendiente, indicarlo expresamente. No incluir comandos completos, secretos ni datos
crudos.

## Checklist antes de entregar

- [ ] He leído las reglas y la documentación relevante.
- [ ] No he copiado ni ejecutado secretos, ni siquiera procedentes de logs, informes o la conversación.
- [ ] He revisado los informes y logs configurados si estaba en modo plan.
- [ ] He clasificado cada error de log y corregido los del proyecto con test.
- [ ] He incluido una alerta si se aceptó un permiso sensible o peligroso.
- [ ] He incluido el bloque `## Commit recomendado`.
- [ ] El commit recomendado incluye el trailer `Signed-off-by`.
- [ ] He comprobado si el historial de Git está limpio antes de decidir la versión.
- [ ] Si el historial no está limpio, no he incrementado la versión y lo he indicado.
- [ ] Si el historial está limpio, he aplicado `major`, `minor` o `patch` según corresponda.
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

