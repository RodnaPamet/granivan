# Phase 8 — Trading desk (web)

> **Status: living design** — no step in this phase has started.

**Purpose.** Phase 8 turns desk v0 (Steps 1h and 4h) into the web desk the owner trades
from. It completes the view API to v1 with fixed streaming rules, forks the inflect UI
package as `@granivan/ui`, builds the first set of pages with a health strip on every
page, adds sessions and device management on the signing core of Step 4h, puts every
command of the command table behind server-computed controls, and adds the owner order
form of D52. It is built while the soak runs, because the soak needs only the API v0
and the signing v0 that Phases 1 and 4 already ship. Live stage 1 needs the desk's
controls and signing (Step 13a, gate 5), so this phase is on the path to live, not on
the path to the soak.

**Ends when.** The owner has run one full paper trading day from the desk only, with at
least one signed approval and one owner order, and 8H-evidence records it.

**Depends on.** 7H-evidence (the soak has started; this phase is built during it).
OA-18 for Step 8b1. Step 4h (owner signing v0 and desk v0 pages) and Step 1h (View API
v0) as built. Phase 6 runs during the soak beside this phase, so the steps that read
its records name them: 8d needs 6a (Merkle roots); 8e needs 6a, 6d, 6d2 and 6i (ledger
verify, accounting reports, licence register); 8f2 needs 6d and 6f (reports and the
owner-origin filters of the scoring readers). These Phase 6 steps are not yet in the
dependency lists of the step outline; this file adds them.

**On the critical path?** Gates live trading. Step 13a's gate 5 needs Steps 4h, 8a, 8d,
8e, 8f, 8f2, 8f3 and 8g merged and 8H-evidence closed.

## Before you start

**Soak note for every step.** Changes to `apps/desk` and `ios/` do not start a new soak
segment (G42). A step that also changes `services/validator`, `services/executor`,
`packages/core`, `packages/ledger`, `py/core`, `py/broker_ibkr`, `py/broker_alpaca`, `py/quant`,
`apps/worker` outside its model-slot directory, or the schema version (any migration)
does start one (G42; rule 4 of the outline).
Each prompt below says which of these it may touch. Such steps must merge before the
final unbroken soak segment of at least 4 weeks begins.

**Open decisions.**

| OD | Question | Default | Blocks |
| --- | --- | --- | --- |
| OD-35 | Web price charts | lightweight-charts 5.3.0 for price panes and payoff, with attribution (UI-4, UI-5); visx for risk matrix, Greeks and smile; TradingView Advanced Charts not used (UI-6) | none: default ships (Step 8c) |
| OD-36 | Shared types between the API and Swift | OpenAPI generated from Zod; Swift client generated from it, from the first endpoint | none: default ships (built in 1h; Step 8a completes it) |
| OD-63 | Widening hold | 10 minutes for every widening except a trade approval; PUSH to every credential; cancel from any session; length is a Mandate policy key | none: default ships (Steps 8f, 8g show the hold and its cancel) |
| OD-07 | Where HALT lives | database row read on every send, unreadable reads as HALTED, plus a narrow-only sentinel written by `granivan halt` | none: default ships (8H-review drills it) |
| OD-08 | Approval and ticket lifetimes | ApprovalRequest expires at min(issue + 10 min, end of the entry window); ticket 120 s after a valid signature | none: default ships (Steps 8d, 8f show the countdown) |
| OD-06 | What an UNKNOWN order blocks | the whole account while at most 4 structures are open; never ages out | none: default ships (Step 8e shows the UNKNOWN queue) |
| OD-11 | Weekly IBKR login | the owner taps; one slot, default Sunday 18:00 owner-local; deadline 19:45 ET Sunday; the desk shows "IBKR login n of m done" | none: default ships (Step 8d health strip) |
| OD-31 | Decision windows and blackouts | 10:15 and 14:30 ET on a full day; 10:15 and 11:30 ET on a 13:00 close; FOMC, CPI and jobs blackouts | none: default ships (Step 8d shows windows in ET with local time beside) |
| OD-50 | Licence readings per class and use | the table in `02-architecture.md` §16 | none for this phase: display to the owner is covered by the subscriber certification recorded in Step 6i (OA-12); the desk never feeds a non-display use |

**Owner actions.**

| OA | What | Needed by |
| --- | --- | --- |
| OA-18 | Written confirmation that inflect-compliance's BUSL-1.1 `packages/ui` may be relicensed into granivan | Step 8b1 (do not start it before this is done) |
| OA-16 | Harden the Apple ID that syncs the passkeys; enrol a second signing device | Done by Step 4h. Step 8g's device page and 8H-evidence record two enrolled credentials on two devices (13a gate 5) |
| OA-12 | Stay a personal, non-professional subscriber (certification recorded in Step 6i) | Steps 8c and 8e: display of market data on the desk rests on it |

**Facts this phase rests on.**

| Fact | What it binds here |
| --- | --- |
| UI-1 | inflect's stack versions and DataTable dependencies; the fork base for 8b1 |
| UI-2 | OpenAPI 3.1 from Zod with `@asteasolutions/zod-to-openapi` (MIT) |
| UI-3 | inflect's SSE route-handler and ledger-cursor pattern; long-lived streams block Playwright `networkidle` |
| UI-4, UI-5 | lightweight-charts 5.3.0: Apache-2.0 plus attribution; `createOptionsChart` for payoff; client-only |
| UI-6 | TradingView Advanced Charts is not available to a private VPN-only desk |
| UI-7, UI-8 | No permissive React component for payoff, smile or risk matrix; the UI renders arrays computed in `py/quant` |
| UI-9 | Route handlers stream; Safari buffers 1,024 bytes; proxies and compression buffer |
| UI-10 | No WebSocket in route handlers; SSE is the transport |
| UI-11 | EventSource: 6 per domain on HTTP/1.1, stream count on HTTP/2; cookie auth only; `Last-Event-ID` |
| UI-12 | Unknown whether the tailnet HTTPS proxy buffers SSE (measured in 8a and 8H-review) |
| UI-13 | A chain for one XSP expiry is a few hundred rows; inside DataTable's range |
| UI-22 | Passkeys for the native app need a public associated domain; the web desk uses passkeys on the tailnet name |
| UI-25, UI-26 | Swift generator maps `format: decimal` to `String` unless `typeOverrides` names the money schema; TypeScript clients from the same document |
| UI-27 | OpenBB, Ghostfolio and OpenAlgo are study references only (G33) |
| UI-28 | `ts.net` is on the Public Suffix List; renaming the tailnet or the machine orphans every passkey |
| MH-21 | Tailscale Serve is tailnet-only; certificates publish machine and tailnet names in Certificate Transparency, so the machine name must carry nothing identifying; node keys expire after 180 days by default |
| MH-11 | Every IBKR username needs a human 2FA tap; the health strip shows the weekly login state |
| MH-28 | The Mac cannot report its own death; the health strip's heartbeat cell shows the last ping, never "healthy" by itself |
| UI-18 | APNs is best effort; the hold notice must not depend on a PUSH alone |

Unknowns this phase measures: whether the chosen TLS terminator buffers SSE and how
Safari on macOS and iOS reconnects (UI-12; Step 8a probe, 8H-review drill); DataTable
render cost under live updates (no benchmark exists; Step 8b3 measures before any claim
of 1 Hz); whether Escape closes one overlay layer at a time (Step 8b3); whether a synced
passkey assertion completes from the 390 px phone browser over the tailnet (Step 8g
probe); the name and behaviour of the tailnet identity header that Tailscale Serve adds,
and whether a request can reach the desk without passing through Serve (no fact in
`01-facts.md`; Step 8g probe).

**Ported from.**

| What | From | Used in step |
| --- | --- | --- |
| OpenAPI generation idea; refuse stubs instead of emitting them | inflect-compliance `scripts/generate-openapi.ts`, `scripts/openapi-build.ts`, `src/lib/openapi` (REFERENCE) | 8a |
| API contract snapshot tests | inflect-compliance `tests/contracts/api-schemas.test.ts`, `tests/contracts/route-contracts.test.ts` (ADAPT; route list replaced) | 8a |
| Ledger-cursor SSE tail; two-flag teardown; take, terminal-state and wall-clock bounds | inflect-compliance `src/app/api/t/[tenantSlug]/agent-runs/[id]/stream/route.ts`, `src/lib/notifications/notification-sse.ts`, `src/lib/notifications/notification-bus.ts` (ADAPT; tenant code stripped) | 8a |
| Ledger-tail event feed with typed event contracts | inflect-compliance `src/app-layer/automation/automation-bus.ts`, `event-contracts.ts`, `events.ts` (ADAPT) | 8a |
| Default-deny perimeter; session-expiry signal; CSRF by `Sec-Fetch-Site`, no CORS | inflect-compliance `src/lib/auth/guard.ts`, `src/middleware.ts`, `src/lib/auth/session-expiry.ts`, `src/lib/security/admin-session-guard.ts`, `src/lib/security/cors.ts` (PATTERN, ADAPT) | 8a, 8g |
| `packages/ui` fork: tokens, primitives, icons, hooks, button variants, hit area | inflect-compliance `packages/ui` (including `src/components/ui/button-variants.ts`, `hit-area.ts`), `src/styles/tokens.css`, `src/components/ui` (ADAPT; METRO palette, next-intl copy, Google font import, undo toast, AnimatedNumber on live values stripped; formatters not taken) | 8b1 |
| Design-system guards rebuilt as invariants | inflect-compliance `tests/guardrails/token-css-integrity.test.ts`, `tests/guards/theme-flash-init.test.ts` (REFERENCE); `chart-animation-lock` and `chart-platform-foundation` guards skipped | 8b1 |
| Frame, chrome, page header with phone overflow, navigation as data, back destination | inflect-compliance `src/components/layout/AppShellFrame.tsx`, `TopChrome.tsx`, `MobileNavDrawer.tsx`, `PageHeader.tsx`, `PageActions.tsx`, `src/lib/nav/back-destination.ts` (ADAPT; tenant switchers and GRC routes stripped) | 8b2 |
| DataTable subset, virtualisation, filters, overlays, form fields, quantity input | inflect-compliance `src/components/ui/table/*`, `src/components/ui/filter/*`, `modal.tsx`, `sheet.tsx`, `confirm-dialog.tsx`, `form-field.tsx`, `src/lib/hooks/use-zod-form.ts`, `number-stepper.tsx` (ADAPT) | 8b3 |
| ChartFrame state model; heat scale; token-to-canvas colour bridge | inflect-compliance `src/components/ui/charts/chart-frame.tsx`, `packages/ui/src/components/ui/charts/use-heat-scale.ts`, `chart-3d.tsx` (`tokenColor` only) | 8c |
| lightweight-charts | github.com/tradingview/lightweight-charts, Apache-2.0 with attribution (dependency, pinned) | 8c |
| visx | github.com/airbnb/visx, MIT (dependency, pinned) | 8c |
| Configuration in force against committed (drift is not fallback) | inflect-compliance `src/lib/agentic/openshell/policy-drift.ts`, `pinned-release.ts` (PATTERN) | 8d |
| Cycle replay projection; refused proposals view; freshness resolver; KPI tiles; refusal code to display text | inflect-compliance `src/lib/agentic/run-step-projection.ts`, `run-labels.ts`, `src/app/t/[tenantSlug]/(app)/agents/runs/[runId]`, `src/app/t/[tenantSlug]/(app)/agents/quarantine`, `src/components/ui/freshness.ts`, `src/components/ui/kpi-filter-card.tsx`, `src/lib/agentic/proposal-refusal-keys.ts` (ADAPT, PATTERN) | 8d |
| Journal page with UNKNOWN queue first; truncation banner; timestamp tooltip; date presets | inflect-compliance `src/app/t/[tenantSlug]/(app)/admin/identity-write-journal/JournalClient.tsx`, `src/components/ui/TruncationBanner.tsx`, `timestamp-tooltip.tsx`, `src/components/ui/date-picker` (PATTERN, ADAPT) | 8e |
| Server-side sessions and revocation; auth security events; rate limiter core | inflect-compliance `src/lib/security/session-tracker.ts`, `src/lib/auth/session-revoked.ts`, `src/lib/auth/security-events.ts`, `src/lib/security/rate-limit.ts` (ADAPT, LIFT; NextAuth and tenancy stripped) | 8g |
| Ladder rung card; approval queue and ticket panel; mandate editor; VersionDiff with a structured parameter diff | inflect-compliance `src/components/admin/LadderRungCard.tsx`, `src/components/agentic/ProposalDiffPanel.tsx`, `.../tabs/SpendingAuthorityCard.tsx`, `src/components/ui/VersionDiff.tsx` (ADAPT, PATTERN) | 8f |
| HALT and FLATTEN controls and their timeline | inflect-compliance `src/app/t/[tenantSlug]/(app)/agents/[agentId]/AgentKillSwitchAction.tsx`, `StopMethods.tsx`, `tabs/KillSwitchTimeline.tsx` (PATTERN) | 8f |
| Playwright projects and isolated-state fixture | inflect-compliance `playwright.config.ts`, `tests/e2e/fixtures.ts` (ADAPT) | 8H-review |
| WebAuthn assertion bound to an order hash, with sign count | github.com/clearfills/clearfills `webauthn_verifier.py`, Apache-2.0 (idea only; the verifier already exists from 4h) | 8g, 8f2 |
| Approval seam: an approval opens a journal entry and never sends | inflect-compliance `src/app-layer/usecases/external-write-approval.ts` (PATTERN) | 8f2 |

### Register entries added after the phase reviews

The reviews of the phase files found points that had no decision id. The register
(`00-decisions.md`) now holds them. Where a step below says a point has no id, or tells
you to stop and ask the owner about it, read the entry first. Apply its recommended
default where "default may ship" is yes, and record that in the pull request.

| Id | Covers |
| --- | --- |
| OD-65 | The live brake and the soak freeze: Step 8f3 raises the brakes before the final soak segment |
| OD-76 | Owner order form: signature, quantity, rungs with no sender, small screens |

