import type { Family, TemplateKind } from './templates';

/*
 * The shop's own changes to CAM AI's tool database (item 20, the Tool database dialog), kept in the country's
 * database (worker/routes/lab.ts) and checked there and here again before the planner sees them (tools.ts,
 * catalog). A template tool can be removed, or given its own cutting data per kind of operation; a tool can be
 * added, of the types the planner plans with. Saved values are never taken as a template's own: they are
 * checked as values typed into the tool inspector are (cutData: within the machine, unsafe when too much).
 */

export const FAMILIES: Family[] = ['ALU', 'POM', 'FH'];
/** Tool code suffix per family, as in the programs (SF_08.00_044_000_KS). */
export const SUFFIX: Record<Family, string> = { ALU: 'ALHS', POM: 'KS', FH: 'FH' };
/**
 * What may be added, with its shape field: the types the planner plans with (program.ts: end mills, the face
 * mill, drills, the centre drill, the 45° graver that cuts chamfers, the corner-rounding mill: its radius, from its Ø
 * by udmShape). Ball, T-slot mills, reamers and countersinks are shown, never added: the planner does not plan with them.
 */
export const ADDABLE: Record<string, string> = { SF: '000', SFH: '000', MK: '000', SB: '000', ZB: '000', ST: 'G45', UDM: 'R' };
/** The operations an added tool of each type does (the rows of its cutting data). */
export const KINDS_OF: Record<string, TemplateKind[]> = { SF: ['contour', 'pocket', 'finish'], SFH: ['contour', 'pocket'], MK: ['face'], SB: ['drill'], ZB: ['centre'], ST: ['chamfer'], UDM: ['radius'] };
/**
 * A corner-rounding mill's radius as its code writes it, by the shop's sizes Ø = 2R + 6 (UDM_12.00_030_R03; Ø10 is the
 * R2). shortcut: no other size series; a radius field in the dialog when the shop has one.
 */
const udmShape = (d: number) => `R${(d - 6) / 2 < 10 ? '0' : ''}${(d - 6) / 2}`;
export const KINDS: TemplateKind[] = ['face', 'contour', 'pocket', 'finish', 'drill', 'centre', 'spot', 'ream', 'counterbore', 'chamfer', 'deburr', 'engrave', 'countersink', 'radius', 'tslot', 'ball'];

/** Spindle (rpm), feed (mm/min), step-over and depth per pass (mm); unset: the template's. */
export interface DbCut {
  s?: number;
  f?: number;
  ae?: number;
  ap?: number;
}
export interface DbTool {
  removed?: boolean;
  /** Switched off by the shop: kept here, never planned with (item 14). */
  off?: true;
  /** Roughing only (never a finishing pass) or finishing first for its Ø; unset: both (item 14). */
  role?: 'rough' | 'finish';
  cuts?: Partial<Record<TemplateKind, DbCut>>;
  /**
   * Its fast cutting conditions (you, 2026-11-30: the Fast button), per material of its family and per kind of
   * operation: used instead of `cuts` and the template's when a program is made fast, where set.
   */
  fast?: Partial<Record<string, Partial<Record<TemplateKind, DbCut>>>>;
  /** A tool the shop added: its type, Ø and length out of the holder (mm). */
  added?: { type: string; d: number; length: number };
}
/** Per family, per tool code. */
export type ToolDb = Partial<Record<Family, Record<string, DbTool>>>;

/** The materials of each family (tools.ts FAMILY): a tool's fast cutting conditions are kept per material. */
export const MATERIALS_OF: Record<Family, string[]> = { ALU: ['ALU', 'MS', 'PCGF'], POM: ['POM', 'PEEK'], FH: ['FH', 'EPO', 'RESOPAL'] };

const RANGE: Record<keyof DbCut, [number, number]> = { s: [100, 60000], f: [1, 30000], ae: [0.01, 100], ap: [0.01, 100] };
// Written into the programs' tool comments: letters, digits, dots and underscores only.
const CODE = /^[A-Z]{2,3}_\d{2,3}\.\d{2}_\d{3}_[A-Z0-9.]{1,5}_(ALHS|KS|FH)$/;

export const codeOf = (type: string, d: number, length: number, fam: Family) =>
  `${type}_${d.toFixed(2).padStart(5, '0')}_${String(Math.round(length)).padStart(3, '0')}_${type === 'UDM' ? udmShape(d) : (ADDABLE[type] ?? '000')}_${SUFFIX[fam]}`;

