/*
 * Análisis opcional de solicitudes de permiso con OpenCode Go.
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * El servicio se activa solo si OPENCODE_API_KEY está configurado. Si falla la
 * conexión muestra un error; si no hay modelo seleccionado pide elegir uno y no
 * ofrece el botón de análisis hasta que la selección sea válida.
 */
import type { PluginServices } from "../../kernel/plugin-services";
import { callbackData } from "../../shared/callback-data";
import { t } from "../../shared/i18n/index";
import {
  resolvePreviousTurnContext,
  resolveUserRequestText,
} from "../../opencode/services/user-request.service";
import type { TelegramReplyMarkup } from "../../telegram/types";
import { buildPermissionAnalysisMessages } from "./analysis-prompt";
import {
  buildPermissionSafetyDecisionMessages,
  parseSafetyAssessment,
  type PermissionSafetyInput,
  type SafetyAssessment,
} from "./auto-approval-prompt";
import {
  describeOpenCodeGoError,
  isAuthError,
  isBudgetError,
  OpenCodeGoClient,
  OpenCodeGoError,
  type OpenCodeGoChatMessage,
  type OpenCodeGoChatResult,
  type OpenCodeGoModel,
} from "./client";
import { MAX_OUTPUT_TOKENS, OPEN_CODE_GO, resolveMaxOutputTokens } from "./config";

type LlmStatus = "disabled" | "connecting" | "ready" | "error" | "no-model";

export class LlmAnalysisService {
  private readonly client = new OpenCodeGoClient();
  private models: OpenCodeGoModel[] = [];
  private selectedModel = "";
  private status: LlmStatus = "disabled";
  private lastError = "";
  private initialized = false;
  private readonly analysesInProgress = new Set<string>();

  constructor(private readonly services: PluginServices) {}

  isEnabled(): boolean {
    return OPEN_CODE_GO.enabled;
  }

  canAnalyze(): boolean {
    return this.status === "ready" && Boolean(this.selectedModel);
  }

  currentModelID(): string {
    return this.selectedModel;
  }

  /** Límite de salida declarado por el catálogo para el modelo seleccionado. */
  private modelOutputLimit(): number {
    return (
      this.models.find((model) => model.id === this.selectedModel)?.maxOutputTokens || 0
    );
  }

  /**
   * Presupuesto efectivo: 0 en la configuración significa «máximo del modelo».
   * Un valor explícito se respeta pero nunca supera `limit.output`.
   */
  private outputBudget(kind: "analysis" | "autoApproval"): number {
    const configured =
      kind === "analysis"
        ? OPEN_CODE_GO.analysisMaxTokens
        : OPEN_CODE_GO.autoApprovalMaxTokens;
    const fallback = kind === "analysis" ? 32768 : 16384;
    return resolveMaxOutputTokens(configured, this.modelOutputLimit(), fallback);
  }

  /**
   * Llama al modelo y, si el presupuesto se agota sin texto o el JSON queda
   * truncado, reintenta una sola vez con el máximo disponible del modelo.
   */
  private async chatWithBudget(
    messages: OpenCodeGoChatMessage[],
    kind: "analysis" | "autoApproval",
    temperature: number,
  ): Promise<OpenCodeGoChatResult> {
    const hint =
      kind === "analysis"
        ? "OPENCODE_ANALYSIS_MAX_TOKENS"
        : "OPENCODE_AUTOAPPROVAL_MAX_TOKENS";
    const firstBudget = this.outputBudget(kind);
    const modelLimit = this.modelOutputLimit();
    const maxBudget =
      modelLimit > 0 ? Math.min(MAX_OUTPUT_TOKENS, modelLimit) : MAX_OUTPUT_TOKENS;
    const run = (budget: number) =>
      this.client.chat(this.selectedModel, messages, budget, temperature, hint);

    try {
      const result = await run(firstBudget);
      if (!result.truncated || firstBudget >= maxBudget) return result;
      this.services.logger.warn(
        `[telegram-notify] El LLM truncó la respuesta con ${firstBudget} tokens; ` +
          `reintentando con ${maxBudget}.`,
      );
      return await run(maxBudget);
    } catch (error) {
      if (!isBudgetError(error) || firstBudget >= maxBudget) throw error;
      this.services.logger.warn(
        `[telegram-notify] El LLM agotó ${firstBudget} tokens sin texto; ` +
          `reintentando con ${maxBudget}.`,
      );
      return await run(maxBudget);
    }
  }

  statusLabel(): string {
    if (!this.isEnabled()) return "desactivado (sin OPENCODE_API_KEY)";
    if (this.status === "connecting") return "conectando";
    if (this.status === "ready") return `listo · ${this.selectedModel}`;
    if (this.status === "no-model") return "sin modelo seleccionado";
    if (this.status === "error") return `error · ${this.lastError}`;
    return "inactivo";
  }

