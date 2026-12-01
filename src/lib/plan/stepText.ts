/**
 * ISO 10303-21 (a STEP file's text): its DATA section as entities, each argument parsed. Only what the B-rep reader
 * (stepBrep.ts) needs: numbers, strings, enumerations (.T.), references (#12), lists, typed values (LENGTH_MEASURE(1.)),
 * $ and *, and complex entities (#5=(A(...)B(...))).
 */

export type StepValue = number | string | { ref: number } | { enum: string } | { typed: string; value: StepValue } | StepValue[] | null;

export interface StepEntity {
  id: number;
  /** The entity's type (upper case); a complex entity's first part. */
  type: string;
  args: StepValue[];
  /** A complex entity: every part's type and arguments. */
  parts?: { type: string; args: StepValue[] }[];
}

/** Every entity of the DATA section, by id. Throws on text that is not ISO 10303-21. */
export function parseStepText(text: string): Map<number, StepEntity> {
  const start = text.indexOf('DATA;');
  if (!text.trimStart().startsWith('ISO-10303-21') || start < 0) throw new Error('not a STEP file');
  const out = new Map<number, StepEntity>();
  let i = start + 5;
  const n = text.length;

  const skip = () => {
    for (;;) {
      while (i < n && /\s/.test(text[i])) i++;
      if (text[i] === '/' && text[i + 1] === '*') {
        const e = text.indexOf('*/', i + 2);
        i = e < 0 ? n : e + 2;
      } else return;
    }
  };
  const word = () => {
    const s = i;
    while (i < n && /[A-Za-z0-9_]/.test(text[i])) i++;
    return text.slice(s, i).toUpperCase();
  };
  const value = (): StepValue => {
    skip();
    const c = text[i];
    if (c === "'") {
      let s = '';
      i++;
      for (;;) {
        const e = text.indexOf("'", i);
        if (e < 0) throw new Error('unterminated string');
        s += text.slice(i, e);
        i = e + 1;
        if (text[i] === "'") {
          s += "'";
          i++;
        } else break;
      }
      return s;
    }
    if (c === '#') {
      i++;
      const s = i;
      while (i < n && /[0-9]/.test(text[i])) i++;
      return { ref: Number(text.slice(s, i)) };
    }
    if (c === '.') {
      const e = text.indexOf('.', i + 1);
      const v = text.slice(i + 1, e);
      i = e + 1;
      return { enum: v.toUpperCase() };
    }
    if (c === '(') return list();
    if (c === '$' || c === '*') {
      i++;
      return null;
    }
    if (/[-+0-9.]/.test(c)) {
      const s = i;
      i++;
      while (i < n && /[-+0-9.Ee]/.test(text[i])) i++;
      return Number(text.slice(s, i));
    }
    if (/[A-Za-z]/.test(c)) {
      const t = word();
      skip();
      const inner = list();
      return { typed: t, value: inner.length === 1 ? inner[0] : inner };
    }
    if (c === '"') {
      // A binary value: kept as its text.
      const e = text.indexOf('"', i + 1);
      const v = text.slice(i + 1, e);
      i = e + 1;
      return v;
    }
    throw new Error(`unexpected '${c}' at ${i}`);
  };
  const list = (): StepValue[] => {
    skip();
    if (text[i] !== '(') throw new Error(`'(' expected at ${i}`);
    i++;
    const items: StepValue[] = [];
    skip();
    if (text[i] === ')') {
      i++;
      return items;
    }
    for (;;) {
      items.push(value());
      skip();
      if (text[i] === ',') {
        i++;
        continue;
      }
      if (text[i] === ')') {
        i++;
        return items;
      }
      throw new Error(`',' or ')' expected at ${i}`);
    }
  };

  for (;;) {
    skip();
    if (text.startsWith('ENDSEC', i) || i >= n) break;
    if (text[i] !== '#') throw new Error(`entity expected at ${i}`);
    i++;
    const s = i;
    while (i < n && /[0-9]/.test(text[i])) i++;
    const id = Number(text.slice(s, i));
    skip();
    if (text[i] !== '=') throw new Error(`'=' expected at ${i}`);
    i++;
    skip();
    if (text[i] === '(') {
      // Complex: (A(...) B(...) ...)
      i++;
      const parts: { type: string; args: StepValue[] }[] = [];
      for (;;) {
        skip();
        if (text[i] === ')') {
          i++;
          break;
        }
        const type = word();
        parts.push({ type, args: list() });
      }
      out.set(id, { id, type: parts[0]?.type ?? '', args: parts[0]?.args ?? [], parts });
    } else {
      const type = word();
      out.set(id, { id, type, args: list() });
    }
    skip();
    if (text[i] === ';') i++;
  }
  return out;
}

export const isRef = (v: StepValue): v is { ref: number } => !!v && typeof v === 'object' && !Array.isArray(v) && 'ref' in v;
export const refOf = (v: StepValue): number => (isRef(v) ? v.ref : -1);
export const num = (v: StepValue): number => (typeof v === 'number' ? v : v && typeof v === 'object' && !Array.isArray(v) && 'typed' in v ? num(v.value) : NaN);
export const bool = (v: StepValue): boolean => !!v && typeof v === 'object' && !Array.isArray(v) && 'enum' in v && v.enum === 'T';
