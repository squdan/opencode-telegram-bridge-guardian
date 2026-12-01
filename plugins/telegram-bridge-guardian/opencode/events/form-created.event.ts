/*
 * Handler de evento(s): "form.created", "question.asked", "question.v2.asked".
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * La orquestadora ya ha calculado sessionID, sesión, staleness y actividad
 * común antes de invocar este handler.
 *
 * Los alias form.* y question.* representan la misma interacción pendiente.
 */
import { CONFIG } from "../../shared/config";
import { BaseOpenCodeEventHandler, type OpenCodeEventContext } from "../../opencode/event-handler";
import type { FormInfo } from "../forms/types";
import { t } from "../../shared/i18n/index";

/**
 * Cuándo se ejecuta:
 *  - OpenCode espera una respuesta interactiva.
 *
 * Efectos:
 *  - Registra el formulario, bloquea prompts y publica los botones de respuesta.
 */
export class FormCreatedEvent extends BaseOpenCodeEventHandler {
  readonly types = ["form.created", "question.asked", "question.v2.asked"] as const;
  private unroutedFormSequence = 0;

  async handle(context: OpenCodeEventContext): Promise<void> {
    const services = this.services;
    const { sessionID, runtimeEvent } = context;

    if (runtimeEvent.type !== "form.requested") return;

    // El payload ya viene normalizado a FormRequest.
    const formTitle = runtimeEvent.form.title;
    const formID = runtimeEvent.form.formID;

    if (!sessionID) {
      // No dirigir una respuesta a una sesión arbitraria si falta sessionID.
      const formKey = formID || `unrouted-${++this.unroutedFormSequence}`;
      services.formInteractions.noteUnroutedInteraction(formKey, formTitle);
      await services.telegramClient.sendMessage(
        t("event.no_session_form"),
      );
      services.sessionTree.scheduleTreeReevaluation(sessionID, 0);
      return;
    }

    services.formInteractions.notePendingInteraction(sessionID, formTitle);

    if (!CONFIG.NOTIFY_ON_INTERACTIONS) {
      services.sessionTree.scheduleTreeReevaluation(sessionID, 0);
      return;
    }

    // El formulario pendiente impide el cierre del run. Antes de publicar la
    // pregunta, se ofrece el texto ya generado para que pueda consultarse.
    // Un fallo aquí no debe impedir que la pregunta llegue a Telegram.
    try {
      await services.eventSupport.announceResultBeforeInteraction(sessionID);
    } catch (error) {
      services.logger.warn(
        `No se pudo ofrecer el resultado antes del formulario de ${sessionID}:`,
        error,
      );
    }

    // Si el servicio local no está disponible, registerForm publica el aviso de
    // degradación y deja el formulario para responderlo en OpenCode.
    const form: FormInfo = {
      id: runtimeEvent.form.formID,
      sessionID,
      title: runtimeEvent.form.title,
      metadata: runtimeEvent.form.metadata,
      fields: runtimeEvent.form.fields,
    };
    await services.formInteractions.registerForm(form);
    services.sessionTree.scheduleTreeReevaluation(sessionID, 0);
  }
}