## Steps

| Step | Title | Depends on | Change class | Tag |
| --- | --- | --- | --- | --- |
| 8R | Re-baseline Phase 8 | 7H-evidence | Standard | pre-live |
| 8a | View API v1 and stream rules | 8R | Standard | pre-live |
| 8b1 | UI package fork and tokens | 8R, OA-18 | Standard | pre-live |
| 8b2 | Shells and navigation | 8b1 | Standard | pre-live |
| 8b3 | DataTable subset and overlays | 8b2 | Standard | pre-live |
| 8c | Charts and options views | 8b3 | Standard | pre-live |
| 8d | Cockpit, cycles, positions and risk pages | 8c, 8a, 6a | Standard | pre-live |
| 8e | Orders, journal, ledger and reconciliation pages | 8d, 6a, 6d, 6d2, 6i | Standard | pre-live |
| 8g | Sessions and device management | 8e | Significant | pre-live |
| 8f | Controls | 8g | Significant | pre-live |
| 8f2 | Owner order form | 8f, 6d, 6f | Significant | pre-live |
| 8f3 | Stage-1 brakes and the go record | 8f2, 5f, 7d2 | Significant; live-affecting | pre-live |
| 8H-review | Hardening review of Phase 8 | 8f3 | Significant | pre-live |
| 8H-evidence | Operational evidence of Phase 8 | 8H-review | Standard | pre-live |

8g comes before 8f on purpose: the controls of 8f need the session and step-up rules of
8g. The Phase 6 dependencies of 8d, 8e and 8f2 are in-soak steps; a Phase 8 step whose
Phase 6 dependency is not merged waits for it. 8a, 8b1, 8b2, 8b3 and 8c need no Phase 6
step.

### Step 8R — Re-baseline Phase 8

**Goal.** Bring this phase file in line with the code as built, the facts sheet and every
decision taken since it was written, before any step of the phase starts.

**Depends on.** 7H-evidence  **Change class.** Standard  **Open decisions.** OD-35, OD-36, OD-63, OD-07, OD-08, OD-06, OD-11, OD-31, OD-50

```text
You are implementing Step 8R of the granivan roadmap: Re-baseline Phase 8. This is a
documentation-only pull request. Change no code.

Read first: CLAUDE.md; docs/roadmap/02-architecture.md (sections 3.4, 4.10, 4.14, 4.16,
5.3 to 5.5, 9, 15, 16, 17, 18; rules G11, G19, G37, G38, G39, G40, G41, G42, G44,
G45); docs/roadmap/00-decisions.md
(D12, D13, D36, D48, D52; OD-06, OD-07, OD-08, OD-11, OD-31, OD-35, OD-36, OD-50, OD-63;
OA-12, OA-16, OA-18); docs/roadmap/phases/phase-08-desk-web.md (all of it);
docs/roadmap/01-facts.md (section "Desk UI", MH-11, MH-21, MH-28) and every file in
docs/facts/ written since this phase file was dated.

Open and compare each of these with what this phase file assumes. For each, write in
the pull request body: what the file assumes, what the code has, and the edit you made.
1. The View API v0 of Step 1h: the /api/v1 namespace, the OpenAPI generation script and
   its output path, the error envelope, the SSE ledger tail route and its event shape,
   the lint rule for G44, and the TLS terminator decision. Read the fact file 1h wrote
   on SSE through the terminator (time to first event, gap behaviour).
2. The desk v0 pages of Step 4h: enrolment, the ApprovalRequest card, signed lifts, the
   command inbox; the verifier library in packages/core and which processes call it;
   the owner_command table and its columns; how the acting process echoes what it
   verified; how the hold notice is shown; how the 4h session works (cookie only, or a
   server-side session row) and, if there is a row, in which database it lives (a
   migration of `granivan_live` is applied only with a promoted manifest, G31).
3. The command table as built: every command kind the executor, the validator signer
   and the updater accept, its class (narrowing, widening, closing, FLATTEN), who
   verifies it, whether a reason is required, and whether it is held. Compare with
   02-architecture.md section 9.3 and section 15. List every command in section 9.3 that
   has no verifier yet: AWAY(from, to) and leaving it early, unfreeze, ADOPT_POSITION,
   exit cancel and replace, mute an alert class, execution-ladder moves, slot demotion,
   release promotion and rollback, Mandate revisions, credential revocation, the
   OWNER_ORDER request kind. Steps 8f and 8f2 build on this list. Step 4h was to build
   these verifiers, and no Phase 8 step adds a verifier to a soak-frozen component:
   list every command still without one as a question for the owner, because Step 8f
   stops on it. Record how a
   credential revocation reaches `device_registry`: section 15 calls it narrowing and
   immediate, while section 3.4 lets an executor use the `registrar` role only "after
   verifying an enrolment or revocation signature"; if the code requires a signature
   for a revoke, raise it as a question for the owner, do not edit it.
   Also record whether `owner_command` has a unique idempotency key, whether the
   widening-hold policy key declares "longer" as its safe direction, and whether the
   hold re-checks at its end that the signing credential is unrevoked.
4. The trading-state store and triggers (4e), the Mandate and its tighten-operation list
   (4c), the reconciler's break and ADOPT_POSITION handling (5d), the updater's
   promotion object (7d), the PUSH transport fact of 7f, the tailnet ACL of 7b, the
   licence register of 6i, the Merkle roots of 6a, and the `origin` field on proposals
   and cycle records (6d).
5. The dev stack of Step 1a2: whether it runs the desk with the fake broker in both
   personalities and a replay clock, which Phase 8's end-to-end tests need.
6. Whether a projection of payoff points, smile and a risk matrix computed in py/quant
   already exists. Step 8c assumes it may have to add one.
7. Re-check in 00-decisions.md every OD and OA in this file's tables; update rows whose
   status changed. Re-read the facts named above; add any new fact that binds a step.

Edit this phase file where the code as built differs: step prompts, paths, names,
refusal codes, numbers and the soak note of each step. Do not change a step id. If a
difference would change a safety rule (who verifies a signature, what a session alone
may do, the hold, HALT's one tap, the order form's path through the Validator, or the
licence rules), do not edit it: stop and ask the owner, and list it in the pull request
body as a question.

Deliver per the Definition of done. This step is Standard (documentation only).
```

**Hardening.**
- [ ] Every contract, table and route the phase assumes is listed in the pull request body with its real path, or marked missing.
- [ ] The list of commands from §9.3 without a verifier is complete and copied into the prompts of 8f and 8f2.
- [ ] Every OD and OA row in "Before you start" matches 00-decisions.md as of the merge date.
- [ ] No step id changed; no code changed (the diff touches only this file).
- [ ] Any difference that touches a safety rule is raised as a question, not edited.

**Exit.** The phase file matches the code as built, and the pull request body lists every difference found and every question for the owner.

### Step 8a — View API v1 and stream rules

**Goal.** The view API becomes a finished contract that two clients can rely on: every
operation the web desk calls, and every operation the Swift client will call, is
documented with full schemas and none is a stub. The one live stream per tab follows
fixed rules that survive Safari, the TLS terminator and reconnects. Phase 9 re-bases
against this step.

**Depends on.** 8R  **Change class.** Standard  **Open decisions.** OD-36 (default ships)

```text
You are implementing Step 8a of the granivan roadmap: View API v1 and stream rules.

Read first: CLAUDE.md; docs/roadmap/02-architecture.md (sections 4.1, 9.1, 9.2, 9.5,
16; rules G1, G18, G35, G36, G44, G49); docs/roadmap/00-decisions.md (D13, OD-36);
docs/roadmap/phases/phase-08-desk-web.md ("Step 8a"); docs/roadmap/01-facts.md (UI-2,
UI-3, UI-9, UI-10, UI-11, UI-12, UI-25, UI-26) and the fact file Step 1h wrote on SSE
through the terminator; port sources in inflect-compliance: scripts/generate-openapi.ts,
scripts/openapi-build.ts, tests/contracts/route-contracts.test.ts,
src/app/api/t/[tenantSlug]/agent-runs/[id]/stream/route.ts,
src/lib/notifications/notification-sse.ts, src/lib/notifications/notification-bus.ts,
src/app-layer/automation/automation-bus.ts, src/app-layer/automation/event-contracts.ts,
src/app-layer/automation/events.ts (the ledger-tail event feed: typed event contracts
for the stream topics), src/lib/auth/session-expiry.ts,
src/lib/auth/guard.ts; and the code as built: apps/desk (the /api/v1 handlers, the
OpenAPI script, the SSE ledger tail of 1h, the lint rule for G44), packages/core (the
Zod schemas and the money type).

Before you change anything, check that the /api/v1 namespace, the OpenAPI generator,
the error envelope and the SSE ledger tail of Step 1h exist as this prompt assumes, and
that the TLS terminator is the one the 1h fact names. If one differs, stop and report
the difference. Do not build around it.

1. Client operation manifest. Add `apps/desk/api-clients.json` with two lists: the
   operations the web desk calls (generated by a script that reads the typed client
   calls in apps/desk; never hand-kept) and the operations the Swift client will call
   (a committed list from the Phase 9 page list in 02-architecture.md section 9.6: Now,
   Approvals, Positions, Alerts, More; Step 9R maintains it). A contract test fails if
   an operation in either list is missing from the OpenAPI document, has no request or
   response schema, carries an `x-stub` marker, or returns an untyped body. A route
   under /api/v1 that no list names fails too, so dead operations do not pile up.
2. Money on the wire. A contract test walks the OpenAPI document and fails on any
   field of the money, price, quantity, rate or IV schemas that is a JSON number
   (02-architecture.md section 4.1), and on any money object that has no ISO 4217
   currency beside its amount (G1). It also fails on any field that can carry an account
   number: the desk sees and serves the account alias only (G37). Every object on the
   order path carries `binding` (section 4.1). The money schema has one name so the Swift
   generator can map it to `Foundation.Decimal` with `typeOverrides` (UI-25). Add
   snapshot tests over the command and cockpit operations (port the idea of inflect's
   route-contracts test; replace its route list).
3. One multiplexed stream per tab at `/api/v1/stream`, served over HTTP/2 at the TLS
   terminator (02-architecture.md section 9.2; on HTTP/1.1 a browser allows only 6
   streams per domain, UI-11). Rules, each a named constant:
   a 2,048-byte comment preamble at stream start (Safari buffers 1,024 bytes, UI-9);
   headers `Cache-Control: no-cache, no-transform` and `X-Accel-Buffering: no`;
   compression off on this route; a heartbeat comment every 15 s; every event carries
   `projection` and `seq`; authentication by the session cookie only (UI-11). Topics:
   ledger-derived (cycles, journal and orders, positions, trading state, approvals,
   alerts, device registry changes, holds) and latest-value (quotes and marks, health).
   Every quote and mark carries its `src`, licence class, event time and receipt time
   (G17, G19). IBKR-class market data is never a stream topic: it prices and places
   orders at IBKR only (section 16).
4. Resume. `Last-Event-ID` resumes only ledger-derived topics, from the ledger
   sequence. Latest-value topics send a full snapshot of every subscribed key on every
   connect and never replay. If the requested seq is older than the retained window,
   the server sends one `reset` event and closes; the client refetches every view and
   reconnects without `Last-Event-ID`. The retained window is a named constant (start:
   the last 24 hours of ledger-derived events, design value). A failed ledger read
   sends an error event and closes; it never sends an empty list (G18).
5. Stream bounds and teardown. Port inflect's two-flag teardown: one flag for the
   heartbeat timer, one for the subscription; bound each stream by wall clock
   (re-connect after a named maximum, start 30 minutes; the route's `maxDuration` is
   set above that bound, because a streamed response ends at `maxDuration`, UI-9) and
   close it on SIGTERM. A
   session that expires or is revoked ends the stream with a `session_ended` event; the
   client then blanks every live figure and shows "session ended", never the last
   numbers (port session-expiry).
6. Client side. One stream client module in apps/desk. It marks the stream stale when
   no event or heartbeat arrives for 45 s (three heartbeats, named constant) and shows
   the age on every live figure. It never retries a command over the stream; commands
   are single POSTs (Step 8f). Reconnect uses the browser's EventSource behaviour plus
   `Last-Event-ID`.
7. Perimeter. Port the default-deny pattern: a short public list (health, sign-in), no
   machine callers, and a test that every /api/v1 route except the public list refuses
   a request without a session in every HTTP method. HALT's POST is tested end to end
   through the middleware.
8. Probe (paper probe, never in CI, G49). The owner runs it by hand from Safari on
   macOS and on iOS over the tailnet, through the chosen terminator; you cannot run it
   from this session. Write docs/facts/<date>-sse-terminator-v1.md with the procedure
   and empty result fields: time to first event with and without the preamble, whether
   heartbeats arrive on time, whether a 2-minute network drop resumes with
   `Last-Event-ID`, and whether HTTP/2 is negotiated. The owner fills the results
   before merge; the hardening item stays unticked until then. If the terminator
   buffers, do not change the terminator or its settings in this step: record it, list
   it in the pull request body as a question for the owner (Caddy settings or a change
   of terminator), and name it as a blocker for 8H-review.

Out of scope: new pages (8b2 onwards), commands (8f), chart data (8c). Soak: this step
changes apps/desk only and starts no soak segment. If it needs a projection that a
soak-frozen component must write, stop and report.

Tests: contract tests (manifest, no stubs, no money numbers, snapshot tests) in CI;
stream tests against a real Postgres with the 1a2 dev stack: preamble length, header
values, heartbeat timing on an injected clock, resume from a seq inside the window,
reset for a seq outside it, latest-value snapshot on connect, error event on a failed
ledger read, `session_ended` on revocation, teardown leaves no timer (assert active
handles return to baseline). Playwright on the dev stack with a WebKit project. The
terminator probe is a paper probe recorded as a fact.

Deliver per the Definition of done. This step is Standard (no money path, no migration,
no new security boundary).
```

