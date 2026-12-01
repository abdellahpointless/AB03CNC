# Full coverage: Phase 0 (baseline) and Phase 1 (exact faces)

Status on 2026-12-01. Development parts are named by number only; no customer geometry is given here.

## How others read a part's faces (research)

- Web CAM and quoting tools that recognise features exactly do it **on a server with a commercial kernel**
  (Parasolid, ACIS or full OpenCascade): the browser only shows the result. Nothing we found does exact
  recognition inside the browser.
- What they recognise from: the **B-rep** (each face's exact surface, its edges, which faces meet and whether
  the edge between them is convex or concave), not the triangles. Most use a face-adjacency graph and
  "hint-based" rules (a concave cylinder with a flat end is a blind hole, and so on). Analysis Situs
  (open source, BSD) is the usual reference.
- Our options in the browser were: (A) rebuild occt-import-js so it also gives the surfaces, about 1 to 2
  weeks of Emscripten work; (B) the occt-wasm build of OpenCascade, about 5.4 MB, one maintainer, untested
  here; (C) read the B-rep from the STEP file's own text and check it face for face against the mesh. We
  took (C): no new download, no server, and every face is checked before use. Cloudflare's limit of 25 MiB
  per file would have allowed (B) if (C) ever falls short.

## Phase 0: today's planner measured

Runner: `tests/plan/phase0Baseline.test.ts` (off unless `PLAN_BASELINE` is set). Gates I1-I6:
`src/lib/verify/gates.ts`. Catalogue: `tools/test-part/make_catalogue_parts.py`.

| Measure | Result |
|---|---|
| Synthetic parts planned | 41 of 42 (one needs a thicker blank than the test gives) |
| Answer-key shapes found exactly | 96 of 96 |
| Synthetic parts blocked by at least one gate | 16 of 41 |
| Development parts blocked | 3 of 3 |
| Catalogue (43 new parts) typed shapes found exactly | 51 of 83 at first, 52 now (ratchet: `tests/camCatalogue.test.ts`) |

What the gates found, sorted:

- **Real, planner:**
  - dev-3: one clamping from the side cuts up to 0.04 mm into the part, with 110 mm³ the model keeps
    (I1);
  - collisions on dev-2 and dev-3 (I4);
  - some later clampings the vise check does not hold (I4);
  - undercuts (T-slot wings, a groove in a bore, a ball pocket in aluminium) left with no reason given (I5).
- **Real, recognition:**
  - a hole whose flat end a narrower slot breaks into was read as through and reachable from both ends
    (fixed);
  - a round outline was read as four pieces (fixed);
  - see "still open" below.
- **Gate or measurement to tighten, not the planner:**
  - convex edge rounds made from above by the corner-rounding mill, and long cross holes drilled from both
    ends, read as cut from the wrong side (I2);
  - holes drilled and milled in the first clamping were credited to no clamping, so I6 called them silent.
    That is the shape-to-clamping attribution in the final check; I6 no longer uses it.
  - a slope near a side face reads as cut from that side when its clamping takes a little of the slope's room:
    the attribution again, still flagged.

## Phase 1: exact faces from the file

- `src/lib/plan/stepText.ts` and `src/lib/plan/stepBrep.ts` read each STEP face's exact surface (plane,
  cylinder, cone, sphere, torus; B-spline and others named), its outward side, its edges and their
  convexity, and the length unit of the solid itself.
- Face *i* of the file is face *i* of the mesh. This holds on all 46 test and development parts, and it is
  checked on every upload.
- `exactFaces` (`src/lib/cam/faces.ts`) takes the file's plane, cylinder or cone only where all of the
  face's triangles lie on that surface (0.02 mm) with the same outward side; otherwise the fitted face
  stands. A sphere or torus is "other", as before; a flat B-spline keeps its fit.
- Upload cost: about 50 ms for a 200 KB file, against about 1 s to mesh it.

Fitted against exact, on all 46 parts (901 faces, 1827 edges):

- 0 radius, side or edge differences.
- 2 faces misread: a 0.3 mm chamfer strip of a few triangles read as a tilted cylinder. It is now read as
  the 45° cone it is.

Plans before and after (the baseline with and without the file's faces): same minutes and same clampings on
every part; only one development part's shapes list changed.

## Recognition fixes after Phase 1 (same day)

| Fix | Test |
|---|---|
| A hole's end is open only where its whole disc is: a narrower slot breaking into its flat end leaves it a blind hole from the other side, its flat end its own | `rule-hole-slot-end` |
| Where a hole from the other side ends inside the part, what opens down to it is a room of its own (a slot over a hole's flat end, with no floor) | `rule-slot-over-hole` |
| A through outline in pieces (the four corners of a round flange's square blank) is one outline, with its Ø when round all the way | `cat-flange-ring` |
| A milled shape's floor fillet is named as a fillet with its radius | `cat-floor-fillet`, `cat-floor-fillet-pocket` |

After them, all three development parts read completely: every face is owned by a shape and no material is
unexplained. The catalogue is at 54 of 84 typed shapes found exactly. Gates: I6 now blocks a shape left with
stock and no reason (the planner's own "left" note); it no longer asks which clamping the final check
credited. I2 lets a profile tool make an edge's round or chamfer along its edge.

Baseline at the end of the day (`PLAN_BASELINE`, 86 synthetic parts now that the catalogue is in, plus the 3
development parts):

- Planning minutes and clampings are the same as before on every part that was there before.
- Answer-key shapes found exactly: 135 of 194. Every miss is on a catalogue part; see "still open" below.
- Development parts:
  - blocked by I4 (holding, collisions) on all three;
  - I1 still blocks dev-3 (a side clamping 0.04 mm into the part);
  - I2 still blocks two of them;
  - I5 and I6 pass on all three.
- Three catalogue parts need a thicker blank than the runner's default and are not planned.

## Still open (recognition, by how often the shop meets them)

1. A pocket with a sloped floor is read as a fillet and a slope; a drafted pocket with a floor radius,
   wrongly.
2. A T-slot closed at both ends: its wings are left unexplained.
3. Rarer shapes: Woodruff seats, domes, free-form tops, raised lettering, lettering on curved faces.
4. Naming only (no effect on cutting): "step" for a corner notch, "window" for a through obround, "cone"
   for a tapered boss, "pocket" for a closed curved slot.
