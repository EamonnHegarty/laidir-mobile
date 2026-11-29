# laidir-mobile

The **Láidir** app: a local-first gym tracker. Expo / React Native (TypeScript), Android first, sideloaded preview
APK (Google Play later).

It works fully offline from SQLite on the phone. Signing in is optional: it backs up and syncs your data through the
API, and lets Claude (an optional connector) build Programs and Workouts that appear in the app. Related repos:
[laidir-api](https://github.com/EamonnHegarty/laidir-api) (owns the data contract) and
[laidir-infra](https://github.com/EamonnHegarty/laidir-infra).

```mermaid
flowchart LR
  subgraph phone[Phone]
    ui[Screens<br/>Expo Router] --> repos[Repositories<br/>src/data]
    repos --> sqlite[(SQLite<br/>v1 JSON documents)]
    sync[Sync engine<br/>src/sync] --> repos
  end
  sync -- "push / pull /v1/sync<br/>(only when signed in)" --> api[laidir-api<br/>REST /v1]
  ui -- "sign in (PKCE,<br/>system browser)" --> cognito[Cognito]
  claude[Claude] -- MCP tools --> mcp[laidir-api<br/>/mcp]
  api --> ddb[(DynamoDB)]
  mcp --> ddb
```

Words: screens say **Program** for a `RoutineFolder` and **Workout** for a `Routine` (a plan you start); a logged
session is a `Workout` entity, shown in History. Code, routes and storage keep the contract names.

## Screens

Four native tabs; Programs is the home tab. Each tab has its own stack, so an exercise page opened from a tab
returns to that tab.

```mermaid
flowchart TD
  tabs((Tabs)) --> programs[Programs<br/>resume or start, Programs and their Workouts]
  tabs --> history[History<br/>past sessions]
  tabs --> exercises[Exercises<br/>catalogue + custom]
  tabs --> profile[Profile<br/>stats, PRs]
  programs --> routine["Workout /routines/[id]"] --> edit[Edit workout /routines/edit]
  programs --> folder[Program /routines/folder]
  programs --> active[Workout in progress /active]
  routine --> active
  active --> exercise[Exercise page<br/>history, records, charts]
  history --> session["Session /history/[id]"] --> hedit[Edit session /history/edit]
  exercises --> exercise
  profile --> settings[Settings<br/>units, rest, sounds, accent,<br/>Back up & sync, Connect Claude]
```

- **Reordering:** hold an exercise's name and drag it (workout editor and during a workout); hold a Program's name
  to drag it up or down on Programs. Cards fold to their names while dragging
  ([`drag-list.tsx`](src/components/drag-list.tsx)). Hold a workout card until it lifts to drag it to a new place in
  its Program; the other cards slide into the gaps ([`sortable-grid.tsx`](src/components/sortable-grid.tsx)).
- **Rest timer:** a floating card or icon; the alert plays from a notification so it works with the screen locked.

## Stack

|                 |                                                                                   |
| --------------- | --------------------------------------------------------------------------------- |
| Expo SDK        | 58 (React Native 0.88, React 19.3), New Architecture, React Compiler              |
| Navigation      | Expo Router, native bottom tabs                                                   |
| Package manager | pnpm (`packageManager` in `package.json`)                                         |
| Checks          | Prettier, ESLint (`eslint-config-expo`), `tsc`, Jest (`jest-expo`), `expo-doctor` |
| Builds          | EAS Build (cloud): `development` dev client and `preview` APK                     |

## Data

Everything is stored on the phone in SQLite ([`src/data/`](src/data)). Each item is kept as the exact
laidir-api v1 JSON document (exercises, routine folders, routines, workouts), so sync pushes and pulls the
same documents. Tests run the data layer against real SQLite (`node:sqlite`) and validate every stored document
against the contract's JSON Schemas.

| Path                                                   | What                                                                                       |
| ------------------------------------------------------ | ------------------------------------------------------------------------------------------ |
| [`contract.json`](contract.json)                       | The laidir-api commit this app is built against                                            |
| [`contract/`](contract)                                | Synced copy of the bundled OpenAPI spec, `schemas/v1/` and the built-in exercise catalogue |
| [`src/generated/openapi.ts`](src/generated/openapi.ts) | Types generated from the spec                                                              |
| [`src/data/migrations.ts`](src/data/migrations.ts)     | Append-only SQLite migrations (`PRAGMA user_version`)                                      |

To move to a newer contract, set `ref` in `contract.json` to a laidir-api commit SHA, then run
`pnpm contract:sync` and commit the changes. CI fails if the committed files don't match the pinned ref.

Rules from the contract that the app relies on: deleted items are tombstones (`deleted_at`), never removed, so
history keeps a deleted custom exercise's name; deleting a routine folder unfiles its routines; a `folder_id` that
points at a missing or deleted folder counts as unfiled; weights are stored in kg at full precision.

## Back up & sync (optional)

Signing in is optional: without an account everything stays on the phone. Settings → **Back up & sync** opens
Cognito's sign-in page in the system browser (authorization code + PKCE, [`src/auth/`](src/auth)); tokens live in
`expo-secure-store` and the access token is refreshed through `/oauth2/token` (refresh tokens rotate). New accounts
can be created from that page (the API caps the number of accounts).

```mermaid
sequenceDiagram
  participant App as App (SQLite)
  participant API as laidir-api /v1/sync
  App->>App: local edit marks the item dirty
  loop while dirty items remain (≤ 25 per request)
    App->>API: POST /v1/sync {items}
    API-->>App: per item: applied · stale (+ server copy) · invalid
  end
  Note over App: stale → keep the newer copy (last writer wins on updated_at)
  loop until has_more is false
    App->>API: GET /v1/sync?cursor=…
    API-->>App: {items, next_cursor, has_more}
    App->>App: apply newer items, store the cursor
  end
```

| Path                                                 | What                                                                                         |
| ---------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| [`src/data/sync.ts`](src/data/sync.ts)               | Local side: account link, dirty items, applying pulled items (last writer wins), the Profile |
| [`src/data/sync-engine.ts`](src/data/sync-engine.ts) | One sync: push dirty items (≤ 25 per request), then pull pages from the stored cursor        |
| [`src/sync/`](src/sync)                              | API client, controller (when to sync, backoff) and the React provider                        |

- Sync runs at start, when the app returns to the foreground, 20 s after the last local edit, every 60 s while the
  app is open, when Programs or History comes into view (at most every 30 s), on pull to refresh, and on "Sync now".
  So changes made in Claude show up without opening Settings.
- At first sign-in the settings become the account's Profile (keys starting `local_` stay on the phone). If the
  account already has a Profile (another phone), that one wins.
- The phone's data belongs to the first account that signs in on it; another account must erase it first.
- Tests run the engine against real SQLite and an in-memory server with the API's rules
  ([`fake-server.ts`](src/data/test-support/fake-server.ts)).

## Develop

Requires Node ≥ 24.3 (see `.node-version`) and pnpm.

```bash
pnpm install
pnpm start          # dev server; open in the "Láidir (dev)" app on the phone (same Wi-Fi)
pnpm check          # format, lint, typecheck, tests, expo-doctor (what CI runs)
```

Add packages with `npx expo install <pkg>` so versions match the SDK.

## Builds and installing on the phone

Two app variants, chosen by `APP_VARIANT` in [`eas.json`](eas.json) and [`app.config.ts`](app.config.ts):

| Profile       | App          | Package                       | Use                                                                                          |
| ------------- | ------------ | ----------------------------- | -------------------------------------------------------------------------------------------- |
| `development` | Láidir (dev) | `ie.eamonnhegarty.laidir.dev` | Dev client: loads JS from `pnpm start` with hot reload. Rebuild only when native deps change |
| `preview`     | Láidir       | `ie.eamonnhegarty.laidir`     | Standalone APK for daily use (prod API), gets EAS Updates                                    |

```bash
pnpm build:dev       # npx eas-cli@27.10.0 build --platform android --profile development
pnpm build:preview   # npx eas-cli@27.10.0 build --platform android --profile preview
```

The dev client uses the URL scheme `laidir-dev` and the preview app `laidir`, so Cognito's
`laidir://auth/callback` redirect always opens the real app.

### Over-the-air updates (EAS Update)

Preview builds include `expo-updates` (channel `preview`, runtime version from the native fingerprint). A JS-only
change reaches the installed app without a new build; it downloads on the next launch and applies on the one after:

```bash
npx eas-cli@27.10.0 update --channel preview --environment preview --message "what changed"
```

Anything that changes native code (a new native module, permissions, plugins) changes the fingerprint, so it needs
a new build; updates never reach a build they aren't compatible with.

```mermaid
flowchart LR
  pr[PR] --> ci[CI: format · lint · bundle ·<br/>typecheck · test · expo-doctor] --> main[merge to main]
  main --> js{JS only?}
  js -- yes --> update[eas update<br/>channel preview] --> phone[Installed APK<br/>next launch + 1]
  js -- "no (native)" --> build[eas build<br/>profile preview] --> apk[New APK<br/>install on the phone]
```

Open the build link on the phone, download the APK and allow installs from that source. On Samsung, **Auto Blocker**
(Settings → Security and privacy) must be off to sideload. EAS keeps the signing key, so new APKs install over old ones.

## Upgrading Expo

Dependabot leaves Expo-managed packages alone. Upgrade the SDK by hand:

```bash
npx expo install expo@^<sdk> --fix
pnpm check
```
