/**
 * A STEP model's exact B-rep, read from its text (stepText.ts) without a kernel: every face's exact surface (plane,
 * cylinder, cone, sphere, torus; B-spline and others named), its outward sense, its edges, the faces each edge joins and
 * whether that edge is convex or concave. Faces come in the order occt-import-js meshes them (the shells' own order), so
 * face i here is the mesh's face i; `matchMesh` checks that on the triangles and says where it does not hold.
 */
import { bool, num, parseStepText, refOf, type StepEntity, type StepValue } from './stepText';
import type { FaceType, Vec3 } from './model';

export interface BrepSurface {
  type: FaceType;
  /** The placement: origin, axis (plane normal, cylinder/cone/torus axis), reference direction. */
  origin: Vec3;
  axis: Vec3;
  ref: Vec3;
  /** Cylinder, sphere: radius. Cone: radius at the origin, `semiAngle` (radians). Torus: `major`, `radius` (minor). */
  radius?: number;
  semiAngle?: number;
  major?: number;
  /** The STEP type when it is not one of the analytic ones (B_SPLINE_SURFACE_WITH_KNOTS, SURFACE_OF_REVOLUTION...). */
  stepType: string;
}

export interface BrepFace {
  index: number;
  surface: BrepSurface;
  /** The face's normal agrees with the surface's (STEP same_sense): outward is the surface normal times this. */
  sense: 1 | -1;
  /** Its loops, each a list of edge ids with the direction the loop runs them in. */
  loops: { outer: boolean; edges: { edge: number; forward: boolean }[] }[];
}

export interface BrepEdge {
  id: number;
  start: Vec3;
  end: Vec3;
  curve: { type: 'line' | 'circle' | 'ellipse' | 'bspline' | 'other'; center?: Vec3; axis?: Vec3; radius?: number };
  /** The curve runs start -> end in its own positive sense (STEP EDGE_CURVE same_sense). */
  sameSense: boolean;
  /** The faces it joins (two on a closed solid; one on a seam both sides of which are the same face). */
  faces: number[];
  /** +1 convex (an outside corner), -1 concave (inside corner), 0 smooth or unknown. */
  convexity: -1 | 0 | 1;
  /** The angle between the two faces' outward normals at its middle (degrees, 0 = tangent). */
  dihedralDeg?: number;
}

export interface Brep {
  /** The file's length unit in mm (all values below are already in mm). */
  unitMm: number;
  faces: BrepFace[];
  edges: BrepEdge[];
}

const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const mul = (a: Vec3, s: number): Vec3 => [a[0] * s, a[1] * s, a[2] * s];
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const len = (a: Vec3) => Math.hypot(a[0], a[1], a[2]);
const unit = (a: Vec3): Vec3 => {
  const l = len(a);
  return l > 1e-12 ? [a[0] / l, a[1] / l, a[2] / l] : [0, 0, 0];
};
/** Any unit vector square to `a`. */
const square = (a: Vec3): Vec3 => unit(Math.abs(a[0]) < 0.9 ? cross(a, [1, 0, 0]) : cross(a, [0, 1, 0]));

const SURF: Record<string, FaceType> = {
  PLANE: 'PL',
  CYLINDRICAL_SURFACE: 'CY',
  CONICAL_SURFACE: 'CO',
  SPHERICAL_SURFACE: 'SP',
  TOROIDAL_SURFACE: 'TO',
  DEGENERATE_TOROIDAL_SURFACE: 'TO',
};

