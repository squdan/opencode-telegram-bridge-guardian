/*
 * Handler de evento(s): "form.replied", "form.cancelled", "question.replied", "question.rejected", "question.v2.replied", "question.v2.rejected".
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * La orquestadora ya ha calculado sessionID, sesión, staleness y actividad
 * común antes de invocar este handler.
 *
 * Los alias form.* y question.* representan el cierre de la misma interacción.
 */
import { CONFIG } from "../../shared/config";
import { t } from "../../shared/i18n/index";
import { BaseOpenCodeEventHandler, type OpenCodeEventContext } from "../../opencode/event-handler";

/**
 * Cuándo se ejecuta:
 *  - se responde o cancela un formulario/pregunta.
 *
 * Efectos:
 *  - Limpia el formulario pendiente y avisa de que la interacción terminó.
 */
export class FormClosedEvent extends BaseOpenCodeEventHandler {
  readonly types = [
    "form.replied",
    "form.cancelled",
    "question.replied",
    "question.rejected",
    "question.v2.replied",
    "question.v2.rejected",
  ] as const;

  async handle(context: OpenCodeEventContext): Promise<void> {
    const services = this.services;
    const { sessionID, runtimeEvent } = context;

    if (runtimeEvent.type !== "form.resolved") return;

    const formID = runtimeEvent.formID;
    const resolvedSessionID = runtimeEvent.sessionID || sessionID;

    // 1. Liberamos la interacción local y sus botones.
    if (formID || resolvedSessionID) {
      await services.formInteractions.handleFormClosed(formID, resolvedSessionID);
    }

    let unroutedResolved = false;
    if (formID && services.unroutedFormTitlesByFormID.has(formID)) {
      services.unroutedFormTitlesByFormID.delete(formID);
      unroutedResolved = true;
    } else if (!resolvedSessionID && services.unroutedFormTitlesByFormID.size === 1) {
      // Solo se limpia por correspondencia implícita cuando hay exactamente
      // un formulario desconocido; nunca elegimos entre varios.
      services.unroutedFormTitlesByFormID.clear();
      unroutedResolved = true;
    }

    if (CONFIG.NOTIFY_ON_INTERACTIONS) {
      const title =
        runtimeEvent.outcome === "cancelled" || runtimeEvent.outcome === "rejected"
          ? t("form.cancelled_title")
          : t("form.answered_title");

      await services.telegramClient.sendMessage(
        `${services.formatter.header(title, resolvedSessionID)}\n` +
          t("form.id_line", { id: formID || t("form.no_form_id") }) +
          (!resolvedSessionID && !unroutedResolved
            ? `\n${t("form.unrouted_warning")}`
            : ""),
      );
    }

    services.sessionTree.scheduleTreeReevaluation(resolvedSessionID, 0);
  }
}
