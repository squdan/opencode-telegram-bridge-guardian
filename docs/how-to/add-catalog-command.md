# Añadir un comando al catálogo de análisis

El análisis de comandos vive en `command-analysis/` y no importa de `opencode/`, `telegram/` ni
`integrations/`. Para que un comando de shell se analice con capacidades y motivos, se declara en el catálogo.

## Dónde va

| Directorio | Uso |
|---|---|
| `catalog/core/` | Utilidades portables (lectura, escritura, sistema, red, paquetes) |
| `catalog/apps/` | Aplicaciones (`git`, toolchains, JVM, contenedores) |
| `catalog/shells/` | Intérpretes y builtins de shell |
| `catalog/os/<sistema>/` | Comandos nativos de Windows, PowerShell, macOS, BSD, Linux o Android |
| `catalog/compat/` | Puentes entre plataformas (WSL, Wine, Cygwin) |

## Pasos

1. Declara un `CommandSpec` en el directorio de dominio que corresponda.
2. Añade `platforms` si el comando solo existe en algunos sistemas y `dialects` si solo existe en ciertos
   shells.
3. Registra el spec en `catalog/index.ts`.
4. Añade pruebas en `tests/catalog-coverage.test.ts`, `tests/catalog-golden.test.ts` o el test de la familia.
5. Si añades una capacidad nueva, actualiza `shared/capabilities.ts`, la política, las etiquetas y los tests
   de metadatos.
6. Actualiza [command-analysis.md](../command-analysis.md) si cambia el modelo o la cobertura.

No hace falta tocar el parser ni el analizador. Un `CommandSpec` con `platforms` solo se aplica en esas
plataformas; con `dialects`, solo en esos shells. En el resto, el comando es `unknown`.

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

## Motivos

Cada `ctx.add()` produce un hallazgo con un `ReasonCode`. El código se declara en
`analysis/reason-codes.ts` y en los diccionarios `shared/i18n/es.ts` y `shared/i18n/en.ts`. La presentación no
inspecciona el texto del motivo.

## Reglas

- Fail-closed: lo que no se interpreta se convierte en `unknown`, nunca en `allow`.
- No convertir un nombre desconocido en conocido por prefijo o heurística.
- Las rutas se resuelven con la semántica de la plataforma, no con el sistema anfitrión.
- Un comando de otra plataforma no se aplica por accidente.
- Los patrones de «Siempre» no son objetivos del comando y no generan capacidades.
