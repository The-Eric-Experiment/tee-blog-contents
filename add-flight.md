# Adding a flight to the flight log

## Where the data lives

| What                                | Path                                                                     |
| ----------------------------------- | ------------------------------------------------------------------------ |
| Flight rows (source of truth)       | `pages/about-me/flights/flights.csv`                                     |
| Per-flight notes + photos           | `pages/about-me/flights/<flightKey>/info.md` + `image*.jpg`              |
| Per-airframe history + photos       | `pages/about-me/flights/airframes/<TAIL>/info.md` + `*.jpg`              |
| Generator                           | `processor/pages/flights.ts`                                             |
| Folder scaffolding script            | `processor/pages/flights-scaffold.ts`                                   |
| Templates                           | `processor/templates/pages/about-me/flights/*.ejs`                       |
| Generated pages (committed)         | `pages/about-me/flights.md`, `pages/about-me/flights-2.md`, `-3`, `-4`, … |
| Browser helper for airframe data    | `processor/tools/extract-aircraft-info-browser.js`                       |

## How the pipeline works

1. **`yarn flights`** (`package.json` → `node ./processor/pages/flights.ts`)
   - reads `flights.csv`, validates every row against a strict zod schema
   - for each row, looks up `airframes/<TAIL>/info.md` (airframe history) and
     `<flightKey>/info.md` (your notes) and merges them into the row
   - reverses the list (newest flight first), renders the EJS templates and
     writes `pages/about-me/flights.md` (first 10 flights) plus
     `pages/about-me/flights-2.md`, `-3.md`, … (20 flights per page)
2. **`yarn build`** (`node ./processor/index.ts`)
   - walks every `.md` under `pages/`, converts it to HTML and writes `.php`
     into the output dir (`.temp/` by default, `--dest <path>` to change it)
   - copies gallery images referenced from the markdown (`gallery-*.jpg`,
     `gallery-thumb-*.jpg`, plus `modern-` variants)

**`yarn build` does not run the flight generator.** CI
(`.github/workflows/build.yml`) runs `yarn build` only. The regenerated
`pages/about-me/flights*.md` files must therefore be committed, otherwise the new
flight never reaches the site.

---

## Step-by-step

### Step 1 — Collect the flight data (manual)

Sources: boarding pass / booking confirmation email, Flightradar24 or
FlightAware flight history, planespotters.net for the tail number and the
aircraft history.

You need all 20 CSV fields. Anything you cannot determine becomes `-` (see
Step 2 for the rules on which fields accept `-`).

### Step 2 — Append the row to `flights.csv` (manual)

- Append at the **end** of the file. The file is ordered oldest → newest.
- Keep the **exact 20 columns** in the exact header order. The schema is
  strict: a renamed, reordered or missing column fails validation and aborts
  the run with exit code 1, an extra column breaks the CSV parse and aborts
  the run with an error message.
- Every field must be present. Use `-` for unknown values. An empty cell
  passes the schema but renders as an empty string instead of `-`.
- `-` is converted to `null` for **every** column, and only these columns are
  nullable:
  `Flight Number`, `Tail Number`, `Scheduled Departure`, `Actual Departure`,
  `Scheduled Arrival`, `Actual Arrival`, `Departure Delay`, `Arrival Delay`,
  `Terminal From`, `Gate From`, `Terminal To`, `Gate To`, `Baggage`.
  These columns are **not** nullable and must not be `-`:
  `From`, `To`, `Date`, `Airline`, `Aircraft Type`, `Flight Duration`, `Status`.
- `Date` format: `YYYY-MM-DD`.
- `From` / `To` format: `City (IATA)`. The IATA code in parentheses is what
  forms the folder name in Step 3. Without a code the name is slugified
  (letters/digits only, uppercase, max 6 chars).
- Times are free text and are printed as-is: `6:15 PM`, `6:15PM AEST`,
  `09:45`, `10:15PM UTC+08:00`.