/** The B-rep of a STEP file's text; null when it has no solid or shell a mesh would come from. */
export function readBrep(text: string): Brep | null {
  const e = parseStepText(text);
  const get = (v: StepValue | number): StepEntity | undefined => e.get(typeof v === 'number' ? v : refOf(v));
  const { mm, rad } = units(e);
  const point = (v: StepValue): Vec3 => {
    const c = get(v)?.args[1];
    return Array.isArray(c) ? ([0, 1, 2].map((k) => num(c[k] ?? 0) * mm) as Vec3) : [0, 0, 0];
  };
  const direction = (v: StepValue, fallback: Vec3): Vec3 => {
    const d = get(v);
    if (!d) return fallback;
    if (d.type === 'VECTOR') return direction(d.args[1], fallback);
    const c = d.args[1];
    return Array.isArray(c) ? unit([0, 1, 2].map((k) => num(c[k] ?? 0)) as Vec3) : fallback;
  };
  const placement = (v: StepValue) => {
    const a = get(v);
    const origin = a ? point(a.args[1]) : ([0, 0, 0] as Vec3);
    const axis = a ? direction(a.args[2], [0, 0, 1]) : ([0, 0, 1] as Vec3);
    const ref = a && a.args[3] ? direction(a.args[3], square(axis)) : square(axis);
    // The reference direction made square to the axis (STEP allows it not to be).
    const r = unit(sub(ref, mul(axis, dot(ref, axis))));
    return { origin, axis, ref: len(r) > 0.5 ? r : square(axis) };
  };

  // The shells in the order a mesh walks them: each solid's (outer, then voids), then free shells.
  const shells: number[] = [];
  const seen = new Set<number>();
  const take = (id: number) => {
    if (id >= 0 && !seen.has(id)) {
      seen.add(id);
      shells.push(id);
    }
  };
  for (const x of [...e.values()].sort((a, b) => a.id - b.id)) {
    if (x.type === 'MANIFOLD_SOLID_BREP') take(refOf(x.args[1]));
    else if (x.type === 'BREP_WITH_VOIDS') {
      take(refOf(x.args[1]));
      for (const v of (x.args[2] as StepValue[]) ?? []) take(refOf(v));
    }
  }
  for (const x of [...e.values()].sort((a, b) => a.id - b.id)) if (x.type === 'SHELL_BASED_SURFACE_MODEL') for (const v of (x.args[1] as StepValue[]) ?? []) take(refOf(v));
  if (!shells.length) for (const x of e.values()) if (x.type === 'CLOSED_SHELL' || x.type === 'OPEN_SHELL') take(x.id);
  if (!shells.length) return null;

  const edgeIds = new Map<number, number>();
  const edges: BrepEdge[] = [];
  const faces: BrepFace[] = [];
  const edgeOf = (stepId: number): number => {
    const known = edgeIds.get(stepId);
    if (known !== undefined) return known;
    const ec = e.get(stepId)!;
    let curveEnt = get(ec.args[3]);
    // A SURFACE_CURVE or SEAM_CURVE wraps the 3D curve.
    while (curveEnt && (curveEnt.type === 'SURFACE_CURVE' || curveEnt.type === 'SEAM_CURVE' || curveEnt.type === 'INTERSECTION_CURVE')) curveEnt = get(curveEnt.args[1]);
    const curve: BrepEdge['curve'] = { type: 'other' };
    if (curveEnt?.type === 'LINE') curve.type = 'line';
    else if (curveEnt?.type === 'CIRCLE') {
      const p = placement(curveEnt.args[1]);
      Object.assign(curve, { type: 'circle', center: p.origin, axis: p.axis, radius: num(curveEnt.args[2]) * mm });
    } else if (curveEnt?.type === 'ELLIPSE') curve.type = 'ellipse';
    else if (curveEnt && curveEnt.type.startsWith('B_SPLINE_CURVE')) curve.type = 'bspline';
    else if (curveEnt?.parts?.some((p) => p.type.startsWith('B_SPLINE_CURVE'))) curve.type = 'bspline';
    const id = edges.length;
    edges.push({ id, start: point(get(ec.args[1])!.args[1]), end: point(get(ec.args[2])!.args[1]), curve, sameSense: bool(ec.args[4]), faces: [], convexity: 0 });
    edgeIds.set(stepId, id);
    return id;
  };

  for (const sh of shells) {
    for (const fv of (get(sh)?.args[1] as StepValue[]) ?? []) {
      const f = get(fv);
      if (!f) continue;
      const surf = get(f.args[2]);
      const sType = surf?.type ?? (surf?.parts?.[0]?.type ?? 'UNKNOWN');
      const type = SURF[sType] ?? (sType.startsWith('B_SPLINE_SURFACE') || surf?.parts?.some((p) => p.type.startsWith('B_SPLINE_SURFACE')) ? 'BS' : 'other');
      const p = surf && SURF[sType] ? placement(surf.args[1]) : { origin: [0, 0, 0] as Vec3, axis: [0, 0, 1] as Vec3, ref: [1, 0, 0] as Vec3 };
      const surface: BrepSurface = { type, ...p, stepType: sType };
      if (sType === 'CYLINDRICAL_SURFACE' || sType === 'SPHERICAL_SURFACE') surface.radius = num(surf!.args[2]) * mm;
      if (sType === 'CONICAL_SURFACE') Object.assign(surface, { radius: num(surf!.args[2]) * mm, semiAngle: num(surf!.args[3]) * rad });
      if (sType === 'TOROIDAL_SURFACE' || sType === 'DEGENERATE_TOROIDAL_SURFACE') Object.assign(surface, { major: num(surf!.args[2]) * mm, radius: num(surf!.args[3]) * mm });
      const index = faces.length;
      const loops: BrepFace['loops'] = [];
      for (const bv of (f.args[1] as StepValue[]) ?? []) {
        const b = get(bv);
        const loop = b ? get(b.args[1]) : undefined;
        if (!b || !loop) continue;
        const boundForward = bool(b.args[2]);
        const items: { edge: number; forward: boolean }[] = [];
        if (loop.type === 'EDGE_LOOP')
          for (const ov of (loop.args[1] as StepValue[]) ?? []) {
            const oe = get(ov);
            if (!oe) continue;
            const id = edgeOf(refOf(oe.args[3]));
            items.push({ edge: id, forward: bool(oe.args[4]) === boundForward });
            if (!edges[id].faces.includes(index)) edges[id].faces.push(index);
          }
        loops.push({ outer: b.type === 'FACE_OUTER_BOUND', edges: boundForward ? items : items.reverse() });
      }
      faces.push({ index, surface, sense: bool(f.args[3]) ? 1 : -1, loops });
    }
  }
  for (const ed of edges) classifyEdge(ed, faces);
  return { unitMm: mm, faces, edges };
}