  async initialize(): Promise<void> {
    if (this.initialized) return;
    this.initialized = true;

    if (!this.isEnabled()) {
      this.status = "disabled";
      return;
    }

    this.status = "connecting";

    try {
      this.models = await this.client.listModels();
    } catch (error) {
      this.status = "error";
      this.lastError = describeOpenCodeGoError(error);
      await this.services.telegramClient.sendMessage(
        t("analysis.connect_failed", { detail: this.lastError }),
      );
      await this.services.autoApproval?.onLlmUnavailable?.(this.lastError);
      return;
    }

    if (!this.models.length) {
      this.status = "error";
      this.lastError = t("analysis.empty_catalog_error");
      await this.services.telegramClient.sendMessage(
        t("analysis.empty_catalog"),
      );
      await this.services.autoApproval?.onLlmUnavailable?.(this.lastError);
      return;
    }

    const storedModel = await this.readStoredModel();
    const configured = OPEN_CODE_GO.model;
    const configuredModel = configured ? this.resolveModel(configured) : undefined;
    const storedMatch = storedModel ? this.resolveModel(storedModel) : undefined;
    const model = configuredModel || storedMatch;

    if (!model) {
      this.status = "no-model";
      this.selectedModel = "";
      await this.services.autoApproval?.onLlmUnavailable?.("sin modelo seleccionado");

      if (!configured) {
        await this.sendModelList(t("analysis.select_model"));
        return;
      }

      await this.services.telegramClient.sendMessage(
        t("analysis.configured_missing", { model: configured }),
      );
      await this.sendModelList(t("analysis.choose_other"));
      return;
    }

    if (configured && !configuredModel) {
      await this.services.telegramClient.sendMessage(
        t("analysis.saved_fallback", {
          model: configured,
          saved: storedMatch?.id || t("common.unknown"),
        }),
      );
    }

    await this.validateAndSelect(model, false, { startup: true });
  }

  async selectModelByIndex(index: number): Promise<void> {
    if (!this.isEnabled()) return;

    const model = this.models[index];
    if (!model) {
      await this.services.telegramClient.sendMessage(t("analysis.invalid_model"));
      await this.sendModelList(t("analysis.choose_model"));
      return;
    }

    await this.validateAndSelect(model, true);
  }

  async selectModelById(id: string): Promise<void> {
    if (!this.isEnabled()) return;

    const model = this.resolveModel(id);
    if (!model) {
      await this.services.telegramClient.sendMessage(
        t("analysis.model_not_in_catalog", { model: id }),
      );
      await this.sendModelList(t("analysis.choose_model"));
      return;
    }

    await this.validateAndSelect(model, true);
  }

  async analyzePermission(token: string): Promise<void> {
    if (!this.canAnalyze()) {
      await this.services.telegramClient.sendMessage(
        t("analysis.unavailable"),
      );
      return;
    }

    const pending: any =
      this.services.pendingPermissionCardsByToken.get(token) ||
      this.services.permissionManager?.resolvePermission?.(token);
    if (!pending) {
      await this.services.telegramClient.sendMessage(
        t("analysis.not_pending"),
      );
      return;
    }

    if (this.analysesInProgress.has(token)) {
      await this.services.telegramClient.sendMessage(
        t("analysis.in_progress"),
      );
      return;
    }

    this.analysesInProgress.add(token);
    await this.services.telegramClient.sendMessage(t("analysis.started"));

    try {
      const session = this.services.sessionStatesByID.get(pending.sessionID);
      const summary = pending.details
        .map((item: any) => item.baseSummary || item.summary)
        .join("\n\n");
      const notBefore = session?.runRequestAt || session?.startedAt || 0;
      // Para el turno anterior se usa el inicio real del run: si la solicitud
      // estuvo en cola, el plan pudo terminar después de `runRequestAt`.
      const previousBefore = session?.startedAt || session?.runRequestAt || 0;
      const userRequest = await resolveUserRequestText(this.services, pending.sessionID, {
        notBefore,
      });
      const previousTurn = await resolvePreviousTurnContext(this.services, pending.sessionID, {
        notBefore: previousBefore,
      });
      const messages = buildPermissionAnalysisMessages({
        projectName: session?.projectLabel || this.services.projectName,
        branchName: session?.branchName || this.services.currentGitBranch || "sin Git",
        sessionID: pending.sessionID,
        summary,
        userRequest,
        previousTurn,
        safeRoots: this.services.safeRoots || [],
      });

      const analysis = await this.chatWithBudget(
        messages,
        "analysis",
        OPEN_CODE_GO.analysisTemperature,
      );
      const truncatedWarning = analysis.truncated
        ? `\n\n${t("analysis.truncated_warning")}`
        : "";
      await this.services.telegramClient.sendMessage(
        t("analysis.result", {
          model: this.selectedModel,
          analysis: analysis.text,
          warning: truncatedWarning,
        }),
      );
    } catch (error) {
      await this.services.telegramClient.sendMessage(
        t("analysis.failed", { detail: describeOpenCodeGoError(error) }),
      );
    } finally {
      this.analysesInProgress.delete(token);
    }
  }

