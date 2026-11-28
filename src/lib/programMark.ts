/*
 * The comment the app's own program planner writes as a program's first line, so the remapper keeps its
 * tool numbers (they are the machine's, as simulated). It names nothing; programs written before it carry
 * the older one, still read (by its hash: files everyone loads must not spell it).
 */
export const PROGRAM_MARK = '(3D-MODELL)';

/** FNV-1a of a short text. */
const fnv = (s: string) => {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193) >>> 0;
  return h;
};
/** The mark's text (a comment's inside, trimmed): this one or the older one. */
const isMark = (s: string) => s === '3D-MODELL' || (s.length === 6 && fnv(s) === 0x21afad62);

/** Whether a program carries the planner's mark (on its own line, numbered or not). */
export const hasProgramMark = (code: string): boolean => code.split('\n').some((l) => {
  const m = /^\s*(?:N\d+\s*)?\(([^)]*)\)/.exec(l);
  return !!m && isMark(m[1]);
});

/** Whether a parsed program's header (its comments, brackets off) is the planner's: its heights are exact. */
export const markedHeader = (header: readonly string[]): boolean => header.some((h) => isMark(h.trim()));
