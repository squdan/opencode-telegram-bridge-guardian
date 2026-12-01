/*
 * Comandos de red.
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import type { CommandSpec } from "../../registry/types";
import { flagSet, nonOptionWords, optionText } from "../util";

function transferSpec(id: string, summary: string): CommandSpec {
  return {
    id,
    summary,
    baseCapabilities: ["net.outbound"],
    handler: (ctx) => {
      const output =
        optionText(ctx.args, ["-o", "--output", "--output-document"]) ||
        optionText(ctx.args, ["-P", "--directory-prefix"]);
      if (output) ctx.inspectPath(output, "write", `${id} escribe la descarga`);

      const upload = optionText(ctx.args, ["-T", "--upload-file"]);
      if (upload) ctx.inspectPath(upload, "read", `${id} sube un archivo`);

      for (const name of ["-d", "--data", "--data-binary", "--data-raw", "--json"]) {
        const data = optionText(ctx.args, [name]);
        if (data?.startsWith("@")) ctx.inspectPath(data.slice(1), "read", `${id} lee datos de un archivo`);
      }

      const config = optionText(ctx.args, ["-K", "--config"]);
      if (config) ctx.inspectPath(config, "read", `${id} lee su configuración`);

      if (id === "wget" && flagSet(ctx.args).has("-O")) {
        ctx.add("fs.write", "medio", "wget escribe la descarga en el directorio actual");
      }
      ctx.objective("network", `Transferir contenido por red con ${id}`);
    },
  };
}

const sshSpec: CommandSpec = {
  id: "ssh",
  summary: "Conexión remota",
  baseCapabilities: ["net.outbound", "proc.exec"],
  handler: (ctx) => {
    ctx.add("net.outbound", "medio", "abre una conexión SSH");
    const target = nonOptionWords(ctx.args, [
      "-p",
      "-i",
      "-o",
      "-l",
      "-L",
      "-R",
      "-D",
      "-J",
      "-F",
      "-E",
      "-b",
      "-c",
      "-m",
    ])[0];
    const rest = ctx.args.slice(target ? ctx.args.indexOf(target) + 1 : 0);
    if (rest.length) {
      ctx.add("proc.exec", "alto", "ejecuta un comando en el host remoto");
      ctx.analyzeText(rest.map((word) => word.text).join(" "));
    } else {
      ctx.add("proc.exec", "alto", "abre un shell remoto");
    }
  },
};

const remoteCopySpec = (id: string, summary: string): CommandSpec => ({
  id,
  summary,
  baseCapabilities: ["net.outbound", "proc.exec"],
  handler: (ctx) => {
    const words = nonOptionWords(ctx.args, [
      "-P",
      "-i",
      "-o",
      "-r",
      "-e",
      "-c",
      "--rsh",
      "--exclude",
      "--include",
    ]);
    for (const word of words) {
      if (/^[^/@\s]+@[^:\s]+:/.test(word.text) || word.text.includes("::")) {
        ctx.add("net.outbound", "alto", `transfiere datos a un destino remoto (${word.text})`, {
          target: word.text,
          targetKind: "url",
        });
        continue;
      }
      if (word.text.startsWith("/") || word.text.startsWith("./") || word.text.startsWith("../")) {
        ctx.inspectPath(word.text, "read", `${id} lee un archivo`);
      }
    }
    ctx.objective("network", `Copiar archivos por red con ${id}`);
  },
});

export const networkSpecs: CommandSpec[] = [
  transferSpec("curl", "Cliente HTTP"),
  transferSpec("wget", "Descargador HTTP"),
  sshSpec,
  remoteCopySpec("scp", "Copia remota"),
  remoteCopySpec("rsync", "Sincronización remota"),
  {
    id: "nc",
    summary: "Conexión de red arbitraria",
    aliases: ["ncat", "socat", "telnet"],
    baseCapabilities: ["net.outbound", "proc.exec"],
    baseRisk: "alto",
    handler: (ctx) => {
      ctx.deny("abre conexiones de red arbitrarias o shells remotas");
    },
  },
  {
    id: "ftp",
    summary: "Cliente FTP",
    aliases: ["sftp"],
    baseCapabilities: ["net.outbound"],
  },
  {
    id: "nmap",
    summary: "Escanea la red",
    aliases: ["masscan", "zmap"],
    baseCapabilities: ["net.scan"],
    baseRisk: "alto",
    handler: () => undefined,
  },
];
