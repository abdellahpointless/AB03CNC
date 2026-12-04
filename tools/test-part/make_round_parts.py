"""
Test parts for the corner-rounding mill (H5): rounded top edges as the shop's programs cut them with their UDM mills.

  rnd-top-r3          50 x 36 x 20 block, outline corners R4, every top edge rounded R3, a Ø6 hole through the middle.
  rnd-pocket-rim-r2   50 x 40 x 20 block, a pocket 24 x 16 x 8 deep (corners R4) whose rim is rounded R2.
  rnd-partial-r2      40 x 30 x 15 block, only its two long top edges rounded R2 (the loop not rounded all round).
  rnd-flange-box-r2   90 x 38 x 8 flange, corners R4, a 44 x 38 x 30 box standing across its middle; the flange's top
                      edges and the box's rounded R2 (the flange's broken by the box: rounded on part of its loop).

Run with build123d: python tools/test-part/make_round_parts.py [out-dir] (default tests/models).
"""
import sys
from pathlib import Path
from build123d import Align, Axis, Box, Cylinder, Pos, export_step, fillet, GeomType
LO = (Align.MIN, Align.MIN, Align.MIN)
OUT = Path(sys.argv[1]) if len(sys.argv) > 1 else Path(__file__).resolve().parents[2] / 'tests' / 'models'

def top_edges(part, z):
    return [e for e in part.edges() if abs(e.center().Z - z) < 1e-6 and abs(e.start_point().Z - z) < 1e-6 and abs(e.end_point().Z - z) < 1e-6]

# 1. A block, its outline corners R4, all its top edges rounded R3 (the shop's UDM R3 case), a hole through.
b = Box(50, 36, 20, align=LO)
b = fillet(b.edges().filter_by(Axis.Z), 4)
b = fillet(top_edges(b, 20), 3)
b = b - Pos(25, 18, -1) * Cylinder(3, 22, align=(Align.CENTER, Align.CENTER, Align.MIN))
export_step(b, str(OUT / 'rnd-top-r3.step'))

# 2. A block with a pocket 24 x 16 x 8, corners R4, its rim rounded R2.
b = Box(50, 40, 20, align=LO)
p = Pos(13, 12, 12) * Box(24, 16, 9, align=LO)
p = fillet(p.edges().filter_by(Axis.Z), 4)
b = b - p
rim = [e for e in top_edges(b, 20) if 12 - 1e-6 <= e.center().X <= 37 + 1e-6 and 11 <= e.center().Y <= 29]
b = fillet(rim, 2)
export_step(b, str(OUT / 'rnd-pocket-rim-r2.step'))

# 3. A block whose two long top edges only are rounded R2 (the short ones sharp).
b = Box(40, 30, 15, align=LO)
long = [e for e in top_edges(b, 15) if abs(e.start_point().Y - e.end_point().Y) < 1e-6]
b = fillet(long, 2)
export_step(b, str(OUT / 'rnd-partial-r2.step'))
# 4. A flange whose rounded top edges a box standing across it breaks (rounded on part of the loop, R4 corner blends),
# the box's top edges rounded too.
f = Box(90, 38, 8, align=LO)
f = fillet(f.edges().filter_by(Axis.Z), 4)
b = f + Pos(23, 0, 8) * Box(44, 38, 30, align=LO)
outer = [e for e in top_edges(b, 8) if not (23 - 1e-6 <= e.center().X <= 67 + 1e-6)]
b = fillet(outer, 2)
b = fillet(top_edges(b, 38), 2)
export_step(b, str(OUT / 'rnd-flange-box-r2.step'))
print('ok')
