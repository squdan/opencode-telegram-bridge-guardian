/*
 * Interacción con formularios y preguntas de OpenCode desde Telegram.
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * Soporta campos de texto con opciones, respuesta personalizada, booleanos,
 * números, multiselección y formularios de varios campos. Los casos que no se
 * pueden resolver desde Telegram se derivan a la interfaz de OpenCode.
 */
import { randomBytes } from "node:crypto";
import { CONFIG } from "../../shared/config";
import { callbackData } from "../../shared/callback-data";
import { t } from "../../shared/i18n/index";
import { formatDuration } from "../../shared/time";
import { testSafeRegex } from "../../shared/safe-regex";
import type { PluginServices } from "../../kernel/plugin-services";
import {
  LocalOpenCodeFormClient,
  describeFormError,
  type PreviousTurnMessage,
} from "./local-open-code-client";
import type { FormAnswerValue, FormField, FormInfo, PendingFormInteraction } from "./types";

export class FormInteractionService {
  private readonly client = new LocalOpenCodeFormClient();
  private readonly formsByToken = new Map<string, PendingFormInteraction>();
  private readonly tokenByFormID = new Map<string, string>();
  private readonly pendingTitleCreatedAtBySessionID = new Map<string, number>();
  private readonly unroutedCreatedAtByFormID = new Map<string, number>();
  private readonly activeTextCaptureBySessionID = new Map<
    string,
    {
      token: string;
      fieldKey: string;
      mode: "replace" | "append";
    }
  >();
  private startupReconcileTimer: ReturnType<typeof setTimeout> | null = null;
  private startupReconcileDeadline = 0;

  constructor(private readonly services: PluginServices) {}

  isAvailable(): boolean {
    return this.client.isAvailable();
  }

  /** Texto del último mensaje de usuario, para el botón «Mostrar solicitud». */
  async latestUserMessageText(sessionID: string, notBefore = 0): Promise<string> {
    if (!sessionID || !this.client.isAvailable()) return "";
    try {
      return await this.client.latestUserMessageText(sessionID, notBefore);
    } catch (error) {
      this.services.logger.warn(
        `No se pudo recuperar el último mensaje de usuario de ${sessionID}:`,
        error,
      );
      return "";
    }
  }

  /**
   * Último turno cerrado antes de la solicitud actual. Sirve como respaldo
   * cuando el plugin no conservó el turno en memoria (reinicio o evento
   * perdido). La ausencia de contexto no bloquea el análisis.
   */
  async previousTurn(
    sessionID: string,
    beforeTimestamp: number,
  ): Promise<PreviousTurnMessage | null> {
    if (!sessionID || !(beforeTimestamp > 0) || !this.client.isAvailable()) return null;
    try {
      return await this.client.previousTurn(sessionID, beforeTimestamp);
    } catch (error) {
      this.services.logger.debug(
        `No se pudo recuperar el turno anterior de ${sessionID} para el análisis:`,
        error,
      );
      return null;
    }
  }

  /**
   * Registra un título pendiente asociado a una sesión y su marca de tiempo,
   * para poder caducarlo si el evento de cierre se pierde.
   */
  notePendingInteraction(sessionID: string, title: string): void {
    if (!sessionID) return;
    this.services.pendingFormTitleBySessionID.set(sessionID, title);
    this.pendingTitleCreatedAtBySessionID.set(sessionID, Date.now());
  }

  /** Registra un formulario sin sessionID verificable, con marca de tiempo. */
  noteUnroutedInteraction(formKey: string, title: string): void {
    this.services.unroutedFormTitlesByFormID.set(formKey, title);
    this.unroutedCreatedAtByFormID.set(formKey, Date.now());
  }

