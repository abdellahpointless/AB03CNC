"""
Test parts for the planner rules of 2026-11-30 (A053-A056): an arc drilled first, a tooth that stops the milling, a
rounded edge made by the corner-radius mill in the clamping before, lettering engraved by the graver.

  rule-keyhole    50 x 30 x 15. A pocket 6 deep from the top: a slot 20 x 8 ending in a round Ø12 (an arc of 276°
                  open into the slot). The arc is drilled before the pocket is milled.
  rule-tooth      40 x 20 x 6. A slot 20 x 6 through from the top; on its Y- wall a tooth 1 wide and 1.5 out standing
                  from the top down to 3 mm under it (under the tooth the slot is open to the bottom).
  rule-tooth-flange  50 x 30 x 27. A body 30 x 16 x 22 on a flange 5 thick; on its Y+ wall a tooth 2 wide and 1.5 out,
                  4 high, 7 mm under the top; under it the flange (no clamping from below reaches its shadow). Ø1 reliefs at
                  its two corners, 0.1 mm out of the wall, from the top down to the tooth's underside.
  rule-side-slot  40 x 12 x 15. A slot 16 wide, 4 deep in from its Y- face, through its height, its back corners square
                  (no round): from the top or the bottom an end mill leaves its radius there, so a clamping facing that
                  wall makes it. A Ø3.6 hole through the top beside it (a Ø3.5 drill drills it).
  rule-hidden-chamfer 60 x 30 x 20. A T-slot closed at both ends (neck 6 wide from the top, wings 14 wide, 6 high, 8 over
                  the bottom); the wings' outer bottom corners filled 1 mm at 45°: chamfers under the lips no straight tool
                  along any axis reaches (ignored, named); the top's two long outer edges 1 mm too (reached from the top).
  rule-edge-r5    40 x 30 x 20. One top edge (the Y+ one along X) rounded R5: the corner-radius mill makes it from the top.
  rule-lettered   60 x 30 x 8. Block letters "T", "L" and "1" 5 high, strokes 0.6 wide, 0.3 deep on the top; a pocket
                  20 x 10, 3 deep, with "17" 3 high, 0.2 deep on its floor; a seal groove 1.5 wide 1 deep round the
                  pocket, and on the top a slot 10 x 1.5 and a ring groove Ø6 1 wide, both 0.5 deep: no lettering (an
                  end mill's).
  rule-notch-arc  40 x 30 x 15. A half hole R1.4 in its Y+ face at the bottom, 5 high (axis X 20, Y 30). The turned-over
                  clamping makes it: a Ø3 only reaches into it 0.4 mm short of its bottom, so a mill under Ø2.8 takes it.
  rule-stepped-chamfer 40 x 30 x 12. From the top a step 26 x 20, 1.5 deep (R3 corners), and in it a pocket 24 x 18, 4 deep
                  from the top (R2 corners), its rim chamfered 0.5: the ledge beside the chamfer is 1 wide, so a graver whose
                  tip goes the usual 0.3 under it cuts the step's wall; a Ø4 with its tip deeper (1 to 1.5) does not.
  rule-hole-slot-end 30 x 20 x 16. A Ø6 hole from the bottom, 10 deep, flat-bottomed (axis X 15, Y 10); into its flat end
                  from the top a slot 2 wide with round ends (X 12 to 21, 6 deep): only a ring of the hole's end opens,
                  so the hole is not through (a Ø6 drill from the top would cut the slot's sides); its flat end is its.
  rule-chamfer-corner 40 x 30 x 15. Its two vertical edges at X 0 chamfered 2 at 45°, then its top edges and its two
                  vertical edges at X 40 chamfered 0.5 in one go: at X 0 the bevels' top edges are chamfered (a corner face
                  sloping three ways, 45° only from the top, along the bevel), at X 40 three chamfers meet in a triangle no
                  side sees at 45°. Four chamfer corners no tool makes as drawn (named, never a ball end mill's).
  rule-chamfer-groove 40 x 30 x 15. Its two long top edges (along X) chamfered 0.5; a half-round groove R2 along X down the
                  middle of the top (Y 15): its walls slope through the chamfers' heights, where no graver may run.
  rule-end-notch  40 x 30 x 15. A pocket 20 x 10, 4 deep, in the top; in the bottom a notch 8 wide, 3 deep, open at the
                  X+ end, its other end round (R4, centre X 33, Y 15): the turned-over clamping's jaws stand higher than its
                  floor, out of its way, so its mill goes in from the free end (CUST-D's, left half deep then cut from below).
  rule-corner-notch 40 x 30 x 15. From the top a step 14 x 12, 8 deep, at its X+ Y+ corner: one sharp inside corner (X 26,
                  Y 18) between two walls each open to its side; and a pocket 10 x 8, 4 deep, its corners square (closed: no side
                  reaches them). A clamping facing a wall of the step makes its corner sharp, none the pocket's.
  rule-round-slot 40 x 30 x 15. Its four upright edges rounded R4 (the outline's arcs, made by clamping 1's contour); a
                  slot 16 wide, 4 deep in from its Y- face, through its height, its back corners square (a Y- clamping for
                  them): the arcs lie flat in that clamping, never finished again there with a ball end mill.
  rule-stepped-bore 40 x 30 x 20. From the top a counterbore Ø10, 4 deep (axis X 12, Y 15), under it a flat-bottomed blind
                  bore Ø7 down to 10 under the top, and in its floor a Ø2 hole through, 0.7 mm off the axis (X 12.7): the
                  floor round the small hole is drawn flat, so a drill's cone may not stay on it. Beside it a plain
                  flat-bottomed blind hole Ø7, 9 deep (X 28, Y 15).
  rule-open-counterbore 40 x 30 x 15. A Ø4 hole through (X 20, Y 3.9) with a counterbore Ø9, 4 deep, that breaks out of
                  the Y- face by 0.6 mm (an open counterbore): made from inside the part, never by a pass outside it.
  rule-open-bore  30 x 22 x 10. A blind bore Ø18, 6 deep, from the top, its axis 8.3 mm in from the X- face (X 8.3, Y 11):
                  it breaks out of that face through a mouth 7 wide, narrower than the big mills.
  rule-hole-over-slot 24 x 20 x 12. A flat-bottomed blind hole Ø4, 8 deep, from the top (X 12, Y 10); from the bottom a
                  slot 1.2 wide, 2.4 long with round ends, 4 deep, under its middle (shorter than the hole is wide):
                  the floor round the slot is drawn flat, no drill point.
  rule-slot-over-hole 20 x 20 x 18. A Ø5 hole from the bottom, 11 deep; from the top a slot 2 wide with round ends
                  (X 8 to 12) down to the hole's flat end, wholly over the hole: no floor of its own, a room all the same.
  rule-hole-in-slot-wall 60 x 40 x 20. From the top a slot 14 wide (Y 10 to 24), 10 deep, open at both ends (along X);
                  a Ø5 hole through with its axis on the slot's Y+ wall (X 30, Y 24): half of it stands in the wall, the
                  other half is the slot's. The slot's mill runs straight along the wall across the drilled hole's mouth.
  rule-short-slots 50 x 30 x 12. Two slots 5 wide with round ends through it along X (Y 15): one 5.2 between its ends'
                  axes (X 9 and 14.2), one 9 (X 27 and 36). A Ø4.8 or Ø4.9 drill at both ends of the short one would leave
                  0.3 to 0.4 mm between its two holes: one end of it is drilled, both of the long one.
  rule-side-seat  30 x 20 x 15. In its Y- face (X 15, Z 7.5) a blind hole Ø3, 7 deep, drawn with a drill point, and
                  round its mouth a seat Ø4, 0.5 deep: a ring 0.5 wide round the drilled hole, made in a side clamping.
  rule-hole-into-cavity 40 x 30 x 20. From its Y- face a cavity 20 wide, 8 high (Z 6 to 14, its corners R3), 18 deep;
                  from the top a Ø4 hole (X 20, Y 9) through the 6 mm wall over the cavity: under it only the cavity,
                  down to its floor 14 under the top (drilled on to there: no wall round the drill's point, no floor of
                  the hole's own to flatten).
  rule-groove-bore 30 x 30 x 20. A flat-bottomed blind bore Ø4, 8 deep, from the top (X 15, Y 15), a relief groove Ø6,
                  1.5 high, round its floor: its wall ends over the groove, its floor is its own all the same.
  rule-far-chamfer-hole 30 x 20 x 12. A Ø4 hole through (X 15, Y 10), its rim in the bottom face chamfered 0.2: its
                  wall ends 0.2 over the bottom, the hole is through all the same.
  rule-thin-rim   30 x 19 x 16. A pocket 29.5 x 18.5, 5 deep, in the top (corners R4): a rim 0.25 thick all round it.
                  With the blank 4 mm wider, the rim's long walls lie between two rows of the 0.35 mm samples the planner
                  chooses its sides on (no sample in them): they are the part, not stock left for a side clamping.
  rule-window-sill 40 x 24 x 12. A notch 20 wide, 10 deep in from its Y+ face, through its height (two arms); the arms'
                  ends 3 mm lower over their last 3 mm, the inner edge of each lowered end rounded R2 (3 mm long, upright
                  from Y+). In the notch's back wall a window 10 x 3 (R1), 3 deep, its sill 0.5 mm over the rounds' axes:
                  the wall under it has no rounded edge, and the rounds are too short for a corner-radius mill's pass.
  rule-drill-points 40 x 20 x 16. Two blind holes Ø6, 10 deep, from the top, each drawn with a 118° drill point (X 8
                  and 18, Y 10), and the top's X+ Y+ corner cut off by a face sloping to all three axes (12 along X, 6
                  along Y, 4 down): the points are the drill's own shape, the sloped face a 3D surface (45 mm²).
  rule-side-window 40 x 30 x 20. A window 2.2 wide, 8.2 high with round ends (Y 15, Z 10) through its 40 mm along X:
                  deeper than the Ø2 mills reach from one end, so a clamping from the other end takes its far end.
  rule-window-corners 26 x 30 x 22. A window 16 wide, 8 high (Y 7 to 23, Z 8 to 16), its corners R2.5, through its
                  26 mm along X: a clamping from X cuts it through from one end, its rest mill making the corners down to
                  the far face (the level under the part, too).
  rule-relief-posts 30 x 17.5 x 24. A wall (Y 0 to 16) with a tooth 3.5 wide, 1.5 out of its Y- face (X 13.25 to 16.75,
                  Z 3 to 13), and an R1 relief at each side of its root (axes X 13 and 17, Y -0.7), from the bottom up to 14:
                  0.3 into the wall, the wall whole over them. Only the turned-over clamping reaches them; the first leaves
                  a post round each so its drill enters whole stock (Ø2, the arc's own), its mills then taking the post.
  rule-thin-through 30 x 20 x 12. A slot 0.6 wide, 6 long (X 12 to 18, Y 10), through its 12 mm: narrower than any end
                  mill, open to both clampings and cut by neither (43 mm³ no tool reaches).
  rule-holes-over-parallel 30 x 20 x 12. Four Ø1.8 holes through, 3 mm in from the Y- face (X 6, 12, 18, 24), each with a
                  counterbore Ø4, 1.5 deep, from the bottom: drilled in the turned-over clamping over a parallel (the
                  drill's point 0.95 mm into it), their full Ø through the part.
  rule-slot-ends  30 x 20 x 10. Two blind slots with round ends from the top: one 4.5 wide, 6 deep (its ends' axes at
                  X 8 and 22, Y 13), one 1 wide, 4 deep (X 10 and 16, Y 5). The shop has a Ø4.5 and a Ø1 drill: each
                  round end is drilled at its own Ø before its slot is milled (Ø1 is the smallest drill: none under it).
  rule-plunged-jaw  56 x 24 x 16. From the top two Ø8 counterbores 12 deep, each over a Ø3 hole through, along X: one
                  closed (X 14, Y 12), one breaking out of the Y+ face by 0.5 mm (X 42, Y 20.5). Turned over, they are the
                  second clamping's, their floors under its jaw tops: the open one's end mill would go down into the jaw.
  rule-plunged-bores 56 x 24 x 16. Along Y 12 from the top: a counterbore Ø8, 5 deep, over a Ø3 hole through (X 9); a
                  flat-bottomed blind hole Ø4, 10 deep (X 21); a counterbore Ø7, 5 deep, over a Ø3 hole through (X 32:
                  the shop has no Ø7 end mill); a flat-bottomed blind hole Ø4.5, 8 deep (X 43: a Ø4.5 drill, no Ø4.5
                  end mill); a flat-bottomed blind hole Ø3, 8 deep (X 51: a pin's Ø on a pin plate, drilled Ø2.96 there).
                  And a counterbore Ø8, 5 deep, over a Ø3 hole through at X 43, Y 20.5: it breaks out of the Y+ face
                  by 0.5 mm (open at the part's edge).
  rule-pin-plate  60 x 40 x 12. Four holes through along Y 20: Ø6 (X 12), Ø8 (X 27), Ø3 (X 41) and Ø10 (X 51). On a pin
                  plate the Ø6 and the Ø8 are fit holes (a pilot drill, then the end mill of their Ø straight down it), the
                  Ø3 its pin hole and the Ø10 a plain drilled hole; on any other part each takes its own drill.
  rule-wall-notch 44 x 30 x 30. A cavity 30 x 22, 24 deep, from the bottom (a 6 mm top, walls 4 thick); a notch 8 wide
                  through the X- wall over its whole height: in the top 6 mm it has a back wall with two square corners
                  (a clamping facing X- makes them), under that it is a gap in the wall into the cavity. Three ledges 1 mm
                  wide down the X+ end (8, 16 and 24 under the top): levels for the mills. Clamping 1's small mill goes
                  down the gap once, under the band left to the side clamping.
  rule-counterbore-up 40 x 30 x 12. In the bottom two pockets 8 x 20, 6 deep, and a blind hole Ø5, 5 deep (the busy
                  face, and the one that reaches more of the volume); a Ø4 hole through (X 10, Y 20) with a counterbore
                  Ø8, 4 deep, in the TOP: the counterbore's face goes up in clamping 1.
  rule-counterbore-blind  The same plate, the Ø4 hole blind (7 deep from the top, under its counterbore): the top is
                  not pulled up first.
  rule-countersink-far  The same plate, the Ø4 hole through with a 90° countersink Ø8 in the top and no counterbore:
                  the top is not pulled up first.

Run with build123d: python tools/test-part/make_rule_parts.py [out-dir] (default tests/models).
  rule-held-slot  13 x 18 x 12. A slot 5 wide through its height, open to X+, its square end 1.95 mm from the X- face:
                  the X+ clamping (for its corners) holds it 3 mm deep, so the slot's end runs into the faces it holds.
"""
import math
import sys
from pathlib import Path
from build123d import Align, Axis, Box, BuildSketch, Circle, Cone, Cylinder, GeomType, Locations, Plane, Pos, Rectangle, Rot, chamfer, export_step, extrude, fillet, Unit