/**
 * The file's length unit in mm and plane angle unit in radians: those the solid's own representation context assigns
 * (a file may define others for other contexts), a converted unit (inch, degree) through its conversion factor.
 */
function units(e: Map<number, StepEntity>): { mm: number; rad: number } {
  const partOf = (x: StepEntity | undefined, t: string) => (x?.type === t ? { type: t, args: x.args } : x?.parts?.find((p) => p.type === t));
  const SOLIDS = new Set(['MANIFOLD_SOLID_BREP', 'BREP_WITH_VOIDS', 'SHELL_BASED_SURFACE_MODEL']);
  // The context of the representation that holds a solid; else any context that assigns units.
  let ctx: StepEntity | undefined;
  for (const x of e.values()) {
    const items = x.args[1];
    if (!x.type.endsWith('REPRESENTATION') || !Array.isArray(items)) continue;
    if (items.some((v) => SOLIDS.has(e.get(refOf(v))?.type ?? ''))) {
      ctx = e.get(refOf(x.args[2]));
      if (ctx) break;
    }
  }
  if (!partOf(ctx, 'GLOBAL_UNIT_ASSIGNED_CONTEXT')) ctx = [...e.values()].find((x) => partOf(x, 'GLOBAL_UNIT_ASSIGNED_CONTEXT'));
  const assigned = partOf(ctx, 'GLOBAL_UNIT_ASSIGNED_CONTEXT');
  const PREFIX: Record<string, number> = { MILLI: 1, CENTI: 10, DECI: 100, MICRO: 0.001, KILO: 1e6 };
  /** A unit's size: mm for a length, radians for an angle. */
  const size = (id: number, depth = 0): number => {
    const u = e.get(id);
    if (!u || depth > 4) return NaN;
    const si = partOf(u, 'SI_UNIT');
    if (si) {
      const prefix = (si.args[0] as { enum?: string } | null)?.enum;
      const isLength = !!partOf(u, 'LENGTH_UNIT');
      return isLength ? (prefix ? PREFIX[prefix] ?? 1 : 1000) : prefix ? (PREFIX[prefix] ?? 1) / 1000 : 1;
    }
    const conv = partOf(u, 'CONVERSION_BASED_UNIT');
    if (conv) {
      const m = e.get(refOf(conv.args[1]));
      const factor = m ? num(m.args[0]) : NaN;
      const base = m ? size(refOf(m.args[1]), depth + 1) : NaN;
      if (Number.isFinite(factor) && Number.isFinite(base)) return factor * base;
      const name = String(conv.args[0] ?? '').toUpperCase();
      return name.includes('INCH') ? 25.4 : name.includes('FOOT') ? 304.8 : name.includes('DEG') ? Math.PI / 180 : NaN;
    }
    return NaN;
  };
  let mm = 1;
  let rad = 1;
  for (const v of (assigned?.args[0] as StepValue[]) ?? []) {
    const u = e.get(refOf(v));
    const k = size(refOf(v));
    if (!Number.isFinite(k)) continue;
    if (partOf(u, 'LENGTH_UNIT')) mm = k;
    else if (partOf(u, 'PLANE_ANGLE_UNIT')) rad = k;
  }
  return { mm, rad };
}

