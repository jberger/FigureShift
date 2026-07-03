# FigureShift — duplicate check before create design

**Date:** 2026-07-03
**Status:** Approved, implementation deferred (spec only)
**Requested by:** Ted Munk (TWDB administrator). Motivation: prevent accidental
self-duplicates — a user clears their `machine.twdb.yaml` and re-pushes, or tries
to "adopt" an existing TWDB entry before adoption is implemented. Also the first
step toward TWDB-first entry adoption (the fetched existing entry is adoption's
hook).

## Goal

Before FigureShift **creates a new machine** on TWDB, check the logged-in user's
**own** TWDB collection for the same machine (make + model + serial) and surface a
warning — strong if the serial matches, lighter if only make+model match — that
the user can override. Never silently create a duplicate; never hard-block.

## Scope

**In scope (v1)**

- A pre-create duplicate check against the logged-in user's **own** hunter export.
- Match on **make + model + serial** (never serial alone — serials aren't unique
  across makes).
- Two overridable warning strengths (`duplicate`, `possible`) + `ok`.
- Resolve the user's hunter id (twdb-client addition) with a settings fallback.
- Integration into single push and "push all ready".

**Out of scope (deferred — seams left)**

- **Cross-hunter checks** ("different hunter → confirm"). TWDB has no native
  global search; we can only query a given hunter's public export. v1 checks the
  user's own hunter only.
- **The "previously owned"/status nuance.** `RemoteMachine.status` is fetched but
  v1 treats any make+model+serial match as a duplicate regardless of status.
- **Adoption itself.** The matched `RemoteMachine` (`id`/`url`) is the hook a later
  adoption feature will use.

## Background: verified capabilities

- **`twdb-client`** exposes `listMyMachines(hunterId): Promise<RemoteMachine[]>`
  and `findMachine(hunterId, {manufacturer, model, serial?})` — both read a single
  hunter's **public export** (no login needed for the read). `RemoteMachine` =
  `{ id, url, manufacturer, model, serial, year, status, photoCount }`. So we can
  both detect a duplicate and link to (and later adopt) the existing entry.
- **Gap:** the client does **not** expose the logged-in user's own hunter id
  (`login()` returns `void`). This feature adds that (see below).
- **FS create path:** `push.ts` computes `const created = !state.twdbUrl` — the
  duplicate check gates exactly this create branch. A machine FS already knows is
  on TWDB (`twdbUrl` present) does an update and is never checked.
- **FS data:** `MachineDoc` has `make`, `model`, `serialNo`. FS records `"N/A"`
  for machines the user marks as having no serial.

## Hunter id resolution (twdb-client addition + fallback)

The check needs the user's hunter id. Resolution order:

1. **twdb-client (primary):** after `login()`, the client resolves the logged-in
   user's hunter id (parse it from the post-login account page) and exposes it as
   `client.myHunterId: string | null`. FS reads it after login.
   - **Assumption to validate first:** that TWDB exposes the hunter id on a
     post-login page in a stable, parseable place. If it does not, primary
     resolution returns `null` and the fallback carries the feature.
2. **Settings fallback:** FS reads an optional `hunterId` from `settings.yaml`
   (user can paste theirs).
3. **Neither available:** the duplicate check is **skipped** with a one-time,
   non-blocking notice. The app never blocks a push for lack of a hunter id.

FS stores the resolved hunter id for the session (and may persist it to
`settings.yaml` so the fallback is seeded for next time).

This is a two-repo change in the usual twdb-client-leads pattern: the shared
capability (know your own hunter id) lands in the library; FS consumes it.

## The check (pure, tri-state)

Fetch `listMyMachines(hunterId)` **once per push operation** (single push or a
whole "push all") and cache it for that operation — one HTTP read even for a batch
(politeness). Then classify each machine locally with a pure function:

```ts
type DupVerdict = 'ok' | 'possible' | 'duplicate';
interface DupResult { verdict: DupVerdict; match?: RemoteMachine; }

// input: the machine about to be created (make, model, serialNo).
// mine:  the user's own RemoteMachine[] from listMyMachines.
function classifyDuplicate(
  input: { make?: string; model?: string; serialNo?: string },
  mine: RemoteMachine[],
): DupResult;
```

Rules (all comparisons case-insensitive, trimmed; reuse twdb-client's
normalization where available):

- Let `hasSerial` = `serialNo` is non-empty and not `"N/A"` (case-insensitive).
- **`duplicate`** — `hasSerial` AND some `m` in `mine` has equal make **and** model
  **and** serial. `match` = that machine.
