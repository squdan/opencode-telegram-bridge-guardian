# Añadir un canal

1. Implementa `ChannelPort` de `contracts/channel.ts`.
2. Declara sus capacidades reales: edición, borrado, botones, menú, pin, hilos,
   HTML y límites.
3. Añade el descriptor y la fábrica en `kernel/adapter-registry.ts`.
4. Añade el caso en `kernel/create-plugin-kernel.ts`.
5. Implementa `CommandBus` o reutiliza el bus común para la precedencia de comandos.
6. Implementa `NotificationPort` si el renderer de las tarjetas es específico.
7. Añade un test de contrato con un canal falso y otro con el canal real usando
   stubs de red.
8. Documenta qué funciones degrada (por ejemplo, sin edición se reenvía el
   panel).

El dominio no debe cambiar. Si necesitas tocar `opencode/`, el contrato es
insuficiente: amplía el contrato o el puerto, no acoples el adaptador.
