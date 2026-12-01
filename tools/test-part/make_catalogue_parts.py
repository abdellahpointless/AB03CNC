"""
Catalogue test parts for the full-coverage planner (the brief's Phase 0: one generator per catalogue row and the pairwise
set), each with its answer key: <out>/cat-<name>.step and .json, <out>/pair-<name>.step and .json.

    python3 tools/test-part/make_catalogue_parts.py [out-dir]

Every part sits with its box's corner at the origin (mm), on a 3-axis machine whose usual clampings are Z+ then Z-
(turned over). The key's format is make_feature_parts.py's ({"size", "features": [{"kind", "from", "box", sizes}]}), its
kinds recognize.ts's FeatureKind where one fits (new ones: "thread", "text", "corner"); a T-slot or dovetail is one entry, its
"expect" its wings'. Every feature carries "expect": "typed" (a 3-axis CAM must find and cut it in the Z+ / Z-
clampings), "flag:NEEDS_SETUP" (only another side or angle reaches it), "flag:NEEDS_SPECIAL_TOOL" (a keyseat, T-slot,
dovetail, Woodruff or lollipop cutter from Z+ / Z-), "flag:NO_DIRECTION" (no tool gets in), "flag:OUT_OF_SCOPE" (a
thread; lettering off a flat face) or "declared" (a residual no tool avoids: the inside corners round raised letters).
"from" follows the existing keys (vertical edges' chamfers and rounds: the sides their faces look toward, X+/X-/Y+/Y-).
Inside corners a mill makes are rounded (pockets R3-R4, windows R3, slot and cutter ends their tool's radius).

Faces / profiles
  cat-flange-ring          60 x 60 x 20. Round flange Ø60 x 8 under a round boss Ø36 x 12.
  cat-obround-boss         60 x 40 x 18. Slab 10 thick; an obround boss 40 x 16, 8 high on it.
  cat-tapered-boss         50 x 50 x 20. Slab 8 thick; a round boss Ø30 at its foot, 12 high, walls drafted 5°.
  cat-corner-notch         50 x 40 x 20. A notch 14 x 12, 8 deep at the X+ Y+ top corner, R3 inside corner.
  cat-slab-bosses          70 x 40 x 18. Slab 8 thick; a boss 16 x 12 (R2) and a boss Ø14, both 10 high.
Pockets / slots
  cat-pocket-island        60 x 40 x 20. Pocket 40 x 26 R4, 8 deep; in it an island 14 x 10 R2, 6 high.
  cat-floor-fillet-pocket  50 x 40 x 20. Pocket 30 x 20 R5, 8 deep, R2 between floor and walls.
  cat-drafted-pocket       50 x 40 x 20. Pocket 30 x 20 at the top, 8 deep, walls drafted 3°, R4 at the floor.
  cat-sloped-floor-pocket  60 x 40 x 20. Pocket 36 x 20 R4 whose floor rises 10° along X+ (10 deep at X-, 3.65 at X+).
  cat-through-cutout       60 x 40 x 12. Window 24 x 14 R3 through.
  cat-obround-through      60 x 40 x 12. Obround window 30 x 10 through.
  cat-spline-pocket        60 x 50 x 20. Pocket 6 deep whose outline is a closed spline.
  cat-arc-slot             60 x 40 x 15. Slot 8 wide, 5 deep, round ends, along an arc R25 (30° to 150°) about (30, 5).
  cat-v-groove             60 x 40 x 20. A 90° V groove across Y on the top, 10 wide, 5 deep.
  cat-ball-slot            60 x 40 x 20. A slot across X, 8 wide, 6 deep, its floor a full R4.
  cat-tapered-slot         60 x 40 x 20. Closed obround slot 30 x 10 at the top, 6 deep, walls drafted 5°.
Holes
  cat-interrupted-hole     50 x 30 x 30. A tunnel 14 x 6 (R2) through along X at mid-height; a Ø8 through from the top
                           crosses it (its wall in two pieces).
  cat-back-counterbore     40 x 30 x 20. Ø6.6 through; a counterbore Ø11 x 6 at its bottom end (only Z- reaches it).
  cat-back-chamfer         40 x 30 x 15. Ø8 through; a 1 x 45° chamfer at its bottom end.
  cat-tap-drill            60 x 30 x 15. Ø4.2, Ø6.8 and Ø8.5 through (M5, M8, M10 tap drills; the threads are not in the
                           model, only in the key).
  cat-hole-pattern         80 x 60 x 12. A 3 x 4 grid of Ø5 (pitch 10) through, and six Ø6 through on a PCD 26.
Undercuts
  cat-woodruff             70 x 40 x 24. Block 30 x 40 x 24 with a shaft Ø20 along X sticking out 40 (axis at Z 12); a
                           Woodruff seat in its Y+ side: a disc R7, 3 thick, in XY at the axis height, its centre 2 out
                           of the shaft (5 deep, a half disc short of 2). A keyseat cutter beside the shaft cuts it.
  cat-side-keyseat         60 x 40 x 20. Pocket 40 x 20 R3, 12 deep; in its Y- wall a groove 3 high, 2 deep, 6 under the
                           top, its ends the arcs of a Ø12 keyseat cutter.
  cat-rounded-end          50 x 40 x 20. A slot 6 wide, 12 deep along X; its X- end round (R3, from the top); its X+ end
                           a full R5 seen from the side (a half cylinder along Y under a 2 mm lip): an undercut.
Transitions
  cat-vertical-chamfer     50 x 40 x 20. The four vertical edges chamfered 3 x 45°.
  cat-variable-blend       50 x 40 x 20. The X+ Y+ vertical edge R6, then the two top edges meeting it (and its arc) R3.
  cat-floor-fillet         50 x 40 x 20. A step 20 wide, 10 deep along the X+ end, R3 between its floor and wall.
3D
  cat-torus-groove         60 x 60 x 22. Slab 10; a boss Ø30 x 12; round it in the slab's top a toroidal groove R3
                           (mean Ø42, 3 deep).
  cat-freeform             60 x 40 x ~21. A block whose top is a smooth B-spline surface (16 to 21 high).
  cat-dome-pocket          60 x 60 x 25. Top a sphere R80 (25 high at the middle, ~12.8 at the corners); a pocket
                           20 x 14 R3 beside its crest (X 6..26, Y 23..37), its floor 14 high.
Marking
  cat-embossed             60 x 30 x 10.5. Letters "AB1" (build123d Text, 10) raised 0.5 on the top.
  cat-curved-engraving     60 x 30 x 20. Top a cylinder R30 along X; letters "AB1" (Text, 8) cut 0.3 deep into it.
Pairwise
  pair-cbore-eaten-by-pocket       50 x 40 x 20. Pocket 22 x 20, 5 deep; a Ø6.6 with a counterbore Ø11 x 8 centred on
                                   its X+ wall (the pocket takes half the counterbore's top).
  pair-hole-into-opposite-pocket   50 x 40 x 20. Pocket 24 x 16 R3, 8 deep from the bottom; a Ø6 from the top into it.
  pair-partial-hole-at-pocket-wall 50 x 40 x 20. Pocket 20 x 20 R3, 8 deep; a Ø8 through 2 mm outside its X+ wall.
  pair-tslot-closed-vs-open        70 x 50 x 20. Two T-slots (neck 6, wings 14 x 6, 12 deep): one closed at both ends,
                                   one open at X+.
  pair-dovetail-through-vs-blind   70 x 40 x 20. Two 45° dovetails (10 at the top, 20 at the floor, 5 deep) along Y:
                                   one through, one open at Y- only, its end the cutter's cone.
  pair-drafted-fillet-pocket       50 x 40 x 20. Pocket 30 x 20 at the top, 8 deep, drafted 5°, R3 corners, R2 floor.
  pair-angled-hole-on-slope        50 x 30 x 20. The top slopes down 20° from X 25 to X+; a Ø6 normal to it, 8 deep.
  pair-engraving-floor-and-slope   70 x 40 x 20. Pocket 24 x 20, 5 deep, "AB" 0.2 deep on its floor; a 15° slope from
                                   X 40 with "12" 0.3 deep (walls vertical, floor parallel to the slope).
  pair-thin-plate                  80 x 60 x 3. Plate with a pocket 30 x 20 R3, 1.5 deep; no window, no outline.
  pair-side-setup                  50 x 40 x 20. A slot 4 wide, 12 tall (round ends), 6 deep into the X+ face.
  pair-dome-with-pocket            60 x 40 x 24. A half sphere R12 on the top; a pocket 20 x 20 R3, 6 deep cuts its foot.

Skipped rows: none.
"""

