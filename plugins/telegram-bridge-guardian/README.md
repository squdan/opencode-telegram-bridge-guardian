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

`telegram.env.example` y la carpeta `docs/` están en la raíz del repositorio, no dentro de esta carpeta de
plugin. La referencia de variables está en
<https://github.com/squdan/opencode-telegram-bridge-guardian/blob/master/docs/environment.md> y el
procedimiento de diagnóstico en
<https://github.com/squdan/opencode-telegram-bridge-guardian/blob/master/docs/diagnostics.md>. La copia manual
solo incluye el código y este README; si redistribuyes, añade también `LICENSE`, `NOTICE` y
`THIRD-PARTY-NOTICES.md`.

## Licencia

GPL-3.0-or-later. Si redistribuyes este directorio, incluye `LICENSE`, `NOTICE` y
`THIRD-PARTY-NOTICES.md`.