/**
 * A curved face's signed curvature (the brief's sign: a pocket's or a hole's +1/R, a ball's or a boss's -1/R; a torus by
 * its tube radius); 0 for a plane, NaN where the surface gives none (cone, B-spline, other). A STEP cylinder's, sphere's
 * and torus's own normal points away from its axis or centre, so a face against it (sense -1) is concave.
 */
export function curvature(f: BrepFace): number {
  const s = f.surface;
  if (s.type === 'PL') return 0;
  if ((s.type === 'CY' || s.type === 'SP' || s.type === 'TO') && s.radius) return -f.sense / s.radius;
  return NaN;
}

/** A face's outward normal at a point on (or next to) it; null where the surface gives none here (B-spline, other). */
export function normalAt(f: BrepFace, p: Vec3): Vec3 | null {
  const s = f.surface;
  let n: Vec3 | null = null;
  const radial = () => {
    const q = sub(p, s.origin);
    return unit(sub(q, mul(s.axis, dot(q, s.axis))));
  };
  if (s.type === 'PL') n = s.axis;
  else if (s.type === 'CY') n = radial();
  else if (s.type === 'SP') n = unit(sub(p, s.origin));
  else if (s.type === 'CO') {
    // Radially out, tipped toward the apex by the semi-angle (the radius grows along +axis).
    const r = radial();
    const a = s.semiAngle ?? 0;
    n = unit(sub(mul(r, Math.cos(a)), mul(s.axis, Math.sin(a))));
  } else if (s.type === 'TO') {
    // From the tube's centre circle, at the point's angle round the axis.
    n = unit(sub(p, add(s.origin, mul(radial(), s.major ?? 0))));
  }
  return n ? mul(n, f.sense) : null;
}

/** Where an edge's middle is and which way it runs there (start to end). */
function middle(ed: BrepEdge): { m: Vec3; t: Vec3 } {
  const c = ed.curve;
  if (c.type === 'circle' && c.center && c.axis && c.radius) {
    const a = unit(c.axis);
    const u = unit(sub(sub(ed.start, c.center), mul(a, dot(sub(ed.start, c.center), a))));
    const v = cross(a, u);
    const angle = (p: Vec3) => {
      const q = sub(p, c.center!);
      return Math.atan2(dot(q, v), dot(q, u));
    };
    let sweep = angle(ed.end);
    if (len(sub(ed.start, ed.end)) < 1e-7) sweep = 2 * Math.PI;
    else if (ed.sameSense) sweep = sweep <= 0 ? sweep + 2 * Math.PI : sweep;
    else sweep = sweep >= 0 ? sweep - 2 * Math.PI : sweep;
    const mid = sweep / 2;
    const m = add(c.center, add(mul(u, c.radius * Math.cos(mid)), mul(v, c.radius * Math.sin(mid))));
    const t = mul(add(mul(u, -Math.sin(mid)), mul(v, Math.cos(mid))), Math.sign(sweep) || 1);
    return { m, t: unit(t) };
  }
  // A line, or the chord of any other curve (good enough for the sign at its middle).
  return { m: mul(add(ed.start, ed.end), 0.5), t: unit(sub(ed.end, ed.start)) };
}