import json
import math
import sys
from pathlib import Path

from build123d import (Align, Axis, Box, Circle, Cone, Cylinder, Face, Keep, Plane, Polyline, Pos, Rectangle, RectangleRounded, Rot,
                       SlotArc, SlotCenterToCenter, SlotOverall, Sphere, Spline, Text, Torus, Unit, CenterArc, Vector, chamfer,
                       export_step, extrude, fillet, make_face)

LO = (Align.MIN, Align.MIN, Align.MIN)
HOLE = (Align.CENTER, Align.CENTER, Align.MIN)
OUT = Path(sys.argv[1]) if len(sys.argv) > 1 else Path('/tmp/claude-0/-home-user-AB03CNC/b620ba39-9bb8-551e-a90a-ba5355e79484/scratchpad/catalogue')
TAN = lambda deg: math.tan(math.radians(deg))


def cut(part, *tools):
    for t in tools:
        out = part - t
        assert out.volume < part.volume - 1e-6, 'a cut missed the part'
        part = out
    return part


def add(part, *tools):
    for t in tools:
        out = part + t
        assert out.volume > part.volume + 1e-6, 'an added shape added nothing'
        part = out
    return part


def bb(shape):
    b = shape.bounding_box()
    return [round(v, 3) + 0.0 for v in (b.min.X, b.min.Y, b.min.Z, b.max.X, b.max.Y, b.max.Z)]


def removed(part, tool):
    # What a tool takes out of the part (its box).
    return bb(part & tool)


def zhole(x, y, d, z0, z1):
    return Pos(x, y, z0) * Cylinder(d / 2, z1 - z0, align=HOLE)


def pocket(x0, y0, x1, y1, z0, z1, r):
    p = Pos(x0, y0, z0) * Box(x1 - x0, y1 - y0, z1 - z0, align=LO)
    return fillet(p.edges().filter_by(Axis.Z), r) if r else p


def hole(axis, at, d, depth, frm, through):
    return {"kind": "hole", "axis": axis, "at": at, "d": d, "depth": round(depth, 3), "through": through, "from": sorted(frm), "expect": "typed"}


def letters(text, size):
    # Block letters as a sketch: the installed font's, else three bars like a T, an L and a 1.
    try:
        return Text(text, size)
    except Exception:
        w, h = size * 0.12, size * 0.7
        bars = [(-size, h - w, size * 0.6, w), (-size + size * 0.25, 0, w, h), (-size * 0.2, 0, w, h), (-size * 0.2, 0, size * 0.5, w), (size * 0.6, 0, w, h)]
        out = None
        for x, y, bw, bh in bars:
            r = Pos(x, y - h / 2) * Rectangle(bw, bh, align=(Align.MIN, Align.MIN))
            out = r if out is None else out + r
        return out