LO = (Align.MIN, Align.MIN, Align.MIN)
OUT = Path(sys.argv[1]) if len(sys.argv) > 1 else Path(__file__).resolve().parents[2] / 'tests' / 'models'


def keyhole():
    p = Box(50, 30, 15, align=LO)
    with BuildSketch(Plane.XY.offset(15)) as s:
        with Locations((14, 15)):
            Rectangle(20, 8, align=(Align.MIN, Align.CENTER))
        with Locations((36, 15)):
            Circle(6)
    return p - extrude(s.sketch, amount=-6)


def tooth():
    p = Box(40, 20, 6, align=LO)
    p -= Pos(10, 7, 0) * Box(20, 6, 6, align=LO)
    p += Pos(19.5, 7, 3) * Box(1, 1.5, 3, align=LO)
    return p


def tooth_flange():
    p = Box(50, 30, 5, align=LO) + Pos(10, 7, 5) * Box(30, 16, 22, align=LO)
    p += Pos(19, 23, 16) * Box(2, 1.5, 4, align=LO)
    for x in (19, 21):
        p -= Pos(x, 23.1, 16) * Cylinder(0.5, 12, align=(Align.CENTER, Align.CENTER, Align.MIN))
    return p


def side_slot():
    p = Box(40, 12, 15, align=LO)
    p -= Pos(12, 0, 0) * Box(16, 4, 15, align=LO)
    p -= Pos(5, 8, 0) * Cylinder(1.8, 15, align=(Align.CENTER, Align.CENTER, Align.MIN))
    return p


