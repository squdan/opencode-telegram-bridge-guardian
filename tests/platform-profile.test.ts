/*
 * Perfil de plataforma: sufijos, rutas de usuario y valores por defecto.
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import test from "node:test";
import assert from "node:assert/strict";
import {
  executableSuffixesFor,
  isUserDirectoryValue,
  platformProfileFor,
} from "../plugins/telegram-bridge-guardian/command-analysis/paths/profile.ts";
import { isHomePath } from "../plugins/telegram-bridge-guardian/command-analysis/paths/containment.ts";
import { detectShellHint } from "../plugins/telegram-bridge-guardian/command-analysis/paths/platform.ts";

test("el perfil de Windows declara sufijos, separador y directorios de usuario", () => {
  const profile = platformProfileFor("win32");
  assert.equal(profile.family, "windows");
  assert.equal(profile.defaultDialect, "cmd");
  assert.equal(profile.pathListSeparator, ";");
  assert.ok(profile.executableSuffixes.includes(".exe"));
  assert.ok(profile.executableSuffixes.includes(".ps1"));
  assert.ok(profile.homeVars.includes("%USERPROFILE%"));
  assert.ok(profile.configVars.includes("%APPDATA%"));
  assert.ok(profile.configVars.includes("%LOCALAPPDATA%"));
  assert.ok(profile.tempVars.includes("%TEMP%"));
});

test("el perfil POSIX usa rutas y variables XDG", () => {
  const profile = platformProfileFor("linux");
  assert.equal(profile.family, "posix");
  assert.equal(profile.defaultDialect, "posix");
  assert.equal(profile.pathListSeparator, ":");
  assert.deepEqual(profile.executableSuffixes, []);
  assert.ok(profile.homeVars.includes("$HOME"));
  assert.ok(profile.configVars.includes("$XDG_CONFIG_HOME"));
  assert.ok(profile.tempVars.includes("$TMPDIR"));
});

test("WSL, MSYS y Android combinan sus peculiaridades sin perder el perfil base", () => {
  const wsl = platformProfileFor("wsl");
  assert.equal(wsl.pathSemantics.id, "wsl");
  assert.ok(wsl.homeVars.includes("$HOME"));
  assert.ok(wsl.homeVars.includes("%USERPROFILE%"));

  const msys = platformProfileFor("msys");
  assert.equal(msys.pathSemantics.id, "msys");
  assert.ok(msys.executableSuffixes.includes(".exe"));

  const android = platformProfileFor("android");
  assert.ok(android.homeVars.includes("$PREFIX"));
});

test("una plataforma desconocida cae a POSIX fail-closed", () => {
  const profile = platformProfileFor("planeta-inexistente");
  assert.equal(profile.family, "unknown");
  assert.equal(profile.defaultDialect, "posix");
  assert.equal(profile.pathSemantics.id, "posix");
});

test("los sufijos ejecutables dependen de la plataforma", () => {
  assert.ok(executableSuffixesFor("win32").includes(".exe"));
  assert.ok(executableSuffixesFor("msys").includes(".exe"));
  assert.deepEqual(executableSuffixesFor("linux"), []);
});

test("las variables de directorios del usuario se reconocen con separador", () => {
  assert.equal(isUserDirectoryValue("%APPDATA%"), true);
  assert.equal(isUserDirectoryValue("%APPDATA%\\app"), true);
  assert.equal(isUserDirectoryValue("$XDG_CONFIG_HOME/app"), true);
  assert.equal(isUserDirectoryValue("$XDG_CONFIG_HOME2/app"), false);
  assert.equal(isUserDirectoryValue("%TEMP%\\archivo"), true);
  assert.equal(isUserDirectoryValue("$PREFIX/bin"), true);
  assert.equal(isUserDirectoryValue("src/index.ts"), false);
});

test("PSModulePath no desplaza el shell POSIX en Linux", () => {
  assert.equal(
    detectShellHint(
      { SHELL: "/bin/bash", PSModulePath: "/usr/local/share/powershell/Modules" },
      "linux",
    ),
    "bash",
  );
  assert.notEqual(
    detectShellHint({ PSModulePath: "/usr/local/share/powershell/Modules" }, "linux"),
    "powershell",
  );
  assert.equal(detectShellHint({ PSModulePath: "C:\\Modules" }, "win32"), "powershell");
  assert.equal(
    detectShellHint({ POWERSHELL_DISTRIBUTION_CHANNEL: "pwsh", SHELL: "/bin/bash" }, "linux"),
    "pwsh",
  );
});

test("isHomePath cubre home, configuración y temporales del usuario", () => {
  assert.equal(isHomePath("~"), true);
  assert.equal(isHomePath("~/proyecto"), true);
  assert.equal(isHomePath("%APPDATA%\\app"), true);
  assert.equal(isHomePath("$XDG_CONFIG_HOME/app"), true);
  assert.equal(isHomePath("%TEMP%\\archivo"), true);
  assert.equal(isHomePath("$PREFIX/bin"), true);
  assert.equal(isHomePath("src/index.ts"), false);
  assert.equal(isHomePath("C:\\proyecto"), false);
});
