# Phase 9 — iOS client

> **Status: living design** — no step in this phase has started.

**Purpose.** This phase adds the native SwiftUI client (D13): a second client of the
same view API as the web desk, with tabs Now, Approvals, Positions, Alerts and More
(`02-architecture.md` §9.6). Its key property is that it signs with a Secure Enclave
P-256 key and renders and hashes the canonical bytes of what it signs on the phone
itself, so a compromised DESK cannot show one object and get a signature on another
for approvals made there (§14, D48). It also gives the owner native push (APNs) with
an Alerts inbox, HALT in one tap, and FLATTEN with its second confirmation. It sits
after Phase 8 because it re-bases against API v1 (8a), the verifier (4h), sessions and
device management (8g) and the command table (8f). It is off the critical path to live
(D48): live stage 1 needs the web desk and passkey signing, not the phone.

**Ends when.** The lost-phone drill of 9H-review passes and 9H-evidence records one
week of approvals signed from the phone on IBKR paper.

**Depends on.** 8a and 4h (what 9R re-bases against); 8b1 (the Swift colour asset)
before 9a; 8g before 9a2; 8d (the page projections) before 9b; 8f before 9c; 7c and 7f
(the APNs key in `notifier`, the `alert_outbox`) before 9d, and 7f before 9a2, whose
migration adds columns to `alert_outbox`. Built while the soak runs. OA-9 before 9a.

**On the critical path?** Built while the soak runs (tag in-soak). It gates nothing:
Step 13a does not require Phase 9 (D48; README, gate 8).

## Before you start

- **Open decisions.**

| OD | Question | Default | Blocks |
| --- | --- | --- | --- |
| OD-34 | iOS distribution | (a) Apple Developer Program, internal TestFlight; a GitHub-hosted macOS runner uploads on every merge that touches `ios/` and at least every 30 days; the App Store Connect key in GitHub secrets, never on the trading Mac; build date shown, warning from day 60, alert 14 days before the 90-day expiry (UI-23); ad hoc distribution with a one-year profile is the fallback | **9a.** The register says the default may not ship: 9a waits for the owner's answer. If the answer is (b), free provisioning, 9d cannot ship (no push, UI-23) |
| OD-36 | Shared types between the API and Swift | (a) OpenAPI from the Zod schemas, Swift client generated from it | none: default ships (built in 1h; 9a consumes it) |
| OD-08 | How long approvals and tickets live | ApprovalRequest expires at min(issue + 10 min, end of the entry window); ticket 120 s after a valid signature | none: default ships (9c renders the countdown; GATE enforces it) |
| OD-63 | Widening hold | 10 minutes, a policy key in the signed Mandate; PUSH to every enrolled device at the start; one-tap cancel from any session | none: default ships (9a2 enrolment, 9c promotions and Mandate signing, 9d hold notices) |
| OD-07 | Where HALT lives | database row read on every send, plus the sentinel file written by `granivan halt` | none: default ships (9c and the 9H-review drills name the sentinel as the fallback) |
| OD-11 | Weekly IBKR login | owner taps; "IBKR login n of m done" shown on the desk and in the iOS app | none: default ships (9b shows the count) |

- **Owner actions.**

| OA | Action | Needed by |
| --- | --- | --- |
| OA-9 | Enrol in the Apple Developer Program (push, Time Sensitive, App Attest and TestFlight need it, UI-17, UI-23) | 9a (TestFlight CI), 9a2 (App Attest, optional), 9d (push). The register says Step 7a1; Phase 9 cannot start without it |
| OA-16 | Harden the Apple ID; enrol a second signing device | 9a2 (the phone is enrolled beside at least one other credential), 9H-review (the lost-phone drill revokes from the second device). The register says Step 4h |

- **Facts this phase rests on.**

| Fact | What it binds here |
| --- | --- |
| UI-14 | Swift Charts: no candlestick mark; vectorized plots need iOS 18; no published performance figures (9b) |
| UI-15 | swift-openapi-runtime decodes SSE but does not reconnect or send `Last-Event-ID`; the app reconnects itself (9b) |
| UI-16 | A backgrounded app is suspended after about 5 s; alerts need APNs (9b, 9d) |
| UI-17 | Push, Time Sensitive, App Attest and Associated Domains need the paid program (9a, 9a2, 9d) |
| UI-18 | APNs: HTTP/2 to `api.push.apple.com:443`, `.p8` token auth with JWT `iat` under one hour; best effort, may reorder, group, throttle or drop; for an offline device it keeps one notification per bundle id, in most cases the latest, so the Alerts inbox is the record (9d) |
| UI-19 | Time Sensitive (iOS 15+) breaks through Focus and the summary, and the user can turn it off; critical alerts need a restricted entitlement (9d) |
| UI-20 | `SecureEnclave.P256.Signing.PrivateKey`, P-256 only; `.biometryCurrentSet` invalidates the key when Face ID is re-enrolled (9a2, 9c, 9H) |
| UI-21 | App Attest certifies a Secure Enclave key as the genuine build; it does not replace the per-approval signature (9a2) |
| UI-22 | A native passkey needs a publicly reachable associated domain; the VPN-only desk enrols the phone with a Secure Enclave key (9a2) |
| UI-23 | Free accounts: 7-day profiles, no push. Paid: TestFlight builds last 90 days (9a) |
| UI-24 | An individual cannot ship a trading app on the App Store; so distribution is internal TestFlight (OD-34) (9a) |
| UI-25 | swift-openapi-generator 1.14.4 maps a decimal string to `String` and a JSON number to `Double`; `typeOverrides` maps a named money schema to another type (9a) |
| UI-28 | The passkey relying-party id is the tailnet name; a rename orphans passkeys. A Secure Enclave key does not depend on it, but the app's stored host must be re-paired (9a2) |
| MH-21 | Tailscale node keys expire after 180 days by default; the phone's node key keeps expiry (7b) and its days left are shown (9b) |
| DT-26 | IBKR API data may be stored locally for own trading use, never uploaded into a system a third party can reach; so the phone keeps no market data or order record on disk or in its iCloud backup (9b, 9c) |

Unknowns this phase measures: Swift Charts performance with thousands of candles on
the owner's phone (9b, recorded as a fact); SSE reconnect and gap behaviour from the
Swift client through the chosen TLS terminator (9b, beside the browser probe of 1h and
8a); push-to-open and open-to-sign latency on paper (9H-evidence); critical-alert
eligibility (9d drafts the request; Time Sensitive is the plan).

- **Ported from.**

