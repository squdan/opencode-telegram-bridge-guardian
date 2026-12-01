/*
 * Implementación de notificaciones para Telegram.
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * Reutiliza las tarjetas existentes y las envuelve en el contrato neutro. El
 * dominio nunca importa este módulo ni las tarjetas.
 */
import type { OutboundMessage } from "../../contracts/channel";
import type { NotificationPort } from "../../opencode/ports/notifications";
import {
  buildAutoApprovedCard,
  buildPermissionCard,
  buildPermissionCommand,
  buildPermissionDecisionCard,
  buildPermissionDetails,
  buildPermissionLlmAnalysis,
  buildPermissionLocalAnalysis,
  permissionKeyboard,
} from "../presentation/cards/permission";
import { formatDuration } from "../../shared/time";
import { t } from "../../shared/i18n/index";
import { oneLine } from "../../shared/presentation-text";
import { actionData } from "../presentation/actions";
import { riskIcon, riskLabel, riskTone } from "../presentation/render";
import {
  buildRunCloseCard,
  buildRunStartedCard,
  buildRunTerminalCard,
} from "../presentation/cards/run";
import { buildPermissionReportNotice } from "../presentation/cards/report";
import type { TelegramReplyMarkup } from "../types";

type TelegramCard = { text: string; replyMarkup?: TelegramReplyMarkup };

function asMessage(card: TelegramCard): OutboundMessage {
  return {
    text: card.text,
    format: "html",
    ...(card.replyMarkup
      ? { channelData: { replyMarkup: card.replyMarkup } }
      : {}),
  };
}

export function createTelegramNotificationPort(): NotificationPort {
  return {
    permissionCard(pending, context, options) {
      return asMessage(buildPermissionCard(pending, context, options));
    },
    permissionDetails(pending, context, options) {
      return asMessage(buildPermissionDetails(pending, context, options));
    },
    permissionCommand(pending, index, context, options = {}) {
      const card = buildPermissionCommand(pending, index, context, options);
      return card ? asMessage(card) : null;
    },
    permissionLocal(pending, index, context) {
      const card = buildPermissionLocalAnalysis(pending, index, context);
      return card ? asMessage(card) : null;
    },
    permissionLlm(pending, index, context) {
      const card = buildPermissionLlmAnalysis(pending, index, context);
      return card ? asMessage(card) : null;
    },
    permissionDecision(
      pending,
      decision,
      ok,
      context,
      durationMs,
      detailIDs,
      options = {},
    ) {
      return asMessage(
        buildPermissionDecisionCard(
          pending,
          decision,
          ok,
          context,
          durationMs,
          detailIDs,
          options,
        ),
      );
    },
    autoApproved(pending, context, options) {
      return asMessage(buildAutoApprovedCard(pending, context, options));
    },
    permissionKeyboard(token, alwaysSafe, hasAdvisory = false, canAnalyze = false) {
      return permissionKeyboard(token, {
        alwaysSafe,
        canAnalyze,
        interactive: true,
        hasAdvisory,
      });
    },
    permissionInbox(pendings, options) {
      const shown = pendings.slice(0, 5);
      const totalRequests = pendings.reduce((total, item) => total + item.requestIDs.length, 0);
      const lines = [t("permission.inbox_title", { count: totalRequests }), ""];
      const rows: Array<Array<{ text: string; callback_data: string }>> = [];
      shown.forEach((pending, index) => {
        const first = pending.details[0];
        const tone = riskTone(first?.recommendation.risk);
        const risk = `${riskIcon(tone)} ${riskLabel(tone)}`;
        const action = first?.action || t("permission.action");
        const preview = oneLine(first?.intent || t("permission.intent.tests"), 90);
        const age = formatDuration(Math.max(0, Date.now() - pending.createdAt));
        lines.push(
          t("permission.inbox_item", {
            index: index + 1,
            risk,
            action,
            project: options.project,
            preview,
            age,
          }),
        );
        const row: Array<{ text: string; callback_data: string }> = [];
        if (options.interactive && !pending.uncertain) {
          row.push({
            text: `${t("permission.decision.once")} ${index + 1}`,
            callback_data: actionData.permission(pending.token, "once"),
          });
          row.push({
            text: `${t("permission.decision.reject")} ${index + 1}`,
            callback_data: actionData.permission(pending.token, "reject"),
          });
        }
        row.push({
          text: `${t("common.button.details")} ${index + 1}`,
          callback_data: actionData.permissionDetails(pending.token),
        });
        rows.push(row);
      });
      if (pendings.length > shown.length) {
        lines.push(t("common.and_more", { count: pendings.length - shown.length }));
      }
      return {
        text: lines.join("\n"),
        format: "html",
        channelData: rows.length ? { replyMarkup: { inline_keyboard: rows } } : undefined,
      };
    },
    runStarted(model) {
      return asMessage(buildRunStartedCard(model));
    },
    runClose(model) {
      return asMessage(buildRunCloseCard(model));
    },
    runTerminal(model) {
      return asMessage(buildRunTerminalCard(model));
    },
    permissionReportNotice(model) {
      return {
        text: buildPermissionReportNotice(model).text,
        format: "html",
      };
    },
  };
}