# Faces / profiles

def flange_ring():
    part = add(Pos(30, 30, 0) * Cylinder(30, 8, align=HOLE), Pos(30, 30, 8) * Cylinder(18, 12, align=HOLE))
    return part, [
        {"kind": "outline", "from": ["Z+", "Z-"], "box": [0, 0, 0, 60, 60, 8], "d": 60, "through": True, "expect": "typed"},
        {"kind": "step", "from": ["Z+"], "box": [0, 0, 8, 60, 60, 20], "depth": 12, "expect": "typed"},
        {"kind": "boss", "from": ["Z+"], "box": [12, 12, 8, 48, 48, 20], "height": 12, "d": 36, "expect": "typed"},
    ]


def obround_boss():
    part = add(Box(60, 40, 10, align=LO), Pos(30, 20, 10) * extrude(SlotOverall(40, 16), 8))
    return part, [
        {"kind": "step", "from": ["Z+"], "box": [0, 0, 10, 60, 40, 18], "depth": 8, "expect": "typed"},
        {"kind": "boss", "from": ["Z+"], "box": [10, 12, 10, 50, 28, 18], "height": 8, "length": 40, "width": 16, "expect": "typed"},
    ]


def tapered_boss():
    part = add(Box(50, 50, 8, align=LO), Pos(25, 25, 8) * extrude(Circle(15), 12, taper=5))
    return part, [
        {"kind": "step", "from": ["Z+"], "box": [0, 0, 8, 50, 50, 20], "depth": 12, "expect": "typed"},
        {"kind": "boss", "from": ["Z+"], "box": [10, 10, 8, 40, 40, 20], "height": 12, "d": 30, "d2": round(30 - 24 * TAN(5), 3), "angle": 5, "expect": "typed"},
    ]


def corner_notch():
    tool = Pos(36, 28, 12) * Box(15, 13, 9, align=LO)
    tool = fillet(tool.edges().filter_by(Axis.Z).sort_by_distance((36, 28, 16))[:1], 3)
    part = cut(Box(50, 40, 20, align=LO), tool)
    return part, [
        {"kind": "notch", "from": ["X+", "Y+", "Z+"], "box": [36, 28, 12, 50, 40, 20], "depth": 8, "corner": 3, "expect": "typed"},
    ]


def slab_bosses():
    part = add(Box(70, 40, 8, align=LO), pocket(10, 14, 26, 26, 8, 18, 2), Pos(50, 20, 8) * Cylinder(7, 10, align=HOLE))
    return part, [
        {"kind": "step", "from": ["Z+"], "box": [0, 0, 8, 70, 40, 18], "depth": 10, "expect": "typed"},
        {"kind": "boss", "from": ["Z+"], "box": [10, 14, 8, 26, 26, 18], "height": 10, "length": 16, "width": 12, "corner": 2, "expect": "typed"},
        {"kind": "boss", "from": ["Z+"], "box": [43, 13, 8, 57, 27, 18], "height": 10, "d": 14, "expect": "typed"},
    ]


# Pockets / slots

def pocket_island():
    part = add(cut(Box(60, 40, 20, align=LO), pocket(10, 7, 50, 33, 12, 21, 4)), pocket(23, 15, 37, 25, 11, 18, 2))
    return part, [
        {"kind": "pocket", "from": ["Z+"], "box": [10, 7, 12, 50, 33, 20], "depth": 8, "corner": 4, "expect": "typed"},
        {"kind": "island", "from": ["Z+"], "box": [23, 15, 12, 37, 25, 18], "height": 6, "corner": 2, "expect": "typed"},
    ]


def floor_fillet_pocket():
    tool = pocket(10, 10, 40, 30, 12, 21, 5)
    part = cut(Box(50, 40, 20, align=LO), fillet(tool.edges().group_by(Axis.Z)[0], 2))
    return part, [
        {"kind": "pocket", "from": ["Z+"], "box": [10, 10, 12, 40, 30, 20], "depth": 8, "corner": 5, "expect": "typed"},
        # Its floor fillet: an inside edge's, named as a fillet (four straight runs; the corners' blends are the pocket's).
        {"kind": "fillet", "from": ["X+", "X-", "Y+", "Y-", "Z+"], "r": 2, "count": 4, "expect": "typed"},
    ]


def drafted_pocket():
    t = TAN(3)
    part = cut(Box(50, 40, 20, align=LO), Pos(25, 20, 12) * extrude(RectangleRounded(30 - 16 * t, 20 - 16 * t, 4), 9, taper=-3))
    return part, [
        {"kind": "pocket", "from": ["Z+"], "box": [10, 10, 12, 40, 30, 20], "depth": 8, "corner": 4, "angle": 3, "expect": "typed"},
    ]


def sloped_floor_pocket():
    a = math.radians(10)
    tool = pocket(12, 10, 48, 30, 9, 21, 4).split(Plane(origin=(12, 0, 10), z_dir=(-math.sin(a), 0, math.cos(a))), keep=Keep.TOP)
    part = cut(Box(60, 40, 20, align=LO), tool)
    return part, [
        {"kind": "pocket", "from": ["Z+"], "box": [12, 10, 10, 48, 30, 20], "depth": 10, "depth2": round(10 - 36 * TAN(10), 3), "corner": 4, "floor_angle": 10, "expect": "typed"},
    ]


def through_cutout():
    part = cut(Box(60, 40, 12, align=LO), pocket(18, 13, 42, 27, -1, 13, 3))
    return part, [
        {"kind": "window", "from": ["Z+", "Z-"], "box": [18, 13, 0, 42, 27, 12], "corner": 3, "through": True, "expect": "typed"},
    ]


