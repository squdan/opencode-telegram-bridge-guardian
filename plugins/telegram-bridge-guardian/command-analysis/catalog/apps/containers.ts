/*
 * Contenedores y proveedores cloud.
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import type { CommandSpec } from "../../registry/types";
import type { Word } from "../../syntax/ast";
import { nonOptionWords } from "../util";

function after(words: Word[], value: string): Word[] {
  const index = words.findIndex((word) => word.text === value);
  return index >= 0 ? words.slice(index + 1) : [];
}

const dockerSpec: CommandSpec = {
  id: "docker",
  summary: "Contenedores Docker",
  aliases: ["podman", "nerdctl"],
  baseCapabilities: [],
  handler: (ctx) => {
    const words = nonOptionWords(ctx.args, [
      "--context",
      "-H",
      "--host",
      "--config",
      "-c",
      "--log-level",
      "-l",
    ]);
    const sub = words[0]?.text.toLowerCase() || "";

    if (["ps", "images", "logs", "inspect", "version", "info", "stats", "diff", "port", "top", "history"].includes(sub)) {
      ctx.add("fs.read", "bajo", `consulta contenedores o imágenes (docker ${sub})`);
      return;
    }

    if (["push", "login"].includes(sub)) {
      if (sub === "push") {
        ctx.add("pkg.publish", "crítico", "publica una imagen en un registro remoto");
        ctx.deny("publica una imagen en un registro remoto");
      } else {
        ctx.add("net.outbound", "medio", "inicia sesión en un registro remoto");
      }
      return;
    }

    if (["pull", "search"].includes(sub)) {
      ctx.add("net.outbound", "medio", `descarga imágenes (docker ${sub})`);
      return;
    }

    if (["rm", "rmi"].includes(sub) || (sub === "system" && words[1]?.text === "prune")) {
      ctx.add("fs.delete", "alto", "elimina contenedores, imágenes o recursos");
      if (sub === "system") ctx.deny("docker system prune elimina recursos del sistema");
      return;
    }

    if (["exec", "run", "create", "start"].includes(sub)) {
      ctx.add("runtime", "alto", `ejecuta un contenedor (docker ${sub})`);
      if (ctx.args.some((word) => word.text === "--privileged")) {
        ctx.add("proc.privileged", "crítico", "ejecuta un contenedor privilegiado");
        ctx.deny("ejecuta un contenedor con privilegios");
      }
      const mountsRoot = ctx.args.some((word, index) => {
        if (word.text === "--pid=host" || word.text === "--network=host") return true;
        if (word.text === "-v" || word.text === "--volume") {
          return /^\/[:/]/.test(ctx.args[index + 1]?.text || "");
        }
        if (/^--volume=\/[:/]/.test(word.text)) return true;
        if (/^--mount=.*(?:source|src)=\/(?:,|$)/.test(word.text)) return true;
        return false;
      });
      if (mountsRoot) {
        ctx.add("system.config", "crítico", "monta la raíz o comparte el espacio del host");
        ctx.deny("monta la raíz o comparte el espacio del host");
      }
      for (let index = 0; index < ctx.args.length; index++) {
        const word = ctx.args[index]; if (!word) continue;
        if (word.text !== "-v" && word.text !== "--volume") continue;
        const source = (ctx.args[index + 1]?.text || "").split(":")[0] ?? "";
        if (source.startsWith("/")) {
          ctx.inspectPath(source, "write", "volumen de docker");
        }
      }
      for (const word of ctx.args) {
        const match = word.text.match(/^--mount=.*(?:source|src)=([^,]+)/);
        if (match?.[1]?.startsWith("/")) {
          ctx.inspectPath(match[1], "write", "volumen de docker");
        }
      }
      if (sub === "exec") {
        const command = after(ctx.args, "--").length ? after(ctx.args, "--") : words.slice(2);
        if (command.length) {
          ctx.add("proc.exec", "alto", "ejecuta un comando dentro de un contenedor");
          ctx.analyzeWordsAs("linux", command);
        }
      }
      return;
    }

    if (sub === "build") {
      ctx.add("tests", "medio", "construye una imagen a partir del proyecto");
      ctx.objective("build", "Construir una imagen de contenedor");
      return;
    }

    if (sub === "compose") {
      const action = words[1]?.text.toLowerCase() || "";
      if (["config", "ps", "logs"].includes(action)) {
        ctx.add("fs.read", "bajo", `consulta la configuración de compose (${action})`);
      } else {
        ctx.add("runtime", "alto", `ejecuta servicios de compose (${action || "up"})`);
        if (action === "down") ctx.add("fs.delete", "medio", "detiene y elimina contenedores de compose");
      }
      return;
    }

    if (!sub) {
      ctx.add("unknown", "medio", "docker sin subcomando");
      return;
    }
    ctx.add("proc.exec", "alto", "ejecuta Docker");
    ctx.add("unknown", "medio", `subcomando de docker no analizado (${sub})`);
  },
};

const kubectlSpec: CommandSpec = {
  id: "kubectl",
  summary: "Clúster de Kubernetes",
  aliases: ["oc"],
  baseCapabilities: ["net.outbound"],
  handler: (ctx) => {
    const words = nonOptionWords(ctx.args, [
      "--context",
      "--kubeconfig",
      "-n",
      "--namespace",
      "--cluster",
      "--user",
    ]);
    const sub = words[0]?.text.toLowerCase() || "";
    if (["get", "describe", "logs", "version", "explain", "api-resources", "config"].includes(sub)) {
      ctx.add("fs.read", "bajo", `consulta el clúster (kubectl ${sub})`);
      return;
    }
    if (["delete", "drain"].includes(sub)) {
      ctx.add("system.config", "crítico", `elimina recursos del clúster (kubectl ${sub})`);
      ctx.deny("elimina recursos de un clúster");
      return;
    }
    if (["apply", "create", "replace", "patch", "scale", "rollout", "cordon", "uncordon", "label", "annotate", "taint"].includes(sub)) {
      ctx.add("system.config", "alto", `modifica recursos del clúster (kubectl ${sub})`);
      return;
    }
    if (sub === "exec") {
      ctx.add("proc.exec", "alto", "ejecuta un comando dentro de un pod");
      const command = after(ctx.args, "--").length ? after(ctx.args, "--") : words.slice(2);
      if (command.length) ctx.analyzeWordsAs("linux", command);
      return;
    }
    if (["port-forward", "proxy"].includes(sub)) {
      ctx.add("net.listen", "medio", "expone puertos del clúster");
      return;
    }
    ctx.add("unknown", "medio", `subcomando de kubectl no analizado (${sub})`);
  },
};

const helmSpec: CommandSpec = {
  id: "helm",
  summary: "Paquetes de Kubernetes",
  baseCapabilities: ["net.outbound"],
  handler: (ctx) => {
    const words = nonOptionWords(ctx.args, ["--kube-context", "-n", "--namespace", "--kubeconfig"]);
    const sub = words[0]?.text.toLowerCase() || "";
    if (["list", "status", "get", "history", "template", "show", "search", "version"].includes(sub)) {
      ctx.add("fs.read", "bajo", `consulta Helm (helm ${sub})`);
      return;
    }
    if (["uninstall", "delete"].includes(sub)) {
      ctx.add("system.config", "crítico", "desinstala recursos del clúster");
      ctx.deny("desinstala recursos de un clúster");
      return;
    }
    if (["install", "upgrade", "rollback", "repo", "push"].includes(sub)) {
      ctx.add("system.config", "alto", `modifica el clúster (helm ${sub})`);
      return;
    }
    ctx.add("unknown", "medio", `subcomando de helm no analizado (${sub})`);
  },
};

const terraformSpec: CommandSpec = {
  id: "terraform",
  summary: "Infraestructura como código",
  aliases: ["tofu"],
  handler: (ctx) => {
    const sub = nonOptionWords(ctx.args)[0]?.text.toLowerCase() || "";
    if (["plan", "validate", "fmt", "show", "output", "graph", "providers", "version"].includes(sub)) {
      ctx.add("fs.read", "bajo", `consulta infraestructura (terraform ${sub})`);
      return;
    }
    if (sub === "destroy") {
      ctx.add("system.config", "crítico", "destruye infraestructura gestionada");
      ctx.deny("destruye infraestructura gestionada");
      return;
    }
    if (["apply", "import", "state", "taint", "untaint", "workspace"].includes(sub)) {
      ctx.add("system.config", "alto", `modifica infraestructura (terraform ${sub})`);
      return;
    }
    ctx.add("runtime", "medio", "ejecuta Terraform");
    ctx.add("unknown", "medio", `subcomando de terraform no analizado (${sub})`);
  },
};

const cloudSpec: CommandSpec = {
  id: "aws",
  summary: "Proveedor cloud",
  aliases: ["gcloud", "az", "ibmcloud", "doctl"],
  baseCapabilities: ["net.outbound"],
  handler: (ctx) => {
    const words = nonOptionWords(ctx.args);
    const verbs = words.map((word) => word.text.toLowerCase());
    if (verbs.some((verb) => ["delete", "rm", "remove", "terminate", "destroy", "purge"].includes(verb))) {
      ctx.add("system.config", "crítico", "elimina recursos en un proveedor cloud");
      ctx.deny("elimina recursos en un proveedor cloud");
      return;
    }
    if (verbs.some((verb) => ["cp", "sync", "mv", "upload", "download"].includes(verb))) {
      ctx.add("fs.write", "alto", "copia datos desde o hacia el proveedor cloud");
      return;
    }
    if (verbs.some((verb) => ["list", "get", "describe", "show", "ls", "read"].includes(verb))) {
      ctx.add("fs.read", "bajo", "consulta recursos del proveedor cloud");
      return;
    }
    ctx.add("unknown", "medio", `operación de ${ctx.base} no analizada`);
  },
};

const ghSpec: CommandSpec = {
  id: "gh",
  summary: "CLI de GitHub",
  aliases: ["glab"],
  handler: (ctx) => {
    if (
      ctx.args.length === 1 &&
      ["--version", "-v", "--help", "-h"].includes(ctx.args[0]?.text ?? "")
    ) {
      ctx.add("fs.read", "bajo", `consulta versión o ayuda de ${ctx.base}`);
      return;
    }
    const words = nonOptionWords(ctx.args);
    const verbs = words.map((word) => word.text.toLowerCase());
    if (verbs.some((verb) => ["list", "view", "status", "checks", "diff", "logs"].includes(verb))) {
      ctx.add("net.outbound", "medio", `consulta GitHub (${ctx.base})`);
      ctx.add("fs.read", "bajo", "consulta GitHub");
      return;
    }
    if (
      verbs.some((verb) =>
        ["merge", "close", "delete", "create", "push", "edit", "comment", "release"].includes(verb),
      )
    ) {
      ctx.add("net.outbound", "medio", `modifica GitHub (${ctx.base})`);
      ctx.add("git.write", "alto", "modifica recursos en GitHub");
      return;
    }
    ctx.add("net.outbound", "medio", `acceso a GitHub (${ctx.base})`);
    ctx.add("unknown", "medio", `operación de ${ctx.base} no analizada`);
  },
};

export const containerSpecs: CommandSpec[] = [
  dockerSpec,
  kubectlSpec,
  helmSpec,
  terraformSpec,
  cloudSpec,
  ghSpec,
];
