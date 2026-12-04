import { describe, expect, it } from 'vitest';
import { forMachine, withConfirmed } from '../src/lib/cam/export';

// You (2026-12-04): a problem the user confirmed is written in the program, under who made it, for the operator.
describe('problems confirmed by the user, in the program', () => {
  const code = ['%', 'O01000 (PART)', '(DATUM DER ERSTELLUNG: 04.12.26 / BEARBEITER: ANNA / MADE BY CAM AI)', '(PART ALU / 40X30X12 / ZUSCHNITT:44X34X18)', 'G54', 'M30', '%'].join('\n');

  it('names the user, the time and each problem under the BEARBEITER line', () => {
    const out = withConfirmed(code, 'anna', '04.12.26 16.20', ['VISE MAY NOT HOLD THE PART SAFELY X+ Z-', 'TOOL INTO A PARALLEL 2']).split('\n');
    expect(out[3]).toBe('(CHECKED AND CONFIRMED BY ANNA 04.12.26 16.20 - VISE MAY NOT HOLD THE PART SAFELY X+ Z-)');
    expect(out[4]).toBe('(CHECKED AND CONFIRMED BY ANNA 04.12.26 16.20 - TOOL INTO A PARALLEL 2)');
    expect(out[5]).toBe('(PART ALU / 40X30X12 / ZUSCHNITT:44X34X18)');
  });

  it('never lets a name close the comment and run as a command', () => {
    const out = withConfirmed(code, 'x) #5223=#5223-30 (', '04.12.26', ['A']);
    const line = out.split('\n')[3];
    expect(line.match(/[()]/g)).toEqual(['(', ')']);
    expect(line).not.toMatch(/[#=]/);
  });

  it('changes nothing when nothing was confirmed, and survives the machine conversion', () => {
    expect(withConfirmed(code, 'anna', 'now', [])).toBe(code);
    const out = forMachine(withConfirmed(code, 'anna', '04.12.26', ['CUT INTO THE PART']), 'HAAS-1', 'PART.NC', 'ALU');
    expect(out).toContain('(CHECKED AND CONFIRMED BY ANNA 04.12.26 - CUT INTO THE PART)');
    for (const id of ['FANUC-1', 'FANUC-2', 'FANUC-3']) expect(forMachine(withConfirmed(code, 'anna', '04.12.26', ['CUT INTO THE PART']), id, 'PART.NC', 'ALU')).toContain('CHECKED AND CONFIRMED BY ANNA 04.12.26 - CUT INTO THE PART');
  });
});
