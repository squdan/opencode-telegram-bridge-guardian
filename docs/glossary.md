# Glosario

| Término | Significado |
|---|---|
| **Canal** | Transporte de mensajes y acciones (`telegram`). Implementa `ChannelPort`. |
| **Runtime** | Agente que ejecuta sesiones (`opencode`). Implementa `RuntimePort`. |
| **Adaptador** | Implementación concreta de un contrato de canal o runtime. |
| **Puerto** | Interfaz que el dominio usa para no depender de un adaptador. |
| **Capacidad** | Efecto que puede tener un comando (`fs.read`, `net.outbound`, `pkg.publish`...). |
| **Hallazgo** | Capacidad concreta con severidad, motivo y objetivo. |
| **Veredicto local** | `allow`, `review` o `deny` calculado por el analizador determinista. |
| **Recomendación** | Texto visible derivado del veredicto: `siempre`, `una vez` o `denegar`. |
| **Precheck** | Comprobaciones de política antes de llamar al LLM. |
| **Autoaprobación** | Decisión automática que exige precheck, LLM, hash y confianza. |
| **Preset** | Perfil de categorías: básico, medio, amplio o personalizado. |
| **Log de aplicación** | Registro redactado por sesión y solicitud, activado con `GUARDIAN_LOG_DIR`. |
| **Informe de permisos** | JSON redactado por run con solicitudes de permiso, activado con `GUARDIAN_PERMISSION_REPORT_DIR`. |
| **Run** | Ejecución completa de una solicitud, posiblemente con subagentes. |
| **Árbol** | Sesión raíz y sus subagentes, shells y trabajo en cola. |
| **Solicitud (`requestID`)** | Permiso concreto que OpenCode pide y que se responde por separado. |
| **Grupo** | Varias solicitudes del mismo origen que se muestran en una tarjeta. |
| **Snapshot** | Copia en memoria de una solicitud decidida para consultar detalles. |
| **Dialecto** | Sintaxis de shell: `posix`, `powershell`, `cmd`. |
| **Semántica de rutas** | Reglas POSIX o Win32 para resolver y comparar rutas. |
| **`GUARDIAN_CHANNEL`** | Variable que selecciona el canal activo. |
| **`GUARDIAN_RUNTIME`** | Variable que selecciona el runtime activo. |
