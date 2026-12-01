/*
 * Error tipado de la Bot API de Telegram.
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

/**
 * Error tipado de la Bot API. Conserva el código HTTP para poder distinguir un
 * conflicto de long polling (409) de un fallo de red o de un 429. No incluye el
 * token ni el payload: solo el método y la descripción devuelta por Telegram.
 */
export class TelegramApiError extends Error {
  readonly method: string;
  readonly status: number;
  readonly description: string;
  readonly errorCode: number;
  readonly retryAfter: number | null;

  constructor(
    method: string,
    status: number,
    description: string,
    errorCode: number,
    retryAfter: number | null,
  ) {
    super(`Telegram ${method}: ${description} (HTTP ${status})`);
    this.name = "TelegramApiError";
    this.method = method;
    this.status = status;
    this.description = description;
    this.errorCode = errorCode;
    this.retryAfter = retryAfter;
  }
}

export function isTelegramConflict(error: unknown): boolean {
  return error instanceof TelegramApiError
    ? error.status === 409 || error.errorCode === 409
    : /(?:conflict|terminated by other getupdates|409)/i.test(String(error));
}
