# Project Common Ground

**Project:** CNC Process Pro
**Created:** 2026-11-25T17:00:00Z
**Last Updated:** 2026-12-06T16:00:00Z

---

## ESTABLISHED

High confidence assumptions. Treat as premises.

### A053: Fewer rest mills, aggressive in POM

- **Type:** stated
- **Assumption:** After the main mill CAM AI goes straight to the smallest mill a shape needs (e.g. Ø8 then Ø3), skipping the sizes between; that mill roughs and finishes what is left. Every material; in POM it is the most aggressive (deeper steps, one finishing pass, no repeated loops). The owner (2026-12-03, "ok"): only where it costs no time: a clamping planned with one rest mill keeps it only when its levels mill no longer than in the usual plan (their rings at each mill's feed, a pass per depth of cut, a tool change a mill); else the usual plan. Measured over the 27 uploaded parts: 491 min with the rule everywhere, 415 without it.
- **Source:** Owner, 2026-11-30
- **Validated:** 2026-12-03
- **Context:** Planner (program.ts, tools.ts)

### A054: Corner-radius mill for rounded edges, in the clamping before

- **Type:** stated
- **Assumption:** A rounded edge that would need its own clamping to be cut vertically is made by the corner-radius mill (UDM, fraise rayon) of its radius from the top, in an earlier clamping, instead of a ball end mill; also when only part of a loop is rounded (the mill runs along the rounded stretch and straight past its ends, never along an edge left sharp).
- **Source:** Owner, 2026-11-30
- **Validated:** 2026-11-30
- **Context:** Planner (program.ts)

### A057: Rounded edges with no corner-radius mill of their radius

- **Type:** stated
- **Assumption:** With no corner-radius mill of an edge's radius in the shop's standard tools or the tool database: the edge is left sharp and named on its shape (roundLeft), and the mill is asked for; never a ball end mill in its place, in any material (the owner, 2026-12-02, A093). No clamping more is made for it. A tool counts as a corner-radius mill only when its description carries its radius (R3, R2,5).
- **Source:** Owner, 2026-11-30 ("keep the ball end mill in plastics"); aluminium follows A049
- **Validated:** 2026-11-30
- **Context:** Planner (program.ts)

### A055: Engravings: found in the model, or typed by the operator

- **Type:** stated
- **Assumption:** Engraved words and numbers in the model are cut with the 90° chamfer tool on every part type. The operator can also type text and place it on a face, in one of three single-line engraving fonts: Plain, Bold, Script.
- **Source:** Owner, 2026-11-30
- **Validated:** 2026-11-30
- **Context:** Planner, CAM AI page

### A056: Open arcs drilled first

- **Type:** stated
- **Assumption:** An open arc (120° to 310° round, Ø12 at most) a mill would otherwise go into is drilled first with the largest drill under its Ø (60 % of it at the least, 0.05 mm under it at the most, so the mill finishes the wall), where the whole drilled circle lies in the part's inside and in stock removed anyway, nothing of the part over it; the contour then cuts only what the drill left. A closed hole keeps A036 (never a smaller drill and then a mill). Arcs are recognised like holes and highlighted as a surface when measured. The owner (2026-12-03, "okay"): the drill of the arc's own Ø first (within 0.015 mm: the drilled circle is then the wall), the largest under it only where the shop has none that reaches; and under it at a short slot's end whose other end is that close (an own-Ø drill there left the mill going straight down beside the drilled hole at the other end). The owner (2026-12-05, the seal cage): a relief corner only the turned-over clamping reaches (under the part's wall, open at the bottom) is drilled there with the arc's Ø too, then the mills take only the rest: the clamping before leaves a post round its circle, up to the relief's ceiling or the top of anything of the part under it, so the drill enters whole stock and its own hole leads it on (out of the part's outline below the entry); only for an arc with its axis out of the part's outline (a relief, not an open hole) that ends 7 mm or more from the far face (clear of the turned-over clamping's grip), the turned-over clamping then milling the whole post.
- **Source:** Owner, 2026-11-30
- **Validated:** 2026-12-05
- **Context:** Planner, shape engine, measure tool

### A001: Parallels at their own height

- **Type:** stated
- **Assumption:** Every parallel is drawn and checked at exactly its nominal height; the part rests where it physically would (on the parallels, on the jaw tops by a flange, or on the table) and its hitbox is checked.
- **Source:** Owner, item 1 (38 mm parallel drawn above the 45 mm jaws)
- **Validated:** 2026-11-25
- **Context:** CAM AI clampings and simulation

### A002: Shape after each operation

- **Type:** stated
- **Assumption:** The part's outer envelope (holes filled) after every operation is shown per operation and is the hitbox the jaws, parallels and stop touch in the clamping checks.
- **Source:** Owner, item 2; answer: show it and use as hitbox
- **Validated:** 2026-11-25
- **Context:** CAM AI planning and checks

### A003: Adjust per clamping

- **Type:** stated
- **Assumption:** Each clamping has an Adjust toggle with explicit settings: parallels height, Y-, Y+ and X- spacers, side up and turn, previewed live in 3D; the scroll-wheel editing goes.
- **Source:** Owner, items 3, 8, 12; confirmed
- **Validated:** 2026-11-25
- **Context:** CAM AI clamping editor

### A004: One tool at a time

- **Type:** stated
- **Assumption:** Picking a tool (list, or its path in 3D, highlighted on hover) shows only its path; its row then shows Play (only that tool), Settings and Delete (confirmation; removes its toolpath and tool change).
- **Source:** Owner, items 4, 5, 10, 11; confirmed
- **Validated:** 2026-11-25
- **Context:** CAM AI tool list and simulation

### A005: Free tool swap

- **Type:** stated
- **Assumption:** Any machine, database or typed tool can replace another; a shape difference only warns; export is blocked only by holder or jaw hits, with CAM AI's choice offered.
- **Source:** Owner, item 6; confirmed
- **Validated:** 2026-11-25
- **Context:** CAM AI tool edits

### A006: Make again / Undo

- **Type:** stated
- **Assumption:** After any change a small bar offers Make again and Undo.
- **Source:** Owner, item 7; confirmed
- **Validated:** 2026-11-25
- **Context:** CAM AI edits

### A007: No 2D view in CAM AI

- **Type:** stated
- **Assumption:** CAM AI's simulation has no 2D view; the remapper's viewer keeps its own.
- **Source:** Owner, item 9; confirmed
- **Validated:** 2026-11-25
- **Context:** CAM AI simulation

### A008: Tool database fields

- **Type:** stated
- **Assumption:** Each tool has an editable type, a role (roughing, finishing or both) and an on/off switch; a program remembers the database tools it used and asks to be made again when one changed.
- **Source:** Owner, item 14; confirmed
- **Validated:** 2026-11-25
- **Context:** Tool database

### A009: Tool choice order

- **Type:** stated
- **Assumption:** Machine tools first, then the database; with neither, the nearest tool, its operation flagged temporary; export stays allowed with a warning.
- **Source:** Owner, item 15; answer: allow with a warning
- **Validated:** 2026-11-25
- **Context:** CAM AI planner

### A010: Import shows the part

- **Type:** stated
- **Assumption:** The import dialog shows the 3D part beside the choices.
- **Source:** Owner, item 16; confirmed
- **Validated:** 2026-11-25
- **Context:** CAM AI new program

### A011: Measure to the vise

- **Type:** stated
- **Assumption:** Measuring snaps to the vise bed and the jaw faces as planes.
- **Source:** Owner, item 17; confirmed
- **Validated:** 2026-11-25
- **Context:** CAM AI measuring

### A012: The shop vise

- **Type:** stated
- **Assumption:** Haas HMV-6F: jaws 125 mm long and 45 mm high, checked from the stop face (X = 0) along those 125 mm only; stop 8 mm thick before them.
- **Source:** Owner, earlier in the session
- **Validated:** 2026-11-25
- **Context:** All checks and 3D views

### A014: Deploy rule

- **Type:** stated
- **Assumption:** Nothing is deployed unless the owner says deploy.
- **Source:** CLAUDE.md standing rule
- **Validated:** 2026-11-25
- **Context:** Every change

### A015: The 0.5 mm method, always

- **Type:** stated
- **Assumption:** Clamping 1 cuts the outline and the through holes whole, 0.5 mm under the part (drills at full diameter 0.5 mm past the bottom); after the turn only the face mill takes the rest, plus what only that side reaches. Extra clampings stay for side features. Under that cut a gap down to the jaw tops: 1 mm by default, 1 to 1.5 mm in CAM AI's settings (it was 0.5); the tools keep it over the jaws.
- **Source:** Owner, 2026-11-26; the gap 2026-11-27
- **Validated:** 2026-11-27
- **Context:** Every CAM AI program

### A016: Clamping 1 grip

- **Type:** stated
- **Assumption:** The jaws grip the stock under the gap (A015): 5 mm wanted (6.5 mm of stock under the part with the 1 mm gap), the designer may go down to 3 mm (4.5 under the part), shown yellow with a warning; less is refused and a thicker Z blank asked for. Never under 3 mm.
- **Source:** Owner, 2026-11-26 (answered: the 3-4 mm is the jaws' grip); 5 mm wanted, 2026-11-27 ("5 wanted, down to 3 with a warning")
- **Validated:** 2026-11-27
- **Context:** Blank placement, clamp panel, planner

### A017: Counterbore on the other face

- **Type:** stated
- **Assumption:** A through hole whose counterbore opens on the second clamping's face is still made with it, from that side (the earlier rule wins over drilling it in clamping 1).
- **Source:** Owner, 2026-11-26
- **Validated:** 2026-11-26
- **Context:** Hole drilling

### A018: Busiest face first

- **Type:** stated
- **Assumption:** Clamping 1 is the face with the most pockets and holes; after the turn only the face mill, plus anything only that side reaches. The owner (2026-12-03, "Okay go ahead"): a through hole with a counterbore comes before that: clamping 1 has the counterbore's face up (the engineers: 15 of 15 such parts; hole and counterbore are made there, the drill breaking out into the stock under the part), the side with the most such counterbores. Not a counterbore over a blind hole, not a countersink. It holds where the page picks the way the part lies and where the planner picks by itself; the operator's own pick still wins.
- **Source:** Owner, 2026-11-26
- **Validated:** 2026-11-26
- **Context:** Clamping order

### A019: Blind holes at drawn depth

- **Type:** stated
- **Assumption:** Only holes through the part get the extra 0.5 mm; blind holes keep the depth on the model.
- **Source:** Owner, 2026-11-26
- **Validated:** 2026-11-26
- **Context:** Hole drilling

### A020: Test and deploy rhythm

- **Type:** stated
- **Assumption:** Test on a few parts, not big runs; deploy after a few tests, run the rest in the background, then push again for the final deploy.
- **Source:** Owner, 2026-11-26
- **Validated:** 2026-11-26
- **Context:** Every change

### A021: Always 0.5 mm to face on top

- **Type:** stated
- **Assumption:** Clamping 1 always faces the top: at least 0.5 mm over the part (but on a white face), so the blank needs 5 mm of extra Z at the least with the 1 mm gap (0.5 over, 4.5 under; 7 mm for the 5 mm grip); less is refused like a thinner blank.
- **Source:** Owner, 2026-11-26 (a 4 mm blank left the top raw on a test part)
- **Validated:** 2026-11-27
- **Context:** Blank placement, stock panel, planner

### A022: Coolant by machine

- **Type:** stated
- **Assumption:** The coolant is the machine's, the same on every tool and never asked per tool: HAAS-1, HAAS-5, FANUC-1 and FANUC-2 coolant (M08); HAAS-2 and HAAS-4 air (the Moroccan standard).
- **Source:** Owner, 2026-11-26
- **Validated:** 2026-11-26
- **Context:** Post, tool panel, download

### A023: A drilled hole is not milled again

- **Type:** stated
- **Assumption:** No end mill goes into a hole a drill made at its Ø: not to mill it again (and never to clean a drill's point under the part). A plain flat-bottomed blind hole's point is flattened by an end mill after the drill, in an operation of its own the operator removes to leave the point (the owner, 2026-12-01; before, the point was left, as the engineers did). A counterbore (a hole with a smaller one going on from its floor) is made by an end mill after the smaller hole is drilled, never by a drill of its Ø. Where the drill did not make the material (a hole going on past where the drill could reach, a through hole's end over a parallel inside the part), the mill still cuts it. A blind hole whose whole disc stays open in the model under where the app's reader ended it (a cross hole or a drawn thread splits it) is drilled on as one hole: through the part when it is open to its bottom, else to where the model closes (its drawn point kept). The owner (2026-12-03, "do as you recommend"): in aluminium and PC GF too, the end mill of a hole's own Ø goes straight down onto a hole drilled under its centre, nothing sideways: a counterbore's mill onto its smaller hole (drilled past the seat, at least a third of the mill's Ø; never one open onto a held face under the jaw tops, where the mill would reach the jaw: the levels make that one), a flat floor's mill down the hole its drill of the same Ø made (before, a smaller mill went round it). A plain end mill, never a roughing one, Ø8 at the most. That mill locks Download and Send when its hole is no longer drilled before it (the drill moved, deleted or changed to a thinner one, or its toolpath deleted). A flat bore with no mill of its Ø keeps its drill and the largest mill under it.
- **Source:** Owner, 2026-11-26 (the rule); where the reader ends a hole is the app's (library parts Pf2990f37, P242c06c0, P16bf7182, P5295c45b)
- **Validated:** 2026-12-03
- **Context:** Planner (holes), library runs s44 (93 end mill entries into drilled holes), s45 (55), s47 (14)

### A024: Operations in the operator's order

- **Type:** stated
- **Assumption:** A clamping's tools can be dragged into any order (also Alt + arrows, or the up and down buttons); the program is checked again. The locks on some orders are A027 (CAM AI's, not stated).
- **Source:** Owner, 2026-11-26
- **Validated:** 2026-11-26
- **Context:** Tool list, editProgram

### A025: The part turned by quarter turns

- **Type:** stated
- **Assumption:** Each OP's settings (the button on its tab) turn the part +90 or -90 about the machine's X or Y; the presses add up, a green figure of the uploaded model shows it, and Make again plans that clamping lying exactly so (any of the 24 ways; the operator's turn notes follow). They replace the flip and quarter controls of later clampings.
- **Source:** Owner, 2026-11-26
- **Validated:** 2026-11-26
- **Context:** OP settings, planner frames

### A026: Resting on a step

- **Type:** stated
- **Assumption:** A part is not laid unstably on a narrow lower step when a wider, higher step can rest on taller parallels; the operator can type the thickness where the parallels touch the part, and the part sits on the parallels at that thickness, as the engineers write it ("41 MM UNTERLAGE IN EP 4.5 MM"). How CAM AI chooses by itself is A028.
- **Source:** Owner, 2026-11-26 (with a picture of the uploaded part); the notation from the library (about 30 "UNTERLAGE IN EP" notes)
- **Validated:** 2026-11-26
- **Context:** Planner (later clampings), clamp panel

### A029: A tool changed by hand is the operator's call

- **Type:** stated
- **Assumption:** A tool changed by hand to another Ø may leave the part bigger, so the vise holds it off where a later clamping's zero assumes. That no longer locks the program: the operator's tick ("I accept this part as it is") accepts it, and the text says to check that zero at the machine. Anything that hits the machine or the vise is never accepted.
- **Source:** Owner, 2026-11-27 ("if the user changed the tool to what they want then they know why")
- **Validated:** 2026-11-27
- **Context:** Accept tick, Download

### A030: Holes and tool starts for the VF-4

- **Type:** stated
- **Assumption:** Holes: R 0.5 mm over where the material over the hole starts (under the faced top, plus half a layer of the grid that knows what earlier clampings left); G81 up to 1 x D deep, G73 up to 3 x D in short-chip materials (ALU, MS, FH, EPO, RESOPAL), G83 deeper or in the plastics; Q from the shop's data; the holes of one tool in nearest-neighbour order; G98, G99 only where the stock proves the way between two holes at R clear; a note per hole saying the choice and why. A hole a little wider than its mill: arcs (a helix one G02/G03 a turn, one circle a level). Every tool starts G00 G17 G21 G40 G80 G90, then its first point with S and M03, then G43 H and the coolant; T and H within 1-200 (a tool the machine lacks takes a free number; on a Haas, Download refuses anything else; a FANUC keeps its own pointeur numbers). `holes: { legacy: true }` writes the old output.
- **Source:** Owner, 2026-11-27 (the hole rules from another review, "implement it in its logic"); which materials count as short-chip is CAM AI's reading
- **Validated:** 2026-11-27
- **Context:** Planner (drilling, milling), post, Download

### A031: Parallels 5 mm wide

- **Type:** stated
- **Assumption:** The shop's parallels are 5 mm wide (narrower under a narrow part, its held width / 6, as before).
- **Source:** Owner, 2026-11-27 (Q009)
- **Validated:** 2026-11-27
- **Context:** Simulation, planner

---

### A032: Türkiye tool database: server only, no cutting data

- **Type:** stated
- **Assumption:** Türkiye's tool database lives only in Türkiye's database, never in the public code: per tool its code, type, Ø, length, radius or angle, flutes, materials and description. The rpm, feeds, step-down and NX file names of the shop's list stay out. Only admins change it (re-importing the list in the app); users only read it.
- **Source:** Owner, 2026-11-27 (Türkiye tool database request)
- **Validated:** 2026-11-27
- **Context:** Türkiye tool inventory

---

### A033: Reamers and countersinks

- **Type:** stated
- **Assumption:** A reamer (RA) is its own type, which the remapper never puts in for a drill call; a 90° countersink (KS) counts as a chamfer tool. SR is a roughing mill, AB with a 118° point a drill, AB 90° a spot drill.
- **Source:** Owner, 2026-11-27 (Türkiye tool database request)
- **Validated:** 2026-11-27
- **Context:** Türkiye tool inventory

---

### A034: Adding tools in Türkiye

- **Type:** stated
- **Assumption:** Türkiye's users add a tool to a machine only from the database: Add new tool opens the next slot (the last slot + 1, or 1), then dropdowns (type, Ø, length, material, ...) narrow each other in any order until one tool is left. Admins can still type a tool the list lacks. The remapper's Add tool (a tool the program needs) picks from the database too, narrowed to the program's Ø. Morocco is unchanged.
- **Source:** Owner, 2026-11-27 (Türkiye tool database request)
- **Validated:** 2026-11-27
- **Context:** Türkiye tool inventory

---

### A035: Türkiye's machines

- **Type:** stated
- **Assumption:** Türkiye has 17 machines (layout v2): ASB Haas K (50 slots, the probe not counted), Haas M, G, E, F, H (41), Fanuc P, A, C, O, D, B (21); OSB Haas 1, Haas 2 (41), Fanuc 1, 2, 3 (21). The live HAAS F goes from 32 to 41 slots and keeps its tools; the 16 others are added. Done on the owner's deploy.
- **Source:** Owner, 2026-11-27 (Türkiye tool database request)
- **Validated:** 2026-11-27
- **Context:** Türkiye tool inventory

---

### A036: The drill for a hole

- **Type:** stated
- **Assumption:** A hole is drilled with a drill of its own Ø (within 0.015 mm: a drawn Ø2 can read Ø2.01 from the model's facets). Failing that, the nearest smaller drill down to 0.1 mm under it (a Ø2.9 for a Ø3; A068), under Ø3 never a bigger one (the owner, 2026-12-03: "take the next drill under, never over"); from Ø3 up a bigger one up to 0.12 mm over it (the owner, later that day: "keep that exception [Ø3.2 holes with Ø3.3], and for any hole that is bigger [...] like 3 or 4 or 5 or anything bigger, it probably won't be a hole that needs a perfect fit"), and that drill's tool says in yellow both sizes, the drill's and the drawing's. Never a smaller drill and then a mill to bring the hole to size: a hole is milled only when no drill comes that close. Drilling stays first, before the milling (the order rule).
- **Source:** Owner, 2026-11-27 (an answer on the hole order; then 0.05 under and 0.12 over, Q021 and Q022)
- **Validated:** 2026-12-04
- **Context:** Hole drilling

---

### A037: Peck depth in the plastics

- **Type:** stated
- **Assumption:** G83 pecks 4 mm in POM and PEEK, at most 4 x the drill's Ø (a Ø0.5 pecks 2), or the engineers' own peck where it is deeper. Aluminium, brass and the laminates (FH, EPO, RESOPAL) keep the engineers' pecks. The owner (2026-12-03, the 27-part study): PC GF30 keeps the engineers' pecks too (its small drills peck far under 4 mm).
- **Source:** Owner, 2026-11-27 (from an engineer's program: two Ø1 holes with Q4 in POM)
- **Validated:** 2026-11-27
- **Context:** Hole drilling

### A038: A tool's work in another clamping

- **Type:** stated
- **Assumption:** The operator can move a tool's work from one clamping to another (OP10 to OP20 or any other); CAM AI makes it there in that clamping's own order. Done for drills first: the drill's holes (and their spot drilling) go to the clamping asked when it reaches the same holes from its side, else a note says so and they stay. Milling tools wait for the shape recognition (each tool's shapes known), so that a moved mill takes exactly its shapes.
- **Source:** Owner, 2026-11-27
- **Validated:** 2026-11-27
- **Context:** Tool list, planner (CamInput.moves)

---

### A039: A quarter turn about Z

- **Type:** stated
- **Assumption:** Each clamping can be turned +90 or -90 about the machine's Z in its settings (the same side up, turned in the vise), as about X and Y.
- **Source:** Owner, 2026-11-27
- **Validated:** 2026-11-27
- **Context:** Clamping settings

---

### A040: Parts come as STEP files

- **Type:** stated
- **Assumption:** The users always give CAM AI the part as a STEP file, never a PDF (a PDF's 3D model is too coarse). CAM AI's shape reading builds on the STEP file's exact faces: each face a plane, a cylinder or a cone, with its axis, radius and angle (step 1 of the shape engine: holes taken from the exact cylinders, to the micron).
- **Source:** Owner, 2026-11-27
- **Validated:** 2026-11-27
- **Context:** Model upload, shape reading (src/lib/cam/faces.ts)

---

### A041: Later clampings grip under the stock they still cut

- **Type:** stated
- **Assumption:** The jaws of a later clamping stay 1 mm under the stock it still cuts beside the faces they hold (measured from those faces, where the jaws stand along X), as deep as that allows (the shop's deep grip). Where 3 mm cannot stay under it (a pocket opening onto the held face down its height), as before: the wall the jaws leave is noted. A through hole that comes out beside the held faces keeps the jaw tops 1 mm under the drill's point, else that grip is refused (drillAtJaws).
- **Source:** Owner, 2026-11-27
- **Validated:** 2026-11-27
- **Context:** Grip choice in later clampings (deepest, vise retry)

---

### A042: Turn about Z off a broken face

- **Type:** stated
- **Assumption:** A face a counterbore broke into teeth is no face to grip: the clamping after the first turns a quarter about Z when the jaws then touch more of the part (never against a turn the operator set), never to close across a thin wall under a wider body (a 2 mm fin under a 40 mm base). The jaws' contact is judged against the stock's length along them.
- **Source:** Owner, 2026-11-27
- **Validated:** 2026-11-27
- **Context:** Later clampings, physics (jawContact)

---

### A043: No good holding: error and another first side

- **Type:** stated
- **Assumption:** When a clamping has no good way of holding the part with the side the operator put up first (the vise does not hold it), the program is blocked with an error and CAM AI suggests the first side that holds every clamping in the vise (the opposite one tried first); one click lays the part so.
- **Source:** Owner, 2026-11-27
- **Validated:** 2026-11-27
- **Context:** Result verdict (holdOther)

---

### A044: Flat slopes: ball end mill from the top

- **Type:** stated
- **Assumption:** A flat slope a clamping sees from above is cut there with a ball end mill (HAAS-1: the Ø6 one, T37), roughed down to it and finished to a fine scallop, never by a clamping on the side cutting it as a wall.
- **Source:** Owner, 2026-11-27
- **Validated:** 2026-11-27
- **Context:** Planner (slopes.ts)

### A045: Shapes found every time, overlaps too

- **Type:** stated
- **Assumption:** From a STEP model the shape engine finds every shape, each once, with its sizes and the sides it is reached from, also where shapes run into each other; what no shape explains is named, never cleaned up. Holes (through, blind with a point or flat, counterbores, countersinks of any angle), pockets, slots, steps, notches, windows, outlines, bosses, undercuts, chamfers, rounds, fillets and slopes.
- **Source:** Owner, 2026-11-27 ("perfectly detected every time, even if a shape intersects with the other")
- **Validated:** 2026-11-27
- **Context:** Shape engine (recognize.ts), step 2

### A047: The sizes that name a shape

- **Type:** assumed
- **Assumption:** A round hole over Ø20 is a bore (blind and not as deep as wide: a round pocket); a closed pocket between facing walls is a slot when twice as long as wide with round ends, or three times as long and 10 mm wide at most; a pocket 2 mm deep at most and a tenth of its narrowest width is a face recess; a boss or a wall 3 mm thick at most and four times as long is a rib; an outside round over R5 on an outline is the profile's arc (curved), not an edge round; walls leaning up to 30° off upright from a floor are the pocket's draft.
- **Source:** CAM AI, for the owner's list of geometries (2026-11-28); confirmed by the owner (2026-11-28)
- **Validated:** 2026-11-28
- **Context:** Shape engine (recognize.ts)

### A049: The owner's tool rules for the shapes

- **Type:** stated
- **Assumption:** A countersink of another angle than 90° is made with the 90° tool, to its Ø at the face (the difference to the model accepted). No groove cutter for circlip grooves is asked for (the shop has none). A dome or a cone pin in a tight pocket is cut as far down as the ball end mill goes clear of what stands round it; the rest is left. In aluminium (and brass and PC GF, the same tool family: the owner, 2026-11-28) no ball end mill is asked for and no ball shape cut, unless an admin adds one to the tool database. T-slots, threads and holes at an angle are left for now (named, not cut).
- **Source:** The owner (2026-11-28)
- **Validated:** 2026-11-28
- **Context:** Planner (program.ts)

---

### A058: Arcs written as arcs

- **Type:** stated
- **Assumption:** Every circle or arc a tool path follows is written as one G02/G03 (a whole circle as arcs), never as a chain of straight moves. The arc may stray from the straight pieces it replaces as far as a STEP model's own faceting (0.035 mm; the corners lie on the circle, the arc is the shape as drawn), and the program is checked again in the simulation. Straight zigzag ramps stay straight.
- **Source:** Owner, 2026-11-30
- **Validated:** 2026-11-30
- **Context:** CAM AI

### A059: A realistic hold in the vise

- **Type:** stated
- **Assumption:** CAM AI's clampings must look like an engineer's, so the operator does not have to change them by hand: the jaws grip a real band of the part (not a thin edge, the part not standing far over the jaws), and the parallels sit under solid material (never under holes or pockets), spaced to carry the part without it overhanging them.
- **Source:** Owner, 2026-11-30
- **Validated:** 2026-11-30
- **Context:** CAM AI

### A060: The shortest tool that does the operation safely

- **Type:** stated
- **Assumption:** For each operation CAM AI takes the shortest tool in the machine that reaches it safely; none: the next longer one in the machine, and so on; no tool in the machine long enough: a tool of the right length that is not in the machine (from the templates or the tool database), the shortest that reaches.
- **Source:** Owner, 2026-11-30
- **Validated:** 2026-11-30
- **Context:** CAM AI

### A061: No cut into what stays

- **Type:** stated
- **Assumption:** A full simulation of the program checks for material removed that should stay. CAM AI fixes what it finds (the cut stopped at the right depth, or planned again); what it cannot fix is shown in red, and the download asks the operator to confirm.
- **Source:** Owner, 2026-11-30
- **Validated:** 2026-11-30
- **Context:** CAM AI

### A062: Engravings moved like in design software

- **Type:** stated
- **Assumption:** A placed engraving is dragged in the 3D view to move it, onto another face too, with handles on it to turn and resize it.
- **Source:** Owner, 2026-11-30
- **Validated:** 2026-11-30
- **Context:** CAM AI

### A063: Parallels placed by picking the part

- **Type:** stated
- **Assumption:** The operator clicks the spot on the part where the parallels touch, then picks the parallels' height. The G-code line stays as the engineers write it: "35 MM UNTERLAGE IN EP 8 MM" (the parallels' height, and how deep under the face facing the tool they touch). Replaces typing the thickness.
- **Source:** Owner, 2026-11-30
- **Validated:** 2026-11-30
- **Context:** CAM AI

### A064: A later clamping's rest picked inside the simulation

- **Type:** stated
- **Assumption:** A button in the simulation; a click anywhere on the part lights the face under that point (a flange's underside under its top) and places the part on the parallels by it, live, without leaving the simulation. CAM AI picks the parallels that hold it clear of the vise's floor and the toolpaths; their height can still be changed with the preview. Like the seal cage: one parallel each side under its flange, its body hanging between them. Replaces A063's picking on the part view.
- **Source:** Owner, 2026-12-01
- **Validated:** 2026-12-01
- **Context:** CAM AI

### A065: A hanging tooth: drills first, then the mill, stopping at the tooth

- **Type:** stated
- **Assumption:** Round a small tooth the clamping from its top mills only down to the tooth, never on down beside its shadow. Where the part is under the tooth (a flange), the clamping that comes at it from the side takes the shadow. Its relief holes (Ø1) are drilled first, pecking as the shop does, and the smallest mill finishes round the tooth.
- **Source:** Owner, 2026-11-30 and 2026-12-01; the shop's own seal cage program (two Ø1 holes drilled, then the Ø1 mill)
- **Validated:** 2026-12-01
- **Context:** CAM AI

### A068: Holes: a drill up to 0.1 mm under

- **Type:** stated
- **Assumption:** A hole of Ø2 or more is drilled with the drill of its Ø, else one up to 0.1 mm under it (a Ø1.9 for a Ø2, a Ø3.4 for a Ø3.5), before any end mill; below Ø2 too (the owner, 2026-12-04: "yes, use 0.1 under for holes below Ø2 too"; before, 0.05). An end mill makes it only when no such drill is there. A counterbore over it is still milled. Pin plates (the owner, 2026-12-03): their Ø6 and Ø8 holes are no fit holes, and "its preferable for the app to find a tool that will exactly drill that hole with 6 or 8 diameter drills" (an Ø8.1 or Ø8.01 by the Ø8): drilled as above; only where the shop has no drill of their Ø, a closed one not over a jaw gets a pilot drill (the largest of 0.68 to 0.9 x its Ø), then the end mill of its Ø straight down it, its flat end 0.5 mm under the part, where both end in the stock (the engineers' way).
- **Source:** Owner, 2026-12-01 (an uploaded part whose holes were milled)
- **Validated:** 2026-12-04
- **Context:** CAM AI

### A071: The number of clampings: Auto or chosen

- **Type:** stated
- **Assumption:** The operator chooses Auto (CAM AI decides, as before) or 2 to 6 clampings. Asked for a number, CAM AI makes exactly that many. Fewer than it needs: those, what they leave uncut named on its shape. More than it needs: it plans what it needs and asks "N anyway, or M?"; N: the sides added are the ones that look at most of the part (inner walls first), each taking what it reaches shallower than the clampings before, from the first clamping on (its side's stock left to it to face); M: the select is set to M (the same program). A side added that still has nothing to cut (no stock on that side) is said.
- **Source:** Owner, 2026-12-01
- **Validated:** 2026-12-01
- **Context:** CAM AI

### A072: Chamfers no side reaches: ignored and named

- **Type:** stated
- **Assumption:** A chamfer face no straight tool along any axis reaches anywhere (one inside an undercut) is ignored: no clamping is added for it, the check accepts what stays off its own faces (free space within its size, never the part or a neighbour's uncut material), and a note names how many of the chamfer shape's faces that is. Decided per face: the recognizer groups chamfers of one size into one shape.
- **Source:** Owner, 2026-12-01 ("if there is a chamfer that the app cant ever reach from any direction then it can be ignored but mentioned")
- **Validated:** 2026-12-01
- **Context:** CAM AI

### A073: Every drawn arc followed, in every clamping

- **Type:** stated
- **Assumption:** A concave arc the model draws upright in a clamping (a notch's round end, a pocket's corner, a fillet along the tool) is made to its radius: what a bigger mill leaves along it is cut by a mill under its Ø however thin (under 0.04 mm is none), in the first clamping and in the later ones, where the simulation's grid otherwise hides a band along the part. A clamping's one rest mill (A053) is one that follows its arcs. A drilled hole's own circle is no arc left to mill.
- **Source:** Owner, 2026-12-01 (a notch's arc cut from the side in steps: "fix the logic so it detects it for this part and for all parts")
- **Validated:** 2026-12-01
- **Context:** CAM AI

### A074: Angled faces chamfered whole: a deeper tip, then a smaller graver

- **Type:** stated
- **Assumption:** A 45° face a clamping looks at is made by the 90° graver along its whole length. Where the usual pass (its tip 0.3 mm under the face) would cut something beside it (a step's wall past a narrow ledge), the tip goes deeper and further out along the face's line, up to 1.55 mm under the face, as long as the cone still spans the face, the wall under the face goes on straight down past the tip and nothing else is within the cone (checked every 0.1 mm); where the shop's largest graver still cannot, the next smaller one (the library's Ø4) takes it, in an operation of its own. Deeper passes of 1 mm or more only.
- **Source:** Owner, 2026-12-01 ("an angled surface that must've been detected and milled with a chamfer tool in op30 since it's angled")
- **Validated:** 2026-12-01
- **Context:** CAM AI

### A075: Full-coverage planner in TypeScript in the browser

- **Type:** stated
- **Assumption:** The full-coverage planner of the owner's brief runs where CAM AI runs today: TypeScript in the browser's worker, no server-side geometry (the app is one Cloudflare Worker, free plan). No OpenCascade booleans, OR-Tools, libarea or OpenCAMLib at runtime: their jobs are written in TypeScript. Python/build123d stays for making the synthetic test parts only.
- **Source:** Owner, 2026-12-01 (runtime question: "TypeScript in the browser")
- **Validated:** 2026-12-01
- **Context:** CAM AI

### A076: 3-axis machines only

- **Type:** stated
- **Assumption:** The shop's machines are 3-axis (no 4th/5th axis, no rotary table). No 3+2 output: an angled hole or face no straight setup reaches is flagged NEEDS_SETUP(dir) or NEEDS_3+2(dir), never cut.
- **Source:** Owner, 2026-12-01 ("No, 3-axis only")
- **Validated:** 2026-12-01
- **Context:** CAM AI

### A077: Phase 0 first, test-first

- **Type:** stated
- **Assumption:** The brief's phases in order, Phase 0 (harness: a generator per catalogue row and the pairwise set, the gates run on today's planner, baseline numbers) before any new planning code; each phase stops and reports. Every rule starts as a failing test; a phase is done only when its acceptance commands pass.
- **Source:** Owner's brief "Full-coverage, provably safe feature recognition and planning", 2026-12-01
- **Validated:** 2026-12-01
- **Context:** CAM AI

### A078: New planner behind a flag beside the current one

- **Type:** stated
- **Assumption:** The new pipeline sits behind a flag (fullCoverage, the brief's USE_FULL_COVERAGE_PLANNER); the current planner stays the default, and both run side by side in the tests until the new one passes every gate.
- **Source:** Owner's brief "Full-coverage, provably safe feature recognition and planning", 2026-12-01
- **Validated:** 2026-12-01
- **Context:** CAM AI

### A079: One config for every threshold; a report per stage

- **Type:** stated
- **Assumption:** All thresholds of the new planner live in one shop-tunable config with the brief's defaults (planner.yaml's values); no magic numbers in its code. Every stage writes a JSON report (faces, cells, access, ownership, features, ops, IPW, residuals, gates).
- **Source:** Owner's brief "Full-coverage, provably safe feature recognition and planning", 2026-12-01
- **Validated:** 2026-12-01
- **Context:** CAM AI

### A080: Development set and held-out set

- **Type:** stated
- **Assumption:** The customer STEP files already uploaded (CUST-A, CUST-B, CUST-C) are the development set: they were tuned on, so they prove nothing as held-out. The STEP parts the owner uploads next are the held-out set and are never tuned on. The reference library's 3D PDF models only show which shapes the shop's parts have; they are never test bases (too coarse, small shapes lost).
- **Source:** Owner, 2026-12-01
- **Validated:** 2026-12-01
- **Context:** CAM AI

### A081: Setups: Auto or the user's

- **Type:** stated
- **Assumption:** When the user picks the setups, the planner only assigns work to them and suggests any setup more as a flag. On Auto, CAM AI first picks the sides as today, then plans them by the same rules.
- **Source:** Owner, 2026-12-01 ("Keep Auto + your choice")
- **Validated:** 2026-12-01
- **Context:** CAM AI

### A082: The gates block the download, at the simulation's limit

- **Type:** stated
- **Assumption:** Blocked like a collision today: a cut into the part deeper than 0.02 mm (measured on a finer grid where it is), any wrong-setup cut, over-depth, jaw or holder intrusion, and any leftover neither machined nor flagged with a reason. Smaller differences are reported, not blocked (the grid cannot see the brief's 0.001 mm³).
- **Source:** Owner, 2026-12-01 ("Every gate, at the grid's limit")
- **Validated:** 2026-12-01
- **Context:** CAM AI

### A087: Part problem reports

- **Type:** stated
- **Assumption:** A CAM AI user can report a problem with a part: a screenshot of the 3D view where it happened, the part's STEP file and a text. Every Morocco admin who may use CAM AI sees every report and may mark it done; marking it done deletes its STEP file and screenshot (the text and who/when stay). Stored in D1 (no R2): a STEP file up to 20 MB (bigger: the report goes without it), at most 20 open reports holding files.
- **Source:** Owner, 2026-12-02
- **Validated:** 2026-12-02
- **Context:** CAM AI

### A088: Batch programming

- **Type:** stated
- **Assumption:** One user uploads many parts at once. Each part has its own ⋯ (machine HAAS or FANUC, material, part type) and its own CAM AI workspace, the same as for one part: opened, it is prepared (setups, their number, shapes, stock) and marked Done; its tile says Pending or OK. Start programs the parts done (those selected, or all) as many at the same time as the PC allows (its cores less one, and the memory rule: one under 8 GB, else up to 3), the others queued. A part made opens with Check in the same workspace (edits and Make again as usual) and Confirm (only a program that passes the check) returns to the list. Download takes the confirmed programs (selected, or all not yet downloaded) and lists each as made by CAM AI (part, user, date), seen in the batch screen and on the master dashboard. Reject (from the list or the workspace) asks why and sends a problem report (A087) with the part's file and a picture; the tile shows the reason. The batch lives in the page only: reloading or leaving loses it (the page asks first). Several programs downloaded at once come together in one ZIP file (one by one, the browser kept only the first: it may refuse every download after the first from one click); a single program comes as its own file.
- **Source:** Owner, 2026-12-02
- **Validated:** 2026-12-02
- **Context:** CAM AI

### A089: Machine choice is brand plus material

- **Type:** stated
- **Assumption:** Everywhere in CAM AI (one part and batch) the user picks HAAS or FANUC and the material, no specific machine. The material sets the coolant: ALU, MS, INOX and PC GF lubricant; POM, FH, RESOPAL, PEEK and EPO air (POM always air). FANUC is refused for air materials (pick HAAS). The tools are the shop's standard tools for the material and the tool database; the program carries the brand's rules built in: a FANUC program is written as FANUC-1 takes it (H/D numbers, M05 and the safety block before each tool change).
- **Source:** Owner, 2026-12-02
- **Validated:** 2026-12-02
- **Context:** CAM AI

### A090: Who made the program

- **Type:** stated
- **Assumption:** Every program CAM AI makes says who made it and that CAM AI did: BEARBEITER: <user> / MADE BY CAM AI, even though operators and the remapper then see the name (the owner accepts that).
- **Source:** Owner, 2026-12-02
- **Validated:** 2026-12-02
- **Context:** CAM AI

### A091: Output file name

- **Type:** stated
- **Assumption:** Before a download (or a send to the remapper) the user can rename the program to anything (34674365.X20, hdsa6773.R82): any name and extension, only the characters Windows refuses in a file name are taken out. The name is changed by the Rename button right next to the file's name in the workspace header, while the part is prepared, simulated or after (the owner, 2026-12-03: the field in the program panel was not found).
- **Source:** Owner, 2026-12-02
- **Validated:** 2026-12-02
- **Context:** CAM AI

### A092: Every sharp inside corner turned to the tool

- **Type:** stated
- **Assumption:** Any two flat walls standing along clamping 1's axis that meet in a sharp inside 90° corner (a material-facing corner, 1 mm long or more) get a clamping that faces one of the walls (nothing of the part in front of it), a single corner too, not only a slot's back between two: from there the corner is a floor meeting a wall, sharp from a flat end mill. The fewest such clampings that make every corner sharp. Earlier clampings leave the corner's region to it and never chase the corner with ever smaller mills. A corner no side reaches (a closed pocket's) keeps the mill's radius. Where such a wall stands in that clamping's grip band (within 4 mm of its bottom) and runs out to faces the vise holds (owner, 2026-12-05, part 2: a slot's end 1.95 mm over the far face), that clamping is turned a quarter so the jaws stand at the other pair of faces: one end of the slot at the stop, on an untercalle milled into (A102), the other free.
- **Source:** Owner, 2026-12-02; 2026-12-05
- **Validated:** 2026-12-05
- **Context:** CAM AI

### A093: Ball end mill only for extreme shapes

- **Type:** stated
- **Assumption:** The ball end mill is for big slopes and the round 3D shapes only (a dome, a ball's recess, a cone pin, a round over the corner-radius mill's R5). An arc standing upright in clamping 1 (the outline's, a slot's round end) is made by its contour and never finished again in a clamping it lies flat in. A rounded edge facing up up to R5 is the corner-radius mill's (A054, A057), never the ball's.
- **Source:** Owner, 2026-12-02
- **Validated:** 2026-12-02
- **Context:** CAM AI

### A094: A clamping held as set by hand

- **Type:** stated
- **Assumption:** A part the vise check refuses (it would slip, tip or deform, or too little of it is in the jaws) stayed locked even after the user set its hold by hand. A clamping whose hold the user set by hand (its parallels, jaw rest, step, stop, spacers or turn) is theirs to judge: the vise check's verdict on that clamping, and the other first side suggested for it, no longer lock the download, the send or the batch's Confirm; the verdict says so in plain words and the clamping's panel keeps showing what the check found. Everything that hits the machine still locks: collisions, tools into the parallels or the stop, a part the vise puts off its zero, a hold asked for that could not be used.
- **Source:** Owner, 2026-12-03
- **Validated:** 2026-12-03
- **Context:** CAM AI

### A095: A bore with a small hole in its floor is flat

- **Type:** stated
- **Assumption:** A drill's shape stayed on the floor of a bore that has a smaller hole going on from its floor beside its axis (0.5 mm off): the planner read the open middle as a drawn drill point, drilled past the floor and flattened nothing. A smaller hole that starts in a bigger hole's floor, inside its circle, makes that floor flat whether it is on the axis (a counterbore's seat, milled: A023) or beside it: the bigger hole is drilled to its floor, the drill's point not in it, and an end mill flattens the floor after it, as A023 does for a plain flat-bottomed hole (built: the largest end mill under the drill's Ø that reaches; the owner named a Ø2 end mill for a drill over 3 mm, and which mill flattens is asked of him). The smaller hole is drilled first, from the solid top: a drill never starts on another drill's cone, off its middle (the engineers drill it first too). The same holds for anything narrow going on from the floor's middle that is not in the list of holes (a 1 mm slot from the other face under each of four pin holes, drilled 0.3 mm past their floors and never flattened): a drawn point starts as wide as the hole, so just under where the wall ends the middle must be open a third of the radius round, or the floor is flat.
- **Source:** Owner, 2026-12-03
- **Validated:** 2026-12-03
- **Context:** CAM AI

### A096: An open counterbore is cut from inside only

- **Type:** stated
- **Assumption:** A counterbore or bore that breaks out of the part's edge is made by the mill inside it; its mouth is natural and needs no finishing from outside. A piece of a pass round the outside of the part that takes nothing the passes inside leave is not run (before, the mill also ran along the outside of the mouth, in air, on every level). A pass outside that does cut something the inside passes do not reach (a scallop in the outline, a mouth narrower than the mill) stays.
- **Source:** Owner, 2026-12-03
- **Validated:** 2026-12-03
- **Context:** CAM AI

### A097: Drills before the first mill

- **Type:** stated
- **Assumption:** In a clamping that drills and mills, every spot drill and drill comes before the first mill, the outline included: facing, spot drill, drills, then the mills. This replaces the earlier order (the first mill's passes outside the part, then the drills, then the inside), which was asked for as the engineers' order: on the 27 uploaded parts their programs drill first in 40 of 47 such clampings (21 of the 23 with an outline), and in 132 of 166 in the library. The drill stands in the solid block, never beside a thin free wall near the edge (holes 1.5 mm or less from the outline on 5 of the parts), the spot drill always meets the faced top, and the first mill is called once (it was called twice in 7 clampings, for a pass of 9 to 136 mm). The operator can still drag a mill before the drills; the program is checked again as for any order. Decided by the assistant on the owner's word of 2026-12-03 (compare the order of operations with the engineers' and use theirs where it is better): his to reverse.
- **Source:** Owner, 2026-12-03
- **Validated:** 2026-12-03
- **Context:** CAM AI

### A098: One toolpath of a tool deleted alone

- **Type:** stated
- **Assumption:** A tool's operation that cuts in several places (a region cut level by level, each drilled hole) lists them as toolpaths in the tool's panel, and a click on a path in the simulation picks the one it belongs to. One is deleted alone: only its lines leave the program, the lines kept mean exactly what they meant (what a kept line had from a removed one is written on it, and the result is proved again with the app's own reader), the program is checked again as for any change by hand, and Undo or Put back brings it back. Where an operation's lines cannot be told apart for certain (a tool change inside it, an arc given by R, a cycle without its words) it is one toolpath and none is offered. The last toolpath left is removed with the operation's own Remove.
- **Source:** Owner, 2026-12-03
- **Validated:** 2026-12-03
- **Context:** CAM AI

### A099: A tool changed to another diameter is planned with

- **Type:** stated
- **Assumption:** A tool put in by hand on a tool of a clamping, with the same Ø and kind, takes over that tool's path at once as before. With another Ø or another kind the program is made again with it at once: an end mill is planned with its own radius, step-over and reach (a bigger one stays off the walls and leaves the corners it cannot enter to a smaller mill, a smaller one takes more passes); a drill in a drill's place drills the same holes at the same centres to the depth a drill of its Ø goes, whatever its Ø (the hole comes out as that drill makes it: said in yellow, and the part differs from the model until the user ticks that he accepts it); a drill in an end mill's place drills only the round holes that mill made there, one cycle each with no sideways move, and the mill keeps its other work; an end mill in a drill's place mills the hole alone when it fits. No end mill flattens or resizes a hole a hand drill made. A change that cannot be honoured (the tool unknown, of a kind that cannot stand in, a drill where the mill made no round hole, a tool with nothing it can cut there) changes nothing and says why. Undo makes the program again as it was; the choice survives Make again.
- **Source:** Owner, 2026-12-03
- **Validated:** 2026-12-03
- **Context:** CAM AI

### A100: Faults found on the 27 uploaded parts and fixed

- **Type:** stated
- **Assumption:** From the study of 27 uploaded parts against the engineers' programs (2026-12-03), each with a test part of its own: (1) a drilled hole standing in a slot's or pocket's wall no longer keeps that shape's mill off its whole circle (a small mill ran minutes on the slivers beside it): the mill runs straight across the hole's mouth, and still no end mill goes down a drilled hole (A023); (2) of two open arcs drilled before the mill (A056) whose drills would meet or leave under a fifth of the drill's Ø between them (1 mm at the most), only the first is drilled; (3) a counterbore whose ring round its drilled hole is thinner than the stock simulation's skin is milled in a later clamping too (four seats 0.5 mm wide were not cut, with the check saying 100 %), and a counterbore no tool was as wide as at its floor is named as left whatever the check's grid sees; (4) a hole drilled on across a cavity (A023) has no floor of its own and gets no flattening pass, and a through hole whose far rim is chamfered is drilled through, not short by the chamfer; (5) a wall of the part thinner than the grid the planner chooses its sides on is not stock left: no clamping more to mill it away (two clampings that cut nothing). (6) Wrong reports gone: a corner-radius mill asked for a wall under a window (a stretch counts as a rounded edge only under a round), "3D surface left in steps" for a drilled hole's drawn point, a drill asked for a milled bore of a Ø the shop has no drill of at any length, and a long thin end mill asked for a through cut's far end that a clamping from the other side takes or for the stock under a hole drilled through over a parallel. (7) A mill dragged before the drill whose hole its edge crosses locks the program like any unverified order (the slot's mill runs across the mouth of a hole drilled in the slot's wall: before that drill, the drill would start in a hole open on one side). (8) A rest mill under ground left above it cuts down through that ground once: what one of its rings cut on its way down is gone for its next rings too (a Ø2 ran one slot from the stock's top again at every level under it, an hour on one part).
- **Source:** Owner, 2026-12-03
- **Validated:** 2026-12-03
- **Context:** CAM AI

### A101: Finishing asked for part by part: deburring, the outline's lap, a seal cage's one pass

- **Type:** stated
- **Assumption:** Three switches in the "Walls to finish" panel, each off unless switched on for a part, the program made again when one is switched (as Fast); with all three off a program is exactly as before. (1) Deburr edges: each clamping that mills (not one that only drills, nor a third or later one of one or two mills) ends with the 90° graver round the sharp edges of its top face (its tip 0.3 mm under the face, 0.2 mm outside the edge: a 0.1 mm break), in the clamping's one graver visit; never a chamfered or rounded edge, lettering, or a hole that clamping does not make. (2) Finish the outline, in aluminium and PC GF only: in clamping 1 the outline as the largest mill goes round it keeps the allowance of a wall picked to finish and gets one lap of the plain mill of the roughing mill's Ø at size; no pocket's or window's wall. (3) One finishing pass (trial), on a seal cage only: one finishing ring a level instead of three, the gentle cut along thin walls unchanged; whether a thin wall keeps its size so is told by measuring the first part, not by the simulation.
- **Source:** Owner, 2026-12-03
- **Validated:** 2026-12-03
- **Context:** CAM AI

### A102: Untercalles are milled into, at the stop too

- **Type:** stated
- **Assumption:** An untercalle (15 or 50 mm) pushes the part off the stop (X-) or a jaw (Y-; Y+ only in special cases) so a tool that would have to eat into the stop or the jaw eats into the untercalle instead: the tools may cut into it, all but its last 5 mm (10 of the shop's 15 mm; more would take the bigger one), never into the steel. It is a last resort, used only where it spares another clamping, a flip or many tools: a later clamping that would leave stock at the stop is planned again on the shop's 15 mm one there ("15 MM ZWISCHENLAGE IN X-", the part that much off the stop, in one vise), as CAM AI already put one at the moving jaw where a wall would stay; never over one the designer chose, and never where the designer asked for none (0). The stop stays in place. On the owner's 27 study parts it is used on 2: the slot end only it can finish, and a 42 mm³ wall three later clampings chased (24.0 to 18.0 min).
- **Source:** Owner, 2026-12-05; 2026-12-06
- **Validated:** 2026-12-06
- **Context:** CAM AI

### A103: Help text after a 2-second hover, livelier icons

- **Type:** stated
- **Assumption:** App-wide (both countries, master dashboard too), help and explanation text that clutters the screen (under titles, fields and panels) is shown only after the pointer rests on what it explains for 2 seconds (keyboard focus shows it too); warnings, errors, check results and safety notes (grip, collisions, refused holds) stay visible, and short labels of icon buttons still show quickly. The app is for computers: no tablet or phone handling. Icons: bolder lines and brighter, and on hover they lift slightly, grow about 10 % and glow in the accent colour (about 0.2 s), with no motion for users who turn animations off.
- **Source:** Owner, 2026-12-06
- **Validated:** 2026-12-06
- **Context:** UI

## WORKING

Medium confidence. Use but flag if contradicted.

### A083: Ownership solved by a hand-written exact solver

- **Type:** inferred
- **Assumption:** Regions are assigned to setups by a small exact solver written in TypeScript (branch and bound over regions x setups, greedy start), not OR-Tools CP-SAT, which does not run in the browser. Valid while instances stay small (hundreds of regions, a handful of setups).
- **Source:** CAM AI, 2026-12-01, from A075; to be proven in Phase 2
- **Validated:** not yet (Phase 0-2 to prove)
- **Context:** CAM AI

### A084: Cells as stacked 2D slices, not 3D solids

- **Type:** inferred
- **Assumption:** The removal volume (stock - part) is cut into cells per access direction as Z slabs of 2D regions (clipper), with their adjacency; freeform-bounded remainders are 3D cells. No B-rep booleans (A075).
- **Source:** CAM AI, 2026-12-01, from A075; to be proven in Phase 2
- **Validated:** not yet (Phase 0-2 to prove)
- **Context:** CAM AI

### A085: Today's voxel simulation is the verifier

- **Type:** inferred
- **Assumption:** The gates use the existing voxel simulation (0.12 mm, finer locally where a gate needs it) as the in-process workpiece; a tri-dexel or height-field version only if the gates need more than it gives.
- **Source:** CAM AI, 2026-12-01; to be proven in Phase 0
- **Validated:** not yet (Phase 0-2 to prove)
- **Context:** CAM AI

### A086: Exact STEP faces in today's planner too

- **Type:** assumed
- **Assumption:** A STEP part's planes, cylinders and cones are read from the file's own B-rep (plan/stepBrep.ts) by today's planner and the shapes list as well, not only behind the full-coverage flag: only where the file matches the mesh face for face and each face's triangles lie on its surface with the same outward side, else the fitted face stands. A part whose reading changes (a narrow chamfer strip once read as a tilted cylinder) may list one shape fewer, so shape numbers kept from before (ignored or moved shapes) can shift on it.
- **Source:** CAM AI, 2026-12-01 (Phase 1 of the full-coverage brief): 0 radius, side or edge differences on 46 parts, one misread fixed
- **Validated:** answer keys of every keyed test part pass both ways; the baseline before and after (Phase 1 report)
- **Context:** CAM AI

### A069: A clamping more for faces that must face the tool

- **Type:** inferred
- **Assumption:** Two flat walls standing along the top and bottom clampings' axis that meet in a square inside corner (no round, 1 mm long or more) cannot be made from above or below: every end mill leaves its radius there. A wall between two such corners (a slot's back), open to the side it faces, gets a clamping facing it, its corners then square. Only when no clamping already faces it and the number of clampings asked (A071) leaves room.
- **Source:** Owner, 2026-12-01 ("those surfaces must face the tool to be produced"); the rule that finds them is CAM AI's
- **Validated:** not yet (the owner to confirm)
- **Context:** CAM AI

### A070: What a later clamping cuts is left to it

- **Type:** inferred
- **Assumption:** What stands in front of such a wall (A069), as wide and as tall as it, with nothing of the part between it and that side, is left by the clampings before to the clamping facing it when that one reaches the wall shallower than they reach its foot (a slot's back 4 mm in from a side and 15 down from the top; not a keyway 20 long and 5 deep, whose end's clamping only squares its corners); that one takes it down to the wall with a bigger mill: the first clamping still makes its whole outline with its main mill and leaves only what that leaves there; a later one leaves all of it. No small mill chases it down from above or below.
- **Source:** Owner, 2026-12-01 ("it can be skipped until the next operation"); how far it reaches is CAM AI's
- **Validated:** not yet (the owner to confirm)
- **Context:** CAM AI

### A066: Parallels under a narrow step

- **Type:** inferred
- **Assumption:** On a step the operator picks, the parallels under it may be as thin as 2 mm, 0.5 mm off the body hanging between them, bearing on the step over half their length, and the vise's floor stands 1 mm or more under that body and 5 mm under the deepest cut of the clamping. A step wider than the body only at its ends (a flange along the long sides only) holds too: the part turned a quarter about Z, the parallels under its ends. CAM AI's own choice of step is unchanged (usual parallels, 85 % bearing, the floor 5 mm under the body). A seal cage's flange can then rest on parallels one each side, its tall body hanging between them.
- **Source:** CAM AI, 2026-12-01 (the shop's thinnest parallels and its floor margin are not known)
- **Validated:** not yet (the owner to confirm)
- **Context:** CAM AI

### A052: Shorter G-code, the same moves (night of 2026-11-28)

- **Type:** inferred
- **Assumption:** CAM AI writes the same tool movement in fewer lines: a ramp round a circle as one helix (G02/G03 with Z) a turn at most, a feed-only F on the next feed move, whole circles from r 0.05, straight moves along one line as one (rapids along one axis only), M09 on the retract before a tool change, M01 on the tool's comment line, the time on the M30 line, one tool change for a tool whose runs come together. Accepted only where the app's reader reads every machine's export back as the same moves and each tool block runs alone from its tool change. No subprograms or macros (the reader refuses them).
- **Source:** the owner asked for less code for the same movement (2026-11-28); proof test tests/camLines.test.ts; blind review of 62 programs x 3 machines
- **Validated:** 2026-11-28 (the app's reader); the real controls not yet: the shop's programs use almost no helical arcs, and a FANUC takes a helix's F along the arc in the plane by default (recalled), up to 3.6 % faster on the steepest ramp
- **Context:** style.ts, program.ts post

### A051: Rounded edges by a corner-rounding mill (H5)

- **Type:** inferred
- **Assumption:** A STEP model's edges rounded all round a loop (an outline's top edges, a pocket's rim), lying flat in a clamping, are cut by a corner-rounding mill of that radius (the shop's UDM) after the walls and before the chamfers: one pass, climb, its tip the radius under the edge's top and its tip's radius off the wall, plunged where it starts. The UDM code's Ø is the body; its tip is the body less twice the radius (the shop's three programs with one: the path 3 mm off the wall for Ø12 R3 and Ø10 R2, the tip at −R in two of them). A loop rounded on part of its edges only, a radius no mill has (asked for: Ø 2R + 6), or a loop the tool would touch elsewhere is left to the end mills' levels as before. The simulator cuts with its real profile. The shape engine names a round's corner blends (the torus where two rounds meet a corner) as part of the round; a pocket's rim round is still named as part of its pocket.
- **Source:** CAM AI, H5 asked by the owner (2026-11-28); measured on the shop's programs P6f282071, P20f05293, Pceb187bc
- **Validated:** 2026-11-28
- **Context:** Planner (program.ts), simulator (stockSim.ts), shape engine (recognize.ts)

### A050: The shapes list, ignored and moved shapes (step 4)

- **Type:** inferred
- **Assumption:** A STEP model's shapes are listed with their sizes (A047), the sides a straight tool reaches each from, and once made, the clampings that cut it (from the check's grid) or what it leaves. The operator may ignore a shape (never cut, its room kept as stock in every clamping, what stays in it accepted by the check, nothing cut into it) or make it in another clamping that reaches all of it (the clampings before keep its room as stock). Only shapes inside the part: holes, bores, counterbores, countersinks, tapers, ball recesses, and pockets, recesses, slots and windows off the outline. A hole's line (the hole, its countersink, its counterbore) goes together: ignored whole, moved only to a side all of it is reached from. A hole under an ignored pocket is still drilled, through the pocket's stock (the owner, 2026-11-28: yes). A shape on the outline (a step, a notch, an open slot) keeps its plan: ignoring a through notch made CAM AI hold the part in the POM nest.
- **Source:** CAM AI, step 4 asked by the owner (2026-11-28)
- **Validated:** 2026-11-28
- **Context:** Page (CamAi.tsx), planner (program.ts), shape engine (recognize.ts)

### A048: Planning from the shapes (phase 3)

- **Type:** inferred
- **Assumption:** For a STEP model: every shape is checked against the simulated program and one left uncut is named (3.1); holes, bores, counterbores and round pockets are drilled or milled as the shapes say (a hole a slot cuts in two is one hole, a slot's round end is no hole) (3.2); the first side is the one most shapes are reached from, and of later sides that reach about as much (within a tenth), the one that makes the most shapes whole (3.3); a ball's recess, a dome and a cone pin are cut by a ball end mill (a recess: the largest ball no larger than it; a dome or a cone: the largest ball whose passes stay clear of what stands round it, else the smallest as far as it goes) (3.4). T-slots and dovetails (the cutters' widths are not in the tool data), grooves inside holes and tapers are named, not cut; countersinks of other angles: A049.
- **Source:** CAM AI, phase 3 asked by the owner (2026-11-28)
- **Validated:** 2026-11-28
- **Context:** Planner (program.ts, features.ts)

### A046: How shapes that meet are told apart

- **Type:** inferred
- **Assumption:** A shape is its surfaces (a hole cut in pieces by a slot is one hole; a hole another runs into stays a hole, "open" if its wall never closes). Shapes at one depth that run into each other are one pocket, but slots (and keyways open at one end) and holes stay themselves. A deeper shape's room is its own up to the top; its depth runs from the top of the walls round it (a pocket in another: from that one's floor). A shape seen from several sides is one; a side's partial view of others is theirs. "From": the sides a straight tool along that axis cuts all of it from; a T-slot's hidden wings are undercuts reached through its neck; a hole at an angle has none.
- **Source:** CAM AI, written down with the 24 test parts (tools/test-part/make_feature_parts.py, make_step_parts.py) before step 3 uses it
- **Validated:** 2026-11-28
- **Context:** Shape engine (recognize.ts); the owner may want other names or splits (a T-slot open at its ends is one profile from its ends today)

### A027: Orders that lock

- **Type:** inferred
- **Assumption:** One row per tool; a dragged tool's operations move together, every other operation keeps its place (a tool used in two places stays in both; the order is kept by operation, so a tool changed by hand keeps its place). An order no check covers stays locked and says why: anything before the facing, a drill before its spot drill, a mill before the one whose material it was made for (the simulation does not see a tool cutting more than it was made for), a mill before a drill whose holes it goes into.
- **Source:** CAM AI (the checks it has); Q012 asks the owner
- **Validated:** 2026-11-26
- **Context:** Tool list, editProgram

### A028: Resting on a step by itself

- **Type:** stated (2026-11-27: Q010 "it normally should", Q013 "yes")
- **Assumption:** Not typed, CAM AI rests a later clamping on the deepest step that fits and holds; it turns it a quarter about Z when the parallels only fit beside the body that way, also on a side of the face pair the operator picked (its turn note says so), never on a clamping the operator turned by hand. Taller parallels then, the jaws on the step's faces 1.3 mm or more under Z0, the body 5 mm or more over the vise floor, each parallel 0.5 mm clear of the body and bearing on the step over 85 % of its length.
- **Source:** CAM AI, from the owner's picture and about 30 "UNTERLAGE IN EP" notes in the library (which do not say when); Q009, Q010 and Q013 ask the owner
- **Validated:** 2026-11-26
- **Context:** Planner (later clampings)

### A013: CAM AI scope

- **Type:** inferred
- **Assumption:** These 17 items change CAM AI only; the remapper's toolpath viewer stays as it is unless asked.
- **Source:** Wording of the request (CAM AI screens)
- **Validated:** 2026-11-25
- **Context:** All items

---

## OPEN

Low confidence. Ask before assuming.

### A067: Which clamping takes a tooth's shadow over a flange

- **Type:** uncertain
- **Question:** CAM AI takes the side that reaches the most: on the seal cage the part stands on its end, gripped by its flange's thickness, its mills reaching most of its length. The two sides facing the teeth would cut only as deep as the teeth stand out, with short mills, in one clamping more. Which does the shop want?
- **Source:** CAM AI, 2026-12-01; owner's call
- **Context:** CAM AI

Set aside by the owner: Q004 (Pfae5765f's turned part, ignored for now).

(none open from batch 10: Q008-Q013 answered on 2026-11-27, see the history)

### Q014: The tool start's order

- **Type:** uncertain
- **Question:** The hole spec starts each tool with the safe modal line, then the first point with S and M03, then G43 H and the coolant; the engineers' programs put G43 H first. CAM AI follows the spec (before the length it moves only in X and Y). Keep the spec's order, or the engineers'?
- **Source:** The other agent's hole spec against the library's programs

### Q015: Short-chip materials

- **Type:** uncertain
- **Question:** G73 (chip-breaking pecks) is used up to 3 x D only in ALU, MS, FH, EPO and RESOPAL; every other material gets G83 from 1 x D. The list is CAM AI's reading, not the shop's. Which materials break their chips?
- **Source:** The hole spec ("chip-friendly" without a list)

### Q016: An end mill plunged for a counterbore

- **Type:** uncertain
- **Question:** The engineers' most common counterbore (112 of 260) is an end mill of the big Ø plunged in G83 with a dwell. CAM AI ramps end mills (the shop's rule) and goes round with a smaller one. Offer the plunge as an option?
- **Source:** Library research on counterbores (Q008)

### Q017: Air off on the air machines

- **Type:** uncertain
- **Question:** On HAAS-2 and HAAS-4 the remapper adds M83 (air) at every tool and nothing turns it off before the program ends (H3-14). Add M84 at the end?
- **Source:** Night bug hunt, finding H3-14

### Q018: Program numbers

- **Type:** uncertain
- **Question:** Every CAM AI program is O0001 (H6-7). The saved fix takes the number from the model's name when it is one; the same number as the shop's own program could overwrite it on the control. Where should the number come from?
- **Source:** Night bug hunt, finding H6-7

### Q019: Kale or paralel in Turkish

- **Type:** uncertain
- **Question:** The Turkish screens call the parallels kale in some places and paralel in others (H4-10, H5-7). Which word does the shop use?
- **Source:** Night bug hunt

---

## History

- 2026-11-25: created, 14 assumptions from the owner's 17-item CAM AI request.
- 2026-11-25: three open questions from the work on items 1 and 3 (Q001-Q003).
- 2026-11-25: answered by the owner and done: Q001 jaw blocks flush with the plates at 45 mm (drawn so); Q002 a Y+
  spacer only in very special cases, kept as an extra option (moves that clamping's G52 Y); Q003 20 and 50 mm moving-jaw
  spacers offered as well as 15.
- 2026-11-25: Q004 from the library's one failing program.
- 2026-11-26: Q005-Q007 from the final review (Y+ zero, stand-in drill bound, vise opening).
- 2026-11-26: answered by the owner. Q004 ignored for now (the library's one failure stays). Q005: the Y+ spacer is not
  used for now (hidden on the page; the planner keeps it). Q006: 80 % is right; the designer can take the stand-in's
  operation down by hand (checked again, locked past the drill's length). Q007: the vise opens to 300 mm.
- 2026-11-26: the 0.5 mm method (A015-A020), answered by the owner. Measured first on the 24 parts: the outline was
  already cut whole in clamping 1 on all 16 blanks with 4.5 mm or more of Z stock (18 of 24 in all; measured as
  clamping 1's deepest milling, which also counts openings inside the part); 6 of the 8 thinner blanks fell short. The table (no parallels) and parallels gripping the part's own walls are no longer offered for
  clamping 1; they stay for later clampings. A deploy now also follows A020 (the owner said deploy that way).
- 2026-11-26: A021 from the owner: always 0.5 mm over the part to face (4.5 mm of extra Z at the least).
- 2026-11-26: batch 10 from the owner (A022-A026); open questions Q008-Q012 from the work on it.
- 2026-11-26: review of batch 10's log: A024 and A026 kept to what the owner stated; CAM AI's own choices split off as
  A027 (inferred) and A028 (assumed), with Q013. The step rest's parallels and G52 Z rest on A028: settle Q009, Q010
  and Q013 before a deploy. A023 now also covers a blind hole the reader ended early (library run s47).
- 2026-11-26: an independent review of batch 10: a drag no longer pulls together a tool used in two places (A027).

- 2026-11-27: the owner's answers. Q008: a counterbore is two holes on one axis, the big one shallower; through, the small
  one is a drill and the big one an end mill (or a drill then an end mill). The library (91 programs, 260 counterbores):
  an end mill made the big Ø in 242, after the small hole was drilled in nearly all (spot, small drill, end mill), as
  CAM AI does; 112 by an end mill of the big Ø plunged in G83, 79 by a smaller one going round (CAM AI's way); 33 a pilot
  drill first; 18 a drill alone. Q009: 5 mm parallels (A031); the 85 % is how much of each parallel's length must touch
  the step (holes and rounded ends leave gaps). Q010 and Q013: yes (A028 stated). Q011: read rightly. Q012: no more
  locks for now. A029 and A030 new; A020's rhythm kept.
- 2026-11-27: open questions Q014-Q020 from the hole rules, the library run and the night's bug hunt.
- 2026-11-27: A030 refined after review: R under the faced top adds half a grid layer; the 1-200 Download lock is for Haas machines only.
- 2026-11-27: Q020 archived: it came from R 0.5 sitting within a grid layer of a floor CAM AI knows only to that layer; with half a layer added there (A030), P51d8d6c6 plans as before (4 clampings, 43.8 min), so no evidence is left for a ranking question.
- 2026-11-27: A032-A035 from the owner: Türkiye's tool database and machines.
- 2026-11-27: A034 widened by the owner: the remapper's Add tool picks from the tool database as well.
- 2026-11-27: from the owner: under clamping 1's outline cut (0.5 mm under the part, unchanged) the gap to the jaw tops is 1 mm, settable 1 to 1.5 mm (it was 0.5; A015), and the grip under it 5 mm wanted, 3 at the least with the yellow warning (A016). The top's 0.5 mm stays (A021). Under the part: 4.5 mm at the least, 6.5 wanted (1 mm gap).
- 2026-11-27: A036 and A037 from the owner (hole drills and pecks, after an engineer's program for two Ø1 holes); drilling stays before the milling; Q021 from A036. The plastics/aluminium split also answers Q015 in part (the plastics want full retracts).
- 2026-11-27: Q022 answered by the owner: "allow 0.1 like the engineers" (A036: down to 0.1 mm smaller).
- 2026-11-27: Q021 answered and Q022 changed by the owner: bigger drills up to 0.12 mm as the engineers (for now), smaller ones up to 0.05 mm (A036).
- 2026-11-27: A038 and A039 from the owner (moving a tool's work to another clamping; a quarter turn about Z). The simulation now draws the POM nest as a block on its parallels (it read the nest's walls as spacer plates and ran the parallels up to the part).
- 2026-11-27: A040 from the owner (parts as STEP files, never PDF); step 1 of the shape engine (exact faces from the STEP file) built on it.
- 2026-11-27: A041-A044 from the owner after the test parts (later grips under the stock still to cut, a quarter turn off a broken face, no good holding is an error with another first side suggested, slopes by a ball end mill from the top).
- 2026-11-28: A045 from the owner (step 2 of the shape engine); A046 the rule CAM AI wrote for shapes that meet, with 24 test parts and their answer keys.
- 2026-11-28: the owner's list of geometries to detect; A047 the sizes CAM AI chose to name them (bores, slots, recesses, ribs, arcs, drafts). Threads are not in STEP geometry.
- 2026-11-28: phase 3 (3.1 to 3.4) built: A048.
- 2026-11-28: step 4 built: A050 (the shapes list; ignore and move for inside shapes).
- 2026-11-28: from the owner: a hole under an ignored pocket is still drilled (A050); the no-ball rule covers brass and PC GF too (A049).
- 2026-11-28: H5 built: A051 (rounded edges by a corner-rounding mill).
- 2026-11-28: A047 confirmed by the owner (ESTABLISHED); A049 from the owner (countersinks with the 90° tool, no circlip groove cutter, partial ball passes in tight pockets, no ball in aluminium, T-slots, threads and angled holes left for now).
- 2026-11-30: from the owner: the POM nest is removed entirely. A clamping the vise does not hold is planned in the vise as it is, locked by its vise check, with the side to put up first suggested.
- 2026-11-30: A053-A056 from the owner: fewer rest mills (all materials, POM most aggressive), a ball end mill for rounded edges in plastics, FH and RESOPAL only, engravings found and typed (Plain, Bold, Script), open arcs drilled first.
- 2026-11-30: A054 corrected by the owner ("for ball end mill i mean corner radius mill"); CAM AI's fallback with no such mill split off as A057 (inferred, to be confirmed).
- 2026-11-30: A057 confirmed by the owner (keep the ball end mill in plastics): ESTABLISHED.
- 2026-11-30: A058-A063 from the owner: arcs as arcs, a realistic hold (grip, parallels), the shortest safe tool, no cut into what stays, engravings dragged with handles, parallels placed by picking the part.
- 2026-12-01: A058-A063 built. A059 in part: a later clamping's jaws go past a rounded or chamfered bottom edge to the full faces (a step still stops them); where the parallels sit under openings is not changed yet (an example part asked for). A060 makes the machine's Ø20 x 65 the roughing mill where a 20 x 55 not in the machine was taken (about 10 % slower on the POM test parts).
- 2026-12-01: A064-A067. From the owner: the rest picked inside the simulation (A064), a hanging tooth drilled first and stopped at (A065). CAM AI's: on a picked step, thin parallels and the floor 1 mm under the body, 5 mm under the deepest cut (A066, to confirm); which clamping takes a tooth's shadow over a flange (A067, asked).
- 2026-12-01: A068-A071 from the owner's test part: holes of Ø2 and up drilled up to 0.1 mm under (A068), a clamping more for square inside corners (A069, the rule CAM AI's), what a later clamping cuts left to it (A070, how far CAM AI's), the number of clampings chosen (A071). A066 updated: half the length on the step, a step wider only at its ends.
- 2026-12-01: from the owner: A023 relaxed (a flat-bottomed blind hole's point flattened, in an operation of its own), A071 made exact (more than needed: asked N anyway or M, then adapted), A072 (chamfers no side reaches ignored, named).
- 2026-12-01: A073 from the owner's test part: drawn arcs followed in every clamping (its notches' arcs were left 0.2 mm by a bigger mill from below, then cut from the side in steps).
- 2026-12-01: A074 from the same part: its 45° face at a slot's mouth, beside a step, chamfered by the side clamping's graver along its whole length (it had been stepped by that clamping's end mills where the Ø8's usual pass would have cut the step).
- 2026-12-01: A075-A085 for the owner's full-coverage brief: the owner's answers (runtime in TypeScript, 3-axis only, setups Auto or theirs, blocking gates, development vs held-out parts) ESTABLISHED, with the brief's own rules (Phase 0 first, a flag, one config); CAM AI's design choices (solver, slice cells, voxel verifier) WORKING until Phases 0-2 prove them.
- 2026-12-01: A086, today's planner reads a STEP part's exact faces from the file where they check out (WORKING).
- 2026-12-02: A087-A091 from the owner: part problem reports, batch programming, brand plus material in place of a machine, the maker in the header, the output file name.
- 2026-12-02: A092-A093 from the owner (every sharp inside corner turned to the tool; the ball end mill only for extreme shapes); A057 revised: no ball in place of a missing corner-radius mill.
- 2026-12-03: from the owner's answers to the 27-part study: A023 (the end mill of a hole's own Ø straight down onto a drilled hole, aluminium and PC GF too), A056 (an arc's own-Ø drill first), A068 (pin plates' Ø6 and Ø8 fit holes: a pilot drill, then the end mill of their Ø).
- 2026-12-03: from the owner: A053 kept only where it costs no time; A036 a drill up to 0.12 mm over from Ø3 up (under Ø3 never over); A068 pin plates' Ø6 and Ø8 holes drilled with drills of their Ø, the pilot and end mill only where there is none.
- 2026-12-04: from the owner: A068 a drill up to 0.1 mm under for holes below Ø2 too (A036 follows).
- 2026-12-05: from the owner: A056 a relief corner only the turned-over clamping reaches is drilled there with the arc's Ø first, the clamping before leaving a post round it.
- 2026-12-05: from the owner (part 2, "option 1"): A092 a corner clamping whose slot runs out to the held faces in its grip band is turned a quarter; A102 the untercalles at Y- and X- are milled into, CAM AI putting one at the stop where stock would stay there.
- 2026-12-06: from the owner: A102 an untercalle is a last resort and is cut all but its last 5 mm (10 of 15), at the jaws too.
- 2026-12-06: from the owner: A103 help text shows after a 2-second hover, app-wide; icons bolder and lifting on hover.
