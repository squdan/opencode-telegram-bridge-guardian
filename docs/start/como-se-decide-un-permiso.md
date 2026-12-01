# Cómo se decide un permiso

OpenCode pide permiso antes de hacer algo. El plugin no se lo salta: aplica
capas y, si hay duda, te lo pregunta.

```mermaid
flowchart TD
    A[OpenCode pide permiso] --> B{¿Comando completo?}
    B -->|No| M[Decisión manual]
    B -->|Sí| C[Análisis local determinista]
    C --> D{¿Denegar?}
    D -->|Sí| M
    D -->|No| E{¿Autoaprobación activa?}
    E -->|No| M
    E -->|Sí| F{Precheck de política}
    F -->|No| M
    F -->|Sí| G[Evaluación del LLM]
    G --> H{¿Aprueba con confianza y hash correcto?}
    H -->|No| M
    H -->|Sí| I[Autoaprobada]
    M --> J[Tarjeta con botones]
```

## Qué significa cada capa

1. **Análisis local:** lee el comando de verdad (AST), calcula capacidades y
   riesgo. Es la autoridad. Si deniega, no hay autoaprobación posible.
2. **Política:** decide si esa combinación de capacidades está permitida en el
   perfil activo (básico, medio o amplio).
3. **LLM:** solo puede vetar o añadir riesgos. Nunca desbloquea un `denegar`
   local.
4. **Hash y confianza:** si el comando cambió, está truncado o el modelo no está
   seguro, la decisión es manual.
5. **Tú:** ves la tarjeta y decides. El comando completo solo aparece en la
   vista «🔎 Comando».

## Reglas fáciles de recordar

- Un `denegar` local no se puede saltar.
- `secrets.read`, `outside.workspace`, privilegios, discos y apagado nunca se
  autoaprueban.
- `unknown` solo se autoaprueba en el perfil amplio con la excepción acotada:
  confianza suficiente, hash correcto, comando completo y ninguna capacidad
  peligrosa añadida. En básico y medio sigue siendo manual.
- El perfil amplio no es un sandbox.
- Si no hay comando completo, no hay autoaprobación.
- La última palabra en operaciones destructivas es humana.

La matriz completa está en [capacidades y política](../reference/capabilities.md) y las variables que
influyen en la confianza, en [variables de entorno](../environment.md).
