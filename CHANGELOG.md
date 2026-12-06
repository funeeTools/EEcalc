# Changelog

All notable changes to the EEcalc site are recorded here: the shell, the shared core (forms, solver,
plots, schematic and PCB kits, styles), the AI API and which calculators exist. Each calculator keeps
its own history in the `## Changelog` section of `src/calculators/<dir>/NOTES.md` (where it has one).

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses
[Semantic Versioning](https://semver.org/) (see `src/app/version.ts`):
- **PATCH** (0.1.0 → 0.1.1): bug fixes that make existing behaviour correct.
- **MINOR** (0.1.0 → 0.2.0): deliberate changes in behaviour or features.
- **MAJOR** (0.x → 1.0.0): an overhaul that makes it a different thing, or a changed AI API contract.

Versions below 1.0.0 are pre-release. The site is published at https://funeetools.github.io/EEcalc/.

## [0.13.0] - 2026-12-05

### Added
- **Ten merged calculators**, each one page that covers what several older pages did, built afresh
  (from a feature list, not from the old code), then checked against the old pages and by an
  independent review:
  - **Trace Resistance** (Trace Ω): IPC-2221 width ↔ current ↔ rise with DC/AC resistance, voltage
    drop and loss at the copper temperature; width or length for a resistance or drop limit.
    Replaces Trace Width and Trace Resistance.
  - **Trace Impedance** (Trace Z₀): bare, masked or embedded microstrip; centred, off-centre or dual
    stripline; grounded CPW. Replaces Microstrip Impedance, Controlled Impedance, Asymmetric Stripline,
    Dual Stripline and Effective Dielectric Constant.
  - **Differential Pair Impedance**: surface or embedded microstrip, centred, off-centre or broadside
    stripline, with the model's accuracy band on each result. Replaces the five pair pages.
  - **Waveguide**: rectangular or circular, exact Bessel zeros and exact mode counts.
  - **Skin Depth & AC Resistance**: round wire or PCB trace, one material model.
  - **Junction Temperature & Heatsink**: θJA, a heatsink stack (several devices, board path) or a
    measured Ψ; says when no heatsink is needed.
  - **Series & Parallel Resistors**: now also driven by a voltage, a current or a source with R_s,
    with current division and one resistor solved for a target R_eq, share or branch current.
  - **Line of Sight & Fresnel Clearance**: exact geometry over a k-factor earth, required clearance,
    knife-edge loss.
  - **ESD Protection (TVS)**: one IEC 61000-4-2 circuit for a single part in detail or several compared.
  - **RF Link Budget**, with **Basic** (free-space path loss) as a second version; "margin" is always
    received power − sensitivity, and a separate required margin is the target and the pass line.
- Search: pages marked "(old)" rank below every new page; more names for the merged pages.

### Changed
- The 26 pages these replace stay for now, titled "(old)". "PCB trace temperature" opens Trace
  Resistance.

### Fixed (in the new pages, compared with the old ones)
- Skin-effect onset of a trace with no plane nearby uses min(W, T)/2, not T/2 (wrong by up to 500×
  for traces narrower than they are thick); the AC temperature rise uses the current with the same loss.
- Waveguide mode counts are exact (the old rectangular page stopped at index 10, the circular one at
  80 modes).
- Line of sight compares ground distances with ground distances (the old page used tangent lengths).
- A heatsink test example cited to TI SLVA118A that is not in that document was not carried over.

## [0.12.0] - 2026-12-02

### Added
- **Save group.** A button at the right end of the tab strip saves every open calculator tab (Home and
  About are left out) to the Workbook as one group. A dialog lists the tabs and asks for a name,
  "Tab group · <date, time>" by default; a stack of tokens then flies to the Workbook. Each tab keeps its
  inputs, its own name and the graph that was showing.
- Groups in the Workbook: drawn as a stack of cards with an amber edge, a tab count and the icons of
  their categories, mixed with single saves newest first. ▸ unfolds the tabs inside; each can be renamed
  or opened on its own. Groups can be renamed and deleted (with Undo).
- Opening a group with calculator tabs already open asks whether to open it alongside them or in place
  of them; Home and About are never closed.
- Groups are part of the workbook file (download, upload and merge without duplicates; older files
  without groups still load), Settings → "Delete all saved", and `getWorkbook()` in the AI API (a new
  `groups` list; nothing existing changed).
- `src/app/dialog.ts`: small modal questions (a name, or a choice), used by Save group.

### Changed
- Home: the search bar is centred in the drawing area, raised 50px so its results have room below; the
  results list fits the space under it, and the example searches wrap between items on a phone.

## [0.11.0] - 2026-12-01

### Added
- **Home page.** A first visit, and a click on the EEcalc name, opens a Home tab instead of a
  calculator. It is drawn as sheet 1 of an engineering drawing: a large search bar ("Probe for a
  calculator…") with the same ranked results as Find, a few example searches, the page badges explained
  in the notes block, and a title block with links to the source on GitHub, the complaint hotline (not
  connected yet) and sheet 2. `#/home?q=…` opens it with a search already typed.
- **About page** (sheet 2, `#/about`): what EEcalc is, how the calculators are made and checked, the
  badges in full, where your data stays, the AI agent page, and links to the code, changelog and issues.
- Home and About open in tabs like calculators, kept at the front of the tab strip; clicking the name
  again goes to the open Home tab rather than opening another (`src/app/home/`).

## [0.10.0] - 2026-12-01

### Added
- **Smarter search.** Find now ranks calculators instead of filtering them in menu order
  (`src/app/search.ts`), and lists many for almost any query, the likely ones first. A query word
  matches its word family (resistor, resistance), the start of a word (resi…), part of a longer word
  (guide → waveguide), the next query word run together with it (wave guide → waveguide), small typos
  (resitor, capcitor) and words that mean the same in electronics (gap, spacing, clearance; cap,
  capacitor; heat, thermal). Symbols work too (Ω, Z₀, I²C, Ohm's).
- What is searched, strongest first: the title and tab label; hand-written keywords for every
  calculator (`src/app/search-data.ts`); the category name, so "pcb" lists every PCB calculator; the
  blurb; and the words on each calculator's own page (input, option, result, graph, table and example
  labels), generated into `src/app/search-terms.ts` by `npm run gen:search` and loaded when Find
  first opens.
- Each calculator has a popularity score, so "resistor" brings Series/Parallel Resistor, Voltage Divider
  and LED Resistor to the top, while a precise word such as "wilkinson" or "backdrill" still goes straight
  to its niche calculator. Calculators you used recently move up a little. A narrow query is followed by
  the rest of its best matches' categories.
- Find shows one ranked list with its length, each result's category icon and name, the matched words
  highlighted in titles, and an always-visible scroll bar; ↑/↓ move and Enter opens the selected one.
  With an empty box it shows your recent calculators, the most popular ones, then every category.
- `tests/search.test.ts`: about 100 real queries and where their answer must rank, plus checks that every
  calculator has a search entry and every category name lists its whole category;
  `tests/search-terms.test.ts` checks the generated page words are current. Style guide §13c says how
  to set up search for a new calculator.

### Changed
- Find lists each calculator once: roadmap entries that only open another calculator no longer appear
  as separate results (their titles now find the calculator they open). The "Ready only" switch and
  the "ready" badges are gone, since every listed calculator is built.

## [0.9.0] - 2026-12-01

### Added
- **Calculator tabs.** A row of open calculators sits under the category bar. Opening a calculator
  from a category menu, Find or a link opens a fresh copy in a new tab, so one calculator can be open
  several times with different inputs. Copies of one calculator sit together, and so do the
  calculators of one category. The tab on screen shows rename (✎, or double-click / F2), copy (⧉,
  same inputs) and close (✕) buttons; the others stay plain to cut clutter, and middle-click closes
  any tab. Tabs, their names and their inputs are kept in this browser and come back on the next
  visit (`src/app/tabs.ts`). Every tab shows its category's icon. A renamed tab's name also follows
  the calculator's title on the page ("Differential Pair – Board A").
- **Debug mode** (Settings → Debug, on by default for now).

### Changed
- Ctrl+←/→ and Ctrl+↑/↓ now switch the open tab to the previous/next calculator or category, and
  only in debug mode.
- The category menu hangs from the category row and lies over the tab row as well as the page.
- The category of the page on screen is no longer underlined in the category bar.
- A saved calculation from the workbook opens in a new tab. The AI API's `open(id)` shows a tab that
  already holds that calculator, or opens one from its last-used inputs.
- Each page can keep its inputs under its own storage key (`PageInfo.store`); every edit is still also
  stored as the calculator's last-used inputs, which the AI API reads.

## [0.8.0] - 2026-12-01

### Added
- **12 new calculators**, each built, independently reviewed against a second implementation and
  primary sources, fixed and re-checked (0.1.x, with NOTES.md). Every roadmap page is now built.
  - IoT & LPWAN (now complete): LoRa link budget (SX1276 time on air, EU868 sub-bands), Bluetooth LE
    link budget (1M/2M/Coded PHYs, ITU-R P.1238 indoor path loss).
  - Audio Electronics (now complete): headphone power, speaker sensitivity, amplifier clipping,
    class-D efficiency, room modes, audio delay time, subwoofer box (sealed and vented alignments),
    audio transformer (incl. 70/100 V lines), cable capacitance roll-off, equalizer Q factor.
    Op-Amp Slew Rate, Audio ADC SNR, Audio Power Amplifier and Tweeter Capacitor open the existing
    op-amp bandwidth, audio SNR, power amplifier gain and speaker crossover pages.

### Fixed
- SI formatting moves to the next prefix only when the value rounds to 1000 at the digits shown
  (999.7 Ω at 4 digits no longer reads "0.9997 kΩ").

## [0.7.0] - 2026-11-30

### Added
- **37 new calculators**, each built, independently reviewed against a second implementation and
  primary sources, fixed and re-checked (0.1.x, with NOTES.md):
  - Unit Conversions (now complete): resistance, capacitance, inductance, current, voltage, time,
    length, energy, torque, magnetic flux / flux density / field strength, illuminance, data rate
    (on a shared converter kit with exact NIST SP 811 factors), temperature and temperature
    differences, capacitor codes, rectangular ↔ polar. Frequency ↔ Wavelength, dBm ↔ Watts and
    AWG Wire open the existing wavelength, dB converter and wire gauge pages.
  - Thermal (now complete): junction temperature (θJA, heatsink stack, ΨJT/ΨJB), thermal resistance
    network (series/parallel paths, conduction, convection, spreading). PCB Trace Temp and Thermal
    Via Array open the existing PCB pages.
  - Motor Control (now complete): stepper (pull-out torque checked against maker curves), servo,
    encoder, BLDC motor, BLDC winding, BLDC thermal, induction motor slip, VFD speed, Steinmetz
    connection, rotary phase converter, gear ratio, PID tuning, H-bridge selection, motor driver
    power, battery runtime (motor), motor efficiency (IE classes), heat dissipation, winding
    resistance, starting torque, inrush current. Torque Unit Converter opens Torque Units.

## [0.6.0] - 2026-11-30

### Added
- **30 new calculators**, each built, independently reviewed against a second implementation and
  primary sources, fixed and re-checked (0.1.x, with NOTES.md):
  - Communications (now complete): UART baud rate (16550, STM32, AVR generators), SPI timing, CAN /
    CAN FD bit timing, I²S timing, LIN bus timing, Modbus frame timing (with CRC-16/LRC), USB 2.0 and
    Type-C termination, RS-485 termination and fail-safe bias, Ethernet cable (insertion loss, PoE).
  - Sensor Interface (now complete): RTD temperature (IEC 60751), thermocouple voltage (NIST ITS-90,
    eight types), 4–20 mA transmitter (NAMUR NE 43), Wheatstone bridge, strain-gauge bridge, load-cell
    amplifier (OIML R 76), pressure bridge output, Hall effect sensor, capacitive proximity,
    accelerometer sensitivity, photodiode transimpedance amplifier, optical sensor range, sensor
    accuracy budget (GUM). The roadmap's PT100 Resistance entry opens RTD Temperature.
  - Antenna Design (now complete): patch, monopole, loop, Yagi (NBS TN 688), helical, parabolic dish,
    antenna beamwidth, antenna downtilt (3GPP vertical pattern).

### Changed
- Graph axes keep SI prefixes off units that can't take one (°C, °, %, dB…, ppm, K), so a
  thermocouple axis reads "1200 °C", not "1.2 k°C"; an axis can opt out with `prefix: false`.

## [0.5.0] - 2026-11-29

### Added
- **37 new calculators**, each built, independently reviewed against a second implementation and
  primary sources, fixed and re-checked (0.1.0, with NOTES.md):
  - RF & Microwave (now complete): RF link budget, link margin (fading/diversity), VSWR / return loss,
    return-loss measurement error, dB converter, wavelength / frequency, reactance, Q factor, coax loss
    (datasheet fits), coplanar waveguide, Wilkinson divider, directional coupler, balun / transformer,
    microstrip mitered bend, Fresnel zone, line of sight, Doppler shift, radar range equation, PA
    efficiency, intermodulation (IP2/IP3), phase noise to jitter, vibration phase noise, ISM
    coexistence, 5G NR band lookup (TS 38.101 V20.1.0), 5G NR link budget (TR 38.901).
  - Signal Processing (now complete): sampling / Nyquist, FFT bin resolution, digital filter order,
    rise time / bandwidth, SNR, Johnson noise, quantization noise, oversampling (ΔΣ) SNR, AM and FM
    modulation index, BER vs SNR, PLL loop filter.
- **Keyboard stepping** for quick checks across pages: Ctrl+←/→ goes to the previous/next calculator
  (running on into the next category), Ctrl+↑/↓ to the first calculator of the previous/next category.
  Not active while typing in a field (`src/app/keynav.ts`).
- RC Time Constant 0.2.0: Extra resistor section (pull-up, pull-down, open-drain source) and a
  Waveform graph (square/PWM or sine between V₀ and V∞, 4 cycles).

### Changed
- **Examples → Default values** replaces the Reset button (still asks first when Settings → Confirm
  before default values is on).
- Status badges sit right-justified in the title card.
- **Section notes** (user decision): the small grey text under a section title is kept only for a
  convention or a rule that spans several values ("Voltages and currents are rms."); notes that
  explained ◎, the model or the circuit were removed from 102 calculators (each bumped a PATCH
  version), with a test (style guide §4).

### Fixed
- A collapsed section the user opened no longer closes when the form is rebuilt, e.g. after adding a
  layer in Heatsink Calculator → Extra layers.

## [0.4.0] - 2026-11-28

### Added
- **21 new calculators**, each built, independently reviewed against a second implementation and
  primary sources, fixed and re-checked (0.1.0, with NOTES.md):
  - Power Electronics: PWM duty cycle, charge pump voltage, transformer turns ratio, voltage drop,
    solar panel sizing, inrush current limiter (NTC), supercapacitor backup, battery internal resistance.
  - EMC / EMI: EMI LC filter, differential-mode filter, power-supply ripple filter, conducted-emissions
    filter, EMI margin budget, radiated emission estimate, shielding effectiveness, cable shield
    effectiveness, chassis resonance, ferrite bead, ESD TVS diode, ESD clamp selection, ground plane impedance.
  - Shared CISPR 32/11/25 and FCC Part 15 limit tables (`emi-margin-budget/limits.ts`).
- Roadmap entries that an existing page already covers open that page: Linear Regulator Dropout,
  PCB Crosstalk EMC and Decoupling Capacitor EMC. Power Electronics and EMC / EMI are now complete.
- `public/llms.txt` lists every ready calculator, generated by `scripts/gen-llms.py` (a test keeps it current).

### Changed
- **Errors** (user decision): "Error: <short plain-English message> (See Notes)" in Results, with a red
  Error section at the top of the Notes tab explaining the electronics and the fix (style guide §5b).
  All 107 existing calculators converted; bugs found while triggering every error were fixed with
  regression tests (see each NOTES Review history). "Soft" no-solution results that kept stale values are
  now errors. Typed values outside a field's limits, not numbers or not whole now become the page's error
  and hide stale results (integers are no longer rounded). AI API 0.3.0: reports carry `errorDetail`;
  `listCalculators` marks link entries with `opens`.
- **Thermal circuits** (user decision): drawn with the shared `thermalLadder()` — shaded frame on the
  right, heat source at the bottom, ambient air at the top (style guide §7a).
- Readable-unit fitting no longer treats mil, ft or m² as SI-prefixed units.

## [0.3.0] - 2026-11-27

### Added
- **Save button** in every calculator's title card, right of the version button: saves the inputs to
  the workbook, and a token flies from the button to the Workbook button (a pulse only, with reduced
  motion).
- `Schematic.thermalBox()`: thermal circuits are always drawn in a light grey dashed frame captioned
  "Thermal circuit" (style guide §7a), with a test that finds drawings missing it. Applied to Heatsink
  Calculator, Heatsink Selection, LDO Thermal and MOSFET Power Dissipation (each 0.1.1).

### Changed
- The diagram in the graph pane is capped at its 1080p size (1403 × 454 px), so it no longer grows
  out of proportion on 1440p and 4K screens.
- Long calculator titles wrap to two lines instead of being cut off; the version tag is shown only
  on versions other than the default.
- Workbook: the rename, download and delete buttons on saved calculations are larger and higher
  contrast, and Delete now asks for confirmation (Cancel / Delete) in place of the row; Undo stays
  available afterwards.

## [0.2.0] - 2026-11-26

### Added
- **Title bar** at the top of every calculator's inputs pane: the calculator's name and a version
  button (the version used to sit in the inputs toolbar).
- **Other versions of a calculator**: separate calculators with ids `<id>@<key>`, their own files under
  `src/calculators/<dir>/versions/<key>/`, own saved inputs and NOTES.md, reached from the version
  button's menu and left out of the menus and the finder (style guide §13a). First one: **Voltage
  Divider (Basic)**, `power/voltage-divider@basic` 0.1.0, the bare unloaded divider.
- **Workbook** (header menu, and Settings → Workbook): save the open calculation, rename, reopen,
  download or delete saved calculations, the recent-calculators history with inputs as last left, and
  download / upload of the whole workbook or a single calculation as JSON (uploads merge). Stored in
  localStorage under `eecalc:workbook` (style guide §13b). New setting: Keep history.
- AI API 0.2.0: `getWorkbook()`, `saveCalculation(id?, name?)`, `loadSaved(idOrName)` (also as WebMCP
  tools); `listCalculators` and `describe` list other versions, and every call accepts their ids.

## [0.1.0] - 2026-11-26 (published)

First numbered and first published version. Everything built so far is labelled 0.1.0: the site, the
AI API (`window.eeCalc.version`) and every ready calculator.

### Added
- 8 Power Electronics calculators (0.1.0 each, with NOTES.md): boost converter, switching-regulator
  ripple, flyback converter, RCD clamp snubber, MOSFET power dissipation, RC snubber, power factor and
  three-phase power. Each was built, reviewed against an independent reference implementation and fixed.
- Battery Life and Battery Charge Time (Power Electronics, 0.1.0, reviewed and fixed).
- `NOTES.md` for every calculator (107): the 77 older pages' notes were reconstructed from the project
  transcripts and the code, with "reason not recorded" where no reason survives.
- Version numbers: the site version (header, `window.eeCalc.siteVersion`), the API version
  (`window.eeCalc.version`) and a per-calculator version (inputs toolbar, theory section,
  `eeCalc.describe(id).version`). A test keeps the site version equal to `package.json`.
- `NOTES.md` design notes for the 20 General Electronics calculators.
- 97 ready calculators (of 258 planned) across RF, PCB (all 36), power, signal, antenna, General Electronics
  (all 24), communications, thermal, motor, EMC, sensor, unit conversion and audio.
- Graphs draw a darker x = 0 / y = 0 line on linear axes, with a bold, slightly larger 0 tick label;
  `zeroLine: false` turns it off for one axis.

### Changed
- Renamed the site to **EEcalc**: header, page titles, docs, the AI API (now `window.eeCalc`), the
  package name and the browser-storage prefix (`eecalc:`; inputs and settings saved under the old
  name start fresh).
- The planned-calculator list is now the **roadmap** (`src/app/roadmap.ts`, generated by
  `scripts/gen-roadmap.py` from `scripts/roadmap-slugs.json`); planned pages no longer link to an
  external site, and references to the external calculator site were removed from code, docs and notes.
- Form `apply` hooks are documented as running after the new value is stored (the old value is not
  available), after a dead branch of that kind was found in Battery Charge Time.
