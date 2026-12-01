/*
 * Shells, wrappers e intérpretes POSIX.
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import type { CommandSpec } from "../../registry/types";
import { containmentOf, isWildcardValue } from "../../paths/containment";
import {
  CMD_PLATFORMS,
  DARWIN_PLATFORMS,
  POSIX_NATIVE_PLATFORMS,
} from "../../paths/platform-groups";
import { flagSet, hasFlag, nonOptionWords, optionText } from "../util";

const POSIX = POSIX_NATIVE_PLATFORMS;



function inputRedirect(ctx: Parameters<NonNullable<CommandSpec["handler"]>>[0]): string | undefined {
  return ctx.redirects.find((redirect) => redirect.op === "<")?.target.text;
}

function chdirSpec(id: string, summary: string): CommandSpec {
  return {
    id,
    summary,
    baseCapabilities: ["fs.read"],
    handler: (ctx) => {
      const target = nonOptionWords(ctx.args).find(
        (word) => !(ctx.dialect === "cmd" && word.text.toLowerCase() === "/d"),
      );
      if (!target) {
        ctx.add("outside.workspace", "alto", `${id} sin destino cambia al home, fuera del workspace`);
        return;
      }
      if (target.text === "-") {
        ctx.add("unknown", "medio", `${id} - usa un directorio anterior no verificable`);
        return;
      }
      const expansion = ctx.expandPath(target.text);
      if (!expansion.ok) {
        if (expansion.reason === "secret") {
          ctx.add(
            "secrets.read",
            "crítico",
            `${id} usa una variable de entorno sensible (${expansion.variable || "?"})`,
            { target: expansion.variable, targetKind: "environment" },
          );
          return;
        }
        ctx.add("unknown", "medio", `${id} usa una ruta dinámica no verificable`, {
          target: target.text,
        });
        return;
      }
      const destination = expansion.value;
      if (/[*?[\[\]{}]/.test(destination)) {
        ctx.add("unknown", "medio", `${id} usa una ruta dinámica no verificable`, {
          target: target.text,
        });
        return;
      }
      const containment = containmentOf(destination, {
        workspaceRoot: ctx.workspaceRoot,
        safeRoots: ctx.safeRoots,
        toolchainRoots: ctx.toolchainRoots,
      }, ctx.paths);
      if (containment.outside && !containment.insideToolchainRoot) {
        ctx.add("outside.workspace", "crítico", `${id} apunta fuera del workspace (${destination})`, {
          target: destination,
          targetKind: "file",
        });
        ctx.deny(`${id} apunta fuera del workspace y las rutas seguras (${destination})`);
        return;
      }
      ctx.inspectPath(destination, "read", "navegación de shell");
      const resolved = ctx.paths.isAbsolute(destination)
        ? destination
        : ctx.paths.resolve(ctx.cwd, destination);
      ctx.chdir(resolved);
      ctx.objective("navigate", `Cambiar el directorio a ${destination}`, [destination]);
    },
  };
}

const shellSpec: CommandSpec = {
  id: "bash",
  summary: "Intérprete de shell",
  platforms: POSIX,
  aliases: ["sh", "zsh", "dash", "ksh", "fish", "csh", "tcsh"],
  handler: (ctx) => {
    const args = ctx.args;
    const inlineFlags = args.filter(
      (word) => /^-[a-zA-Z]*c[a-zA-Z]*$/.test(word.text) || word.text === "--command",
    );
    const inline = args.findIndex(
      (word) => /^-[a-zA-Z]*c[a-zA-Z]*$/.test(word.text) || word.text === "--command",
    );
    if (inlineFlags.length > 1) {
      ctx.add("unknown", "medio", "anidamiento de shells ambiguo", {
        target: ctx.base,
        targetKind: "command",
      });
    }
    if (inline >= 0) {
      const script = args[inline + 1]?.text || "";
      ctx.add("proc.exec", "medio", `ejecuta código inline (${ctx.base})`);
      ctx.add("proc.inline", "medio", `ejecuta código inline (${ctx.base})`);
      if (script) ctx.analyzeText(script);
      return;
    }
    const script = nonOptionWords(args, ["-o", "+o", "-O", "--rcfile"])[0];
    if (!script) {
      const redirected = inputRedirect(ctx);
      if (redirected) {
        ctx.inspectPath(redirected, "read", `script de ${ctx.base}`);
        ctx.add("runtime", "medio", `ejecuta un script por redirección (${ctx.base})`);
        return;
      }
      ctx.add("proc.exec", "medio", `ejecuta un shell sin script (${ctx.base})`);
      ctx.add("proc.inline", "medio", `ejecuta un shell interactivo (${ctx.base})`);
      return;
    }
    if (script.text === "-") {
      ctx.add("proc.exec", "medio", `ejecuta un shell desde stdin (${ctx.base})`);
      ctx.add("proc.inline", "medio", `ejecuta un shell desde stdin (${ctx.base})`);
      return;
    }
    ctx.inspectPath(script.text, "read", `script de ${ctx.base}`);
    if (script.text.includes("/")) {
      ctx.add("runtime", "medio", `ejecuta un script (${ctx.base} ${script.text})`, {
        target: script.text,
        targetKind: "file",
      });
    } else {
      ctx.add("runtime", "medio", `ejecuta un script (${ctx.base} ${script.text})`, {
        target: script.text,
        targetKind: "file",
      });
    }
  },
};

function interpreterSpec(
  id: string,
  summary: string,
  options: {
    aliases?: string[];
    inlineFlags?: string[];
    evalFlag?: boolean;
  } = {},
): CommandSpec {
  return {
    id,
    summary,
    aliases: options.aliases,
    baseCapabilities: [],
    handler: (ctx) => {
      const args = ctx.args;
      if (hasFlag(args, ["--version", "-v", "-V"]) && args.length === 1) {
        ctx.add("fs.read", "bajo", `consulta la versión de ${ctx.base}`);
        return;
      }
      const inline = args.findIndex((word) =>
        (options.inlineFlags || ["-c", "--eval", "-e"]).includes(word.text),
      );
      if (inline >= 0) {
        ctx.add("proc.exec", "medio", `ejecuta código inline (${ctx.base})`);
        ctx.add("proc.inline", "medio", `ejecuta código inline (${ctx.base})`);
        const code = args[inline + 1]?.text || "";
        if (code) {
          ctx.analyzeCode("generic", code);
        }
        return;
      }
      const script = nonOptionWords(args, [
        "-m",
        "-W",
        "-X",
        "--require",
        "--loader",
        "--import",
        "-r",
        "-O",
      ])[0];
      if (!script) {
        ctx.add("proc.exec", "medio", `ejecuta un intérprete sin script (${ctx.base})`);
        return;
      }
      if (script.text === "-") {
        ctx.add("proc.exec", "medio", `ejecuta código desde stdin (${ctx.base})`);
        ctx.add("proc.inline", "medio", `ejecuta código desde stdin (${ctx.base})`);
        return;
      }
      ctx.inspectPath(script.text, "read", `script de ${ctx.base}`);
      ctx.add("runtime", "medio", `ejecuta un script del proyecto (${ctx.base} ${script.text})`, {
        target: script.text,
        targetKind: "file",
      });
    },
  };
}

function analyzeInlineCode(
  ctx: Parameters<NonNullable<CommandSpec["handler"]>>[0],
  code: string,
): void {
  ctx.analyzeCode("generic", code);
}

const nodeSpec: CommandSpec = {
  id: "node",
  summary: "Intérprete de JavaScript",
  aliases: ["nodejs"],
  handler: (ctx) => {
    if (ctx.args.length === 1 && ["--version", "-v"].includes(ctx.args[0]?.text ?? "")) {
      ctx.add("fs.read", "bajo", "consulta la versión de node");
      return;
    }
    const preloadFlags = ["-r", "--require", "--loader", "--import", "--experimental-loader"];
    for (let index = 0; index < ctx.args.length; index++) {
      const word = ctx.args[index]; if (!word) continue;
      if (!preloadFlags.includes(word.text)) continue;
      const value = ctx.args[index + 1]?.text || "";
      const external = /^(?:data:|https?:|node:)/i.test(value);
      const target = value && !external && value !== "-"
        ? ctx.paths.resolve(ctx.cwd, value)
        : value;
      const containment = target && !external
        ? containmentOf(target, {
            workspaceRoot: ctx.workspaceRoot,
            safeRoots: ctx.safeRoots,
            toolchainRoots: ctx.toolchainRoots,
          }, ctx.paths)
        : null;
      const capability = external || (containment && containment.outside) ? "proc.exec" : "runtime";
      ctx.add(capability, "medio", "carga un módulo o loader externo (node)", {
        target: value || word.text,
        targetKind: "command",
      });
      if (value && value !== "-" && !external) {
        ctx.inspectPath(value, "read", "módulo precargado por node");
      }
      index += 1;
    }
    if (
      ctx.args.some(
        (word) =>
          ["-e", "--eval", "-p", "--print"].includes(word.text) ||
          word.text.startsWith("--eval="),
      )
    ) {
      const code = optionText(ctx.args, ["-e", "--eval", "-p", "--print"]) || "";
      ctx.add("proc.exec", "medio", "ejecuta código inline (node)");
      ctx.analyzeCode("js", code);
      return;
    }
    const testFlag = ctx.args.some(
      (word) => word.text === "--test" || word.text.startsWith("--test-"),
    );
    if (testFlag) {
      ctx.add("tests", "medio", "ejecuta tests de Node (node --test)", {
        target: "node --test",
        targetKind: "command",
      });
      ctx.objective("tests", "Ejecutar tests con node --test");
    }
    const script = nonOptionWords(ctx.args, [
      "-r",
      "--require",
      "--loader",
      "--import",
      "--experimental-loader",
    ])[0];
    if (!script) {
      if (testFlag) {
        ctx.add("fs.read", "bajo", "descubre tests del proyecto (node --test)");
        return;
      }
      const redirected = inputRedirect(ctx);
      if (redirected) {
        ctx.inspectPath(redirected, "read", "script de node");
        ctx.add("runtime", "medio", "ejecuta un script por redirección (node)");
        return;
      }
      ctx.add("proc.exec", "medio", "ejecuta node sin script");
      return;
    }
    if (script.text === "-") {
      ctx.add("proc.exec", "medio", "ejecuta código desde stdin (node)");
      return;
    }
    // Un comodín lo interpreta Node en `--test` (o el shell lo expande), no el
    // propio comando: se valida su prefijo y se trata como lectura, no como
    // ambigüedad. En otros comandos un comodín sigue siendo revisable.
    if ((script.quoted || testFlag) && isWildcardValue(script.text)) {
      const prefix = script.text.split(/[*?[\]{}]/)[0];
      if (prefix) ctx.inspectPath(prefix, "read", "patrón de node");
      ctx.add("fs.read", "bajo", "lee un patrón de archivos de node");
    } else {
      ctx.inspectPath(script.text, "read", "script de node");
    }
    if (testFlag) return;
    ctx.add("runtime", "medio", `ejecuta un script del proyecto (node ${script.text})`, {
      target: script.text,
      targetKind: "file",
    });
  },
};

const denoSpec: CommandSpec = {
  id: "deno",
  summary: "Runtime de Deno",
  handler: (ctx) => {
    const sub = nonOptionWords(ctx.args, ["-c", "--config"])[0]?.text || "";
    if (sub === "eval" || sub === "repl") {
      ctx.add("proc.exec", "medio", "ejecuta código inline (deno)");
      return;
    }
    if (sub === "run") {
      if (ctx.args.some((word) => ["--allow-net", "--allow-all", "-A"].includes(word.text))) {
        ctx.add("net.outbound", "medio", "Deno permite acceso a la red");
      }
      if (ctx.args.some((word) => ["--allow-write", "--allow-all", "-A"].includes(word.text))) {
        ctx.add("fs.write", "medio", "Deno permite escritura");
      }
      if (ctx.args.some((word) => ["--allow-run", "--allow-all", "-A"].includes(word.text))) {
        ctx.add("proc.exec", "medio", "Deno permite ejecutar procesos");
      }
    }
    const script = nonOptionWords(ctx.args, ["-c", "--config"])[1] || nonOptionWords(ctx.args)[1];
    if (script) {
      ctx.inspectPath(script.text, "read", "script de deno");
      ctx.add("runtime", "medio", `ejecuta un script (deno ${script.text})`, {
        target: script.text,
        targetKind: "file",
      });
    } else if (!["eval", "repl"].includes(sub)) {
      ctx.add("proc.exec", "medio", "ejecuta deno sin script");
    }
  },
};

const bunSpec: CommandSpec = {
  id: "bun",
  summary: "Runtime y gestor de Bun",
  handler: (ctx) => {
    const sub = nonOptionWords(ctx.args)[0]?.text || "";
    if (["test", "t", "run", "run-script", "start"].includes(sub)) {
      ctx.add("tests", "medio", `ejecuta scripts del proyecto (bun ${sub})`);
      return;
    }
    if (["install", "i", "add", "remove", "update", "x", "create"].includes(sub)) {
      ctx.add("pkg.install", "medio", `instala o ejecuta paquetes (bun ${sub})`);
      return;
    }
    if (ctx.args.some((word) => ["-e", "--eval"].includes(word.text))) {
      ctx.add("proc.exec", "medio", "ejecuta código inline (bun)");
      return;
    }
    const script = nonOptionWords(ctx.args)[0];
    if (script && script.text !== "-") {
      ctx.inspectPath(script.text, "read", "script de bun");
      ctx.add("runtime", "medio", `ejecuta un script (bun ${script.text})`, {
        target: script.text,
        targetKind: "file",
      });
    } else {
      ctx.add("proc.exec", "medio", "ejecuta bun sin script");
    }
  },
};

const pythonSpec: CommandSpec = {
  id: "python",
  summary: "Intérprete de Python",
  aliases: ["python3"],
  handler: (ctx) => {
    if (ctx.args.length === 1 && ["--version", "-V"].includes(ctx.args[0]?.text ?? "")) {
      ctx.add("fs.read", "bajo", "consulta la versión de Python");
      return;
    }
    const moduleIndex = ctx.args.findIndex((word) => word.text === "-m");
    if (moduleIndex >= 0) {
      const module = ctx.args[moduleIndex + 1]?.text || "";
      if (!module) {
        ctx.add("unknown", "medio", "python -m sin módulo");
        return;
      }
      if (/^(?:pytest|py\.test|unittest|nose2?|tox|nox)$/i.test(module)) {
        ctx.add("tests", "medio", `ejecuta tests del proyecto (python -m ${module})`);
        return;
      }
      if (module === "pip" || module === "pip3") {
        ctx.analyzeWords(ctx.args.slice(moduleIndex + 1));
        return;
      }
      ctx.add("runtime", "medio", `ejecuta un módulo del proyecto (${module})`, {
        target: module,
        targetKind: "command",
      });
      return;
    }
    const inline = ctx.args.findIndex((word) => word.text === "-c");
    if (inline >= 0) {
      ctx.add("proc.exec", "medio", "ejecuta código inline (python)");
      ctx.analyzeCode("python", ctx.args[inline + 1]?.text || "");
      return;
    }
    const script = nonOptionWords(ctx.args, ["-W", "-X", "-m"])[0];
    if (!script) {
      const redirected = inputRedirect(ctx);
      if (redirected) {
        ctx.inspectPath(redirected, "read", "script de Python");
        ctx.add("runtime", "medio", "ejecuta un script de Python por redirección");
        return;
      }
      ctx.add("proc.exec", "medio", "ejecuta Python desde stdin");
      return;
    }
    if (script.text === "-") {
      ctx.add("proc.exec", "medio", "ejecuta Python desde stdin");
      return;
    }
    ctx.inspectPath(script.text, "read", "script de Python");
    ctx.add("runtime", "medio", `ejecuta un script del proyecto (python ${script.text})`, {
      target: script.text,
      targetKind: "file",
    });
  },
};

const rubyPerlSpec = (id: string, summary: string, evalFlags: string[]): CommandSpec => ({
  id,
  summary,
  handler: (ctx) => {
    const inline = ctx.args.findIndex((word) => evalFlags.includes(word.text));
    if (inline >= 0) {
      ctx.add("proc.exec", "medio", `ejecuta código inline (${id})`);
      analyzeInlineCode(ctx, ctx.args[inline + 1]?.text || "");
      return;
    }
    const script = nonOptionWords(ctx.args, ["-I", "-r", "--require"])[0];
    if (!script) {
      const redirected = inputRedirect(ctx);
      if (redirected) {
        ctx.inspectPath(redirected, "read", `script de ${id}`);
        ctx.add("runtime", "medio", `ejecuta un script por redirección (${id})`);
        return;
      }
      ctx.add("proc.exec", "medio", `ejecuta ${id} sin script`);
      return;
    }
    ctx.inspectPath(script.text, "read", `script de ${id}`);
    ctx.add("runtime", "medio", `ejecuta un script (${id} ${script.text})`, {
      target: script.text,
      targetKind: "file",
    });
  },
});

const phpSpec: CommandSpec = {
  id: "php",
  summary: "Intérprete de PHP",
  handler: (ctx) => {
    const inline = ctx.args.findIndex((word) => word.text === "-r");
    if (inline >= 0) {
      ctx.add("proc.exec", "medio", "ejecuta código inline (php)");
      analyzeInlineCode(ctx, ctx.args[inline + 1]?.text || "");
      return;
    }
    const script = nonOptionWords(ctx.args, ["-c", "-d"])[0];
    if (!script) {
      ctx.add("proc.exec", "medio", "ejecuta php sin script");
      return;
    }
    ctx.inspectPath(script.text, "read", "script de php");
    ctx.add("runtime", "medio", `ejecuta un script (php ${script.text})`, {
      target: script.text,
      targetKind: "file",
    });
  },
};

const powershellSpec: CommandSpec = {
  id: "powershell",
  summary: "Intérprete de PowerShell",
  aliases: ["pwsh"],
  handler: (ctx) => {
    const dialect = ctx.base === "pwsh" ? "pwsh" : "powershell";
    const literal = ctx.args.find((word) => ["-encodedcommand", "-e", "-ec"].includes(word.text.toLowerCase()));
    if (literal) {
      ctx.add("proc.exec", "alto", "ejecuta PowerShell con un comando codificado");
      ctx.add("unknown", "alto", "PowerShell codificado no verificable");
      return;
    }
    const inline = ctx.args.findIndex((word) => ["-command", "-c"].includes(word.text.toLowerCase()));
    ctx.add("proc.exec", "alto", "ejecuta PowerShell");
    if (inline >= 0 && ctx.args[inline + 1]) {
      ctx.analyzeDialect(dialect, ctx.args[inline + 1]?.text ?? "");
      return;
    }
    const fileIndex = ctx.args.findIndex((word) => ["-file", "-f"].includes(word.text.toLowerCase()));
    if (fileIndex >= 0 && ctx.args[fileIndex + 1]) {
      ctx.inspectPath(ctx.args[fileIndex + 1]!.text, "read", "script de PowerShell");
      ctx.add("runtime", "medio", "ejecuta un script de PowerShell");
    }
  },
};

const cmdSpec: CommandSpec = {
  id: "cmd",
  summary: "Intérprete de cmd.exe",
  platforms: CMD_PLATFORMS,
  handler: (ctx) => {
    ctx.add("proc.exec", "alto", "ejecuta cmd.exe");
    const inline = ctx.args.findIndex((word) => word.text.toLowerCase() === "/c");
    if (inline >= 0 && ctx.args[inline + 1]) ctx.analyzeDialect("cmd", ctx.args[inline + 1]?.text ?? "");
  },
};

const osascriptSpec: CommandSpec = {
  id: "osascript",
  summary: "Ejecuta AppleScript",
  platforms: DARWIN_PLATFORMS,
  baseCapabilities: ["proc.exec", "system.config"],
  handler: (ctx) => {
    ctx.add("proc.exec", "alto", "ejecuta AppleScript, que puede controlar el sistema");
  },
};

export const shellCommands: CommandSpec[] = [
  chdirSpec("cd", "Cambia de directorio"),
  chdirSpec("pushd", "Apila un directorio y cambia a él"),
  {
    id: "popd",
    summary: "Vuelve al directorio apilado",
    baseCapabilities: ["fs.read"],
    handler: () => undefined,
  },
  shellSpec,
  nodeSpec,
  denoSpec,
  bunSpec,
  pythonSpec,
  rubyPerlSpec("perl", "Intérprete de Perl", ["-e", "-E"]),
  rubyPerlSpec("ruby", "Intérprete de Ruby", ["-e"]),
  phpSpec,
  interpreterSpec("lua", "Intérprete de Lua", { inlineFlags: ["-e"] }),
  interpreterSpec("rscript", "Intérprete de R", { inlineFlags: ["-e"] }),
  interpreterSpec("julia", "Intérprete de Julia", { inlineFlags: ["-e", "-E"] }),
  {
    id: "tsx",
    summary: "Ejecuta TypeScript",
    aliases: ["ts-node"],
    handler: (ctx) => {
      if (ctx.args.some((word) => ["-e", "--eval"].includes(word.text))) {
        ctx.add("proc.exec", "medio", "ejecuta TypeScript inline");
        return;
      }
      const script = nonOptionWords(ctx.args)[0];
      if (script) {
        ctx.inspectPath(script.text, "read", "script de TypeScript");
        ctx.add("runtime", "medio", `ejecuta TypeScript (${script.text})`);
      } else {
        ctx.add("proc.exec", "medio", "ejecuta TypeScript sin script");
      }
    },
  },
  powershellSpec,
  cmdSpec,
  osascriptSpec,
  {
    id: "sudo",
    summary: "Ejecuta con privilegios",
    platforms: POSIX,
    aliases: ["doas", "pkexec"],
    baseCapabilities: ["proc.privileged", "proc.exec", "unknown"],
    baseRisk: "crítico",
    delegate: { mode: "argv", skipOptions: true },
    handler: (ctx) => {
      ctx.deny("usa escalada de privilegios");
    },
  },
  {
    id: "su",
    summary: "Cambia de usuario",
    platforms: POSIX,
    baseCapabilities: ["proc.privileged", "proc.exec", "unknown"],
    baseRisk: "crítico",
    handler: (ctx) => {
      const command = optionText(ctx.args, ["-c", "--command"]);
      if (command) ctx.analyzeText(command);
      ctx.deny("usa escalada de privilegios");
    },
  },
  {
    id: "env",
    summary: "Ejecuta con un entorno modificado",
    platforms: POSIX,
    baseCapabilities: ["env.read"],
    delegate: {
      mode: "argv",
      skipAssignments: true,
      skipOptions: true,
      optionsWithValue: ["-u", "--unset", "-C", "--chdir"],
      capabilities: ["proc.exec"],
    },
    handler: (ctx) => {
      if (!nonOptionWords(ctx.args, ["-u", "--unset", "-C", "--chdir"]).some((word) => !word.text.includes("="))) {
        ctx.add("env.read", "bajo", "lee o modifica el entorno");
      }
    },
  },
  {
    id: "export",
    summary: "Define variables de entorno",
    platforms: POSIX,
    aliases: ["declare", "typeset", "local", "readonly"],
    handler: (ctx) => {
      let sawAssignment = false;
      for (const word of ctx.args) {
        if (word.text.startsWith("-")) continue;
        const match = word.text.match(/^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/s);
        if (match) {
          sawAssignment = true;
          ctx.analyzeAssignment({ name: match[1]!, value: match[2]!, word });
          continue;
        }
        if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(word.text)) {
          ctx.add("env.read", "bajo", `lee la variable de entorno ${word.text}`);
        }
      }
      if (!sawAssignment) ctx.add("env.read", "bajo", "consulta o exporta el entorno");
    },
  },
  {
    id: "unset",
    summary: "Elimina variables de entorno",
    platforms: POSIX,
    handler: (ctx) => {
      for (const word of ctx.args) {
        if (word.text.startsWith("-")) continue;
        ctx.add("env.write", "bajo", `elimina la variable de entorno ${word.text}`, {
          target: word.text,
          targetKind: "environment",
        });
      }
    },
  },
  {
    id: "command",
    summary: "Ejecuta o localiza un comando",
    platforms: POSIX,
    baseCapabilities: ["fs.read"],
    handler: (ctx) => {
      if (ctx.args.some((word) => ["-v", "-V", "--version"].includes(word.text))) return;
      const rest = ctx.args.filter((word) => !word.text.startsWith("-"));
      if (rest.length) ctx.analyzeWords(rest);
    },
  },
  {
    id: "time",
    summary: "Mide el tiempo de un comando",
    platforms: POSIX,
    delegate: {
      mode: "argv",
      skipOptions: true,
      optionsWithValue: ["-o", "--output", "-f", "--format"],
      capabilities: ["proc.exec"],
    },
  },
  {
    id: "nohup",
    summary: "Ejecuta sin colgarse",
    platforms: POSIX,
    delegate: { mode: "argv", skipOptions: true, capabilities: ["proc.exec"] },
  },
  {
    id: "nice",
    summary: "Ajusta la prioridad",
    platforms: POSIX,
    delegate: {
      mode: "argv",
      skipOptions: true,
      skipNumbers: true,
      optionsWithValue: ["-n", "--adjustment"],
      capabilities: ["proc.exec"],
    },
  },
  {
    id: "stdbuf",
    summary: "Ajusta el buffering",
    platforms: POSIX,
    delegate: {
      mode: "argv",
      skipOptions: true,
      optionsWithValue: ["-i", "-o", "-e"],
      capabilities: ["proc.exec"],
    },
  },
  {
    id: "timeout",
    summary: "Limita el tiempo de ejecución",
    platforms: POSIX,
    delegate: {
      mode: "argv",
      skipOptions: true,
      skipNumbers: true,
      optionsWithValue: ["-s", "--signal", "-k", "--kill-after"],
      capabilities: ["proc.exec"],
    },
  },
  {
    id: "xargs",
    summary: "Ejecuta un comando por cada entrada",
    platforms: POSIX,
    baseCapabilities: ["proc.exec"],
    delegate: {
      mode: "argv",
      skipOptions: true,
      optionsWithValue: ["-I", "-n", "--max-args", "-P", "--max-procs", "-L", "-s", "-E", "-d"],
    },
  },
  {
    id: "eval",
    summary: "Evalúa código de shell",
    platforms: POSIX,
    baseCapabilities: ["proc.exec"],
    handler: (ctx) => {
      ctx.analyzeText(ctx.args.map((word) => word.text).join(" "));
    },
  },
  {
    id: "exec",
    summary: "Reemplaza el shell por un comando",
    platforms: POSIX,
    baseCapabilities: ["proc.exec"],
    delegate: { mode: "argv", skipOptions: true },
  },
  {
    id: "source",
    summary: "Carga un script en el shell actual",
    platforms: POSIX,
    aliases: ["."],
    baseCapabilities: ["runtime"],
    handler: (ctx) => {
      const script = ctx.args[0];
      if (script) ctx.inspectPath(script.text, "read", "source ejecuta un script");
      ctx.add("runtime", "medio", "ejecuta un script en el shell actual");
    },
  },
  {
    id: "kill",
    summary: "Envía señales a procesos",
    platforms: POSIX,
    baseCapabilities: ["system.power", "proc.signal"],
    aliases: ["pkill", "killall"],
    handler: (ctx) => {
      ctx.add("proc.signal", "alto", `envía una señal a procesos (${ctx.base})`);
      const flags = flagSet(ctx.args);
      const words = nonOptionWords(ctx.args);
      if (flags.has("-9") || flags.has("-KILL") || flags.has("--signal")) {
        if (words.some((word) => word.text === "1") || ctx.base === "pkill" || ctx.base === "killall") {
          ctx.deny("puede matar procesos críticos del sistema");
        }
      }
    },
  },
  {
    id: "true",
    summary: "Sin efecto",
    platforms: POSIX,
    aliases: ["false", ":", "sleep", "wait", "test", "["],
    baseCapabilities: ["fs.read"],
  },
];
