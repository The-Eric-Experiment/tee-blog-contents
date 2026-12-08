import * as fs from "fs";
import * as path from "path";
import { fileURLToPath } from "url";
import {
  assignFlightKeys,
  FLIGHTS_DIR,
  getFlights,
  type FlightsJsonRow,
} from "./flights.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.join(__dirname, "../../..");

const SCAFFOLD_START = "<!-- flight-scaffold:start -->";
const SCAFFOLD_END = "<!-- flight-scaffold:end -->";

const MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

const IMAGE_EXTENSIONS = /\.(jpe?g|png|gif)$/i;

type ScaffoldOptions = {
  date: string | null;
  tail: string | null;
  flightNumber: string | null;
  all: boolean;
  list: boolean;
  noNotes: boolean;
  dryRun: boolean;
};

type FlightEntry = {
  flight: FlightsJsonRow;
  key: string;
};

const USAGE = `
Scaffold a flight in the flight log from the row in flights.csv.

Creates the flight folder and a notes file (info.md) filled in from the CSV
row, with a gallery block listing the photos that are in the folder.

Usage:
  yarn flights:scaffold [options]

Options:
  --date <YYYY-MM-DD>   flight date of the flight to scaffold
  --tail <TAIL>         tail number of the flight to scaffold
  --flight <NUMBER>     flight number of the flight to scaffold
  --all                 scaffold every flight in the CSV, including the ones that
                        already have a folder
  --list                list every flight with its key and folder state, write nothing
  --no-notes            only create the folder, skip info.md
  --dry-run             print what would happen, write nothing

Without a filter every flight that does not have a folder (or notes) yet is
scaffolded.
Existing notes are never overwritten, only the generated gallery block is
refreshed.
`;

function parseOptions(argv: string[]): ScaffoldOptions {
  const options: ScaffoldOptions = {
    date: null,
    tail: null,
    flightNumber: null,
    all: false,
    list: false,
    noNotes: false,
    dryRun: false,
  };

  for (let index = 0; index < argv.length; index++) {
    const argument = argv[index];
    const separatorIndex = argument.indexOf("=");
    const flag =
      separatorIndex === -1 ? argument : argument.slice(0, separatorIndex);
    const inlineValue =
      separatorIndex === -1 ? undefined : argument.slice(separatorIndex + 1);

    const takeValue = (): string => {
      if (inlineValue !== undefined) return inlineValue;
      index += 1;
      const nextArgument = argv[index];
      if (nextArgument === undefined) {
        throw new Error(`Missing value for ${flag}`);
      }
      return nextArgument;
    };

    switch (flag) {
      case "--date":
        options.date = takeValue();
        break;
      case "--tail":
        options.tail = takeValue();
        break;
      case "--flight":
        options.flightNumber = takeValue();
        break;
      case "--all":
        options.all = true;
        break;
      case "--list":
        options.list = true;
        break;
      case "--no-notes":
        options.noNotes = true;
        break;
      case "--dry-run":
        options.dryRun = true;
        break;
      default:
        throw new Error(`Unknown option: ${argument}`);
    }
  }

  return options;
}

function describeFlight(flight: FlightsJsonRow): string {
  const flightNumber = flight.flightNumber ?? "-";
  const tailNumber = flight.tailNumber ?? "-";
  return `${flight.date} | ${flight.from} -> ${flight.to} | ${flightNumber} | ${tailNumber}`;
}

function formatDisplayDate(date: string): string {
  const match = date.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return date;

  const [, year, month, day] = match;
  const monthName = MONTHS[Number(month) - 1];
  if (!monthName) return date;

  return `${day} ${monthName} ${year}`;
}

function relativePath(target: string): string {
  return path.relative(REPO_ROOT, target);
}

function flightFolderPath(key: string): string {
  return path.join(FLIGHTS_DIR, key);
}

