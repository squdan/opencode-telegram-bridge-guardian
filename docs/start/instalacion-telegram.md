# Instalación y configuración de Telegram

Esta guía cubre la creación del bot, la obtención de `TELEGRAM_CHAT_ID` y `TELEGRAM_ALLOWED_USER_IDS`, el
guardado seguro de credenciales y la autorización en grupos. La instalación del plugin está en el
[README](../../README.md#instalación) y la referencia completa de variables en [environment.md](../environment.md).

## 1. Crear el bot

1. Abre Telegram y busca **`@BotFather`**.
2. Envía `/newbot`, indica un nombre visible y un username terminado en `bot`.
3. Copia el **HTTP API token**. Es una contraseña de administración: no la publiques ni la subas a Git. Si se
   expone, revócala con `/token` en BotFather.
4. No hace falta configurar el menú con `/setcommands`: el plugin publica la lista completa y configura el botón
   de menú como lista de comandos al arrancar.

## 2. Iniciar la conversación y obtener los IDs

Abre `https://t.me/USERNAME_DEL_BOT`, pulsa **Iniciar** o envía `/start`, envía otro mensaje y detén cualquier
otro consumidor del bot. Un bot no puede iniciar una conversación privada por sí solo. Con la API oficial puedes
obtener los IDs sin dejar el token en el historial:

```bash
python3 - <<'PY'
import getpass, json, urllib.request

token = getpass.getpass("Token de BotFather: ").strip()
if not token:
    raise SystemExit("Token vacío")

def call(method):
    with urllib.request.urlopen(f"https://api.telegram.org/bot{token}/{method}", timeout=20) as r:
        return json.loads(r.read().decode())

me = call("getMe")
if not me.get("ok"):
    raise SystemExit("Token no válido")
print(f"Bot: @{me['result'].get('username', 'sin_username')}")
if (call("getWebhookInfo").get("result") or {}).get("url"):
    print("Aviso: webhook activo; el plugin lo elimina al arrancar por defecto")

seen = []
for update in call("getUpdates").get("result", []):
    message = update.get("message") or update.get("edited_message") or {}
    chat, sender = message.get("chat") or {}, message.get("from") or {}
    if chat.get("id") is None or sender.get("id") is None:
        continue
    item = (chat.get("id"), sender.get("id"), chat.get("type"), chat.get("title") or chat.get("username") or "")
    if item not in seen:
        seen.append(item)

if not seen:
    raise SystemExit("Envía /start y otro mensaje al bot y vuelve a intentarlo.")
for chat_id, user_id, chat_type, label in seen:
    print(f"\n{chat_type} · {label or 'sin nombre'}")
    print(f"TELEGRAM_CHAT_ID={chat_id}")
    print(f"TELEGRAM_ALLOWED_USER_IDS={user_id}")
PY
```

| Dato | Variable | Qué representa |
|---|---|---|
| ID del chat | `TELEGRAM_CHAT_ID` | Conversación donde se reciben avisos y desde donde se aceptan comandos |
| ID del usuario | `TELEGRAM_ALLOWED_USER_IDS` | Cuentas autorizadas para enviar comandos y pulsar botones |

En privado suelen coincidir. En un grupo, el chat ID es negativo (`-100...`) y el user ID positivo. No
compartas la salida de `getUpdates`: puede contener nombres, IDs y mensajes.

## 3. Guardar las credenciales

Crea el archivo privado (plantilla completa en [`telegram.env.example`](../../telegram.env.example)):

```bash
mkdir -p ~/.config/opencode
nano ~/.config/opencode/telegram.env
```

```bash
export TELEGRAM_BOT_TOKEN='TOKEN_COMPLETO_ENTREGADO_POR_BOTFATHER'
export TELEGRAM_CHAT_ID='ID_NUMERICO_DEL_CHAT'
export TELEGRAM_ALLOWED_USER_IDS='ID_NUMERICO_DE_TU_USUARIO'
```

```bash
chmod 600 ~/.config/opencode/telegram.env
```

Añade esta línea a `~/.bashrc` o `~/.zshrc` y abre una shell nueva:

```bash
[[ -f "$HOME/.config/opencode/telegram.env" ]] && source "$HOME/.config/opencode/telegram.env"
```

Comprueba que las variables llegan al proceso:

```bash
test -n "$TELEGRAM_BOT_TOKEN" && echo 'TOKEN configurado' || echo 'FALTA TOKEN'
test -n "$TELEGRAM_CHAT_ID" && echo 'CHAT configurado' || echo 'FALTA CHAT'
test -n "$TELEGRAM_ALLOWED_USER_IDS" && echo 'ALLOWLIST configurada' || echo 'FALTA ALLOWLIST'
```

Si OpenCode se inicia desde un acceso directo de Windows, un servicio o un proceso que no hereda el entorno
WSL, no recibirá estas variables.

## 4. Grupos y autorización

En grupos se exige allowlist explícita y solo se aceptan mensajes que empiezan por `/`. El texto libre se ignora;
usa `/prompt <texto>`.

1. Añade el bot al grupo y envía `/start@USERNAME_DEL_BOT`.
2. Obtén el `chat.id` del grupo y los `from.id` de las personas autorizadas.
3. Usa el `chat.id` en `TELEGRAM_CHAT_ID` y los IDs positivos en `TELEGRAM_ALLOWED_USER_IDS`.

- El chat entrante debe coincidir exactamente con `TELEGRAM_CHAT_ID`.
- Con allowlist, solo esos remitentes pueden usar comandos y botones.
- En privado sin allowlist, solo se admite el remitente cuyo ID coincide con `TELEGRAM_CHAT_ID`.
- En grupos y supergrupos la allowlist es obligatoria. Usa IDs numéricos, nunca usernames.

## 5. Comprobar la conexión

Reinicia OpenCode después de cambiar variables. Debe llegar el aviso de conexión y `/config` debe mostrar la
configuración efectiva sin secretos. Si no llega nada, revisa token, chat ID, allowlist, red y los logs de
`telegram-notify` según [diagnostics.md](../diagnostics.md).
