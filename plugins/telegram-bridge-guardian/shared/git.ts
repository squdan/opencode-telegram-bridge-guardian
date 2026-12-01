/*
 * Resolución de la rama Git sin depender del binario cuando sea posible.
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import { execFileSync } from "node:child_process";
import * as fs from "node:fs";
import * as path from "node:path";
import { createLogger } from "./logger";
import { minimalChildEnv } from "./env";

const logger = createLogger();

export function readGitBranchFromFilesystem(startDir: string): string {
  try {
    let currentDir = path.resolve(startDir);
    while (true) {
      const dotGitPath = path.join(currentDir, ".git");
      if (fs.existsSync(dotGitPath)) {
        const stat = fs.statSync(dotGitPath);
        let gitDir = dotGitPath;
        if (stat.isFile()) {
          const pointer = fs.readFileSync(dotGitPath, "utf8").trim();
          const match = pointer.match(/^gitdir:\s*(.+)$/i);
          if (match?.[1]) gitDir = path.resolve(currentDir, match[1].trim());
        }
        const headPath = path.join(gitDir, "HEAD");
        if (fs.existsSync(headPath)) {
          const head = fs.readFileSync(headPath, "utf8").trim();
          const ref = head.match(/^ref:\s*refs\/heads\/(.+)$/i);
          if (ref?.[1]) return ref[1].trim();
          if (/^[a-f0-9]{7,64}$/i.test(head)) return `HEAD@${head.slice(0, 7)}`;
          if (head.startsWith("ref:")) return head.slice(4).trim();
        }
        break;
      }
      const parent = path.dirname(currentDir);
      if (parent === currentDir) break;
      currentDir = parent;
    }
  } catch (error) {
    logger.warn("No se pudo leer .git/HEAD:", error);
  }
  return "";
}

export function resolveGitBranch(workspaceRoot: string): string {
  const fromFs = readGitBranchFromFilesystem(workspaceRoot);
  if (fromFs) return fromFs;
  try {
    const branch = execFileSync("git", ["rev-parse", "--abbrev-ref", "HEAD"], {
      cwd: workspaceRoot,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
      timeout: 1500,
      windowsHide: true,
      // No se heredan secretos del proceso OpenCode.
      env: minimalChildEnv(),
    }).trim();
    if (branch && branch !== "HEAD") return branch;
  } catch {
    // La carpeta puede no ser un repositorio o Git puede no estar instalado.
  }
  return "";
}