def hidden_chamfer():
    p = Box(60, 30, 20, align=LO) - Pos(10, 12, 8) * Box(40, 6, 13, align=LO) - Pos(10, 8, 8) * Box(40, 14, 6, align=LO)
    e = [x for x in p.edges().filter_by(Axis.X) if abs(x.center().Z - 8) < 1e-6 and min(abs(x.center().Y - 8), abs(x.center().Y - 22)) < 1e-6]
    # And the outline's top edges along X, 1 mm too: reached from the top (one chamfer shape with the hidden ones).
    e += [x for x in p.edges().filter_by(Axis.X) if abs(x.center().Z - 20) < 1e-6 and min(abs(x.center().Y), abs(x.center().Y - 30)) < 1e-6]
    return chamfer(e, length=1)


def notch_arc():
    return Box(40, 30, 15, align=LO) - Pos(20, 30, 0) * Cylinder(1.4, 5, align=(Align.CENTER, Align.CENTER, Align.MIN))


def end_notch():
    p = Box(40, 30, 15, align=LO) - Pos(10, 10, 11) * Box(20, 10, 4, align=LO)
    with BuildSketch(Plane.XY) as s:
        with Locations((33, 15)):
            Circle(4)
            Rectangle(7.5, 8, align=(Align.MIN, Align.CENTER))
    return p - extrude(s.sketch, amount=3)