  /**
   * Descarta interacciones que quedaron huérfanas porque se perdió su evento de
   * cierre. Sin esta caducidad, un formulario perdido bloqueaba los prompts de
   * su sesión para siempre.
   */
  pruneExpiredForms(now = Date.now()): void {
    const ttl = CONFIG.PENDING_FORM_TTL_MS;
    for (const [token, pending] of [...this.formsByToken.entries()]) {
      if (pending.submitted) continue;
      if (
        !pending.reminded &&
        now - pending.createdAt >= CONFIG.PENDING_REMINDER_MS &&
        this.services.isTelegramReady
      ) {
        pending.reminded = true;
        void this.services.telegramClient
          .sendMessage(
            t("form.reminder", {
              duration: formatDuration(now - pending.createdAt),
              title: pending.title,
            }),
            { inline_keyboard: [[this.cancelRow(pending)]] },
          )
          .catch((error: unknown) => {
            this.services.logger.warn("No se pudo enviar el recordatorio de formulario:", error);
          });
      }
      const last = Math.max(pending.createdAt, pending.updatedAt || 0);
      if (now - last <= ttl) continue;
      this.services.logger.warn(
        `Formulario ${pending.formID} de la sesión ${pending.sessionID} caducado localmente tras ${Math.round((now - last) / 60000)} min sin cierre; se reconcilia contra OpenCode.`,
      );
      this.clearForm(token);
    }
    for (const [sessionID, at] of [...this.pendingTitleCreatedAtBySessionID.entries()]) {
      if (now - at <= ttl) continue;
      if (this.hasPendingForm(sessionID)) continue;
      this.services.pendingFormTitleBySessionID.delete(sessionID);
      this.pendingTitleCreatedAtBySessionID.delete(sessionID);
    }

    for (const [formID, at] of [...this.unroutedCreatedAtByFormID.entries()]) {
      if (now - at <= ttl) continue;
      if (this.services.unroutedFormTitlesByFormID.has(formID)) {
        this.services.unroutedFormTitlesByFormID.delete(formID);
        this.services.logger.warn(
          `Formulario sin sessionID ${formID} caducado localmente; se vuelven a admitir prompts.`,
        );
      }
      this.unroutedCreatedAtByFormID.delete(formID);
    }
  }

  /**
   * Reconciliación puntual de una sesión antes de bloquear un prompt. Consulta
   * la fuente de verdad (servicio local) y libera formularios que ya no existen.
   */
  async reconcileSession(sessionID: string): Promise<void> {
    if (!sessionID || !this.client.isAvailable()) return;
    this.pruneExpiredForms();
    try {
      const forms = await this.client.listForms(sessionID);
      const remoteIDs = new Set(forms.map((form) => form.id));
      for (const [token, pending] of [...this.formsByToken.entries()]) {
        if (pending.sessionID === sessionID && !remoteIDs.has(pending.formID)) {
          this.clearForm(token);
        }
      }
      if (forms.length === 0) {
        this.clearSessionTitleIfIdle(sessionID);
        return;
      }
      if (!CONFIG.NOTIFY_ON_INTERACTIONS) {
        // Sin notificaciones de interacción no se publica UI; solo se mantiene
        // el bloqueo de prompts mientras el formulario siga existiendo.
        this.notePendingInteraction(sessionID, forms[0]!.title || "Formulario de OpenCode");
        return;
      }
      for (const form of forms) {
        if (!this.tokenByFormID.has(form.id)) await this.registerForm(form);
      }
    } catch (error) {
      this.services.logger.error(`No se pudieron reconciliar formularios de ${sessionID}:`, error);
    }
  }

  /**
   * Al arrancar, los formularios pendientes solo se pueden notificar cuando
   * Telegram ya está validado y las sesiones recientes se han hidratado. Se
   * reintenta durante un máximo de dos minutos sin bloquear el arranque.
   */
  scheduleStartupReconcile(): void {
    if (!this.client.isAvailable() || this.startupReconcileTimer) return;

    this.startupReconcileDeadline = Date.now() + 120_000;
    void this.runStartupReconcile().catch((error) => {
      this.services.logger.error("Error reconciliando formularios al arrancar:", error);
    });
  }

  stop(): void {
    if (this.startupReconcileTimer) clearTimeout(this.startupReconcileTimer);
    this.startupReconcileTimer = null;
    this.formsByToken.clear();
    this.tokenByFormID.clear();
    this.pendingTitleCreatedAtBySessionID.clear();
    this.unroutedCreatedAtByFormID.clear();
    this.activeTextCaptureBySessionID.clear();
  }

