/*
 * Callbacks del panel de seguimiento.
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import type { PluginServices } from "../../kernel/plugin-services";
import { t } from "../../shared/i18n/index";
import { actionData } from "../presentation/actions";

export async function handleDashboardCallback(
  services: PluginServices,
  callback: { id: string; data?: string },
): Promise<void> {
  const data = String(callback.data || "");
  const auto = data.match(/^dash:auto(?::(.+))?$/);
  if (auto) {
    await services.dashboard.sendRequestAudit(auto[1]! || undefined, callback.id);
    return;
  }
  const auditDetail = data.match(/^aad:([a-f0-9]{16})$/);
  if (auditDetail) {
    await services.dashboard.sendAutoApprovalDetail(auditDetail[1]!, callback.id);
    return;
  }
  const interrupt = data.match(/^sessint:(.+)$/);
  if (interrupt) {
    await services.telegramClient.answerCallback(callback.id, t("status.interrupt_confirm", {
      id: interrupt[1]!,
    }));
    await services.telegramClient.sendMessage(
      t("status.interrupt_confirm", { id: interrupt[1]! }),
      {
        inline_keyboard: [
          [
            {
              text: t("status.interrupt_yes"),
              callback_data: actionData.sessionInterrupt(interrupt[1]!, true),
            },
            {
              text: t("status.interrupt_no"),
              callback_data: actionData.dashboardDetails(interrupt[1]!),
            },
          ],
        ],
      },
      { parseMode: "HTML" },
    );
    return;
  }
  const interruptConfirm = data.match(/^sessintok:(.+)$/);
  if (interruptConfirm) {
    const sessionID = interruptConfirm[1]!;
    if (services.getActiveSessionID() !== sessionID) {
      await services.telegramClient.answerCallback(callback.id, t("interrupt.no_session"));
      return;
    }
    try {
      const result = await services.ctx.session.interrupt({ sessionID, resume: false });
      if (result?.interrupted === true) {
        const state = services.sessionStatesByID.get(sessionID);
        if (state) {
          services.eventSupport.clearStartNoticeTimer(state);
          state.running = false;
          state.executing = false;
          state.status = "idle";
          state.lastOutcome = "interrupted";
        }
        await services.telegramClient.answerCallback(callback.id, t("interrupt.confirmed", { id: sessionID }));
        await services.telegramClient.sendMessage(t("interrupt.confirmed", { id: sessionID }), undefined, {
          parseMode: "HTML",
        });
      } else if (result?.interrupted === false) {
        await services.telegramClient.answerCallback(callback.id, t("interrupt.none", { id: sessionID }));
      } else {
        await services.telegramClient.answerCallback(callback.id, t("interrupt.unconfirmed", { id: sessionID }));
      }
    } catch (error) {
      await services.telegramClient.answerCallback(
        callback.id,
        t("interrupt.failed", { id: sessionID, error: String(error) }),
      );
    }
    return;
  }
  const details = data.match(/^dash:details(?::(.+))?$/);
  if (details) {
    await services.dashboard.sendDetails(details[1]! || undefined, callback.id);
    return;
  }
  if (data === "dash:pending") {
    await services.permissionManager.sendInbox(callback.id);
    return;
  }
  if (data === "dash:refresh") {
    await services.telegramClient.answerCallback(callback.id, t("callback.refreshed"));
    await services.dashboard.refresh(true);
    return;
  }
  await services.telegramClient.answerCallback(callback.id, t("callback.unknown"));
}
