/*
 * Empaqueta el plugin para distribuirlo copiando el directorio y generando un
 * archivo comprimido con versión. No requiere dependencias externas de npm.
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import path from "node:path";

const root = process.cwd();
const pkg = JSON.parse(readFileSync(path.join(root, "package.json"), "utf8"));
const source = path.join(root, "plugins", "telegram-bridge-guardian");
const outDir = path.join(root, "dist");
const target = path.join(outDir, "telegram-bridge-guardian");

if (!existsSync(source)) {
  console.error(`No existe el directorio del plugin: ${source}`);
  process.exit(1);
}

rmSync(target, { recursive: true, force: true });
mkdirSync(target, { recursive: true });
cpSync(source, target, { recursive: true });
writeFileSync(
  path.join(target, "VERSION"),
  `${pkg.version}\n${new Date().toISOString()}\n`,
  "utf8",
);

const legalFiles = ["LICENSE", "NOTICE", "THIRD-PARTY-NOTICES.md"];
for (const file of legalFiles) {
  const sourceFile = path.join(root, file);
  if (existsSync(sourceFile)) {
    cpSync(sourceFile, path.join(target, file));
  }
}

const archive = path.join(outDir, `telegram-bridge-guardian-${pkg.version}.tar.gz`);
try {
  execFileSync("tar", ["-czf", archive, "-C", outDir, "telegram-bridge-guardian"], {
    stdio: "inherit",
  });
  console.log(`Plugin empaquetado: ${archive}`);
} catch {
  console.warn("No se pudo crear el archivo .tar.gz; el directorio copiado sigue disponible.");
}
console.log(`Directorio listo para copiar: ${target}`);