def corner_notch():
    p = Box(40, 30, 15, align=LO) - Pos(26, 18, 7) * Box(14, 12, 8, align=LO)
    return p - Pos(6, 6, 11) * Box(10, 8, 4, align=LO)


def round_slot():
    p = fillet(Box(40, 30, 15, align=LO).edges().filter_by(Axis.Z), radius=4)
    return p - Pos(12, 0, 0) * Box(16, 4, 15, align=LO)


def stepped_chamfer():
    def rounded(box, r):
        return fillet(box.edges().filter_by(Axis.Z), r)
    p = Box(40, 30, 12, align=LO) - Pos(7, 5, 10.5) * rounded(Box(26, 20, 2, align=LO), 3) - Pos(8, 6, 8) * rounded(Box(24, 18, 3, align=LO), 2)
    rim = [x for x in p.edges() if abs(x.center().Z - 10.5) < 1e-6 and 7.9 < x.center().X < 32.1 and 5.9 < x.center().Y < 24.1]
    return chamfer(rim, length=0.5)


def hole_slot_end():
    up = (Align.CENTER, Align.CENTER, Align.MIN)
    slot = Pos(16.5, 10, 10) * Box(7, 2, 6, align=up) + Pos(13, 10, 10) * Cylinder(1, 6, align=up) + Pos(20, 10, 10) * Cylinder(1, 6, align=up)
    return Box(30, 20, 16, align=LO) - Pos(15, 10, 0) * Cylinder(3, 10, align=up) - slot


