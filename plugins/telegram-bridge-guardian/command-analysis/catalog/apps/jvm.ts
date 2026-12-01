/*
 * Aplicaciones de la JVM: java, javac, Maven, Gradle y SBT.
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * Una aplicación se define una sola vez y se resuelve con cualquier dialecto
 * (posix, cmd, powershell...). El dialecto decide la sintaxis; este módulo
 * decide las capacidades, las fases y los ficheros de build.
 */
import type { CommandSpec } from "../../registry/types";
import type { Word } from "../../syntax/ast";
import { nonOptionWords } from "../util";

type Handler = NonNullable<CommandSpec["handler"]>;
type Context = Parameters<Handler>[0];

const JAVA_OPTIONS_WITH_VALUE = [
  "-cp",
  "-classpath",
  "--class-path",
  "-p",
  "--module-path",
  "--module-source-path",
  "--add-modules",
  "--add-exports",
  "--add-opens",
  "--add-reads",
  "--patch-module",
  "--upgrade-module-path",
  "--limit-modules",
  "-m",
  "--module",
  "--source",
  "-jar",
];

const JAVAC_OPTIONS_WITH_VALUE = [
  "-d",
  "-cp",
  "-classpath",
  "--class-path",
  "-sourcepath",
  "--source-path",
  "-p",
  "--module-path",
  "--module-source-path",
  "--release",
  "-source",
  "-target",
  "--system",
  "--processor-path",
  "-processorpath",
  "-s",
  "-h",
  "--default-module-for-created-files",
  "--module-version",
];

const MAVEN_OPTIONS_WITH_VALUE = [
  "-f",
  "--file",
  "-s",
  "--settings",
  "-gs",
  "--global-settings",
  "-pl",
  "--projects",
  "-rf",
  "--resume-from",
  "-T",
  "--threads",
  "-l",
  "--log-file",
];

const GRADLE_OPTIONS_WITH_VALUE = [
  "-p",
  "--project-dir",
  "-b",
  "--build-file",
  "-c",
  "--settings-file",
  "-I",
  "--init-script",
  "--include-build",
  "--project-cache-dir",
];

function hasAny(args: Word[], names: string[]): boolean {
  return args.some((word) => names.includes(word.text.toLowerCase()));
}

function words(args: Word[], optionsWithValue: string[] = []): string[] {
  return nonOptionWords(args, optionsWithValue).map((word) => word.text);
}

function readBuildFile(ctx: Context, file: string): void {
  ctx.inspectPath(file, "read", `configuración de build (${file})`);
}

function javaSpec(): CommandSpec {
  return {
    id: "java",
    summary: "Runtime de Java",
    handler: (ctx) => {
      if (hasAny(ctx.args, ["-version", "--version", "-help", "--help", "-?"])) {
        ctx.add("system.info", "bajo", "consulta la versión o ayuda de Java");
        return;
      }
      for (const word of ctx.args) {
        if (word.text.startsWith("@")) {
          ctx.inspectPath(word.text.slice(1), "read", "argfile de Java");
        }
      }
      const jar = ctx.optionValue(["-jar"]);
      if (jar) {
        ctx.inspectPath(jar, "read", "jar de Java");
        ctx.add("runtime", "medio", "ejecuta una aplicación Java");
        ctx.objective("execute", `Ejecutar el jar ${jar}`, [jar]);
        return;
      }
      for (const option of ["-cp", "-classpath", "--class-path", "-p", "--module-path"]) {
        const value = ctx.optionValue([option]);
        if (!value) continue;
        for (const entry of value.split(ctx.paths.pathListSeparator)) {
          if (entry) ctx.inspectPath(entry, "read", `classpath de Java (${option})`);
        }
      }
      const main = nonOptionWords(ctx.args, JAVA_OPTIONS_WITH_VALUE)[0];
      if (main) {
        ctx.add("runtime", "medio", `ejecuta una clase Java (${main.text})`, {
          target: main.text,
          targetKind: "command",
        });
        ctx.objective("execute", `Ejecutar la clase ${main.text}`);
        return;
      }
      ctx.add("system.info", "bajo", "Java sin clase principal ni jar");
    },
  };
}

function javacSpec(): CommandSpec {
  return {
    id: "javac",
    summary: "Compilador de Java",
    handler: (ctx) => {
      if (hasAny(ctx.args, ["-version", "--version", "-help", "--help", "-?"])) {
        ctx.add("system.info", "bajo", "consulta la versión o ayuda de javac");
        return;
      }
      ctx.add("tests", "medio", "compila Java");
      ctx.add("fs.write", "medio", "javac escribe clases compiladas");
      ctx.objective("build", "Compilar Java con javac");
      for (const option of ["-d", "-s", "-h"]) {
        const value = ctx.optionValue([option]);
        if (value) ctx.inspectPath(value, "write", `salida de javac (${option})`);
      }
      for (const option of ["-cp", "-classpath", "--class-path", "-sourcepath", "--source-path", "-p", "--module-path"]) {
        const value = ctx.optionValue([option]);
        if (!value) continue;
        for (const entry of value.split(ctx.paths.pathListSeparator)) {
          if (entry) ctx.inspectPath(entry, "read", `classpath de javac (${option})`);
        }
      }
      for (const word of ctx.args) {
        if (word.text.startsWith("@")) {
          ctx.inspectPath(word.text.slice(1), "read", "argfile de javac");
        }
      }
      for (const word of nonOptionWords(ctx.args, JAVAC_OPTIONS_WITH_VALUE)) {
        if (word.text.endsWith(".java")) {
          ctx.inspectPath(word.text, "read", "fuente de Java");
        }
      }
    },
  };
}