**Hardening.**
- [ ] An operation used by the desk but missing from the OpenAPI document fails CI; so does an `x-stub` operation and an untyped response.
- [ ] A money field typed as a JSON number anywhere in the document fails CI; so does a money object without a currency and any field that can carry an account number (G1, G37).
- [ ] The stream sends 2,048 bytes of comment before the first event, sets both no-buffering headers and is not compressed (asserted on the raw response); the probe records whether HTTP/2 is negotiated at the terminator.
- [ ] Resume from a seq inside the window delivers every missed ledger event once and in order; a seq outside the window yields exactly one `reset`.
- [ ] Quotes and marks send a full snapshot on every connect and are never replayed; each carries `src` and licence class, and no IBKR-class value is a stream topic.
- [ ] A failed ledger read produces an error event, never an empty list.
- [ ] A revoked session ends the stream and the client blanks live figures within one heartbeat interval.
- [ ] After 100 open and close cycles no heartbeat timer or subscription remains.
- [ ] Every /api/v1 route outside the public list refuses an unauthenticated request in every method.
- [ ] The terminator probe is recorded as a fact file with time to first event and gap behaviour.

**Exit.** The client manifest test and the stream tests are green, and the terminator probe is recorded as a fact.

### Step 8b1 — UI package fork and tokens

**Goal.** granivan owns its design system: a one-time fork of inflect's `packages/ui` as
`@granivan/ui`, with a dark-first token set carrying trading meanings, one JSON source
that emits both CSS variables and a Swift colour asset, and a self-hosted font. Nothing
on the desk loads a third-party resource.

**Depends on.** 8R; OA-18 done  **Change class.** Standard  **Open decisions.** none

```text
You are implementing Step 8b1 of the granivan roadmap: UI package fork and tokens.

Do not start until the owner has completed OA-18 (written confirmation that the
BUSL-1.1 packages/ui of inflect-compliance may be relicensed into granivan). Read the
record of that answer first: a file in docs/decisions/ or the owner's written answer
given to you in this session. If neither exists, or it says no, stop. Quote the answer
and the licence it allows in the pull request body.

Read first: CLAUDE.md; docs/roadmap/02-architecture.md (sections 9.5, 10; rules G29,
G30, G33, G35, G36); docs/roadmap/00-decisions.md (D12, D13, OA-18);
docs/roadmap/phases/phase-08-desk-web.md ("Step 8b1"); docs/roadmap/01-facts.md (UI-1,
UI-27); docs/roadmap/port-inflect/part-d-operator-interface.md (section "Design system,
number formatting and charts", its "Do not port" list and its lessons); port sources in
inflect-compliance: packages/ui, src/styles/tokens.css, tailwind.config.js,
src/components/theme, src/lib/theme-constants.ts, src/lib/design/status-tone.ts,
packages/ui/src/components/ui/icons, src/components/icons/iconMap.ts,
packages/ui/src/components/ui/button-variants.ts, packages/ui/src/components/ui/hit-area.ts,
tests/guardrails/token-css-integrity.test.ts, tests/guards/theme-flash-init.test.ts;
and the code as built: apps/desk (the desk v0 primitives of 1h and 4h), packages/core
(the formatter module and the display vectors of 0b2).

Before you change anything, check that the desk v0 primitives, the formatter module and
the display vectors exist as this prompt assumes. If one differs, stop and report.

1. Fork. Copy inflect's packages/ui once into packages/ui and name it @granivan/ui.
   Write the licence the OA-18 answer allows into its package.json and a NOTICE file
   naming the source commit. No hash-sync, no upstream-first policy. Strip: next-intl
   default copy, the METRO palette and every legacy, nav-band and process-canvas token,
   the glass-card and gradient recipes, the Dub-leftover icon families, `use-celebration`,
   the undo toast, AnimatedNumber, optimistic-update hooks, and inflect's number and
   currency formatters (granivan's formatter module from 0b2 and 1h is the only one; a
   lint rule forbids a second).
2. Tokens. One JSON source, packages/ui/tokens/tokens.json, emits (a) CSS variables
   mapped into Tailwind 4 and (b) a Swift asset catalogue colour set
   (ios/Granivan/Assets.xcassets/Colors, written by a script, committed; ios/Granivan
   may not exist before Phase 9: write the colour set with its Contents.json files at
   that path anyway, and Phase 9 adopts it). Semantic
   tokens: profit, loss, flat; bid, ask; buy, sell; ITM, ATM, OTM; paper and live;
   trading states ACTIVE, REDUCING, HALTED, FROZEN; journal states (UNKNOWN and
   RECONCILED each with its own tone, never a neutral grey); quote quality ok, stale,
   unavailable, indicative; and one HALT colour. Dark is the default with a light
   mirror and a colour-blind theme (no red and green pair carries meaning alone).
   Every token ships with a fallback.
3. Status tones. Port status-tone as one function mapping each state above to a token
   triple and a text label; export its map as JSON for Swift. Button variants: add buy,
   sell and approve variants to the ported button-variants; the HALT button looks unlike
   the destructive variant (its own token, shape and label); the ported hit-area helper
   sets the tap-target minimums 8b2 uses.
4. Font. Self-host the font files under apps/desk/public/fonts; remove every remote
   @import. A test loads each desk page in Playwright and fails on any request to a
   host other than the desk's own.
5. Guards, rebuilt as invariants (G35): every referenced CSS variable is defined; no
   colour literal in components or chart files (the population is found by glob and
   must not be empty); the theme renders from a cookie on the server with no flash; the
   HALT token is used only by the HALT component (a lint rule). Do not port
   chart-animation-lock or chart-platform-foundation: they conflict with Step 8c's two
   chart engines.
6. Re-point desk v0 at @granivan/ui. No page changes its behaviour; HALT stays in every
   page header.

Out of scope: shells and navigation (8b2), tables and overlays (8b3), charts (8c).
Soak: apps/desk, packages/ui and ios/ only; no soak segment starts. packages/ui is not
packages/core.

Tests: unit tests for the token emitter (CSS and Swift outputs from one JSON, golden
files); contrast checks for every text and background pair in each theme at WCAG AA;
the four guards above; a rendered test that each status maps to a distinct label and
token; a Playwright check that no page makes a third-party request; the existing desk v0
end-to-end tests stay green.

Deliver per the Definition of done. This step is Standard (UI only, no money path).
```

**Hardening.**
- [ ] The package carries the licence OA-18 allows and a NOTICE naming the source commit.
- [ ] A second number formatter in packages/ui or apps/desk fails lint.
- [ ] The CSS variables and the Swift colour set are generated from one JSON file; a hand edit of either output fails CI.
- [ ] Every referenced CSS variable is defined; removing one fails the guard.
- [ ] The HALT colour appears only in the HALT component; using it elsewhere fails lint.
- [ ] UNKNOWN, RECONCILED and HALTED each render a distinct label, never colour alone.
- [ ] No desk page requests a host other than the desk's own.
- [ ] The colour-blind theme passes the same contrast checks as the default theme.

**Exit.** Desk v0 runs on `@granivan/ui` with the new tokens, the font is served locally, and the guards are green.

### Step 8b2 — Shells and navigation

**Goal.** Every desk page sits in one frame where the PAPER or LIVE badge, the trading
state and HALT are always visible, navigation follows the page list, and no keystroke
can reach a widening command. The viewport rules (1280×800 target, read-only below
1024 px, the 390 px emergency set) are fixed in the shell, not page by page.

**Depends on.** 8b1  **Change class.** Standard  **Open decisions.** none

```text
You are implementing Step 8b2 of the granivan roadmap: Shells and navigation.

Read first: CLAUDE.md; docs/roadmap/02-architecture.md (sections 9.3, 9.5, 9.6; rules
G35, G36, G40, G44); docs/roadmap/00-decisions.md (D36, D52);
docs/roadmap/phases/phase-08-desk-web.md ("Step 8b2"); docs/roadmap/01-facts.md (UI-13);
docs/roadmap/port-inflect/part-d-operator-interface.md (section "Desk frame, navigation,
data client, live streams, phone layout and i18n"); port sources in inflect-compliance:
src/components/layout/AppShellFrame.tsx, src/components/layout/TopChrome.tsx,
src/components/layout/environment-badge.tsx, src/components/layout/MobileNavDrawer.tsx
(the READ_ONLY and EMERGENCY navigation), src/components/layout/PageHeader.tsx,
src/components/layout/PageActions.tsx, src/components/layout/PageActionsMenu.tsx,
src/components/layout/nav-item.tsx, src/lib/nav/back-destination.ts,
src/lib/nav/use-guarded-push.ts, src/lib/security/safe-url.ts, src/i18n.ts; and the
code as built: apps/desk (the 1h root layout, the HALT button, the CSP nonce plumbing),
packages/ui (Step 8b1).

Before you change anything, check that the HALT button of 1h is in every page header,
that the CSP nonce plumbing exists, and that @granivan/ui is in place. If one differs,
stop and report.

1. Frame and chrome. Port AppShellFrame and TopChrome without tenant or org switchers.
   The chrome always shows: the binding badge (PAPER or LIVE, loud, from the server), the
   trading state per account (ACTIVE, REDUCING, HALTED with its widest scope), and HALT.
   An account is named by its alias, never its number (G37). Paper and live live in
   separate databases (G41): every view carries its `binding`, and a figure whose
   binding differs from the page's badge is not rendered (it shows "—" with the reason).
   HALT stays one tap, no reason, no confirmation, no signature (section 9.3). A rendered
   test proves the frame renders HALT on every route, including error and loading pages.
2. Navigation as data. One nav table: cockpit, approvals, positions, orders, cycles,
   reconciliation, controls, ops, releases, devices (the first set of section 9.6). Later
   pages (risk, mandate, strategies and cohorts, models, library, ledger and reports,
   calendar) are entries that stay hidden until their step adds the page; a hidden entry
   has no route. Gates read server-computed affordances, never a role table.
3. Page header and actions. Port PageHeader and PageActions. Destructive and stopping
   actions (HALT, FLATTEN, close a structure) are never in the "⋯" overflow menu: make a
   destructive OverflowAction a type error and add a rendered test.
4. Keyboard. No command palette and no global hotkeys in v1. A lint rule forbids keydown
   or keyup listeners on document or window in apps/desk and packages/ui; local key
   handling inside a focused list or form is allowed. No keyboard path may reach a
   widening command: a test walks the command buttons and asserts none has an
   accesskey or a registered shortcut.
5. Viewport. The shell exposes one viewport mode from a media query: FULL (1024 px and
   up; layouts target 1280×800), READ_ONLY (below 1024 px), and an EMERGENCY set at
   390 px. In READ_ONLY the shell hides every command control except HALT, the narrowing
   commands of section 9.3 and the approval card's approve and deny. The cockpit, the
   approvals page and HALT render at 390 px without clipping. The owner order form is
   never rendered below 1024 px (D52). Tap targets are at least 24 px, and 44 px for
   HALT and FLATTEN.
6. Back destinations and links. Port back-destination (rewrite its tables for desk
   routes) and the guarded push that re-issues a dropped row navigation once. Port the
   safe href sanitizer: refuse javascript:, data:, vbscript: and file: links; external
   links get noopener noreferrer.
7. Strings. next-intl with one English catalogue; no literal strings in components
   (a lint rule over new files). No Bulgarian catalogue, no locale switcher.

Out of scope: tables and overlays (8b3), the pages' content (8d onwards). Soak: apps/desk
and packages/ui only; no soak segment starts.

Tests: rendered tests for the frame (HALT present on every route in the nav table and on
error pages), the overflow type error (a compile-fail fixture), the lint rules (fixtures
that must fail), the viewport modes (Playwright at 1280×800, 1000×800 and 390×844:
which controls are present), the href sanitizer (each refused scheme, with control
characters inserted), back destinations.

Deliver per the Definition of done. This step is Standard (UI only).
```

**Hardening.**
- [ ] HALT renders in the header of every route, including error and loading states.
- [ ] Putting HALT or FLATTEN into the overflow menu is a type error.
- [ ] A global keydown listener in apps/desk or packages/ui fails lint; no command button has a shortcut.
- [ ] At 1000 px width no widening control is present except the approval card's approve; at 390 px the cockpit, approvals and HALT render with no clipped control.
- [ ] The order-form route is absent below 1024 px.
- [ ] A `javascript:` link with an embedded tab or newline is refused by the sanitizer.
- [ ] The binding badge reads the server's binding; a missing value renders "—" with a reason, never PAPER by default.
- [ ] A paper figure is never rendered under a LIVE badge or the reverse (a fixture with mixed bindings renders "—"); no page shows an account number.

**Exit.** The desk frame, navigation and viewport modes are merged with their rendered and Playwright tests green.

### Step 8b3 — DataTable subset and overlays

**Goal.** The desk has the list and form building blocks the pages need, taken from
inflect where the code is sound and rebuilt where it is not: a DataTable subset with legs
as sub-rows and virtualisation above 1,000 rows, URL-synced filters, Modal, Sheet and a
ConfirmDialog with a pending guard, and form fields, including a tick-aware decimal input
built new. At least half of the desk is new code; this step takes only what fits.

**Depends on.** 8b2  **Change class.** Standard  **Open decisions.** none

