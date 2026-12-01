# OpenCode Telegram Bridge Guardian

Plugin de OpenCode V2 para supervisar y controlar sesiones y permisos desde Telegram.

## Instalación

Copia este directorio en el directorio de plugins de OpenCode:

Desde el directorio que contiene esta carpeta:

```bash
# Global
mkdir -p ~/.config/opencode/plugins
cp -r telegram-bridge-guardian ~/.config/opencode/plugins/

# Solo el proyecto actual
mkdir -p .opencode/plugins
cp -r telegram-bridge-guardian .opencode/plugins/
```

Reinicia OpenCode o ejecuta `opencode service restart`. Debe aparecer `telegram-notify` en los logs.

## Configuración mínima

Define las variables en el proceso que inicia OpenCode:

```bash
export TELEGRAM_BOT_TOKEN='TOKEN_COMPLETO_ENTREGADO_POR_BOTFATHER'
export TELEGRAM_CHAT_ID='ID_NUMERICO_DEL_CHAT'
export TELEGRAM_ALLOWED_USER_IDS='ID_NUMERICO_DE_TU_USUARIO'
```

El repositorio incluye `telegram.env.example` con el resto de opciones. La referencia completa de variables
está en `docs/environment.md`; para recoger logs e informes y adjuntarlos a un issue, consulta
`docs/diagnostics.md`. La documentación completa está en el `README.md` y en `docs/` del repositorio.

## Licencia

GPL-3.0-or-later. Si redistribuyes este directorio, incluye `LICENSE`, `NOTICE` y
`THIRD-PARTY-NOTICES.md`.
