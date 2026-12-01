# Soporte

OpenCode Telegram Bridge Guardian es un proyecto de código abierto mantenido en tiempo libre. **No hay
soporte formal, SLA ni compromiso de parches.**

## Alcance

- OpenCode 2.3.0 o superior; la versión validada es 2.4.3.
- Node.js 22.22.2 o superior solo para desarrollo, typecheck y tests.
- La distribución es manual: se copia el directorio `plugins/telegram-bridge-guardian/` en el directorio de
  plugins de OpenCode.
- El plugin no se publica en npm.

## Cómo pedir ayuda

- Errores y propuestas: abre un issue en
  [GitHub Issues](https://github.com/squdan/opencode-telegram-bridge-guardian/issues), en español o en inglés.
- Vulnerabilidades: usa el canal privado descrito en [SECURITY.md](SECURITY.md). No abras un issue público.
- Antes de abrir un issue, revisa el [README](README.md), la [documentación](docs/index.md) y la sección de
  diagnóstico. Comprueba también que no se trata de una configuración insegura o de una limitación ya
  documentada.

## Cómo adjuntar información útil

1. Activa `GUARDIAN_LOG_DIR` y `GUARDIAN_PERMISSION_REPORT_DIR` en directorios separados, fuera del
   repositorio.
2. Sube `GUARDIAN_LOG_LEVEL` a `warn` o `debug` solo durante la reproducción.
3. Reinicia OpenCode y reproduce el problema una vez.
4. Adjunta los `.log` de la sesión y el `.json` del run, si existe.
5. Revisa rutas, títulos y fragmentos de comandos antes de compartirlos.
6. No adjuntes tokens, IDs de chat, `.env`, `telegram.env`, `service.json` ni secretos.

El procedimiento completo está en [docs/diagnostics.md](docs/diagnostics.md). La referencia de variables está
en [docs/environment.md](docs/environment.md).

## Qué no se ofrece

- Tiempos de respuesta garantizados.
- Soporte telefónico, por correo o por mensajería privada.
- Instalación, configuración o recuperación de una instalación concreta.
- Desarrollo a medida ni priorización de funcionalidades.
- Soporte para versiones de OpenCode distintas de las indicadas en [docs/compatibility.md](docs/compatibility.md).

El mantenedor puede cerrar issues o pull requests que no encajen con el alcance, la arquitectura, la
licencia o la seguridad del proyecto.