  hasPendingForm(sessionID: string): boolean {
    return this.services.pendingFormTitleBySessionID.has(sessionID);
  }

  async registerForm(form: FormInfo): Promise<void> {
    this.pruneExpiredForms();
    if (!form.sessionID) {
      await this.services.telegramClient.sendMessage(
        t("form.session_missing"),
      );
      return;
    }

    this.notePendingInteraction(form.sessionID, form.title);

    // El endpoint de respuesta exige un ID con formato frm_*. Si el evento no
    // lo trae, no inventamos un identificador ni fingimos una respuesta.
    if (!form.id.startsWith("frm_")) {
      await this.sendFallback(
        form,
        t("form.no_verifiable_id"),
      );
      return;
    }

    if (!this.client.isAvailable()) {
      await this.sendFallback(
        form,
        t("form.no_local_service"),
      );
      return;
    }

    if (this.tokenByFormID.has(form.id)) return;

    const pending: PendingFormInteraction = {
      token: randomBytes(8).toString("hex"),
      formID: form.id,
      sessionID: form.sessionID,
      title: form.title,
      fields: Array.isArray(form.fields) ? form.fields : [],
      answers: Object.create(null) as Record<string, FormAnswerValue>,
      answeredFields: new Set(),
      unsupported: false,
      createdAt: Date.now(),
      updatedAt: Date.now(),
      awaitingFieldKey: "",
      submitted: false,
      submitPrompted: false,
      renderedFieldKeys: new Set(),
    };

    // 1. Detectamos los campos que no podemos resolver desde Telegram.
    // 2. Aplicamos los valores por defecto de los campos ocultos.
    // 3. Conservamos el resto para renderizarlos como botones o texto.
    for (const field of pending.fields) {
      if (field.type === "external" && field.required !== false) {
        pending.unsupported = true;
      }

      if (field.hidden && field.default === undefined && field.required !== false) {
        pending.unsupported = true;
      }

      if (!this.isSupportedField(field)) {
        pending.unsupported = true;
      }

      if (field.hidden) {
        if (field.default !== undefined) {
          pending.answers[field.key] = field.default as FormAnswerValue;
          pending.answeredFields.add(field.key);
        }
        continue;
      }

      if (field.default !== undefined) {
        pending.answers[field.key] = field.default as FormAnswerValue;
        pending.answeredFields.add(field.key);
      }
    }

    // Los defaults pueden activar condiciones `when`; limpiamos los que no
    // correspondan antes de renderizar.
    this.pruneInapplicableAnswers(pending);

    this.formsByToken.set(pending.token, pending);
    this.tokenByFormID.set(form.id, pending.token);

    await this.services.telegramClient.sendMessage(
      `${t("form.header")}\n📋 ${form.title}`,
    );

    if (pending.unsupported) {
      await this.sendUnsupportedNotice(pending);
      return;
    }

    if (!pending.fields.length) {
      await this.sendUnsupportedNotice(
        pending,
        t("form.no_fields"),
      );
      return;
    }

    await this.renderApplicableFields(pending);
    await this.maybeOfferSubmit(pending);
  }

