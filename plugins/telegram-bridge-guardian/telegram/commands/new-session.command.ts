/*
 * Comando /new y /nueva.
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import { t } from "../../shared/i18n/index";
import { hasCapability } from "../../opencode/capabilities";
import { BaseTelegramCommand, type TelegramCommandContext } from "../../telegram/command-handler";
import { asObject, firstString } from "../../shared/text";

/**
 * Cuándo se ejecuta:
 *  - /new o /nueva.
 *
 * Efectos:
 *  - Crea una sesión en OpenCode, la registra y la selecciona.
 */
export class NewSessionCommand extends BaseTelegramCommand {
  readonly names = ["/new", "/nueva"] as const;
  get description(): string {
    return t("cmd.new");
  }

  async execute(context: TelegramCommandContext): Promise<void> {
    const { services, args } = context;
    if (!hasCapability(services, "session.create")) {
      await this.reply(context, t("session.create_unavailable"));
      return;
    }

    try {
      const title =
        args ||
        t("session.new_title", {
          time: services.formatter.formatSessionDate(new Date().toISOString()),
        });
      const created = asObject(await services.ctx.session.create({ title }));
      const id = firstString(
        created?.id,
        created?.sessionID,
        created?.data?.id,
        created?.data?.sessionID,
      );
      if (!id)
        throw new Error("OpenCode creó la sesión, pero no devolvió un identificador verificable.");

      const createdAt = services.formatter.sessionCreatedAt(created) || new Date().toISOString();
      const createdTitle = firstString(created?.title, created?.data?.title, title);
      services.knownRootSessions.set(id, { sessionID: id, title: createdTitle, createdAt });
      services.confirmedRootSessionIDs.add(id);
      services.activeSessionID = id;

      const state = services.getOrCreateSessionState(id);
      services.sessionTree.applySessionInfo(state, created, {
        metadata: true,
        authoritativeParent: true,
      });
      state.infoFetchedAt = Date.now();
      state.title = createdTitle;
      if (!state.directory) state.directory = services.workspaceRoot;
      if (!state.projectLabel) state.projectLabel = services.projectName;
      if (!state.branchName)
        state.branchName = services.formatter.branchForDirectory(state.directory);

      await this.reply(
        context,
        t("session.created", {
          project: services.projectName,
          title: createdTitle,
          time: services.formatter.formatSessionDate(createdAt),
          id,
        }),
      );
      void Promise.resolve(services.dashboard?.refresh?.(true)).catch((error: unknown) => {
        services.logger.debug("No se pudo refrescar el panel tras crear sesión:", error);
      });
    } catch (error) {
      await this.reply(context, t("session.create_failed", { error: String(error) }));
    }
  }
}
