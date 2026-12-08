# Migration: Sequelize + sqlite3 → `node:sqlite`

## Objective

Remove `sequelize`, `sqlite3`, and `@types/sequelize` from `tee-blog-contents` and
replace them with Node's built-in `node:sqlite` module.

## Why

The `sqlite3` npm package ships prebuilt native binaries linked against glibc 2.38+.
The self-hosted GitHub Actions runner has an older glibc, so
`node_modules/sqlite3/build/Release/node_sqlite3.node` fails to `dlopen` with
`ERR_DLOPEN_FAILED`. `node:sqlite` is compiled into the Node binary itself — no
native module, no download, no glibc floor.

Runtime is Node 25.9.0, where `node:sqlite` requires no flag (the
`--experimental-sqlite` flag was removed in v22.13.0). It is Stability 1.2
(release candidate).

## Constraints

- **Do not change observable build output.** The generated site artifacts must be
  byte-identical (or trivially diff-explainable) before and after.
- **Do not add a replacement ORM or query builder.** No Drizzle, Kysely, Prisma,
  `better-sqlite3`, or `node-sqlite3-wasm`. The whole point is removing the native
  dependency; adding a different native one defeats it.
- **Do not touch** `sharp`, `@napi-rs/canvas`, or `puppeteer`. They have their own
  native-binary concerns and are explicitly out of scope.
- The project is ESM (`"type": "module"`) and TypeScript executed directly by Node
  (no build step — see the `scripts` block). Keep `.ts` extensions in relative
  import specifiers, as the existing code does.
- Preserve the existing public shape of `processor/db.ts` where practical, so call
  sites change as little as possible.

## Current state

`processor/db.ts` exports a default `setup(location: string)` that constructs a
Sequelize instance over `path.join(location, "tee-index.sqlite")` and returns:

```ts
{ Tag, Category, Post, PostCategories, PostTags, connect() }
```

Schema as currently defined (all `timestamps: false`):

| Model            | Columns                                                          |
| ---------------- | ---------------------------------------------------------------- |
| `Post`           | `id` TEXT PK, `title` TEXT NOT NULL, `date` DATEONLY NOT NULL, `image` TEXT NULL, `slug` TEXT NOT NULL, `description` TEXT NOT NULL |
| `Tag`            | `id` TEXT PK, `name` TEXT NOT NULL                                |
| `Category`       | `id` TEXT PK, `name` TEXT NOT NULL                                |
| `PostCategories` | `post_id` TEXT, `category_id` TEXT — composite PK                 |
| `PostTags`       | `post_id` TEXT, `tag_id` TEXT — composite PK                      |

Associations (all `belongsToMany`):

- `Tag` ↔ `Post` through `PostTags` (aliases `tags` / `tag_posts`)
- `Category` ↔ `Post` through `PostCategories` (aliases `categories` / `cat_posts`)

Known consumer: `creator/creator.ts` uses only `connect()` and
`Category.findAll()`, reading names via `o.getDataValue("name")`.

Unknown consumers — **you must inventory these before writing code**:
`processor/index.ts`, `processor/menu.ts`, `processor/pages/flights.ts`, and
anything else under `processor/`.

---

## Step 0 — Inventory (do this first, do not skip)

```bash
grep -rn "sequelize\|Sequelize" --include="*.ts" . | grep -v node_modules
grep -rn "from \"../processor/db.ts\"\|from \"./db.ts\"" --include="*.ts" . | grep -v node_modules
grep -rn "getDataValue\|findAll\|findOne\|findByPk\|bulkCreate\|upsert\|\.create(\|\.destroy(\|include:\|Op\." --include="*.ts" . | grep -v node_modules
```

Write the results into a scratch file `MIGRATION-NOTES.md` at the repo root listing
every call site and the Sequelize API it uses. You will work through that list and
tick items off. **Do not begin rewriting until the inventory is complete** — the
schema above is known, but the query surface is not, and guessing it will produce a
half-migrated repo.

If the inventory turns up Sequelize features with no clean SQL equivalent
(hooks, scopes, polymorphic associations, `paranoid`, transactions spanning
multiple modules), stop and report rather than improvising.

---

## Step 1 — Rewrite `processor/db.ts`

Replace the file entirely. Target shape:

