import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseStepText, refOf, num, bool } from '../src/lib/plan/stepText';

describe('STEP text (ISO 10303-21)', () => {
  it('reads entities, references, numbers, strings, enumerations, lists, typed values and complex entities', () => {
    const t = `ISO-10303-21;
HEADER; FILE_NAME('x','2026',(''),(''),'','',''); ENDSEC;
DATA;
#1=CARTESIAN_POINT('it''s',(0.,1.5,-2.E-1));
#2=DIRECTION('',(0.,0.,1.));
#3=AXIS2_PLACEMENT_3D('',#1,#2,$);
#4=CYLINDRICAL_SURFACE('',#3,1.75);
#5=ADVANCED_FACE('',(#6),#4,.F.);
/* a comment */
#7=(LENGTH_UNIT()NAMED_UNIT(*)SI_UNIT(.MILLI.,.METRE.));
#8=MEASURE_REPRESENTATION_ITEM('',LENGTH_MEASURE(2.5),#7);
ENDSEC;
END-ISO-10303-21;`;
    const e = parseStepText(t);
    expect(e.get(1)!.args).toEqual(["it's", [0, 1.5, -0.2]]);
    expect(refOf(e.get(3)!.args[1])).toBe(1);
    expect(e.get(3)!.args[3]).toBeNull();
    expect(num(e.get(4)!.args[2])).toBe(1.75);
    expect(bool(e.get(5)!.args[3])).toBe(false);
    expect(e.get(7)!.parts!.map((p) => p.type)).toEqual(['LENGTH_UNIT', 'NAMED_UNIT', 'SI_UNIT']);
    expect(e.get(7)!.parts![2].args).toEqual([{ enum: 'MILLI' }, { enum: 'METRE' }]);
    expect(num(e.get(8)!.args[1])).toBe(2.5);
  });

  it('reads a whole generated part', () => {
    const e = parseStepText(readFileSync('tests/models/feat-cones-balls.step', 'latin1'));
    const types = [...e.values()].map((x) => x.type);
    expect(types.filter((x) => x === 'ADVANCED_FACE').length).toBe(22);
    expect(types.filter((x) => x === 'SPHERICAL_SURFACE').length).toBe(2);
  });

  it('refuses text that is not STEP', () => {
    expect(() => parseStepText('solid x\nendsolid')).toThrow();
  });
});