function mavenSpec(id: string): CommandSpec {
  return {
    id,
    summary: "Maven",
    aliases: id === "mvn" ? ["mvnw"] : undefined,
    handler: (ctx) => {
      if (hasAny(ctx.args, ["-version", "--version", "-v", "-help", "--help", "-h"])) {
        ctx.add("system.info", "bajo", "consulta la versión o ayuda de Maven");
        return;
      }
      const pom = ctx.optionValue(["-f", "--file"]);
      if (pom) ctx.inspectPath(pom, "read", "POM de Maven");
      const settings = ctx.optionValue(["-s", "--settings"]);
      if (settings) ctx.inspectPath(settings, "read", "settings.xml de Maven");
      const globalSettings = ctx.optionValue(["-gs", "--global-settings"]);
      if (globalSettings) ctx.inspectPath(globalSettings, "read", "settings.xml global de Maven");
      if (!pom) readBuildFile(ctx, "pom.xml");

      const goals = words(ctx.args, MAVEN_OPTIONS_WITH_VALUE)
        .map((word) => word.toLowerCase())
        .filter((word) => !word.startsWith("-"));
      if (!goals.length) {
        ctx.add("runtime", "medio", "ejecuta Maven");
        ctx.add("unknown", "medio", "Maven sin fase ni goal");
        return;
      }
      for (const goal of goals) {
        if (goal === "clean") {
          ctx.add("fs.delete", "medio", "Maven clean elimina el directorio target");
          continue;
        }
        if (["test", "integration-test", "verify", "test-compile"].includes(goal)) {
          ctx.add("tests", "medio", `ejecuta tests de Maven (${goal})`);
          continue;
        }
        if (["compile", "package", "prepare-package"].includes(goal)) {
          ctx.add("tests", "medio", `compila o empaqueta con Maven (${goal})`);
          ctx.add("fs.write", "medio", "Maven escribe artefactos en target");
          continue;
        }
        if (goal === "install") {
          ctx.add("pkg.install", "medio", "Maven install publica en el repositorio local");
          continue;
        }
        if (goal === "deploy") {
          ctx.add("pkg.publish", "crítico", "Maven deploy publica en un repositorio remoto");
          ctx.deny("publica artefactos en un repositorio remoto");
          continue;
        }
        if (goal === "site" || goal === "site-deploy") {
          ctx.add("tests", "bajo", `genera documentación con Maven (${goal})`);
          continue;
        }
        if (["validate", "initialize", "generate-sources", "process-sources", "generate-resources", "process-resources", "process-classes", "generate-test-sources", "process-test-sources", "generate-test-resources", "process-test-resources", "process-test-classes"].includes(goal)) {
          ctx.add("tests", "bajo", `fase de build de Maven (${goal})`);
          continue;
        }
        if (goal.startsWith("dependency:")) {
          if (["dependency:tree", "dependency:list", "dependency:analyze"].includes(goal)) {
            ctx.add("pkg.read", "bajo", `consulta dependencias (${goal})`);
          } else {
            ctx.add("pkg.install", "medio", `resuelve o copia dependencias (${goal})`);
          }
          continue;
        }
        if (goal.startsWith("exec:")) {
          ctx.add("proc.exec", "alto", `ejecuta un comando desde Maven (${goal})`);
          continue;
        }
        if (goal.startsWith("surefire:") || goal.startsWith("failsafe:")) {
          ctx.add("tests", "medio", `ejecuta tests con Maven (${goal})`);
          continue;
        }
        if (goal.startsWith("release:")) {
          ctx.add("pkg.publish", "crítico", `prepara o publica una release (${goal})`);
          ctx.deny("publica una release en un repositorio remoto");
          continue;
        }
        if (goal.startsWith("archetype:")) {
          ctx.add("fs.write", "medio", `genera un proyecto desde un arquetipo (${goal})`);
          continue;
        }
        if (goal.startsWith("help:")) {
          ctx.add("system.info", "bajo", `consulta ayuda de Maven (${goal})`);
          continue;
        }
        ctx.add("runtime", "medio", "ejecuta Maven");
        ctx.add("unknown", "medio", `fase o goal de Maven no analizado (${goal})`);
      }
      ctx.objective("build", "Ejecutar Maven");
    },
  };
}