```ts
import * as path from "path";
import { DatabaseSync } from "node:sqlite";

export type Post = {
  id: string;
  title: string;
  date: string; // 'YYYY-MM-DD'
  image: string | null;
  slug: string;
  description: string;
};

export type Tag = { id: string; name: string };
export type Category = { id: string; name: string };

const SCHEMA = `
CREATE TABLE IF NOT EXISTS posts (
  id          TEXT NOT NULL PRIMARY KEY,
  title       TEXT NOT NULL,
  date        TEXT NOT NULL,
  image       TEXT,
  slug        TEXT NOT NULL,
  description TEXT NOT NULL
) STRICT;

CREATE TABLE IF NOT EXISTS tags (
  id   TEXT NOT NULL PRIMARY KEY,
  name TEXT NOT NULL
) STRICT;

CREATE TABLE IF NOT EXISTS categories (
  id   TEXT NOT NULL PRIMARY KEY,
  name TEXT NOT NULL
) STRICT;

CREATE TABLE IF NOT EXISTS post_tags (
  post_id TEXT NOT NULL,
  tag_id  TEXT NOT NULL,
  PRIMARY KEY (post_id, tag_id)
) STRICT;

CREATE TABLE IF NOT EXISTS post_categories (
  post_id     TEXT NOT NULL,
  category_id TEXT NOT NULL,
  PRIMARY KEY (post_id, category_id)
) STRICT;

CREATE INDEX IF NOT EXISTS idx_post_tags_tag ON post_tags(tag_id);
CREATE INDEX IF NOT EXISTS idx_post_categories_cat ON post_categories(category_id);
`;

export default function setup(location: string) {
  const db = new DatabaseSync(path.join(location, "tee-index.sqlite"));

  db.exec("PRAGMA journal_mode = WAL");
  db.exec("PRAGMA foreign_keys = ON");
  db.exec(SCHEMA);

  const stmts = {
    allCategories: db.prepare("SELECT id, name FROM categories ORDER BY name"),
    upsertPost: db.prepare(`
      INSERT INTO posts (id, title, date, image, slug, description)
      VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        title = excluded.title, date = excluded.date, image = excluded.image,
        slug = excluded.slug, description = excluded.description
    `),
    // ...one prepared statement per query the inventory found
  };

  function transaction<T>(fn: () => T): T {
    db.exec("BEGIN");
    try {
      const result = fn();
      db.exec("COMMIT");
      return result;
    } catch (err) {
      db.exec("ROLLBACK");
      throw err;
    }
  }

  return {
    Category: {
      findAll: (): Category[] => stmts.allCategories.all() as Category[],
      // ...
    },
    // Post, Tag, PostCategories, PostTags — same key names as before
    transaction,
    async connect() {
      // kept async for call-site compatibility; nothing to await
    },
    close() {
      db.close();
    },
  };
}
```

Notes on this shape:

- Keep the returned object's top-level keys (`Post`, `Tag`, `Category`,
  `PostCategories`, `PostTags`, `connect`) so existing imports keep working.
- Keep `connect()` `async` even though it now does nothing — `creator.ts` does
  `await connect()` and there is no reason to churn that.
- Prepare every statement once at setup, not per call.
- `STRICT` tables are recommended but optional; drop the keyword if any column
  turns out to receive mixed types in practice.

---

## Step 2 — API mapping

| Sequelize | `node:sqlite` |
| --- | --- |
| `Model.findAll()` | `stmt.all()` |
| `Model.findAll({ where: { x } })` | `db.prepare("... WHERE x = ?").all(x)` |
| `Model.findOne(...)` / `findByPk(id)` | `stmt.get(id)` — returns `undefined` if no row |
| `Model.create(obj)` | `stmt.run(...values)` |
| `Model.bulkCreate(arr)` | `transaction(() => { for (const r of arr) stmt.run(...); })` |
| `Model.upsert(obj)` | `INSERT ... ON CONFLICT(pk) DO UPDATE SET col = excluded.col` |
| `Model.destroy({ where })` | `db.prepare("DELETE FROM t WHERE ...").run(...)` |
| `include: [{ model: X, as: "tags" }]` | explicit `JOIN` through the join table |
| `sequelize.sync()` | the `CREATE TABLE IF NOT EXISTS` block |
| `row.getDataValue("name")` | `row.name` |
| `Op.in: [a, b, c]` | `WHERE id IN (${arr.map(() => "?").join(",")})` with spread args |
| `order: [["date", "DESC"]]` | `ORDER BY date DESC` |