def obround_through():
    part = cut(Box(60, 40, 12, align=LO), Pos(30, 20, -1) * extrude(SlotOverall(30, 10), 14))
    return part, [
        {"kind": "slot", "from": ["Z+", "Z-"], "box": [15, 15, 0, 45, 25, 12], "length": 30, "width": 10, "corner": 5, "through": True, "expect": "typed"},
    ]


def spline_pocket():
    tool = Pos(0, 0, 14) * extrude(make_face(Spline((14, 14), (30, 10), (46, 15), (48, 30), (36, 39), (20, 40), (12, 28), periodic=True)), 7)
    part = cut(Box(60, 50, 20, align=LO), tool)
    box = removed(Box(60, 50, 20, align=LO), tool)
    return part, [
        {"kind": "pocket", "from": ["Z+"], "box": box, "depth": 6, "curved": True, "expect": "typed"},
    ]


def arc_slot():
    tool = Pos(0, 0, 10) * extrude(SlotArc(CenterArc((30, 5), 25, 30, 120), 8), 6)
    part = cut(Box(60, 40, 15, align=LO), tool)
    return part, [
        {"kind": "slot", "from": ["Z+"], "box": removed(Box(60, 40, 15, align=LO), tool), "depth": 5, "width": 8, "corner": 4, "path": "arc", "r": 25, "expect": "typed"},
    ]


def v_groove():
    vee = Plane.XZ * make_face(Polyline((24, 21), (36, 21), (30, 15), close=True))
    part = cut(Box(60, 40, 20, align=LO), Pos(0, 41, 0) * extrude(vee, 42))
    return part, [
        {"kind": "slot", "from": ["Y+", "Y-", "Z+"], "box": [25, 0, 15, 35, 40, 20], "depth": 5, "width": 10, "angle": 90, "profile": "v", "expect": "typed"},
    ]


def ball_slot():
    # One profile (U: a full R4 under 2 of straight wall) extruded along X, open at both ends.
    prof = Plane.YZ * (Pos(20, 19.5) * Rectangle(8, 3) + Pos(20, 18) * Circle(4))
    part = cut(Box(60, 40, 20, align=LO), Pos(-1, 0, 0) * extrude(prof, 62))
    return part, [
        {"kind": "slot", "from": ["X+", "X-", "Z+"], "box": [0, 16, 14, 60, 24, 20], "depth": 6, "width": 8, "floor_r": 4, "through": True, "expect": "typed"},
    ]


def tapered_slot():
    t = TAN(5)
    part = cut(Box(60, 40, 20, align=LO), Pos(30, 20, 14) * extrude(SlotOverall(30 - 12 * t, 10 - 12 * t), 7, taper=-5))
    return part, [
        {"kind": "slot", "from": ["Z+"], "box": [15, 15, 14, 45, 25, 20], "depth": 6, "length": 30, "width": 10, "corner": 5, "angle": 5, "expect": "typed"},
    ]


# Holes

def interrupted_hole():
    tunnel = Plane.YZ * (Pos(15, 15) * RectangleRounded(14, 6, 2))
    part = cut(Box(50, 30, 30, align=LO), Pos(-1, 0, 0) * extrude(tunnel, 52), zhole(25, 15, 8, -1, 31))
    return part, [
        {"kind": "slot", "from": ["X+", "X-"], "box": [0, 8, 12, 50, 22, 18], "width": 14, "height": 6, "corner": 2, "through": True, "expect": "flag:NEEDS_SETUP"},
        {**hole("Z", [25, 15], 8, 30, ["Z+", "Z-"], True), "interrupted": True},
    ]


def back_counterbore():
    part = cut(Box(40, 30, 20, align=LO), zhole(20, 15, 6.6, -1, 21), zhole(20, 15, 11, -1, 6))
    return part, [
        hole("Z", [20, 15], 6.6, 14, ["Z+", "Z-"], True),
        {"kind": "counterbore", "axis": "Z", "at": [20, 15], "d": 11, "depth": 6, "from": ["Z-"], "expect": "typed"},
    ]


def back_chamfer():
    # The cone runs from Ø11 at Z -0.5 to Ø8 at Z 1: 45°, Ø10 at the bottom face.
    part = cut(Box(40, 30, 15, align=LO), zhole(20, 15, 8, -1, 16), Pos(20, 15, -0.5) * Cone(5.5, 4, 1.5, align=HOLE))
    return part, [
        hole("Z", [20, 15], 8, 14, ["Z+", "Z-"], True),
        {"kind": "countersink", "axis": "Z", "at": [20, 15], "d": 10, "angle": 90, "size": 1, "from": ["Z-"], "expect": "typed"},
    ]


TAPS = ((12, 4.2, "M5", 0.8), (30, 6.8, "M8", 1.25), (48, 8.5, "M10", 1.5))


def tap_drill():
    part = cut(Box(60, 30, 15, align=LO), *[zhole(x, 15, d, -1, 16) for x, d, _, _ in TAPS])
    key = []
    for x, d, m, pitch in TAPS:
        key.append(hole("Z", [x, 15], d, 15, ["Z+", "Z-"], True))
        key.append({"kind": "thread", "axis": "Z", "at": [x, 15], "size": m, "d": float(m[1:]), "pitch": pitch, "depth": 15, "from": ["Z+", "Z-"], "expect": "flag:OUT_OF_SCOPE"})
    return part, key


