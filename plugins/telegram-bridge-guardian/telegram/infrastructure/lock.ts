/*
 * Lock de instancia única para long polling.
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import { createHash } from "node:crypto";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { CONFIG, TELEGRAM_BOT_TOKEN } from "../../shared/config";
import type { LockFileContent } from "../types";
import type { PluginServices } from "../../kernel/plugin-services";

export function isUsablePrivateDirectory(directory: string): boolean {
  try {
    const stat = fs.lstatSync(directory);
    if (!stat.isDirectory() || stat.isSymbolicLink()) return false;
    if (process.platform !== "win32") {
      const uid = typeof process.getuid === "function" ? process.getuid() : null;
      if (uid !== null && stat.uid !== uid) return false;
      if (stat.mode & 0o077) return false;
    }
    return true;
  } catch {
    return false;
  }
}

export function createPollingLock(services: PluginServices) {
  function telegramTokenHash(): string {
    return createHash("sha256").update(TELEGRAM_BOT_TOKEN).digest("hex").slice(0, 16);
  }

  function lockDirectory(): string {
    const stateHome = (process.env.XDG_STATE_HOME || "").trim();
    const base = stateHome
      ? path.join(stateHome, "opencode")
      : path.join(os.homedir(), ".local", "state", "opencode");
    return path.join(base, "opencode-telegram-bridge");
  }

  function fallbackLockDirectory(): string {
    const uid = typeof process.getuid === "function" ? process.getuid() : "user";
    return path.join(os.tmpdir(), `opencode-telegram-bridge-${uid}`);
  }

  /**
   * Directorio privado del usuario. El antiguo directorio compartido en
   * os.tmpdir() permitía a otro usuario local precrear el directorio o plantar
   * enlaces. Se intenta primero el estado del usuario y se cae a un directorio
   * por UID si no está disponible.
   */
  function ensureLockDirectory(): string | null {
    for (const directory of [lockDirectory(), fallbackLockDirectory()]) {
      try {
        fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
        try {
          fs.chmodSync(directory, 0o700);
        } catch {
          /* best effort en sistemas sin permisos POSIX */
        }
        if (isUsablePrivateDirectory(directory)) return directory;
      } catch {
        /* se prueba el siguiente candidato */
      }
    }
    return null;
  }

  function pollingLockPath(directory: string, tokenHash: string): string {
    return path.join(directory, `${tokenHash}.lock`);
  }

  function isRegularOwnedFile(filePath: string): boolean {
    try {
      const stat = fs.lstatSync(filePath);
      if (!stat.isFile() || stat.isSymbolicLink()) return false;
      if (process.platform !== "win32") {
        if (stat.mode & 0o077) return false;
        const uid = typeof process.getuid === "function" ? process.getuid() : null;
        if (uid !== null && stat.uid !== uid) return false;
      }
      return true;
    } catch {
      return false;
    }
  }

  function readLockFile(filePath: string): LockFileContent | null {
    if (!isRegularOwnedFile(filePath)) return null;
    try {
      const parsed = JSON.parse(fs.readFileSync(filePath, "utf8"));
      if (!parsed || typeof parsed !== "object") return null;
      return parsed as LockFileContent;
    } catch {
      return null;
    }
  }

  /**
   * `process.kill(pid, 0)` no envía ninguna señal: solo comprueba si el PID
   * existe. EPERM también significa que el proceso existe, pero pertenece a
   * otro usuario.
   */
  function isProcessAlive(pid: number): boolean {
    if (!Number.isInteger(pid) || pid <= 0) return false;
    try {
      process.kill(pid, 0);
      return true;
    } catch (error: any) {
      return error?.code === "EPERM";
    }
  }

  function acquire(): { acquired: boolean; reason: string } {
    if (!CONFIG.SINGLE_INSTANCE_LOCK) {
      return { acquired: true, reason: "lock deshabilitado por configuración" };
    }

    const tokenHash = telegramTokenHash();
    if (services.inProcessPollingOwnerKeys.has(tokenHash)) {
      return { acquired: false, reason: "otra instancia del mismo proceso" };
    }

    const directory = ensureLockDirectory();
    if (!directory) {
      services.logger.warn(
        "[telegram-notify] No se pudo crear un directorio privado para el lock; se continúa con la protección 409.",
      );
      return { acquired: true, reason: "directorio de lock no disponible" };
    }
    const lockPath = pollingLockPath(directory, tokenHash);

    for (let attempt = 0; attempt < 2; attempt++) {
      let fd: number | null = null;
      try {
        fd = fs.openSync(lockPath, "wx", 0o600);
        const content: LockFileContent = {
          pid: process.pid,
          hostname: os.hostname(),
          tokenHash,
          startedAt: new Date().toISOString(),
        };
        fs.writeFileSync(fd, JSON.stringify(content));
        fs.closeSync(fd);
        fd = null;

        const heartbeat = setInterval(() => {
          try {
            // No se sigue un enlace simbólico ni se toca un fichero ajeno.
            if (!isRegularOwnedFile(lockPath)) return;
            const now = new Date();
            fs.utimesSync(lockPath, now, now);
          } catch {
            // Si el fichero desaparece, el siguiente ciclo de polling volverá
            // a evaluar el lock. No se recrea a ciegas para no pisar a otro.
          }
        }, CONFIG.LOCK_HEARTBEAT_MS);
        if (typeof (heartbeat as any).unref === "function") {
          (heartbeat as any).unref();
        }

        services.ownedPollingLock = { path: lockPath, tokenHash, heartbeat };
        services.inProcessPollingOwnerKeys.add(tokenHash);
        return { acquired: true, reason: "lock adquirido" };
      } catch (error: any) {
        if (fd !== null) {
          try {
            fs.closeSync(fd);
          } catch {
            /* best effort */
          }
        }
        if (error?.code !== "EEXIST") {
          services.logger.warn(
            "[telegram-notify] No se pudo crear el lock de polling; se continúa con la protección 409:",
            error,
          );
          return { acquired: true, reason: "lock no disponible" };
        }

        // lstat, no stat: no se sigue un enlace simbólico plantado en el
        // directorio del lock.
        let mtimeMs = 0;
        let linkKind: "file" | "symlink" | "other" = "other";
        try {
          const stat = fs.lstatSync(lockPath);
          mtimeMs = stat.mtimeMs;
          linkKind = stat.isSymbolicLink() ? "symlink" : stat.isFile() ? "file" : "other";
        } catch {
          /* borrado entre lecturas */
        }

        if (linkKind !== "file") {
          // Un enlace o un tipo especial no es un lock legítimo. Si está en
          // nuestro directorio privado se puede retirar sin seguirlo.
          services.logger.warn(
            "[telegram-notify] El lock de polling no es un fichero regular; se descarta sin seguirlo.",
          );
          try {
            fs.unlinkSync(lockPath);
          } catch {
            /* otra instancia pudo reclamarlo */
          }
          continue;
        }

        const info = readLockFile(lockPath);
        const ageMs = mtimeMs > 0 ? Date.now() - mtimeMs : Number.POSITIVE_INFINITY;
        const sameHost = Boolean(info?.hostname && info.hostname === os.hostname());
        const ownerAlive = info ? !sameHost || isProcessAlive(info.pid) : false;
        // Un fichero recién creado puede estar aún sin contenido entre
        // openSync y writeFileSync: no se reclama durante unos segundos.
        const unreadableButFresh = !info && ageMs < 5000;
        const stale =
          (!info && !unreadableButFresh) ||
          ageMs > CONFIG.LOCK_STALE_MS ||
          (sameHost && !ownerAlive);

        if (!stale) {
          return {
            acquired: false,
            reason: `otra instancia activa (pid ${info?.pid ?? "desconocido"})`,
          };
        }

        services.logger.warn(
          `[telegram-notify] Lock de polling obsoleto (${info ? `pid ${info.pid}, ${Math.round(ageMs / 1000)} s` : "ilegible"}); se reclama.`,
        );
        try {
          if (isRegularOwnedFile(lockPath)) fs.unlinkSync(lockPath);
        } catch {
          /* otra instancia pudo reclamarlo */
        }
      }
    }

    return { acquired: false, reason: "no se pudo reclamar el lock" };
  }

  function release(): void {
    if (!services.ownedPollingLock) return;
    if (services.ownedPollingLock.heartbeat) clearInterval(services.ownedPollingLock.heartbeat);
    try {
      const info = readLockFile(services.ownedPollingLock.path);
      // Solo se borra si sigue siendo nuestro. Esto evita que un cleanup
      // tardío elimine el lock que ya reclamó otra instancia.
      if (
        isRegularOwnedFile(services.ownedPollingLock.path) &&
        (!info ||
          (info.pid === process.pid && info.tokenHash === services.ownedPollingLock.tokenHash))
      ) {
        fs.unlinkSync(services.ownedPollingLock.path);
      }
    } catch {
      // El fichero ya no existe o no se puede borrar: el heartbeat lo hará
      // obsoleto y otra instancia podrá reclamarlo.
    }
    services.inProcessPollingOwnerKeys.delete(services.ownedPollingLock.tokenHash);
    services.ownedPollingLock = null;
  }

  return { acquire, release };
}
