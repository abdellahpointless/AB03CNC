/*
 * CAM AI's program (HAAS code) as one machine gets it from Download: the machine rules Send applies
 * through the remapper (gcodeProcessor generateRemappedCode). FANUC-2 runs HAAS code with G49 on each
 * tool change, at most S5000, 2 mm pecks in aluminium and brass, and FANUC numbers; each HAAS its air or
 * coolant code; FH pecks at most 5 mm; the other FANUCs (the Robodrills) the FANUC dialect. Send differs
 * in two things (docs/knowledge/cam-gaps.md, G4): the remapper picks the tools again from the machine's
 * inventory, and reads the material from the program's text (a model named after another material reads
 * as that one); Download keeps CAM AI's tools and takes the material CAM AI cut.
 */
import { addG49AfterM6, applyMachineCoolant, detectMaterial, fanuc1Rules, fanuc2Limits, fanucNumbers, fhPecks, isAluOrBrass } from '../gcodeProcessor';
import { convertHaasToFanuc } from '../haasToFanucConverter';
import { coolingOf, engineMachineId, type MachineBrand, type MachineInfo, type RegionId } from '../../regions';

/**
 * `machineId`: the engine's id (regions.ts engineMachineId); `fileName`: the program's, for the FANUC O line;
 * `material`: CAM AI's (a word in the model's name could make the program's text read as another).
 */
export function forMachine(code: string, machineId: string, fileName: string, material?: string): string {
  const fanuc2 = machineId === 'FANUC-2';
  let lines = code.split('\n');
  if (fanuc2) lines = fanuc2Limits(addG49AfterM6(lines), material ? material === 'ALU' || material === 'MS' : isAluOrBrass(code));
  lines = applyMachineCoolant(lines, machineId);
  if ((material ?? detectMaterial(code)) === 'FH') lines = fhPecks(lines);
  if (fanuc2) lines = fanucNumbers(lines);
  const out = lines.join('\n');
  if (!machineId.toUpperCase().startsWith('FANUC') || fanuc2) return out;
  const fanuc = convertHaasToFanuc(out, fileName).fanucCode;
  // FANUC-1: the tool's own offsets and the two blocks before each tool change, as Send's remap gives it.
  return machineId === 'FANUC-1' ? fanucNumbers(fanuc1Rules(fanuc.split('\n'))).join('\n') : fanuc;
}

/**
 * The name the user typed for the program's file (you, 2026-12-02: "34674365.X20", "hdsa6773.R82", anything): kept as typed
 * but for what Windows refuses in a file name (\ / : * ? " < > |, control characters, trailing dots and spaces); null when
 * nothing is left (the part's own name then).
 */
export function safeFileName(typed: string): string | null {
  // eslint-disable-next-line no-control-regex
  const name = typed.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '').trim().replace(/[. ]+$/, '').slice(0, 120);
  return name || null;
}

/** The coolant a material runs with (the owner, 2026-12-02, A089): POM always air. */
export const coolantFor = (material: string): 'air' | 'lubricant' => (['ALU', 'MS', 'INOX', 'PCGF'].includes(material) ? 'lubricant' : 'air');

/**
 * The machine whose rules a brand's program is written with (A089: brand rules built in): HAAS-1 with lubricant, HAAS-2
 * with air; a FANUC as FANUC-1 takes it. null: FANUC with an air material, refused (no FANUC runs on air).
 */
export const engineFor = (brand: string, coolant: 'air' | 'lubricant'): string | null =>
  brand === 'FANUC' ? (coolant === 'lubricant' ? 'FANUC-1' : null) : coolant === 'lubricant' ? 'HAAS-1' : 'HAAS-2';

/**
 * The machine a brand's program is made for (A089: no machine of its own): written with engineFor's rules, the slowest
 * spindle and feed of the shop's machines of that brand and coolant (safe on each), the first of them for Send. null:
 * refused (FANUC with an air material).
 */
export function brandMachine(brand: MachineBrand, coolant: 'air' | 'lubricant', fleet: MachineInfo[], region: RegionId): (MachineInfo & { engine: string }) | null {
  const engine = engineFor(brand, coolant);
  if (!engine) return null;
  const kind = fleet.filter((m) => m.brand === brand && coolingOf(engineMachineId(region, m)) === coolant);
  const least = (k: 'maxRpm' | 'maxFeed') => {
    const v = kind.map((m) => m[k]).filter((x): x is number => !!x);
    return v.length ? Math.min(...v) : null;
  };
  return { id: kind[0]?.id ?? engine, name: brand, brand, model: '', image: null, pockets: null, hasTools: true, sort: 0, maxRpm: least('maxRpm'), maxFeed: least('maxFeed'), engine };
}

/** What each check found, as the program's comment says it (English, the header's words: the operator reads it). */
export const PROBLEM: Record<string, string> = {
  match: 'PART NOT LIKE THE MODEL',
  size: 'STOCK STANDS OUT OF THE PART',
  collisions: 'TOOL INTO THE VISE',
  cales: 'TOOL INTO A PARALLEL',
  stops: 'TOOL INTO THE STOP',
  misplaced: 'VISE HOLDS THE PART OFF ITS ZERO',
  gouge: 'CUT INTO THE PART',
  shapesLost: 'SHAPES NOT CUT WHOLE',
  hold: 'VISE MAY NOT HOLD THE PART SAFELY',
  cutting: 'CUTTING DATA OVER THE TOOL LIMITS',
  order: 'TOOLS OUT OF THE ORDER THEY WERE MADE FOR',
  other: 'HOLDING NOT AS ASKED',
};

/**
 * The problems the check showed that the user confirmed (you, 2026-12-04: "so that even if the operator has a problem with
 * the part, he knows that the user checked it"), written under the header's BEARBEITER line: who, when, and each problem.
 * Only letters, digits and ` _ . + -` in a comment: a ')' would end it and run the rest as commands.
 */
export function withConfirmed(code: string, who: string, when: string, problems: string[]): string {
  if (!problems.length) return code;
  const safe = (s: string) => s.toUpperCase().replace(/[^A-Z0-9 _.+-]/g, ' ').replace(/\s+/g, ' ').trim();
  const lines = code.split('\n');
  const at = lines.findIndex((l) => l.includes('BEARBEITER'));
  const said = problems.map((p) => `(CHECKED AND CONFIRMED BY ${safe(who) || 'CNC'} ${safe(when)} - ${safe(p)})`);
  lines.splice(at >= 0 ? at + 1 : Math.min(1, lines.length), 0, ...said);
  return lines.join('\n');
}