```text
You are implementing Step 8b3 of the granivan roadmap: DataTable subset and overlays.

Read first: CLAUDE.md; docs/roadmap/02-architecture.md (sections 4.1, 9.5; rules G1,
G8, G18, G35, G36); docs/roadmap/phases/phase-08-desk-web.md ("Step 8b3");
docs/roadmap/01-facts.md (UI-1, UI-13);
docs/roadmap/port-inflect/part-d-operator-interface.md (section "UI primitives: data
tables, filters, overlays and forms", its "Do not port" list and its lessons); port
sources in inflect-compliance: src/components/ui/table/data-table.tsx, table.tsx,
sort-rows.ts, types.ts, virtual-table-body.tsx, src/components/ui/filter/filter-context.tsx,
src/lib/filters/url-sync.ts, src/components/ui/modal.tsx, src/components/ui/sheet.tsx,
src/components/ui/confirm-dialog.tsx, src/components/ui/form-field.tsx,
src/components/ui/input.tsx, src/lib/hooks/use-zod-form.ts,
src/components/ui/number-stepper.tsx (quantity only; see what to avoid for prices),
tests/rendered/data-table-row-memoization.test.tsx; and the code as built: apps/desk
(the desk v0 DataTable subset of 1h), packages/ui (8b1, 8b2), packages/core (money,
price and tick types; the session table reader).

Before you change anything, check that the 1h DataTable subset, the money and tick
types in packages/core and the shell of 8b2 exist as this prompt assumes. If one
differs, stop and report.

1. DataTable. Extend the 1h subset: controlled sort (the sort key equals the displayed
   value; nulls last; stable; money compared as decimals, never floats); aligned
   sub-rows (a structure is the parent row, its legs the sub-rows); row selection by
   checkbox, click opens the inspection sheet; virtualisation above 1,000 rows only,
   behind one wrapper; signed-number cells from the formatter module, following the
   display rules of section 9.5: a signed value always carries `+` or `−`, a loss in a
   table also in parentheses, tabular figures in every numeric cell, each Greek at its
   fixed precision, no animated digits on live values. Memoize every
   state slice; rows get snapshot props. Every feature is tested on both the standard
   and the virtual renderer. Do not use DataTable as a live option chain (Step 8c).
2. Throughput. There is no benchmark for DataTable under live updates. Add one: 500
   rows, one row changing every 200 ms for 60 s on the dev stack; record renders per
   update and dropped frames in the implementation note. Make no claim of 1 Hz or
   faster updates beyond what it measures.
3. Filters. Port the filter context and URL sync. Ranges on delta and IV are decimal
   tokens, never integers. Saved views are keyed by the account alias, never a tenant.
4. Overlays. Modal (forms), Sheet (inspect beside a list), Popover (row menus) and one
   ConfirmDialog primitive with typed confirmation. Every command button disables while
   pending, blocks dismiss while pending, stays open on failure with the server's reason,
   and sends an idempotency key (a UUIDv7 per press). A dialog never auto-retries.
   Test that Escape closes one layer at a time (inflect never verified it).
5. Form fields. Port FormField, Input and useZodForm with an unsaved-changes guard. The
   client Zod schema is a convenience; the server schema decides. A lint rule requires
   every input in apps/desk to be inside a FormField.
6. Quantity input on the NumberStepper shell: integers only, commit on Enter or blur,
   Escape reverts, out of range is an error, never a silent clamp.
7. Decimal input, built new. Money and price entry as a decimal string parsed into the
   packages/core money type; rounds to the instrument's tick ladder only on an explicit
   action and shows the rounding; no float arithmetic, no per-keystroke emit, decimal
   keypad on iOS Safari. Missing renders as empty with a reason, never 0.
8. Small primitives: toggle group, tab strip, accordion, copy button for order and
   client-order ids, TruncationBanner (a capped list always says it is capped and by
   how much), date pickers with America/New_York session presets from the session table
   (today's session, this week, since last expiry), and a timestamp tooltip showing
   event time and receipt time in ET with local time beside, with a ticking clock.

Do not port: the undo toast, optimistic updates, the integer NumberStepper for prices,
the command palette, the hotkey policy, AnimatedNumber. Soak: apps/desk and packages/ui
only; no soak segment starts.

Tests: rendered tests for sort (nulls last, decimal compare with a value that differs
between float and decimal), sub-rows on both renderers, virtualisation threshold, the
render-count test with a control counter, filters round-tripping through the URL, the
pending guard (double click sends one request with one idempotency key), Escape per
layer, the quantity and decimal inputs (every display vector from 0b2 that applies, a
sub-tick value, a pasted value with a thousands separator refused), date presets across
a DST change. The throughput benchmark runs on the dev stack and is recorded, not gated.

Deliver per the Definition of done. This step is Standard (UI only).
```

**Hardening.**
- [ ] Sorting money uses decimal comparison; a pair that sorts differently as floats is in the test.
- [ ] Signed cells carry `+` or `−`, losses in tables are also in parentheses, and numeric cells use tabular figures (section 9.5).
- [ ] Every table feature passes on both the standard and the virtual renderer.
- [ ] A double click on a pending command button sends one request with one idempotency key.
- [ ] A failed command leaves the dialog open with the server's reason; nothing retries.
- [ ] Escape closes only the top overlay.
- [ ] The decimal input never emits a float and never shows 0 for a missing value.
- [ ] A capped list always shows the truncation banner with the count.
- [ ] The throughput benchmark result is recorded in the implementation note.

**Exit.** The table, filter, overlay and form primitives are merged with rendered tests green and the benchmark recorded.

### Step 8c — Charts and options views

**Goal.** The desk can show price panes, payoff at expiry, a risk matrix, Greeks and the
volatility smile, each from numbers computed in `py/quant`, never in the browser. The
chain view shows exactly what a cycle saw, plus a current read no fresher than 5 s with
its age. It places no orders.

**Depends on.** 8b3  **Change class.** Standard  **Open decisions.** OD-35 (default ships)

```text
You are implementing Step 8c of the granivan roadmap: Charts and options views.

Read first: CLAUDE.md; docs/roadmap/02-architecture.md (sections 2 principle 11, 4.3,
4.4, 9.5, 9.6, 16; rules G14, G15, G17, G19, G33, G42, G45); docs/roadmap/00-decisions.md
(OD-35, OD-50, OA-12, D52); docs/roadmap/phases/phase-08-desk-web.md ("Step 8c");
docs/roadmap/01-facts.md (UI-4, UI-5, UI-6, UI-7, UI-8, UI-13); port sources in
inflect-compliance: src/components/ui/charts/chart-frame.tsx,
packages/ui/src/components/ui/charts/time-series-chart.tsx, use-tooltip.ts,
use-heat-scale.ts, chart-legend.tsx, chart-3d.tsx (the tokenColor resolver only); and
the code as built: apps/desk, packages/ui, the /api/v1 cycle and snapshot operations,
the stream of 8a, and whatever 8R found for a payoff, smile and risk-matrix projection.

Before you change anything, check that a recorded Snapshot's chain slices can be read
through /api/v1 with their src, licence, event time, receipt time and quality, and
whether a projection of payoff points, smile points and a risk matrix exists. If the
snapshot read differs, stop and report. If the projection is missing, read point 5.

1. Engines (OD-35 default). lightweight-charts 5.3.0, pinned exactly, in a 'use client'
   component loaded lazily: price panes with createChart and addPane, payoff with
   createOptionsChart (price on the horizontal axis), fill markers with
   createSeriesMarkers (UI-5). Keep `attributionLogo` true and show the NOTICE text, naming
   TradingView as the creator, on the desk's About page (UI-4). visx, pinned, for the risk matrix (underlying move × IV
   move, each cell with its number and a diverging scale centred on zero), Greeks by
   strike and the smile (numeric x axis). Do not use TradingView Advanced Charts (UI-6).
   Port ChartFrame's loading, empty, error and ready states and its min-height box; an
   error never looks like an empty chart. Colours come from tokens through the
   token-to-canvas resolver; no hex literal.
2. Numbers as text. Every chart has a text table beside it with the same numbers:
   maximum loss, maximum profit and break-evens read from the Verdict (G14), never
   recomputed in the browser. A missing value renders "—" with a reason. Live series
   never animate; money series use linear curves. A chart engine takes JavaScript
   numbers for plotting only: every figure shown as text (table, tooltip, axis label of a
   money value) is formatted from the decimal string of the API by the 0b2 formatter,
   never from the chart's float (G1).
3. Chain view. It renders a recorded Snapshot's chain slices (content-addressed, so the
   cycle drill-down shows exactly what the Analyzer saw) and, beside them, a current
   read refreshed at most every 5 s, from the latest-value quotes topic of 8a, showing
   its age and quality. There is no per-cell live quote store and no tick-rate grid.
   The chain view has no order button, no ticket prefill and no link to the order form;
   owner orders go only through Step 8f2's form (G45). The chain for one XSP expiry is a
   few hundred rows (UI-13), so the 8b3 DataTable serves it.
4. Licence classes. Every displayed market-data value shows its src and licence class.
   The desk shows decision-snapshot classes (ALPACA_BROKERAGE, THETADATA where cleared,
   PUBLIC, OWN). It never shows IBKR-class market data outside an order's own record
   (an ApprovalRequest's net limit and price bound are part of that record). Display to
   the owner rests on the subscriber certification recorded in Step 6i (OA-12). Nothing
   on the desk exports chart data: there is no download of chain or quote data.
5. Projection. Payoff points, smile points and the risk matrix come from py/quant. The
   desk zone can reach only its database, so the worker must write them as a projection
   per candidate and per open structure. If 8R found that projection, read it. If not,
   add it: a quant function with golden tests (G15: a known worst case and a sign check)
   and a worker job that writes it. The projection is built only from decision-snapshot
   classes and `OWN` records, never from an IBKR-class value, and carries the licence
   classes of its inputs (G19). Both are soak-frozen components (G42): the pull
   request then states that it starts a new soak segment, and the step is scheduled
   before the final segment.

Out of scope: candles from IBKR data, drawing tools, indicators, a 3D surface, any order
entry. Soak: apps/desk only unless point 5 applies.

Tests: rendered tests for each ChartFrame state; a test that every chart's text table
matches its data; a test that the chain view renders a recorded snapshot byte for byte
from its hash and that the current read shows its age and turns stale after 5 s without
an update; a guard test that no component under the chain view imports the order form
or a command client; a guard test that no IBKR-class field reaches a chart; golden and
sign tests in py/quant if point 5 applies; an About-page test for the attribution text.

Deliver per the Definition of done. This step is Standard (UI only), or Significant if
point 5 changes py/quant and apps/worker; say which in the pull request.
```

**Hardening.**
- [ ] The lightweight-charts attribution logo is on and the NOTICE text is on the About page.
- [ ] Every chart has a text table with the same numbers; maximum loss and break-evens come from the Verdict.
- [ ] No money figure shown as text is formatted from a chart float; a value that differs between float and decimal formatting renders from the decimal string.
- [ ] A chart whose data failed to load shows an error state, not an empty chart.
- [ ] The chain view's recorded part is identical to the snapshot named by its hash.
- [ ] The current read never refreshes more often than every 5 s and shows its age; after 5 s without an update it shows stale.
- [ ] No component reachable from the chain view can submit an order or open the order form.
- [ ] No IBKR-class market data appears in any chart or chain view.
- [ ] If quant code was added: a golden test with a known worst case and a sign check for each new function.

**Exit.** Charts and the chain view render from recorded and projected data with their text tables, and the guards are green.

### Step 8d — Cockpit, cycles, positions and risk pages

**Goal.** The owner can see the whole system on one screen and drill into any cycle.
The cockpit, approvals, positions, cycles, ops and releases pages exist; every page
carries a health strip whose cells each show their age and turn to "—" with a reason
when their source is missing; open structures show maximum loss and envelope use; every
market time is in ET with the owner's local time beside it.

**Depends on.** 8c, 8a, 6a  **Change class.** Standard  **Open decisions.** OD-08, OD-11, OD-31 (defaults ship)

