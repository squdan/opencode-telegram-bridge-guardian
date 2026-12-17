# Repositorio público

Este documento describe la configuración y el mantenimiento del repositorio. La preparación y publicación de
una versión concreta está en [release.md](release.md). Para funcionalidad del plugin, consulta
[README](../README.md) y [docs/index.md](index.md).

## Objetivo y alcance

- Repositorio público: `squdan/opencode-telegram-bridge-guardian`.
- Rama por defecto: `master`.
- Licencia: GPL-3.0-or-later.
- Distribución: copia manual del directorio `plugins/telegram-bridge-guardian/`; no se publica en npm.

## Estado del repositorio

| Elemento | Dónde |
|---|---|
| CI, typecheck, tests y auditoría | `.github/workflows/security.yml` |
| Release automática al publicar un tag | `.github/workflows/release.yml` |
| CodeQL | `.github/workflows/codeql.yml` |
| Dependency review | `.github/workflows/dependency-review.yml` |
| Dependabot | `.github/dependabot.yml` |
| Plantillas de issue y PR | `.github/ISSUE_TEMPLATE/` y `.github/PULL_REQUEST_TEMPLATE.md` |
| Seguridad | [`SECURITY.md`](../SECURITY.md) |
| Privacidad | [`PRIVACY.md`](../PRIVACY.md) |
| Soporte | [`SUPPORT.md`](../SUPPORT.md) |
| Licencia y avisos | [`LICENSE`](../LICENSE), [`NOTICE`](../NOTICE), [`THIRD-PARTY-NOTICES.md`](../THIRD-PARTY-NOTICES.md) |
| Changelog | [`CHANGELOG.md`](../CHANGELOG.md) |

## Ficheros que no se publican

Mantén fuera del repositorio:

- `node_modules/`, `dist/`, `coverage/`, `reports/` y `*.log`;
- `telegram.env`, `.env` y `.env.*`;
- `AGENTS.local.md` y `*.local.md`;
- `service.json`;
- `*.key`, `*.pem`, `*.p12`, `*.pfx` y cualquier credencial, token, clave o backup local.

Antes de publicar, revisa que no aparezcan rutas personales, nombres de máquina, IDs de chat ni secretos en el
árbol ni en el historial nuevo. `git ls-files` no debe incluir artefactos locales ni credenciales.

## Requisitos de la cuenta

- Cuenta de GitHub con 2FA o passkey y correo verificado.
- Repositorio público con GitHub Actions habilitado.
- Acceso a la configuración de seguridad y protección de ramas del repositorio.

## Creación del repositorio público

1. Crea un repositorio vacío, sin README, licencia ni `.gitignore`, para evitar conflictos.
2. Nombre: `opencode-telegram-bridge-guardian`.
3. Visibilidad: pública.
4. Descripción: plugin de OpenCode V2 para supervisar sesiones y permisos desde Telegram.
5. Topics recomendados: `opencode`, `telegram`, `plugin`, `permissions`, `guardian`, `gplv3`.
6. Rama por defecto: `master`.
7. Activa Issues; Wiki y Projects son opcionales.
8. Añade el remoto y sube la rama cuando el contenido esté revisado:

   ```bash
   git remote add origin https://github.com/squdan/opencode-telegram-bridge-guardian.git
   git push -u origin master
   ```

9. Conserva una copia privada hasta validar CI, CodeQL, dependency review y la release pública.

## Configuración de GitHub

### Seguridad

- Activa la divulgación privada de vulnerabilidades.
- Activa secret scanning, push protection y Dependabot alerts/security updates.
- Deja los permisos de GitHub Actions en solo lectura por defecto.
- Protege `master` con un ruleset que exija typecheck, tests y auditoría, y bloquee force pushes y borrados.
- Si se aceptan PRs externos, exige revisión y DCO.

### Calidad

- CodeQL analiza JavaScript/TypeScript.
- Dependency review revisa los cambios de dependencias en cada PR.
- Dependabot agrupa actualizaciones semanales de npm y GitHub Actions.
- La auditoría de CI separa runtime (bloqueante), críticos de desarrollo (bloqueante) y altos de desarrollo
  (informativo). Los avisos altos de tooling que no se distribuye no impiden fusionar el PR.

## Checklist antes del primer push

- [ ] `npm ci`, typecheck, tests y auditoría pasan.
- [ ] `npm audit --omit=dev --audit-level=high` y `npm audit --audit-level=critical` no reportan
      vulnerabilidades.
- [ ] No hay rutas personales ni nombres de máquina en código, tests o documentación.
- [ ] No hay secretos, tokens ni IDs de chat en el árbol ni en el historial nuevo.
- [ ] `git ls-files` no incluye `node_modules/`, `dist/`, `reports/`, logs, `service.json` ni credenciales.
- [ ] Los enlaces internos de la documentación resuelven.
- [ ] Los logs y los informes se han revisado y no contienen secretos ni rutas personales.
- [ ] El paquete incluye licencia y avisos.
- [ ] La rama por defecto es `master`.

## Mantenimiento

- Mantén la documentación en [`docs/index.md`](index.md) como mapa y cada tema en su documento dueño.
- Actualiza `AGENTS.md`, `AGENTS/` y `.opencode/skills/` cuando cambien las reglas o los procedimientos.
- No añadas secretos ni artefactos locales al repositorio.
- Usa [release.md](release.md) para preparar una versión o publicar un tag.