function folderExists(key: string): boolean {
  return fs.existsSync(flightFolderPath(key));
}

function notesExist(key: string): boolean {
  return fs.existsSync(path.join(flightFolderPath(key), "info.md"));
}

function isScaffolded(entry: FlightEntry): boolean {
  return folderExists(entry.key) && notesExist(entry.key);
}

function listPhotos(folderPath: string): string[] {
  if (!fs.existsSync(folderPath)) {
    return [];
  }

  return fs
    .readdirSync(folderPath)
    .filter((fileName) => IMAGE_EXTENSIONS.test(fileName))
    .filter((fileName) => !fileName.startsWith("."))
    .sort((first, second) =>
      first.localeCompare(second, undefined, { numeric: true }),
    );
}

function buildGalleryBlock(entry: FlightEntry, photoNames: string[]): string {
  const flightNumber = entry.flight.flightNumber ?? entry.key;
  const title = `(${flightNumber}, ${formatDisplayDate(entry.flight.date)}) ${entry.flight.from} to ${entry.flight.to}`;

  if (photoNames.length === 0) {
    return [
      SCAFFOLD_START,
      `<!-- No photos in this folder yet. Put images next to this file and run the scaffold again. -->`,
      SCAFFOLD_END,
    ].join("\n");
  }

  return [
    SCAFFOLD_START,
    "[gallery]",
    "",
    `title: ${title}`,
    "",
    ...photoNames.map(
      (photoName) =>
        `- [](/contents/pages/about-me/flights/${entry.key}/${photoName})`,
    ),
    "",
    "[/gallery]",
    SCAFFOLD_END,
  ].join("\n");
}

function buildInfoFile(entry: FlightEntry, photoNames: string[]): string {
  const flight = entry.flight;
  const summary = [
    flight.date,
    `${flight.from} -> ${flight.to}`,
    flight.flightNumber ?? "-",
    flight.tailNumber ?? "-",
    flight.airline,
    flight.aircraftType,
  ].join(" | ");

  return [
    `<!-- ${summary} -->`,
    `<!-- Notes for this flight go here. See README.md, "How to add a flight". -->`,
    "",
    buildGalleryBlock(entry, photoNames),
    "",
  ].join("\n");
}

function refreshGalleryBlock(
  existingContent: string,
  entry: FlightEntry,
  photoNames: string[],
): string | null {
  const startIndex = existingContent.indexOf(SCAFFOLD_START);
  const endIndex = existingContent.indexOf(SCAFFOLD_END);

  if (startIndex === -1 || endIndex === -1 || endIndex < startIndex) {
    return null;
  }

  const before = existingContent.slice(0, startIndex);
  const after = existingContent.slice(endIndex + SCAFFOLD_END.length);
  const block = buildGalleryBlock(entry, photoNames);

  return `${before}${block}${after}`;
}