  async handleCallback(data: string): Promise<void> {
    this.pruneExpiredForms();
    const match = data.match(/^form:([a-f0-9]{16}):([a-z]+)(?::(\d+))?(?::(\d+))?$/);
    if (!match) return;

    const [, token = "", action = "", first, second] = match;
    const pending = this.formsByToken.get(token);
    if (!pending) {
      await this.services.telegramClient.sendMessage(t("form.unavailable"));
      return;
    }
    pending.updatedAt = Date.now();

    if (action === "x") {
      await this.cancelForm(pending);
      return;
    }

    if (action === "s") {
      await this.submitForm(pending);
      return;
    }

    const fieldIndex = Number(first);
    const field = pending.fields[fieldIndex];
    if (!field) {
      await this.services.telegramClient.sendMessage(t("form.invalid_field"));
      return;
    }

    if (!field.hidden && !this.isFieldApplicable(pending, field)) {
      await this.services.telegramClient.sendMessage(
        t("form.not_applicable"),
      );
      return;
    }

    if (action === "o") {
      const optionIndex = Number(second);
      const option = field.options?.[optionIndex];
      if (!option) return;
      await this.setAnswer(pending, field, option.value);
      return;
    }

    if (action === "c" || action === "w") {
      const mode = field.type === "multiselect" ? "append" : "replace";
      this.activeTextCaptureBySessionID.set(pending.sessionID, {
        token: pending.token,
        fieldKey: field.key,
        mode,
      });
      pending.awaitingFieldKey = field.key;
      await this.services.telegramClient.sendMessage(
        t("form.text_capture", { field: this.fieldTitle(field) }),
        { inline_keyboard: [[this.cancelRow(pending)]] },
      );
      return;
    }

    if (action === "b") {
      await this.setAnswer(pending, field, second === "1");
      return;
    }

    if (action === "t") {
      const optionIndex = Number(second);
      const option = field.options?.[optionIndex];
      if (!option) return;
      const current = Array.isArray(pending.answers[field.key])
        ? [...(pending.answers[field.key] as string[])]
        : [];
      const index = current.indexOf(option.value);
      if (index >= 0) current.splice(index, 1);
      else current.push(option.value);
      pending.answers[field.key] = current;
      pending.answeredFields.delete(field.key);
      await this.services.telegramClient.sendMessage(
        `☑️ ${this.fieldTitle(field)}: ${current.length ? current.join(", ") : t("form.none_selected")}`,
      );

      // Cambiar una selección puede activar o desactivar campos condicionales.
      this.pruneInapplicableAnswers(pending);
      await this.renderApplicableFields(pending);
      return;
    }

    if (action === "d") {
      const current = Array.isArray(pending.answers[field.key])
        ? [...(pending.answers[field.key] as string[])]
        : [];
      const validationError = this.validateMultiselect(field, current);
      if (validationError) {
        await this.services.telegramClient.sendMessage(
          `⚠️ ${this.fieldTitle(field)}: ${validationError}`,
        );
        return;
      }

      await this.setAnswer(pending, field, current);

      // Con un único campo no hace falta un botón adicional de envío.
      if (pending.fields.length === 1) {
        await this.submitForm(pending);
      }
      return;
    }
  }

  /**
   * Captura el siguiente mensaje de texto cuando el usuario ha pulsado
   * «Escribir respuesta». Devuelve true si el texto se ha consumido.
   */
  async captureTextAnswer(text: string, sessionID = ""): Promise<boolean> {
    this.pruneExpiredForms();
    const key =
      sessionID ||
      (this.activeTextCaptureBySessionID.size === 1
        ? this.activeTextCaptureBySessionID.keys().next().value
        : "");
    if (!key) return false;
    const capture = this.activeTextCaptureBySessionID.get(key);
    if (!capture) return false;

    const { token, fieldKey } = capture;
    const pending = this.formsByToken.get(token);
    if (!pending) {
      this.activeTextCaptureBySessionID.delete(key);
      return false;
    }
    pending.updatedAt = Date.now();

    const field = pending.fields.find((item) => item.key === fieldKey);
    if (!field) {
      this.activeTextCaptureBySessionID.delete(key);
      return false;
    }

    const mode = capture.mode;
    const parsed = this.parseTextValue(field, text);
    if (parsed === null) {
      await this.services.telegramClient.sendMessage(
        t("form.invalid_value", { field: this.fieldTitle(field), hint: this.validationHint(field) }),
      );
      return true;
    }

    // Un multiselect con opción personalizada acumula el texto en la selección.
    const value =
      mode === "append" && field.type === "multiselect"
        ? [...((pending.answers[field.key] as string[] | undefined) || []), String(parsed)]
        : parsed;

    this.activeTextCaptureBySessionID.delete(key);
    pending.awaitingFieldKey = "";
    await this.setAnswer(pending, field, value);
    return true;
  }