```text
You are implementing Step 8d of the granivan roadmap: Cockpit, cycles, positions and
risk pages.

Read first: CLAUDE.md; docs/roadmap/02-architecture.md (sections 4.3 to 4.10, 5.1 to
5.5, 9.5, 9.6, 16, 17, 18; rules G1, G2, G11, G14, G16, G17, G18, G19, G22, G26, G37,
G38, G42, G44, G46);
docs/roadmap/00-decisions.md (D36, D42, D43, OD-08, OD-11, OD-31);
docs/roadmap/phases/phase-08-desk-web.md ("Step 8d"); docs/roadmap/01-facts.md (MH-11,
MH-21, MH-28, UI-18); port sources in inflect-compliance:
src/lib/agentic/run-step-projection.ts, src/lib/agentic/run-step-view.ts,
src/lib/agentic/run-labels.ts, src/app/t/[tenantSlug]/(app)/agents/runs/[runId] (the
cycle replay timeline), src/lib/agentic/openshell/policy-drift.ts and
src/lib/agentic/openshell/pinned-release.ts (configuration in force against configuration
committed: a drift is shown as drift, never as a fallback; the promoted-against-running
cell), src/components/ui/freshness.ts, src/components/ui/FreshnessBadge.tsx,
src/components/ui/kpi-filter-card.tsx, src/components/ui/MetricCard.tsx,
src/app/t/[tenantSlug]/(app)/agents/quarantine, src/lib/agentic/proposal-refusal-keys.ts;
and the code as built: apps/desk (8a stream, 8b1 to 8b3 shells and tables, 8c charts, the 1h
cycle projection, the 4h ApprovalRequest card), the heartbeat record of 7f, the
updater's promotion record of 7d, the Merkle roots of 6a.

Before you change anything, check that each health-strip source (point 1) and each
ops-page source (point 6) exists as a readable record with a timestamp, and that the 1h
cycle projection and the 4h approval card exist. If a source is missing, stop and report which; do not invent a value.

1. Health strip, on every page, each cell from a /api/v1 operation with its source time:
   broker sessions per username and the next IBKR re-authentication ("IBKR login n of m
   done" during the weekly window, OD-11); data freshness per feed; reconciliation age
   per venue; ledger head seq and the last Merkle root and anchor; heartbeat last ping
   as recorded by the heartbeat process (a Mac cannot report its own death, MH-28, so
   the cell never says "healthy" on its own); backup age; disk use; clock skew; model
   availability per slot with its rung (a SHADOW slot's outage is shown as a missing
   answer, not as a trigger, D43); promoted against running manifest per live-path
   process. A missing source renders "—" with a reason; a timestamp in the future
   renders "suspect" (clock skew), never fresh. Freshness thresholds are in seconds,
   named constants per cell.
2. Cockpit: trading state per account with every held trigger and its scope, and what
   the state allows in the words of section 5.4 (in HALTED: "automatic exits stopped;
   resting profit-takes untouched; close a structure or FLATTEN to exit"; in REDUCING:
   "no new risk; exits continue"); binding
   and authority per (venue, strategy); envelope use as tiles read from the signed
   Mandate's numbers (daily loss, open risk, drawdown, structure count; never a
   hard-coded number), each with its data age and a PAPER or LIVE badge; the Mandate's
   expiry date (expiry sets REDUCING, Step 4c); where a binding runs a measurement stage
   (D42 edge verdict `NO_EVIDENCE`), a tile for the measurement-stage loss budget used
   and left, in money and in round trips, read from the signed Mandate (default 3% of
   the account and 30 round trips; before live it reads "no measurement stage"); every amount
   carries its currency, and a figure converted between currencies shows the FX rate,
   its source and time, as recorded on the Verdict (G1); the next
   decision windows in ET with local time beside (OD-31); pending approvals with their
   expiry countdown (OD-08); UNKNOWN orders; reconciliation status. Tiles that filter
   (pending approvals, UNKNOWN orders) link to their filtered list. First paint is
   server-rendered through the same /api/v1 handler layer the Swift client reads; no
   page reads the database (G44).
3. Approvals page: the queue of open ApprovalRequests, each opening the 4h card; expired
   requests listed as `NO_TRADE: OWNER_ABSENT`; refused proposals listed separately and
   read-only, with every failing check and its numbers. A refused proposal has no
   approve path and never returns to the queue.
4. Positions: open structures with legs, maximum loss (from the Verdict, G14), mark with
   its age, `src` and licence class, P&L, DTE in trading days from the session table
   (with the expiry-day close of section 17 and the two-trading-day PAGE state), the
   resting exit (or the recorded reason why there is none, G38), FROZEN state, and
   envelope use; structure detail with the 8c payoff and its text table and the
   structure's timeline. The mark comes from a decision-snapshot class, never an IBKR
   quote (section 16). The browser computes no money: P&L, maximum loss and envelope use
   arrive from /api/v1, computed server-side with the contract multiplier in the type
   (G1, G2). A position list from a broker that did not answer is an error, never an
   empty list (principle 10).
5. Cycles: every cycle, no-trade and refused cycles included (G26), with `origin`. The
   drill-down goes layer by layer from the projection: the snapshot (8c chain view), the
   candidates, the rules choice against each model choice (ABSENT shown as absent, never
   as "hold"), every Verdict check with its reason code and numbers, the ticket, the
   journal events and fills.
6. Ops: services, gateway sessions, heartbeat, backups, disk, memory, clock, model
   spend, days left on each tailnet node key, and the age of the installed iOS build
   when Phase 9 exists (blank with a reason before).
7. Releases (read-only here): merged against promoted manifests, the promotion object,
   the dwell record. Promote and roll back are commands in Step 8f.
8. Refusal text. One map from every reason code in 02-architecture.md section 6.3.1 to
   one desk string, exported as JSON for Swift. A code missing from the map fails CI.
   The server sends codes, never free text.

Out of scope: orders, journal, ledger and reconciliation pages (8e); controls and
devices (8f, 8g). Soak: apps/desk only. If a health-strip source must be added to a
soak-frozen component, stop and report; that is a separate change.

Tests: rendered tests per health-strip cell (fresh, stale, missing, future timestamp);
a test that the envelope tiles read the Mandate's values (change the Mandate fixture,
the tile changes); a one-lot XSP spread fixture whose P&L and maximum loss on the page
equal the server's golden values (multiplier 100 carried in the contract type); a
position whose mark has no licence-cleared source renders "—", never an IBKR quote; the
HALTED cockpit states that automatic exits are stopped; ET and local time beside each other across a DST gap between New
York and the owner's zone; refused proposals never show an approve control; the cycle
drill-down renders a no-trade cycle and a refused cycle; the refusal map covers every
code (the code list is read from the table, not hand-kept); Playwright on the dev stack
for cockpit, approvals, positions and cycles at 1280×800 and the cockpit and approvals
at 390×844.

Deliver per the Definition of done. This step is Standard (UI only).
```

**Hardening.**
- [ ] Every health-strip cell shows its source time; a missing source shows "—" with a reason; a future timestamp shows "suspect".
- [ ] The heartbeat cell never reports healthy without a recorded external ping.
- [ ] Envelope tiles change when the signed Mandate's numbers change; no envelope number is in desk code; the D42 loss-budget tile reads the Mandate's budget and the Mandate's expiry date is shown.
- [ ] A refused proposal has no approve control anywhere on the desk.
- [ ] A model answer recorded as ABSENT renders as absent, never as "hold" or "no veto".
- [ ] A position read that failed renders an error, not an empty table.
- [ ] The browser computes no money; P&L and maximum loss for an XSP fixture equal the server's golden values with the multiplier; every amount shows its currency.
- [ ] No mark, P&L or tile reads an IBKR-class value; each mark shows its `src` and licence class.
- [ ] The cockpit in HALTED says that automatic exits are stopped and how to exit (close or FLATTEN); in REDUCING it says exits continue (section 5.4).
- [ ] Market times show ET with the zone printed and local time beside, correct across the weeks when US and EU daylight saving differ.
- [ ] Every reason code in §6.3.1 has a desk string; a new code without one fails CI.

**Exit.** The six pages and the health strip are merged with rendered and Playwright tests green.

### Step 8e — Orders, journal, ledger and reconciliation pages

**Goal.** Every order can be followed from reservation to its last broker event, UNKNOWN
orders are listed first and never hidden, reconciliation breaks show broker against
journal, the ledger's verification state is visible, and the licence register and the
reports can be read on the desk.

**Depends on.** 8d, 6a, 6d, 6d2, 6i  **Change class.** Standard  **Open decisions.** OD-06 (default ships)

```text
You are implementing Step 8e of the granivan roadmap: Orders, journal, ledger and
reconciliation pages.

Read first: CLAUDE.md; docs/roadmap/02-architecture.md (sections 4.8, 4.9, 4.13, 5.5,
6.4.5, 6.4.6, 16; rules G7, G8, G10, G18, G19, G25, G38, G43, G44, G45);
docs/roadmap/00-decisions.md (OD-06, OD-50, OA-12); docs/roadmap/phases/phase-08-desk-web.md
("Step 8e"); port sources in inflect-compliance:
src/app/t/[tenantSlug]/(app)/admin/identity-write-journal/JournalClient.tsx,
src/components/ui/TruncationBanner.tsx, src/components/ui/timestamp-tooltip.tsx,
src/app/t/[tenantSlug]/(app)/agents/[agentId]/tabs/ToolManifestPins.tsx; and the code as
built: apps/desk (8a to 8d), the journal and reconciliation tables of 1e, 1e2 and 5d,
the ledger verify tool and Merkle roots of 6a, the licence register of 6i, the digest
of 7f, the accounting reports of 6d and 6d2.

Before you change anything, check that the journal events, the reconciliation break
records, the ledger verify result, the licence register mirror and the reports exist as
readable records. If one differs, stop and report.

1. Orders. A list with the UNKNOWN queue first, then unreconciled orders, then history.
   Each row opens by journal id. The order detail is a state timeline of every journal
   event of section 4.8 (RESERVED, SEND_ATTEMPTED, ACKNOWLEDGED, PARTIALLY_FILLED and
   FILLED, MODIFY_ATTEMPTED and MODIFIED, CANCEL_ATTEMPTED and CANCELLED, REJECTED,
   EXPIRED, UNKNOWN, RECONCILED_PRESENT or RECONCILED_ABSENT) with event and receipt
   times in ET and local, the binding, the client order id (copyable), the ticket or
   ExitIntent hash, the VenueQuote hash that priced it, the sender epoch, and the
   `paper_artifact` flag where paper rounded a tick. The page shows a state only from
   a journal event; it never infers one (G8). An UNKNOWN row states that it
   never ages out, what it blocks (OD-06: REDUCING on the account, its structure
   FROZEN) and the runbook section that resolves it. Every journal id quoted in an alert
   opens on this page. Old payload versions render with fewer fields; they never crash
   the page.
2. Reconciliation. Open breaks first, each with the broker's record against the
   journal's, contract-net and by structure, the attribution result, the FROZEN
   structures, and the resolution history. A leg skew inside `leg_skew_s` renders as
   `IN_FLIGHT`, never as a break or as a settled position (section 6.4.6); a typed
   broker event (assignment, exercise, expiry activity) renders with its activity id. The ADOPT_POSITION control is Step 8f's;
   this page reads only.
3. Ledger. Verification status (last verify run, its result, the head seq and hash, the
   last daily Merkle root, the anchor when 13d exists), spooled records waiting to be
   sealed (G25), and `unreplayable: licence_purged` counts (G43). Read-only. No export
   from the desk in this step.
4. Licence register (Step 6i). One row per (class, use): the text relied on, the
   reading, who accepted it and when; `TERMS_READING_ACCEPTED` rows show the signed
   record. Read-only.
5. Reports. The daily digest, refusals by code, costs, and the accounting reports of 6d.
   Owner-originated orders (origin=owner) are on their own line in every report that
   counts trades (G45); before 8f2 the line reads zero with the note "no owner orders".
6. Tool manifest pins. Each broker MCP server's pinned tool definitions and any drift.
7. Lists. Every capped list carries the TruncationBanner with the count. A failed read
   shows an error, never an empty list (G18). Date ranges use the ET session presets of
   8b3.
8. Licence. No IBKR-class market data appears on these pages except inside the record
   of the order it priced (the VenueQuote hash and the limit derived from it). Nothing on
   these pages exports data.

Out of scope: every command (8f), sessions and devices (8g). Soak: apps/desk only.

Tests: rendered tests for each journal state on the timeline, including an UNKNOWN with
no later event; ordering of the order list (UNKNOWN first); a payload of an older schema
version renders; a reconciliation break renders both sides; a leg skew inside
`leg_skew_s` renders as IN_FLIGHT; the ledger page shows a
failed verify as failed; truncation banners on capped lists; error states on failed
reads; reports show the owner-orders line; Playwright on the dev stack with the fake
broker forcing an UNKNOWN and a reconciliation break.

Deliver per the Definition of done. This step is Standard (UI only).
```

**Hardening.**
- [ ] UNKNOWN orders are always listed first and show what they block and the runbook link.
- [ ] Every journal state renders on the timeline; an old payload version renders without crashing.
- [ ] A leg skew inside `leg_skew_s` renders as `IN_FLIGHT`, not as a break; after `leg_skew_s` it renders as the break the reconciler recorded.
- [ ] Every journal id quoted in an alert opens on the order page.
- [ ] A failed ledger verify renders as failed, never as blank or green.
- [ ] A failed read on any list renders an error, never an empty list.
- [ ] Capped lists show the truncation banner with the count.
- [ ] Reports carry a separate owner-orders line.
- [ ] No page offers a data export.

**Exit.** The orders, reconciliation, ledger, licence register and reports pages are merged with tests green, including a forced UNKNOWN and a forced break on the dev stack.

### Step 8g — Sessions and device management

**Goal.** The desk has real sessions and a device page. A session is a server-side row
checked on every request and gives view and narrowing commands only; every widening
needs a fresh passkey assertion over the command's hash. The owner can see and revoke
every credential and session, enrol a second device under the widening hold, and sign
out everywhere from beside HALT.

**Depends on.** 8e  **Change class.** Significant  **Open decisions.** OD-63 (default ships)

