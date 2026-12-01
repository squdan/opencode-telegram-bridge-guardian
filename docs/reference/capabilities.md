# Capacidades y política

La fuente única es `shared/capabilities.ts`. La política vive en
`opencode/policy/capability-registry.ts`. Las etiquetas humanas, en
`shared/capability-labels.ts`.

| Capacidad | Categoría | ¿Autoaprobable? | Autoridad local del LLM |
|---|---|---|---|
| `fs.read` | lectura | Sí, según preset | local |
| `fs.write` | edición | Sí, según preset | riesgo |
| `fs.delete` | borrado | Solo perfil amplio | riesgo |
| `fs.meta` | edición | Sí, según preset | local |
| `net.outbound` | red | Solo perfil amplio | riesgo |
| `net.listen` | red | Solo perfil amplio | riesgo |
| `proc.exec` | shell | Solo perfil amplio | consultiva en medio |
| `proc.inline` | shell | Solo perfil amplio | local |
| `proc.privileged` | configuración | Nunca | riesgo |
| `tests` | tests | Sí, según preset | local |
| `runtime` | ejecución | Sí, según preset | local |
| `pkg.install` | instalación | Sí, según preset | riesgo |
| `pkg.publish` | instalación | Nunca | riesgo |
| `git.read` | lectura | Sí, según preset | local |
| `git.write` | configuración | No por defecto | riesgo |
| `system.config` | configuración | No por defecto | riesgo |
| `system.power` | configuración | Nunca | riesgo |
| `disk.destroy` | configuración | Nunca | riesgo |
| `env.read` | configuración | No por defecto | consultiva en medio |
| `env.write` | configuración | No por defecto | riesgo |
| `env.path` | toolchain | No por defecto | local |
| `proc.read` | inspección | Nunca por defecto | local |
| `proc.signal` | — | Nunca | riesgo |
| `service.control` | — | Nunca | riesgo |
| `scheduled_task` | — | Nunca | riesgo |
| `registry.write` | — | Nunca | riesgo |
| `system.info` | inspección | Nunca por defecto | local |
| `pkg.read` | inspección | Nunca por defecto | local |
| `pkg.remove` | — | Nunca | riesgo |
| `clipboard.read` | inspección | Nunca | local |
| `clipboard.write` | — | Nunca | riesgo |
| `net.scan` | — | Nunca | riesgo |
| `android.control` | — | Nunca | riesgo |
| `secrets.read` | — | Nunca | riesgo |
| `outside.workspace` | — | Nunca | local |
| `unknown` | — | Solo perfil amplio con excepción acotada | local |

`unknown` se autoaprueba únicamente en el perfil amplio si se cumplen todas las condiciones: preset `wide`,
`allowMediumRisk` y `allowHighRisk`, recomendación local `once`, riesgo no crítico, LLM `approve` con la
confianza mínima, hash correcto, comando completo, `analysisSafe`, ninguna otra capacidad vetada y ninguna
adición del LLM fuera de lectura/estructura. El informe lo marca como `wideUnknownAutoApproval`. En básico y
medio sigue siendo manual.

Añadir una capacidad exige actualizar el descriptor, la política y la etiqueta.
El compilador y `tests/metadata.test.ts` fallan si falta algo.