  async handleFormClosed(formID: string, sessionID: string): Promise<void> {
    if (formID) {
      const token = this.tokenByFormID.get(formID);
      if (token) this.clearForm(token);
    } else if (sessionID) {
      // Sin ID de formulario solo podemos actuar si hay una única interacción
      // pendiente en esa sesión. Con varias, elegir una sería ambiguo.
      const sessionForms = [...this.formsByToken.values()].filter(
        (pending) => pending.sessionID === sessionID,
      );
      if (sessionForms.length === 1) this.clearForm(sessionForms[0]!.token);
    }

    if (sessionID) {
      this.clearSessionTitleIfIdle(sessionID);
    }
  }

  private async runStartupReconcile(): Promise<void> {
    if (this.services.isShuttingDown) return;

    if (!this.services.isTelegramReady) {
      const exhausted =
        Date.now() > this.startupReconcileDeadline ||
        this.services.telegramBootstrapFailedPermanently;

      if (exhausted) return;

      this.startupReconcileTimer = setTimeout(() => {
        this.startupReconcileTimer = null;
        void this.runStartupReconcile().catch((error) => {
          this.services.logger.error("Error reconciliando formularios al arrancar:", error);
        });
      }, 2000);
      return;
    }

    const sessionIDs = new Set<string>([
      ...this.services.sessionStatesByID.keys(),
      ...this.services.knownRootSessions.keys(),
    ]);

    await this.reconcileForms(sessionIDs);
  }

  async reconcileForms(sessionIDs: Iterable<string>): Promise<void> {
    if (!this.client.isAvailable()) return;
    this.pruneExpiredForms();

    for (const sessionID of sessionIDs) {
      if (this.services.isShuttingDown) return;
      try {
        const forms = await this.client.listForms(sessionID);
        const remoteIDs = new Set(forms.map((form) => form.id));
        for (const [token, pending] of [...this.formsByToken.entries()]) {
          if (pending.sessionID === sessionID && !remoteIDs.has(pending.formID)) {
            this.clearForm(token);
          }
        }
        if (forms.length === 0) {
          this.clearSessionTitleIfIdle(sessionID);
          continue;
        }
        if (!CONFIG.NOTIFY_ON_INTERACTIONS) {
          this.notePendingInteraction(sessionID, forms[0]!.title || "Formulario de OpenCode");
          continue;
        }
        for (const form of forms) {
          if (!this.tokenByFormID.has(form.id)) {
            await this.registerForm(form);
          }
        }
      } catch (error) {
        this.services.logger.warn(`No se pudieron listar formularios de ${sessionID}:`, error);
      }
    }
  }

  private async setAnswer(
    pending: PendingFormInteraction,
    field: FormField,
    value: FormAnswerValue,
  ): Promise<void> {
    pending.updatedAt = Date.now();
    pending.answers[field.key] = value;

    const emptyMultiselect =
      field.type === "multiselect" &&
      Array.isArray(value) &&
      value.length === 0 &&
      field.required !== false;

    if (emptyMultiselect) {
      pending.answeredFields.delete(field.key);
    } else {
      pending.answeredFields.add(field.key);
    }

    await this.services.telegramClient.sendMessage(
      t("form.answer_saved", { field: this.fieldTitle(field), value: this.formatAnswer(value) }),
    );

    // Al cambiar una respuesta pueden dejar de aplicarse campos condicionales.
    this.pruneInapplicableAnswers(pending);
    await this.renderApplicableFields(pending);
    await this.maybeOfferSubmit(pending);
  }

  private async renderApplicableFields(pending: PendingFormInteraction): Promise<void> {
    for (let index = 0; index < pending.fields.length; index++) {
      const field = pending.fields[index]!;
      if (!this.isFieldApplicable(pending, field)) continue;
      if (pending.renderedFieldKeys.has(field.key)) continue;
      pending.renderedFieldKeys.add(field.key);
      await this.renderField(pending, field, index);
    }
  }

