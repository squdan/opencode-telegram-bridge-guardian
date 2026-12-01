/*
 * Selección por compatibilidad.
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * Los dialectos, módulos y variantes declaran una puntuación de 0 a 1. El
 * analizador elige el máximo, pero nunca convierte una puntuación en permiso:
 * una elección dudosa o un empate produce `unknown`.
 */

export type SupportContext = {
  command: string;
  tokens: readonly string[];
  env: Record<string, string | undefined>;
  workspaceRoot: string;
  cwd: string;
};

export type Scored<T> = {
  value: T;
  score: number;
  reasons: string[];
};

export type SelectionResult<T> = {
  best: T | null;
  score: number;
  ambiguous: boolean;
  alternatives: Scored<T>[];
  reason: string;
};

/**
 * Elige el candidato con mayor puntuación. `minScore` evita elegir una
 * compatibilidad anecdótica; `minMargin` evita desempatar por azar.
 */
export function selectBest<T>(
  candidates: readonly Scored<T>[],
  options: { minScore?: number; minMargin?: number } = {},
): SelectionResult<T> {
  const minScore = options.minScore ?? 0.35;
  const minMargin = options.minMargin ?? 0.05;
  const sorted = [...candidates]
    .filter((candidate) => Number.isFinite(candidate.score) && candidate.score > 0)
    .sort((left, right) => right.score - left.score);
  if (!sorted.length) {
    return { best: null, score: 0, ambiguous: false, alternatives: [], reason: "sin candidatos" };
  }
  const first = sorted[0]!;
  const second = sorted[1];
  const ambiguous = Boolean(second && first.score - second.score < minMargin);
  if (first.score < minScore) {
    return {
      best: null,
      score: first.score,
      ambiguous,
      alternatives: sorted,
      reason: `compatibilidad insuficiente (${Math.round(first.score * 100)}%)`,
    };
  }
  if (ambiguous) {
    return {
      best: null,
      score: first.score,
      ambiguous: true,
      alternatives: sorted,
      reason: `empate de compatibilidad (${Math.round(first.score * 100)}%)`,
    };
  }
  return {
    best: first.value,
    score: first.score,
    ambiguous: false,
    alternatives: sorted.slice(1),
    reason: `compatibilidad ${Math.round(first.score * 100)}%`,
  };
}
