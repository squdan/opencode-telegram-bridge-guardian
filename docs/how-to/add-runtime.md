# Añadir un runtime

1. Implementa `RuntimePort` de `contracts/runtime.ts`.
2. Traduce los eventos nativos a `RuntimeEvent`. Lo que no puedas interpretar
   se emite como `unknown`, nunca se descarta en silencio.
3. Declara capacidades reales: sesiones, prompts, interrupción, agentes,
   permisos, formularios, uso, almacenamiento y stream.
4. Añade el descriptor y la fábrica en `kernel/adapter-registry.ts`.
5. Añade el caso en `kernel/create-plugin-kernel.ts`.
6. Añade tests de contrato y un test de flujo con un runtime falso.
7. Documenta las operaciones no soportadas y cómo degrada el dominio.

El dominio no debe importar el runtime concreto. Si una operación no existe,
el handler responde que debe resolverse en el runtime; no se simula.
