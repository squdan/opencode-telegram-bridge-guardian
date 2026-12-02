# Repositorio público

Este documento describe cómo se publica y mantiene el repositorio de OpenCode Telegram Bridge Guardian. No
describe funcionalidad del plugin; para eso están el [README](../README.md) y el resto de la documentación.

## 1. Objetivo y alcance

- Repositorio público: `squdan/opencode-telegram-bridge-guardian`.
- Rama por defecto: `master`.
- Licencia: GPL-3.0-or-later.
- Distribución: copia manual del directorio `plugins/telegram-bridge-guardian/`; no se publica en npm.
- Versión inicial: `1.0.0`.

## 2. Estado del repositorio

| Elemento | Dónde |
|---|---|
| CI, typecheck, tests y auditoría | `.github/workflows/security.yml` |
| CodeQL | `.github/workflows/codeql.yml` |
| Dependency review | `.github/workflows/dependency-review.yml` |
| Dependabot | `.github/dependabot.yml` |
| Plantillas de issue y PR | `.github/ISSUE_TEMPLATE/` y `.github/PULL_REQUEST_TEMPLATE.md` |
| Seguridad | `SECURITY.md` |
| Privacidad | `PRIVACY.md` |
| Soporte | `SUPPORT.md` |
| Licencia y avisos | `LICENSE`, `NOTICE`, `THIRD-PARTY-NOTICES.md` |
| Changelog | `CHANGELOG.md` |

## 3. Requisitos de la cuenta

- Cuenta de GitHub con 2FA o passkey.
- Correo verificado.
- Repositorio público.
- GitHub Actions habilitado.
- Acceso a la configuración de seguridad del repositorio.

## 4. Creación del repositorio público

1. Crea un repositorio vacío, sin README, licencia ni `.gitignore`, para evitar conflictos.
2. Nombre: `opencode-telegram-bridge-guardian`.
3. Visibilidad: pública.
4. Descripción: plugin de OpenCode V2 para supervisar sesiones y permisos desde Telegram.
5. Topics recomendados: `opencode`, `telegram`, `plugin`, `permissions`, `guardian`, `gplv3`.
6. Rama por defecto: `master`.
7. Activa Issues.
8. Wiki y Projects son opcionales.

## 5. Publicación de la versión 1.0.0

Todos los cambios de configuración, documentación y soporte forman parte de la versión `1.0.0`. No se crea una
versión nueva ni un historial paralelo para publicar.

1. Revisa `git status` y `git ls-files`: no deben aparecer `node_modules/`, `dist/`, `reports/`, `coverage/`,
   `telegram.env`, `.env`, `AGENTS.local.md`, `service.json`, claves ni logs.
2. Revisa la autoría del historial antes de publicar. Si algún commit expone un correo personal, decide si
   quieres exponerlo; el proyecto no reescribe el historial en `1.0.0`.
3. Comprueba que `package.json`, `plugins/telegram-bridge-guardian/VERSION` y `CHANGELOG.md` indican `1.0.0`.
4. Valida la instalación limpia, el typecheck, los tests y la auditoría.
5. Añade el remoto y sube la rama y el tag `v1.0.0` cuando la release esté lista.

```bash
git remote add origin https://github.com/squdan/opencode-telegram-bridge-guardian.git
git push -u origin master
```

6. Conserva una copia privada hasta validar CI, CodeQL, dependency review y la release pública.

## 6. Ficheros que no se publican

Mantén fuera del repositorio:

- `node_modules/`
- `dist/`
- `coverage/`
- `reports/`
- `*.log`
- `telegram.env`
- `.env` y `.env.*`
- `AGENTS.local.md` y `*.local.md`
- `service.json`
- `*.key`, `*.pem`, `*.p12` y `*.pfx`
- Cualquier credencial, token, clave o backup local.

Antes del primer push, revisa que no aparezcan rutas personales, nombres de máquina, IDs de chat ni secretos.

## 7. Configuración de GitHub

### 7.1. Seguridad

- Activa **Private vulnerability reporting** en Settings → Security.
- Activa **Secret scanning** y **Push protection**.
- Activa **Dependabot alerts** y **Dependabot security updates**.
- Revisa los permisos de GitHub Actions y déjalos en solo lectura por defecto.

### 7.2. Rama y PRs

- Protege `master` con un ruleset.
- Exige que pasen el typecheck, los tests y la auditoría antes de fusionar.
- Bloquea force pushes y borrados de la rama.
- Si aceptas PRs externos, exige revisión y DCO.

### 7.3. Calidad

- CodeQL analiza JavaScript/TypeScript.
- Dependency review revisa los cambios de dependencias en cada PR.
- Dependabot agrupa actualizaciones semanales de npm y GitHub Actions.
- La auditoría de CI separa runtime (bloqueante), críticos de desarrollo (bloqueante) y altos de desarrollo
  (informativo). Los avisos altos de tooling que no se distribuye no impiden fusionar el PR.

## 8. Release 1.0.0

1. Confirma que `package.json`, `plugins/telegram-bridge-guardian/VERSION` y `CHANGELOG.md` indican `1.0.0`.
2. Ejecuta `npm ci`, `npm run check`, `npm run check:tests`, `npm test`,
   `npm audit --omit=dev --audit-level=high`, `npm audit --audit-level=critical` y `npm run package`.
3. Comprueba que `dist/telegram-bridge-guardian/` contiene `LICENSE`, `NOTICE`, `THIRD-PARTY-NOTICES.md`,
   `README.md` y `VERSION`.
4. Crea el tag `v1.0.0` y publícalo.
5. Crea la release con el tar.gz generado y las notas del changelog.
6. Verifica que el CI del tag está en verde.

## 9. Checklist antes del primer push

- [ ] `npm ci`, typecheck, tests y auditoría pasan.
- [ ] `npm audit --omit=dev --audit-level=high` y `npm audit --audit-level=critical` no reportan
      vulnerabilidades. Los avisos altos de desarrollo se revisan aparte y no bloquean el PR.
- [ ] No hay rutas personales ni nombres de máquina en el código, tests o documentación.
- [ ] No hay secretos, tokens ni IDs de chat en el árbol ni en el historial nuevo.
- [ ] `git ls-files` no incluye `node_modules/`, `dist/`, `reports/`, logs, `service.json` ni credenciales.
- [ ] Los enlaces internos de la documentación resuelven.
- [ ] Los logs y los informes se han revisado y no contienen secretos ni rutas personales.
- [ ] El paquete incluye licencia y avisos.
- [ ] La rama por defecto es `master`.
- [ ] La release usa el tag `v1.0.0`.