function gradleSpec(id: string): CommandSpec {
  return {
    id,
    summary: "Gradle",
    aliases: id === "gradle" ? ["gradlew"] : undefined,
    handler: (ctx) => {
      if (hasAny(ctx.args, ["-version", "--version", "-v", "-help", "--help", "-h", "-?"])) {
        ctx.add("system.info", "bajo", "consulta la versión o ayuda de Gradle");
        return;
      }
      const projectDir = ctx.optionValue(["-p", "--project-dir"]);
      if (projectDir) ctx.inspectPath(projectDir, "read", "directorio del proyecto Gradle");
      const buildFile = ctx.optionValue(["-b", "--build-file"]);
      if (buildFile) ctx.inspectPath(buildFile, "read", "build file de Gradle");
      const settingsFile = ctx.optionValue(["-c", "--settings-file"]);
      if (settingsFile) ctx.inspectPath(settingsFile, "read", "settings file de Gradle");
      const initScript = ctx.optionValue(["-I", "--init-script"]);
      if (initScript) ctx.inspectPath(initScript, "read", "init script de Gradle");
      for (const file of ["build.gradle", "build.gradle.kts", "settings.gradle", "settings.gradle.kts", "gradle.properties"]) {
        if (buildFile && file === "build.gradle") continue;
        readBuildFile(ctx, file);
      }

      const tasks = words(ctx.args, GRADLE_OPTIONS_WITH_VALUE).filter((word) => !word.startsWith("-"));
      if (!tasks.length) {
        ctx.add("runtime", "medio", "ejecuta Gradle");
        ctx.add("unknown", "medio", "Gradle sin tarea");
        return;
      }
      for (const rawTask of tasks) {
        const task = rawTask.toLowerCase();
        if (task === "clean") {
          ctx.add("fs.delete", "medio", "Gradle clean elimina el directorio build");
          continue;
        }
        if (["test", "check", "integrationtest"].includes(task)) {
          ctx.add("tests", "medio", `ejecuta tests de Gradle (${task})`);
          continue;
        }
        if (["build", "assemble", "jar", "war", "classes", "compilejava", "compilekotlin", "bootjar"].includes(task)) {
          ctx.add("tests", "medio", `compila o empaqueta con Gradle (${task})`);
          ctx.add("fs.write", "medio", "Gradle escribe artefactos en build");
          continue;
        }
        if (task === "publish") {
          ctx.add("pkg.publish", "crítico", "Gradle publish publica en un repositorio remoto");
          ctx.deny("publica artefactos en un repositorio remoto");
          continue;
        }
        if (task === "publishtomavenlocal") {
          ctx.add("pkg.install", "medio", "Gradle publica en el repositorio local");
          continue;
        }
        if (["run", "bootrun", "exec"].includes(task)) {
          ctx.add("runtime", "medio", `ejecuta la aplicación con Gradle (${task})`);
          continue;
        }
        if (["tasks", "projects", "dependencies", "dependencyinsight", "properties", "model", "help"].includes(task)) {
          ctx.add("system.info", "bajo", `consulta información del proyecto Gradle (${task})`);
          continue;
        }
        ctx.add("runtime", "medio", "ejecuta Gradle");
        ctx.add("unknown", "medio", `tarea de Gradle no analizada (${task})`);
      }
      ctx.objective("build", "Ejecutar Gradle");
    },
  };
}

function sbtSpec(): CommandSpec {
  return {
    id: "sbt",
    summary: "SBT",
    handler: (ctx) => {
      if (hasAny(ctx.args, ["--version", "-version", "-help", "--help", "-h"])) {
        ctx.add("system.info", "bajo", "consulta la versión o ayuda de SBT");
        return;
      }
      for (const file of ["build.sbt", "project/build.properties"]) {
        readBuildFile(ctx, file);
      }
      const tasks = words(ctx.args).filter((word) => !word.startsWith("-"));
      if (!tasks.length) {
        ctx.add("runtime", "medio", "ejecuta SBT");
        ctx.add("unknown", "medio", "SBT sin tarea");
        return;
      }
      for (const rawTask of tasks) {
        const task = rawTask.toLowerCase();
        if (task === "test") {
          ctx.add("tests", "medio", "ejecuta tests de SBT");
          continue;
        }
        if (["compile", "package", "assembly", "stage"].includes(task)) {
          ctx.add("tests", "medio", `compila o empaqueta con SBT (${task})`);
          ctx.add("fs.write", "medio", "SBT escribe artefactos en target");
          continue;
        }
        if (task === "publish" || task === "publishsigned") {
          ctx.add("pkg.publish", "crítico", `SBT publica en un repositorio remoto (${task})`);
          ctx.deny("publica artefactos en un repositorio remoto");
          continue;
        }
        if (task === "publishlocal") {
          ctx.add("pkg.install", "medio", "SBT publica en el repositorio local");
          continue;
        }
        if (["run", "runmain", "console"].includes(task)) {
          ctx.add("runtime", "medio", `ejecuta la aplicación con SBT (${task})`);
          continue;
        }
        ctx.add("runtime", "medio", "ejecuta SBT");
        ctx.add("unknown", "medio", `tarea de SBT no analizada (${task})`);
      }
      ctx.objective("build", "Ejecutar SBT");
    },
  };
}

export const jvmSpecs: CommandSpec[] = [
  javaSpec(),
  javacSpec(),
  mavenSpec("mvn"),
  gradleSpec("gradle"),
  sbtSpec(),
];