- `Flight Duration` format: `1h 46m`, `56m`, `2h`. These are summed for the
  "Total Flight Time" stat.
- `Status` is free text: `Arrived`, `Unknown`, `Jumped`, …
- Values containing a comma must be quoted: `...,Skydive Australia,-,"VH-SKR",...`

Example row:

```csv
Sydney (SYD),Queenstown (ZQN),2026-01-15,Jetstar Airways,JQ221,VH-VFP,Airbus A320 (sharklets),6:15 AM AEST,6:08 AM AEST,11:10 AM NZST,10:48 AM NZST,On time,On time,2h 40m,1,51,-,-,-,Arrived
```

### Step 3 — Create the flight folder

Folder name = the **flight key**:

```
YYYY-MM-DD_FROM_TO_FLIGHTNUMBER
```

Let the script do it — it reads `flights.csv` and uses the same key rules as
the generator (`assignFlightKeys` in `processor/pages/flights.ts`):

```bash
yarn flights:scaffold                      # every flight that has no folder (or notes) yet
yarn flights:scaffold --date 2026-11-25    # a specific flight
yarn flights:scaffold --tail B-LRU         # by tail number
yarn flights:scaffold --flight UO639       # by flight number
yarn flights:scaffold --all                # every flight in the CSV, including the ones that already have a folder
yarn flights:scaffold --no-notes           # only create the folder, skip info.md
yarn flights:scaffold --list               # print every key + folder state, write nothing
yarn flights:scaffold --dry-run            # print what it would do, write nothing
```

Without a filter it scaffolds every flight that does not have a folder (or
notes) yet. Everything it writes comes from the CSV row: the folder name, the
summary line in `info.md` and the gallery title. Your notes are never
overwritten — only the gallery block between the `flight-scaffold` markers is
refreshed, so photos dropped into the folder later are picked up on the next
run.

Output:

```
Scaffolding 61 flights:

  key:    2026-11-25_HKG_SYD_CX161
  flight: 2026-11-25 | Hong Kong (HKG) -> Sydney (SYD) | CX161 | B-LRU
  folder: pages/about-me/flights/2026-11-25_HKG_SYD_CX161 (created)
  notes:  pages/about-me/flights/2026-11-25_HKG_SYD_CX161/info.md (created from the CSV row, no photos yet)

61 flight(s) scaffolded, 21 skipped (already have a folder and notes).
```

Doing it by hand — the rules the script implements:

- `YYYY-MM-DD` — the `Date` column verbatim.
- `FROM` / `TO` — the IATA code from the parentheses, uppercase. Without a code:
  the route name stripped of everything but letters/digits, uppercase, cut to 6
  characters.
- `FLIGHTNUMBER` — the `Flight Number` column without whitespace, or `FL` when
  the flight number is empty / `-`.

Examples:

| CSV row                                     | Folder                              |
| ------------------------------------------- | ----------------------------------- |
| `Sydney (SYD)` → `Denpasar (DPS)`, `JQ39`  | `2023-08-08_SYD_DPS_JQ39`           |
| `Wollongong (WOL)` → `Wollongong (WOL)`, `-`| `2019-04-07_WOL_WOL_FL`             |

If two rows produce the same key, the **second one in CSV order** gets `_2`
appended (`..._2`), the third `_3`.

### Step 4 — Add photos and notes

The scaffold (step 3) already created `info.md` for you, filled in from the
CSV row. What is left:

- Put the photos into the flight folder: `image1.jpg`, `image2.jpg`, …
- Write your notes in `info.md` **above** the `flight-scaffold` markers — the
  script never touches that part
- Run `yarn flights:scaffold` again to refresh the gallery block with the
  photos that are now in the folder

The generated `info.md`:

```markdown
<!-- 2026-01-15 | Sydney (SYD) -> Queenstown (ZQN) | JQ221 | VH-VFP | Jetstar Airways | Airbus A320 -->
<!-- Notes for this flight go here. See README.md, "How to add a flight". -->

<!-- flight-scaffold:start -->
[gallery]

title: (JQ221, 15 Jan 2026) Sydney (SYD) to Queenstown (ZQN)

- [](/contents/pages/about-me/flights/2026-01-15_SYD_ZQN_JQ221/image1.jpg)
- [](/contents/pages/about-me/flights/2026-01-15_SYD_ZQN_JQ221/image2.jpg)

[/gallery]
<!-- flight-scaffold:end -->
```

- the body above the markers is rendered on the flight log under
  **Field notes**
- the gallery item format is `- [caption](/contents/pages/about-me/flights/<flightKey>/image1.jpg)`
- the path is absolute from the site root (`/contents/...`); the processor
  resolves it back to the repo
- the referenced files must exist in the repo, otherwise the image copy step
  of `yarn build` throws
- `.png` is converted to `.jpg` automatically — just use `.jpg` directly

The folder and `info.md` are optional — a flight without them still shows up in
the log, just without notes or photos.

### Step 5 — Add the airframe (manual, only for a new tail number)

The airframe file supplies the aircraft type, operator and engines shown on the
flight log. Without it the CSV values are used as-is.

Folder: `pages/about-me/flights/airframes/<TAIL>/info.md`, where `<TAIL>` is
exactly the `Tail Number` from the CSV.

Frontmatter keys are **strict** (an unknown key aborts the run):

| Key                     | Required | Notes                                        |
| ----------------------- | -------- | -------------------------------------------- |
| `data-from`             | no       | source, e.g. `www.planespotters.net`         |
| `aircraft-type`         | no       | e.g. `Airbus A321-251NX`                     |
| `age`                   | no       | e.g. `3.1 Years`                              |
| `production-site`       | no       | e.g. `Hamburg (XFW)`                          |
| `airframe-status`       | no       | shown in the `Status` column                 |
| `operator-history`      | no       | list of operators                            |

Each `operator-history` entry:

| Key            | Required | Notes                                                |
| -------------- | -------- | ---------------------------------------------------- |
| `airline`      | **yes**  |                                                      |
| `delivered`    | **yes**  | `21 Dec 2022`, `Dec 2022` or `2022-12-21`            |
| `reg`          | no       |                                                      |
| `aircraft-type`| no       |                                                      |
| `config`       | no       | e.g. `Y232`                                          |
| `engines`      | no       | e.g. `2x CFMI LEAP-1A32`                              |
| `hex-code`     | no       | string or number                                     |
| `name`         | no       | aircraft nickname, shown in front of the type         |
| `remarks`      | no       | list of strings                                      |

The entry with the **latest `delivered` date that is not after the flight
date** wins — that is the operator the flight was actually operated by. If the
history does not reach back to the flight date, the CSV airline / aircraft type
are used instead.

```markdown
---
data-from: www.planespotters.net
aircraft-type: Airbus A321-251NX
age: 3.1 Years
production-site: Hamburg (XFW)
airframe-status: Active
operator-history:
  - reg: VH-OFQ
    aircraft-type: Airbus A321-251NX
    airline: Jetstar Airways
    delivered: 21 Dec 2022
    config: Y232
    engines: 2x CFMI LEAP-1A32
    hex-code: 7C47A4
    remarks:
      - "Ferried XFW-BLR-PER-MEL 23-25 Dec 2022 on delivery"
---

[gallery]

title: (VH-OFQ) Airbus A321-251NX

- [Sydney Kingsford Smith (SYD / YSSY), 30 Jun 2023, Copyright Charlie Chang, www.planespotters.net](/contents/pages/about-me/flights/airframes/VH-OFQ/VH-OFQ-30-Jun-2023.jpg)

[/gallery]
```

To get this frontmatter without typing it: open the aircraft page on
planespotters.net, paste
`processor/tools/extract-aircraft-info-browser.js` into the browser console and
press enter. It copies the ready-made markdown to the clipboard. Save it as
`airframes/<TAIL>/info.md`, then add the photos and their gallery entries.

