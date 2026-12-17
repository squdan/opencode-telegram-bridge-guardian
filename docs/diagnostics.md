# Diagnóstico y soporte

Esta guía explica cómo recoger información cuando el plugin falla o se comporta de forma inesperada. El
objetivo es adjuntar datos útiles a un issue sin exponer credenciales, IDs de chat ni contenido sensible.

## Qué recoge cada cosa

| Artefacto | Variable | Contenido | Cuándo existe |
|---|---|---|---|
| Registro de aplicación | `GUARDIAN_LOG_DIR` | Errores, avisos y eventos internos, redactados | Si está activo y se supera el nivel de `GUARDIAN_LOG_LEVEL` |
| Informe de permisos | `GUARDIAN_PERMISSION_REPORT_DIR` | Análisis local, LLM, política, resultado de cada solicitud, huella del código y resumen de `unknown` | Solo si el run tuvo solicitudes de permiso |

Un run sin solicitudes de permiso no genera JSON. Un run sin errores de nivel `error` puede no generar ningún
`.log`; eso no demuestra que no haya habido un problema, solo que no se registró a ese nivel.

## Cómo activarlo

Añade las variables al proceso que inicia OpenCode, no solo a una shell aparte:

```bash
export GUARDIAN_LOG_DIR='<directorio-fuera-del-repositorio>/telegram-logs'
export GUARDIAN_PERMISSION_REPORT_DIR='<directorio-fuera-del-repositorio>/permission-reports'
export GUARDIAN_LOG_LEVEL='warn'
```

Reinicia OpenCode para que el proceso herede los cambios. Usa directorios separados, con permisos restrictivos
y fuera del repositorio. `/config` muestra el directorio efectivo y el nivel de log.

Para una reproducción puntual puedes subir el nivel a `debug`. Es más ruidoso y puede conservar más contexto:
vuelve a `error` cuando termines.

## Cómo reproducir y recoger

1. Activa las variables anteriores y reinicia OpenCode.
2. Comprueba en `/config` que aparecen el registro de aplicación y el informe de permisos.
3. Reproduce el problema una vez, con los mismos pasos que describirás en el issue.
4. Recoge los ficheros:
   - los `.log` de la sesión o de la solicitud;
   - el `.json` del run, si hubo solicitudes de permiso;
   - el fichero de sistema si el error ocurrió antes de identificar una sesión.
5. Anota la versión del plugin, la versión de OpenCode, el sistema operativo, WSL si aplica, el modo
   (`plan`/`build`) y los pasos exactos.
6. Revisa los ficheros antes de adjuntarlos.

## Qué adjuntar a un issue

- Versión del plugin y de OpenCode.
- Sistema operativo, WSL, shell y si el chat es privado o un grupo.
- Pasos para reproducir, comportamiento esperado y comportamiento actual.
- Los `.log` y `.json` redactados, como adjuntos.
- Capturas solo si no contienen tokens, IDs, rutas personales ni contenido de sesiones.

## Qué no adjuntar

- `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID` ni `TELEGRAM_ALLOWED_USER_IDS`.
- `.env`, `telegram.env`, `service.json` ni ficheros de credenciales.
- Claves de OpenCode Go, cabeceras de autorización o cookies.
- Contenido completo de sesiones, comandos sin redactar o datos personales.
- Logs o informes de otra instalación o de otro workspace.

Si un fichero contiene un secreto sin redactar, no lo copies ni lo pegues. Conserva el fichero, avisa y rota la
credencial si procede.

## Si no aparece el log o el informe

- Comprueba que la variable está en el proceso de OpenCode, no solo en tu shell.
- Reinicia OpenCode después del cambio.
- Revisa `/config`: si muestra «desactivado», la ruta no se ha aceptado.
- Una ruta con `~`, UNC o una unidad no montada se rechaza.
- El informe solo se escribe al cerrar un run con solicitudes de permiso.
- El log por defecto solo escribe `error`; sube el nivel a `warn` o `debug` para ver más.

## Seguridad

- Los logs y los informes se escriben con permisos `0600` y aplican redacción de secretos, pero pueden
  contener rutas, títulos de sesión, fragmentos de comandos y nombres de proyecto.
- Protégelos y rótalos como cualquier otro dato sensible.
- No los subas al repositorio.
- Para vulnerabilidades, usa el canal privado de [SECURITY.md](../SECURITY.md). No abras un issue público.

## Referencias

- [Variables de entorno](environment.md).
- [Garantías e invariantes](invariants.md).
- [Soporte](../SUPPORT.md).
- [Seguridad](../SECURITY.md).
