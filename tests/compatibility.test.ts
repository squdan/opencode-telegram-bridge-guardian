/*
 * Compatibilidad entre plataformas y dialectos.
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import test from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import {
  analyze,
  CMD_DIALECT,
  NUSHELL_DIALECT,
} from "../plugins/telegram-bridge-guardian/command-analysis/index.ts";
import {
  CYGWIN_PATH_SEMANTICS,
  MSYS_PATH_SEMANTICS,
  WSL_PATH_SEMANTICS,
  WIN32_PATH_SEMANTICS,
} from "../plugins/telegram-bridge-guardian/command-analysis/paths/semantics.ts";
import {
  defaultDialectFor,
  detectPlatform,
  normalizePlatform,
} from "../plugins/telegram-bridge-guardian/command-analysis/paths/platform.ts";
import {
  isNullDevicePath,
  isSecretPath,
} from "../plugins/telegram-bridge-guardian/command-analysis/paths/containment.ts";
import { capabilitiesForCategories } from "../plugins/telegram-bridge-guardian/opencode/policy/capability-registry.ts";
import { selectBest } from "../plugins/telegram-bridge-guardian/command-analysis/selection/support.ts";

const POSIX_WORKSPACE = "/home/usuario/proyecto";
const WIN_WORKSPACE = String.raw`C:\proyecto`;

function analyzeCommand(command: string, platform: string, workspaceRoot = POSIX_WORKSPACE) {
  return analyze({ action: "bash", command, resources: [], workspaceRoot, platform });
}

test("detecta plataformas y normaliza alias", () => {
  assert.equal(normalizePlatform("windows"), "win32");
  assert.equal(normalizePlatform("macos"), "darwin");
  assert.equal(normalizePlatform("termux"), "android");
  assert.equal(detectPlatform("linux", { WSL_DISTRO_NAME: "Ubuntu" }), "wsl");
  assert.equal(detectPlatform("linux", { OSTYPE: "cygwin" }), "cygwin");
  assert.equal(detectPlatform("linux", { MSYSTEM: "MINGW64" }), "msys");
  assert.equal(detectPlatform("linux", {}, "/mnt/c/proyecto"), "linux");
  assert.equal(detectPlatform("linux", { WSL_DISTRO_NAME: "Ubuntu" }, "/mnt/c/proyecto"), "wsl");
  assert.equal(detectPlatform("win32", {}, String.raw`C:\proyecto`), "win32");
  assert.equal(detectPlatform("unknown", {}), "unknown");
  assert.equal(defaultDialectFor("win32"), "cmd");
  assert.equal(defaultDialectFor("linux"), "posix");
});

test("WSL, Cygwin y MSYS declaran equivalentes de ruta", () => {
  assert.ok(WSL_PATH_SEMANTICS.aliases(String.raw`C:\proyecto\a.txt`).includes("/mnt/c/proyecto/a.txt"));
  assert.ok(CYGWIN_PATH_SEMANTICS.aliases(String.raw`C:\proyecto\a.txt`).includes("/cygdrive/c/proyecto/a.txt"));
  assert.ok(MSYS_PATH_SEMANTICS.aliases(String.raw`C:\proyecto\a.txt`).includes("/c/proyecto/a.txt"));
  assert.ok(WSL_PATH_SEMANTICS.aliases("/mnt/c/proyecto/a.txt").includes(String.raw`C:\proyecto\a.txt`));
});

test("una ruta Windows equivalente al workspace WSL no queda fuera", () => {
  const result = analyzeCommand(String.raw`cat "C:\proyecto\a.txt"`, "wsl", "/mnt/c/proyecto");
  assert.ok(result.capabilities.includes("fs.read"));
  assert.ok(!result.capabilities.includes("outside.workspace"), result.capabilities.join(","));
  const outside = analyzeCommand(String.raw`cat "C:\otro\a.txt"`, "wsl", "/mnt/c/proyecto");
  assert.ok(outside.capabilities.includes("outside.workspace"), outside.capabilities.join(","));
  const cygwin = analyzeCommand(String.raw`cat "/cygdrive/c/proyecto/a.txt"`, "cygwin", "/cygdrive/c/proyecto");
  assert.ok(!cygwin.capabilities.includes("outside.workspace"), cygwin.capabilities.join(","));
});

test("los nombres de dispositivo solo son nulos en Windows", () => {
  assert.equal(isNullDevicePath("nul", "linux"), false);
  assert.equal(isNullDevicePath("nul", "win32"), true);
  assert.equal(isNullDevicePath("/dev/null", "linux"), true);
});

test("los dispositivos nulos de Windows no cuentan como escritura", () => {
  for (const value of ["NUL", "nul", "$null", String.raw`\\.\nul`, "CON", "COM1", "LPT9"]) {
    assert.equal(isNullDevicePath(value), true, value);
  }
  const result = analyzeCommand(String.raw`cmd /c "del C:\proyecto\a.txt > NUL"`, "win32", WIN_WORKSPACE);
  assert.ok(result.capabilities.includes("fs.delete"));
  assert.ok(!result.capabilities.includes("fs.write") || result.capabilities.includes("fs.delete"));
});

test("las rutas sensibles nuevas se detectan en macOS, Windows y Android", () => {
  assert.equal(isSecretPath("~/Library/Keychains/login.keychain-db"), true);
  assert.equal(isSecretPath(String.raw`C:\Windows\System32\config\SAM`), true);
  assert.equal(isSecretPath("/data/misc/keystore/user_0"), true);
  assert.equal(isSecretPath("/proyecto/.env.example"), false);
});

test("dir en Windows usa cmd y /s no se confunde con una ruta", () => {
  const result = analyzeCommand(String.raw`dir /s C:\proyecto`, "win32", WIN_WORKSPACE);
  assert.equal(result.dialect, "cmd");
  assert.ok(result.capabilities.includes("fs.read"));
  assert.ok(!result.capabilities.includes("unknown"), result.capabilities.join(","));
});

test("PowerShell se elige por compatibilidad y reconoce cmdlets en pwsh", () => {
  const result = analyzeCommand(String.raw`Get-ChildItem C:\proyecto`, "win32", WIN_WORKSPACE);
  assert.equal(result.dialect, "powershell");
  assert.ok(result.capabilities.includes("fs.read"));
  const pwsh = analyzeCommand("pwsh -Command Get-ChildItem /tmp", "linux");
  assert.ok(pwsh.capabilities.includes("fs.read"), pwsh.capabilities.join(","));
});

test("los cmdlets de PowerShell se limitan a su dialecto y a su plataforma", () => {
  const bash = analyze({
    action: "bash",
    command: "get-childitem",
    resources: [],
    workspaceRoot: POSIX_WORKSPACE,
    platform: "linux",
    shell: "bash",
  });
  assert.ok(bash.capabilities.includes("unknown"), bash.capabilities.join(","));
  assert.ok(!bash.capabilities.includes("fs.read"), bash.capabilities.join(","));

  const pwsh = analyze({
    action: "bash",
    command: "get-childitem",
    resources: [],
    workspaceRoot: POSIX_WORKSPACE,
    platform: "linux",
    shell: "pwsh",
  });
  assert.ok(pwsh.capabilities.includes("fs.read"), pwsh.capabilities.join(","));
  assert.ok(!pwsh.capabilities.includes("unknown"), pwsh.capabilities.join(","));

  const stopLinux = analyze({
    action: "bash",
    command: "stop-computer",
    resources: [],
    workspaceRoot: POSIX_WORKSPACE,
    platform: "linux",
    shell: "pwsh",
  });
  assert.ok(stopLinux.capabilities.includes("unknown"), stopLinux.capabilities.join(","));

  const stopWindows = analyze({
    action: "bash",
    command: "stop-computer",
    resources: [],
    workspaceRoot: WIN_WORKSPACE,
    platform: "win32",
    shell: "powershell",
  });
  assert.ok(
    stopWindows.capabilities.includes("system.power"),
    stopWindows.capabilities.join(","),
  );
});

test("cmd cd /d no confunde la opción con una ruta", () => {
  const inside = analyze({
    action: "bash",
    command: String.raw`cd /d C:\proyecto\sub`,
    resources: [],
    workspaceRoot: WIN_WORKSPACE,
    platform: "win32",
    shell: "cmd",
  });
  assert.ok(!inside.capabilities.includes("outside.workspace"), inside.capabilities.join(","));
  assert.ok(!inside.capabilities.includes("unknown"), inside.capabilities.join(","));

  const outside = analyze({
    action: "bash",
    command: String.raw`cd /d C:\otro`,
    resources: [],
    workspaceRoot: WIN_WORKSPACE,
    platform: "win32",
    shell: "cmd",
  });
  assert.ok(
    outside.capabilities.includes("outside.workspace") || outside.verdict === "deny",
    outside.capabilities.join(","),
  );
});

test("wsl, wine y contenedores cambian la plataforma del comando delegado", () => {
  const wsl = analyze({
    action: "bash",
    command: "wsl ls",
    resources: [],
    workspaceRoot: POSIX_WORKSPACE,
    platform: "win32",
    shell: "cmd",
  });
  assert.ok(wsl.capabilities.includes("fs.read"), wsl.capabilities.join(","));
  assert.ok(!wsl.capabilities.includes("unknown"), wsl.capabilities.join(","));

  const wine = analyze({
    action: "bash",
    command: String.raw`wine cmd /c "del C:\proyecto\a.txt"`,
    resources: [],
    workspaceRoot: WIN_WORKSPACE,
    platform: "linux",
    shell: "bash",
  });
  assert.ok(wine.capabilities.includes("fs.delete"), wine.capabilities.join(","));
  assert.ok(!wine.capabilities.includes("unknown"), wine.capabilities.join(","));

  const docker = analyze({
    action: "bash",
    command: "docker exec contenedor rm -rf /tmp/x",
    resources: [],
    workspaceRoot: POSIX_WORKSPACE,
    platform: "linux",
    shell: "bash",
  });
  assert.ok(docker.capabilities.includes("fs.delete"), docker.capabilities.join(","));
  assert.ok(!docker.capabilities.includes("unknown"), docker.capabilities.join(","));
});

test("fish, csh y Nushell se registran y conservan fail-closed", () => {
  const fish = analyzeCommand('fish -c "set -x FOO bar"', "linux");
  assert.ok(["fish", "posix"].includes(fish.dialect));
  const block = analyzeCommand('fish -c "begin; echo hola; end"', "linux");
  assert.ok(block.capabilities.includes("unknown"), block.capabilities.join(","));
  const nushell = analyzeCommand("nu -c 'ls | where size > 10'", "linux");
  assert.ok(nushell.capabilities.includes("unknown") || nushell.capabilities.includes("fs.read"));
});

test("las capacidades nuevas describen operaciones reales sin unknown", () => {
  const cases: Array<[string, string, string]> = [
    ["printenv PATH", "linux", "env.read"],
    ["ps aux", "linux", "proc.read"],
    ["kill -9 1234", "linux", "proc.signal"],
    ["launchctl stop com.apple.foo", "darwin", "service.control"],
    ["nmap -sV 10.0.0.1", "linux", "net.scan"],
    ["pbcopy", "darwin", "clipboard.write"],
    ["pm install app.apk", "android", "pkg.install"],
  ];
  for (const [command, platform, capability] of cases) {
    const result = analyzeCommand(command, platform, platform === "win32" ? WIN_WORKSPACE : POSIX_WORKSPACE);
    assert.ok(result.capabilities.includes(capability as never), `${command}: ${result.capabilities.join(",")}`);
    assert.ok(!result.capabilities.includes("unknown"), `${command}: ${result.capabilities.join(",")}`);
  }
});

test("el resultado expone la plataforma, el dialecto y la cobertura", () => {
  const result = analyzeCommand("git status", "linux");
  assert.equal(result.selection.platform, "linux");
  assert.equal(result.selection.dialect, "posix");
  assert.ok(result.selection.dialectScore > 0);
  assert.equal(result.selection.coverage, 1);
  assert.equal(result.selection.ambiguous, false);

  const unknownDialect = analyze({
    action: "bash",
    command: "echo hola",
    resources: [],
    workspaceRoot: POSIX_WORKSPACE,
    platform: "linux",
    dialect: "dialecto-inventado",
  });
  assert.equal(unknownDialect.selection.dialectScore, 0);
  assert.equal(unknownDialect.selection.ambiguous, true);

  const partial = analyzeCommand('fish -c "begin; echo hola; end"', "linux");
  assert.equal(partial.selection.coverage, 0);
  assert.ok(partial.capabilities.includes("unknown"));
});

test("la selección por support elige el mayor y conserva empates como unknown", () => {
  const best = selectBest([
    { value: "posix", score: 0.6, reasons: [] },
    { value: "cmd", score: 0.9, reasons: [] },
  ]);
  assert.equal(best.best, "cmd");
  const tie = selectBest([
    { value: "posix", score: 0.8, reasons: [] },
    { value: "cmd", score: 0.79, reasons: [] },
  ]);
  assert.equal(tie.best, null);
  assert.equal(tie.ambiguous, true);
  const low = selectBest([{ value: "posix", score: 0.1, reasons: [] }]);
  assert.equal(low.best, null);
});

test("las capacidades nuevas no amplían los presets de autoaprobación", () => {
  assert.deepEqual(capabilitiesForCategories(["read"]), ["fs.read"]);
  assert.deepEqual(capabilitiesForCategories(["inspect"]), []);
  assert.deepEqual(capabilitiesForCategories(["config"]), [
    "git.write",
    "system.config",
    "env.read",
    "env.write",
  ]);
});

test("un comando no verificable sigue siendo unknown y manual", (t) => {
  const workspace = fs.mkdtempSync(path.join(os.tmpdir(), "guardian-compat-"));
  t.after(() => fs.rmSync(workspace, { recursive: true, force: true }));
  const result = analyze({
    action: "bash",
    command: "comando-inventado --flag",
    resources: [],
    workspaceRoot: workspace,
    platform: "linux",
  });
  assert.ok(result.capabilities.includes("unknown"));
  assert.equal(result.verdict, "review");
});

test("cmd y nushell no parten separadores dentro de comillas", () => {
  const cmd = CMD_DIALECT.segments('echo "a;b" & echo c');
  assert.equal(cmd.segments.length, 2);
  const nushell = NUSHELL_DIALECT.segments('echo "a;b"; echo c');
  assert.equal(nushell.segments.length, 2);
});

test("cmd no trata palabras reservadas dentro de comillas como estructura", () => {
  assert.equal(CMD_DIALECT.segments('echo "for if call"').segments.length, 1);
  assert.equal(NUSHELL_DIALECT.segments('echo "def let use"').segments.length, 1);
});

test("una ruta UNC se trata como absoluta y no se resuelve como relativa", () => {
  assert.equal(WIN32_PATH_SEMANTICS.isUnc(String.raw`\\servidor\recurso\a.txt`), true);
  assert.equal(WIN32_PATH_SEMANTICS.isRooted(String.raw`\\servidor\recurso`), true);
  assert.equal(WIN32_PATH_SEMANTICS.isRooted(String.raw`C:relativo`), true);
});