def hole_pattern():
    grid = [(x, y) for y in (20, 30, 40) for x in (8, 18, 28, 38)]
    ring = [(round(60 + 13 * math.cos(math.radians(a)), 3), round(30 + 13 * math.sin(math.radians(a)), 3)) for a in range(0, 360, 60)]
    part = cut(Box(80, 60, 12, align=LO), *[zhole(x, y, 5, -1, 13) for x, y in grid], *[zhole(x, y, 6, -1, 13) for x, y in ring])
    return part, [{**hole("Z", [x, y], 5, 12, ["Z+", "Z-"], True), "pattern": "grid 3x4"} for x, y in grid] + [
        {**hole("Z", [x, y], 6, 12, ["Z+", "Z-"], True), "pattern": "circle 6 PCD 26"} for x, y in ring]


# Undercuts

def woodruff():
    shaft = Pos(30, 20, 12) * Rot(0, 90, 0) * Cylinder(10, 40, align=HOLE)
    seat = Pos(50, 32, 10.5) * Cylinder(7, 3, align=HOLE)
    part = add(Box(30, 40, 24, align=LO), shaft)
    box = removed(part, seat)
    part = cut(part, seat)
    return part, [
        {"kind": "step", "from": ["X+"], "box": [30, 0, 0, 70, 40, 24], "depth": 40, "note": "round the shaft: its top half from Z+, its bottom half from Z-", "expect": "typed"},
        {"kind": "boss", "from": ["X+", "Z+", "Z-"], "box": [30, 10, 2, 70, 30, 22], "d": 20, "axis": "X", "expect": "typed"},
        {"kind": "undercut", "from": ["Z+", "Z-"], "box": box, "r": 7, "width": 3, "depth": 5, "tool": "woodruff", "expect": "flag:NEEDS_SPECIAL_TOOL"},
    ]


def side_keyseat():
    part = cut(Box(60, 40, 20, align=LO), pocket(10, 12, 50, 32, 8, 21, 3))
    # A Ø12 keyseat cutter, 3 thick, its centre 4 in from the Y- wall, run from X 22 to X 38: 2 deep into the wall.
    groove = Pos(30, 16, 11) * extrude(SlotCenterToCenter(16, 12), 3)
    box = removed(part, groove)
    part = cut(part, groove)
    return part, [
        {"kind": "pocket", "from": ["Z+"], "box": [10, 12, 8, 50, 32, 20], "depth": 12, "corner": 3, "expect": "typed"},
        {"kind": "undercut", "from": ["Z+"], "box": box, "width": 3, "depth": 2, "tool": "keyseat", "expect": "flag:NEEDS_SPECIAL_TOOL"},
    ]


def rounded_end():
    side = Plane.XZ * (Pos(12, 8) * Rectangle(24, 13, align=(Align.MIN, Align.MIN)) + Pos(36, 13) * Circle(5))
    part = cut(Box(50, 40, 20, align=LO), Pos(0, 23, 0) * extrude(side, 6), Pos(12, 20, 8) * Cylinder(3, 13, align=HOLE))
    return part, [
        {"kind": "slot", "from": ["Z+"], "box": [9, 17, 8, 36, 23, 20], "depth": 12, "width": 6, "corner": 3, "expect": "typed"},
        {"kind": "undercut", "from": ["Z+"], "box": [36, 17, 8, 41, 23, 18], "r": 5, "tool": "lollipop", "expect": "flag:NEEDS_SPECIAL_TOOL"},
    ]


# Transitions

def vertical_chamfer():
    part = chamfer(Box(50, 40, 20, align=LO).edges().filter_by(Axis.Z), 3)
    return part, [
        {"kind": "chamfer", "from": ["X+", "X-", "Y+", "Y-"], "size": 3, "angle": 45, "count": 4, "expect": "typed"},
    ]


def variable_blend():
    part = Box(50, 40, 20, align=LO)
    part = fillet(part.edges().filter_by(Axis.Z).sort_by_distance((50, 40, 10))[:1], 6)
    top = [e for e in part.edges() if abs(e.center().Z - 20) < 1e-6 and (e.center().X > 49.9 or e.center().Y > 39.9 or (e.center().X > 44 and e.center().Y > 34))]
    assert len(top) == 3, len(top)
    part = fillet(top, 3)
    return part, [
        {"kind": "round", "from": ["X+", "Y+"], "box": [44, 34, 0, 50, 40, 20], "r": 6, "count": 1, "expect": "typed"},
        {"kind": "round", "from": ["X+", "Y+", "Z+"], "box": [0, 0, 17, 50, 40, 20], "r": 3, "count": 3, "corner": 6, "expect": "typed"},
    ]


def floor_fillet():
    part = cut(Box(50, 40, 20, align=LO), Pos(30, -1, 10) * Box(21, 42, 11, align=LO))
    part = fillet([e for e in part.edges().filter_by(Axis.Y) if abs(e.center().X - 30) < 1e-6 and abs(e.center().Z - 10) < 1e-6], 3)
    return part, [
        {"kind": "step", "from": ["X+", "Y+", "Y-", "Z+"], "box": [30, 0, 10, 50, 40, 20], "depth": 10, "expect": "typed"},
        {"kind": "fillet", "from": ["X+", "Z+"], "r": 3, "count": 1, "expect": "typed"},
    ]


# 3D

def torus_groove():
    part = add(Box(60, 60, 10, align=LO), Pos(30, 30, 10) * Cylinder(15, 12, align=HOLE))
    part = cut(part, Pos(30, 30, 10) * Torus(21, 3))
    return part, [
        {"kind": "step", "from": ["Z+"], "box": [0, 0, 10, 60, 60, 22], "depth": 12, "expect": "typed"},
        {"kind": "boss", "from": ["Z+"], "box": [15, 15, 10, 45, 45, 22], "height": 12, "d": 30, "expect": "typed"},
        {"kind": "groove", "axis": "Z", "at": [30, 30], "d": 42, "width": 6, "depth": 3, "r": 3, "from": ["Z+"], "box": [6, 6, 7, 54, 54, 10], "expect": "typed"},
    ]


