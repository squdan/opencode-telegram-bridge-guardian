/*
 * API pública del análisis genérico de comandos.
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * Cualquier adaptador (OpenCode, CLI, otra interfaz) puede llamar a `analyze()`
 * sin depender de Telegram ni del runtime del plugin.
 */
export { analyze } from "./analysis/analyzer";
export type {
  AnalysisLimits,
  AnalysisRequest,
  AnalysisResult,
  AnalysisSelection,
  Capability,
  Finding,
  Objective,
  ObjectiveKind,
  Platform,
  ReasonCode,
  ReasonParams,
  RiskLevel,
  SelectionCandidate,
  TargetKind,
  Verdict,
} from "./model";
export {
  CAPABILITY_DESCRIPTORS,
  DEFAULT_LIMITS,
  RISK_ORDER,
  capabilityDescriptor,
  isCapability,
  isStructuralCapability,
  maxRisk,
} from "./model";
export { commandRegistry, CommandRegistry } from "./registry/registry";
export type {
  CommandContext,
  CommandSpec,
  DelegationSpec,
  OptionSpec,
  OptionValueRole,
  PositionalSpec,
} from "./registry/types";
export { registerCatalog, catalogErrors } from "./catalog/index.ts";
export {
  containmentOf,
  isBenignExpansion,
  isDynamicValue,
  isExplicitPathToken,
  isHomePath,
  isInsideWorkspace,
  isNullDevicePath,
  isOutsideWorkspacePath,
  isSecretPath,
  isWildcardValue,
  stripPathExpansion,
  stripQuotes,
  type Containment,
} from "./paths/containment";
export { POSIX_DIALECT, PosixDialect } from "./dialects/posix";
export { POWERSHELL_DIALECT, PowerShellDialect } from "./dialects/powershell";
export { PWSH_DIALECT, PwshDialect } from "./dialects/pwsh";
export { CMD_DIALECT, CmdDialect } from "./dialects/cmd";
export { FISH_DIALECT, FishDialect } from "./dialects/fish";
export { CSH_DIALECT, CshDialect } from "./dialects/csh";
export { NUSHELL_DIALECT, NushellDialect } from "./dialects/nushell";
export { DialectRegistry } from "./dialects/registry";
export type { DialectId, ShellDialect } from "./dialects/types";
export {
  POSIX_PATH_SEMANTICS,
  WIN32_PATH_SEMANTICS,
  WSL_PATH_SEMANTICS,
  CYGWIN_PATH_SEMANTICS,
  MSYS_PATH_SEMANTICS,
  isKnownPlatform,
  pathSemanticsFor,
  type PathSemantics,
  type PathStyle,
} from "./paths/semantics";
export {
  defaultDialectFor,
  detectPlatform,
  detectShellHint,
  normalizePlatform,
  platformFamily,
  type PlatformFamily,
} from "./paths/platform";
export {
  ALL_PLATFORMS,
  ANDROID_PLATFORMS,
  BSD_PLATFORMS,
  CYGWIN_PLATFORMS,
  CMD_PLATFORMS,
  DARWIN_PLATFORMS,
  LINUX_PLATFORMS,
  MSYS_PLATFORMS,
  POSIX_NATIVE_PLATFORMS,
  POSIX_PLATFORMS,
  WINDOWS_PLATFORMS,
  WSL_PLATFORMS,
} from "./paths/platform-groups";
export {
  executableSuffixesFor,
  isUserDirectoryValue,
  platformProfileFor,
  USER_DIRECTORY_VARS,
  type PlatformProfile,
} from "./paths/profile";
export { selectBest, type Scored, type SelectionResult, type SupportContext } from "./selection/support";
export type { AnalysisDependencies } from "./analysis/analyzer";
export { createDefaultAnalysisDependencies } from "./analysis/analyzer";
export { lex } from "./syntax/lexer";
export { parse } from "./syntax/parser";
export {
  extractHeredocs,
  splitShellSegments,
  tokenize,
} from "./syntax/heredocs";
export type { AstNode, Assignment, ParseResult, Redirect, Word } from "./syntax/ast";