Eager-loading replacement pattern — for "posts with their tags", prefer one query
plus a grouping pass over N+1 queries:

```ts
const rows = db.prepare(`
  SELECT p.*, t.id AS tag_id, t.name AS tag_name
  FROM posts p
  LEFT JOIN post_tags pt ON pt.post_id = p.id
  LEFT JOIN tags t ON t.id = pt.tag_id
  ORDER BY p.date DESC
`).all();
// group rows by p.id, collecting non-null tag_id/tag_name into an array
```

---

## Step 3 — Update call sites

Work the `MIGRATION-NOTES.md` list. The common mechanical changes:

- `o.getDataValue("name")` → `o.name`
- `await Model.findAll()` → `Model.findAll()` (now synchronous). Leaving a stray
  `await` on a non-promise is harmless but remove them for clarity.
- Sequelize model instances were objects with methods; results are now plain
  objects. Anything calling `.save()`, `.update()`, `.toJSON()`, or `.reload()` on
  a row needs rewriting to an explicit statement.

---

## Step 4 — Remove the dependencies

```bash
yarn remove sequelize sqlite3 @types/sequelize
```

Then confirm nothing pulls them back:

```bash
yarn why sqlite3   # expect: no matches
yarn why sequelize # expect: no matches
```

Commit the updated `yarn.lock`.

If `.github/workflows/*.yml` gained a `npm_config_build_from_source` env var or a
build-tools install step as a workaround, remove it — it is no longer needed.
Leave the `Enable Corepack` step alone; that is a separate fix.

---

## Step 5 — Verify

1. `yarn typecheck` — must pass clean. This is the main safety net; TypeScript will
   surface most missed call sites.
2. Delete `.temp/` so the database is rebuilt from scratch, then `yarn build`.
3. Compare build output against a pre-migration run:
   ```bash
   git stash && yarn build --dest /tmp/before && git stash pop
   yarn build --dest /tmp/after
   diff -r /tmp/before /tmp/after
   ```
   Investigate every difference. Date formatting and ordering are the likely
   sources of drift.
4. `yarn menu`, `yarn np`, and `yarn flights` should each still start without
   throwing. `yarn np` requires network and an API key, so a smoke test to the
   first prompt is sufficient.
5. Push and confirm the self-hosted runner goes green.

---

## Gotchas

- **Parameter binding types.** `node:sqlite` binds `null`, numbers, bigints,
  strings, and `Uint8Array`. Passing `undefined` or a `boolean` will throw —
  coalesce to `null` and convert booleans to `0`/`1` at the call site. If any code
  passes a `Date` object where Sequelize's `DATEONLY` used to coerce it, format it
  to `'YYYY-MM-DD'` explicitly first.
- **`DATEONLY` semantics.** Sequelize returned these as `YYYY-MM-DD` strings.
  Store and return the same string format so downstream template code and sorting
  are unaffected. The project uses both `moment-timezone` and `luxon`; match
  whichever the surrounding code already uses rather than introducing the other.
- **Errors throw, they don't callback.** Anywhere the old code inspected an `err`
  argument, use `try`/`catch`.
- **No `db.each()`.** Use `.all()` and iterate, or `.iterate()` for large results.
- **Stale database file.** `.temp/tee-index.sqlite` from a Sequelize run may have a
  schema Sequelize created (e.g. differing column affinities). Always delete
  `.temp/` when testing, and consider having the build delete the file at startup
  since it is a disposable index.
- **Writes must be batched.** Sequelize wrapped `bulkCreate` in a transaction
  implicitly. Without a transaction, a per-row `INSERT` loop will be dramatically
  slower because each statement gets its own fsync. Use the `transaction()` helper.

## Acceptance criteria

- `sequelize`, `sqlite3`, and `@types/sequelize` absent from `package.json` and
  `yarn.lock`.
- No `node_modules/**/*.node` file is required at build time by this migration's
  code path.
- `yarn typecheck` passes.
- `yarn build` output diffs clean against a pre-migration run.
- CI passes on the self-hosted runner.
- `MIGRATION-NOTES.md` deleted before the final commit.