def freeform():
    # A B-spline surface through a grid (a wave along X, its crest moving along Y), past the block on every side.
    z = lambda x, y: 18 + 2 * math.sin(2 * math.pi * x / 60) * math.cos(math.pi * y / 40) + 0.03 * y
    grid = [[Vector(x, y, z(x, y)) for x in range(-6, 67, 6)] for y in range(-6, 47, 6)]
    part = Box(60, 40, 25, align=LO).split(Face.make_surface_from_array_of_points(grid), keep=Keep.TOP)
    b = bb(part)
    return part, [
        {"kind": "surface", "from": ["Z+"], "box": [0, 0, round(min(z(x, y) for x in range(61) for y in range(41)), 3), 60, 40, b[5]], "expect": "typed"},
    ]


def dome_pocket():
    part = Box(60, 60, 25, align=LO) & Pos(30, 30, -55) * Sphere(80)
    # Beside the dome's crest (X 30, Y 30): its rim runs from Z 21 to 24.9.
    tool = pocket(6, 23, 26, 37, 14, 26, 3)
    box = removed(part, tool)
    part = cut(part, tool)
    return part, [
        {"kind": "dome", "from": ["Z+"], "box": [0, 0, round(-55 + math.sqrt(80 ** 2 - 2 * 30 ** 2), 3), 60, 60, 25], "r": 80, "expect": "typed"},
        {"kind": "pocket", "from": ["Z+"], "box": box, "depth": round(box[5] - 14, 3), "corner": 3, "expect": "typed"},
    ]


# Marking

def embossed():
    raised = Pos(30, 15, 10) * extrude(letters("AB1", 10), 0.5)
    part = add(Box(60, 30, 10, align=LO), raised)
    box = bb(raised)
    return part, [
        {"kind": "step", "from": ["Z+"], "box": [0, 0, 10, 60, 30, 10.5], "depth": 0.5, "expect": "typed"},
        {"kind": "text", "from": ["Z+"], "box": box, "height": 0.5, "raised": True, "expect": "typed"},
        {"kind": "corner", "from": ["Z+"], "box": box, "note": "the inside corners round the letters", "expect": "declared"},
    ]


def curved_engraving():
    axis = lambda r: Pos(0, 15, -10) * Rot(0, 90, 0) * Cylinder(r, 60, align=HOLE)
    part = Box(60, 30, 20, align=LO) & axis(30)
    strokes = (Pos(30, 15, 0) * extrude(letters("AB1", 8), 30)) & (axis(31) - axis(29.7))
    box = removed(part, strokes)
    part = cut(part, strokes)
    return part, [
        {"kind": "surface", "from": ["Z+"], "box": [0, 0, round(-10 + math.sqrt(30 ** 2 - 15 ** 2), 3), 60, 30, 20], "r": 30, "axis": "X", "expect": "typed"},
        {"kind": "text", "from": ["Z+"], "box": box, "depth": 0.3, "face": "cylinder", "expect": "flag:OUT_OF_SCOPE"},
    ]


# Pairwise

def cbore_eaten_by_pocket():
    part = cut(Box(50, 40, 20, align=LO), pocket(8, 10, 30, 30, 15, 21, 3), zhole(30, 20, 6.6, -1, 21), zhole(30, 20, 11, 12, 21))
    return part, [
        {"kind": "pocket", "from": ["Z+"], "box": [8, 10, 15, 30, 30, 20], "depth": 5, "corner": 3, "expect": "typed"},
        {"kind": "counterbore", "axis": "Z", "at": [30, 20], "d": 11, "depth": 8, "from": ["Z+"], "open": True, "expect": "typed"},
        hole("Z", [30, 20], 6.6, 12, ["Z+", "Z-"], True),
    ]


def hole_into_opposite_pocket():
    part = cut(Box(50, 40, 20, align=LO), pocket(13, 12, 37, 28, -1, 8, 3), zhole(25, 20, 6, 7, 21))
    return part, [
        {"kind": "pocket", "from": ["Z-"], "box": [13, 12, 0, 37, 28, 8], "depth": 8, "corner": 3, "expect": "typed"},
        hole("Z", [25, 20], 6, 12, ["Z+", "Z-"], True),
    ]


def partial_hole_at_pocket_wall():
    part = cut(Box(50, 40, 20, align=LO), pocket(10, 10, 30, 30, 12, 21, 3), zhole(32, 20, 8, -1, 21))
    return part, [
        {"kind": "pocket", "from": ["Z+"], "box": [10, 10, 12, 30, 30, 20], "depth": 8, "corner": 3, "expect": "typed"},
        hole("Z", [32, 20], 8, 20, ["Z+", "Z-"], True),
    ]


def tslot(cx, y, run):
    # A neck Ø6 end mill's and a Ø14 x 6 T-slot cutter's path, `run` long between centres (their round ends).
    neck = Pos(cx, y, 8) * extrude(SlotCenterToCenter(run, 6), 13)
    return neck + Pos(cx, y, 8) * extrude(SlotCenterToCenter(run, 14), 6)