  /**
   * Analiza una solicitud para la autoaprobación. A diferencia del análisis
   * manual, aquí solo importa el veredicto estricto SI/NO.
   */
  async evaluateSafety(input: PermissionSafetyInput): Promise<SafetyAssessment> {
    if (!this.canAnalyze()) {
      throw new OpenCodeGoError(
        t("analysis.not_ready"),
        0,
        "NOT_READY",
      );
    }
    const result = await this.chatWithBudget(
      buildPermissionSafetyDecisionMessages(input),
      "autoApproval",
      OPEN_CODE_GO.autoApprovalTemperature,
    );
    return parseSafetyAssessment(result.text);
  }

  async handleModelCallback(selector: string): Promise<void> {
    if (/^\d+$/.test(selector)) {
      await this.selectModelByIndex(Number(selector));
      return;
    }

    await this.selectModelById(selector);
  }

  private async validateAndSelect(
    model: OpenCodeGoModel,
    notify: boolean,
    options: { startup?: boolean } = {},
  ): Promise<void> {
    this.status = "connecting";

    try {
      await this.client.validateModel(model.id);
    } catch (error) {
      this.selectedModel = "";
      this.lastError = describeOpenCodeGoError(error);
      const transient =
        error instanceof OpenCodeGoError &&
        (error.code === "TIMEOUT" || error.code === "NETWORK_ERROR");

      await this.services.autoApproval?.onLlmUnavailable?.(this.lastError);

      if (isAuthError(error)) {
        this.status = "error";
        await this.services.telegramClient.sendMessage(
          t("analysis.auth_failed", {
            model: model.id,
            detail: this.lastError,
          }),
        );
        return;
      }

      this.status = transient ? "error" : "no-model";
      await this.services.telegramClient.sendMessage(
        t("analysis.validation_failed", {
          model: model.id,
          detail: this.lastError,
          hint: transient
            ? t("analysis.validation_transient_hint")
            : t("analysis.validation_choose_hint"),
        }),
      );
      await this.sendModelList(
        transient
          ? t("analysis.validation_retry_hint")
          : t("analysis.choose_model"),
      );
      return;
    }

    this.selectedModel = model.id;
    this.status = "ready";
    this.lastError = "";
    await this.storeModel(model.id);

    if (notify) {
      await this.services.telegramClient.sendMessage(
        t("analysis.model_selected", {
          name: model.name || model.id,
          model: model.id,
        }),
      );
    }

    await this.services.autoApproval?.onModelReady?.(model.id, {
      startup: Boolean(options.startup),
    });
  }

  /**
   * Resuelve un código configurado contra el catálogo. Acepta el `id`, el
   * `canonical_id` (con o sin prefijo de proveedor) y el nombre visible, para
   * tolerar valores copiados del nombre del modelo en lugar de su código.
   */
  private resolveModel(candidate: string): OpenCodeGoModel | undefined {
    const value = candidate.trim();
    if (!value) return undefined;
    const lower = value.toLowerCase();

    return (
      this.models.find((model) => model.id === value) ||
      this.models.find((model) => model.id.toLowerCase() === lower) ||
      this.models.find((model) => this.matchesCanonicalId(model, lower)) ||
      this.models.find((model) => (model.name || "").trim().toLowerCase() === lower)
    );
  }

  private matchesCanonicalId(model: OpenCodeGoModel, candidate: string): boolean {
    const canonical = (model.canonicalId || "").trim().toLowerCase();
    if (!canonical) return false;
    if (canonical === candidate) return true;

    const slash = canonical.lastIndexOf("/");
    return slash >= 0 && canonical.slice(slash + 1) === candidate;
  }

  private async sendModelList(title: string): Promise<void> {
    const visible = this.models.slice(0, 50);
    const buttons = visible.map((model, index) => {
      const payload = callbackData("llm", "id", model.id);
      return {
        text: `${index + 1}. ${model.name || model.id}`.slice(0, 60),
        // Los botones llevan el código del modelo para que sigan siendo
        // válidos aunque cambie el orden del catálogo o se reinicie el plugin.
        callback_data: payload || callbackData("llm", index),
      };
    });
    const rows: Array<Array<{ text: string; callback_data: string }>> = [];
    for (let index = 0; index < buttons.length; index += 2) {
      rows.push(buttons.slice(index, index + 2));
    }
    const replyMarkup: TelegramReplyMarkup | undefined = rows.length
      ? { inline_keyboard: rows }
      : undefined;
    const truncated =
      this.models.length > visible.length
        ? `\n\nMostrando los primeros ${visible.length} de ${this.models.length} modelos.`
        : "";

    await this.services.telegramClient.sendMessage(`${title}${truncated}`, replyMarkup);
  }

  private async readStoredModel(): Promise<string> {
    try {
      const stored = await this.services.ctx.storage?.get?.("opencode.llm.model");
      return typeof stored === "string" ? stored.trim() : "";
    } catch (error) {
      this.services.logger.warn("No se pudo leer el modelo LLM guardado:", error);
      return "";
    }
  }

  private async storeModel(model: string): Promise<void> {
    try {
      await this.services.ctx.storage?.set?.("opencode.llm.model", model);
    } catch (error) {
      this.services.logger.warn("No se pudo guardar el modelo LLM:", error);
    }
  }
}