def stepped_bore():
    up = (Align.CENTER, Align.CENTER, Align.MIN)
    p = Box(40, 30, 20, align=LO) - Pos(12, 15, 16) * Cylinder(5, 4, align=up) - Pos(12, 15, 10) * Cylinder(3.5, 6, align=up) - Pos(12.7, 15, 0) * Cylinder(1, 10, align=up)
    return p - Pos(28, 15, 11) * Cylinder(3.5, 9, align=up)


def open_counterbore():
    up = (Align.CENTER, Align.CENTER, Align.MIN)
    return Box(40, 30, 15, align=LO) - Pos(20, 3.9, 0) * Cylinder(2, 15, align=up) - Pos(20, 3.9, 11) * Cylinder(4.5, 4, align=up)


def open_bore():
    up = (Align.CENTER, Align.CENTER, Align.MIN)
    return Box(30, 22, 10, align=LO) - Pos(8.3, 11, 4) * Cylinder(9, 6, align=up)


def hole_over_slot():
    up = (Align.CENTER, Align.CENTER, Align.MIN)
    slot = Pos(12, 10, 0) * Box(1.2, 1.2, 4, align=up) + Pos(11.4, 10, 0) * Cylinder(0.6, 4, align=up) + Pos(12.6, 10, 0) * Cylinder(0.6, 4, align=up)
    return Box(24, 20, 12, align=LO) - Pos(12, 10, 4) * Cylinder(2, 8, align=up) - slot


def slot_over_hole():
    up = (Align.CENTER, Align.CENTER, Align.MIN)
    slot = Pos(10, 10, 11) * Box(2, 2, 7, align=up) + Pos(9, 10, 11) * Cylinder(1, 7, align=up) + Pos(11, 10, 11) * Cylinder(1, 7, align=up)
    return Box(20, 20, 18, align=LO) - Pos(10, 10, 0) * Cylinder(2.5, 11, align=up) - slot


def hole_in_slot_wall():
    up = (Align.CENTER, Align.CENTER, Align.MIN)
    return Box(60, 40, 20, align=LO) - Pos(0, 10, 10) * Box(60, 14, 10, align=LO) - Pos(30, 24, 0) * Cylinder(2.5, 20, align=up)


