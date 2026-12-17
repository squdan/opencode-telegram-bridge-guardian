# Contribuir a OpenCode Telegram Bridge Guardian

Gracias por dedicar tiempo al proyecto. Esta guía resume cómo preparar el entorno, qué se espera de un
cambio y cómo se revisa.

## Antes de empezar

- Puedes abrir issues y pull requests en **español o inglés**. El código y la documentación se mantienen en
  español.
- Para cambios grandes, abre primero un issue y explica el problema y la propuesta.
- Para vulnerabilidades, **no abras un issue público**: sigue [SECURITY.md](SECURITY.md).
- Al participar, aceptas el [código de conducta](CODE_OF_CONDUCT.md).
- El proyecto se distribuye bajo **GPL-3.0-or-later**. Al enviar un cambio aceptas que se publique con esa
  licencia.

## Requisitos

- Node.js 22.22.2 o superior.
- npm.
- OpenCode 2.3.0 o superior para la prueba manual; la versión validada es 2.4.3.
- No hace falta instalar el plugin en OpenCode para ejecutar los tests.

## Comandos

```bash
npm ci
npm run check
npm run check:tests
npm test
npm audit --omit=dev --audit-level=high
npm audit --audit-level=critical
npm audit --audit-level=high
npm run package
```

`npm run check` valida el plugin y los contratos. `npm run check:tests` valida también los tests. `npm test`
ejecuta la suite con el runner de Node. `npm run package` genera `dist/` y el tar.gz de distribución.

La primera auditoría cubre las dependencias de runtime y bloquea. La segunda bloquea vulnerabilidades
críticas de desarrollo. La tercera es informativa: muestra los avisos altos de tooling de desarrollo, que no
se distribuyen con el plugin, sin impedir el PR.

## Estilo y arquitectura

- Respeta las reglas de [AGENTS.md](AGENTS.md), los dueños de [AGENTS/](AGENTS/workflow.md) y las skills de
  [`.opencode/skills/`](.opencode/skills/plan-review/SKILL.md).
- Mantén las fronteras descritas en [ARCHITECTURE.md](ARCHITECTURE.md) y [docs/architecture.md](docs/architecture.md).
- No añadas dependencias nuevas sin justificar el motivo y revisar su licencia.
- Los identificadores (clases, funciones y variables) están en inglés. Los comentarios y la documentación
  están en español.
- No uses `any` nuevo en las fronteras; tipa los datos externos.
- Mantén el escape HTML, el límite de `callback_data`, la redacción de secretos y el aislamiento por workspace.

## Tests

- Todo cambio de comportamiento debe incluir un test de regresión.
- Usa `node:test` y `node:assert/strict`.
- Prepara el estado, actúa y verifica; limpia en `finally` o con `t.after`.
- Usa `fs.mkdtempSync(path.join(os.tmpdir(), ...))` para temporales.
- No hagas llamadas reales a Telegram, OpenCode, OpenCode Go ni a la red.
- No reduzcas la cobertura ni silencies errores para que la suite pase.

## Documentación

Actualiza el documento que corresponda:

- `README.md` para uso, configuración y comandos.
- `docs/` para arquitectura, análisis de comandos, eventos, adaptadores y guías.
- `CHANGELOG.md` para cambios relevantes para el usuario.
- `shared/i18n/es.ts` y `shared/i18n/en.ts` para texto visible nuevo.
- `SECURITY.md`, `PRIVACY.md` o `THIRD-PARTY-NOTICES.md` si cambia el modelo de seguridad, los datos tratados
  o las dependencias.

La documentación describe el estado actual del proyecto. No incluyas narrativa de cambios; para eso está el
changelog.

## DCO

El proyecto usa el **Developer Certificate of Origin (DCO)**. No es un CLA y no cedes tu copyright: sigues
siendo titular de tu aportación, pero certificas que tienes derecho a enviarla y que puede distribuirse bajo
la licencia del proyecto.

Firma cada commit con:

```bash
git commit -s -m "Descripción del cambio"
```

Eso añade una línea como:

```text
Signed-off-by: Nombre <correo@ejemplo.com>
```

Si olvidas la firma, puedes rehacer el commit con `git commit --amend -s` antes de abrir el PR. No se aceptan
commits sin `Signed-off-by`.

## Proceso de PR

1. Haz un fork y crea una rama descriptiva.
2. Incluye tests y documentación.
3. Ejecuta `npm ci`, `npm run check`, `npm run check:tests`, `npm test` y `npm audit`.
4. Abre el PR con el formulario y explica qué problema resuelve.
5. Atiende los comentarios de revisión.

## Revisión

El proyecto lo mantiene actualmente una sola persona, en tiempo libre. Por tanto:

- No hay un plazo de respuesta garantizado.
- El mantenedor puede pedir cambios, rechazar o cerrar un PR si no encaja con el alcance, la arquitectura,
  la licencia o la seguridad.
- Un PR aceptado no garantiza una fecha de release.
- La revisión se centra en corrección, tests, seguridad, mantenibilidad y consistencia con el proyecto.
- Las decisiones finales sobre el diseño corresponden al mantenedor.

## Seguridad

- No incluyas credenciales, tokens, IDs de chat, rutas personales ni datos de sesiones en commits, issues o
  PRs.
- Si adjuntas logs o informes, actívalos con `GUARDIAN_LOG_DIR` y `GUARDIAN_PERMISSION_REPORT_DIR`, revísalos
  y elimina rutas, títulos y secretos. El procedimiento está en [docs/diagnostics.md](docs/diagnostics.md).
- Si encuentras una vulnerabilidad, usa el canal privado de [SECURITY.md](SECURITY.md).
- Si usas IA para preparar el cambio, revísalo y decláralo en la descripción del PR.