def tslot_closed_vs_open():
    part = cut(Box(70, 50, 20, align=LO), tslot(35, 13, 32), tslot(52.5, 37, 55))
    return part, [
        {"kind": "tslot", "from": ["Z+"], "box": [12, 6, 8, 58, 20, 20], "depth": 12, "width": 6, "wide": 14, "open": False,
         "note": "closed at both ends: the cutter's Ø14 head has no way in through the 6 neck", "expect": "flag:NO_DIRECTION"},
        {"kind": "tslot", "from": ["X+", "Z+"], "box": [18, 30, 8, 70, 44, 20], "depth": 12, "width": 6, "wide": 14, "open": True, "expect": "flag:NEEDS_SPECIAL_TOOL"},
    ]


def dovetail_through_vs_blind():
    tail = lambda x: Plane.XZ * make_face(Polyline((x - 10, 15), (x + 10, 15), (x + 4, 21), (x - 4, 21), close=True))
    blind = Pos(0, 28, 0) * extrude(tail(50), 29) + Pos(50, 28, 15) * Cone(10, 4, 6, align=HOLE)
    part = cut(Box(70, 40, 20, align=LO), Pos(0, 41, 0) * extrude(tail(18), 42), blind)
    return part, [
        {"kind": "dovetail", "from": ["Y+", "Y-", "Z+"], "box": [8, 0, 15, 28, 40, 20], "depth": 5, "width": 10, "wide": 20, "angle": 45, "through": True, "expect": "flag:NEEDS_SPECIAL_TOOL"},
        {"kind": "dovetail", "from": ["Y-", "Z+"], "box": [40, 0, 15, 60, 38, 20], "depth": 5, "width": 10, "wide": 20, "angle": 45, "through": False, "expect": "flag:NEEDS_SPECIAL_TOOL"},
    ]


def drafted_fillet_pocket():
    t = TAN(5)
    tool = Pos(25, 20, 12) * extrude(RectangleRounded(30 - 16 * t, 20 - 16 * t, 3), 9, taper=-5)
    part = cut(Box(50, 40, 20, align=LO), fillet(tool.edges().group_by(Axis.Z)[0], 2))
    return part, [
        {"kind": "pocket", "from": ["Z+"], "box": [10, 10, 12, 40, 30, 20], "depth": 8, "corner": 3, "angle": 5, "floor_r": 2, "expect": "typed"},
    ]


def angled_hole_on_slope():
    s, c = math.sin(math.radians(20)), math.cos(math.radians(20))
    part = Box(50, 30, 20, align=LO).split(Plane(origin=(25, 0, 20), z_dir=(s, 0, c)), keep=Keep.BOTTOM)
    top = Vector(37.5, 15, 20 - 12.5 * TAN(20))
    n = Vector(s, 0, c)
    part = cut(part, Pos(*(top - n * 8)) * Rot(0, 20, 0) * Cylinder(3, 10, align=HOLE))
    on = top - n * 4
    return part, [
        {"kind": "slope", "from": ["Y+", "Y-", "Z+"], "box": [25, 0, round(20 - 25 * TAN(20), 3), 50, 30, 20], "angle": 20, "expect": "typed"},
        {"kind": "hole", "dir": [round(s, 3), 0, round(c, 3)], "on": [round(on.X, 3), 15, round(on.Z, 3)], "d": 6, "depth": 8, "through": False, "from": [], "expect": "flag:NEEDS_SETUP"},
    ]


def engraving_floor_and_slope():
    a = math.radians(15)
    part = Box(70, 40, 20, align=LO).split(Plane(origin=(40, 0, 20), z_dir=(math.sin(a), 0, math.cos(a))), keep=Keep.BOTTOM)
    part = cut(part, pocket(6, 10, 30, 30, 15, 21, 3))
    floor_txt = Pos(18, 20, 14.8) * extrude(letters("AB", 6), 1)
    # On the slope: walls straight down, floor 0.3 under the slope (along its normal).
    above = Box(70, 40, 25, align=LO).split(Plane(origin=(40, 0, 20 - 0.3 / math.cos(a)), z_dir=(math.sin(a), 0, math.cos(a))), keep=Keep.TOP)
    slope_txt = Pos(55, 20, 0) * extrude(letters("12", 6), 25) & above
    b1, b2 = removed(part, floor_txt), removed(part, slope_txt)
    part = cut(part, floor_txt, slope_txt)
    return part, [
        {"kind": "pocket", "from": ["Z+"], "box": [6, 10, 15, 30, 30, 20], "depth": 5, "corner": 3, "expect": "typed"},
        {"kind": "text", "from": ["Z+"], "box": b1, "depth": 0.2, "face": "pocket floor", "expect": "typed"},
        {"kind": "slope", "from": ["Y+", "Y-", "Z+"], "box": [40, 0, round(20 - 30 * TAN(15), 3), 70, 40, 20], "angle": 15, "expect": "typed"},
        {"kind": "text", "from": ["Z+"], "box": b2, "depth": 0.3, "face": "slope", "expect": "flag:OUT_OF_SCOPE"},
    ]


def thin_plate():
    part = cut(Box(80, 60, 3, align=LO), pocket(25, 20, 55, 40, 1.5, 4, 3))
    return part, [
        {"kind": "pocket", "from": ["Z+"], "box": [25, 20, 1.5, 55, 40, 3], "depth": 1.5, "corner": 3, "expect": "typed"},
    ]


def side_setup():
    slot = Plane.YZ * (Pos(20, 10) * SlotOverall(12, 4, rotation=90))
    part = cut(Box(50, 40, 20, align=LO), Pos(44, 0, 0) * extrude(slot, 7))
    return part, [
        {"kind": "slot", "from": ["X+"], "box": [44, 18, 4, 50, 22, 16], "depth": 6, "length": 12, "width": 4, "corner": 2, "expect": "flag:NEEDS_SETUP"},
    ]


