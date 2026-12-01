/*
 * Aplicaciones JVM: java, javac, Maven, Gradle y SBT.
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import test from "node:test";
import assert from "node:assert/strict";
import {
  analyze,
  catalogErrors,
  commandRegistry,
  type Capability,
} from "../plugins/telegram-bridge-guardian/command-analysis/index.ts";

const POSIX_WORKSPACE = "/tmp/opencode/guardian-workspace";
const WINDOWS_WORKSPACE = String.raw`C:\proyecto`;

function run(command: string, platform = "linux", shell = "bash") {
  return analyze({
    action: "bash",
    command,
    resources: [],
    workspaceRoot: platform === "win32" ? WINDOWS_WORKSPACE : POSIX_WORKSPACE,
    platform,
    shell,
  });
}

function caps(command: string, platform = "linux", shell = "bash"): Capability[] {
  return run(command, platform, shell).capabilities;
}

test("el catálogo JVM se registra sin errores y resuelve alias", () => {
  assert.deepEqual(catalogErrors(), []);
  assert.equal(commandRegistry.resolve("java", "linux", "posix")?.summary, "Runtime de Java");
  assert.equal(commandRegistry.resolve("javac", "linux", "posix")?.summary, "Compilador de Java");
  assert.equal(commandRegistry.resolve("mvn", "linux", "posix")?.summary, "Maven");
  assert.equal(commandRegistry.resolve("mvnw", "linux", "posix")?.id, "mvn");
  assert.equal(commandRegistry.resolve("gradle", "linux", "posix")?.summary, "Gradle");
  assert.equal(commandRegistry.resolve("gradlew", "linux", "posix")?.id, "gradle");
  assert.equal(commandRegistry.resolve("sbt", "linux", "posix")?.summary, "SBT");
});

test("java distingue runtime, jar, classpath y versión", () => {
  const jar = run("java -jar app.jar");
  assert.ok(jar.capabilities.includes("runtime"));
  assert.ok(jar.capabilities.includes("fs.read"));
  assert.ok(!jar.capabilities.includes("unknown"));

  const classpath = run("java -cp lib/a.jar:lib/b.jar com.example.Main");
  assert.ok(classpath.capabilities.includes("runtime"));
  assert.ok(classpath.capabilities.includes("fs.read"));
  assert.ok(!classpath.capabilities.includes("unknown"));

  const version = run("java --version");
  assert.ok(version.capabilities.includes("system.info"));
  assert.ok(!version.capabilities.includes("runtime"));
});

test("javac marca compilación, escritura y lectura de fuentes", () => {
  const result = run("javac -d build src/Main.java");
  assert.ok(result.capabilities.includes("tests"));
  assert.ok(result.capabilities.includes("fs.write"));
  assert.ok(result.capabilities.includes("fs.read"));
  assert.ok(!result.capabilities.includes("unknown"));
});

test("Maven modela fases, goals, POM y publicación", () => {
  assert.ok(caps("mvn test").includes("tests"));
  assert.ok(caps("mvn package").includes("tests"));
  assert.ok(caps("mvn install").includes("pkg.install"));
  assert.ok(caps("mvn clean").includes("fs.delete"));
  assert.ok(caps("mvn dependency:tree").includes("pkg.read"));
  assert.ok(caps("mvn -f pom.xml test").includes("fs.read"));
  assert.ok(!caps("mvn -f pom.xml test").includes("unknown"));

  const deploy = run("mvn deploy");
  assert.ok(deploy.capabilities.includes("pkg.publish"));
  assert.equal(deploy.verdict, "deny");

  assert.ok(caps("mvn tarea-inexistente").includes("unknown"));
  assert.ok(caps("mvn tarea-inexistente").includes("runtime"));
});

test("Gradle modela tareas, build files y publicación", () => {
  assert.ok(caps("gradle build").includes("tests"));
  assert.ok(caps("gradle test").includes("tests"));
  assert.ok(caps("gradle clean").includes("fs.delete"));
  assert.ok(caps("gradle publishToMavenLocal").includes("pkg.install"));
  assert.ok(caps("gradle -p sub build").includes("tests"));
  assert.ok(!caps("gradle -p sub build").includes("unknown"));
  assert.ok(caps("gradlew build").includes("tests"));

  const publish = run("gradle publish");
  assert.ok(publish.capabilities.includes("pkg.publish"));
  assert.equal(publish.verdict, "deny");

  assert.ok(caps("gradle tarea-inexistente").includes("unknown"));
  assert.ok(caps("gradle tarea-inexistente").includes("runtime"));
  assert.ok(caps("gradle --version").includes("system.info"));
});

test("SBT cubre test, package y publicación", () => {
  assert.ok(caps("sbt test").includes("tests"));
  assert.ok(caps("sbt package").includes("tests"));
  assert.ok(caps("sbt publishLocal").includes("pkg.install"));
  const publish = run("sbt publish");
  assert.ok(publish.capabilities.includes("pkg.publish"));
  assert.equal(publish.verdict, "deny");

  assert.ok(caps("sbt tarea-inexistente").includes("unknown"));
  assert.ok(caps("sbt tarea-inexistente").includes("runtime"));
});

test("las mismas aplicaciones funcionan bajo cmd en Windows", () => {
  for (const command of ["java -jar app.jar", "mvn test", "gradle build", "sbt test"]) {
    const result = run(command, "win32", "cmd");
    assert.ok(!result.capabilities.includes("unknown"), `${command}: ${result.capabilities.join(",")}`);
  }
});
