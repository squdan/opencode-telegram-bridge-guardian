/*
 * Cliente HTTP mínimo para OpenCode Go (API compatible con OpenAI Chat Completions).
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import { t } from "../../shared/i18n/index";
import { OPEN_CODE_GO } from "./config";

export class OpenCodeGoError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(message: string, status = 0, code = "OPENCODE_GO_ERROR") {
    super(message);
    this.name = "OpenCodeGoError";
    this.status = status;
    this.code = code;
  }
}

export type OpenCodeGoModel = {
  id: string;
  name?: string;
  canonicalId?: string;
  // Límite de salida declarado por el catálogo (`limit.output`). 0 = desconocido.
  maxOutputTokens: number;
};

// Los modelos del catálogo razonan antes de responder. Un ping con muy pocos
// tokens puede consumirlos todos en razonamiento y devolver `content` vacío,
// así que la validación no exige texto: un HTTP 200 con `choices` ya demuestra
// que el token y el modelo son aceptados.
const VALIDATION_MAX_TOKENS = 64;

export type OpenCodeGoChatResult = {
  text: string;
  finishReason: string;
  reasoningTokens: number | null;
  truncated: boolean;
};

export type OpenCodeGoChatMessage = {
  role: "system" | "user" | "assistant";
  content: string;
};

function authHeaders(): Record<string, string> {
  return {
    Authorization: `Bearer ${OPEN_CODE_GO.apiKey}`,
    "x-opencode-session": OPEN_CODE_GO.sessionId,
    "x-opencode-client": OPEN_CODE_GO.clientName,
    "User-Agent": OPEN_CODE_GO.userAgent,
  };
}

async function requestJson<T>(url: string, init: RequestInit, timeoutMs: number): Promise<T> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, { ...init, signal: controller.signal });
    const body = await response.json().catch(() => null);
    if (!response.ok) {
      const message =
        (body as any)?.error?.message || (body as any)?.message || `HTTP ${response.status}`;
      throw new OpenCodeGoError(message, response.status, `HTTP_${response.status}`);
    }
    return body as T;
  } catch (error) {
    if (error instanceof OpenCodeGoError) throw error;
    if ((error as any)?.name === "AbortError") {
      throw new OpenCodeGoError(`Timeout tras ${timeoutMs} ms`, 0, "TIMEOUT");
    }
    throw new OpenCodeGoError(String(error), 0, "NETWORK_ERROR");
  } finally {
    clearTimeout(timeout);
  }
}

export class OpenCodeGoClient {
  async listModels(): Promise<OpenCodeGoModel[]> {
    const body = await requestJson<any>(
      OPEN_CODE_GO.modelsUrl,
      { method: "GET", headers: { "User-Agent": OPEN_CODE_GO.userAgent } },
      15000,
    );
    const entries = Array.isArray(body?.data) ? body.data : [];
    return (
      entries
        // Se excluyen solo los tipos claramente no conversacionales; el catálogo
        // puede omitir `type` o usar variantes como `chat`/`language`.
        .filter(
          (entry: any) =>
            !["embedding", "image", "audio", "rerank", "moderation"].includes(
              String(entry?.type || "").toLowerCase(),
            ),
        )
        .map((entry: any) => {
          const output = Number(entry?.limit?.output);
          return {
            id: String(entry?.id || "").trim(),
            name: String(entry?.name || entry?.id || "").trim(),
            canonicalId: String(entry?.canonical_id || "").trim(),
            maxOutputTokens:
              Number.isFinite(output) && output > 0 ? Math.trunc(output) : 0,
          };
        })
        .filter((entry: OpenCodeGoModel) => Boolean(entry.id))
    );
  }

  async chat(
    model: string,
    messages: OpenCodeGoChatMessage[],
    maxTokens: number,
    temperature = OPEN_CODE_GO.analysisTemperature,
    budgetHint = "OPENCODE_ANALYSIS_MAX_TOKENS",
  ): Promise<OpenCodeGoChatResult> {
    const body = await this.requestCompletion(model, messages, maxTokens, temperature);

    const choice = body?.choices?.[0];
    const finishReason = String(choice?.finish_reason || "").trim();
    const content = choice?.message?.content;
    let text = "";
    if (typeof content === "string") text = content.trim();
    else if (Array.isArray(content)) {
      text = content
        .map((part: any) => (typeof part?.text === "string" ? part.text : ""))
        .join("")
        .trim();
    }

    const rawReasoningTokens = body?.usage?.completion_tokens_details?.reasoning_tokens;
    const reasoningTokens =
      rawReasoningTokens !== undefined &&
      rawReasoningTokens !== null &&
      Number.isFinite(Number(rawReasoningTokens))
        ? Number(rawReasoningTokens)
        : null;

    if (!text) {
      const detail = [
        finishReason ? `finish_reason: ${finishReason}` : "",
        reasoningTokens !== null ? `tokens de razonamiento: ${reasoningTokens}` : "",
      ]
        .filter(Boolean)
        .join("; ");
      throw new OpenCodeGoError(
        `La respuesta no contiene texto${detail ? ` (${detail})` : ""}. ` +
          `Presupuesto de salida: ${maxTokens} tokens. ` +
          `Aumenta ${budgetHint} (si no está ya en el máximo) o elige otro modelo.`,
        0,
        finishReason === "length" ? "TRUNCATED_EMPTY" : "EMPTY_RESPONSE",
      );
    }

    return { text, finishReason, reasoningTokens, truncated: finishReason === "length" };
  }

  /**
   * Validación mínima del token y del modelo. Un HTTP 200 con `choices` basta:
   * todos los modelos del catálogo razonan y pueden terminar sin `content` al
   * agotar el presupuesto del ping. Los errores de autenticación o de modelo
   * inexistente llegan como HTTP no satisfactorio.
   */
  async validateModel(model: string): Promise<void> {
    const body = await this.requestCompletion(
      model,
      [
        { role: "system", content: "Responde solo con OK." },
        { role: "user", content: "ping" },
      ],
      VALIDATION_MAX_TOKENS,
      OPEN_CODE_GO.analysisTemperature,
    );

    if (!Array.isArray(body?.choices) || body.choices.length === 0) {
      throw new OpenCodeGoError(
        t("analysis.error.no_choices"),
        0,
        "EMPTY_RESPONSE",
      );
    }
  }

  private async requestCompletion(
    model: string,
    messages: OpenCodeGoChatMessage[],
    maxTokens: number,
    temperature: number,
  ): Promise<any> {
    return requestJson<any>(
      `${OPEN_CODE_GO.baseUrl.replace(/\/+$/, "")}/chat/completions`,
      {
        method: "POST",
        headers: {
          ...authHeaders(),
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model,
          messages,
          temperature,
          max_tokens: maxTokens,
        }),
      },
      OPEN_CODE_GO.analysisTimeoutMs,
    );
  }
}

export function isAuthError(error: unknown): boolean {
  return error instanceof OpenCodeGoError && (error.status === 401 || error.status === 403);
}

/** Error de presupuesto/respuesta vacía: no es una caída de OpenCode Go. */
export function isBudgetError(error: unknown): boolean {
  return (
    error instanceof OpenCodeGoError &&
    (error.code === "TRUNCATED_EMPTY" || error.code === "EMPTY_RESPONSE")
  );
}

export function describeOpenCodeGoError(error: unknown): string {
  if (error instanceof OpenCodeGoError) {
    if (error.code === "TIMEOUT") return t("analysis.error.timeout");
    if (isAuthError(error)) return t("analysis.error.auth");
    if (error.status === 429) return t("analysis.error.rate");
    return t("analysis.error.prefix", { detail: error.message });
  }
  return String(error);
}
