/*
 * Comandos nativos de Android y Termux.
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * Android declara su propia plataforma. ADB es una herramienta de desarrollo
 * que puede ejecutarse desde un host, pero controla un dispositivo Android; por
 * eso conserva `android.control` y no se mezcla con comandos de escritorio.
 */
import type { CommandSpec } from "../../registry/types";
import { ANDROID_PLATFORMS } from "../../paths/platform-groups";
import { first } from "../core/factories";

const ANDROID = ANDROID_PLATFORMS;

const androidPm: CommandSpec = {
  id: "pm",
  summary: "Gestor de paquetes de Android",
  platforms: ANDROID,
  handler: (ctx) => {
    const sub = first(ctx);
    if (["list", "path", "dump", "resolve-activity"].includes(sub)) {
      ctx.add("pkg.read", "bajo", `consulta paquetes de Android (pm ${sub})`);
      return;
    }
    if (["install", "install-existing", "install-multiple"].includes(sub)) {
      ctx.add("pkg.install", "medio", "instala paquetes de Android");
      return;
    }
    if (["uninstall", "clear", "disable-user"].includes(sub)) {
      ctx.add("pkg.remove", "alto", `desinstala o desactiva paquetes (pm ${sub})`);
      return;
    }
    ctx.add("android.control", "alto", `controla paquetes de Android (pm ${sub || "?"})`);
  },
};

const androidAm: CommandSpec = {
  id: "am",
  summary: "Activity manager de Android",
  platforms: ANDROID,
  handler: (ctx) => {
    const sub = first(ctx);
    if (["start", "startservice", "broadcast", "instrument"].includes(sub)) {
      ctx.add("android.control", "alto", `inicia componentes de Android (am ${sub})`);
      ctx.add("proc.exec", "medio", "inicia una aplicación o servicio");
      return;
    }
    ctx.add("system.info", "bajo", `consulta actividades de Android (am ${sub || "?"})`);
  },
};

const androidSettings: CommandSpec = {
  id: "settings",
  summary: "Ajustes del sistema Android",
  platforms: ANDROID,
  handler: (ctx) => {
    const sub = first(ctx);
    if (["get", "list"].includes(sub)) {
      ctx.add("system.info", "bajo", `consulta ajustes de Android (settings ${sub})`);
      return;
    }
    ctx.add("android.control", "alto", `modifica ajustes de Android (settings ${sub || "put"})`);
    ctx.add("system.config", "alto", "modifica la configuración del dispositivo");
  },
};

const androidContent: CommandSpec = {
  id: "content",
  summary: "Proveedor de contenido Android",
  platforms: ANDROID,
  handler: (ctx) => {
    const sub = first(ctx);
    if (["query", "read"].includes(sub)) {
      ctx.add("system.info", "bajo", "consulta contenido de Android");
      return;
    }
    ctx.add("android.control", "alto", `modifica contenido de Android (content ${sub || "?"})`);
    ctx.add("fs.write", "medio", "modifica datos de una aplicación");
  },
};

const androidGetprop: CommandSpec = {
  id: "getprop",
  summary: "Lee propiedades de Android",
  platforms: ANDROID,
  baseCapabilities: ["system.info"],
};

const androidSetprop: CommandSpec = {
  id: "setprop",
  summary: "Escribe propiedades de Android",
  platforms: ANDROID,
  handler: (ctx) => {
    ctx.add("android.control", "alto", "modifica propiedades del sistema Android");
    ctx.add("system.config", "alto", "modifica la configuración del dispositivo");
  },
};

const androidSvc: CommandSpec = {
  id: "svc",
  summary: "Controla radios de Android",
  platforms: ANDROID,
  handler: (ctx) => {
    ctx.add("android.control", "alto", "activa o desactiva radios de Android");
  },
};

const androidDumpsys: CommandSpec = {
  id: "dumpsys",
  summary: "Volcado de servicios Android",
  platforms: ANDROID,
  aliases: ["logcat"],
  baseCapabilities: ["system.info"],
};

const androidInput: CommandSpec = {
  id: "input",
  summary: "Inyecta eventos en Android",
  platforms: ANDROID,
  handler: (ctx) => {
    ctx.add("android.control", "alto", "inyecta eventos de entrada en Android");
  },
};

const androidAdb: CommandSpec = {
  id: "adb",
  summary: "Android Debug Bridge",
  aliases: ["fastboot"],
  baseCapabilities: ["proc.exec"],
  handler: (ctx) => {
    const sub = first(ctx);
    if (["devices", "version", "get-state", "get-serialno"].includes(sub)) {
      ctx.add("system.info", "bajo", `consulta dispositivos Android (adb ${sub})`);
      return;
    }
    if (["install", "install-multiple"].includes(sub)) {
      ctx.add("pkg.install", "medio", "instala paquetes por ADB");
    }
    if (["uninstall"].includes(sub)) {
      ctx.add("pkg.remove", "alto", "desinstala paquetes por ADB");
    }
    if (["shell", "exec-out", "exec-in", "push", "pull", "reboot", "root"].includes(sub)) {
      ctx.add("android.control", "alto", `controla un dispositivo Android (adb ${sub})`);
    }
  },
};

export const androidCommands: CommandSpec[] = [
  androidPm,
  androidAm,
  androidSettings,
  androidContent,
  androidGetprop,
  androidSetprop,
  androidSvc,
  androidDumpsys,
  androidInput,
  androidAdb,
  {
    id: "termux-clipboard-get",
    summary: "Lee el portapapeles de Termux",
    platforms: ANDROID,
    baseCapabilities: ["clipboard.read"],
  },
  {
    id: "termux-clipboard-set",
    summary: "Escribe el portapapeles de Termux",
    platforms: ANDROID,
    baseCapabilities: ["clipboard.write"],
  },
  {
    id: "termux-open",
    summary: "Abre recursos desde Termux",
    platforms: ANDROID,
    aliases: [
      "termux-open-url",
      "termux-notification",
      "termux-toast",
      "termux-sms-send",
      "termux-location",
      "termux-camera-photo",
      "termux-wifi-connectioninfo",
    ],
    baseCapabilities: ["android.control"],
  },
];
