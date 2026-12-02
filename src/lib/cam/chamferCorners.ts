import type { ExactFace } from './faces';
import type { Feature } from './recognize';

type Vec = [number, number, number];

/** The six sides a straight tool comes from (X+, X-, Y+, Y-, Z+, Z-). */
const SIDES: Vec[] = [
  [1, 0, 0],
  [-1, 0, 0],
  [0, 1, 0],
  [0, -1, 0],
  [0, 0, 1],
  [0, 0, -1],
];
const dot = (a: Vec, b: Vec) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
/** The 90° graver along side a makes a plane face whose normal is 45° off a. */
const at45 = (n: Vec, a: Vec) => Math.abs(dot(n, a) - Math.SQRT1_2) < 0.02;

/**
 * Chamfer corners no tool makes as drawn (you, 2026-12-02: "that line of chamfering is impossible to be made with any CAM
 * software, so CAM AI must alert the user"): where an outside edge chamfered at 45° along one side's axis (a vertical
 * corner's bevel) meets the chamfers along the edges across its end, the model fills the corner with a face sloping
 * three ways. Either no side sees it at 45° (a triangle: no 90° graver makes it), or only a side along which the bevel
 * runs (the bevel's top edge chamfered: the graver from that side comes close, never as drawn where it meets the other
 * chamfers; you count it as impossible). By chamfer shape (its index in the recognizer's features): those faces.
 */
export function chamferCorners(exact: ExactFace[], edges: { a: number; b: number; concave: boolean }[], shapes: Feature[]): { i: number; faces: number[] }[] {
  const byId = new Map(exact.map((e) => [e.id, e]));
  const near = new Map<number, number[]>();
  for (const { a, b } of edges) {
    (near.get(a) ?? near.set(a, []).get(a)!).push(b);
    (near.get(b) ?? near.set(b, []).get(b)!).push(a);
  }
  const plane = (id: number) => {
    const e = byId.get(id);
    return e?.kind === 'plane' ? e : undefined;
  };
  // An outside edge's 45° chamfer square to side a (a bevel running along a): between two plane faces square to each
  // other, both across outside edges, its normal halfway between theirs.
  const convex = new Map<string, boolean>(edges.map((e) => [`${Math.min(e.a, e.b)}:${Math.max(e.a, e.b)}`, !e.concave]));
  const out_ = (p: number, q: number) => convex.get(`${Math.min(p, q)}:${Math.max(p, q)}`) === true;
  const bevelAlong = (id: number, a: Vec) => {
    const n = plane(id)?.n;
    if (!n || Math.abs(dot(n, a)) > 0.02) return false;
    const by = (near.get(id) ?? []).filter((k) => out_(id, k) && plane(k) && Math.abs(dot(plane(k)!.n, a)) < 0.02);
    return by.some((p) => by.some((q) => Math.abs(dot(plane(p)!.n, plane(q)!.n)) < 0.02 && at45(n, plane(p)!.n) && at45(n, plane(q)!.n)));
  };
  const out: { i: number; faces: number[] }[] = [];
  shapes.forEach((f, i) => {
    if (f.kind !== 'chamfer') return;
    const bad = f.faces.filter((id) => {
      const n = plane(id)?.n;
      if (!n || n.some((v) => Math.abs(v) < 0.1)) return false;
      const sides = SIDES.filter((a) => at45(n, a));
      if (!sides.length) return true;
      return (near.get(id) ?? []).some((k) => out_(id, k) && sides.some((a) => bevelAlong(k, a)));
    });
    if (bad.length) out.push({ i, faces: bad });
  });
  return out;
}