Airframe photos live in `airframes/<TAIL>/` and are referenced with the path
`/contents/pages/about-me/flights/airframes/<TAIL>/<file>.jpg`.

### Step 6 — Regenerate the flight pages

```bash
yarn flights
```

- runs `yarn typecheck` first, then the generator
- prints `Loaded N flights from CSV`, `Built N enriched flights`,
  `Generated N flight pages`
- **validation failures print the offending row and exit with code 1** — nothing
  is written in that case
- writes `pages/about-me/flights.md` (newest 10 flights) and
  `pages/about-me/flights-2.md` … `flights-N.md` (20 flights per page)
- the stats block (total flights, individual aircrafts, unknown airframes,
  total flight time, airlines) is recomputed from the CSV

### Step 7 — Rebuild the site

```bash
yarn build
```

- output goes to `.temp/` by default; `yarn build --dest <path>` writes
  somewhere else
- every `pages/**.md` becomes a `.php` page, gallery images are copied and
  resized (`gallery-*.jpg`, `gallery-thumb-*.jpg`, `modern-*.jpg`)
- check `.temp/pages/about-me/flights.php` and `.temp/pages/about-me/flights-N.php`

### Step 8 — Commit

Files that belong in the commit:

- `pages/about-me/flights/flights.csv`
- `pages/about-me/flights/<flightKey>/` (`info.md` + photos)
- `pages/about-me/flights/airframes/<TAIL>/` (only if the airframe is new)
- `pages/about-me/flights.md` and `pages/about-me/flights-N.md` (regenerated)

The "Flight Log" entry in `pages/about-me/menu.md` already exists — no menu
change is needed for a new flight.

---

## Gotchas

- **Forgetting `yarn flights`.** `yarn build` only renders the committed
  markdown; a new CSV row alone changes nothing on the site.
- **Strict schemas everywhere.** A changed CSV header, a missing required
  field, an unknown frontmatter key or an unknown key inside
  `operator-history` aborts the generator with exit code 1 and prints the
  offending row.
- **`-` is not a universal placeholder.** It becomes `null`, and `null` is
  rejected in `From`, `To`, `Date`, `Airline`, `Aircraft Type`,
  `Flight Duration` and `Status`.
- **Keys are assigned in CSV order, before the list is reversed.** Inserting a
  duplicate of an existing key in the middle of the CSV renames the *existing*
  later row to `_2`, and the old photo folder stops matching. Append at the
  end and keep the file chronological.
- **Stale pages are not cleaned up.** If the flight count ever shrinks,
  leftover `pages/about-me/flights-N.md` files stay on disk.
- **Leftover `debugger;`** in `processor/pages/flights.ts` (the `VH-SKR` branch
  in `loadAirframeInfo`) pauses the generator when run under an inspector.
  Remove it.
- **Every `info.md` is also a standalone page.** The site build walks the whole
  `pages/` tree, so `pages/about-me/flights/<key>/info.md` also becomes
  `.temp/pages/about-me/flights/<key>/info.php`. Unlinked, but published.
- **Airframe photos must be in the repo.** A gallery entry pointing at a
  missing file makes `yarn build` throw while copying images.
- **Total flight time is just the sum of the CSV durations.** One wrong
  duration silently changes the stat on the first page.

## Checklist

- [ ] row appended to `pages/about-me/flights/flights.csv` (20 columns, last
      line, no `-` in a non-nullable column)
- [ ] folder `pages/about-me/flights/<flightKey>/` created, name matches the key
      rule
- [ ] photos in the folder and referenced from `info.md` with a
      `/contents/pages/about-me/flights/<flightKey>/...` path
- [ ] `pages/about-me/flights/airframes/<TAIL>/info.md` added if the tail number
      is new, with an operator history that covers the flight date
- [ ] `yarn flights` ran without a validation error
- [ ] `yarn build` ran without an error
- [ ] `pages/about-me/flights*.md` regenerated and included in the commit