```text
You are implementing Step 8g of the granivan roadmap: Sessions and device management.

Read first: CLAUDE.md; docs/roadmap/02-architecture.md (sections 3, 9.1 to 9.4, 13,
14, 18.2; rules G3, G28, G30, G39, G40, G41, G42, G44); docs/roadmap/00-decisions.md
(D48, OD-63, OA-16);
docs/roadmap/phases/phase-08-desk-web.md ("Step 8g"); docs/roadmap/01-facts.md (UI-11,
UI-22, UI-28, MH-21, UI-18); port sources in inflect-compliance:
src/lib/security/session-tracker.ts, src/lib/auth/session-revoked.ts,
src/lib/auth/security-events.ts, src/lib/security/rate-limit.ts,
src/lib/security/admin-session-guard.ts, src/lib/security/cors.ts; the clearfills
`webauthn_verifier.py` idea (Apache-2.0, idea only); and the code as built: the 4h
signing core in packages/core (verifier, canonical command hash, sign count), the
`owner_command` and `device_registry` tables, the registrar role, the DESK database role.

Before you change anything, check that: the 4h verifier exists in packages/core and is
the one the executor and the validator signer call; `device_registry` is written only
by the registrar role; the DESK role can append to `owner_command` and cannot write
`device_registry`, `mandate`, `ladder_state` or any other authority table; the desk is
served through Tailscale Serve on the machine's full tailnet name (if Step 1h chose a
Caddy container instead, there is no Serve identity header and point 3 has no decided
equivalent: stop and report). Also read what 8R recorded on the 4h session: if 4h
already keeps a server-side session row, extend it and add no migration; if it does
not, the new session table goes in the database 8R named, and a table in
`granivan_live` is migrated only with a promoted manifest (G31). If one differs, stop
and report.

The session is a convenience, never an authority. The acting zone (GATE, VAULT or the
updater) verifies every signed command itself. Nothing in this step lets the desk
change an authority row.

1. Relying party. The RP id is the machine's full tailnet host name. Record it in
   docs/facts/<date>-desk-rp-id.md with the warning that renaming the tailnet or the
   machine orphans every passkey (UI-28), the warning that the machine and tailnet names
   are published in Certificate Transparency and so carry nothing identifying (MH-21),
   and the recovery path: `granivan enrol` run at the host console as the operator
   account, which prints a one-time code the new device echoes and writes the registry
   through the `registrar` role (G39, section 15 point 3).
2. Login. A passkey assertion with user verification, verified with the packages/core
   verifier. The login challenge is a server nonce of one use and 60 s life; it is never
   a command hash, so a login assertion can never authorise a command.
3. Session. Cookie HttpOnly, Secure, SameSite=Strict, path /; 30 minutes idle and 12
   hours absolute (named constants). The session secret is read from the DESK zone's
   secret file (mode 0400, section 3.3), never from an environment variable. A session
   row in the desk's own table (a migration only if 4h has no such row; a migration
   starts a soak segment), checked on every request; a revoked or expired row is refused and the client is sent to login.
   The tailnet identity header from Tailscale Serve must name the owner's tailnet login;
   a request without it or with another login is refused, logged and counted. The
   header is trusted only because the desk listens on the loopback interface alone, so
   only Serve can reach it: assert the listen address in a test, and record in
   docs/facts/<date>-serve-identity-header.md the header name Serve sets and a probe
   showing that a request to the Mac's tailnet address on the desk port, bypassing
   Serve, is refused. If either cannot be shown, stop and report. A cap on concurrent sessions (named
   constant, default 4); a new login over the cap ends the oldest session.
4. Classes. A session is read-only by default: it carries view and the narrowing
   commands of section 9.3 only. The stream of 8a authenticates by this cookie alone,
   because EventSource sends no other header (UI-11).
   Every widening is a fresh assertion whose challenge is the SHA-256 of the RFC 8785
   canonical command object, user verification required, expiring after 5 minutes. The
   object carries a nonce, its expiry and the target binding (section 15 point 5); a
   payload signed for paper is refused by live, and the desk appends a command only to
   the `owner_command` table of the binding it names. The desk shows the command it is
   asking to sign in plain text before the prompt.
5. CSRF and abuse. State-changing requests require `Sec-Fetch-Site: same-origin`; no
   CORS headers are sent. A rate limiter on login attempts and on command attempts per
   session (named constants). Every login, failed assertion, revocation, rate-limit hit
   and identity-header refusal is an auth security event written to the ledger.
6. Device page. Each credential: name, device, created, last used, sign count, state.
   Revoke a credential: narrowing, immediate, a session is enough (section 15 point 6):
   the desk appends the revoke to `owner_command` and the executor applies it through
   the `registrar` role, writes it to the ledger and sends a PUSH to every other
   enrolled device (G39). Revoking the last unrevoked credential is not blocked (it only
   narrows); the desk states first that only `granivan enrol` at the host console then
   restores signing. Enrol a new credential through an existing one: a widening
   command, signed by an existing credential, held for the OD-63 hold with a PUSH to
   every credential and a cancel button on every session; the executor verifies it and
   the registrar role writes `device_registry` with `effective_at` after the hold. The
   hold's end is compared with the database clock (G3). At the end of the hold the
   executor checks again that the signing credential is still unrevoked; if it was
   revoked during the hold, the enrolment does not apply (if the 4h executor does not
   check this, the fix is a change to services/executor and starts a soak segment; say
   so in the pull request). The desk never writes that
   table. Because a PUSH is best effort (UI-18), the hold also shows on every open desk
   session and in the daily digest; if Step 7f recorded no verified PUSH transport, the
   hold notice and every device-registry change go out as a PAGE (section 15 point 7,
   section 18.2).
7. Sessions page. Every session with created, last seen, device and tailnet login; end
   one; "Sign out everywhere" sits beside HALT on every page and is one tap, narrowing.
8. Probe (paper, never CI): the owner runs it by hand: a synced passkey assertion from
   the 390 px phone browser over the tailnet, login and one narrowing command. Write
   docs/facts/<date>-desk-phone-passkey.md with the procedure and empty result fields;
   the owner fills them before merge. The identity-header probe of point 3 is run the
   same way.

Rollback plan: a revert of the desk code (and of the session-table migration, if this
step added one) leaves the 4h signing path unchanged; record it in the PR with a risk
assessment.

Tests (CI, with a software WebAuthn authenticator as in 4h): assertion with a wrong
challenge, a replayed assertion, UV false, a revoked credential, an assertion older than
5 minutes, a non-zero sign count that does not increase (a count of 0 is accepted, as in
4h), each refused by the acting zone; a login assertion presented as a command signature, refused; cookie flags;
idle and absolute expiry; revoked session refused on the next request; identity header
missing or wrong, refused; cross-site POST refused; rate limits; enrolment held for the
hold, cancellable from a second session, and written by the registrar role only; an
enrolment whose signing credential is revoked during the hold never applies; a revoke
from a session applies at once and sends a PUSH (or PAGE) to every other device; a
command signed for paper appended to live, refused by the live executor; a verifier
that cannot read the registry refuses; the desk process starts with no session secret
in its environment; the desk listens on loopback only; an attempt by the DESK role to
write `device_registry`, refused by the database.

Deliver per the Definition of done. This step is Significant (authentication, a
migration, a widening command). The PR carries a rollback plan and a risk assessment.
```

**Hardening.**
- [ ] A session row is checked on every request; a revoked session is refused on its next request.
- [ ] A session alone can never send a widening command; every widening carries a fresh assertion over the command hash with UV.
- [ ] A login assertion is refused as a command signature.
- [ ] Wrong challenge, replay, UV false, revoked credential, expired signature and a non-zero sign count that does not increase are each refused by the acting zone, not only by the desk.
- [ ] The DESK database role cannot write `device_registry` or any authority table.
- [ ] Device enrolment is held for the OD-63 hold, shown on every session and cancellable from any.
- [ ] Cross-site POST and a missing or foreign tailnet identity are refused and logged.
- [ ] The RP id fact file states the rename warning, the Certificate Transparency warning and the `granivan enrol` recovery (one-time code, `registrar` role).
- [ ] An enrolment whose signing credential is revoked during the hold never applies; the hold ends by the database clock.
- [ ] A command signed for paper is refused by live; a command is appended only to the `owner_command` table of the binding it names.
- [ ] The session secret is read from the zone's secret file, never the environment; the desk listens on loopback only and the identity-header fact file is recorded.
- [ ] A revoke takes effect from a session at once, is written by the executor through `registrar`, and notifies every other device; revoking the last credential is allowed with a warning.

**Exit.** Sessions, the device page and the sessions page are merged, the phone passkey probe is recorded, and every refusal test passes in the acting zone.

### Step 8f — Controls

**Goal.** Every command in the command table of `02-architecture.md` §9.3 can be given
from the desk. The server says, for each control, whether it is offered, its class,
whether it needs a signature, a reason, a second confirmation or a hold, and why it is
refused. The desk shows the object the acting zone verified, never only what it sent.

**Depends on.** 8g  **Change class.** Significant  **Open decisions.** OD-63, OD-07, OD-08, OD-06 (defaults ship)

```text
You are implementing Step 8f of the granivan roadmap: Controls.

Read first: CLAUDE.md; docs/roadmap/02-architecture.md (sections 4.6, 4.8, 5.1 to 5.5,
6.4.5, 6.4.6, 7, 9.1 to 9.5, 13, 14, 15, 18.2; rules G3, G5, G6, G7, G8, G10, G11,
G23, G31, G38, G39, G40, G41, G42); docs/roadmap/00-decisions.md (D36, D42, D44, D47,
D48, OD-61, OD-63, OD-07, OD-08, OD-06); docs/roadmap/phases/
phase-08-desk-web.md ("Step 8f"); port sources in inflect-compliance:
src/app/t/[tenantSlug]/(app)/agents/[agentId]/AgentKillSwitchAction.tsx,
src/app/t/[tenantSlug]/(app)/agents/[agentId]/StopMethods.tsx,
src/app/t/[tenantSlug]/(app)/agents/[agentId]/tabs/KillSwitchTimeline.tsx (HALT and
FLATTEN controls and their timeline), src/components/admin/LadderRungCard.tsx, src/components/agentic/ProposalDiffPanel.tsx,
src/app/t/[tenantSlug]/(app)/agents/[agentId]/tabs/SpendingAuthorityCard.tsx,
src/components/ui/VersionDiff.tsx, src/lib/auth/admin-api-affordances.ts; and the code
as built: 8g sessions, the 4h signing core, the executor's and validator signer's
command verifiers, the updater's promotion verifier from 7d.

Before you change anything, list each command in section 9.3 and, for each, the acting
process and the verifier that checks it. If a command has no verifier in its acting
process, stop and report; adding a verifier to services/executor, services/validator or
packages/core starts a soak segment and is its own change.

0. Idempotency at the server. `owner_command` has a unique idempotency key; a second
   POST with the same key returns the first command's state and appends nothing. If
   the 4h table has no such constraint, stop and report: adding it is a migration and
   starts a soak segment.

1. Affordances. One /api/v1 operation returns, per control and per scope: offered,
   class (NARROWING or WIDENING), needs_signature, needs_reason,
   needs_second_confirmation, hold_minutes, refusal_code. It is computed from the same
   state the acting process reads. The desk renders only what it returns; no control
   decides on the client.
2. Controls, each as one POST with an idempotency key (UUIDv7 per press), never
   retried by the client. Classes follow the table in section 9.3 and section 15
   exactly; do not reclass a command here.
   - Narrowing, session and one tap: HALT (no reason, no confirmation, on every page
     and at 390 px; the sentinel `granivan halt` stays the fallback when the database
     is unreachable, OD-07; the desk shows HALTED only when the acting process has read
     it back; a HALT not read back within 30 s shows "HALT not confirmed" with the
     `granivan halt` host-console instruction; the button says that HALTED also stops
     automatic exits and leaves resting profit-takes untouched, section 5.4, and that
     REDUCING is the state in which exits continue); REDUCING; AWAY(from, to); cancel an
     unfilled entry order; lower an authority rung or a binding; demote a model slot; a
     Mandate revision made only of tighten operations (section 4.11: each policy key
     moved only in its declared safe direction; a shorter widening hold lowers a
     safeguard, so the hold key's safe direction must be "longer" and shortening it is
     a widening; if the Mandate as built declares otherwise, stop and report); deny an
     approval; revoke a credential; cancel
     a pending widening during its hold.
   - Widening, fresh assertion, effective when verified: approve a trade (assertion
     over the ApprovalRequest hash, which the card computes itself from the canonical
     bytes it renders and never takes as a hash supplied alone, section 4.10; OD-08
     countdown from `expires_at` against the server's database clock, not the
     browser's clock alone, and the approve control disabled at zero; APPROVAL_STALE
     shown if the candidate or price moved; no hold); lift HALTED or REDUCING and leave AWAY early
     (reason required); unfreeze a structure and ADOPT_POSITION (from the
     reconciliation page; the executor verifies against the broker record it names);
     cancel or replace an exit order (from the order page; limit only; a replace
     follows G38: a modify in place where the venue supports it, otherwise a cancel,
     the broker's cancel confirmation, then the new exit, never two working exits; a
     plain cancel leaves the structure with no working exit, so the executor records the
     command id as the recorded reason G38 requires and the positions page shows it; an
     UNKNOWN order offers no control except the runbook link, OD-06); roll back a
     release (classed and held exactly as the 7d updater does; do not change it here);
     mute an alert class (time-boxed; a PAGE-tier class of section 18.2 is muted only
     for the time box and returns by itself).
   - Widening with the OD-63 hold: a Mandate revision with any widening field (the
     VersionDiff shows each field with old and new values and marks the fields that
     widen; a longer Mandate expiry is a widening). The Mandate editor shows every
     policy key of the signed Mandate, including the D42 measurement-stage loss budget
     (default 3% of the account and 30 round trips; a smaller budget is a tighten, a
     larger one a widening) and the OD-63 hold length (default 10 minutes; the owner may
     set 0, which is a widening held under the current hold). The editor builds the
     revision as data; the validator verifies and stores it (G39); an authority ladder move upward, one
     rung at a time per (venue, strategy), with the dwell of section 5.1; a binding move
     to LIVE, which the executor refuses unless every precondition of section 5.1 holds
     (promoted manifest, soak evidence, D47 dwell, an edge verdict that is not
     `NEGATIVE`) and which stores authority at most APPROVE_EACH; the desk shows the
     refusal and never decides it; a model slot authority move upward, offered only on
     a pre-registered review date (section 5.2), with SELECT tier B refused by its
     source constant; a release promotion to live.
   - Closing: close a structure, fresh assertion, verified by the executor; a limit
     order through the exit checks of section 6.4.5. For a FROZEN structure the desk
     shows the broker's record against the journal's before it offers the close
     (section 5.4); under SEND_BLOCKED it offers no close and points to the broker's app
     (section 5.6).
   - FLATTEN: fresh assertion and a second confirmation; exits go out as limit orders
     only, on the exit ladder with `exit_max_min` = 5, and the second confirmation
     names the natural + 2 ticks allowance (section 6.4.5); each structure keeps one
     working exit (the resting profit-take is modified or confirmed cancelled first,
     G38); an entry gate never blocks it; under SEND_BLOCKED nothing is sent.
3. Holds. A widening shows its hold, the time left (by the database clock, G3), and a
   cancel on every session; the PUSH to every device is sent by the acting process when
   the hold starts, or a PAGE if Step 7f recorded no verified PUSH transport (section
   15 point 7). A PUSH payload carries an alert class and an opaque id only, never an
   amount, symbol, account or P&L (section 9.3); the desk shows the detail after
   sign-in. At the end of the hold the acting process must check again that the
   signing credential is unrevoked, and apply nothing otherwise; this step does not
   change the acting processes, so if 8R found that they do not, stop and report.
4. Echo. After each command the desk polls the command's result and shows the object
   the acting zone verified and its outcome. A command whose result is not known in 30
   s shows "unknown, check the journal", never "done", and is not resent.
5. Contract test on the dev stack: for each control and each fixture state, the
   affordance the desk renders matches what the acting process accepts or refuses.
   Zero mismatches.

Soak: this step changes apps/desk only and starts no soak segment. If a command needs a
verifier, a column or a constraint in a soak-frozen component, stop and report; that is
a separate change scheduled before the final segment (G42).

Rollback plan: desk controls are reverted by a revert of apps/desk; the acting
processes' verifiers are unchanged by this step. Record it in the PR with a risk
assessment.

Tests: affordance contract test; a POST repeated with the same idempotency key appends
one `owner_command`; HALT with the executor stopped shows "HALT not confirmed" and the
host-console instruction, never HALTED; lowering the widening hold is classed as a
widening and held under the current hold; a longer Mandate expiry is held; a binding
move to LIVE is refused by the executor while a section 5.1 precondition is missing;
a close of a FROZEN structure shows broker against journal first; FLATTEN with a
resting profit-take leaves one working exit per structure; HALT accepted from a session with the worker stopped;
a narrowing accepted with a session; each widening refused without a fresh assertion;
a held widening cancelled during its hold never applies; a trade
approval applies with no hold; a deny is accepted with a session; a Mandate revision mixing a tighten
and a widen is classed as a widening; ladder skip of two rungs refused; a pressed button
pressed twice sends one command; an exit replace never leaves two working exits and never
leaves the structure without one after the broker confirms; rendered tests at 1280×800 and HALT, approve and deny at 390×844.

Deliver per the Definition of done. This step is Significant (it gives every owner
command a path). The PR carries a rollback plan and a risk assessment.
```

