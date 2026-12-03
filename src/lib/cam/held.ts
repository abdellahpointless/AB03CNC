import type { CamInput } from './program';

/**
 * Clamping i (0-based) held as the operator asked by hand (you, 2026-12-03, A094): any of its hold choices in the
 * request (its parallels, jaw rest, step, stop, spacers or turn). The vise check's verdict on such a clamping is the
 * operator's to overrule: it no longer locks the program (CamAiResult: held).
 */
export const heldByHand = (input: Pick<CamInput, 'clamps' | 'jawRests' | 'steps' | 'stops' | 'spacersY' | 'spacersYp' | 'turns' | 'frames'>, i: number): boolean =>
  [input.clamps, input.jawRests, input.steps, input.stops, input.spacersY, input.spacersYp, input.turns, input.frames].some((a) => a?.[i] !== undefined && a[i] !== null);