- **`possible`** — NOT `hasSerial` AND some `m` has equal make **and** model.
  `match` = the first such machine.
- **`ok`** — otherwise (including empty `mine`).

Never match on serial alone. `duplicate` requires all three.

## Push-flow integration

- **Single push:**
  - `duplicate` → a **strong** confirmation before creating: show the existing
    machine (make/model/serial/year, photo count, **link to its TWDB page**) and
    state plainly *"This will create a duplicate of a machine you already have on
    TWDB. Adoption isn't available yet."* Proceed only via a deliberate,
    non-default **"Create a duplicate anyway"** action.
  - `possible` → a **lighter** confirm: *"You may already have a {make} {model} —
    {link}. Create anyway?"* Proceed if confirmed.
  - `ok` → create with no prompt.
- **Push all ready:**
  - Any non-`ok` verdict → **hold** that machine (do not create) and add it to the
    result summary, labeled by strength (`duplicate` vs `possible`) with the link.
  - The user then confirms held machines individually (each goes through the
    single-push confirmation). No modals interrupt the batch.
  - `ok` machines create as today.

The check runs only on the create branch; already-linked machines update normally.

## Components (isolation & interfaces)

- **twdb-client (new):** resolve the logged-in user's hunter id post-login; expose
  `client.myHunterId`. Pure parse helper (e.g. `parseMyHunterId(dom): string |
  null`) is fixture-tested. Version bump; FS consumes it.
- **`src/main/duplicateCheck.ts` (FS, pure + wrapper):**
  - pure `classifyDuplicate(input, mine): DupResult` (unit-tested).
  - a fetch/cache wrapper `fetchMyMachines(client, hunterId)` that pulls
    `listMyMachines` once per operation and tolerates failure (returns `null` →
    check skipped).
- **`src/main/push.ts` / push-all orchestration:** call the check before the
  create branch; on non-`ok`, return a typed "held/blocked" outcome carrying the
  verdict + `match` (url) rather than creating.
- **IPC + renderer:** the push result already flows to the renderer; extend it to
  carry `{ verdict, match }` so the UI can render the strong/light confirmation and
  the "held, needs confirmation" push-all summary rows. A confirm path re-invokes
  push for that machine with an explicit `overrideDuplicate: true` flag.
- **`src/main/settings.ts`:** optional `hunterId?: string` fallback field.

## Data flow

login → resolve `myHunterId` (client) → store (session/settings).
push (single or all) → fetch `listMyMachines(hunterId)` once → for each create
candidate, `classifyDuplicate` → `ok` creates; `possible`/`duplicate` returns the
verdict + matched `RemoteMachine` → renderer shows the scaled confirmation → on
explicit override, re-push with `overrideDuplicate: true` (skips the check).

## Error handling

- Export fetch fails / network error / `myHunterId` null and no settings fallback
  → **skip the check** with a non-blocking notice; the push proceeds. The guard
  must never prevent a legitimate upload because of an infrastructure hiccup.
- Updates (already-linked machines) are never checked.
- One `listMyMachines` read per push operation (good-citizen pacing).
- `overrideDuplicate: true` bypasses the check for that specific create.

## Testing / verification

- **Pure `classifyDuplicate` unit tests:** all-three match → `duplicate`;
  make+model+serial with serial mismatch → `ok`; make+model match with no serial
  (`""` and `"N/A"`) → `possible`; case-insensitive and trimmed matching; serial
  present but make/model differ → `ok`; empty `mine` → `ok`.
- **twdb-client hunter-id parse:** fixture test of `parseMyHunterId` against a
  saved post-login page (captured once, per the good-citizen fixture rule).
- **Fetch/cache wrapper:** fetch failure → `null` (check skipped), success → the
  list; called once per operation.
- **Manual/integration:** on a real machine already on TWDB, delete its
  `machine.twdb.yaml` (so FS thinks it's new), attempt re-push, and confirm the
  strong `duplicate` confirmation appears with the correct link; confirm override
  creates; confirm "push all" holds and reports it.

## Open items for implementation time (not blockers)

- Exact post-login page + selector for the hunter id (validate the assumption; if
  unparseable, ship on the settings fallback and revisit).
- Whether to persist the resolved `hunterId` to `settings.yaml` automatically
  (convenience vs. writing a value the user didn't set) — lean yes, as a cache.
- Whether `possible` (no-serial make+model) should also require an explicit
  "anyway" action or a simple confirm — lean simple confirm; tune during review.
