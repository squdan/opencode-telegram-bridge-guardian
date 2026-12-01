/*
 * OpenCode Telegram Bridge Guardian — hardened
 * Copyright (C) 2026 Daniel Torres Rojano
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * Este programa se distribuye SIN NINGUNA GARANTÍA. Consulta LICENSE.
 */

/**
 * ============================================================================
 * 📲 OPENCODE TELEGRAM BRIDGE & GUARDIAN — API V2
 * ============================================================================
 * Entorno objetivo: OpenCode v2.3.0 o superior (validado con v2.4.3), Windows + WSL.
 *
 * OBJETIVO Y PRINCIPIOS DE DISEÑO
 * ------------------------------
 * Este plugin mantiene la finalidad y las capacidades descritas en la
 * documentación, y utiliza la arquitectura V2 de OpenCode:
 *   - Plugin.define({ id, setup(ctx) }) en lugar del plugin V1 que devolvía hooks.
 *   - ctx.event.subscribe() para el bus de eventos.
 *   - ctx.permission.reply(...) para responder permisos desde Telegram.
 *   - Eventos permission.asked / permission.replied y respuesta ctx.permission.reply (contrato V2).
 *   - ctx.session.prompt(...) / interrupt(...) / switchAgent(...) para interactuar con sesiones.
 *   - ctx.session.hook("experimental.idle", ...) para conocer el background real del árbol.
 *
 * Funcionalidades implementadas:
 *  1. Conexión: avisa cuando el plugin se carga, muestra la versión de OpenCode
 *     y valida las credenciales del bot.
 *  2. Ciclo de ejecución: inicio, finalización única por árbol tras una ventana
 *     de estabilidad, error e interrupción. La raíz espera a sus subagentes,
 *     shells, entradas en cola, permisos y formularios.
 *  3. Progreso: recoge bloques de texto V2 y solo envía bloques intermedios cuando
 *     después se observa una llamada a herramienta. Se agrupan visualmente con marcadores naranjas.
 *  4. Metadatos: proyecto, rama Git, modelo y agente/modo solo si hay evidencia.
 *  5. Guardian: muestra una recomendación determinista por patrones (aprobar una
 *     vez, siempre o denegar) en cada tarjeta. La autoaprobación real es una
 *     opción LLM desactivada por defecto en cada arranque y al cambiar de modelo;
 *     solo aprueba una vez y nunca puede saltarse un «denegar» determinista.
 *  6. Permisos: correlaciona inputs de herramientas por source.id cuando el bus
 *     los entrega y muestra solo campos seguros (comando, ruta, URL, patrón),
 *     truncados; nunca el JSON crudo del input. Agrupa solicitudes del mismo
 *     mensaje de origen y acción cuando OpenCode aporta source.messageID;
 *     mantiene cada requestID y responde uno a uno. Las continuaciones preceden
 *     a la tarjeta final, que contiene botones. La agrupación requiere
 *     source.messageID idéntico y action idéntica. Sin procedencia verificable,
 *     no fusiona solicitudes. Nunca asocia una respuesta a una petición ambigua.
 *  7. Chat bidireccional: /help, /config, /new, /sessions, /use, /prompt,
 *     /mode [plan|build], /interrupt y /autoaprobar. /sessions permite seleccionar una sesión
 *     con botones, y los avisos de inicio ofrecen «Mostrar solicitud» y
 *     «Comprobar estado».
 *  8. Shell: eventos de procesos disponibles mediante opción de auditoría
 *     (desactivada por defecto para no inundar Telegram con cada comando). Los
 *     shells se trackean siempre para no cerrar una solicitud antes de tiempo.
 *  9. Subagentes: mantiene estado aislado por sessionID y relación padre-hijo.
 *     Solo la raíz emite el cierre, cuando todo el árbol está inactivo. Se usa
 *     experimental.idle.background cuando el runtime lo soporta.
 * 10. Telegram: long polling con un único consumidor por bot, callback_query,
 *     autorización del remitente, validación de respuestas, límites de tamaño,
 *     botones en el último fragmento, reintentos con backoff y límite, manejo
 *     de rate-limit 429 y tratamiento específico de HTTP 409. Antes de hacer
 *     polling se elimina cualquier webhook del bot y se adquiere un lock de
 *     instancia única en el directorio temporal.
 * 11. Reconciliación: al arrancar y tras reconectar consulta los permisos que
 *     sigan pendientes en las sesiones conocidas/recientes (hasta
 *     GUARDIAN_RECONCILE_MAX_PAGES páginas).
 * 12. Formularios: registra los campos de form.created/question.*, publica
 *     opciones y captura de texto por Telegram y envía la respuesta por la API
 *     local de formularios. Los casos no soportados se derivan a OpenCode.
 * 13. Análisis opcional: si OPENCODE_API_KEY está configurado, permite elegir
 *     un modelo de OpenCode Go y añade «Analizar solicitud» a las tarjetas de
 *     permiso. Además, la autoaprobación LLM puede activarse bajo demanda; exige
 *     una política explícita de capacidades, comando completo, hash coincidente
 *     y confianza suficiente. El LLM solo puede vetar o añadir capacidades y no
 *     puede anular un «denegar» determinista del motor de patrones.
 * 14. Limpieza: aborta el stream y el polling, y libera el lock al descargar el
 *     plugin.
 *
 * UN SOLO CONSUMIDOR DE getUpdates
 * --------------------------------
 * Telegram devuelve HTTP 409 si dos procesos llaman a getUpdates con el mismo
 * bot o si el bot tiene un webhook configurado. El plugin:
 *   - consulta getWebhookInfo y elimina el webhook antes de usar long polling
 *     (TELEGRAM_DELETE_WEBHOOK_ON_START=true por defecto);
 *   - crea un lock por token en el directorio temporal con heartbeat y
 *     detección de procesos muertos (TELEGRAM_SINGLE_INSTANCE_LOCK=true);
 *   - si otro proceso tiene el lock, no llama a getUpdates, sigue enviando
 *     notificaciones y reintenta cada TELEGRAM_CONFLICT_RETRY_MS;
 *   - si aun así recibe 409, avisa una sola vez por episodio, espera y reajusta
 *     el offset al último update antes de reanudar para no duplicar comandos.
 *
 * FLUJOS PRINCIPALES
 * ------------------
 * Arranque:
 *   setup -> credenciales -> getMe -> getWebhookInfo/deleteWebhook -> lock
 *         -> offset seguro -> polling -> aviso de conexión
 *
 * Evento de OpenCode:
 *   ctx.event.subscribe -> deduplicación -> dispatchOpenCodeEvent -> estado/árbol
 *                       -> Telegram.sendMessage
 *
 * Permiso:
 *   permission.asked -> canonicalizar -> agrupar -> tarjeta
 *                    -> callback o /approve -> permission.reply -> confirmación
 *
 * Comando de Telegram:
 *   getUpdates -> autorizar chat/remitente -> dispatchTelegramUpdate
 *              -> command registry -> handler -> Telegram.sendMessage
 *
 * FUNCIONES QUE SE DEGRADAN DE FORMA EXPLÍCITA
 * -------------------------------------------
 * - Los eventos form.* se notifican y, cuando el servicio local está
 *   disponible, se responden por `/api/session/:id/form`. `question.*` se
 *   conserva como alias defensivo. Los campos `external` obligatorios, los
 *   tipos desconocidos o los eventos sin sessionID/ID frm_* no se simulan: se
 *   avisa al usuario para continuar en OpenCode.
 * - El análisis con OpenCode Go es opcional y solo se ofrece con clave,
 *   conexión y modelo validado. Nunca envía el JSON crudo del permiso ni
 *   ejecuta la acción solicitada.
 * - La captura de comandos depende de que OpenCode entregue el input completo
 *   (`session.tool.input.ended.text` o `session.tool.called.input`) y de que
 *   Permission.Source.id coincida con el ID de llamada. Solo se muestran campos
 *   seguros y truncados; si no hay correlación verificable, se indica que el
 *   detalle es parcial y no se adivina.
 * - No se autoaprueban comandos bash, npm/pnpm/yarn/bun, pruebas, builds, git
 *   modificadores ni shell compuesto. No existe un parser shell seguro mediante
 *   simples prefijos. La versión anterior sobreestimaba su seguridad.
 * - session.idle y session.status NO se tratan como éxito. La única señal de
 *   éxito es session.execution.succeeded, pero el cierre se aplaza hasta que la
 *   raíz y todos sus descendientes estén inactivos. Un nuevo paso o actividad
 *   reinicia la ventana de quietud; failed / interrupted tienen su propio estado.
 * - No se muestra un coste estimado ni se atribuye un modelo a OpenCode Go si el
 *   evento no lo proporciona expresamente.
 *
 * CONFIGURACIÓN (WSL ~/.bashrc o ~/.zshrc)
 * ----------------------------------------
 *   export TELEGRAM_BOT_TOKEN="123456:token-del-bot"
 *   export TELEGRAM_CHAT_ID="123456789"
 *   # Obligatorio en grupos; opcional en chat privado (donde debe coincidir con
 *   # el chat id). IDs Telegram separados por comas:
 *   export TELEGRAM_ALLOWED_USER_IDS="123456789"
 *   # Opcional: chat bidireccional, zona horaria e idioma de fechas.
 *   export TELEGRAM_ENABLE_TWO_WAY_CHAT="true"
 *   export GUARDIAN_TIMEZONE="UTC"
 *   export GUARDIAN_LOCALE="es-ES"
 *   # El idioma se resuelve antes del aviso de conexión: GUARDIAN_LOCALE manda;
 *   # si no está, se usa la elección guardada o el último idioma visto del
 *   # cliente de Telegram. /config muestra la configuración efectiva.
 *   # La autoaprobación LLM no se configura por entorno: se activa desde Telegram
 *   # con los botones «Activar» / «Activar: permitir riesgo medio» o /autoaprobar, y empieza desactivada.
 *   # Avisos. El resto de ajustes internos se documentan en
 *   # docs/advanced-config.md y no se muestran en Telegram.
 *
 * MAPA DEL PROYECTO
 * -----------------
 *  index.ts                 Composición: Plugin.define, runtime, hooks y arranque
 *  contracts/                          Contratos de canal, runtime y eventos
 *  config.ts / shared/config.ts        Variables de entorno, credenciales y límites
 *  kernel/adapter-registry.ts          Selección de adaptadores por GUARDIAN_*
 *  types.ts                 Tipos compartidos y contrato del runtime
 *  shared/                              Utilidades globales: config, texto, tiempo, redacción, logger
 *  kernel/plugin-kernel.ts              Kernel agnóstico y ciclo de vida
 *  kernel/create-plugin-services.ts     Construcción del runtime
 *  kernel/create-plugin-kernel.ts       Composición de adaptadores
 *  telegram/telegram-adapter.ts         Adaptador de Telegram
 *  telegram/orchestrator.ts             Autorización y despacho de Telegram
 *  telegram/authorization.ts            Validación de chat/remitente
 *  telegram/commands/*.command.ts       Un archivo por comando lógico
 *  telegram/services/                   Servicios de apoyo de Telegram
 *  telegram/infrastructure/client.ts    Cliente HTTP y transporte de salida
 *  telegram/infrastructure/lock.ts      Lock de instancia única
 *  telegram/infrastructure/polling.ts   Webhook, offset, long polling y bootstrap
 *  opencode/opencode-adapter.ts         Adaptador de OpenCode
 *  opencode/orchestrator.ts             Preprocesado y despacho de eventos
 *  opencode/events/*.event.ts           Un archivo por flujo de evento
 *  opencode/services/*.service.ts       Árbol, permisos, stream, catálogo y soporte
 *  opencode/repositories/registries.ts  Registros tipados del estado mutable
 *  opencode/policy/                     Lecturas seguras y filtrado de inputs
 *  opencode/state.ts, labels.ts         Estado y etiquetas de OpenCode
 *
 *  Los archivos config.ts, text.ts, security.ts, state.ts, format.ts, git.ts y
 *  types.ts de la raíz son barrels de compatibilidad.
 *
 * REFERENCIAS OFICIALES
 * ---------------------
 * - OpenCode V2 plugins: https://opencode.ai/v2/docs/build/plugins/
 * - OpenCode Server plugins: https://opencode.ai/docs/build/plugins/server/
 * - Telegram Bot API: https://core.telegram.org/bots/api
 *
 * CONTRATO DE PERMISOS V2 (v2.3.0)
 * --------------------------------
 * - Para el runtime objetivo v2.3.0, el Server Plugin API vigente documenta
 *   ctx.permission.reply({ sessionID, requestID, decision }). La documentación
 *   versionada /v2 todavía muestra el nombre histórico `reply`; no combinar
 *   ambos campos en un mismo payload porque el esquema puede rechazar extras.
 * - session.interrupt usa { sessionID, resume: false } en la referencia actual
 *   del Server Plugin API; algunas páginas versionadas antiguas muestran
 *   continue:false.
 * - ctx.permission.get/list se usan para enriquecer y reconciliar solicitudes.
 * - Solo se agrupan solicitudes con el mismo sessionID, source.messageID y
 *   action. Si OpenCode no aporta source.messageID, se mantienen separadas.
 * - Cada requestID se responde por separado. Un resultado parcial nunca se
 *   presenta como aprobación completa.
 * - Telegram recibe primero las continuaciones sin botones ni token y, al final,
 *   la tarjeta con la última parte del comando y los botones.
 *
 * No se incluyen credenciales por defecto. Reinicia OpenCode después de cambiar
 * variables de entorno.
 * ============================================================================
 */

/*
 * OpenCode Telegram Bridge Guardian — composición del plugin.
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * Este archivo es el único que conoce `Plugin.define`. Construye el runtime de
 * la instancia, conecta los componentes y arranca el stream, la hidratación y
 * Telegram. La lógica concreta vive en los módulos del directorio.
 */
import { Plugin } from "@opencode/plugin";
import { createPluginKernel } from "./kernel/create-plugin-kernel";
import { createPluginServices } from "./kernel/create-plugin-services";
import { createLogger } from "./shared/logger";

const logger = createLogger();

export default Plugin.define({
  id: "telegram-notify",

  async setup(ctx) {
    try {
      const services = await createPluginServices(ctx);
      return createPluginKernel(services).start();
    } catch (error) {
      logger.error("No se pudo inicializar el plugin Telegram Bridge Guardian:", error);
      throw error;
    }
  },
});
