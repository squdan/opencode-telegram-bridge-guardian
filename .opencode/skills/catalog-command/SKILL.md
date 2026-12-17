---
name: Comandos del catálogo
description: Úsala al añadir o corregir un CommandSpec en el catálogo de análisis de comandos, sus opciones, posicionales, subcomandos o handler.
---

# Comandos del catálogo

## Cuándo usarla

Cuando un comando de shell deba reconocerse con capacidades, riesgo y motivos estables en lugar de quedar como
`unknown`. Para cambios del parser, rutas o dialectos usa `analyze-command` o `dialect-platform`.

## Antes de empezar

1. Lee [`AGENTS/architecture.md`](../../../AGENTS/architecture.md), [`docs/command-analysis.md`](../../../docs/command-analysis.md) y [`docs/invariants.md`](../../../docs/invariants.md).
2. Mantén `command-analysis/` independiente de `opencode/`, `telegram/` e `integrations/`.
3. Comprueba si el comando ya existe o se puede reutilizar por referencia, delegación o herencia.

## Dónde va

| Directorio | Uso |
|---|---|
| `catalog/core/` | Utilidades portables (lectura, escritura, sistema, red, paquetes) |
| `catalog/apps/` | Aplicaciones (`git`, búsqueda, paquetes, toolchains, JVM, contenedores) |
| `catalog/shells/` | Intérpretes y builtins de shell |
| `catalog/os/<sistema>/` | Comandos nativos de Windows, PowerShell, macOS, BSD, Linux o Android |
| `catalog/compat/` | Puentes entre plataformas (WSL, Wine, Cygwin) |

## Procedimiento

1. Declara un `CommandSpec` en el directorio de dominio que corresponda.
2. Añade `platforms` si el comando solo existe en algunos sistemas y `dialects` si solo existe en ciertos shells.
3. Registra el spec en `catalog/index.ts`.
4. Modela opciones y posicionales con su rol y efecto; usa `handler(ctx)` para semántica especial.
5. Añade pruebas en `tests/catalog-coverage.test.ts`, `tests/catalog-golden.test.ts` o el test de la familia.
6. Si añades una capacidad nueva, actualiza `shared/capabilities.ts`, la política, las etiquetas y
   `tests/metadata.test.ts`.
7. Actualiza [`docs/command-analysis.md`](../../../docs/command-analysis.md) si cambia el modelo o la cobertura.

## Ejemplo

```ts
// La ruta relativa sube dos niveles desde `catalog/<dominio>/`.
import type { CommandSpec } from "../../registry/types";

export const miComando: CommandSpec = {
  id: "micomando",
  summary: "Ejemplo",
  aliases: ["mcmd"],
  platforms: ["linux", "darwin"],
  baseCapabilities: ["fs.read"],
  positional: [
    { role: "pattern" },
    { role: "paths", effect: "read", consume: "rest" },
  ],
  options: {
    "-o": { value: "path", effect: "write", capabilities: ["fs.write"] },
    "--delete": { capabilities: ["fs.delete"], severity: "alto" },
  },
};
```

Para semántica especial, usa `handler(ctx)`: recibe `args`, `assignments`, `redirects`, `cwd`, los helpers
`inspectPath`, `analyzeWords`, `analyzeText`, `optionValue`, `hasFlag`, `positionals`, `chdir`, `deny` y
`objective`.

## Motivos y tests

- Cada `ctx.add()` produce un hallazgo con un `ReasonCode`. El código se declara en
  `analysis/reason-codes.ts` y en `shared/i18n/es.ts` y `shared/i18n/en.ts`; la presentación no inspecciona el
  texto del motivo.
- Prueba casos positivos, negativos, plataformas equivocadas, dialectos, rutas externas, secretos y wrappers.
- Un comando de otra plataforma no debe resolverse por accidente.
- Si el comando reconoce una lectura, comprueba que no genera `unknown` ni `secrets.read` indebidos.

## Reglas

- Fail-closed: lo que no se interpreta se convierte en `unknown`, nunca en `allow`.
- No convertir un nombre desconocido en conocido por prefijo o heurística.
- Las rutas se resuelven con la semántica de la plataforma, no con el sistema anfitrión.
- Los patrones de «Siempre» no son objetivos del comando y no generan capacidades.
- No dupliques un `CommandSpec`: reutiliza por referencia, delegación o herencia.