def short_slots():
    def slot(x0, x1):
        with BuildSketch(Plane.XY) as s:
            with Locations(((x0 + x1) / 2, 15)):
                Rectangle(x1 - x0, 5)
            with Locations((x0, 15), (x1, 15)):
                Circle(2.5)
        return extrude(s.sketch, amount=12)
    return Box(50, 30, 12, align=LO) - slot(9, 14.2) - slot(27, 36)


def side_seat():
    along = (Align.CENTER, Align.CENTER, Align.MIN)
    at = lambda y: Pos(15, y, 7.5) * Rot(-90, 0, 0)
    return Box(30, 20, 15, align=LO) - at(0) * Cylinder(2, 0.5, align=along) - at(0) * Cylinder(1.5, 7, align=along) - at(7) * Cone(1.5, 0, 0.9, align=along)


def hole_into_cavity():
    up = (Align.CENTER, Align.CENTER, Align.MIN)
    cavity = Box(20, 18, 8, align=LO)
    cavity = Pos(10, 0, 6) * fillet(cavity.edges().filter_by(Axis.Y), radius=3)
    return Box(40, 30, 20, align=LO) - cavity - Pos(20, 9, 14) * Cylinder(2, 6, align=up)


def groove_bore():
    up = (Align.CENTER, Align.CENTER, Align.MIN)
    return Box(30, 30, 20, align=LO) - Pos(15, 15, 12) * Cylinder(2, 8, align=up) - Pos(15, 15, 12) * Cylinder(3, 1.5, align=up)


def thin_rim():
    pocket = fillet(Box(29.5, 18.5, 6, align=LO).edges().filter_by(Axis.Z), radius=4)
    return Box(30, 19, 16, align=LO) - Pos(0.25, 0.25, 11) * pocket


def far_chamfer_hole():
    p = Box(30, 20, 12, align=LO) - Pos(15, 10, 0) * Cylinder(2, 12, align=(Align.CENTER, Align.CENTER, Align.MIN))
    rim = [x for x in p.edges().filter_by(GeomType.CIRCLE) if abs(x.center().Z) < 1e-6]
    return chamfer(rim, length=0.2)


def window_sill():
    p = Box(40, 24, 12, align=LO) - Pos(10, 14, 0) * Box(20, 10, 12, align=LO) - Pos(0, 21, 8) * Box(40, 3, 4, align=LO)
    p = fillet([x for x in p.edges().filter_by(Axis.Y) if abs(x.center().Z - 8) < 1e-6 and min(abs(x.center().X - 10), abs(x.center().X - 30)) < 1e-6], radius=2)
    return p - Pos(15, 11, 6.5) * fillet(Box(10, 3, 3, align=LO).edges().filter_by(Axis.Y), radius=1)


def drill_points():
    up = (Align.CENTER, Align.CENTER, Align.MIN)
    tip = 3 / math.tan(math.radians(59))
    hole = Pos(0, 0, tip) * Cylinder(3, 10, align=up) + Cone(0, 3, tip, align=up)
    p = Box(40, 20, 16, align=LO) - Pos(8, 10, 6 - tip) * hole - Pos(18, 10, 6 - tip) * hole
    return p - Plane(origin=(28, 20, 16), z_dir=(1, 2, 3)) * Box(60, 60, 30, align=up)


def side_window():
    up = (Align.CENTER, Align.CENTER, Align.MIN)
    slot = Box(6, 2.2, 40, align=up) + Pos(-3, 0, 0) * Cylinder(1.1, 40, align=up) + Pos(3, 0, 0) * Cylinder(1.1, 40, align=up)
    return Box(40, 30, 20, align=LO) - Pos(0, 15, 10) * Rot(0, 90, 0) * slot


def window_corners():
    w = Pos(-1, 7, 8) * Box(28, 16, 8, align=LO)
    return Box(26, 30, 22, align=LO) - fillet(w.edges().filter_by(Axis.X), 2.5)


def relief_posts():
    up = (Align.CENTER, Align.CENTER, Align.MIN)
    part = Box(30, 16, 24, align=LO) + Pos(13.25, -1.5, 3) * Box(3.5, 1.5, 10, align=LO)
    return part - Pos(13, -0.7, -1) * Cylinder(1, 15, align=up) - Pos(17, -0.7, -1) * Cylinder(1, 15, align=up)


