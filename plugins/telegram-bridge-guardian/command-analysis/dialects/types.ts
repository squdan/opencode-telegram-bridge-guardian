/*
 * Contrato de dialecto de shell.
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * Un dialecto encapsula lexer/parser, semántica de rutas y detección. El
 * analizador no conoce dialectos concretos: los recibe de un registro.
 */
import type { ParseResult } from "../syntax/ast";
import type { PathSemantics, Platform } from "../paths/semantics";
import type { AnalysisLimits } from "../model";

export type { DialectId } from "../model";

export type SegmentResult = {
  segments: string[];
  ambiguous: boolean;
  shellText: string;
};

export interface ShellDialect {
  readonly id: string;
  readonly aliases?: readonly string[];
  readonly family?: string;
  readonly platforms: readonly Platform[];
  readonly paths: PathSemantics;
  /** Semántica de rutas efectiva para la plataforma analizada. */
  pathsFor?(platform?: Platform): PathSemantics;
  parse(text: string, limits: AnalysisLimits): ParseResult;
  segments(command: string): SegmentResult;
  /** Confianza de 0 a 1 de que el texto pertenece a este dialecto. */
  detect(text: string, platform?: Platform, hint?: string): number;
  /** Compatibilidad estimada de 0 a 1; el analizador elige el máximo. */
  support(text: string, platform?: Platform, hint?: string): number;
}