  private async renderField(
    pending: PendingFormInteraction,
    field: FormField,
    index: number,
  ): Promise<void> {
    const title = this.fieldTitle(field);
    const required =
      field.required !== false ? ` · ${t("form.required")}` : ` · ${t("form.optional")}`;
    const description = field.description ? `\n${field.description}` : "";
    const header = `📝 ${title}${required}${description}`;

    if (field.type === "external") {
      await this.services.telegramClient.sendMessage(
        `${header}\n🔗 ${field.url || t("form.external_no_url")}\n\n${t("form.external_only_opencode")}`,
      );
      return;
    }

    if (field.type === "boolean") {
      await this.services.telegramClient.sendMessage(header, {
        inline_keyboard: [
          [
            { text: t("form.yes"), callback_data: callbackData("form", pending.token, "b", index, 1) },
            { text: t("form.no"), callback_data: callbackData("form", pending.token, "b", index, 0) },
          ],
          [this.cancelRow(pending)],
        ],
      });
      return;
    }

    if (field.type === "multiselect") {
      const rows = (field.options || []).map((option, optionIndex) => [
        {
          text: option.label,
          callback_data: callbackData("form", pending.token, "t", index, optionIndex),
        },
      ]);

      if (field.custom) {
        rows.push([
          {
            text: t("form.other"),
            callback_data: callbackData("form", pending.token, "c", index),
          },
        ]);
      }

      rows.push([{ text: t("form.done"), callback_data: callbackData("form", pending.token, "d", index) }]);
      rows.push([this.cancelRow(pending)]);
      await this.services.telegramClient.sendMessage(header, { inline_keyboard: rows });
      return;
    }

    if (field.type === "string" && field.options?.length) {
      const rows = field.options.map((option, optionIndex) => [
        {
          text: option.label,
          callback_data: callbackData("form", pending.token, "o", index, optionIndex),
        },
      ]);
      if (field.custom) {
        rows.push([
          { text: t("form.other_write"), callback_data: callbackData("form", pending.token, "c", index) },
        ]);
      }
      await this.services.telegramClient.sendMessage(header, { inline_keyboard: rows });
      return;
    }

    await this.services.telegramClient.sendMessage(header, {
      inline_keyboard: [
        [{ text: t("form.answer_button"), callback_data: callbackData("form", pending.token, "w", index) }],
        [this.cancelRow(pending)],
      ],
    });
  }

  private async maybeOfferSubmit(pending: PendingFormInteraction): Promise<void> {
    if (pending.submitted || pending.unsupported) return;

    const pendingRequired = pending.fields.filter(
      (field) =>
        field.required !== false &&
        !field.hidden &&
        field.type !== "external" &&
        this.isFieldApplicable(pending, field) &&
        !pending.answeredFields.has(field.key),
    );

    if (pendingRequired.length > 0) return;
    if (pending.submitPrompted) return;

    if (pending.fields.length === 1) {
      if (pending.fields[0]!.type === "multiselect") {
        // El botón «Listo» del multiselect ya envía el formulario.
        return;
      }

      if (pending.answeredFields.has(pending.fields[0]!.key)) {
        await this.submitForm(pending);
        return;
      }
    }

    pending.submitPrompted = true;
    await this.services.telegramClient.sendMessage(
      t("form.all_required"),
      {
        inline_keyboard: [
          [{ text: t("form.send_answers"), callback_data: callbackData("form", pending.token, "s") }],
          [{ text: t("form.cancel_button"), callback_data: callbackData("form", pending.token, "x") }],
        ],
      },
    );
  }