def held_slot():
    return Box(13, 18, 12, align=LO) - Pos(1.95, 7, 0) * Box(11.05, 5, 12, align=LO)


def thin_through():
    return Box(30, 20, 12, align=LO) - Pos(15, 10, 0) * Box(6, 0.6, 12, align=(Align.CENTER, Align.CENTER, Align.MIN))


def holes_over_parallel():
    up = (Align.CENTER, Align.CENTER, Align.MIN)
    p = Box(30, 20, 12, align=LO)
    for x in (6, 12, 18, 24):
        p -= Pos(x, 3, 0) * Cylinder(0.9, 12, align=up) + Pos(x, 3, 0) * Cylinder(2, 1.5, align=up)
    return p


def slot_ends():
    def slot(x0, x1, y, w, depth):
        with BuildSketch(Plane.XY.offset(10)) as s:
            with Locations(((x0 + x1) / 2, y)):
                Rectangle(x1 - x0, w)
            with Locations((x0, y), (x1, y)):
                Circle(w / 2)
        return extrude(s.sketch, amount=-depth)
    return Box(30, 20, 10, align=LO) - slot(8, 22, 13, 4.5, 6) - slot(10, 16, 5, 1, 4)


def plunged_bores():
    def down(x, d, depth, y=12):
        return Pos(x, y, 16 - depth) * Cylinder(d / 2, depth, align=(Align.CENTER, Align.CENTER, Align.MIN))
    p = Box(56, 24, 16, align=LO) - down(9, 8, 5) - down(9, 3, 16) - down(21, 4, 10) - down(32, 7, 5) - down(32, 3, 16)
    return p - down(43, 4.5, 8) - down(51, 3, 8) - down(43, 8, 5, 20.5) - down(43, 3, 16, 20.5)


def plunged_jaw():
    def down(x, y, d, depth):
        return Pos(x, y, 16 - depth) * Cylinder(d / 2, depth, align=(Align.CENTER, Align.CENTER, Align.MIN))
    return Box(56, 24, 16, align=LO) - down(14, 12, 8, 14) - down(14, 12, 3, 16) - down(42, 20.5, 8, 14) - down(42, 20.5, 3, 16)


def pin_plate():
    p = Box(60, 40, 12, align=LO)
    for x, d in ((12, 6), (27, 8), (41, 3), (51, 10)):
        p -= Pos(x, 20, 0) * Cylinder(d / 2, 12, align=(Align.CENTER, Align.CENTER, Align.MIN))
    return p


def wall_notch():
    p = Box(44, 30, 30, align=LO) - Pos(4, 4, 0) * Box(30, 22, 24, align=LO) - Pos(0, 11, 0) * Box(4, 8, 30, align=LO)
    for k in (1, 2, 3):
        p -= Pos(40 + k, 0, 30 - 8 * k) * Box(4 - k, 30, 8, align=LO)
    return p


def first_side(top):
    up = (Align.CENTER, Align.CENTER, Align.MIN)
    p = Box(40, 30, 12, align=LO) - Pos(18, 5, 0) * Box(8, 20, 6, align=LO) - Pos(29, 5, 0) * Box(8, 20, 6, align=LO) - Pos(10, 6, 0) * Cylinder(2.5, 5, align=up)
    p -= Pos(10, 20, 5 if top == 'blind' else 0) * Cylinder(2, 7 if top == 'blind' else 12, align=up)
    return p - (Pos(10, 20, 10) * Cone(2, 4, 2, align=up) if top == 'countersink' else Pos(10, 20, 8) * Cylinder(4, 4, align=up))


def edge_r5():
    p = Box(40, 30, 20, align=LO)
    e = [x for x in p.edges().filter_by(Axis.X) if x.center().Z > 19 and x.center().Y > 29]
    return fillet(e, radius=5)


def bars(x, y, z, depth, strokes):
    """Block letters: each stroke a bar (x0, y0, w, h) from (x, y) on the face at z, depth deep."""
    out = None
    for x0, y0, w, h in strokes:
        b = Pos(x + x0, y + y0, z - depth) * Box(w, h, depth + 1, align=LO)
        out = b if out is None else out + b
    return out