/** Convex or concave from the two faces' normals and which side each face lies on (its loop runs with it on the left). */
function classifyEdge(ed: BrepEdge, faces: BrepFace[]): void {
  if (ed.faces.length !== 2) return;
  const [A, B] = ed.faces.map((i) => faces[i]);
  const { m, t } = middle(ed);
  const nA = normalAt(A, m);
  const nB = normalAt(B, m);
  if (!nA || !nB || len(t) < 0.5) return;
  const use = A.loops.flatMap((l) => l.edges).find((x) => x.edge === ed.id);
  if (!use) return;
  const tA = use.forward ? t : mul(t, -1);
  // Into face A, square to the edge: the loop keeps the face on its left.
  const dA = cross(nA, tA);
  const s = dot(dA, nB);
  const angle = (Math.acos(Math.max(-1, Math.min(1, dot(nA, nB)))) * 180) / Math.PI;
  ed.dihedralDeg = angle;
  ed.convexity = angle < 1 ? 0 : s < -1e-9 ? 1 : s > 1e-9 ? -1 : 0;
}

/**
 * Whether face i of the B-rep is face i of the mesh (occt-import-js's per-triangle face ids): the mesh face's points lie
 * on the B-rep face's surface. Returns the faces where they do not (empty: the order holds) and the worst distance.
 */
export function matchMesh(brep: Brep, tris: ArrayLike<number>, faceOf: ArrayLike<number>, tol = 0.02): { bad: number[]; worst: number } {
  const bad: number[] = [];
  let worst = 0;
  let count = 0;
  for (let t = 0; t < faceOf.length; t++) count = Math.max(count, faceOf[t] + 1);
  if (count !== brep.faces.length) return { bad: [...Array(Math.max(count, brep.faces.length)).keys()], worst: Infinity };
  const far = new Float64Array(count);
  for (let t = 0; t < faceOf.length; t++) {
    if (faceOf[t] < 0) continue;
    const f = brep.faces[faceOf[t]];
    for (let k = 0; k < 3; k++) {
      const p: Vec3 = [tris[t * 9 + k * 3], tris[t * 9 + k * 3 + 1], tris[t * 9 + k * 3 + 2]];
      far[faceOf[t]] = Math.max(far[faceOf[t]], distanceTo(f.surface, p));
    }
  }
  far.forEach((d, i) => {
    if (Number.isFinite(d)) worst = Math.max(worst, d);
    if (d > tol) bad.push(i);
  });
  return { bad, worst };
}

/** How far a point is from a surface (0 for the surfaces it cannot measure: B-spline, other). */
export function distanceTo(s: BrepSurface, p: Vec3): number {
  const q = sub(p, s.origin);
  const h = dot(q, s.axis);
  const radial = len(sub(q, mul(s.axis, h)));
  if (s.type === 'PL') return Math.abs(h);
  if (s.type === 'CY') return Math.abs(radial - (s.radius ?? 0));
  if (s.type === 'SP') return Math.abs(len(q) - (s.radius ?? 0));
  if (s.type === 'CO') {
    const a = s.semiAngle ?? 0;
    return Math.abs((radial - ((s.radius ?? 0) + h * Math.tan(a))) * Math.cos(a));
  }
  if (s.type === 'TO') return Math.abs(Math.hypot(radial - (s.major ?? 0), h) - (s.radius ?? 0));
  return 0;
}

/**
 * A STEP file's B-rep when it is its mesh's face for face (matchMesh), else undefined: its faces are then fitted to the
 * triangles as before. Never throws: a file this reader does not follow is only meshed.
 */
export function meshBrep(bytes: Uint8Array, tris: ArrayLike<number>, faceOf: ArrayLike<number>): Brep | undefined {
  try {
    const b = readBrep(new TextDecoder('latin1').decode(bytes));
    return b && !matchMesh(b, tris, faceOf).bad.length ? b : undefined;
  } catch {
    return undefined;
  }
}