| What | From | Used in step |
| --- | --- | --- |
| Native layout to rebuild (rail and drawer as TabView, list plus segmented detail, toolbar primary with destructive actions kept visible, the PAPER/LIVE badge). Design only; no code carries over | inflect-compliance `src/components/layout/AppShellFrame.tsx`, `src/components/layout/PageActions.tsx`, `src/components/layout/EntityDetailLayout.tsx` | 9a, 9b |
| One error envelope `{error:{code,message,requestId}}`; 401 means the session is gone; no optimistic writes | inflect-compliance `src/lib/api-client.ts` (shape only; strip tenant prefix and next-auth) | 9a |
| Contract snapshot over the critical routes, so a breaking API change fails CI before the phone sees it | inflect-compliance `tests/contracts/critical-routes.ts`, `tests/contracts/api-schemas.test.ts` (route list replaced) | 9a |
| Display golden vectors, run in Swift through granivan's 0b2 vector file | inflect-compliance `tests/unit/lib/number-format.test.ts`, `packages/ui/src/lib/number-format.ts` (drop every case that asserts `'0'` for a missing value) | 9a |
| Revocable per-device credential rows, checked live on every use | inflect-compliance `src/lib/auth/device-token-auth.ts`, `src/lib/auth/api-key-auth.ts` (shape only; the bearer token becomes a Secure Enclave key) | 9a2 |
| Approve control inside the rendered card; one approve path for queue, cycle page, phone and push | inflect-compliance `src/app/t/[tenantSlug]/(app)/agents/proposals/AgentProposalsClient.tsx`, `src/components/agentic/ProposalDiffPanel.tsx`, `src/components/processes/CheckpointReviewPanel.tsx` (design; strip two-signature tiering and FLAGGED approve) | 9c |
| HALT and FLATTEN controls | inflect-compliance `src/app/t/[tenantSlug]/(app)/agents/[agentId]/AgentKillSwitchAction.tsx` (inverted: granivan's HALT needs no reason; a lift does) | 9c |
| Mandate view and sign | inflect-compliance `src/app/t/[tenantSlug]/(app)/agents/[agentId]/tabs/SpendingAuthorityCard.tsx` (strip payment rails and second-person review) | 9c |
| An approval deadline that never restarts | inflect-compliance `src/lib/agentic/approval-window.ts` | 9c |
| Owner rubber-stamp metrics: bursts, sub-5-second decisions, never rejecting; nothing below ten decisions; p50, p10 and fastest only | inflect-compliance `src/lib/agentic/automation-bias.ts`, `src/app-layer/usecases/agent-review-quality.ts` (drop the second-approver metric, D1) | 9c |
| Alert rows written by the state change itself, so no writer forgets one | inflect-compliance `src/app-layer/usecases/a2a-push.ts` (pattern only; already used by 7f) | 9d |
| APNs push | none: inflect-compliance has no APNs code. Built new | 9d |
| Swift client generation | apple/swift-openapi-generator, Apache-2.0 (UI-25) | 9a |
| SSE decoding in Swift | apple/swift-openapi-runtime (UI-15); licence checked by the CI licence check (G33) | 9b |
| Assertion bound to the hash of the exact order, pinned keys | clearfills/clearfills `packages/clearfills-desk/src/clearfills_desk/webauthn_verifier.py`, Apache-2.0; idea only, the queue is built locally | 9c |

### Register entries added after the phase reviews

The reviews of the phase files found points that had no decision id. The register
(`00-decisions.md`) now holds them. Where a step below says a point has no id, or tells
you to stop and ask the owner about it, read the entry first. Apply its recommended
default where "default may ship" is yes, and record that in the pull request.

| Id | Covers |
| --- | --- |
| OD-77 | The phone as a signing device: live enrolment and what it shows |
| OA-25 | The critical-alerts request to Apple |
| OA-3 | New questions I7 to I10 (WhatIf on a read-only username, expiration-day liquidation, the phone as a display device, the minimum commission) |

## Steps

| Step | Title | Depends on | Change class | Tag |
| --- | --- | --- | --- | --- |
| 9R | Re-baseline Phase 9 | 8a, 4h | Standard | in-soak |
| 9a | Project and API client | 9R, 8b1 | Significant | in-soak |
| 9a2 | Keys, enrolment and sessions | 9a, 8g, 7f | Significant | in-soak |
| 9b | Cockpit, positions, cycles | 9a2, 8d | Standard | in-soak |
| 9c | Approvals, HALT and FLATTEN | 9b, 8f | Significant | in-soak |
| 9d | Push | 9c, 7f | Standard | in-soak |
| 9H-review | Hardening review of Phase 9 | 9d | Significant | in-soak |
| 9H-evidence | Operational evidence of Phase 9 | 9H-review | Standard | in-soak |

**Soak-frozen components.** `ios/` and `apps/desk` do not start a soak segment (G42).
Two parts of this phase may: the Secure Enclave verification format in the verifier
library (`packages/core`), and the executor and schema changes of enrolment, sessions,
push tokens and alert delivery (9a2, which carries the phase's one migration). Step
4h's scope names "later the iOS P-256 format", so 9R first checks what 4h built. Every step below states whether it touches a soak-frozen component.
A step that does is merged before the final soak segment starts (rule 4 of the
outline), or it waits for the owner.

### Step 9R — Re-baseline Phase 9

**Goal.** Bring this phase file in line with the code as built, the facts sheet and
every decision taken since it was written, before any step of the phase starts.

**Depends on.** 8a, 4h  **Change class.** Standard  **Open decisions.** OD-34, OD-36, OD-08, OD-63, OD-07, OD-11

```text
You are implementing Step 9R of the granivan roadmap: Re-baseline Phase 9. This is a
documentation-only pull request. Change no code.

Read first: CLAUDE.md; docs/roadmap/02-architecture.md (§3.2 zone table, §3.4 database
roles, §4.1 encoding, §4.10 ApprovalRequest, §4.14 device registry entry, §4.16 owner
command, §9 interface, §14, §15, §16, §18.2; rules G19, G39, G40, G42, G44, G45, G49);
docs/roadmap/00-decisions.md (D13, D19, D48, OD-07, OD-08, OD-11, OD-34, OD-36, OD-63,
OA-9, OA-12, OA-16); docs/roadmap/phases/phase-09-ios.md (this file, every step);
docs/roadmap/01-facts.md (section "Desk UI", UI-14 to UI-25 and UI-28; MH-16, MH-21,
DT-26), or the generated facts
folder docs/facts/ if 01-facts.md is now generated from it.

Open each of the following in the code as built and compare it with what this phase
file assumes. For each, write down what exists, its path and its exact name:
1. The OpenAPI document generated from the Zod schemas (Step 1h, completed in 8a): its
   path, the name of the money and decimal schemas, and whether the 8a contract test
   lists the operations the Swift client will call.
2. The owner-signature verifier library in packages/core (Step 4h): does it accept a
   credential of kind `secure_enclave_p256` today? Which digest does it check (SHA-256
   of the RFC 8785 bytes, signed as a prehashed digest or hashed again)? Which signature
   encoding (raw 64-byte r||s or DER)? How does it express user verification for a
   non-WebAuthn credential? Can it tell a signing key from a session key, and refuse a
   widening from the latter? Do the validator, the executor and the native updater all
   use it?
3. The device registry in `granivan_authority` (§4.14, Step 4h; device management in
   8g): its columns; whether it stores the signed enrolment object whole; whether a
   field for a session public key or an APNs push token exists; the host-console
   commands that exist (`granivan enrol`, `granivan halt`, and whether a revoke command
   exists).
4. The executor's handling of enrolment and revocation commands: which command types
   exist and whether a Secure Enclave enrolment can pass through them unchanged.
5. Sessions (Step 8g): how a session is opened, how it is carried (a cookie or a
   header), its lifetimes, the tailnet identity header check, whether a non-browser
   client can open one, and the session table's columns (is there a place for the
   app's build number, build date and notification settings?).
6. The command table and its routes (Step 8f): HALT, REDUCING, AWAY, lifts, FLATTEN,
   release promotion and rollback, Mandate signing, cancel of a pending hold; the
   affordances operation (offered, class, needs_signature, needs_reason,
   needs_second_confirmation, hold_minutes, refusal_code); the idempotency key on
   `owner_command`; whether `owner_command` has a place for the app's card-opened time
   beside an approval post; and the route that returns an ApprovalRequest's canonical
   bytes (not only parsed fields).
7. The SSE stream (8a): topics, `reset` behaviour, retained window.
8. The notifier and `alert_outbox` (Steps 7c, 7f): the row shape, the alert classes,
   whether any push-destination table exists, whether a row carries an opaque id that is
   not a database id, and whether delivery status is kept per device.
9. The display vector file and the canonical JSON golden vectors (Step 0b, 0b2), and the
   token JSON that emits a Swift colour asset (Step 8b1).
10. The licence rule for display (Step 8c, item 4): which `IBKR`-class fields the view
   API serves, and to which operations (§16).

Then re-check in docs/roadmap/00-decisions.md whether OD-34 has been answered and
whether OA-9 and OA-16 are done; whether any decision since this file was written
changes signing, the hold, sessions or push.

Write a "Soak-frozen touch list" in the pull request body: every change this phase
needs in packages/core, services/executor, services/validator or the schema, with the
step that makes it. If item 2 shows the verifier lacks the Secure Enclave format, or
item 3 shows no field for a push token or a session key, those changes start a new
soak segment (G42). Every schema change the phase needs (items 3, 5, 6 and 8) goes into
Step 9a2's one migration, so 9b, 9c and 9d change no schema; list each in the touch list
under 9a2. Do not decide how to schedule them: list them and ask the owner.

Edit this phase file where the code as built differs: paths, names, routes, refusal
codes, field names, step dependencies. List every difference in the pull request body,
one line each, old text and new text. Stop and ask the owner, without editing, where a
difference would change a safety rule: who verifies a signature, what is signed, what
narrowing needs, the hold, or what a push may carry.

Deliver per the Definition of done (02-architecture.md §13.5). This step is Standard
(documentation only).
```

**Hardening.**
- [ ] Every path, schema name and route that a Phase 9 prompt names was opened in the code as built, and each difference is listed in the pull request body.
- [ ] The verifier's support for `secure_enclave_p256`, its digest and prehash rule, its signature encoding, its key-role check and the processes that use it are recorded, with the file and line.
- [ ] The soak-frozen touch list exists, names each change and its step, and says whether the soak's final segment has started.
- [ ] OD-34's state and OA-9 and OA-16's state are recorded; if OD-34 is unanswered, 9a is marked as waiting.
- [ ] No safety rule was changed by this pull request; every such difference is raised to the owner instead.
- [ ] No file outside `docs/roadmap/phases/phase-09-ios.md` is changed.

**Exit.** This file matches the code as built, the soak-frozen touch list is in the
merged pull request, and the owner has answered any safety question it raised.

### Step 9a — Project and API client

**Goal.** After this step `ios/Granivan` exists: a SwiftUI app shell with the five
tabs, a client generated from the committed OpenAPI document, money decoded as exact
decimals, the canonical JSON and display vectors passing in Swift, and a CI pipeline
that builds, tests and uploads to internal TestFlight on a schedule. It exists so that
9a2 to 9d build on a client that cannot misread a number. It holds no key and opens no
session: keys, enrolment and sessions are Step 9a2. This step was split from the
outline's 9a so that each part is one reviewable pull request (G34), and so that this
part, which touches no soak-frozen component, can merge without waiting for the soak
schedule.

**Depends on.** 9R, 8b1  **Change class.** Significant  **Open decisions.** OD-34 (may not ship on the default), OD-36

```text
Do not start until the owner has answered OD-34.

You are implementing Step 9a of the granivan roadmap: Project and API client.

Read first: CLAUDE.md; docs/roadmap/02-architecture.md (§4.1 encoding, §9.1 view API,
§9.2 streaming, §9.5 display rules, §9.6 screens, §10 repository layout, §13.5
definition of done, §13.6 testing per layer, §16 licence classes; rules G1, G2, G3,
G33, G35, G36, G42, G49, G50); docs/roadmap/00-decisions.md (D13, D48, OD-34, OD-36,
OA-9); docs/roadmap/phases/phase-09-ios.md ("Step 9a" and what 9R recorded in this
file); docs/roadmap/01-facts.md (UI-14, UI-17, UI-23, UI-24, UI-25; DT-26);
inflect-compliance `src/lib/api-client.ts` (error envelope shape only; strip the tenant
prefix and next-auth), `tests/contracts/critical-routes.ts` and
`tests/contracts/api-schemas.test.ts` (the idea of a snapshot over the routes a client
calls; the route list is replaced), `tests/unit/lib/number-format.test.ts` and
`packages/ui/src/lib/number-format.ts` (drop every case that asserts `'0'` for a
missing value), `src/components/layout/AppShellFrame.tsx` and
`src/components/layout/PageActions.tsx` (design only; no code carries over); and the
code as built: the generated OpenAPI document (Step 1h, completed in 8a), the canonical
JSON golden vectors (Step 0b), the display vector file (Step 0b2), the token JSON and
its Swift colour asset (Step 8b1).

Before you change anything, check that: the OpenAPI document, the named money, price,
quantity, rate and IV schemas, the golden vector file and the display vector file
exist at the paths 9R recorded in this phase file; the 8b1 Swift colour asset exists;
OA-9 is done (a paid Apple Developer Program membership). Then build a throwaway
generator run with one `typeOverrides` entry that maps one money schema to a type of
your own: if swift-openapi-generator accepts only Foundation types there (UI-25 records
only `Foundation.Decimal`), stop and report, because item 2 rests on it. If anything
differs, stop and report the difference. Do not build around it.

1. Create `ios/Granivan` as a Swift package plus an Xcode app target. Set the deployment
   target to the oldest iOS the owner's devices run, and at least iOS 17
   (`ChartScrollTargetBehavior`, UI-14); record the choice in the implementation note.
   Pin every Swift package exactly (commit `Package.resolved`). Allowed packages:
   apple/swift-openapi-generator, apple/swift-openapi-runtime, the URLSession transport
   for it, and Apple frameworks. No analytics, crash-reporting or other SDK that sends
   data anywhere. A test reads `Package.resolved` and fails on any other package. The
   licence check of G33 covers every pinned package.
2. Generate the client with swift-openapi-generator (its SwiftPM build plugin, with the
   generator configuration committed beside the sources) from a copy of the desk's
   OpenAPI document committed at `ios/Granivan/openapi.json`. A check in the existing
   Linux CI job generates the desk's document and fails if the copy is not byte-equal
   to it, so the macOS job is not needed for this check. The generator maps a decimal
   string to Swift `String` and a JSON number to `Double` (UI-25); no money, price,
   quantity, rate or IV field may reach app code as either. Use `typeOverrides` (UI-25)
   to map each named money, price, quantity, rate and IV schema to a Swift wrapper type
   that holds a `Foundation.Decimal`. Do not map them to `Foundation.Decimal` directly
   and do not build one with `Decimal(string:)` alone: how `Decimal`'s own Codable and
   its string parser treat a decimal string is not a recorded fact, so the wrapper does
   not rely on it. The wrapper checks the whole string against the vector file's
   grammar first (no exponent, no leading `+`, no whitespace, the per-type
   trailing-zero rule), builds the `Decimal` with a fixed POSIX locale, and refuses
   unless formatting it back gives the same string. Money is a type with an ISO 4217
   currency; adding or comparing two currencies does not compile (G1). A money amount
   in minor units is converted only by the currency's ISO 4217 exponent. No money,
   price or quantity type has an initialiser from `Double` or `Float`. A contract leg
   type carries its multiplier, so a notional without it does not compile (G2).
3. Add `ios/Granivan/Sources/Canonical`: an RFC 8785 serialiser for the JSON shapes §4.1
   allows (objects, arrays, strings, booleans, null, integers with |n| < 2^53), and
   SHA-256 through CryptoKit. It must pass every case of the Step 0b golden vector file,
   including the value that differs between float and decimal formatting. Do not take a
   third-party canonicaliser unless its licence passes G33 and it is pinned exactly.
4. Add the display formatter: every case of the Step 0b2 display vector file passes in
   Swift. Missing renders `—` with a reason, never `0`; stale shows its age; signed
   values carry `+` or `−`; tabular figures (`monospacedDigit`); no animated digits (§9.5).
5. Networking. One `URLSession` built from the ephemeral configuration: no cookie store,
   no URL cache and no credential store on disk, so no API response (market data or an
   order record) is written to the device or its iCloud backup (DT-26). Decode the one
   error envelope. A 401 means the session is gone and returns the app to its locked
   state. No write is optimistic; no command is retried by the client.
6. The app shell: a `TabView` with Now, Approvals, Positions, Alerts and More (§9.6), each
   a placeholder that states it is not built yet. A PAPER/LIVE badge component that is
   loud and never colour alone. Colours come from the 8b1 Swift colour asset; one colour
   is reserved for HALT; a colour-blind theme exists. The host is a setting that Step
   9a2 fills by pairing; in this step only a debug build may read it from a launch
   argument, and a release build has no host and shows the locked state. Release builds
   use the default App Transport Security.
7. Build identity: the build writes its UTC build date, build number and git commit into
   Info.plist. The More tab shows them. From day 60 after the build date the Now tab
   shows a warning (OD-34). Every request carries a header with the build number and
   build date; Step 9a2 records it per session.
8. CI in `.github/workflows/`: (a) on pull requests that touch `ios/` or the OpenAPI
   document: build, Swift unit tests and the generated-client compile check (§13.6) on a
   GitHub-hosted macOS runner; (b) on every merge to main that touches `ios/`, and on a
   schedule every 30 days: archive and upload to internal TestFlight. The App Store
   Connect API key lives in GitHub secrets only, never on the trading Mac; Xcode is not
   installed on the trading Mac. No App Store submission exists (UI-24). If the macOS job
   would push pull-request p90 wall time over 15 minutes (G50), it runs only on the path
   filter above and the implementation note records its time. If the owner chose the
   fallback of OD-34 (ad hoc distribution with a one-year profile), replace (b) with
   that path, show the profile's expiry date in More, and record in the implementation
   note how the warning and the 14-day alert map onto it. If
   OD-34 was answered (b), free provisioning, replace (b) with that path, and record
   that 9d cannot ship push on free provisioning and that a free profile lasts 7 days
   (UI-23).
9. Compile-failure checks. Put each "must not compile" case (adding two currencies, a
   money type from `Double`, a notional without a multiplier, a generated money field
   used as `String` or `Double`) in its own file under `ios/Granivan/CompileFailures/`,
   outside every build target. A CI script compiles each file against the package and
   fails if any of them compiles.

Out of scope: keys, enrolment, sessions and the push-token command (9a2); real views
(9b); approvals and commands (9c); APNs delivery (9d).
This step touches no soak-frozen component (G42): only `ios/`, CI workflows and the
Linux CI check of item 2.

Tests: Swift unit tests in CI: every golden vector and every display vector; the decimal
wrapper refuses `"1e3"`, `+1`, ` 1`, `1.`, `1,5`, an empty string and a JSON number in place
of a string; a property test that formats and re-parses random decimal strings within
each type's scale; a minor-units amount of 12345 in USD renders as 123.45 USD and in a
zero-exponent currency as 12345; the compile-failure script of item 9; the error
envelope decodes and a 401 locks the app; the URLSession configuration has no cookie
store and no URL cache; the package allowlist test; the OpenAPI copy check. Recorded
runs: one TestFlight build installed on the owner's phone, its build date shown in
More; one scheduled upload. CI never calls a broker, data or model vendor (G49).

Deliver per the Definition of done. This step is Significant (it creates a new egress
path from CI to App Store Connect). The pull request carries a rollback plan (disable
the upload workflow; revoke the App Store Connect key; no other component depends on
`ios/`) and a risk assessment.
```

**Hardening.**
- [ ] Every Step 0b golden vector passes in Swift, including the float-versus-decimal case.
- [ ] Every Step 0b2 display vector passes in Swift; no case renders a missing value as `0`.
- [ ] The decimal wrapper refuses an exponent, a leading `+`, whitespace, an empty string and a JSON number, and refuses any string that does not format back to itself.
- [ ] No money, price or quantity type can be built from `Double` or `Float`, and no generated `String` or `Double` money field reaches app code (compile-failure script).
- [ ] A minor-units amount renders by its currency's ISO 4217 exponent (fixture test).
- [ ] The app links no package outside the allowlist.
- [ ] The URLSession is ephemeral: no cookie store, no URL cache, nothing written to disk (unit test).
- [ ] The committed OpenAPI copy is byte-equal to the desk's generated document, checked in CI.
- [ ] A merge touching `ios/` and the 30-day schedule each produce a TestFlight upload (recorded run).
- [ ] The App Store Connect key is in GitHub secrets only; the trading Mac holds no Xcode and no App Store Connect key.
- [ ] The build date is shown in More, the day-60 warning appears with a faked build date, and every request carries the build header.
- [ ] The pull request states that it changed no soak-frozen component.

**Exit.** A TestFlight build runs on the owner's phone and every Swift vector test is
green in CI.

### Step 9a2 — Keys, enrolment and sessions

**Goal.** After this step the phone holds two Secure Enclave keys, is enrolled in the
device registry by QR pairing over the VPN through the host console or an enrolled
credential, with the hold, and can open a read-and-narrow session. A biometric change is
detected and leaves the account REDUCING until the phone is enrolled again. The step
also carries, in one migration, every schema change Phase 9 needs, so that 9b, 9c and
9d change no schema.

**Depends on.** 9a, 8g, 7f  **Change class.** Significant  **Open decisions.** OD-63

```text
You are implementing Step 9a2 of the granivan roadmap: Keys, enrolment and sessions.

Read first: CLAUDE.md; docs/roadmap/02-architecture.md (§3.4 database roles, §4.1
encoding, §4.14 device registry entry, §4.16 owner command, §5.3 and §5.4 trading state,
§9.3 commands, §14 "Synced passkeys", §15 owner authority and signatures, §18.2 tiers;
rules G28, G31, G36, G39, G40, G42, G49); docs/roadmap/00-decisions.md (D13, D19, D48,
OD-63, OA-9, OA-16); docs/roadmap/phases/phase-09-ios.md ("Step 9a2" and the
soak-frozen touch list 9R recorded); docs/roadmap/01-facts.md (UI-20, UI-21, UI-22,
UI-28, MH-16); inflect-compliance `src/lib/auth/device-token-auth.ts` and
`src/lib/auth/api-key-auth.ts` (the revocable, checked-on-every-use row shape only; the
bearer token becomes a Secure Enclave key); and the code as built: the 9a app, client
and canonical module; the verifier library in `packages/core`, the registry and
`granivan enrol` from Step 4h; sessions and device management from Step 8g; the
executor's enrolment and revocation handling; the `alert_outbox` table from Step 7f;
the `owner_command` table.

Before you change anything, check that: the verifier accepts or can be told about
`secure_enclave_p256`; the registry stores the signed enrolment object; `granivan
enrol` prints a one-time code the device echoes (G39); 8g sessions exist with the
tailnet identity check, and how a session is carried (cookie or header); the
migration tool and the current schema version. If one differs, stop and report the
difference. Do not build around it. This step changes `packages/core`,
`services/executor` or the schema if 9R's touch list says so: check the soak record
first. If the final soak segment has started, stop and ask the owner, because the merge
starts a new segment (G42, rule 4 of the outline).

1. Schema, one migration for the whole phase. Add only what 9R's touch list found
   missing, with the names 9R recorded where they exist: (a) on the desk's session row:
   build number, build date, and whether notifications and Time Sensitive are on (read
   by 7f's build-age alert, the 8d ops page and 9d); (b) a push token per credential,
   in `granivan_authority`, written only by `registrar` (item 9), readable by the
   `notifier` role; (c) on `alert_outbox`: an opaque id per row (a random 128-bit value,
   unique, not a database id or a ledger `seq`) and one delivery-status row per device
   and alert, written only by the `notifier` role (§3.4); (d) beside an approval post in
   `owner_command`, the app's card-opened time, unsigned, labelled an observation (read
   by 9c item 8). A role test proves `desk` and `worker` cannot write (b) or the
   delivery status of (c).
2. Keys. On first run after pairing the app creates two
   `SecureEnclave.P256.Signing.PrivateKey`s (UI-20): a signing key with access control
   `.privateKeyUsage` and `.biometryCurrentSet`, used for every widening; a session key
   with `.privateKeyUsage` and `.userPresence`, used only to open a session and to sign
   the push-token command (item 9). Both are this-device-only, never synced, never
   exported. Hide them behind a Swift protocol so tests use a software P-256 key; the
   Secure Enclave path is proved by a recorded run on the phone. The session value the
   desk issues is kept in the Keychain with a this-device-only accessibility class,
   never in `UserDefaults`, a file or a cookie store, and is sent on each request the
   way 8g carries a session.
3. Signature format. The app signs the 32-byte SHA-256 digest of an object's RFC 8785
   bytes with the CryptoKit call that takes a digest, so the digest is not hashed a
   second time. Use the signature encoding and the envelope (credential id, kind, object
   hash, signature) that 4h's verifier defines; if 4h left the Secure Enclave format
   open, add it to the verifier library in `packages/core` with a vector file shared by
   TypeScript and Swift tests. The vector file fixes the prehash rule: a signature over
   SHA-256 of the digest (double hashing) must fail. Replay protection keys on the
   object's nonce, never on signature bytes: ECDSA signatures are malleable.
4. Enrolment object (canonical JSON, §15 point 5): schema version, kind
   `secure_enclave_p256`, both public keys each with its role (`signing` or `session`),
   the access-control flags of each, a neutral device label, pairing id, nonce,
   `issued_at`, `expires_at` = issue + 5 minutes, and the binding field as 4h's
   enrolment object defines it. Both new keys sign it (proof of possession; the signing
   key asks for Face ID). The registry records each key's role, and the verifier
   accepts a widening (approval, command, Mandate, promotion, enrolment) only from a key
   whose role is `signing`: a widening signed by a session key is refused with a stable
   code. App Attest is behind a constant `APP_ATTEST_MODE = off` (UI-21, OA-9): when on,
   the attestation is stored with the object and checked only by `granivan enrol`. The
   server cannot observe user verification on a Secure Enclave signature the way it
   reads the WebAuthn flag (§15 point 5): it relies on the access-control flags declared
   in the signed enrolment object and, when App Attest is on, on the attestation. Write
   this limit in the implementation note and in the pull request's risk assessment.
5. Console path. `granivan enrol --kind secure_enclave_p256` (operator account) prints a
   QR holding the desk's tailnet URL, a pairing id and the one-time code, valid 5
   minutes, and no key material. The phone scans it over the VPN, stores the host from
   it, builds and signs the object, and posts it to an `/api/v1` enrolment route; DESK
   only stores the bytes. The CLI shows the fingerprint of the new signing key (first 16
   hex digits of the SHA-256 of the public key); the phone shows the same; the owner
   confirms at the console. The CLI verifies both signatures and the echoed code, and
   writes the registry through the `registrar` role with `effective_at` = now + the
   Mandate's hold (OD-63).
6. Enrolled-credential path. The 8g devices page, or another enrolled phone, shows a QR
   with a pairing id and no code. The new phone posts its object. An enrolled, unrevoked
   signing credential signs an enrolment command over the object's hash (a widening,
   §9.3); the executor verifies both, writes through `registrar`, and applies the hold.
   Both paths write a ledger record and a PUSH (or a PAGE, §18.2) to every other
   enrolled device, and any session can cancel during the hold (narrowing).
7. Refusals, each with a stable code (use 4h's names where they exist): code mismatch,
   expired object, a missing or failed possession signature, an enroller credential that
   is revoked or not yet effective, a widening signed by a session key, an unconfirmed
   fingerprint at the console, a write to the registry by the `desk` or `worker` role.
8. Sessions. After `effective_at`, the app opens a session: the desk issues a 32-byte
   random challenge valid 60 s. The session key never signs bare bytes the desk chose:
   it signs the SHA-256 of a canonical session-open object (type `session_open`, the
   challenge, the desk host, `issued_at`), so a session signature can never be a
   signature over a command, an approval or an enrolment. The desk verifies it against
   the session key in the registry entry, checks the credential is effective and
   unrevoked and that the tailnet identity header matches the owner's login (8g), and
   issues the 8g session (same idle and absolute lifetimes, read-only by default). A
   session only reads and narrows (G40), so DESK may verify it; every widening is
   verified by the acting zone (G39). The desk checks revocation on every request: a
   revoked credential's session gets 401 at its next request. The desk writes the 9a
   build header (build number and build date) into the session row of item 1(a) (the
   `desk` role may write its session table, §3.4), so the 8d ops page and the 14-day
   alert of 7f can read the installed build's age. If 7f's alert reads another source,
   stop and report.
9. Push token. Add the server half of push-token registration: a canonical command of
   its own type, signed by the session key and verified by the executor, written
   through `registrar` into item 1(b). DESK never writes a push token: a DESK that could
   redirect pushes could silence hold notices. The app half and delivery are 9d.
10. Biometric change (UI-20). The app compares the stored `LAContext` policy domain state
    on launch and on foreground, and treats a signing failure for a missing key as final.
    On detection, using its session, it sends REDUCING for every account and binding
    (narrowing), then revokes its own signing credential (narrowing, reason code
    `SIGNING_KEY_INVALIDATED`), and shows the re-enrolment steps. It never sets HALTED:
    HALTED is the owner's state only and stops automatic exits (§5.3, §5.4). Re-enrolment
    goes through item 5 or 6 again. The lift is a signed widening, with a reason, by an
    effective credential. If the phone cannot reach the desk, the runbook says to set
    REDUCING from the web desk; add that line to the runbook in this pull request.
11. Second device (OA-16). The More tab shows how many effective, unrevoked signing
    credentials exist and on how many devices, and warns when this phone holds the only
    one. The host is stored at pairing and changes only by a new pairing QR, never by
    typing. A tailnet rename (UI-28) needs a new pairing QR, not a new key.

Out of scope: real views (9b); approvals and commands (9c); the app half of push and
APNs delivery (9d).
This step may touch `packages/core`, `services/executor` and the schema: state in the
pull request body which, and record it in the soak record (G42). Executor changes reach
live only through a promoted manifest (G31).

Tests: integration tests on real Postgres with a software P-256 key standing in for the
phone: the migration applies and rolls forward on a copy of the current schema;
console enrolment end to end; the hold holds and a cancel from any session ends it; the
PUSH or PAGE row for every other device; every refusal of item 7; a `desk` and a
`worker` write to the registry, to a push token and to a delivery status refused;
a session from a credential before `effective_at`, after revocation, and with a wrong
tailnet identity header, each refused; a command and an approval signed by the session
key refused by the executor and the validator; the session-open signature, replayed as
a signature over a command hash, refused; the biometric path (REDUCING then revoke) on
the fake; a push token written by the `desk` role refused; the build header written to
the session row. Shared vectors: the TypeScript verifier and the Swift signer agree on
every case, including a double-hashed signature that must fail and a malleated
signature that verifies but whose nonce is already used. Swift unit tests: the session
value is stored this-device-only in the Keychain and never in a cookie store. Recorded
runs on the phone: real Secure Enclave keys, console enrolment, a Face ID re-enrolment
that invalidates the signing key. CI never calls a broker, data or model vendor (G49).

Deliver per the Definition of done. This step is Significant (a security boundary:
credential enrolment and sessions; a schema migration; possibly the verifier and the
executor). The pull request carries a rollback plan (revoke every Secure Enclave
credential from the console; the web passkeys keep working; the migration only adds
columns and tables, so it is forward-fixed, never reverted) and a risk assessment.
```

**Hardening.**
- [ ] The migration adds every column and table Phase 9 needs (session build and notification fields, push token, alert opaque id, per-device delivery status, card-opened time), and nothing else.
- [ ] A credential enrolled by either path is not effective until the hold has passed, and a cancel from any session during the hold leaves it unenrolled.
- [ ] Every enrolment writes a ledger record and a PUSH or PAGE to every other enrolled device.
- [ ] An enrolment without both possession signatures, with a wrong or expired code, or signed by a revoked credential is refused with its code.
- [ ] A widening signed by the session key is refused by the acting zone, and a session-open signature cannot be presented as a signature over any other object.
- [ ] The `desk` and `worker` roles cannot write the registry, a push token or a delivery status (role test).
- [ ] A revoked credential's open session fails at its next request.
- [ ] A session cannot widen: every widening route refuses a request carrying only a session.
- [ ] A biometric change on the phone leaves the account REDUCING, never HALTED, and the signing credential revoked (recorded run).
- [ ] Replay is refused on the nonce even for a malleated but valid signature; a double-hashed signature fails the shared vectors.
- [ ] The QR carries no key material and expires after 5 minutes.
- [ ] The enrolment object declares each key's role and access-control flags, and the user-verification limit is written in the risk assessment.
- [ ] The session value is stored this-device-only in the Keychain.
- [ ] The desk records the build number and build date per session, and the ops page shows the installed build's age.
- [ ] The release build talks only to the host stored at pairing.
- [ ] The pull request names every soak-frozen component it changed, or states none.

**Exit.** The phone is an effective credential in the registry beside at least one
other, its session reads the API, and the biometric-change run is recorded.

### Step 9b — Cockpit, positions, cycles

**Goal.** After this step the Now, Positions and cycle views show real state from the
view API and its stream, follow the display rules, and never show a stale, missing or
unread value as fresh, zero or empty. It also measures two unknowns on the owner's
phone: Swift Charts performance and SSE behaviour from the Swift client.

**Depends on.** 9a2, 8d  **Change class.** Standard  **Open decisions.** OD-11

```text
You are implementing Step 9b of the granivan roadmap: Cockpit, positions, cycles.

Read first: CLAUDE.md; docs/roadmap/02-architecture.md (principles 4 and 10, §5.3 and §5.4
trading state, §9.2 streaming, §9.5 display rules, §9.6 screens, §16 licence classes,
§17 time; rules G3, G18, G19, G26, G36, G44); docs/roadmap/00-decisions.md (OD-11, D48,
OA-12); docs/roadmap/phases/phase-09-ios.md ("Step 9b"); docs/roadmap/phases/
phase-08-desk-web.md ("Step 8c", item 4, the licence rule); docs/roadmap/01-facts.md
(UI-14, UI-15, UI-16, MH-21, DT-26); the design of inflect-compliance `src/components/layout/EntityDetailLayout.tsx`; and the code
as built: the 8a operations and stream topics, the 8d page projections (cockpit, health
strip, positions, cycles) and its reason-code map exported as JSON for Swift (8d item
8), the 9a client and formatter, the 9a2 session.

Before you change anything, check that the cockpit, health strip, positions and cycle
operations exist in the OpenAPI document with full schemas (no stub, G44), and that the
stream's topics, `seq`, `reset` and retained window are as 8a built them, and that the
8d reason-code JSON map exists. If one differs, stop and report. Do not build around it.

1. Now tab: trading state per account and binding with its scope and the trigger that
   holds it, in words and not by colour alone; a line that says exits continue under
   REDUCING; the PAPER/LIVE badge; a HALT button slot (9c wires it); counts of pending
   approvals, open structures, orders in UNKNOWN and FROZEN structures; the health strip
   of §9.6 (broker sessions and the next IBKR re-authentication, "IBKR login n of m done"
   per OD-11, data freshness, reconciliation age, ledger head and last anchor, heartbeat
   last ping, backup age, disk, clock skew, model availability, promoted against running
   manifest), and this phone's tailnet node-key days left where the API offers it (MH-21).
2. Positions tab: each open structure with its legs, maximum loss and maximum profit with
   currency, envelope use, the resting profit-take, the expiry countdown in trading days
   as the server computed it, and FROZEN with its reason. Read-only: no close and no
   order from this step.
3. Cycles: a list and a drill-down layer by layer (snapshot reference, candidates, rules
   choice and model choices, every Verdict check with its reason code). No-trade and
   refused cycles render as fully as trades (G26). A reason code is shown through the
   8d JSON map, copied into the app at build time with a CI check that the copy is
   byte-equal to the desk's; a code missing from the map shows the code itself, never
   an empty line.
4. Charts with Swift Charts (UI-14): the payoff of a structure and a price pane, drawn
   from arrays the API returns; the app computes no price, Greek or payoff. A candle is
   a `RuleMark` plus a `RectangleMark`. Vectorized plots only if the deployment target
   is iOS 18 or later.
5. Licence classes (§16, G19). The phone shows what the view API serves and adds no
   data source. Each market-data figure arrives with its `src` and licence class; the
   detail view shows them. The app writes no market data and no order record to disk:
   it holds them in memory for the running session only, so nothing reaches the
   device's iCloud backup, a system a third party can reach (DT-26). Whether a figure
   may be shown on the phone is decided by the view API (8a, 8d), not by the app. The
   rule is the web desk's (Step 8c): no `IBKR`-class market data outside an order's own
   record (an ApprovalRequest's net limit and price bound are part of that record,
   9c); display to the owner rests on the subscriber status of OA-12. If the API serves
   any other `IBKR`-class figure to the phone (a mark, a chain, a chart series), stop
   and report, because §16 clears `IBKR` data only for pricing and placing orders at
   IBKR.
6. Display rules (§9.5) through the 9a formatter: missing is `—` with its reason, never
   `0`; stale values show their age and a stale style; a list read that failed is an
   error state, never "no positions" (principle 10, G18); market times in ET with the
   zone printed and the owner's local time beside. The phone's clock is used for display
   only, through an offset from the server time each response carries.
7. Stream (§9.2, UI-15, UI-16): read SSE with `URLSession.bytes` and the
   swift-openapi-runtime decoder. The app reconnects itself with backoff from 1 s to
   30 s; it sends `Last-Event-ID` for ledger-derived topics only; latest-value topics
   replace their whole value on every connect; on `reset` it refetches. The stream
   carries the session the way 9a2 recorded (§9.2 names a cookie for browsers; the app
   sends the same value from the Keychain, never from a cookie store). No bytes for
   45 s (three missed 15 s heartbeats) marks the view stale and reconnects. On
   background the stream is closed; on foreground the app refetches the cockpit, then
   reopens the stream. The stream is read-only and carries no command.
8. Privacy: when the app leaves the foreground, the app-switcher snapshot hides every
   figure.
9. Measure and record as facts in `docs/facts/`: (a) Swift Charts frame time on the
   owner's phone with 1,000 and 5,000 candles; (b) SSE from the Swift client over the
   tailnet through the chosen TLS terminator: time to first event, behaviour across a
   15-minute idle, and across a network change. These are paper probes run by hand.

Out of scope: approvals, HALT and every command (9c); push (9d); orders, journal and
reconciliation pages (they stay on the web desk).
This step touches no soak-frozen component (G42): only `ios/`.

Tests: Swift view-model tests on recorded API fixtures in CI: a null value renders `—`
with its reason; a stale value shows its age; a failed positions read shows an error and
not an empty list; a `reset` event triggers a refetch; reconnect sends `Last-Event-ID`
only for ledger topics; going to background closes the stream; 45 s of silence marks
stale; a reason code absent from the map shows the code. An XCUITest smoke run on the
simulator opens each tab. The two fact files are recorded runs.

Deliver per the Definition of done. This step is Standard (read-only views; no money
path, no schema migration, no security boundary).
```

**Hardening.**
- [ ] A missing value renders `—` with a reason and never `0` (fixture test).
- [ ] A failed list read renders an error, never an empty list (fixture test).
- [ ] A value older than its freshness bound shows its age and the stale style (fixture test).
- [ ] After a `reset` the view refetches; after a reconnect no ledger event is missed or shown twice (fixture test).
- [ ] The stream is closed in background and the cockpit is refetched before it reopens on foreground.
- [ ] Trading state and the PAPER/LIVE badge are readable without colour (accessibility test).
- [ ] The app computes no price, Greek or payoff: chart inputs are arrays from the API.
- [ ] Every market-data figure shows its source and licence class, and no `IBKR`-class figure reaches the phone outside an order's own record (fixture test on the API response).
- [ ] The app writes no market data or order record to disk; its data container holds none after a session (recorded run).
- [ ] The app-switcher snapshot hides every figure.
- [ ] The Swift Charts and SSE measurements are recorded as fact files with their dates.

**Exit.** The three views run on the owner's phone against IBKR paper and both
measurement facts are recorded.

### Step 9c — Approvals, HALT and FLATTEN

**Goal.** After this step the owner can approve an ApprovalRequest from the phone by
signing the hash of bytes the phone itself parsed, rendered and hashed, and can sign
commands the same way: lifts, leaving AWAY early, release promotion and rollback, Mandate
revisions and FLATTEN. HALT, REDUCING, AWAY and hold cancels are one tap. This is the
step that removes, for approvals made on the phone, the substitution risk §14 lists.

**Depends on.** 9b, 8f  **Change class.** Significant  **Open decisions.** OD-08, OD-63, OD-07

```text
You are implementing Step 9c of the granivan roadmap: Approvals, HALT and FLATTEN.

Read first: CLAUDE.md; docs/roadmap/02-architecture.md (§4.10 ApprovalRequest, §4.11
Mandate, §4.12 Ticket, §4.16 owner command, §5.3 and §5.4 trading state, §9.3 commands,
§9.4 owner order form, §14, §15, §16; rules G1, G2, G5, G6, G7, G8, G11, G38, G39, G40,
G45); docs/roadmap/00-decisions.md (D19, D36, D48, D52, OD-07, OD-08, OD-63);
docs/roadmap/phases/phase-09-ios.md ("Step 9c"); docs/roadmap/01-facts.md (UI-20,
DT-26); inflect-compliance
`src/app/t/[tenantSlug]/(app)/agents/proposals/AgentProposalsClient.tsx`,
`src/components/agentic/ProposalDiffPanel.tsx`, `src/components/processes/CheckpointReviewPanel.tsx`,
`src/app/t/[tenantSlug]/(app)/agents/[agentId]/AgentKillSwitchAction.tsx`,
`src/app/t/[tenantSlug]/(app)/agents/[agentId]/tabs/SpendingAuthorityCard.tsx`,
`src/lib/agentic/approval-window.ts`, `src/lib/agentic/automation-bias.ts` and
`src/app-layer/usecases/agent-review-quality.ts`; clearfills/clearfills
`packages/clearfills-desk/src/clearfills_desk/webauthn_verifier.py` (Apache-2.0, idea
only); and the code as built: the 8f command table and routes, the 4h ApprovalRequest
route and verifier, the 9a canonical module, the 9a2 keys, session and card-opened
column.

Before you change anything, check that: an `/api/v1` route returns an ApprovalRequest's
canonical bytes (not only parsed fields); every command of item 5 has a route that
returns the command's canonical bytes before signing; the validator, the executor and
the native updater (release promotion and rollback) each verify a `secure_enclave_p256`
signature through the 4h library, and each refuses one made by a session key (9a2); the
8f affordances operation exists; the column for the card-opened time that 9a2 added
exists. If one differs, stop and report. Do not build around it. This step must not change `packages/core`,
`services/validator`, `services/executor` or the schema. If it would have to, stop.

1. What is signed. The app fetches the object's canonical bytes. It parses them with a
   strict decoder for the object's schema version: an unknown version, an unknown field,
   a missing field or a decimal string that breaks the vector rules is refused. It
   re-serialises the parsed object with the 9a canonical module and refuses unless the
   result is byte-equal to what it received. It computes the SHA-256 of those bytes
   itself. It never signs a hash supplied alone; a response that carries a hash without
   bytes is refused. Every signed object carries a nonce, an expiry and the target
   binding (§15 point 5): an ApprovalRequest expires as §4.10 says (OD-08), every other
   signed command 5 minutes after it is issued; the app refuses to sign past either,
   and the acting zone refuses it too, and refuses on live a payload signed for paper.
   Client refusal codes, shown and logged: `APPROVAL_SCHEMA_UNKNOWN`,
   `APPROVAL_BYTES_NOT_CANONICAL`, `APPROVAL_HASH_ONLY`, `APPROVAL_EXPIRED_LOCAL`,
   `COMMAND_MISMATCH`.
2. The card is rendered from the parsed bytes only, never from other API fields:
   account alias, venue, the PAPER/LIVE binding, strategy version, `origin`,
   `candidate_id`; every leg's full identity (underlying, expiry date, strike, right
   and contract multiplier, G2), side, ratio and quantity; net limit and price bound,
   each said in words as a credit or a debit, never by sign alone; maximum loss and
   maximum profit with currency, converted from minor units only by the currency's
   ISO 4217 exponent (§4.10, G1); break-evens; envelope use after the trade; Mandate
   version; short forms of the Proposal and Verdict hashes; and a countdown to
   `expires_at` computed with the server-time offset (OD-08). The net limit and price
   bound come from an IBKR VenueQuote: they are part of the order's own record and are
   shown only on this card, never cached to disk (§16, DT-26). A request with
   `origin=owner` (D52, G45) renders the same way and is labelled as an owner order.
3. Approve lives inside the rendered card. It asks for Face ID through the signing key
   and posts the signature with the request hash and the credential id. Reject is
   always available, needs only the session and no signature (narrowing, §15 point 6).
   The deadline never restarts (port of `approval-window.ts`). After the post, the card
   shows what the validator returns: a ticket signed, `APPROVAL_STALE` with the new
   request if one was issued, or the refusal. There is no optimistic status (G8).
4. One approve path. Opening an approval from the queue, a cycle or a push lands on the
   same card and the same route. There is no approve control outside the card.
5. Commands from the phone, each by the 8f route, each signed object rendered from its
   bytes as in item 1, and each checked against what the owner tapped (command type,
   target, binding); a difference is `COMMAND_MISMATCH`. Whether a control is offered,
   its class, and whether it needs a signature, a reason, a second confirmation or a
   hold come from the 8f affordances operation; the app decides none of them itself.
   If the affordances answer differs from the list below, stop and report:
   - Narrowing, one tap with the session, no reason, no confirmation, no signature: HALT,
     REDUCING, `AWAY(from, to)`, cancel of a pending hold, reject an approval.
   - Widening, signed: lift REDUCING or HALTED (a reason is required, §5.5, §9.3); leave AWAY
     early; release promotion and rollback (the hold is shown with its cancel, OD-63);
     sign a Mandate revision, rendered with a full diff against the previous version's
     bytes, whose hash the app checks against the revision's previous-version hash
     field (§4.11). A Mandate revision that raises a limit or widens its scope, and a
     promotion to live, wait out the hold (§15 point 7): the app shows the hold's end
     time and its cancel, and never shows the change as in force before the acting
     zone reads it back as effective.
   - FLATTEN: signed, after a second confirmation on a separate screen that lists every
     open structure that will be closed, worked with limit prices (D36). Closing each
     structure is the Executor's: at most one working exit per structure (G38). A second
     FLATTEN while the first is working adds no second exit order.
   Not on the phone: the owner order form (§9.4), `ADOPT_POSITION`, closing one
   structure, ladder moves, unfreeze. They stay on the web desk.
6. HALT is on the Now tab and in the Approvals header, one tap (§9.3). After the tap the
   app shows the state read back from the acting process, as 8f does. If the post fails,
   or HALTED is not read back within 30 s (8f's bound), the app says HALT was not
   confirmed and names the fallbacks: the web desk, `granivan halt` at the Mac
   (OD-07), the broker's own app (§5.6). It does not retry by itself; the owner may tap
   again. In SEND_BLOCKED the app says nothing can be sent and to use the broker's app.
   Beside HALT the Now tab offers REDUCING, one tap too, and says in words what each
   does: REDUCING stops new risk and automatic exits continue; HALTED also stops the
   automatic loss and time exits, and resting profit-takes stay at the broker (§5.4).
   HALT keeps no confirmation dialog (§9.3).
7. Every command is a single POST with an idempotency key per tap (a UUIDv7, as 8f
   uses; `owner_command`'s unique key makes a second POST with it append nothing). No
   command is resent
   automatically. A post whose answer was lost shows "outcome not known" and refetches
   the state; it never resends.
8. Review quality. Port `automation-bias.ts` as a pure TypeScript module in `apps/desk`
   behind an `/api/v1` read. Inputs: `issued_at`, the time the signature reached the
   desk, and the app's card-opened time (sent beside the signature, unsigned, labelled
   an observation, stored in the column 9a2 added). Output: p50, p10 and the fastest decision; bursts of five in 60 s;
   decisions under 5 s; whether the owner ever rejected. Nothing below ten decisions.
   No mean and no p90. Shown in More.

Order path. The phone sends no order. An approval or FLATTEN reaches the broker only
through the Validator's ticket and the binding's one Executor, which holds the sender
lease: limit orders only, never a market order for a combination (G5); journalled and
sealed before send (G6); an UNKNOWN outcome is never retried (G7); exits are never
blocked by an entry gate, and nothing on the phone stops an automatic exit except
HALT (§5.4, G11). Failures fail closed for new risk: an approval that is refused,
unverifiable or late means no trade (`NO_TRADE: OWNER_ABSENT` on expiry); a lost or
invalidated key leaves the account REDUCING (9a2); SEND_BLOCKED is the Executor's own
check; only the owner sets HALTED.

Out of scope: push (9d). This step touches no soak-frozen component (G42): only `ios/`
and `apps/desk`.

Tests: integration tests on real Postgres with the fake broker and a software P-256 key
standing in for the phone: a phone-signed approval yields a ticket the executor accepts
with the approval bound in; tampered bytes (one strike changed after signing) are
refused; a nonce replay is refused; a signature after `expires_at` is recorded and
ignored and the cycle records `NO_TRADE: OWNER_ABSENT`; a lift signed by the phone and
posted more than 5 minutes after the command was issued is refused by the executor; a
Mandate revision that raises a limit, signed by the phone, is not in force before the
hold ends and a cancel from a session during the hold leaves it unapplied (OD-63); a
paper-signed object posted to the live binding is refused; a revoked credential's signature is refused; an approval
and a lift signed by the phone's session key are refused; FLATTEN without a signature is
refused by the executor; two FLATTEN commands posted 10 s apart leave at most one
working exit order per structure (G38; if they do not, stop and report, because the fix
is in the executor); HALT posted with only a session works with the worker stopped. Swift tests on fixtures: every client refusal code of item 1;
a card rendered from bytes that differ from the parsed-field response shows the bytes'
values; a card shows each leg's multiplier and expiry date, a credit and a debit net
limit in words, and a maximum loss of 12345 minor units USD as 123.45 USD; a hash-only
response is refused; FLATTEN cannot reach Face ID without the second
screen (XCUITest); a control the affordances response does not offer is not shown, and a
control it marks as needing a signature is never posted with a session alone; HALTED not
read back within 30 s shows "HALT not confirmed" with the fallbacks; the
review-quality module reports nothing below ten decisions. A
recorded run on the phone: one approval and one lift on paper.

Deliver per the Definition of done. This step is Significant (a security boundary: what
the owner signs). Rollback plan: revoke the phone's credential (narrowing); the web desk
keeps every control. Risk assessment in the pull request.
```

**Hardening.**
- [ ] The app refuses to sign bytes that are not canonical, carry an unknown schema version or field, or arrive as a hash without bytes.
- [ ] Every value on the approval card comes from the parsed bytes; a test with a lying parsed-field response shows the bytes' values.
- [ ] The card shows each leg's multiplier and expiry date, credit or debit in words, and money converted by the currency's exponent (fixture test).
- [ ] An approval or a command signed by the session key is refused by the acting zone.
- [ ] Two FLATTEN commands leave at most one working exit order per structure (integration test, G38).
- [ ] The Now tab says in words that HALTED stops automatic exits and REDUCING does not, and offers both in one tap.
- [ ] A signature over tampered bytes, a replayed nonce, a revoked credential and a paper object sent to live are each refused by the acting zone.
- [ ] A signature after expiry is recorded and ignored; the cycle records `NO_TRADE: OWNER_ABSENT`.
- [ ] A phone-signed command posted more than 5 minutes after issue is refused by the acting zone (§15 point 5).
- [ ] A phone-signed Mandate revision that raises a limit waits out the hold and can be cancelled from any session during it (OD-63; integration test); the app shows a promotion to live with its hold and cancel, never as in force before the read-back.
- [ ] HALT needs one tap, no reason, no confirmation and no signature, and works with the worker down.
- [ ] A lift without a reason is refused; FLATTEN needs a signature and the second confirmation screen.
- [ ] No command is resent automatically; a lost answer shows "outcome not known" and refetches.
- [ ] Approve exists only inside the rendered card; queue, cycle and push open the same card.
- [ ] The phone offers no owner order form, `ADOPT_POSITION`, close, ladder move or unfreeze.
- [ ] Review-quality figures are withheld below ten decisions and include no mean or p90.
- [ ] Every control's offer, class, signature, reason, confirmation and hold come from the 8f affordances operation, never from the app (fixture test).
- [ ] HALTED not read back within 30 s shows "HALT not confirmed" with the fallbacks (fixture test).

**Exit.** The owner approves an IBKR paper trade and lifts REDUCING from the phone, and
both are verified by the acting zone and visible in the ledger.

### Step 9d — Push

**Goal.** After this step the notifier sends PUSH-tier alerts to the phone through
APNs, each payload carrying only an alert class and an opaque id, Time Sensitive for
approvals, HALT and every other PUSH-tier class (§18.2), and the Alerts tab shows every alert written, so a push that was
dropped is still seen when the app opens. APNs stays best effort; the external
heartbeat stays the safety channel.

**Depends on.** 9c, 7f  **Change class.** Standard  **Open decisions.** OD-63

```text
You are implementing Step 9d of the granivan roadmap: Push.

Read first: CLAUDE.md; docs/roadmap/02-architecture.md (§3.2 zone table, row `notifier`;
§3.4 role `notifier`; §9.3 last rule on push payloads; §14 "Push notifications"; §15
point 7; §18.1 and §18.2 tiers; rules G28, G29, G36, G49); docs/roadmap/00-decisions.md
(D38, D46, D48, OD-63, OA-9); docs/roadmap/phases/phase-09-ios.md ("Step 9d");
docs/roadmap/01-facts.md (UI-16, UI-17, UI-18, UI-19); inflect-compliance
`src/app-layer/usecases/a2a-push.ts` (the trigger-written outbox pattern only); and the
code as built: `services/notifier` and the `alert_outbox` from Step 7f, the APNs key
from Step 7c, the push-token command and the Phase 9 migration from Step 9a2 (push
token per credential, opaque id and per-device delivery status on `alert_outbox`,
notification settings on the session row), the 9c deep-link targets.

Before you change anything, check that the notifier reads `alert_outbox`, holds the
`.p8` key and has egress to `api.push.apple.com:443` only (UI-18, G29); that the 9a2
push-token command exists; that every column and table of the 9a2 migration this step
writes or reads exists; and that OA-9 is done. If one differs, stop and report. Do
not build around it.

1. App: ask for notification permission (alert and sound) and the Time Sensitive
   capability (UI-17, UI-19); register for remote notifications; send the device token
   through the 9a2 push-token command, signed by the session key, on first grant and
   whenever iOS issues a new token. The app does no background work on a push. The user
   can turn Time Sensitive off (UI-19): the app reads its notification settings on
   launch and on foreground, and if notifications or Time Sensitive are off it says so
   on the Now tab and reports it with the session (the desk writes it to the session
   row's columns from 9a2), so the devices view shows that this phone will not break
   through Focus.
2. Payload. One builder in `services/notifier` makes every payload. It may set only:
   a title and a body taken from a fixed table keyed by alert class (no interpolation),
   the interruption level, the sound, a thread id per alert class, and two custom keys,
   the alert class code and an opaque id. The opaque id is the row's random 128-bit
   value from the 9a2 migration; it is not a database id or a ledger `seq`. Never an amount,
   symbol, account, alias, P&L or strike (§9.3). A guard test builds a payload for
   every alert class and fails on any other key or on a value outside the table.
3. Interruption level `time-sensitive` and priority 10 for "approval needed",
   "HALTED", "widening hold started" and "device registry change": the last two are the
   controls on the risk D48 accepted (§14), and a hold notice buried in the summary for
   10 minutes protects nothing. `time-sensitive` also for the other PUSH classes of
   §18.2 (IBKR login needed, REDUCING entered, disk at 70%, iOS build 14 days from
   expiry), because §18.2 makes the whole PUSH tier Time Sensitive. No reliance on the
   critical-alerts entitlement (UI-19); draft the request text for Apple's form in the
   implementation note and leave sending it to the owner. An approval push expires at
   the request's `expires_at`; a hold notice expires at the end of the hold.
4. Delivery: HTTP/2 to `api.push.apple.com:443` only; token auth with a JWT whose `iat`
   is under one hour old, reused between sends (UI-18). A 410 or a "bad device token"
   answer marks that token stale and is shown on the devices view; it is not retried. A
   429 or 5xx is retried with backoff until the push's expiry. Delivery status is
   written per device to the delivery-status rows of `alert_outbox` from 9a2 (the only
   write the `notifier` role has, §3.4). A
   development build's sandbox token gets no push: the sandbox host is not allowlisted.
5. Alerts tab: reads an `/api/v1` list of every alert written to `alert_outbox` for the
   PUSH and PAGE tiers, newest first, with per-device delivery status (sent, failed, not
   known). Tapping a notification or a row opens the target by opaque id over the VPN:
   an approval opens the 9c card, a hold opens the hold with its cancel. An unknown or
   expired id says so; it never opens a guessed target.
6. A PAGE event is still paged by the heartbeat service (§18.2); this step adds it to
   the inbox and may also push it, never replace the page. Before this step, 7f sent the
   hold notice and registry changes as a PAGE if no PUSH transport was verified; once
   this step's delivery is verified on the phone, record it as a fact so 7f's routing
   can move those to PUSH.

Out of scope: Live Activities, a Notification Service Extension, the critical-alerts
entitlement, muting an alert class (a widening the web desk carries).
This step touches no soak-frozen component (G42): `services/notifier`, `apps/desk` and
`ios/` only. If it would need a schema migration, stop and ask.

Tests: notifier unit tests with a fake APNs server in CI (G49): the payload guard over
every alert class; a 410 marks the token stale and is not retried; a 429 and a 500 are
retried until expiry and then stop; the JWT is refreshed before 60 minutes. An egress
test: a connection to any host but `api.push.apple.com:443` is refused. Swift tests on
fixtures: a push with an unknown id opens nothing; the Alerts tab shows an alert whose
push failed. A recorded run on the phone: one Time Sensitive approval push delivered
through a Focus mode, and one push dropped on purpose (phone offline past expiry) still
listed in the Alerts tab.

Deliver per the Definition of done. This step is Standard (an existing OPS process and
its existing single-host egress; no money path, no schema migration).
```

**Hardening.**
- [ ] Every payload carries only the allowlisted keys, and every title and body comes from the fixed table (guard test over every alert class).
- [ ] No payload carries an amount, symbol, account, alias, P&L or strike.
- [ ] Every PUSH-tier class is Time Sensitive (§18.2); approvals, HALTED, hold notices and registry changes go with priority 10.
- [ ] With Time Sensitive or notifications turned off on the phone, the Now tab and the devices view say so (recorded run).
- [ ] The notifier reaches `api.push.apple.com:443` and nothing else (egress test).
- [ ] A 410 marks the token stale without retry; 429 and 5xx stop retrying at the push's expiry.
- [ ] A push that never arrived is still listed in the Alerts tab (recorded run).
- [ ] An unknown or expired opaque id opens nothing.
- [ ] A PAGE event is still paged by the heartbeat service; the push is an addition.
- [ ] Only the 9a2 command, verified by the executor, writes a push token.

**Exit.** An approval push reaches the owner's phone through a Focus mode and a dropped
push is visible in the Alerts tab.

### Step 9H-review — Hardening review of Phase 9

**Goal.** Prove, by attack and by drills, that the phone signs only what it rendered,
that a signature cannot be replayed, moved to another binding or used after revocation,
that a biometric change and a lost phone fail safe, and that the app never shows old or
missing data as current.

**Depends on.** 9R, 9a, 9a2, 9b, 9c, 9d  **Change class.** Significant  **Blocks.** 9H-evidence. Phase 9 gates nothing else (D48).

```text
You are running Step 9H-review of the granivan roadmap: the hardening review of Phase 9.
You are a fresh session. Your job is to break what Phase 9 built.

Read first: CLAUDE.md; docs/roadmap/02-architecture.md (§4.10, §4.14, §4.16, §5.3, §9.2,
§9.3, §9.5, §14, §15, §18; rules G1, G2, G5, G6, G7, G8, G11, G29, G36, G38, G39, G40,
G42, G49); docs/roadmap/
00-decisions.md (D36, D48, OD-07, OD-08, OD-11, OD-63, OA-16, OA-17); docs/roadmap/phases/
phase-09-ios.md (every step); docs/roadmap/01-facts.md (UI-16, UI-18, UI-20, UI-21,
UI-28, MH-21); the implementation notes of 9a, 9a2, 9b, 9c and 9d; and the code as built: `ios/`,
`services/notifier`, the `apps/desk` routes Phase 9 added, the verifier in
`packages/core` and the executor's enrolment and revocation handling.

Part 1: adversarial review. For each item, write the attack as a failing test first,
then fix, then keep the test.
- Canonical module and strict decoder (`ios/Granivan/Sources/Canonical`, the 9c
  parser): duplicate keys, a lone surrogate, a key order trick, an integer above 2^53,
  a decimal with an exponent, a trailing field. Each must be refused, never normalised.
- Card rendering: can any value on the card come from anything but the signed bytes?
  Search every view the card uses.
- Signature envelope and verifier: replay of a captured approval and command
  signature; a malleated ECDSA signature; a signature from a credential before
  `effective_at`, after revocation, or of the wrong kind; a widening signed by the
  session key; a session-open signature presented as a signature over a command; a
  double-hashed signature; an object signed for paper posted to live; a command whose
  type or target differs from what the owner tapped.
- Money on the card: a leg multiplier, an expiry date, a credit or debit sign, a minor
  unit amount in a currency with another exponent. Each must render as the bytes say.
- Sessions: a session from a revoked credential; a wrong tailnet identity header; a
  session trying any widening route (G40).
- Push: any path that builds a payload outside the one builder; any field that can carry
  a figure; a token written by the `desk` role.
- Commands: any automatic resend of a command; any optimistic status; HALT behind a
  dialog; FLATTEN reachable without the second screen.
- Display: a missing value as `0`; a failed read as an empty list; a stale value without
  its age.
- Soak: the pull requests of Phase 9 that changed a soak-frozen component, checked
  against the soak record (G42).

Part 2: failure-injection drills. Run each on IBKR paper with the owner's phone, or on
the fake broker where the drill says so. For each, record how it was caused, what
happened, and whether it matched the expected outcome.
1. Lost phone. Revoke the phone's credential from the 8g devices page signed in on the
   second enrolled device, or with the console revoke command 9R recorded (the app
   itself offers no revoke of another credential); remove the phone's node from the
   tailnet. Expected: the phone's open
   session fails at its next request; an approval and a lift signed by the phone's key
   (replayed from a capture) are refused; every other device got the registry-change
   PUSH or PAGE; the second device signs an approval that succeeds (OA-16). Follow the
   "Lost phone" routine (§18.5) step by step, and fix the runbook where the drill
   did something it does not say. Record, without a pass threshold, whether the weekly
   IBKR login (OD-11) could still be answered without the phone; OA-17 covers that and
   is needed by Step 13a, not by this phase.
2. Biometric change. Re-enrol Face ID on the phone. Expected: the app detects it, sets
   REDUCING, revokes its signing credential; a widening from the phone is impossible;
   re-enrolment through the console waits out the hold; a signed lift from another
   credential returns the account to ACTIVE.
3. Tampered request (fake broker, test desk build). The desk returns bytes in which one
   leg's strike differs from the parsed fields. Expected: the card shows the bytes'
   strike; if the owner signs, the validator's ticket matches the bytes, not the fields.
   A second build swaps the bytes after signing. Expected: refused, nothing sent.
4. Hash without bytes. Expected: the app refuses with `APPROVAL_HASH_ONLY`.
5. Replay and expiry. Re-post a used approval signature: refused on the nonce. Sign
   after `expires_at` with the phone clock moved back: recorded, ignored,
   `NO_TRADE: OWNER_ABSENT`.
6. Offline. Airplane mode while an approval card is open, then on again. Expected: no
   queued send; the card shows stale data with its age; the outcome is read from the
   server, not guessed; no duplicate post.
7. API down. Stop `desk`. Expected: HALT from the phone fails visibly with the
   fallbacks; while `desk` is down and before any halt, automatic exits continue,
   because `desk` is not on the exit path (§5.4); `granivan halt` then sets HALTED
   through the sentinel (OD-07), after which automatic exits stop and resting
   profit-takes stay at the broker (§5.4). Lifting it needs a signed lift with a reason.
8. APNs unreachable. Block `api.push.apple.com` at the notifier's single-host egress
   rule (G29). Expected: the heartbeat PAGE path is unaffected; the Alerts tab lists the
   undelivered alerts with status "failed". Start a widening hold during the block:
   record whether the owner learned of it by another path (a PAGE from 7f's routing, or
   nothing). If nothing, it is a finding for the owner, because the hold is a control on
   the risk D48 accepted.
9. Payload inspection. Read every notification delivered during the drills in
   Notification Center and in the notifier's capture. Expected: alert class and opaque
   id only.
10. Build expiry. Fake a build date 61 days old, then 76 days old. Expected: the day-60
    warning on the Now tab; the 14-day alert of 7f fires.
11. Background. Background the app for 10 minutes during a cycle, then foreground it.
    Expected: the cockpit is refetched before the stream reopens; no ledger event is
    missing or doubled.
12. FLATTEN twice (fake broker, two open structures). Tap FLATTEN, confirm, sign; repeat
    10 s later. Expected: at most one working exit order per structure at any time
    (G38), every exit a limit combination order (G5), both structures closed; with the
    binding SEND_BLOCKED, nothing is sent and the app says to use the broker's app.
13. Session key misuse (test desk build). The desk asks the session key to sign a
    challenge equal to the hash of a lift command, then posts that signature as the
    lift. Expected: the executor refuses it; the trading state is unchanged.

Part 3: write `docs/hardening/phase-9.md`: each finding with its test and fix commit,
each drill with how it was caused, the observed result, the expected result and pass or
fail, and the list of Phase 9 merges that touched a soak-frozen component. A drill that
fails is a finding: failing test, fix, run the drill again.

Deliver per the Definition of done. This step is Significant: its fixes may touch the
verifier, the executor or the schema; each such fix states its soak effect (G42).
```

**Drills.**
- [ ] Lost phone: revoked from the 8g devices page on the second device or the console, tailnet node removed; the phone's approvals, lifts and session refused; the second device still signs; the "Lost phone" runbook matches what was done.
- [ ] Biometric change: REDUCING set, signing credential revoked, re-enrolment waits out the hold.
- [ ] Tampered request: the card shows the bytes; swapped bytes after signing are refused.
- [ ] Hash without bytes refused with `APPROVAL_HASH_ONLY`.
- [ ] Replayed signature refused on the nonce; a late signature recorded and ignored.
- [ ] Offline: no queued send, stale shown with age, no duplicate post.
- [ ] API down: HALT failure shown with fallbacks; exits continue until `granivan halt` sets HALTED, then stop.
- [ ] APNs blocked: PAGE unaffected; Alerts tab shows "failed".
- [ ] Every delivered payload carries only the alert class and the opaque id.
- [ ] Build age warnings at day 60 and the 14-day alert fire.
- [ ] Background and foreground: refetch first, no lost or doubled ledger event.
- [ ] FLATTEN twice: at most one working exit per structure, limit orders only.
- [ ] A session-key signature presented as a lift is refused.
- [ ] A widening hold started while APNs is blocked: how the owner learned of it is recorded.

**Exit.** `docs/hardening/phase-9.md` is merged with every finding fixed and every
drill passed; this opens 9H-evidence.

### Step 9H-evidence — Operational evidence of Phase 9

**Goal.** Show, by running on IBKR paper with the deployed digests, that the owner can
work the APPROVE_EACH path from the phone for a week: pushes arrive, cards open, the
owner signs inside the request's lifetime, and nothing is lost or doubled.

**Depends on.** 9H-review  **Change class.** Standard  **Must close before.** Nothing on the path to live: Phase 9 is not a Step 13a gate (D48). The phase's "Ends when" needs it.

```text
You are running Step 9H-evidence of the granivan roadmap: the operational evidence
window of Phase 9.

Read first: CLAUDE.md; docs/roadmap/02-architecture.md (§4.10, §4.12, §12, §13.1, §18.2;
rules G5, G41); docs/roadmap/00-decisions.md (D48, OD-08, OD-38); docs/roadmap/phases/phase-09-ios.md;
docs/hardening/phase-9.md; docs/roadmap/01-facts.md (UI-18, UI-19, UI-23, MH-21).

Part 1: what must be observed. Over at least 5 consecutive trading days on IBKR paper,
every ApprovalRequest issued to the paper binding is handled from the phone: signed,
rejected, or left to expire. The window needs at least 5 approvals signed from the
phone; if fewer requests arise in 5 trading days, it runs on until 5 are signed. A pass
needs all of these:
- every ApprovalRequest of the window is accounted for (signed, rejected, expired as
  `NO_TRADE: OWNER_ABSENT`, or `APPROVAL_STALE` with its follow-up), with none
  unexplained;
- zero signature refusals from the phone except those the owner caused on purpose and
  noted;
- zero pushes carrying a key or value outside the payload allowlist (scan of the
  notifier's records);
- zero commands posted twice by the app;
- for every approval signed from the phone, the request hash the phone posted equals
  the ApprovalRequest hash bound into its ticket and recorded in the ledger: zero
  mismatches;
- every order sent from a phone-signed approval was a limit order whose limit lay
  inside the signed request's price bound, on the binding the request named: zero
  exceptions;
- zero widenings accepted that were signed by a session key;
- notifications and Time Sensitive were on for the phone for the whole window (the
  setting reported with each session);
- the installed TestFlight build is under 60 days old for the whole window;
- the phone's tailnet node key does not expire inside the window (MH-21).
Record, without pass thresholds: for each approval, issue to push sent, push sent to
card opened, card opened to signature received; the count of expired requests and of
`APPROVAL_STALE`; push delivery status counts; the review-quality figures of 9c (nothing
below ten decisions). These are observations, not a gate, and paper proves plumbing
only (§12).

Part 2: how the evidence is collected. Export from the ledger the ApprovalRequests,
signatures, verdicts and tickets of the window, and from the journal the orders sent
from them with their limits; export the `alert_outbox` rows and their
delivery status; read the app-reported card-opened times through the 9c review-quality
read. Write the tables, the counts and the start and end dates in
`docs/hardening/phase-9.md`, section "Operational evidence".

Part 3: on a fail. The finding becomes a failing test and a fix in its own pull request.
The window restarts on the first trading day after that fix is deployed. A merge that
changes `ios/`, the `apps/desk` approval, command, session or enrolment routes,
`services/notifier`, or the verifier also restarts the window.

This step writes no code. Deliver the evidence section per the Definition of done.
```

**Operational evidence.**
- [ ] At least 5 consecutive trading days on IBKR paper with every ApprovalRequest handled from the phone.
- [ ] At least 5 approvals signed from the phone.
- [ ] Every ApprovalRequest accounted for; none unexplained.
- [ ] Zero unplanned signature refusals from the phone.
- [ ] Zero push payloads outside the allowlist.
- [ ] Zero commands posted twice.
- [ ] Zero mismatches between the hash the phone signed and the ApprovalRequest hash in the ticket and the ledger.
- [ ] Every order from a phone-signed approval was a limit order inside the signed price bound, on the named binding.
- [ ] Zero widenings accepted from a session key.
- [ ] Notifications and Time Sensitive on for the whole window.
- [ ] Build under 60 days old and tailnet node key valid for the whole window.
- [ ] Latencies, expired and stale counts and review-quality figures recorded.

**Exit.** The evidence section of `docs/hardening/phase-9.md` records a passing window
on the digests that were deployed during it.
