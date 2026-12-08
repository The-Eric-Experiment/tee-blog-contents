# tee-blog-contents

Content and build scripts for the-eric-experiment.com.

- `posts/` — blog posts (one folder per post, `post.md` inside)
- `pages/` — standalone pages (markdown)
- `public/` — images, gifs, icons served as-is
- `processor/` — the build script that turns the content into `.php` output
- `creator/` — post creator helper
- `site-news.yaml`, `main-menu.json` — site news ticker and main menu

## Commands

```bash
yarn install        # install dependencies
yarn build          # build the whole site into .temp/ (--dest <path> to change the target)
yarn flights        # regenerate the flight log pages (see below)
yarn flights:scaffold  # create the folder for a flight (see below)
yarn menu           # regenerate the main menu
yarn np             # post creator
```

## The flight log

`pages/about-me/flights/` holds the personal flight log. It is made of three
kinds of files:

| File                                              | What it is                                    |
| ------------------------------------------------- | --------------------------------------------- |
| `flights.csv`                                     | one row per flight — the main data             |
| `<flightKey>/info.md`                             | your notes + photos for one specific flight     |
| `airframes/<TAIL>/info.md`                        | the aircraft's history (type, operator, notes)  |

`yarn flights` reads all of that and writes the pages you see on the site:
`pages/about-me/flights.md` (the 10 most recent flights) and
`pages/about-me/flights-2.md`, `flights-3.md`, … (20 flights per page after
that). Newest flight first. The numbers in the "Some Stats" box at the top
(total flights, aircrafts seen, total flight time, airlines) are calculated
from `flights.csv` — you never edit them by hand.

---

# How to add a flight

## Step 1 — Get the details

Collect the details of the flight. Usually from the boarding pass or the
booking email, plus:

- **Flightradar24** / **FlightAware** flight history for the times, gates and
  delays.
- **Planespotters.net** for the tail number (the registration of the plane,
  e.g. `VH-VFP`) and the aircraft history.
- The airline website for the scheduled times and duration.

You need one row of 20 values:

`From`, `To`, `Date`, `Airline`, `Flight Number`, `Tail Number`,
`Aircraft Type`, `Scheduled Departure`, `Actual Departure`,
`Scheduled Arrival`, `Actual Arrival`, `Departure Delay`, `Arrival Delay`,
`Flight Duration`, `Terminal From`, `Gate From`, `Terminal To`, `Gate To`,
`Baggage`, `Status`

## Step 2 — Add a row to `flights.csv`

Open `pages/about-me/flights/flights.csv` and **append one line at the end of
the file**. The file is ordered oldest flight first, so new flights go last.

Rules:

- Keep the header row exactly as it is — same 20 columns, same order.
- Every field needs a value. Use `-` when you don't know it.
- Do **not** use `-` for `From`, `To`, `Date`, `Airline`, `Aircraft Type`,
  `Flight Duration` or `Status` — those must have a real value.
- Date: `2026-01-15`
- `From` / `To`: `City (IATA)` — e.g. `Sydney (SYD)`. The code in brackets is
  what names the folder in step 3.
- Times: write them as they appear on the ticket — `6:15 PM`, `6:15PM AEST`,
  `09:45`, `10:15PM UTC+08:00` all work.
- Duration: `1h 46m`, `56m`, `2h` (this is what gets added up for the total
  flight time stat).
- `Status`: `Arrived`, `Unknown`, `Jumped`, … anything readable.
- If a value contains a comma, wrap it in quotes: `...,Skydive Australia,-,"VH-SKR",...`

Example:

```csv
Sydney (SYD),Queenstown (ZQN),2026-01-15,Jetstar Airways,JQ221,VH-VFP,Airbus A320 (sharklets),6:15 AM AEST,6:08 AM AEST,11:10 AM NZST,10:48 AM NZST,On time,On time,2h 40m,1,51,-,-,-,Arrived
```

## Step 3 — Create the flight folder

Let the script do it — it reads the row you just added out of `flights.csv` and
uses the same rules as the site generator:

```bash
yarn flights:scaffold                      # every flight that has no folder (or notes) yet
yarn flights:scaffold --date 2026-01-15    # a specific flight
yarn flights:scaffold --tail VH-VFP        # by tail number
yarn flights:scaffold --flight JQ221       # by flight number
yarn flights:scaffold --all                # every flight in the CSV, including the ones that already have a folder
yarn flights:scaffold --list               # show every flight key, write nothing
yarn flights:scaffold --no-notes           # only create the folder, skip info.md
yarn flights:scaffold --dry-run            # print what it would do, write nothing
```

It creates the folder **and** an `info.md` filled in from the CSV row, with a
gallery block listing the photos that are already in the folder:

```
Scaffolding 61 flights:

  key:    2026-01-15_SYD_ZQN_JQ221
  flight: 2026-01-15 | Sydney (SYD) -> Queenstown (ZQN) | JQ221 | VH-VFP
  folder: pages/about-me/flights/2026-01-15_SYD_ZQN_JQ221 (created)
  notes:  pages/about-me/flights/2026-01-15_SYD_ZQN_JQ221/info.md (created from the CSV row, no photos yet)

61 flight(s) scaffolded, 21 skipped (already have a folder and notes).
```

Your notes are never overwritten. Only the generated gallery block (the part
between the `flight-scaffold` comment markers) is refreshed, so you can drop
photos in the folder and run the script again to pick them up.

Prefer to do it by hand? The name is built from the row you added:

```
date_from-to_flightnumber
```

- date — exactly as in the CSV (`2026-01-15`)
- from / to — the codes in brackets, uppercase (`SYD`, `ZQN`). If a place has no
  code, use the place name with everything except letters and numbers removed,
  uppercase, shortened to 6 characters.
- flightnumber — the flight number without spaces (`JQ221`). If the flight has
  no number, write `FL`.

If two rows would end up with the same name, the second one gets `_2` added
(`2026-01-15_SYD_ZQN_JQ221_2`).

## Step 4 — Add photos and notes

Drop the photos into the flight folder:

```
pages/about-me/flights/2026-01-15_SYD_ZQN_JQ221/image1.jpg
pages/about-me/flights/2026-01-15_SYD_ZQN_JQ221/image2.jpg
```

Then open the `info.md` the scaffold created and write what you want to say
about the flight **above** the gallery block:

```markdown
Baby's first international trip!!

<!-- flight-scaffold:start -->
[gallery]

title: (JQ221, 15 Jan 2026) Sydney (SYD) to Queenstown (ZQN)

- [](/contents/pages/about-me/flights/2026-01-15_SYD_ZQN_JQ221/image1.jpg)
- [](/contents/pages/about-me/flights/2026-01-15_SYD_ZQN_JQ221/image2.jpg)

[/gallery]
<!-- flight-scaffold:end -->
```

- Write your notes **above** the `flight-scaffold` markers — the script never
  touches that part.
- Run `yarn flights:scaffold` again after adding photos: it refreshes the
  gallery block with the files in the folder and leaves your notes alone.
- The photo path starts with `/contents/` and follows the flight folder — that
  is how the site finds the file.
- The gallery and the notes are both optional. A flight with neither still
  appears in the log.

## Step 5 — Add the aircraft (only if you have a new tail number)

If you have flown a plane that is not in `airframes/` yet, add it:

```
pages/about-me/flights/airframes/VH-VFP/info.md
```

```markdown
---
data-from: www.planespotters.net
aircraft-type: Airbus A320-251NX
age: 3.1 Years
production-site: Hamburg (XFW)
airframe-status: Active
operator-history:
  - reg: VH-VFP
    aircraft-type: Airbus A320-251NX
    airline: Jetstar Airways
    delivered: 21 Dec 2022
    config: Y232
    engines: 2x CFMI LEAP-1A32
    hex-code: 7C47A4
    remarks:
      - "Ferried XFW-BLR-PER-MEL 23-25 Dec 2022 on delivery"
---

[gallery]

title: (VH-VFP) Airbus A320-251NX

- [](/contents/pages/about-me/flights/airframes/VH-VFP/VH-VFP-30-Jun-2023.jpg)

[/gallery]
```

- `operator-history` lists every airline that operated the plane. The entry
  used for a flight is the newest one that was delivered **before** the flight
  date, so keep the list in order and don't leave out older operators.
- Only `airline` and `delivered` are required in each entry. Everything else is
  optional, and unknown keys are rejected.
- Photos of the plane go into the same folder and are listed in the gallery
  block.

**Shortcut:** open the aircraft page on planespotters.net, paste the contents
of `processor/tools/extract-aircraft-info-browser.js` into the browser console
and press enter. It copies a ready-made `info.md` to the clipboard — paste it
into a file named `airframes/<TAIL>/info.md` and add the photos.

## Step 6 — Regenerate the flight log

```bash
yarn flights
```

It reads `flights.csv`, merges in the notes and aircraft details, and rewrites
the flight log pages. It prints something like:

```
Loaded 79 flights from CSV
Built 79 enriched flights
Generated 5 flight pages
```

If something is wrong with your row or your `info.md`, it prints the offending
data and stops without writing anything.

## Step 7 — Build the site

```bash
yarn build
```

The site is written to `.temp/` (or wherever `--dest` points). Check
`.temp/pages/about-me/flights.php` and `.temp/pages/about-me/flights-2.php` in
a browser to see the result.

## Step 8 — Commit

Commit these together:

- `pages/about-me/flights/flights.csv`
- `pages/about-me/flights/2026-01-15_SYD_ZQN_JQ221/` (notes + photos)
- `pages/about-me/flights/airframes/VH-VFP/` (only if the aircraft is new)
- `pages/about-me/flights.md` and `pages/about-me/flights-N.md` (the pages
  `yarn flights` regenerated)

The regenerated pages have to be committed — the build on the server only
renders what is in the repository, it does not run `yarn flights` itself.

---

## Troubleshooting

| Problem                                              | Fix                                                                 |
| ---------------------------------------------------- | --------------------------------------------------------------------- |
| New flight missing from the site                     | Run `yarn flights`, then `yarn build`, and commit the regenerated pages |
| `yarn flights` stops with an error                   | It prints the offending row — usually a missing column, a `-` in a field that must have a value, or a typo in a frontmatter key |
| Photos do not show                                   | Check the path starts with `/contents/pages/about-me/flights/...` and that the file is actually in that folder |
| Aircraft type or airline looks wrong                 | The `operator-history` entry doesn't cover the flight date — add the missing operator, or check the `delivered` date |
| Aircraft details missing entirely                    | No `airframes/<TAIL>/info.md` for that tail number — create it in step 5 |
| Flight appears in the wrong order                    | Rows are shown newest first — the row must be the last one in `flights.csv` |

More detail (every column, every frontmatter field, how the flight folders
get named, known quirks) in [add-flight.md](add-flight.md).
