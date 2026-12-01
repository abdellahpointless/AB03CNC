import type { Feature } from './recognize';

/**
 * Which tool a recognised shape needs (the shape picker on the page): its kind and the sizes that bound the tool, as the
 * page says them (camAi.pickTool.<key>, with these values). A rule of thumb from the shape alone, not the planner's
 * choice from the shop's tools: an inside corner R allows a mill up to 2R, a slot its width; a chamfer and any countersink
 * the 90° graver (the owner's rule); an edge rounded R the corner-rounding mill R.
 */
export type ToolNeed =
  | { key: 'drill'; d: number; depth?: number; through: boolean; flat: boolean }
  | { key: 'drillAngled'; d: number }
  | { key: 'bore' | 'counterbore'; d: number; depth?: number }
  | { key: 'graver'; size?: number; d?: number }
  | { key: 'chamferAngle'; angle: number; size?: number }
  | { key: 'taper'; angle: number }
  | { key: 'groove'; width?: number }
  | { key: 'mill'; max?: number; depth?: number; draft?: number }
  | { key: 'around'; depth?: number }
  | { key: 'tslot'; width?: number; wide?: number }
  | { key: 'dovetail'; angle?: number }
  | { key: 'undercut' }
  | { key: 'cornerRound'; r: number }
  | { key: 'fillet'; r: number }
  | { key: 'slope'; angle?: number }
  | { key: 'ball'; d?: number };

const r2 = (v: number) => Math.round(v * 100) / 100;

export function toolFor(f: Feature): ToolNeed {
  const depth = f.depth !== undefined ? r2(f.depth) : undefined;
  switch (f.kind) {
    case 'hole':
      if (!f.axis) return { key: 'drillAngled', d: r2(f.d ?? 0) };
      // A blind hole with no drill point: flat-bottomed (a mill flattens what the drill's point leaves).
      return { key: 'drill', d: r2(f.d ?? 0), depth, through: !!f.through, flat: !f.through && f.point === undefined };
    case 'bore':
      return { key: 'bore', d: r2(f.d ?? 0), depth };
    case 'counterbore':
      return { key: 'counterbore', d: r2(f.d ?? 0), depth };
    case 'countersink':
      return { key: 'graver', d: f.d !== undefined ? r2(f.d) : undefined };
    case 'chamfer':
      return Math.abs((f.angle ?? 45) - 45) < 0.5 ? { key: 'graver', size: f.size !== undefined ? r2(f.size) : undefined } : { key: 'chamferAngle', angle: r2(f.angle!), size: f.size !== undefined ? r2(f.size) : undefined };
    case 'taper':
    case 'cone':
      return { key: 'taper', angle: r2(f.angle ?? 90) };
    case 'groove':
      return { key: 'groove', width: f.width !== undefined ? r2(f.width) : undefined };
    case 'pocket':
    case 'recess':
    case 'slot':
    case 'notch':
    case 'step':
    case 'window': {
      // The widest mill that makes its inside corners and fits its width.
      const limits = [f.corner !== undefined ? 2 * f.corner : Infinity, f.width ?? Infinity];
      const max = Math.min(...limits);
      return { key: 'mill', max: Number.isFinite(max) ? r2(max) : undefined, depth, draft: f.angle !== undefined ? r2(f.angle) : undefined };
    }
    case 'outline':
    case 'boss':
    case 'island':
    case 'rib':
      return { key: 'around', depth: f.height !== undefined ? r2(f.height) : depth };
    case 'tslot':
      return { key: 'tslot', width: f.width !== undefined ? r2(f.width) : undefined, wide: f.wide !== undefined ? r2(f.wide) : undefined };
    case 'dovetail':
      return { key: 'dovetail', angle: f.angle !== undefined ? r2(f.angle) : undefined };
    case 'undercut':
      return { key: 'undercut' };
    case 'round':
      return { key: 'cornerRound', r: r2(f.r ?? 0) };
    case 'fillet':
      return { key: 'fillet', r: r2(f.r ?? 0) };
    case 'slope':
      return { key: 'slope', angle: f.angle !== undefined ? r2(f.angle) : undefined };
    case 'sphere':
      return { key: 'ball', d: f.d !== undefined ? r2(f.d) : undefined };
    case 'dome':
    case 'surface':
      return { key: 'ball' };
  }
}
