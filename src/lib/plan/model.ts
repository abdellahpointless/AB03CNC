/**
 * The full-coverage planner's data model (the owner's brief): faces, cells of the removal volume, access directions, tool
 * classes, fixtures, setups, regions, features and operations, each stage's output as JSON-safe records. Lengths in mm,
 * vectors in the model's frame unless a field says otherwise.
 */

export type Vec3 = [number, number, number];

/** Surface type: plane, cylinder, cone, torus, sphere, B-spline (freeform), other. */
export type FaceType = 'PL' | 'CY' | 'CO' | 'TO' | 'SP' | 'BS' | 'other';
export type FaceRole = 'wall' | 'floor' | 'ceiling' | 'blend_concave' | 'blend_convex' | 'chamfer' | 'freeform';

export interface FaceInfo {
  id: number;
  type: FaceType;
  /** Plane: outward normal. CY/CO/TO: axis. */
  normal: Vec3;
  /** -1 concave, +1 convex, 0 flat or mixed (from the edge dihedrals or the surface's own sense). */
  convexity: -1 | 0 | 1;
  /** Slope from horizontal (degrees) in each setup's frame, by setup id. */
  slopeDeg: Record<string, number>;
  /** CY/SP: radius; TO: minor radius; CO: half angle (degrees) in `halfAngleDeg`. BS: sampled principal curvatures. */
  radius?: number;
  halfAngleDeg?: number;
  kMin?: number;
  kMax?: number;
  role: FaceRole;
  area: number;
}

/** A piece of the removal volume (stock minus part) between two levels of one direction. */
export interface Cell {
  id: number;
  /** The direction whose slab this is. */
  dir: string;
  /** Level range along that direction (mm). */
  z: [number, number];
  /** Its cross-section, in that direction's frame. */
  area: number;
  volume: number;
  /** Part faces it touches. */
  facesOnPart: number[];
  adjCells: number[];
  /** Bounded by freeform faces: not split further, machined by the 3D tier. */
  is3d: boolean;
}

export interface Direction {
  id: string;
  vec: Vec3;
  kind: 'axis' | 'face_normal' | 'hole_axis';
  /** A 3-axis shop (A076): only the six axes, and only those a setup can face. */
  machineFeasible: boolean;
}

export type ToolKind = 'flat' | 'bull' | 'ball' | 'taper' | 'chamfer' | 'drill' | 'spot' | 'tslot' | 'keyseat_sq' | 'keyseat_r' | 'dovetail' | 'lollipop' | 'bsf' | 'cofa' | 'engraver';

export interface ToolClass {
  kind: ToolKind;
  D: number;
  rCorner?: number;
  angleDeg?: number;
  /** Head width (slotting heads). */
  w?: number;
  dNeck?: number;
  lNeck?: number;
  lFlute?: number;
  /** Holder steps over the tool: (radius, length), from the tip up. */
  holderSteps: [number, number][];
}

export interface Access {
  cell: number;
  dir: string;
  tool: ToolKind;
  visible: boolean;
  reachOk: boolean;
  /** Reached only through this neighbouring cell (a special tool's throat). */
  viaThroat: number | null;
  /** Cells whose material must go first. */
  blockers: number[];
}

export interface Fixture {
  type: 'vise' | 'soft_jaw' | 'dovetail' | 'plate';
  dir: string;
  clampFaces: number[];
  gripMm: number;
  jawTopZ: number;
  parallels: { z: number; footprint: [number, number, number, number] }[];
  datumFaces: number[];
}

export interface PlanSetup {
  id: string;
  dir: string;
  order: number;
  fixture?: Fixture;
  ops: string[];
}

export interface Region {
  id: number;
  cells: number[];
  /** Setup ids that can machine all of it. */
  accessSet: string[];
  /** A pocket, slot or hole: one owner, never split. */
  atomic: boolean;
  splitAllowedBy: null | 'profile_window' | 'user';
}

/** Why a region is left: the brief's reason codes. */
export type ReasonCode =
  | 'NO_DIRECTION'
  | 'NEEDS_SETUP'
  | 'NEEDS_3+2'
  | 'NEEDS_SPECIAL_TOOL'
  | 'FIXTURE_ZONE'
  | 'TOOL_RADIUS'
  | 'REACH'
  | 'OUT_OF_SCOPE';

export interface Flag {
  reason: ReasonCode;
  /** Direction (NEEDS_SETUP, NEEDS_3+2), tool kind and sizes (NEEDS_SPECIAL_TOOL), thread/knurl/gear (OUT_OF_SCOPE). */
  detail?: string;
  volume: number;
  faces: number[];
}

export interface Feature {
  id: number;
  family: string;
  profileClass?: string;
  path?: 'linear' | 'arc' | 'loop' | 'general';
  endConditions?: string[];
  taperDeg?: number;
  islands?: number;
  floorRadius?: number;
  accessDir: string;
  ownerSetup: string;
  cells: number[];
  faces: number[];
  params: Record<string, number>;
  confidence: number;
  source: 'typed' | 'fallback_3d' | 'special_tool' | 'flagged';
}

export interface PlanOp {
  id: string;
  setup: string;
  feature: number;
  strategy: string;
  tool: ToolClass;
  declaredRemoval: number;
  startZ: number;
  endZ: number;
  breakthrough: number;
}
