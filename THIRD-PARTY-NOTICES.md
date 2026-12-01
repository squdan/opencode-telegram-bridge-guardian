# Avisos de terceros

OpenCode Telegram Bridge Guardian se distribuye bajo GPL-3.0-or-later. El plugin no incluye código de
terceros en tiempo de ejecución: usa módulos nativos de Node.js y la API de plugins que proporciona OpenCode.

## Dependencias de desarrollo

| Componente | Uso | Licencia |
|---|---|---|
| `@opencode/plugin` | Tipos y API de desarrollo; OpenCode lo proporciona en runtime | MIT |
| TypeScript | Compilación y typecheck | Apache-2.0 |
| `@types/node` | Tipos de Node.js para desarrollo | MIT |

Las dependencias de desarrollo no se copian en `dist/` ni en el tar.gz de distribución.

## Entorno y servicios externos

| Componente | Uso | Licencia o condiciones |
|---|---|---|
| Node.js | Runtime del equipo del operador | MIT |
| OpenCode | Host del plugin y API de sesiones y permisos | Según su proyecto |
| Telegram Bot API | Transporte de mensajes y botones | Términos de Telegram |
| OpenCode Go | Análisis opcional con LLM | Términos del servicio configurado |

## Cómo revisar la lista

La lista anterior resume las dependencias directas y el entorno. Para una revisión completa, consulta
`package.json`, `package-lock.json` y el campo `license` de cada paquete instalado. Antes de una release,
comprueba que no se ha añadido una dependencia incompatible con GPL-3.0-or-later.

El bloque `overrides` de `package.json` fija versiones parcheadas de dependencias transitivas de desarrollo
(`cross-spawn`, `glob`, `minimatch`, `pacote` y su cadena) para que la auditoría no reporte vulnerabilidades.
Esas dependencias pertenecen al tooling de desarrollo, no al runtime del plugin, y las versiones fijadas
requieren Node.js 22.22.2 o superior.

## Licencia del proyecto

El texto completo de la licencia está en [LICENSE](LICENSE). Los avisos de copyright y marcas están en
[NOTICE](NOTICE).