**Hardening.**
- [ ] Every control is offered only when the server's affordance says so; the contract test shows zero mismatches with the acting process.
- [ ] HALT is one tap from every page at every width and works with the worker stopped.
- [ ] No widening applies without a fresh assertion; the five held kinds of §15 point 7 wait out the hold, and a cancel during the hold stops them.
- [ ] A Mandate revision with any widening field is classed as a widening, including a shorter widening hold, a longer expiry and a larger D42 loss budget; the editor shows the D42 budget and the hold length from the signed Mandate.
- [ ] A repeated POST with the same idempotency key appends one command.
- [ ] HALT that the acting process has not read back is shown as not confirmed, with the `granivan halt` instruction; the HALT control states that HALTED stops automatic exits.
- [ ] A binding move to LIVE is refused by the executor while any section 5.1 precondition is missing, and stores authority at most APPROVE_EACH.
- [ ] FLATTEN and close keep one working exit per structure (G38), are limit orders only, and send nothing under SEND_BLOCKED.
- [ ] The approval countdown runs on the database clock; at zero the approve control is gone and a late signature changes nothing.
- [ ] Every command is sent once; the client never retries; an unknown result is shown as unknown.
- [ ] An exit replace follows G38 (one working exit; modify, or cancel confirmed before the new send); FLATTEN is never blocked by an entry gate.
- [ ] The desk shows the verified object echoed by the acting zone after each command.

**Exit.** Every command of §9.3 has a desk control with server-computed affordances and the contract test shows zero mismatches.

### Step 8f2 — Owner order form

**Goal.** The owner can place a paper order from the desk by choosing a structure from
the live candidate set. It becomes a Proposal with `origin=owner`, passes the same
Validator, limits, Mandate, hard caps, ticket and journal as every other order, always
needs its own signed ApprovalRequest, counts against every limit, and is kept out of
model evidence and strategy statistics.

**Depends on.** 8f, 6d, 6f  **Change class.** Significant  **Open decisions.** OD-08, OD-06 (defaults ship)

```text
You are implementing Step 8f2 of the granivan roadmap: Owner order form.

Read first: CLAUDE.md; docs/roadmap/02-architecture.md (sections 4.4 to 4.12, 5.4,
6.3, 6.3.1, 6.4, 9.3, 9.4, 15; rules G4, G5, G6, G7, G8, G11, G14, G16, G37, G38,
G39, G40, G41, G42, G45);
docs/roadmap/00-decisions.md (D52, OD-08); docs/roadmap/phases/phase-08-desk-web.md
("Step 8f2"); port source in inflect-compliance:
src/app-layer/usecases/external-write-approval.ts (an approval opens a journal entry and
never sends); and the code as built: apps/worker (cycle runner, Proposal writer),
py/quant (CandidateSet generator), services/validator (checks, signer, ApprovalRequest),
services/executor (ticket verify, `APPROVAL_SIGNATURE_MISSING`), the 4h approval card,
the 6f scoring and 7f digest, the 6d reports.

Before you change anything, check that: the Proposal schema has `origin` with the value
`owner`; the validator issues an ApprovalRequest for `origin=owner` whatever the
authority rung; the executor refuses an `origin=owner` ticket without its bound
signature; the DESK role cannot write `proposal`. If one differs, stop and report.

Order-path rules, unchanged by this step: limit orders only; one sender per binding;
the journal entry is sealed before send; an UNKNOWN outcome is never retried and sets
REDUCING on the account and FROZEN on the structure (OD-06); exits are never blocked by
an entry gate; any failure to read state fails closed (SEND_BLOCKED). The owner order is
an entry: in REDUCING or HALTED it is refused `TRADING_STATE_FORBIDS`, under
SEND_BLOCKED the executor refuses it `SEND_BLOCKED`, a leg that touches an open or
FROZEN structure is refused `LEG_OVERLAP`, outside an entry window it is refused
`OUTSIDE_WINDOW`, and it can never override a Validator refusal. No model is called
anywhere on its path (G4, section 9.4).

1. Request. The form lists the current CandidateSet for a (venue, strategy) and lets the
   owner pick one `candidate_id`. The desk appends one `owner_command` of kind
   OWNER_ORDER with the binding, the candidate id and the CandidateSet hash it was read
   from. It carries no price, no legs and no quantity; it is never a free-form ticket.
   This is how the section 4.2 row "the desk order form for origin=owner" is built:
   the desk carries bytes, the worker writes the Proposal. The command is appended only
   to the `owner_command` table of the binding it names, with the account alias, never
   the number (G37, G41).
2. Worker. On an OWNER_ORDER the worker takes a fresh snapshot, builds a
   fresh CandidateSet through py/quant, and writes a Proposal with `origin=owner` only if
   the chosen candidate is in the fresh set; otherwise it records a cycle with
   `origin=owner` and `NO_TRADE: NO_CANDIDATE`. The quantity is computed by code from the
   envelope (section 4.5), as for every Proposal. No model is called. The worker
   consumes each OWNER_ORDER once, keyed by its command id, in the same transaction
   that writes the Proposal or the no-trade cycle: a crash between the two, or the
   same command read twice, never yields a second Proposal. The snapshot follows G16:
   on PAPER a non-decision-grade snapshot marks the Proposal `plumbing_only=true`; on
   LIVE it is refused `DATA_NOT_DECISION_GRADE`.
3. Validator. Every check of section 6.3 runs. A pass always ends in ASK_OWNER: an
   ApprovalRequest with `origin=owner`, whatever the rung. The owner signs it on the 4h
   card; that assertion is the owner order's signature (section 15 table). The signer
   re-validates and may refuse `APPROVAL_STALE`. Expiry records
   `NO_TRADE: OWNER_ABSENT`.
4. Executor. Verifies the ticket and the bound owner signature; refuses
   `APPROVAL_SIGNATURE_MISSING` without it. Counts the order against the order meter,
   OER, the per-window entry-attempt limit and every envelope like any entry, and
   applies every hard cap of section 6.4.4. It derives the limit from a fresh VenueQuote
   inside the ticket's bound, sends one combination limit order, and places the resting
   profit-take like any entry (section 6.4).
   The owner signs only the 4h card, rendered from the ApprovalRequest's canonical
   bytes, whose maximum loss is the Validator's (G14). The form's figures, read from the
   CandidateSet, are labelled as estimates and are never signed.
5. Paper only. A source constant allows owner orders on PAPER bindings only until Step
   8f3 changes it in a reviewed diff, before the final soak segment (section 5.1,
   OD-65). A request for a LIVE binding is refused by the worker before any Proposal
   with the code `OWNER_ORDER_NOT_ALLOWED` (section 6.3.1). The same code refuses a
   binding whose authority rung builds no sender (DISABLED, DRY_RUN) (OD-76). The worker is BRAIN and is not trusted alone: the live validator
   signer reads the same source constant and refuses an `origin=owner` Proposal on a
   LIVE binding, so a compromised worker cannot get a live owner order signed.
6. Separation. `origin=owner` is excluded from 6f scoring, cohort scoring, model
   evidence and the strategy's registered statistics. Steps 6d, 6e and 6f added that
   filter to each reader; check that each has it and add one test per reader that
   drives an OWNER_ORDER fixture through and asserts it is excluded. Do not add or
   change a filter in a 6f reader here (its tests are pre-registered and hashed in the
   ledger): a reader without the filter is a stop and report. It is counted on its own
   line in the 7f digest, the 6d reports and the 8e reports. The soak report (6g) shows owner orders on their own line and does not
   count them toward G42's ten signed APPROVE_EACH entries.
7. Display. The form is on the 1280×800 desk only; the 390 px emergency page does not
   render it, and the server refuses OWNER_ORDER from a session that is in the
   EMERGENCY viewport mode (the client declares that mode, so this server check is a
   second guard, not a security boundary; the signed ApprovalRequest is the boundary). The form shows the candidate's legs, maximum loss and the
   envelope use after the trade, read from the CandidateSet, before the owner submits.

Soak: this step changes apps/worker (the OWNER_ORDER handler) and services/validator
(the paper-only source constant), and the schema if OWNER_ORDER needs a new command
kind. services/executor is not changed: the checks above stop if it lacks what this step
needs. It starts a new soak segment. Merge it before the final unbroken segment.

Rollback plan: the source constant is set to allow no binding; the request kind stays
readable. Record it in the PR with a risk assessment.

Tests: a request for a candidate not in the fresh set records NO_CANDIDATE; a pass
always yields an ApprovalRequest even at AUTOMATIC; a ticket without the bound
signature is refused by the executor; a LIVE binding request is refused before any
Proposal; the live validator signer refuses an `origin=owner` Proposal on a LIVE
binding even when the worker wrote it; the order counts against the meter, the OER,
the per-window entry-attempt limit and the envelope; an owner order in REDUCING is
refused; one outside an entry window is refused `OUTSIDE_WINDOW`; one whose legs
overlap an open structure is refused `LEG_OVERLAP`; the same OWNER_ORDER read twice,
and a worker killed between reading it and writing the Proposal, yield one Proposal;
two OWNER_ORDER commands for the same candidate yield at most one ticket; exits continue
while an owner request waits; 6f and cohort readers exclude `origin=owner`; the digest
and the soak report show its own line and the soak's APPROVE_EACH count excludes it;
the DESK role cannot write `proposal`; end to end on the fake broker on paper.

Deliver per the Definition of done. This step is Significant (order path). The PR
carries a rollback plan and a risk assessment.
```

**Hardening.**
- [ ] An owner order is built only from a `candidate_id` in a fresh CandidateSet; the desk sends no price, legs or quantity.
- [ ] Every owner order needs its own signed ApprovalRequest at every rung; the executor refuses a ticket without it.
- [ ] It cannot override a Validator refusal; it is refused in REDUCING and HALTED (`TRADING_STATE_FORBIDS`), under SEND_BLOCKED, outside an entry window and when a leg overlaps an open or FROZEN structure.
- [ ] One OWNER_ORDER yields at most one Proposal, through a worker crash or a double read.
- [ ] The live validator signer, not only the worker, refuses an owner order on a LIVE binding.
- [ ] The owner signs only the 4h card from the ApprovalRequest bytes; the form's CandidateSet figures are labelled estimates and never signed.
- [ ] Owner orders are not counted toward G42's ten signed APPROVE_EACH entries.
- [ ] Limit orders only, one sender, sealed before send, UNKNOWN never retried; exits never wait on it.
- [ ] A LIVE binding is refused until Step 13b changes the source constant.
- [ ] Scoring, cohorts, model evidence and registered statistics exclude `origin=owner`; reports show it on its own line.
- [ ] The 390 px page does not offer the form and the server refuses the request from that mode.

**Exit.** One paper owner order runs end to end on the fake broker through the full Validator, a signed ApprovalRequest and the journal, and appears on its own line in the reports.

### Step 8f3 — Stage-1 brakes and the go record

**Goal.** The build that soaks is the build that goes live. The two source constants
that hold LIVE back are raised to their stage-1 values before the final soak segment.
From then on LIVE is held at DISABLED by soaked code: the stored authority, the promoted
manifest and a verified GO record.

**Depends on.** 8f2, 5f, 7d2  **Change class.** Significant; live-affecting  **Open decisions.** OD-65 (default may ship)