  private async submitForm(pending: PendingFormInteraction): Promise<void> {
    if (pending.submitted) return;

    const missing = pending.fields.filter(
      (field) =>
        field.required !== false &&
        !field.hidden &&
        field.type !== "external" &&
        this.isFieldApplicable(pending, field) &&
        !pending.answeredFields.has(field.key),
    );
    if (missing.length) {
      await this.services.telegramClient.sendMessage(
        t("form.required_missing", {
          fields: missing.map((field) => this.fieldTitle(field)).join(", "),
        }),
      );
      return;
    }

    // Validación final antes de enviar: evita que OpenCode rechace el formulario
    // por un multiselect fuera de rango.
    for (const field of pending.fields) {
      if (field.type !== "multiselect" || !this.isFieldApplicable(pending, field)) continue;

      const value = pending.answers[field.key];
      const selected = Array.isArray(value) ? (value as string[]) : [];
      const validationError = this.validateMultiselect(field, selected);
      if (validationError) {
        await this.services.telegramClient.sendMessage(
          `⚠️ ${this.fieldTitle(field)}: ${validationError}`,
        );
        return;
      }
    }

    pending.submitted = true;
    try {
      await this.client.replyForm(pending.sessionID, pending.formID, pending.answers);
      await this.services.telegramClient.sendMessage(t("form.sent"));
      this.clearForm(pending.token);
    } catch (error) {
      pending.submitted = false;
      const message = describeFormError(error);
      await this.services.telegramClient.sendMessage(
        t("form.send_failed", { error: message }),
      );
      if (/ya no existe|ya fue respondido|cancelado/i.test(message)) {
        this.clearForm(pending.token);
      }
    }
  }

  private async cancelForm(pending: PendingFormInteraction): Promise<void> {
    try {
      await this.client.cancelForm(pending.sessionID, pending.formID);
      await this.services.telegramClient.sendMessage(t("form.cancelled"));
    } catch (error) {
      await this.services.telegramClient.sendMessage(
        t("form.cancel_failed", { error: describeFormError(error) }),
      );
    } finally {
      this.clearForm(pending.token);
    }
  }

  private clearSessionTitleIfIdle(sessionID: string): void {
    if (!sessionID) return;
    const stillPending = [...this.formsByToken.values()].some(
      (pending) => pending.sessionID === sessionID,
    );
    if (stillPending) return;
    this.services.pendingFormTitleBySessionID.delete(sessionID);
    this.pendingTitleCreatedAtBySessionID.delete(sessionID);
  }

  private clearForm(token: string): void {
    const pending = this.formsByToken.get(token);
    if (!pending) return;
    this.formsByToken.delete(token);
    this.tokenByFormID.delete(pending.formID);
    this.clearSessionTitleIfIdle(pending.sessionID);
    for (const [sessionID, capture] of this.activeTextCaptureBySessionID) {
      if (capture.token === token) this.activeTextCaptureBySessionID.delete(sessionID);
    }
  }

  private async sendFallback(form: FormInfo, reason: string): Promise<void> {
    const fields = form.fields
      .filter((field) => !field.hidden)
      .map(
        (field) =>
          `• ${this.fieldTitle(field)}${field.type === "external" ? ` (${field.url || t("form.external_label")})` : ""}`,
      )
      .join("\n");
    await this.services.telegramClient.sendMessage(
      `${t("form.header")}\n📋 ${form.title}\n${fields}\n\n⚠️ ${reason}\n${t("form.continue_in_opencode")}`,
    );
  }

  private async sendUnsupportedNotice(pending: PendingFormInteraction, reason = ""): Promise<void> {
    await this.services.telegramClient.sendMessage(
      `${t("form.header")}\n📋 ${pending.title}\n\n⚠️ ${reason || t("form.unsupported_default")}\n${t("form.continue_in_opencode")}`,
      {
        inline_keyboard: [
          [{ text: t("form.cancel_form_button"), callback_data: callbackData("form", pending.token, "x") }],
        ],
      },
    );
  }

  private isFieldApplicable(pending: PendingFormInteraction, field: FormField): boolean {
    if (field.hidden) return false;
    if (!field.when?.length) return true;

    return field.when.every((condition) => {
      if (!Object.hasOwn(pending.answers, condition.key)) return false;

      const value = pending.answers[condition.key];
      const selected = Array.isArray(value) ? value : [value];
      const contains = selected.some((item) => item === condition.value);

      // En multiselect, eq significa «incluye el valor» y neq «no lo incluye».
      if (condition.op === "eq") {
        return Array.isArray(value) ? contains : value === condition.value;
      }

      return Array.isArray(value) ? !contains : value !== condition.value;
    });
  }

