# Room Modes — design notes

<!-- Read this before changing the calculator. Update it whenever you make a design choice.
     Version: the calculator's `version` in def.ts (SemVer: MAJOR.MINOR.PATCH). -->

**Id:** `audio/room-modes` · **Version:** 0.1.1 · **Files:** `model.ts`, `def.ts`, `theory.ts`, `index.ts`, `tests/calc-room-modes.test.ts`

## Purpose and scope
Lists the normal modes of a rectangular, rigid-walled room up to a chosen frequency (axial / tangential /
oblique), judges the proportions (Bonello, ITU-R BS.1116-3) and gives the Schroeder frequency, mode bandwidth and
speed of sound. Not covered: non-rectangular rooms, wall impedance, source/listener positions and the resulting
response (a modal sum), absorption design (that is the RT60 page, `audio/rt60-reverberation`).

## Model and why
- f = (c/2)√((nx/L)² + (ny/W)² + (nz/H)²): exact for rigid walls (Kuttruff ch. 3). Counts by type are exact
  (triple loop, no list) up to f_max; the sorted list is capped at about 3000 modes (Morse–Bolt estimate used to
  find where), so large rooms at 500 Hz stay under 10 ms.
- c = 343.2 √(T/293.15 K) imported from `rt60/model.ts` (ISO 9613-1 reference); f_S = 2000√(T/V) imported too.
- Mode bandwidth B = 3 ln10/(π T60) ≈ 2.2/T60 (Kuttruff). Morse–Bolt count shown beside the exact count as a check.
- Bonello: one-third-octave bands (base-10, IEC 61260) from the band of the lowest mode to the band holding the 48th
  mode; a band fails if it holds fewer modes than the band below, or holds coincident modes with fewer than 5 modes.

## Deliberate choices — ask before changing
- **No solve-for** (builder, 2026-11-30): nothing a user would solve for has a unique inverse (dimensions from a
  mode frequency is a one-line division). The page is analysis only; proportions presets cover "design".
- **Coincident = within 0.5 %** (builder): Bonello’s paper was not available; secondary sources disagree (exact,
  or within a few Hz). 0.5 % catches degenerate and near-degenerate modes (dimensions in simple ratios); it is far
  narrower than a mode bandwidth (0.25 Hz vs 5.5 Hz at 50 Hz, T60 0.4 s), so pairs merely within a bandwidth are
  counted separately (“Pairs closer than B”) rather than failing Bonello. The “first 48 modes” range is from
  secondary sources too. Both stated in the theory.
- **BS.1116 check uses the entered height**, l = larger and w = smaller plan dimension (review 2026-11-30).
  BS.1116-3 has no “avoid ratios within ±5 % of integers” rule (checked in the PDF), so none is applied.
- **Relative energy 1 : ½ : ¼** for the stems (axial/tangential/oblique), as Everest quotes from Morse and Bolt.
- **Preset switch keeps the height** and scales W and L; it clamps H so L ≤ 30 m and raises f_max when the new
  room's first mode would sit above it (a switch must not end in an error, §5a). Editing a dimension → Custom.
- **Room units** m, cm, mm, ft, in (no mil: harness flagged unreadable values).
- **Default** 5.7 × 4.3 × 2.7 m, RT60 0.4 s: chosen by a scan so that it passes BS.1116 and Bonello and has no
  coincident axial modes (5.6 × 4.2 had a 4 : 3 coincidence at 123 Hz).
- Error when no mode lies below f_max (typed value; e.g. a 1 m cube at 20 Hz): there is nothing to list or plot.
- Drawing: a room box (cabinet projection, as on the RT60 page) plus the cos(nπx/D) pressure of one chosen axial
  mode with its nodes; the sketched dimension is green. Graph 1: stems as a zig-zag series per type (the graph core
  has no stem type); graph 2: modes per third octave with failing bands in red.

## Sources
- Kuttruff, *Room Acoustics* 6th ed., ch. 3 — mode equation, Morse–Bolt count, bandwidth, Schroeder frequency: from
  memory of the text (standard results), cross-checked by brute-force Python.
- ITU-R BS.1116-3 (2015) §8.2.2.1, §8.2.2.3, §8.2.3.1 — **verified** against the PDF (itu.int).
- Bonello, JAES 29(9) 1981 — rule taken from secondary sources (Wikipedia “Room acoustics”, an IOA proceedings paper):
  first 48 modes, non-decreasing count per third octave, coincidences only in bands with ≥ 5 modes. **Not verified**
  against the paper.
- Sepmeyer (JASA 1965) and Louden (Acustica 1971) ratios — secondary sources (IOA proceedings table); not verified.
- Morse & Bolt energy ratios — from memory (Everest).

## Known limits and open items
- Rigid walls only; real light walls shift and damp the lowest modes.
- No modal-sum response at a listening position (would need source/listener positions and damping per mode).
- Coincidence threshold should be checked against Bonello's paper.
- No published table of mode frequencies was reproduced; the check is the Python brute force (exact match on 60
  random rooms) and a hand-calculated cube.

## Review history
- (builder) Preset switch from a tall room gave L > 30 m (out of range) and a cube preset could leave f_max below
  the first mode (red error after a switch): fixed in `apply`.
- (builder) Diagram text “dot: null” tripped the bad-text check: now “dot: node”.

- (review 2026-11-30) BS.1116 took the smallest dimension as the height: 4.52 × 2.93 m with a 4.0 m ceiling
  showed “inside”. Test: that room → outside, ratio 1 : 0.73 : 1.13.

## Changelog
- 0.1.0 (2026-11-30) — first release: rectangular room modes by type, Bonello and BS.1116 checks, Schroeder
  frequency, mode bandwidth, stems and third-octave graphs, room and axial-mode drawing.
- 0.1.1 (2026-11-30) — BS.1116 proportions from the entered height; Bonello coincidence choice explained.
