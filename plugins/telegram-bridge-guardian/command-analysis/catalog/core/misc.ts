/*
 * Utilidades varias: JSON, red de diagnóstico, logs y ejecución periódica.
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * Lo específico de Linux vive en `os/linux/`. Aquí solo quedan comandos
 * portables o POSIX con plataformas declaradas.
 */
import type { CommandSpec } from "../../registry/types";
import { POSIX_NATIVE_PLATFORMS } from "../../paths/platform-groups";
import { nonOptionWords } from "../util";

const POSIX = POSIX_NATIVE_PLATFORMS;

const jqSpec = (id: string): CommandSpec => ({
  id,
  summary: "Procesa JSON/YAML",
  baseCapabilities: ["fs.read"],
  handler: (ctx) => {
    for (const word of nonOptionWords(ctx.args).slice(1)) {
      ctx.inspectPath(word.text, "read", `${id} lee un archivo`);
    }
  },
});

export const miscSpecs: CommandSpec[] = [
  jqSpec("jq"),
  jqSpec("yq"),
  {
    id: "ping",
    summary: "Comprueba conectividad",
    aliases: ["ping6"],
    baseCapabilities: ["net.outbound"],
  },
  {
    id: "traceroute",
    summary: "Traza la ruta de red",
    platforms: POSIX,
    aliases: ["tracepath"],
    baseCapabilities: ["net.outbound"],
  },
  {
    id: "dig",
    summary: "Consulta DNS",
    platforms: POSIX,
    aliases: ["host"],
    baseCapabilities: ["net.outbound"],
  },
  {
    id: "nslookup",
    summary: "Consulta DNS",
    aliases: ["whois"],
    baseCapabilities: ["net.outbound"],
  },
  {
    id: "netstat",
    summary: "Muestra conexiones y puertos",
    baseCapabilities: ["fs.read"],
  },
  {
    id: "ifconfig",
    summary: "Configura interfaces de red (POSIX)",
    platforms: POSIX,
    aliases: ["route"],
    baseCapabilities: ["net.listen"],
    handler: (ctx) => {
      const sub = nonOptionWords(ctx.args)[0]?.text.toLowerCase() || "";
      if (!sub || ["-a", "list", "show"].includes(sub)) {
        ctx.add("fs.read", "bajo", "consulta la configuración de red");
        return;
      }
      ctx.add("system.config", "alto", "modifica la configuración de red");
      ctx.deny("modifica la configuración de red del sistema");
    },
  },
  {
    id: "watch",
    summary: "Ejecuta un comando periódicamente",
    platforms: POSIX,
    baseCapabilities: ["proc.exec"],
    handler: (ctx) => {
      const rest = nonOptionWords(ctx.args, ["-n", "--interval", "-d", "--differences"]);
      // `watch` recibe una línea de shell como un único argumento.
      if (rest.length) ctx.analyzeText(rest.map((word) => word.text).join(" "));
    },
  },
  {
    id: "bc",
    summary: "Calculadora",
    platforms: POSIX,
    baseCapabilities: ["fs.read"],
  },
  {
    id: "ssh-keygen",
    summary: "Gestiona claves SSH",
    baseCapabilities: ["fs.write"],
    handler: (ctx) => {
      const path = ctx.optionValue(["-f"]);
      if (path) ctx.inspectPath(path, "write", "ssh-keygen escribe una clave");
      ctx.add("fs.write", "medio", "puede crear o modificar claves SSH");
    },
  },
  {
    id: "openssl",
    summary: "Herramientas TLS/criptografía",
    baseCapabilities: ["fs.read"],
    handler: (ctx) => {
      const sub = nonOptionWords(ctx.args)[0]?.text.toLowerCase() || "";
      if (["s_client", "s_server"].includes(sub)) {
        ctx.add("net.outbound", "medio", "abre una conexión TLS");
      }
      if (["enc", "dgst", "rsa", "req", "x509", "pkcs12"].includes(sub)) {
        ctx.add("fs.read", "bajo", "procesa archivos y claves");
      }
    },
  },
];