  private pruneInapplicableAnswers(pending: PendingFormInteraction): void {
    // Los campos se evalúan en orden; una pasada puede bastar, pero repetimos
    // hasta estabilizar por si hay condiciones encadenadas.
    for (let pass = 0; pass < pending.fields.length; pass++) {
      let changed = false;

      for (const field of pending.fields) {
        if (field.hidden || this.isFieldApplicable(pending, field)) continue;
        if (!Object.hasOwn(pending.answers, field.key)) continue;

        delete pending.answers[field.key];
        pending.answeredFields.delete(field.key);
        // Si el campo vuelve a estar activo, se publicará una tarjeta nueva.
        pending.renderedFieldKeys.delete(field.key);
        changed = true;
      }

      if (!changed) break;
    }
  }

  private validateMultiselect(field: FormField, selected: string[]): string {
    const minimum = field.minItems ?? (field.required !== false ? 1 : 0);
    const maximum = field.maxItems;

    if (selected.length < minimum) {
      return t("form.select_min", { count: minimum });
    }

    if (maximum !== undefined && selected.length > maximum) {
      return t("form.select_max", { count: maximum });
    }

    return "";
  }

  private isSupportedField(field: FormField): boolean {
    if (field.type === "external") return true;
    if (field.type === "boolean") return true;
    if (field.type === "number" || field.type === "integer") return true;
    if (field.type === "multiselect")
      return Array.isArray(field.options) && field.options.length > 0;
    if (field.type === "string") return true;
    return false;
  }

  private parseTextValue(field: FormField, text: string): FormAnswerValue | null {
    const value = text.trim();
    if (!value) return null;

    if (field.type === "number" || field.type === "integer") {
      const number = Number(value);
      if (!Number.isFinite(number)) return null;
      if (field.type === "integer" && !Number.isInteger(number)) return null;
      if (field.minimum !== undefined && number < field.minimum) return null;
      if (field.maximum !== undefined && number > field.maximum) return null;
      return number;
    }

    if (field.type === "string") {
      if (field.minLength !== undefined && value.length < field.minLength) return null;
      if (field.maxLength !== undefined && value.length > field.maxLength) return null;
      if (field.pattern) {
        // Un patrón controlado por el agente puede provocar ReDoS y bloquear
        // el bucle que atiende permisos y polling. Si no es seguro, se rechaza
        // el valor y se deriva el campo a OpenCode.
        if (testSafeRegex(field.pattern, value) !== true) return null;
      }
      if (field.format === "email" && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(value)) return null;
      if (field.format === "uri" && !/^[a-z][a-z0-9+.-]*:/i.test(value)) return null;
      if (field.format === "date" && !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
      if (field.format === "date-time" && Number.isNaN(Date.parse(value))) return null;
    }

    return value;
  }

  private validationHint(field: FormField): string {
    if (field.type === "number" || field.type === "integer") {
      return field.type === "integer" ? t("form.hint.integer") : t("form.hint.number");
    }
    if (field.minLength !== undefined || field.maxLength !== undefined) {
      return t("form.hint.length", { min: field.minLength ?? 0, max: field.maxLength ?? "∞" });
    }
    if (field.pattern) return t("form.hint.pattern");
    if (field.format === "email") return t("form.hint.email");
    if (field.format === "uri") return t("form.hint.uri");
    if (field.format === "date") return t("form.hint.date");
    if (field.format === "date-time") return t("form.hint.datetime");
    if (field.format) return t("form.hint.format", { format: field.format });
    return t("form.hint.generic");
  }

  private cancelRow(pending: PendingFormInteraction) {
    return {
      text: t("form.cancel_button"),
      callback_data: callbackData("form", pending.token, "x"),
    };
  }

  private fieldTitle(field: FormField): string {
    return field.title || field.key;
  }

  private formatAnswer(value: FormAnswerValue): string {
    if (Array.isArray(value)) return value.length ? value.join(", ") : t("form.none_selected");
    return String(value);
  }
}
