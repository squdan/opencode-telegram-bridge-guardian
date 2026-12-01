/*
 * Extracción de identificadores desde payloads de eventos de OpenCode.
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * Los payloads son datos externos: se tratan como `unknown` y se leen con
 * `asObject`/`firstString`, nunca con acceso directo sin comprobar.
 */
import { asObject, firstString } from "../shared/text";

export function extractSessionID(event: unknown, data: unknown): string {
  const payload = asObject(data);
  const rawEvent = asObject(event);
  const form = asObject(payload.form);
  const permission = asObject(payload.permission);
  const session = asObject(payload.session);
  const metadata = asObject(rawEvent.metadata);
  const location = asObject(rawEvent.location);
  return firstString(
    payload.sessionID,
    payload.sessionId,
    session.id,
    form.sessionID,
    form.sessionId,
    asObject(form.session).id,
    permission.sessionID,
    permission.sessionId,
    metadata.sessionID,
    metadata.sessionId,
    location.sessionID,
  );
}

export function extractRequestID(data: unknown): string {
  const payload = asObject(data);
  const permission = asObject(payload.permission);
  // No usamos event.id: es el ID del evento del bus, no el del permiso.
  return firstString(
    payload.requestID,
    payload.permissionID,
    payload.permissionId,
    permission.requestID,
    permission.id,
    payload.id,
    payload.uuid,
  );
}

/**
 * Extrae el mensaje de usuario de una entrada de inbox. El evento
 * session.inbox.enqueued incluye item.payload.text para mensajes de usuario.
 */
export function extractInboxUserMessage(
  data: unknown,
): { inboxID: string; text: string } | null {
  const payload = asObject(data);
  const item = asObject(payload.item);
  if (firstString(item.type).toLowerCase() !== "user") return null;
  const itemPayload = asObject(item.payload);
  const text = firstString(itemPayload.text, item.text);
  if (!text) return null;
  const inboxID = firstString(payload.inboxID, payload.id, item.id);
  return { inboxID, text };
}