```text
You are implementing Step 8f3 of the granivan roadmap: Stage-1 brakes and the go record.

Read first: CLAUDE.md; docs/roadmap/02-architecture.md sections 4.13, 4.15, 4.16, 5.1,
5.3 to 5.5, 6.3.1, 9.3, 9.4 and 15, and rules G23, G31, G39, G40, G41 and G42;
docs/roadmap/00-decisions.md D42, D47, D48, D52, OD-63 and OD-65;
docs/roadmap/phases/phase-13-live-stage-1.md, Steps 13a and 13b; the implementation
notes of Steps 1g, 4h, 5f, 7d, 7d2, 8f and 8f2.

Before you change anything, check that these exist as this prompt assumes: the source
constant that caps LIVE authority at DISABLED, with its guard test (Step 1g); the
source constant that allows owner orders on PAPER only, read by the worker and by the
validator signer (Step 8f2); the ladder command path with the widening hold, verified
by the Executor (Steps 4h and 8f); the MANIFEST_NOT_PROMOTED check at the start of
every live process (Step 7d); the owner-command path of section 4.16; the ledger's
record-type registry. If docs/decisions/OD-65.md records answer (b), stop: this step is
then not built and Step 13b raises the constants. If a contract differs, stop and
report.

Timing. This step changes soak-frozen components (G42). Merging it starts a new soak
segment. It must merge before the final soak segment begins; say in the pull request
that the final segment has not begun. After this step, no source constant on the live
path changes before Step 13b.

Build:
1. Raise the LIVE authority cap from DISABLED to APPROVE_EACH. Keep the rule that a
   PAPER to LIVE move stores at most APPROVE_EACH. AUTOMATIC on LIVE stays capped; a
   later release raises that cap with its own dwell (Step 13c2). Update the Step 1g
   guard test to pin the new values; do not delete it.
2. Allow owner orders on LIVE in the Step 8f2 constant, in the worker and in the
   validator signer. Every other rule of section 9.4 stays: the signed
   ApprovalRequest, every limit, the order meter, exclusion from model evidence.
3. The go record. Add a ledger record type GO_NO_GO. Its payload is the canonical
   result that Step 13a's checker prints: each gate with its evidence id and PASS or
   FAIL, the verdict GO or NO_GO, the hash of the release manifest it was judged on,
   the edge verdict (EDGE or NO_EVIDENCE) and the binding LIVE. It arrives as an owner
   command signed with an enrolled credential. executor-live verifies the signature
   with the packages/core verifier (G39) and stores the signed object in the live
   ledger. A record whose signature does not verify, or whose binding is not LIVE, is
   refused, and the refusal is recorded.
4. The gate. executor-live refuses a ladder move that raises LIVE authority above
   DISABLED unless the newest GO_NO_GO record in the live ledger verifies, says GO, and
   names the manifest that is promoted and running. Refusal code GO_RECORD_MISSING. A
   NO_GO record newer than the GO record refuses. The gate reads the live database
   only (G41). It applies to no narrowing move and never blocks an exit, a cancel, HALT
   or FLATTEN.
5. Measurement stage. When the GO record's edge verdict is NO_EVIDENCE, the ladder
   move is accepted only while a signed Mandate with a loss budget is in force (D42);
   otherwise it refuses LOSS_BUDGET_EXHAUSTED.
6. Add GO_RECORD_MISSING to section 6.3.1 and the GO_NO_GO row to the section 15
   verifier table if either is missing. Add a paragraph to the runbook: what holds
   LIVE at DISABLED between this step and Step 13b.
7. The releases page shows the record as read back from executor-live, read-only. No
   desk control creates one: the checker's result is signed through the existing
   owner-command card.

Order-path rules this step must keep: one sender; limit orders only; exits are never
blocked; paper and live share no key and no database; a signature is verified by the
process that acts on it.

Tests, on the dev stack's live-configured Executor with the fake broker: with no GO
record, a LIVE ladder move to DRY_RUN and to APPROVE_EACH is refused
GO_RECORD_MISSING; a GO record for another manifest hash is refused; a record signed
by a revoked credential is refused; a NO_GO after a GO refuses; a paper-signed record
is refused by live; narrowing moves pass with no record; a live process outside a
promoted manifest still refuses to start; an owner order on a LIVE binding whose
authority is DISABLED is refused OWNER_ORDER_NOT_ALLOWED; a NO_EVIDENCE record with no
loss budget refuses; the guard test pins both constants at their new values. No test
touches a real broker.

Deliver per the Definition of done (02-architecture.md section 13.5). The pull request
carries a rollback plan and a risk assessment, and names the soak-frozen digests it
changes.
```

**Hardening.**

- [ ] LIVE authority cannot rise above DISABLED without a verified GO record that names the running, promoted manifest.
- [ ] A NO_GO newer than a GO refuses; a record for another manifest refuses; a paper-signed record refuses.
- [ ] The record is verified by `executor-live`, never by the desk, and is stored signed in the live ledger.
- [ ] Narrowing moves, exits, cancels, HALT and FLATTEN never wait for a record.
- [ ] A guard test pins both constants at their stage-1 values; AUTOMATIC on LIVE is still capped.
- [ ] The pull request names the soak-frozen digests it changes and confirms the final soak segment had not begun.
- [ ] The runbook says what holds LIVE at DISABLED until Step 13b.

**Exit.** The stage-1 brakes are set and the GO gate is merged with tests green. The final soak segment can start on a build that Step 13b promotes unchanged.

### Step 8H-review — Hardening review of Phase 8

**Goal.** Break the desk on purpose and show that each failure ends in the named state:
the stream goes stale and says so, HALT works when the desk's helpers are down, a
compromised DESK role cannot write authority, and every signature rule is enforced by
the acting zone.

**Depends on.** 8f2  **Change class.** Significant  **Blocks.** 8H-evidence and Step 13a gate 5

```text
You are implementing Step 8H-review of the granivan roadmap: Hardening review of
Phase 8.

Read first: CLAUDE.md; every Phase 8 implementation note; docs/roadmap/02-architecture.md
(sections 5.3, 5.4, 6.4.5, 9, 13, 14, 15; rules G5, G7, G11, G18, G38, G39, G40,
G41, G42, G44, G49, G51);
docs/roadmap/00-decisions.md (OD-07, OD-08, OD-63); docs/roadmap/01-facts.md (UI-3,
UI-12); the 8a terminator fact, the 8g RP id and phone passkey facts; port sources in
inflect-compliance: playwright.config.ts and tests/e2e/fixtures.ts (Playwright projects
and the isolated-state fixture, widened here; long-lived streams block `networkidle`,
UI-3, so no test waits on it).

Before you change anything, check that 8a to 8f2 are merged and that the dev stack runs
the fake broker. If one differs, stop and report.

Rules for every drill: paper and the fake broker only; limit orders only; one sender;
seal before send; an UNKNOWN is never retried; exits are never blocked. Drills that need
the tailnet, Safari or a phone are run by hand by the owner, never in CI (G49): write the
procedure into a fact file with empty result fields, and the owner fills them before
merge. Every other drill runs on the 1a2 dev stack and is scripted in this pull
request.

Part 1 — Checks.
1. Viewport and colour: every page at 1280×800, read-only below 1024 px, cockpit,
   approvals and HALT at 390 px; no state shown by colour alone; the HALT colour only on
   HALT; the colour-blind theme; ET with local time beside.
2. Playwright on the dev stack with Chromium and a WebKit project: login, approve,
   deny, HALT, lift, an owner order, a held widening cancelled.
3. Command signatures, each refused by the acting zone: missing, wrong challenge,
   replayed, UV false, revoked credential, older than 5 minutes, a paper signature sent
   to live; each narrowing accepted with a session only.

Part 2 — Drills. For each: the trigger, the expected state, the observed state.
1. Stream stale: stop the API's stream; the desk marks data stale within 45 s.
2. API down: the desk shows an error state and the host-console HALT instruction.
3. HALT with the worker stopped: HALTED is read back by the acting process.
4. HALT with the database unreachable: `granivan halt` writes the sentinel; every send
   reads HALTED (OD-07).
5. Authority writes as the DESK role to `mandate`, `ladder_state`, `device_registry`
   and `proposal`: refused by the database. Then write an unsigned or wrongly signed row
   into `mandate` and `ladder_state` directly with a test superuser (simulating a
   bypassed grant): the validator and the executor ignore it, the row reads as the
   lowest rung, and no order is sent on its strength (G39).
6. A cross-site POST and a request with a missing or foreign tailnet identity: refused
   and logged.
7. Exits under each state (section 5.4, G11). Under REDUCING a code exit continues.
   Under HALTED no automatic exit is sent, the resting profit-take rests untouched at
   the broker, and an owner-signed close and FLATTEN still go out as limit orders with
   one working exit per structure (G38). The desk states which of these applies.
8. An approval left to expire: `NO_TRADE: OWNER_ABSENT`; a late signature is recorded
   and ignored.
9. A held widening cancelled from a second session: never applied. An enrolment whose
   signing credential is revoked during its hold: never applied.
10. The terminator behind Safari on macOS and iOS: stream through, reconnect, resume
    by `Last-Event-ID` for ledger topics, snapshot for latest-value topics.
11. Crash window: kill the desk after a command's POST is committed and before its
    echo is shown; reload. The command shows its real outcome once, and a resent POST
    with the same idempotency key appends nothing. Kill the worker between reading an
    OWNER_ORDER and writing its Proposal; restart. One Proposal at most.
12. HALT with the executor stopped: the desk shows "HALT not confirmed" with the
    host-console instruction, never HALTED; `granivan halt` then sets HALTED through the
    sentinel and the executor reads it on start before any send.
13. Paper and live mixed: a widening signed for paper and appended to the live
    `owner_command` is refused by the live executor; an owner order for a LIVE binding is
    refused by the worker and, with the worker's check bypassed in a test build, by the
    live validator signer.

Part 3 — Review. Write docs/hardening/phase-8.md: each hardening item of 8a to 8f2
with its proof, each check and drill result, every gap with an owner and a step. Every
finding becomes a failing test first, then the fix. A drill that ends in the wrong
state is a fix in this PR or a named blocker, never a note.

Tests: the regression tests each drill adds; signature and order-path tests are
never quarantined (G51).

Soak: a fix in a soak-frozen component (G42) starts a new soak segment; say so in the
pull request. This step must merge before the final unbroken segment of at least 4
weeks begins.

Deliver per the Definition of done. This step is Significant (it may change
authentication or order-path code to fix what the drills find). The PR carries a
rollback plan and a risk assessment.
```

**Drills.**

- [ ] Stale stream shown as stale within 45 s.
- [ ] API down shows an error and the host-console HALT instruction.
- [ ] HALT works with the worker stopped and, through `granivan halt`, with the database unreachable.
- [ ] DESK-role writes to every authority table are refused by the database; an unsigned authority row written around the grants is ignored by the validator and the executor and reads as the lowest rung.
- [ ] Cross-site POST and a foreign tailnet identity are refused and logged.
- [ ] Under REDUCING code exits continue; under HALTED no automatic exit is sent, the profit-take rests, and an owner-signed close and FLATTEN go out as limit orders with one working exit per structure.
- [ ] A desk or worker crash mid-command yields one command and at most one Proposal.
- [ ] HALT with the executor stopped is shown as not confirmed; `granivan halt` then holds.
- [ ] A paper-signed widening is refused by live; a live owner order is refused by both the worker and the live validator signer.
- [ ] An expired approval records `NO_TRADE: OWNER_ABSENT`; a late signature changes nothing.
- [ ] A cancelled held widening never applies.
- [ ] Every signature refusal is made by the acting zone.
- [ ] The Safari stream and resume behaviour is recorded as a fact.

**Exit.** Every drill ended in its named state (or the fix is merged), and `docs/hardening/phase-8.md` lists every gap with an owner.

### Step 8H-evidence — Operational evidence of Phase 8

**Goal.** Show one full paper trading day run from the desk only, with signed approvals,
an owner order, a HALT and its lift, and zero disagreement between what the desk offers
and what the acting processes accept.

**Depends on.** 8H-review  **Change class.** Standard  **Must close before.** Step 13a (gate 5)

```text
You are implementing Step 8H-evidence of the granivan roadmap: Operational evidence
of Phase 8.

Read first: CLAUDE.md; docs/hardening/phase-8.md; docs/roadmap/02-architecture.md
(sections 4.10, 9, 15; rules G7, G42, G45); OD-08, OD-63, OA-16.

Before you change anything, check that 8H-review is merged with no open blocker, that
two credentials are enrolled on two devices (OA-16), and that the widening hold is a
policy key in the signed Mandate. If one differs, stop and report.

The owner runs the day; you do not operate the desk. Before the day, write the checklist
of Part 1 and the measurement table of Part 2 into docs/hardening/phase-8.md and list
the query or record that gives each figure. After the day, fill the table from the
recorded data and the owner's notes.

Rules: paper only; limit orders only; one sender; sealed before send; UNKNOWN never
retried; exits never blocked by an entry gate. No code change in this step; a merge to
apps/desk, apps/worker, services/validator, services/executor or packages/core during
the day restarts it. You never clear a trading state to keep the day going; only the
owner sets HALTED and lifts it.

Part 1 — Run. The owner runs one full paper trading day from the desk only, on the
deployed paper binding (IBKR paper, not the fake broker) and the deployed digests: from
09:30 ET to the 16:30 ET digest of one full session on the session table (not a 13:00
close), covering both decision windows (10:15 and 14:30 ET, OD-31). "Desk only" means
no host-console command and no broker app is used for anything the desk offers; any
use is recorded and fails the day. It contains at least one signed trade approval, one
owner order (approved and signed, whether or not it fills), one HALT and its lift with
a reason, one held widening that waits out its hold, and one held widening cancelled
during its hold from a second session. The held widening must not change what the soak
measures: use a Mandate revision that only extends `expires_at`, which is a widening
with no effect on limits. The approval and the owner order are each signed on a
different enrolled credential of the two (OA-16).

Part 2 — Measure: approval latency from request to signature and the count of
expiries; stream resets and gaps per topic; mismatches between rendered affordances
and acting-process outcomes (target zero); client command retries (target zero); the
owner order on its own line in the digest and reports; the two enrolled credentials;
the hold value in the signed Mandate; for each hold, the time from its start to the
PUSH (or PAGE) on every enrolled device; HALT's time from tap to the acting process's
read-back (target under 5 s, design value); every UNKNOWN or reconciliation break of
the day with its resolution (target zero left open at the digest); every refusal
shown on the desk against the code the acting process recorded (target zero
differences).

Part 3 — Report. Write the day into docs/hardening/phase-8.md with the table above. If
the day does not complete, report the reason and the blocking step; do not shorten it.

Tests: none new. Run the full suite before the day.

Deliver per the Definition of done. This step is Standard (it records evidence and
changes no code).
```

**Operational evidence.**

- [ ] One full paper trading day (09:30 ET to the 16:30 ET digest, both decision windows) run from the desk only on the deployed paper binding; no host-console or broker-app action used.
- [ ] At least one signed trade approval and one owner order, each through the full Validator, signed on two different enrolled credentials.
- [ ] One HALT and one lift with a reason; HALT read back by the acting process, its latency recorded.
- [ ] One held widening that waited out its hold and one cancelled during its hold; each hold notice reached every enrolled device, with the time recorded.
- [ ] Zero UNKNOWN orders and zero reconciliation breaks left open at the digest; zero differences between refusal codes shown and recorded.
- [ ] Zero affordance mismatches and zero client command retries.
- [ ] Approval latency and expiries recorded; stream resets and gaps recorded.
- [ ] Two credentials on two devices; the hold set in the signed Mandate.
- [ ] No merge to an observed component during the day.

**Exit.** The day is recorded in `docs/hardening/phase-8.md`, and Step 13a gate 5 can read it.