def lettered():
    p = Box(60, 30, 8, align=LO)
    p -= Pos(35, 10, 5) * Box(20, 10, 4, align=LO)
    # A seal groove round the pocket, 1.5 wide and 1 deep: not lettering (25 mm and more round).
    p -= Pos(32, 7, 7) * Box(26, 16, 2, align=LO) - Pos(33.5, 8.5, 6) * Box(23, 13, 3, align=LO)
    w = 0.6
    T = [(0, 4.4, 3, w), (1.2, 0, w, 5)]
    L = [(0, 0, w, 5), (0, 0, 3, w)]
    ONE = [(1.2, 0, w, 5), (0.4, 4.4, 1.4, w)]
    for x, letter in ((5, T), (10, L), (15, ONE)):
        p -= bars(x, 12.5, 8, 0.3, letter)
    # "17" 3 high on the pocket floor, 3.5 mm from its walls: the graver's cone clears them.
    p -= bars(42, 13.5, 5, 0.2, [(0.8, 0, w, 3), (0.2, 2.4, 1.2, w)])
    p -= bars(45, 13.5, 5, 0.2, [(0, 2.4, 2, w), (1.4, 0, w, 3)])
    p -= bars(5, 3, 8, 0.5, [(0, 0, 10, 1.5)])
    p -= Pos(25, 4, 7.5) * (Cylinder(3, 1, align=(Align.CENTER, Align.CENTER, Align.MIN)) - Cylinder(2, 1, align=(Align.CENTER, Align.CENTER, Align.MIN)))
    return p


def chamfer_groove():
    p = Box(40, 30, 15, align=LO)
    p = chamfer(p.edges().filter_by(Axis.X).filter_by(lambda e: e.center().Z > 14.99), length=0.5)
    return p - Pos(20, 15, 15) * Rot(0, 90, 0) * Cylinder(2, 40)


def chamfer_corner():
    p = Box(40, 30, 15, align=LO)
    p = chamfer(p.edges().filter_by(Axis.Z).filter_by(lambda e: e.center().X < 1), length=2)
    up = p.edges().filter_by(lambda e: e.center().Z > 14.99) + p.edges().filter_by(Axis.Z).filter_by(lambda e: e.center().X > 39)
    return chamfer(up, length=0.5)


for name, make in (('rule-keyhole', keyhole), ('rule-tooth', tooth), ('rule-tooth-flange', tooth_flange), ('rule-side-slot', side_slot), ('rule-hidden-chamfer', hidden_chamfer), ('rule-edge-r5', edge_r5), ('rule-lettered', lettered), ('rule-notch-arc', notch_arc), ('rule-stepped-chamfer', stepped_chamfer), ('rule-hole-slot-end', hole_slot_end), ('rule-slot-over-hole', slot_over_hole), ('rule-side-seat', side_seat), ('rule-hole-into-cavity', hole_into_cavity), ('rule-groove-bore', groove_bore), ('rule-far-chamfer-hole', far_chamfer_hole), ('rule-thin-rim', thin_rim), ('rule-stepped-bore', stepped_bore), ('rule-open-counterbore', open_counterbore), ('rule-open-bore', open_bore), ('rule-hole-over-slot', hole_over_slot), ('rule-hole-in-slot-wall', hole_in_slot_wall), ('rule-short-slots', short_slots),('rule-chamfer-corner', chamfer_corner), ('rule-chamfer-groove', chamfer_groove), ('rule-end-notch', end_notch), ('rule-corner-notch', corner_notch), ('rule-round-slot', round_slot), ('rule-window-sill', window_sill), ('rule-drill-points', drill_points), ('rule-side-window', side_window), ('rule-window-corners', window_corners), ('rule-relief-posts', relief_posts), ('rule-held-slot', held_slot), ('rule-thin-through', thin_through), ('rule-holes-over-parallel', holes_over_parallel), ('rule-slot-ends', slot_ends), ('rule-plunged-bores', plunged_bores), ('rule-plunged-jaw', plunged_jaw), ('rule-pin-plate', pin_plate), ('rule-wall-notch', wall_notch), ('rule-counterbore-up', lambda: first_side('through')), ('rule-counterbore-blind', lambda: first_side('blind')), ('rule-countersink-far', lambda: first_side('countersink'))):
    part = make()
    assert len(part.solids()) == 1 and part.is_valid, name
    export_step(part, str(OUT / f'{name}.step'), unit=Unit.MM, timestamp='2026-01-01T00:00:00')
    bb = part.bounding_box()
    print(name, round(bb.size.X, 2), round(bb.size.Y, 2), round(bb.size.Z, 2), (OUT / f'{name}.step').stat().st_size // 1024, 'KB')
