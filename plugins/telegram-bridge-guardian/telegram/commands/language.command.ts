/*
 * Comando /language: cambia el idioma del bot.
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import { BaseTelegramCommand, type TelegramCommandContext } from "../../telegram/command-handler";
import {
  applyTelegramLanguage,
  getLocale,
  getLocaleSource,
  setLocale,
  setLocaleAuto,
  t,
} from "../../shared/i18n/index";
import { actionData } from "../../telegram/presentation/actions";

const STORAGE_KEY = "telegram.locale";

async function persistLocale(context: TelegramCommandContext, locale: "es" | "en"): Promise<void> {
  setLocale(locale, true);
  try {
    await context.services.ctx.storage?.set?.(STORAGE_KEY, locale);
  } catch (error) {
    context.services.logger.warn("No se pudo persistir el idioma elegido:", error);
  }
}

export class LanguageCommand extends BaseTelegramCommand {
  readonly names = ["/language", "/lang", "/idioma"] as const;
  get description(): string {
    return t("cmd.language");
  }

  async execute(context: TelegramCommandContext): Promise<void> {
    const requested = context.args.trim().toLowerCase().split(/\s+/)[0];
    if (requested === "auto" || requested === "automático" || requested === "automatico") {
      if (getLocaleSource() === "env") {
        await this.reply(context, t("language.env_forced"));
        return;
      }
      setLocaleAuto(getLocale());
      try {
        await context.services.ctx.storage?.set?.("telegram.locale", "");
        const stored = await context.services.ctx.storage?.get?.("telegram.languageCode");
        if (stored) applyTelegramLanguage(String(stored));
      } catch (error) {
        context.services.logger.warn("No se pudo activar la detección automática:", error);
      }
      await this.reply(context, t("language.auto_set", { locale: getLocale() }));
      return;
    }
    if (requested === "es" || requested === "español" || requested === "castellano") {
      await persistLocale(context, "es");
      await this.reply(context, t("language.set", { locale: "es" }));
      return;
    }
    if (requested === "en" || requested === "english" || requested === "inglés") {
      await persistLocale(context, "en");
      await this.reply(context, t("language.set", { locale: "en" }));
      return;
    }
    if (requested) {
      await this.reply(context, t("language.usage"));
      return;
    }
    await this.reply(
      context,
      `${t("language.title")}\n${t("language.current", { locale: getLocale() })}\n${t("language.usage")}`,
      {
        inline_keyboard: [
          [
            { text: t("language.button.es"), callback_data: actionData.language("es") },
            { text: t("language.button.en"), callback_data: actionData.language("en") },
          ],
        ],
      },
    );
  }
}
