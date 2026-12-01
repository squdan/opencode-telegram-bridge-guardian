/*
 * Aviso del informe de solicitudes de permiso.
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import { t } from "../../../shared/i18n/index";
import { escapeHtml, joinCard } from "../render";

export type PermissionReportNoticeModel = {
  path: string;
  total: number;
  counts: {
    autoApproved: number;
    manualApproved: number;
    manualRejected: number;
    blocked: number;
    denied: number;
    failed: number;
    alreadySettled: number;
  };
};

export function buildPermissionReportNotice(
  model: PermissionReportNoticeModel,
): { text: string } {
  const lines = [
    t("report.title"),
    t("report.path", { path: `<code>${escapeHtml(model.path)}</code>` }),
    t("report.counts", {
      total: model.total,
      auto: model.counts.autoApproved,
      manual: model.counts.manualApproved,
      rejected: model.counts.manualRejected,
      blocked: model.counts.blocked + model.counts.denied + model.counts.failed,
      settled: model.counts.alreadySettled,
    }),
    t("report.hint"),
  ];
  return { text: joinCard(lines) };
}