function scaffoldEntry(entry: FlightEntry, options: ScaffoldOptions): void {
  const folderPath = flightFolderPath(entry.key);
  const infoPath = path.join(folderPath, "info.md");

  console.log(`  key:    ${entry.key}`);
  console.log(`  flight: ${describeFlight(entry.flight)}`);

  if (folderExists(entry.key)) {
    console.log(`  folder: ${relativePath(folderPath)} (already exists)`);
  } else if (options.dryRun) {
    console.log(`  folder: ${relativePath(folderPath)} (would be created)`);
  } else {
    fs.mkdirSync(folderPath, { recursive: true });
    console.log(`  folder: ${relativePath(folderPath)} (created)`);
  }

  if (options.noNotes) {
    return;
  }

  const photoNames = listPhotos(folderPath);
  const photoSummary = photoNames.length
    ? `${photoNames.length} photo(s)`
    : "no photos yet";

  if (fs.existsSync(infoPath)) {
    const existingContent = fs.readFileSync(infoPath, "utf-8");
    const refreshedContent = refreshGalleryBlock(
      existingContent,
      entry,
      photoNames,
    );

    if (refreshedContent === null) {
      console.log(
        `  notes:  ${relativePath(infoPath)} (left alone, no scaffold block in it)`,
      );
    } else if (refreshedContent === existingContent) {
      console.log(
        `  notes:  ${relativePath(infoPath)} (unchanged, ${photoSummary})`,
      );
    } else if (options.dryRun) {
      console.log(
        `  notes:  ${relativePath(infoPath)} (gallery would be refreshed, ${photoSummary})`,
      );
    } else {
      fs.writeFileSync(infoPath, refreshedContent);
      console.log(
        `  notes:  ${relativePath(infoPath)} (gallery refreshed, ${photoSummary})`,
      );
    }

    const finalContent = refreshedContent ?? existingContent;
    const missing = photoNames.filter(
      (photoName) => !finalContent.includes(photoName),
    );

    if (missing.length > 0) {
      console.log(
        `  photos not referenced in the notes: ${missing.join(", ")}`,
      );
    }

    return;
  }

  if (options.dryRun) {
    console.log(
      `  notes:  ${relativePath(infoPath)} (would be created, ${photoSummary})`,
    );
    return;
  }

  fs.writeFileSync(infoPath, buildInfoFile(entry, photoNames));
  console.log(
    `  notes:  ${relativePath(infoPath)} (created from the CSV row, ${photoSummary})`,
  );
}

async function main(): Promise<void> {
  const argv = process.argv.slice(2);

  if (argv.includes("--help") || argv.includes("-h")) {
    console.log(USAGE);
    return;
  }

  const options = parseOptions(argv);

  const flights = await getFlights();
  const keys = assignFlightKeys(flights);
  const entries: FlightEntry[] = flights.map((flight, index) => ({
    flight,
    key: keys[index],
  }));

  if (options.list) {
    const missing = entries.filter((entry) => !isScaffolded(entry)).length;
    console.log(
      `Flight keys (${entries.length} flights, ${missing} without a folder or notes):\n`,
    );
    for (const entry of entries) {
      const hasFolder = folderExists(entry.key);
      const hasNotes = notesExist(entry.key);
      const state = hasFolder
        ? `has folder${hasNotes ? ", has notes" : ", no notes"}`
        : "no folder";
      console.log(`  ${entry.key}  [${state}]`);
      console.log(`      ${describeFlight(entry.flight)}`);
    }
    return;
  }

  const hasFilter =
    options.date || options.tail || options.flightNumber;

  let selected: FlightEntry[] = entries;

  if (options.all) {
    selected = entries;
  } else if (hasFilter) {
    selected = entries.filter(({ flight }) => {
      if (options.date && flight.date !== options.date) return false;
      if (options.tail && flight.tailNumber !== options.tail) return false;
      if (options.flightNumber && flight.flightNumber !== options.flightNumber) {
        return false;
      }
      return true;
    });
  } else {
    selected = entries.filter((entry) => !isScaffolded(entry));
  }

  if (selected.length === 0) {
    if (hasFilter) {
      console.error("No flight in flights.csv matched the given filter.");
    } else {
      console.log("Every flight already has a folder and notes.");
    }
    return;
  }

  const header =
    selected.length === 1 ? "Scaffolding flight:" : `Scaffolding ${selected.length} flights:`;
  console.log(options.dryRun ? `Dry run, nothing written:\n${header}\n` : `${header}\n`);

  for (const entry of selected) {
    scaffoldEntry(entry, options);
    console.log("");
  }

  const skipped = entries.length - selected.length;
  console.log(
    `${selected.length} flight(s) scaffolded, ${skipped} skipped (already have a folder and notes).`,
  );

  if (!options.dryRun && !options.noNotes) {
    console.log(
      "Next: write the notes in the info.md files, drop photos next to them, run the scaffold again to refresh the galleries.",
    );
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