/** The tool database's search as typed: a Ø as the list writes it ("Ø8", "ø8", "D8") is the 8; codes as they are. */
export const searchNeedle = (q: string) => q.trim().toUpperCase().replace(/^(Ø|D(?=\d))\s*/, '').replace(',', '.');

const inRange = (v: unknown, [lo, hi]: [number, number]): v is number => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi;

/** A stored tool as the planner may take it (unknown fields dropped), or null: anything unknown or out of range. */
export function cleanDbTool(fam: unknown, code: unknown, raw: unknown): DbTool | null {
  if (!FAMILIES.includes(fam as Family) || typeof code !== 'string' || !CODE.test(code) || !raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const out: DbTool = {};
  if (r.removed !== undefined) {
    if (r.removed !== true || r.cuts !== undefined || r.fast !== undefined || r.added !== undefined || r.off !== undefined || r.role !== undefined) return null;
    return { removed: true };
  }
  if (r.off !== undefined) {
    if (r.off !== true) return null;
    out.off = true;
  }
  if (r.role !== undefined) {
    if (r.role !== 'rough' && r.role !== 'finish') return null;
    out.role = r.role;
  }
  if (r.added !== undefined) {
    const a = r.added as Record<string, unknown> | null;
    if (!a || typeof a !== 'object' || typeof a.type !== 'string' || !(a.type in ADDABLE) || !inRange(a.d, [a.type === 'UDM' ? 7 : 0.5, 160]) || !inRange(a.length, [5, 300])) return null;
    if (codeOf(a.type, a.d, a.length, fam as Family) !== code) return null;
    out.added = { type: a.type, d: a.d, length: Math.round(a.length) };
  }
  if (r.cuts !== undefined) {
    const cuts = cleanCuts(r.cuts);
    if (cuts === null) return null;
    if (cuts) out.cuts = cuts;
  }
  if (r.fast !== undefined) {
    if (!r.fast || typeof r.fast !== 'object') return null;
    const fast: NonNullable<DbTool['fast']> = {};
    for (const [mat, c] of Object.entries(r.fast as Record<string, unknown>)) {
      if (!MATERIALS_OF[fam as Family].includes(mat)) return null;
      const cuts = cleanCuts(c);
      if (cuts === null) return null;
      if (cuts) fast[mat] = cuts;
    }
    if (Object.keys(fast).length) out.fast = fast;
  }
  return Object.keys(out).length ? out : null;
}

/** Cutting data per kind of operation as stored: null when anything is unknown or out of range, undefined when empty. */
function cleanCuts(raw: unknown): Partial<Record<TemplateKind, DbCut>> | null | undefined {
  if (!raw || typeof raw !== 'object') return null;
  const cuts: Partial<Record<TemplateKind, DbCut>> = {};
  for (const [kind, c] of Object.entries(raw as Record<string, unknown>)) {
    if (!KINDS.includes(kind as TemplateKind) || !c || typeof c !== 'object') return null;
    const v = c as Record<string, unknown>;
    const cut: DbCut = {};
    for (const k of Object.keys(RANGE) as (keyof DbCut)[]) {
      if (v[k] === undefined) continue;
      if (!inRange(v[k], RANGE[k])) return null;
      cut[k] = k === 's' || k === 'f' ? Math.round(v[k] as number) : (v[k] as number);
    }
    if (Object.keys(cut).length) cuts[kind as TemplateKind] = cut;
  }
  return Object.keys(cuts).length ? cuts : undefined;
}

/*
 * Fast cutting conditions from the shop's sheet (the Tool database dialog's import): one row per tool and operation,
 * "material;tool;op;speed;depth;feed" (semicolons, tabs or commas between; a header row and empty cells allowed), e.g.
 * "FH/POM;Fraise 8 x 44;Tasch;8000;10;1500". Materials as the sheet groups them (FH/POM, ALU/MS, PCGF/PEEK, or one); a feed
 * written "15000 / POM" is that material's only. Each row goes to the tools of the database it names, no other.
 */
export interface FastRow {
  line: number;
  materials: string[];
  tool: string;
  op: string;
  cut: DbCut;
}

const GROUPS: Record<string, string[]> = { FH: ['FH', 'EPO', 'RESOPAL'], POM: ['POM'], ALU: ['ALU'], MS: ['MS'], PCGF: ['PCGF'], 'PC GF': ['PCGF'], PCG: ['PCGF'], PEEK: ['PEEK'], EPO: ['EPO'], RESOPAL: ['RESOPAL'] };
const num = (s: string | undefined) => {
  const v = Number((s ?? '').trim().replace(',', '.').match(/^-?\d+(?:\.\d+)?/)?.[0] ?? NaN);
  return Number.isFinite(v) ? v : undefined;
};

/** The sheet's rows (a header or a row with no tool left out), with the line each came from. */
export function fastRows(text: string): FastRow[] {
  const out: FastRow[] = [];
  text.split(/\r?\n/).forEach((raw, i) => {
    // Semicolons or tabs between cells where the line has them (a Ø written 1,5 keeps its comma), else commas.
    const cells = raw.split(raw.includes(';') ? ';' : raw.includes('\t') ? '\t' : ',').map((c) => c.trim());
    if (cells.length < 6 || !cells[1] || /^(tool|outil)$/i.test(cells[1])) return;
    const [mat, tool, op, speed, depth, feed] = cells;
    let materials = [...new Set(mat.toUpperCase().split('/').flatMap((m) => GROUPS[m.trim()] ?? []))];
    const only = feed.toUpperCase().match(/\/\s*([A-Z ]+)$/)?.[1]?.trim();
    if (only) materials = materials.filter((m) => (GROUPS[only] ?? []).includes(m));
    const cut: DbCut = {};
    const [s, ap, f] = [num(speed), num(depth), num(feed)];
    if (s !== undefined) cut.s = Math.round(s);
    if (ap !== undefined) cut.ap = ap;
    if (f !== undefined) cut.f = Math.round(f);
    if (materials.length && Object.keys(cut).length) out.push({ line: i + 1, materials, tool, op, cut });
  });
  return out;
}

/**
 * The database's tools a row names, by its words: "Fraise"/"Frais" an end mill (EP its roughing kind first, FINITION
 * its finishing one), "boule" a ball end mill, "Foret" a drill, "Chanfr..." the chamfer graver; the first number its Ø,
 * the one after "x" its length (the nearest within 3 mm; any length when none); and the operations it sets: "Tasch" pockets, "Profil" outlines
 * and finishing (a ball end mill's surfaces), "perçage" drilling (the graver's chamfers).
 */
export function fastMatch(row: Pick<FastRow, 'tool' | 'op'>, tools: { code: string; type: string; d: number; length: number }[]): { code: string; kinds: TemplateKind[] }[] {
  const name = row.tool.toLowerCase();
  const types = /boule/.test(name) ? ['KF'] : /foret/.test(name) ? ['SB'] : /chanfr/.test(name) ? ['ST'] : /frai?s/.test(name) ? (/\bep\b|ebauche|ébauche/.test(name) ? ['SFH', 'SF'] : /finition/.test(name) ? ['SF'] : ['SF', 'SFH']) : [];
  const nums = name.replace(/(\d),(\d)/g, '$1.$2').match(/\d+(?:\.\d+)?/g)?.map(Number) ?? [];
  const d = nums[0];
  const length = /\d\s*x\s*\d/.test(name) ? nums[1] : undefined;
  // A graver named without a Ø (the sheet's "Chanfraine"): every one.
  if ((d === undefined && types[0] !== 'ST') || !types.length) return [];
  const op = row.op.toLowerCase();
  const kindsOf = (type: string): TemplateKind[] =>
    /tasch|poche/.test(op) ? (type === 'SF' || type === 'SFH' ? ['pocket'] : []) : /profil|contour/.test(op) ? (type === 'KF' ? ['ball'] : type === 'SF' || type === 'SFH' ? ['contour', 'finish'] : []) : /per[cç]age|drill/.test(op) ? (type === 'SB' ? ['drill'] : type === 'ST' ? ['chamfer', 'engrave', 'deburr'] : []) : [];
  // The first type named that the database has of this Ø (and length): an EP row on the roughing mill where there is one.
  // The sheet's lengths are the catalogue's in round figures (a 5 x 55 is the database's 5 x 58): the nearest within 3 mm.
  for (const type of types) {
    const same = tools.filter((t) => t.type === type && (d === undefined || Math.abs(t.d - d) < 0.01));
    const near = length === undefined ? 0 : Math.min(...same.map((t) => Math.abs(t.length - length)));
    const hits = length === undefined ? same : near <= 3 ? same.filter((t) => Math.abs(Math.abs(t.length - length) - near) < 1e-6) : [];
    const kinds = kindsOf(type);
    if (hits.length && kinds.length) return hits.map((t) => ({ code: t.code, kinds }));
  }
  return [];
}
