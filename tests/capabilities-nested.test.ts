/*
 * Pruebas de propagación de capacidades a través de shells y wrappers.
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import test from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { analyzeCapabilities, type Capability } from "../plugins/telegram-bridge-guardian/opencode/policy/capabilities.ts";
import { splitShellSegments } from "../plugins/telegram-bridge-guardian/opencode/policy/permission-risk.ts";

const WORKSPACE = "/tmp/guardian-workspace";
const SAFE = fs.mkdtempSync(path.join(os.tmpdir(), "guardian-safe-nested-"));

function caps(command: string, safeRoots: string[] = []): Capability[] {
  return analyzeCapabilities({
    action: "bash",
    command,
    resources: [],
    workspaceRoot: WORKSPACE,
    safeRoots,
  }).capabilities;
}

test("bash -c propaga las capacidades del comando anidado", () => {
  assert.ok(caps("bash -c 'git push origin main'").includes("git.write"));
  assert.ok(caps("bash -c 'git push origin main'").includes("net.outbound"));
  assert.ok(caps("bash -c 'npm install'").includes("pkg.install"));
  assert.ok(caps("bash -c 'curl https://example.com'").includes("net.outbound"));
  assert.ok(caps("bash -c 'rm -rf /tmp/x'").includes("fs.delete"));
});

test("env propaga el comando envuelto", () => {
  assert.ok(caps("env curl https://example.com").includes("net.outbound"));
  assert.ok(caps("env VAR=1 curl https://example.com").includes("net.outbound"));
  assert.ok(caps("env -i curl https://example.com").includes("net.outbound"));
  assert.ok(caps("env VAR=1 curl https://example.com").includes("env.read"));
});

test("wrappers de tiempo y prioridad propagan el comando", () => {
  assert.ok(caps("timeout 5 curl https://example.com").includes("net.outbound"));
  assert.ok(caps("nice -n 5 curl https://example.com").includes("net.outbound"));
  assert.ok(caps("nohup curl https://example.com").includes("net.outbound"));
  assert.ok(caps("stdbuf -o0 curl https://example.com").includes("net.outbound"));
  assert.ok(caps("command curl https://example.com").includes("net.outbound"));
});

test("xargs y find -exec propagan el comando anidado", () => {
  assert.ok(caps("xargs rm").includes("fs.delete"));
  assert.ok(caps("xargs rm").includes("proc.exec"));
  assert.ok(caps("find . -exec rm {} ;").includes("fs.delete"));
  assert.ok(caps("find . -exec npm install ;").includes("pkg.install"));
});

test("escalada de privilegios nunca es autoaprobable", () => {
  for (const command of ["sudo ls", "doas ls", "pkexec ls", "su -c 'ls'"]) {
    const capabilities = caps(command);
    assert.ok(capabilities.includes("unknown"), command);
    assert.ok(capabilities.includes("proc.exec"), command);
  }
});

test("reconoce test runners estándar sin degradarlos a unknown", () => {
  for (const command of [
    "pytest -q",
    "jest --runInBand",
    "go test ./...",
    "cargo test",
    "dotnet test",
    "mvn test",
    "gradle test",
    "make test",
  ]) {
    const capabilities = caps(command);
    assert.ok(capabilities.includes("tests"), command);
    assert.ok(!capabilities.includes("unknown"), command);
  }
});

test("instalar o publicar con estas herramientas no se confunde con tests", () => {
  assert.ok(caps("cargo install ripgrep").includes("pkg.install"));
  assert.ok(caps("dotnet restore").includes("pkg.install"));
  assert.ok(caps("make install").includes("pkg.install"));
});

test("runtime distingue scripts y binarios del workspace de shell inline", () => {
  for (const command of [
    "python app.py",
    "node server.js",
    "bash deploy.sh",
    "./tool",
    "./configure",
    "scripts/build.sh",
    "python -m paquete",
    "java -jar app.jar",
    "julia script.jl",
  ]) {
    const capabilities = caps(command);
    assert.ok(capabilities.includes("runtime"), command);
    assert.ok(!capabilities.includes("proc.exec"), command);
  }

  assert.ok(caps("python -m pytest").includes("tests"));
  assert.ok(!caps("python -m pytest").includes("runtime"));
  assert.ok(caps("python -c 'print(1)'").includes("proc.exec"));
  assert.ok(caps("node -e 'console.log(1)'").includes("proc.exec"));
  assert.ok(caps("bash -c 'rm -rf /tmp/x'").includes("proc.exec"));
  assert.ok(caps("deno eval 'console.log(1)'").includes("proc.exec"));
  assert.ok(caps("deno run --allow-net app.ts").includes("net.outbound"));

  const outside = caps("python /etc/x.py");
  assert.ok(outside.includes("outside.workspace"));
  assert.ok(outside.includes("runtime"));
});

test("reconoce gestores de dependencias y toolchains de otros lenguajes", () => {
  assert.ok(caps("composer require monolog/monolog").includes("pkg.install"));
  assert.ok(caps("bundle install").includes("pkg.install"));
  assert.ok(caps("dart pub get").includes("pkg.install"));
  assert.ok(caps("poetry run pytest").includes("tests"));
  assert.ok(caps("bundle exec rspec").includes("tests"));
  assert.ok(caps("./gradlew test").includes("tests"));
  assert.ok(caps("javac App.java").includes("tests"));
});

test("las rutas seguras no generan outside.workspace pero mantienen el resto", () => {
  const safe = SAFE;
  const read = caps(`cat ${safe}/proyecto/README.md`, [safe]);
  assert.ok(read.includes("fs.read"));
  assert.ok(!read.includes("outside.workspace"));

  const script = caps(`python3 ${safe}/proyecto/script.py`, [safe]);
  assert.ok(script.includes("runtime"));
  assert.ok(!script.includes("outside.workspace"));

  const clone = caps(`git clone https://example.com/repo.git ${safe}/repo`, [safe]);
  assert.ok(clone.includes("git.write"));
  assert.ok(clone.includes("net.outbound"));
  assert.ok(!clone.includes("outside.workspace"));

  const remove = caps(`rm -rf ${safe}/repo`, [safe]);
  assert.ok(remove.includes("fs.delete"));
  assert.ok(!remove.includes("outside.workspace"));

  const secret = caps(`cat ${safe}/.env`, [safe]);
  assert.ok(secret.includes("secrets.read"));
});

test("el anidamiento excesivo se degrada a unknown", () => {
  const command = `${"bash -c '".repeat(6)}cat README.md${"'".repeat(6)}`;
  assert.ok(caps(command).includes("unknown"));
});

test("las tuberías y secuencias de comandos analizados no añaden proc.exec", () => {
  for (const command of [
    "cat README.md | tail -5",
    "cat README.md | grep texto",
    "git diff --check && cat README.md",
    "cat README.md; wc -l README.md",
  ]) {
    const capabilities = caps(command);
    assert.ok(!capabilities.includes("proc.exec"), command);
    assert.ok(!capabilities.includes("unknown"), command);
  }

  assert.ok(caps("cat README.md | sh").includes("proc.exec"));
  assert.ok(caps("cat README.md | xargs sh").includes("proc.exec"));
  assert.ok(caps("cat README.md | bash -c 'rm -rf /'").includes("proc.exec"));
});

test("las redirecciones de file descriptor y /dev/null no cuentan como escritura", () => {
  assert.ok(!caps("echo hola 2>&1").includes("fs.write"));
  assert.ok(!caps("npm test >/dev/null").includes("fs.write"));
  assert.ok(!caps("npm test >/dev/null").includes("outside.workspace"));
  assert.ok(!caps("npm test 2>/dev/null").includes("outside.workspace"));
  assert.ok(caps("npm test > /etc/salida.txt").includes("fs.write"));
  assert.ok(caps("npm test > /etc/salida.txt").includes("outside.workspace"));
});

test("cd dentro de rutas permitidas no es unknown; fuera sí", () => {
  const safe = SAFE;
  const inside = caps(`cd ${safe} && cat README.md`, [safe]);
  assert.ok(inside.includes("fs.read"));
  assert.ok(!inside.includes("unknown"));
  assert.ok(!inside.includes("outside.workspace"));

  const workspace = caps(`cd ${WORKSPACE} && cat README.md`);
  assert.ok(workspace.includes("fs.read"));
  assert.ok(!workspace.includes("unknown"));

  const outside = caps("cd /etc && cat passwd");
  assert.ok(outside.includes("outside.workspace"));

  const noTarget = caps("cd");
  assert.ok(noTarget.includes("outside.workspace"));
});

test("PATH se valida por directorios y $PATH no es una ruta dinámica", () => {
  const safe = caps(`PATH=${SAFE}:$PATH npm test`, [SAFE]);
  assert.ok(safe.includes("tests"));
  assert.ok(!safe.includes("outside.workspace"));
  assert.ok(!safe.includes("unknown"));

  const outside = caps("PATH=/home/usuario/bin:$PATH npm test");
  // Un PATH no declarado es una toolchain, no una ruta de datos: no debe
  // confundirse con outside.workspace.
  assert.ok(outside.includes("env.path"));
  assert.ok(!outside.includes("outside.workspace"));

  const dynamic = caps("PATH=/tmp/$(quien)/bin:$PATH npm test");
  assert.ok(dynamic.includes("unknown"));
});

test("las variables de entorno peligrosas siguen bloqueando", () => {
  const preload = caps("LD_PRELOAD=/tmp/evil.so npm test");
  assert.ok(preload.includes("proc.exec"));
  assert.ok(preload.includes("system.config"));

  const nodeOptions = caps("NODE_OPTIONS='--require /tmp/evil.js' npm test");
  assert.ok(nodeOptions.includes("proc.exec"));
  assert.ok(nodeOptions.includes("system.config"));
});

test("find es una lectura y conserva sus bloqueos específicos", () => {
  const read = caps("find . -type f");
  assert.ok(read.includes("fs.read"));
  assert.ok(!read.includes("unknown"));

  assert.ok(caps("find . -name '*.ts' -delete").includes("fs.delete"));
  assert.ok(caps("find . -name '*.ts' -exec sh -c 'x' \\;").includes("proc.exec"));
});

test("los heredocs no-shell no se segmentan como shell", () => {
  const split = splitShellSegments(
    "python3 - <<'PY'\nfrom pathlib import Path\np.write_text('$HOME *')\nPY\ncat README.md",
  );
  assert.deepEqual(split.segments, ["python3 - <<'PY'", "cat README.md"]);
  assert.equal(split.ambiguous, false);
  assert.match(split.shellText, /python3 - <<'PY'/);
  assert.doesNotMatch(split.shellText, /pathlib/);
  assert.doesNotMatch(split.shellText, /\$HOME/);
});

test("un intérprete con heredoc es proc.exec, no runtime", () => {
  const command = `cd ${WORKSPACE} && python3 - <<'PY'
from pathlib import Path
p=Path('tests/safe-paths.test.ts')
p.write_text(p.read_text().replace('$HOME *', 'x'))
PY
PATH=${SAFE}/bin:$PATH npm test 2>&1 | grep -E "not ok" | head -20`;
  const capabilities = caps(command, [SAFE]);
  assert.ok(capabilities.includes("tests"));
  assert.ok(capabilities.includes("proc.exec"));
  assert.ok(!capabilities.includes("runtime"));
  assert.ok(!capabilities.includes("unknown"));
  assert.ok(!capabilities.includes("outside.workspace"));
});

test("los tres comandos notificados dejan de producir unknown/runtime", () => {
  const commands = [
    `cd ${WORKSPACE} && python3 - <<'PY'
from pathlib import Path
p=Path('tests/safe-paths.test.ts')
s=p.read_text().replace('resolveSafeRoots(["\\\\WSL$\\\\Ubuntu\\\\home\\\\*"])', 'x')
p.write_text(s)
PY
grep -n "const unc" tests/safe-paths.test.ts && PATH=${SAFE}/bin:$PATH npm test 2>&1 | grep -E "not ok|# (tests|pass|fail)" | head -20`,
    `cd ${WORKSPACE} && python3 - <<'PY'
from pathlib import Path
p=Path('package.json'); s=p.read_text()
s=s.replace('tests/a.ts tests/b.ts', 'tests/a.ts tests/b.ts tests/c.ts')
p.write_text(s)
PY
PATH=${SAFE}/bin:$PATH npm test 2>&1 | grep -E "not ok|# (tests|pass|fail)" | head -20`,
    `cd ${WORKSPACE} && python3 - <<'PY'
from pathlib import Path
p=Path('plugins/telegram-bridge-guardian/telegram/infrastructure/polling.ts')
s=p.read_text().replace('const a = "x"', 'const a = "y"')
p.write_text(s)
PY
PATH=${SAFE}/bin:$PATH npm test 2>&1 | grep -E "not ok|# (tests|pass|fail)" | head -20`,
  ];

  for (const command of commands) {
    const capabilities = caps(command, [SAFE]);
    assert.ok(capabilities.includes("tests"), command);
    assert.ok(capabilities.includes("proc.exec"), command);
    assert.ok(!capabilities.includes("unknown"), command);
    assert.ok(!capabilities.includes("runtime"), command);
    assert.ok(!capabilities.includes("outside.workspace"), command);
  }
});

test("un heredoc enviado a un shell se analiza como shell", () => {
  const direct = caps("bash <<'EOF'\nrm -rf /tmp/x\nEOF");
  assert.ok(direct.includes("proc.exec"));
  assert.ok(direct.includes("fs.delete"));

  const piped = caps("cat <<'EOF' | bash\nrm -rf /tmp/x\nEOF");
  assert.ok(piped.includes("proc.exec"));
  assert.ok(piped.includes("fs.delete"));
});

test("cat con heredoc es lectura y una redirección sigue siendo escritura", () => {
  const read = caps("cat <<'EOF'\n$HOME *\nEOF");
  assert.deepEqual(read, ["fs.read"]);

  const write = caps("cat <<'EOF' > out.txt\nhola\nEOF");
  assert.ok(write.includes("fs.read"));
  assert.ok(write.includes("fs.write"));
});

test("python3 con redirección de script es runtime; con stdin es proc.exec", () => {
  const runtime = caps("python3 < script.py");
  assert.ok(runtime.includes("runtime"));
  assert.ok(!runtime.includes("proc.exec"));

  const inline = caps("python3 -");
  assert.ok(inline.includes("proc.exec"));
  assert.ok(!inline.includes("runtime"));
});