def dome_with_pocket():
    dome = Pos(22, 20, 12) * Sphere(12).split(Plane.XY, keep=Keep.TOP)
    part = add(Box(60, 40, 12, align=LO), dome)
    tool = pocket(32, 10, 52, 30, 6, 25, 3)
    box = removed(part, tool)
    part = cut(part, tool)
    return part, [
        {"kind": "step", "from": ["Z+"], "box": [0, 0, 12, 60, 40, 24], "depth": 12, "expect": "typed"},
        {"kind": "dome", "from": ["Z+"], "box": [10, 8, 12, 32, 32, 24], "d": 24, "height": 12, "expect": "typed"},
        {"kind": "pocket", "from": ["Z+"], "box": box, "depth": 6, "corner": 3, "expect": "typed"},
    ]


EXPECT = {"typed", "flag:NEEDS_SETUP", "flag:NEEDS_SPECIAL_TOOL", "flag:NO_DIRECTION", "flag:OUT_OF_SCOPE", "declared"}

# name: (make, size); size None: the part's own box (a spline top).
PARTS = {
    "cat-flange-ring": (flange_ring, (60, 60, 20)),
    "cat-obround-boss": (obround_boss, (60, 40, 18)),
    "cat-tapered-boss": (tapered_boss, (50, 50, 20)),
    "cat-corner-notch": (corner_notch, (50, 40, 20)),
    "cat-slab-bosses": (slab_bosses, (70, 40, 18)),
    "cat-pocket-island": (pocket_island, (60, 40, 20)),
    "cat-floor-fillet-pocket": (floor_fillet_pocket, (50, 40, 20)),
    "cat-drafted-pocket": (drafted_pocket, (50, 40, 20)),
    "cat-sloped-floor-pocket": (sloped_floor_pocket, (60, 40, 20)),
    "cat-through-cutout": (through_cutout, (60, 40, 12)),
    "cat-obround-through": (obround_through, (60, 40, 12)),
    "cat-spline-pocket": (spline_pocket, (60, 50, 20)),
    "cat-arc-slot": (arc_slot, (60, 40, 15)),
    "cat-v-groove": (v_groove, (60, 40, 20)),
    "cat-ball-slot": (ball_slot, (60, 40, 20)),
    "cat-tapered-slot": (tapered_slot, (60, 40, 20)),
    "cat-interrupted-hole": (interrupted_hole, (50, 30, 30)),
    "cat-back-counterbore": (back_counterbore, (40, 30, 20)),
    "cat-back-chamfer": (back_chamfer, (40, 30, 15)),
    "cat-tap-drill": (tap_drill, (60, 30, 15)),
    "cat-hole-pattern": (hole_pattern, (80, 60, 12)),
    "cat-woodruff": (woodruff, (70, 40, 24)),
    "cat-side-keyseat": (side_keyseat, (60, 40, 20)),
    "cat-rounded-end": (rounded_end, (50, 40, 20)),
    "cat-vertical-chamfer": (vertical_chamfer, (50, 40, 20)),
    "cat-variable-blend": (variable_blend, (50, 40, 20)),
    "cat-floor-fillet": (floor_fillet, (50, 40, 20)),
    "cat-torus-groove": (torus_groove, (60, 60, 22)),
    "cat-freeform": (freeform, None),
    "cat-dome-pocket": (dome_pocket, (60, 60, 25)),
    "cat-embossed": (embossed, (60, 30, 10.5)),
    "cat-curved-engraving": (curved_engraving, (60, 30, 20)),
    "pair-cbore-eaten-by-pocket": (cbore_eaten_by_pocket, (50, 40, 20)),
    "pair-hole-into-opposite-pocket": (hole_into_opposite_pocket, (50, 40, 20)),
    "pair-partial-hole-at-pocket-wall": (partial_hole_at_pocket_wall, (50, 40, 20)),
    "pair-tslot-closed-vs-open": (tslot_closed_vs_open, (70, 50, 20)),
    "pair-dovetail-through-vs-blind": (dovetail_through_vs_blind, (70, 40, 20)),
    "pair-drafted-fillet-pocket": (drafted_fillet_pocket, (50, 40, 20)),
    "pair-angled-hole-on-slope": (angled_hole_on_slope, (50, 30, 20)),
    "pair-engraving-floor-and-slope": (engraving_floor_and_slope, (70, 40, 20)),
    "pair-thin-plate": (thin_plate, (80, 60, 3)),
    "pair-side-setup": (side_setup, (50, 40, 20)),
    "pair-dome-with-pocket": (dome_with_pocket, (60, 40, 24)),
}

OUT.mkdir(parents=True, exist_ok=True)
for name, (make, size) in PARTS.items():
    part, key = make()
    bb6 = bb(part)
    got = tuple(round(bb6[i + 3] - bb6[i], 3) for i in range(3))
    size = size or got
    # Self-check: one valid solid of the drawn size, its corner at the origin, every feature with an expect.
    assert len(part.solids()) == 1 and part.is_valid, name
    assert all(abs(g - w) < 1e-3 for g, w in zip(got, size)) and all(abs(v) < 1e-3 for v in bb6[:3]), (name, got, bb6)
    assert all(f.get("expect") in EXPECT for f in key), name
    path = OUT / f"{name}.step"
    export_step(part, str(path), unit=Unit.MM, timestamp="2026-01-01T00:00:00")
    (OUT / f"{name}.json").write_text(json.dumps({"size": list(size), "features": key}, indent=1) + "\n")
    print(f"{name}: {size[0]} x {size[1]} x {size[2]}, {len(key)} shapes, {len(part.faces())} faces, {part.volume:.0f} mm3")
