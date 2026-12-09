# Phase 7 — Operations on the Mac

> **Status: living design** — no step in this phase has started.

**Purpose.** Phase 7 turns the minimal host of Step 1i into a host that runs for days
without the owner. It writes the power, login and restart routine of D46, measures the
memory and disk budget, puts every zone on its own container network behind an egress
proxy, mounts each secret only into its zone and generates the live ticket signing key,
builds signed releases that the Mac pulls and the owner promotes, ships encrypted
backups off the Mac, and wires the external heartbeat, the three alert tiers and the
runbooks. It sits last before the soak because the soak is bound to digests (G42): the
soak can only start on a host whose releases, backups, alerts and egress are already
the ones that will carry live money. The phase proves that the host fails safe and
tells the owner. It proves nothing about fills or edge (D24).

**Ends when.** 72 hours unattended on IBKR paper with every 7H-review drill logged in
`docs/hardening/phase-7.md`, and the owner's signed soak entry checklist recorded in
the ledger; the soak clock starts then (D24, D47).

**Depends on.** 6H-review sitting 1 (6R, 6b, 6c, 6g merged and reviewed). Step 4h (owner
signing v0) for 7d. OA-9 and OA-10. 7H-evidence also needs 0H-evidence, 1H-evidence,
2H-evidence, 4H-evidence and 5H-evidence closed, and 1h, 4h and 4i merged.

**On the critical path?** Pre-soak. Every step of this phase is on the path to the soak,
and the soak clock starts only when 7H-evidence closes and the owner signs the soak
entry checklist.

**Soak-frozen components (G42).** Phase 7 runs before the soak, so no merge here starts
a soak segment. Several steps change soak-frozen components: 7a2 (`packages/core`, the
disk gauge), 7b (`packages/core` and every process's start path, for the egress proof),
7c (`services/validator` for the live key generation, `services/executor`
for `TICKET_KEY_UNKNOWN` and the sentinel read, and every process for `SECRET_IN_ENV`),
7d (`packages/core` for the manifest schema and the removal of `LIVE_BINDING_ENABLED`;
`services/validator`, `services/executor` and `py/broker_*` for the manifest check at
start and before send), 7f (the heartbeat role and the `alert_outbox` triggers are
schema migrations), and any other step with a schema migration. After 7H-evidence
closes, a change to any of these files starts a new segment, so a fix found in
7H-evidence that touches one restarts both the 7H-evidence window and the first soak
segment.

## Before you start

### Open decisions

| OD | Question | Default | Blocks |
| --- | --- | --- | --- |
| OD-33 | How does a release reach a Mac that is only on a VPN? | (a) The Mac pulls signed releases; the updater is a native launchd job under the operator account with egress to the registry only; no container mounts the Docker socket; the live database is migrated only while a promoted manifest is applied (G31); promotion follows the D47 dwell. Default may ship: **no**. | 7d and 7d2 (neither starts until the owner answers) |
| OD-54 | Paper and live storage | Settled: (b) one Postgres cluster, two databases, separate roles and migration runs; it can become (a), two clusters, if 7a2 shows memory headroom. See [OD-54](../../decisions/OD-54.md) | none: settled (Step 0c built it). 7a2 measures the headroom and writes the recommendation; a move to (a) is a separate Significant step |
| OD-63 | Widening hold | 10 minutes, a policy key in the signed Mandate; PUSH to every enrolled device; one-tap cancel from any session. Default may ship: yes. | none: default ships. 7d2 applies it to a promotion to live; 7f2 routes its notice |
| OD-07 | Where does HALT live? | A database row read on every send plus the sentinel file, which only narrows; mounted read-only into the Executors (paper and live) only; written by `granivan halt`. Default may ship: yes. | none: default ships. 7c fixes the sentinel mount; 7f2 writes it into the runbooks |
| OD-11 | Who answers the weekly IBKR two-factor prompt? | The owner, in one weekend slot (default Sunday 18:00 owner-local); one alert per IBKR username, with a deadline; unanswered by 19:45 ET Sunday (30 minutes before XSP Global Trading Hours open at 20:15 ET, MK-8) sets REDUCING at that venue and pages again. Default may ship: yes. | none: default ships. 7f2 routes the alerts |
| OD-32 | Container runtime on the Mac | Settled: Docker Desktop for Mac, see [OD-32](../../decisions/OD-32.md) | none: settled. 7a1 measures the start path of the runtime 0a chose |
| OD-50 | Data-licence readings per (class, use) | The §16 table: `IBKR` off-site backup only inside client-side encrypted journal and ledger records; `THETADATA` off-site backup no until OA-6 answers. Default may ship: no. | none for this phase: 7e is built fail-closed (no cloud copy of a store whose class is not cleared) |
| OD-60 | Soak venue if IBKR paper refuses XSP combinations | SPX on IBKR paper as a plumbing proxy. Default may ship: no. Settled by Step 3a. | 7H-evidence (the soak entry checklist names the venue); already settled before Phase 7 if 3a merged |
| OD-34 | iOS distribution | Internal TestFlight; an alert 14 days before a build expires. Default may ship: no. Settled by 9a. | none: 7f2 defines the alert class; it stays inactive until Phase 9 |
| OD-90 | Which step retires `LIVE_BINDING_ENABLED`? | Settled: Step 7d's promoted-manifest check removes it, see [OD-90](../../decisions/OD-90.md) | none: settled. 7d removes the constant |
| OD-91 | How database LOGIN roles authenticate, and where their passwords live | Settled: SCRAM-SHA-256 passwords, one secret file per role per binding (`db-<base>-<binding>`), see [OD-91](../../decisions/OD-91.md) | none: settled. 7c lists the files in `deploy/secrets.yaml` |
| OD-92 | What gates the desk's live connection once `LIVE_BINDING_ENABLED` is gone? | Settled: the `desk` role's grants only, see [OD-92](../../decisions/OD-92.md) | none: settled. 7d opens the connection |
| OD-93 | Which live services mount the live broker account id file? | Settled: `executor-live`, `validator-live`, `ibkr-orders-live` and `ibkr-read-live`, see [OD-93](../../decisions/OD-93.md) | none: settled. 7c lists the file in `deploy/secrets.yaml` |

### Owner actions

| OA | What | Needed by | Effect if not done |
| --- | --- | --- | --- |
| OA-9 | Apple Developer Program enrolment (UI-17, UI-23) | 7a1 per the register; used by 7c (APNs key) and 7f2 (push transport) | 7c leaves the APNs key slot empty and the notifier's APNs transport refuses to start; 7f2 records "no verified PUSH transport" and routes the widening-hold notice and device-registry changes as PAGE (§15, §18.2) |
| OA-10 | Mac, UPS and a heartbeat-service account that escalates to SMS and phone call (MH-28) | 1i; 7a1 (UPS), 7a2 (memory size), 7f (paging) | Phase 7 cannot start: there is no host to measure and nothing can page |
| OA-1 | The backup question to IBKR (sent with OA-3): does an encrypted off-site copy of journal records that hold IBKR quotes count as "a system accessible by a third party" (DT-26)? | 7e | 7e keeps every database that holds IBKR-delivered values off any cloud target; off-site copies go to owner-held media only. Every journal holds the VenueQuote of its orders (§16), so until OA-1 answers this covers both trading databases and the ledger spool, and the off-site copy is only as recent as the last media rotation |
| OA-16 | Hardened Apple ID and a second signing device | 4h (already); 7d2 and 7H-review use it | A promotion and the device drills cannot be exercised from two devices |
| OA-17 | Second IBKR two-factor method | 13a | The lost-phone runbook of 7f2 carries an open item |

OA-23 covers three more owner acts this phase needs: an off-site backup target account
(7e); a hardware security key on the Tailscale admin login (7b); owner-held backup
media and a place to keep it off-site (7e).

### Facts this phase rests on

| Fact | What it says | Used in |
| --- | --- | --- |
| MH-1 | macOS 27 is current; build every image native `linux/arm64` | 7a1, 7d |
| MH-2 | launchd on macOS 27 does not load a plist that carries the quarantine attribute | 7a1, 7d2 |
| MH-3 | Docker Desktop is a per-user app; autostart at sign-in; Apple GPU work runs natively, outside containers | 7a1, 7a2 |
| MH-7 | No Mac container runtime is documented to start at boot without a logged-in user | 7a1 |
| MH-8 | The IB Gateway image is third-party (gnzsnz), cosign-signed; its `stable` tag is rebuilt weekly so its digest moves; signing covers the image only | 7d |
| MK-8 | XSP Global Trading Hours open at 20:15 ET (orders from 20:00) | 7f2 |
| MH-10 | IB Gateway restarts daily; weekly authentication from Sunday 01:00 ET | 7f, 7f2, 7H-review |
| MH-11 | Every IBKR username needs a human for two-factor; about 3 minutes to acknowledge | 7f2 |
| MH-14 | Energy settings: prevent sleep, wake for network, start after power failure, UPS options | 7a1 |
| MH-15 | With FileVault on there is no automatic login; SSH unlock exists on macOS 26+; whether it gives a GUI session is unknown | 7a1 |
| MH-16 | LaunchDaemons run without a user, LaunchAgents per user session | 7a1, 7c |
| MH-17 | No supported "never restart in market hours" control on an unmanaged Mac beyond turning automatic install off | 7a1 |
| MH-18 | chrony works on macOS; no Apple figure for its own drift | 7a1 |
| MH-19 | A USB UPS shows UPS Options; macOS shuts down at the first of time, battery or remaining-time limits | 7a1 |
| MH-20 | Memory options of the Mac models | 7a2 |
| MH-21 | Tailscale: free plan limits, HTTPS certificates publish names in CT logs, Funnel off by default, node keys expire after 180 days unless disabled per device | 7b |
| MH-22 | Local model stack (mlx); sizes the native GPU reservation as an estimate | 7a2 |
| MH-24 | Self-hosted runners are unsafe; artifact attestations on private repositories need GitHub Enterprise Cloud; cosign verification checks the digest | 7d |
| MH-25 | Compose secrets are single files at `/run/secrets/<name>`, granted per service | 7c |
| MH-26 | Copying a live Postgres data directory is not a backup | 7e |
| MH-27 | pgBackRest 2.60.1 current; before 2.59.3 weak encryption subkeys; an upgrade does not replace a weak subkey made by `stanza-create` | 7e |
| MH-28 | Healthchecks.io: SMS and phone only on paid plans (Business: 50 SMS, 20 phone calls a month); a monitor on the Mac cannot report its own death | 7f, 7f2 |
| MK-26 | Public failure cases, Knight Capital 2012 among them: a stale binary on part of the live path | 7d, 7d2 |
| UI-17 | Push and Time Sensitive need the paid Apple Developer Program | 7c, 7f2 |
| UI-18 | APNs: outbound HTTPS to `api.push.apple.com:443`, `.p8` token auth, best effort | 7c, 7f2 |
| UI-28 | The passkey relying-party id is the tailnet host name; renaming the tailnet or machine orphans every passkey | 7b |
| DT-26 | IBKR FAQ Q5: no upload of API data into a system a third party can reach | 7e |

**Unknowns this phase measures (each becomes a file under `docs/facts/`).**

| Unknown | Measured in |
| --- | --- |
| Whether `fdesetup authrestart` serves a planned restart and the stack comes back without typing the password | 7a1 |
| Cold boot to stack healthy, in minutes, with the owner unlocking by hand | 7a1, again in 7H-review |
| Whether the owner's UPS is recognised and the shutdown hook runs before macOS powers off | 7a1 |
| Host and container clock drift under chrony | 7a1 |
| Memory of every process at the 7a2 load, and at 100k quote rows | 7a2, 7H-review |
| Whether Docker Desktop internal networks block direct egress on macOS | 7b |
| Whether pf can block outbound traffic by macOS user (`granivan-lib`) | 7b |
| Whether IB Gateway's connection to IBKR passes through an HTTP CONNECT proxy, and which hosts and ports it uses | 7b |
| The file mode a Compose secret has inside a container on the runtime OD-32 chose | 7c |
| How a running container learns the image digest it was started from | 7d |
| Whether the Tailscale plan in use offers Tailnet Lock | 7b |
| Which object-store permissions pgBackRest 2.59.3+ needs when the target credential may not delete | 7e |
| Which PUSH transport works before the iOS app exists | 7f2 |
| How the heartbeat service counts SMS and phone calls on a repeated page | 7f |
| Ledger verify of 100,000 synthetic records on the Mac (CI figure from 0H-evidence: under 60 s) | 7H-review |

### Ported from

| What | From | Used in step |
| --- | --- | --- |
| At-rest posture and fail-closed monitors (FileVault trade-off; a probe that could not observe fails) | inflect-compliance `docs/encryption-data-protection.md`, `docs/epic-c-security.md` (reference; drop GCP, Caddy, SIEM) | 7a1, 7e |
| Recovery class declared per job (re-collect, reconcile, or pause for the owner) | inflect-compliance `src/lib/agentic/agent-driver.ts`, `src/lib/agentic/drivers/checkpoint-store.ts` (pattern; drop `Record<AgentDriver>` and checkpoint tables) | 7a1, 7H-review |
| Zone confinement: one internal network per zone, CONNECT egress proxy, four-fact proof at start and each session window | inflect-compliance `deploy/docker-compose.harness-scanner.yml`, `docs/implementation-notes/2026-11-08-harness-scanner-egress-proxy.md` (design only: the proxy code left that repository; write it new) | 7b |
| CIDR checks over parsed addresses (the v6 and mapped-v4 gaps listed in the port) | inflect-compliance `src/app-layer/automation/webhook-safety.ts`, `src/lib/security/egress-allowlist.ts` (rewrite; drop the billing gate) | 7b |
| Egress allowlist guard: every outbound sink passes the checked dial | inflect-compliance `tests/guards/ssrf-egress-coverage.test.ts` (pattern; the sinks are granivan's) | 7b |
| Third-party container hygiene: own minimal env file, pin by digest, preflight bind-mount sources | inflect-compliance `deploy/docker-compose.pipelock.yml`, `deploy/openshell/README.md` (pattern; pipelock itself is not ported) | 7b, 7c |
| Key custody and rotation runbook (rotate at the broker, re-seal, verify read-only, revoke old) | inflect-compliance `docs/epic-b-encryption.md`, `src/app-layer/jobs/key-rotation.ts` (reference; drop tenant fan-out) | 7c |
| Image build, scan, sign; release identity | inflect-compliance `.github/workflows/ghcr-publish.yml`, `.github/workflows/release.yml`, `.releaserc.json` (adapt: arm64, scan before push, sign; drop Watchtower and `:latest`) | 7d |
| Fixed host action list and its guard tests | inflect-compliance `deploy/vm-apply/vm.sh`, `deploy/vm-check/remote.sh`, `tests/guards/vm-apply-workflow.test.ts` (pattern; the trigger is a signed promotion, never a workflow reaching the host) | 7d2 |
| Post-deploy and post-promotion smoke, read-only | inflect-compliance `scripts/smoke-prod.mjs` (drop login probes; run on the Mac over the tailnet only) | 7d2 |
| Migration safety: no migrate on start; failed and edited migration checks | inflect-compliance `scripts/check-failed-migration.mjs`, `scripts/check-applied-migration-drift.mjs`; `scripts/entrypoint.sh` line 44 as the counter-example | 7d, 7d2 |
| Restore drill freshness; backup permissions guard; DR runbook shape | inflect-compliance `.github/workflows/restore-drill-freshness.yml`, `tests/guards/deploy-backups-are-root-only.test.ts`, `docs/disaster-recovery.md` (pattern; pgBackRest replaces `pg-dump-to-s3.sh`) | 7e |
| External push heartbeat by proof of work; host reporters on launchd; work-not-done alerts with an absence arm | inflect-compliance `src/app-layer/jobs/worker-heartbeat.ts`, `infra/reporters/work-overdue-reporter.sh`, `infra/alerts/policies/work-overdue.json` (invert inbound probing to outbound pings) | 7f |
| Trigger-written alert outbox; claim-and-lease delivery; alert routing matrix | inflect-compliance `src/app-layer/usecases/a2a-push.ts`, `src/app-layer/notifications/processOutbox.ts`, `src/app-layer/notifications/agentic.ts` (strip A2A, tenants, templates) | 7f, 7f2 |
| Scheduled control tests (a check with nothing to examine is INCONCLUSIVE) | inflect-compliance `src/app-layer/jobs/control-test-runner.ts` | 7f |
| Ledger-tail event feed: followers read committed records by `(account_id, seq)` from a persisted cursor | inflect-compliance `src/app-layer/automation/automation-bus.ts`, `src/app-layer/automation/event-contracts.ts`, `src/app-layer/automation/events.ts` (pattern; drop `RequestContext`, tenants and the `globalThis` bus) | 7f |
| Signed outbound webhook headers and batch id | inflect-compliance `src/app-layer/events/webhook-headers.ts`, `src/app-layer/integrations/webhook-crypto.ts` (lift; rename the `X-Inflect-*` headers) | 7f, 7f2 |
| Alert classes held to what code emits, and an always-firing canary | inflect-compliance `tests/unit/prometheus-rules-match-emitted-metrics.test.ts`, `tests/helpers/grafana-alert-rules.ts` (pattern only; no Prometheus or Grafana in v1) | 7f |
| Daily vendor canary that fails, never skips, when not exercised | LuxAlgo/whale-options `scripts/canaries/` (rebuild the idea; MIT; listed in `04-port-github.md`) | 7f |
| Trading-incident runbook shape | inflect-compliance `docs/incident-response.md`, `src/lib/incidents/deadlines.ts` (strip NIS2) | 7f2 |
| Mailer provider seam (only if an email transport is chosen) | inflect-compliance `src/lib/mailer.ts` (adapt; pass the transport explicitly) | 7f2 |
| SLO document format | inflect-compliance `docs/slos.md` (reference; numbers are granivan's) | 7f2 |
| Runbook skills packaging: diagnostic skills that hold no rules of their own | inflect-compliance `.claude/skills/steward/SKILL.md`, `.claude/skills/identity-chain-diagnostic/SKILL.md`, `.claude/skills/VENDORED.md`, `tests/guardrails/vendored-openshell-skills.test.ts` (reference; content is inflect's) | 7f2 |
| External heartbeat service | healthchecks/healthchecks, BSD-3-Clause: used as a hosted service under OA-10, no code copied | 7f |
| Backups | pgBackRest (MIT), dependency pinned at 2.59.3 or later (MH-27) | 7e |
| Image signing | sigstore cosign (Apache-2.0), dependency | 7d |

Not ported: Watchtower auto-update (breaks G31); GitHub workflows that reach the host or
a self-hosted runner on the Mac (OD-33, G30, G32, MH-24); `deploy/init-roles.sh` (grants
ALL); migrate on container start; the Sentry SDK; pipelock as a dependency.

### Register entries added after the phase reviews

The reviews of the phase files found points that had no decision id. The register
(`00-decisions.md`) now holds them. Where a step below says a point has no id, or tells
you to stop and ask the owner about it, read the entry first. Apply its recommended
default where "default may ship" is yes, and record that in the pull request.

| Id | Covers |
| --- | --- |
| OD-72 | Whether a release rollback waits out the widening hold |
| OD-73 | How release images are signed |
| OD-74 | Where the backup cipher pass lives (default may not ship) |
| OD-75 | Acknowledging and muting alerts; PUSH routing before the iOS app; UPS; paging credit |
| OA-23 | Backup target, backup media, and a security key on the Tailscale admin login |

## Steps

| Step | Title | Depends on | Change class | Tag |
| --- | --- | --- | --- | --- |
| 7R | Re-baseline Phase 7 | 6H-review (sitting 1) | Standard | pre-soak |
| 7a1 | Host power, login and restart routine | 7R | Significant | pre-soak |
| 7a2 | Resource budget | 7a1 | Significant | pre-soak |
| 7b | Network zones and egress | 7a2 | Significant | pre-soak |
| 7c | Secrets and key custody | 7b | Significant | pre-soak |
| 7d | Releases: signed images, the manifest and the G31 check | 7c, 4h | Significant | pre-soak |
| 7d2 | Releases: updater, promotion and rollback | 7d | Significant | pre-soak |
| 7e | Backups and restore | 7d2 | Significant | pre-soak |
| 7f | Heartbeat, PAGE path and disk actions | 7e | Significant | pre-soak |
| 7f2 | Notifier, DIGEST and runbooks | 7f | Significant | pre-soak |
| 7H-review | Hardening review of Phase 7 | 7f2 | Significant | pre-soak |
| 7H-evidence | Operational evidence of Phase 7; the soak starts | 7H-review, 0H-evidence, 1H-evidence, 2H-evidence, 4H-evidence, 5H-evidence | Standard | pre-soak |

Steps 7d and 7f of the step outline are each split in two here, because each was more
than one reviewable pull request. 7d keeps the first part and 7d2 is the second; 7f keeps
the first part and 7f2 is the second. A reference to Step 7d or Step 7f elsewhere in the
roadmap means both parts unless it names one.

### Step 7R — Re-baseline Phase 7

**Goal.** Bring this phase file in line with the code as built, the facts sheet and
every decision taken since it was written, before any step of the phase starts.

**Depends on.** 6H-review (sitting 1).  **Change class.** Standard  **Open decisions.**
OD-33, OD-54, OD-63, OD-07, OD-11, OD-32, OD-50, OD-60, OD-34 (re-check only).

```text
You are implementing Step 7R of the granivan roadmap: Re-baseline Phase 7. This is a
documentation-only pull request. Change no code, no configuration and no test.

Read first: CLAUDE.md; docs/roadmap/02-architecture.md (§3 zones, §3.3 keys, §3.4 database
roles, §3.5, §4.14 device registry, §4.15 release manifest, §5.3 to §5.6 trading state and
triggers, §6.4.1 sender lease, §6.4.2 client order id, §6.4.3 gateway restart window, §14,
§15, §16 off-site backup column, §17, §18, global rules G25, G28 to G32, G39 to G42, G49);
docs/roadmap/00-decisions.md (D18, D24, D38, D46, D47, D48; OD-07, OD-11, OD-32, OD-33,
OD-34, OD-50, OD-54, OD-60, OD-63; OA-1, OA-9, OA-10, OA-16, OA-17); docs/roadmap/phases/
phase-07-operations.md (all of it); docs/roadmap/01-facts.md section "Mac host" and UI-17,
UI-18, UI-28, DT-26, and every file under docs/facts/ dated after this phase file.

Open each of these in the code as built and compare it with what this phase file assumes.
Write down every difference.
1. The host as Step 1i left it: the operator account, how the container runtime starts
   (OD-32's choice), the energy settings, chrony and the skew gate, the compose files
   under deploy/.
2. The zone process skeletons and typed env modules of Step 0e; the boot refusal on a
   wrong-zone key; where the paper ticket key from Step 1d lives.
3. The ledger spool and the vendor_blob store of Steps 0d and 2b: are vendor_blob bytes
   inside the Postgres cluster or in files on a host volume? This decides whether the
   7e cloud copy is possible at all.
4. The journal states, the client order id format and the restore epoch of Steps 1e
   and 1e2; the sender lease and the "stop old executor first" rule.
5. The trading-state triggers of Step 4e: is there a DISK trigger and a heartbeat-gap
   trigger, and which process and database role writes each?
6. The owner-signature verifier library, the device registry, `owner_command`, the
   `promotion` table, the widening hold and the interim hold notice of Step 4h; the
   host-console CLI (`granivan enrol`, `granivan halt`) and its path.
7. The view API and desk v0 of Step 1h: which TLS terminator was chosen (Tailscale
   Serve or a Caddy container) and on which loopback port the desk listens.
8. The session table of Step 1g0 (entry windows, the gateway restart window) and the
   IB Gateway containers of Step 5a (images, pinned digests, -Xmx if set).
9. Database roles of Step 0c against §3.4. §3.4 lists no role for the `heartbeat`
   process, yet §5.5 makes it the detector of the disk trigger (so it must insert a
   trigger hold) and §18.1 has it read counts. §3.4 also lists no role that may run live
   migrations, yet 7d2's updater must. Record what exists.
10. Any table or module this phase file names that does not exist yet (for example
   `alert_outbox` (7f), the digest-row table of 7d, `services/notifier` (7f2),
   `services/heartbeat` (7f), `services/egress-proxy` (7b)): list it as "to be created
   by step X".
11. Where shared Python code lives (a package the Python services already import), the
   path of the host-console CLI, and whether `docs/hardening/` exists. Steps 7b, 7a1,
   7c, 7d2 and 7e add subcommands to that CLI and a Python copy of the egress proof.
12. Whether the Step 4h command table (§9.3) has a class for acknowledging a PAGE.
   7f needs one; if none exists, list it as a gap for the owner.
13. The Step 0f metrics and log interface (7f2 gives it its Postgres store) and the
   Step 0f egress scanner (7f and 7f2 scan alert payloads with it): their paths, and
   whether a Python copy exists.

Then re-check every open decision and owner action listed above in 00-decisions.md and
docs/decisions/. If one was settled, cite the file and update this phase file's tables
and prompts. If OD-33 is still open, keep Steps 7d and 7d2 marked "Do not start" as
they already are.

Edit docs/roadmap/phases/phase-07-operations.md only. Keep every step id. Put every
difference in the pull-request body as a list: what the file said, what the code does,
what you changed. Stop and ask the owner, without editing, where a difference would
change a safety rule: a secret reachable from a second zone, a path that sends while
the journal is unreadable, an exit blocked by an entry gate, a widening without a
signature, or a backup that carries a secret or uncleared licensed bytes off the Mac.

Deliver per the Definition of done. This step is Standard (documentation only).
```

**Hardening.**
- [ ] Every contract in items 1 to 13 is listed in the pull-request body with "matches"
  or the difference found.
- [ ] Every OD and OA row in "Before you start" was re-read in `00-decisions.md` and in
  `docs/decisions/`; a settled one cites its file.
- [ ] Every fact cited in this file still exists with the same meaning; a fact written
  after this file was drafted is added where it binds.
- [ ] The location of `vendor_blob`, the existence of a `heartbeat` database role and
  the role that runs live migrations are stated explicitly, because 7d2, 7e and 7f
  depend on them.
- [ ] No code, configuration or test file changed (the diff touches only this phase
  file).
- [ ] Every difference that touches a safety rule was raised to the owner, not edited.

**Exit.** The phase file matches the code as built and the registers, and the pull
request lists every difference it found.

### Step 7a1 — Host power, login and restart routine

**Goal.** The Mac has the D46 routine written, measured and checked by code: FileVault
on, manual unlock after any reboot, planned restarts only outside market hours,
automatic macOS installs off, a bare operator account, the `granivan-lib` user for
native services, and a UPS shutdown hook that stops the stack in order. After this step
the owner knows how long the stack takes to come back and the host refuses to drift
from the settings the routine needs.

**Depends on.** 7R.  **Change class.** Significant (host security boundary; the
shutdown order touches the Executor's stop path).  **Open decisions.** OD-32 (read only);
OD-44 is closed by D46.

```text
You are implementing Step 7a1 of the granivan roadmap: Host power, login and restart
routine.

Read first: CLAUDE.md; docs/roadmap/02-architecture.md (§3, §3.5 "operator account is
bare" and "native services are fenced", §5.6, §14 rows "FileVault" and "Docker socket",
§17 clock skew, §18.5 "Restart", G3, G28, G32); docs/roadmap/00-decisions.md (D38, D46,
OD-32, OA-9, OA-10); docs/roadmap/phases/phase-07-operations.md ("Step 7a1");
docs/roadmap/01-facts.md (MH-1, MH-2, MH-3, MH-7, MH-14, MH-15, MH-16, MH-17, MH-18,
MH-19); port source inflect-compliance docs/encryption-data-protection.md (FileVault
trade-off only) and src/lib/agentic/agent-driver.ts (the recovery-class idea only);
and the code as built: deploy/ (compose files, any launchd plist), the host setup of
Step 1i, the shutdown handler of Step 0f, the skew gate of Step 1i, the host-console CLI
of Step 4h (path recorded by 7R).

Before you change anything, check that the Step 1i host setup, the Step 0f shutdown
handler with its per-stage budget, the Step 1i skew gate and the compose files exist as
this prompt assumes. If one differs, stop and report the difference. Do not build
around it.

Build:
1. docs/runbooks/host-restart.md: the D46 routine. FileVault on. After any reboot the
   stack is down until the owner types the password at the Mac; the heartbeat pages
   within 5 minutes (D46). Planned restarts only by the owner, outside market hours
   (not between 09:00 and 16:30 ET on a session day, per the session table), never
   with a working entry order, and never between the owner's weekly IBKR login slot and
   its 19:45 ET Sunday deadline (OD-11), because a restart there can cost the weekly
   two-factor session (MH-10, MH-11). macOS updates by hand at weekends with a checklist:
   set AWAY or confirm no session until Monday, check open structures and resting
   profit-takes, install, unlock, wait for stack healthy, run the post-start checks of
   item 4, lift AWAY by signature. Travelling: AWAY (no new entries); resting
   profit-takes stay at the broker (D38). Remote Login (macOS SSH) stays off; D46 uses
   no LAN unlock device.
2. A paper probe, run by hand on the owner's Mac and recorded as a fact file
   docs/facts/<date>-fdesetup-authrestart.md: whether `sudo fdesetup authrestart`
   brings the Mac back to a logged-in operator session with the container runtime
   started and the stack healthy, without typing the password. Record the macOS
   version, the steps, the result and the time. If it works, the runbook may use it for
   planned restarts only; it never runs from a script or on a schedule. If it does not,
   the runbook says so.
3. A second fact file: cold boot (power button) to stack healthy, in minutes, split into
   power-on to unlock prompt, unlock to operator session, session to runtime ready,
   runtime ready to every zone's readyz green. Run it three times; record each.
4. deploy/host/check-host.sh (a read-only checker, run at login by a LaunchAgent in
   deploy/launchd/ and on demand by a new `granivan host-check` subcommand of the Step 4h
   host-console CLI): FileVault on (`fdesetup status`); automatic macOS install off
   (MH-17); "prevent automatic sleeping", "wake for network access" and "start up after
   a power failure" as the routine needs (MH-14, read with `pmset -g`); Remote Login off
   (`systemsetup -getremotelogin`); the operator account has no account in Internet
   Accounts (Mail, iCloud mail or other), no browser in /Applications other than
   Safari, and no developer tools (check for Xcode command line tools with
   `xcode-select -p`, Homebrew in the operator's path, `git`); chrony
   running and offset under 1 s (MH-18); the `granivan-lib` user exists, has no login
   shell, no admin group, no read access to deploy/secrets (test by `sudo -u
   granivan-lib test -r` on every secret file); no plist under deploy/launchd carries
   the quarantine attribute (MH-2). Each check prints PASS, FAIL or NOT_OBSERVED; any
   FAIL or NOT_OBSERVED exits non-zero. A check that could not look never passes.
5. The `granivan-lib` user and deploy/launchd/: a LaunchDaemon template with
   `UserName=granivan-lib` for native GPU services (MH-16), and a stub native service
   `library-gpu-stub` that only listens on a Unix socket with a per-caller token and
   answers health. Step 7b proves its confinement; Phase 12 replaces the stub.
6. UPS shutdown hook (MH-14, MH-19): configure UPS Options to shut down on the first of
   battery level or time on battery (values written in the runbook after measuring the
   UPS runtime under the stack's load). The hook is deploy/host/stop-stack.sh, run by a
   LaunchAgent in the operator session (deploy/launchd/), because Docker Desktop runs in
   that session (MH-3, MH-16): at login it waits; on SIGTERM at logout or system
   shutdown it stops the stack, with the plist's `ExitTimeOut` set to the measured
   budget. It stops the stack in the Step 0f order: executors first (stop intake, let a
   send in progress commit its journal state, confirm exit), then validators, worker,
   desk, then Postgres last with a clean shutdown. The hook sends nothing and cancels
   nothing at the broker: resting profit-takes stay where they are (D38, §5.6). A hook
   that cannot finish inside the UPS budget leaves Postgres to crash recovery; record
   that budget. Whether macOS waits for the hook before Docker Desktop quits and power
   goes off is unknown: pull the UPS's mains plug once with the paper stack running and
   record what happened as a third fact file, docs/facts/<date>-ups-shutdown-hook.md. If
   the hook does not run, say so in the runbook and the PR body; do not claim an ordered
   stop. A host reporter (deploy/host/report-power.sh, a LaunchAgent, every 60 s) writes
   the power source (AC or UPS battery, from `pmset -g batt`) to
   <data directory>/host-status/power.json (<data directory> is the granivan data
   directory Step 1i made; 7b and 7f use the same host-status directory); 7f records each change in the ledger and
   shows it. Running on battery does not change trading state (a new trigger would be a
   design change).
7. A recovery class per process, declared in one table (deploy/recovery-classes.yaml)
   and checked by a test to cover every compose service and native job: RECOLLECT
   (observer jobs), RECONCILE (executor: on start it reconciles before any send, and
   every RESERVED or SEND_ATTEMPTED entry without broker evidence becomes UNKNOWN), or
   WAIT_FOR_OWNER (anything that needs a signature). 7H-review kills each container
   against this table.
8. The Docker runtime starts at operator login only (MH-3, MH-7); `restart:
   unless-stopped` on every service; no service starts before Postgres is healthy.

Out of scope: memory limits (7a2), networks and pf (7b), secrets (7c), the heartbeat
(7f). Do not enable FileVault-off, automatic login, or any unlock device.

Tests: a unit test of check-host.sh's parser on recorded outputs, including a missing
command (must be NOT_OBSERVED, exit non-zero); a test that every compose service and
launchd job appears in recovery-classes.yaml; a test that the shutdown hook stops the
executor before Postgres and waits for its exit (run stop-stack.sh against the dev stack
of Step 1a2 with the fake broker, killing the hook mid-way); a test against the same
fake broker that counts zero broker calls while the hook runs; a guard test over
deploy/ that fails on any `fdesetup authrestart` in a script or plist; a test that the
LaunchDaemon template names `granivan-lib` and never the operator. The three fact files
are paper probes run by hand on the Mac; CI never runs them.

Deliver per the Definition of done. This step is Significant (host security boundary
and the executor stop order): the pull request carries a rollback plan (revert the
plists and the hook; the host settings are reverted by the runbook's undo list) and a
risk assessment (an unclean stop of the executor leaves UNKNOWN entries, which is the
designed outcome, never a resend).
```

**Hardening.**
- [ ] The `fdesetup authrestart` probe, the three cold-boot timings and the UPS hook
  run exist as fact files with dates, macOS version and raw times.
- [ ] `check-host.sh` exits non-zero on every FAIL and on every NOT_OBSERVED; a test
  feeds it an output where a command is missing and it does not pass.
- [ ] `granivan-lib` cannot read any file under the secrets directory; the check runs
  the read as that user and proves the refusal.
- [ ] No launchd plist under `deploy/launchd/` carries the quarantine attribute; the
  check would fail if one did (MH-2).
- [ ] The shutdown hook stops the executor before Postgres, waits for its exit, and a
  kill of the hook mid-way leaves only UNKNOWN entries, never a second send.
- [ ] Every compose service and launchd job has a recovery class; a service without
  one fails the test.
- [ ] Automatic macOS install off and Remote Login off are checked by code, not only
  written in the runbook.
- [ ] The runbook forbids a planned restart inside 09:00 to 16:30 ET on a session day,
  with a working entry order, and inside the OD-11 weekend login slot, and names the
  AWAY step for travel.
- [ ] Nothing in this step runs `fdesetup authrestart` from a script, a schedule or a
  LaunchAgent; a guard test over `deploy/` fails on one.
- [ ] The power reporter writes AC or battery every minute (7f records and shows it);
  running on battery does not set or lift any trading state.
- [ ] The shutdown hook sends no order and cancels no resting order; a test against the
  fake broker counts zero broker calls during the hook.

**Exit.** The restart routine is in `docs/runbooks/host-restart.md`, its two
measurements are facts, and `check-host.sh` passes on the owner's Mac.

### Step 7a2 — Resource budget

**Goal.** A measured memory and disk budget for the whole stack on the owner's Mac,
turned into per-container memory limits and disk thresholds that code checks. After
this step no container can take memory from the Executor by growing without bound,
the tape lives on its own host volume with a written retention rule, and OD-54's
two-cluster option has a measured answer.

**Depends on.** 7a1.  **Change class.** Significant. The step outline lists it as
Standard (configuration and a read-only gauge; the actions on the thresholds are wired
in 7f), but the disk gauge goes into `packages/core`, a soak-frozen component (G42),
and §13.4 makes any change to one Significant.  **Open decisions.** none (OD-54 is
settled as (b); item 5 measures the headroom that would let it become (a)).

```text
You are implementing Step 7a2 of the granivan roadmap: Resource budget.

Read first: CLAUDE.md; docs/roadmap/02-architecture.md (§3.1 storage per OD-54, §3.2 zone
table, §5.5 row "Disk at 80%", §18.3 disk, G25, G43); docs/roadmap/00-decisions.md (OD-54,
OA-10); docs/roadmap/phases/phase-07-operations.md ("Step 7a2"); docs/roadmap/01-facts.md
(MH-3, MH-15, MH-16, MH-20, MH-22); and the code as built: deploy/ compose files, the
IB Gateway containers of Step 5a, the tape writer of Step 2b, the ledger spool of Step 0d,
the recovery-classes table of Step 7a1.

Before you change anything, check that the compose files declare every process of the
§3.2 zone table that exists so far, that the tape writer of Step 2b writes to a path you
can move to a volume, and that the ledger spool path of Step 0d is configurable. If one
differs, stop and report the difference. Do not build around it.

Build:
1. A load script, deploy/budget/measure.sh, that runs the paper stack on the owner's Mac
   with the fake broker personalities of Step 1a2 and the Step 5a IB Gateway containers
   (`ibgw-paper` logged in to IBKR paper outside market hours), replays one recorded
   session day with the Step 1a2 replay clock and seed command set to real speed (1x;
   if it cannot run at 1x, stop and report), and samples resident memory per container
   (`docker stats`), the Docker Desktop VM total, and native processes (`ps`) every 10 s
   for 60 minutes. It writes docs/facts/<date>-memory-budget.md: a table with one row per
   process (Postgres with pgvector, `ibgw-paper`, `ibgw-live` started in its idle state
   with no login, `ibgw-read` likewise, desk, worker, both validators, executor, each
   Python service, the notifier and heartbeat if present, the egress proxy if present,
   VM overhead, the native stub, and a native peak reserved for Phase 12 and Phase 14
   work at the figure MH-22 allows to estimate, marked "estimate"). Columns: p50, p99,
   max, chosen limit. IB Gateway JVMs run with an explicit -Xmx; record the value.
2. Per-container `mem_limit` in the compose files: the measured max plus 25% headroom,
   rounded up to 64 MiB. The Docker Desktop VM memory is set to the sum plus 25%. The
   native reservation is what remains of the Mac's memory (MH-20) after the VM; if it
   is negative, stop and report: the Mac is too small and OA-10 must be revisited.
   An Executor that hits its limit is killed and restarts as RECONCILE (7a1); its
   journal turns every unconfirmed send into UNKNOWN. No limit is ever set below the
   measured max.
3. A disk gauge library, packages/core/src/host/disk.ts (pure, no I/O in the core
   function): input = used and total bytes per watched volume; output = the highest
   level among OK, PUSH_70, REDUCING_80, PAGE_90 (§18.3). The watched volumes: Postgres
   data, the ledger spool, the tape volume, logs, the Docker VM disk. An unreadable
   volume returns NOT_OBSERVED, never OK. The thresholds 70, 80 and 90 percent are
   constants in one file, named for the rule, not policy keys. 7f wires the actions:
   PUSH at 70, REDUCING at 80 (§5.5), PAGE at 90.
4. The tape moves to its own host volume (deploy/compose: a named bind mount under the
   granivan data directory). deploy/retention.yaml states, per licence class, the
   maximum age the 6i register or the vendor's terms give, or "keep" where none is
   given. Nothing is deleted in this step: deletion happens only through the Step 6h
   purge CLI. A daily check lists rows past their maximum age; the list goes into the
   DIGEST from 7f2 on. The volume size is set for at least 12 months at the growth
   rate measured in 2H-evidence; write the figure.
5. OD-54: compute the memory a second Postgres cluster would add (a second instance at
   the measured shared_buffers and connection count) and the headroom left. Write the
   recommendation into the PR body and docs/facts/<date>-memory-budget.md. Do not split
   the cluster in this step: if the owner chooses (a), that is a separate Significant
   step (database topology), recorded as a gap in the PR body.
6. Re-measure hook: `deploy/budget/measure.sh --rows 100000` seeds 100,000 quote rows in
   the paper database before sampling. 7H-review runs it.

Out of scope: alert routing and the REDUCING write (7f); backups (7e).

Tests: property tests of the disk gauge (monotone in used bytes; the highest volume
wins; NOT_OBSERVED for zero or missing totals; exactly 70.0% is PUSH_70); a guard test
that every compose service has a `mem_limit` and that no limit is below the measured max
in the committed budget table (parse both files); a guard test that the tape path is the
named volume; a test on the dev stack that kills the Executor with SIGKILL (what the
memory limit does) and shows it restarts in RECONCILE and sends nothing before reconciliation. The
measurement itself is a paper probe run by hand on the Mac.

Deliver per the Definition of done. This step is Significant (it adds code to
packages/core, a soak-frozen component; no money path is changed): the pull request
carries a rollback plan (remove the memory limits and the gauge; nothing acts on the
gauge before 7f) and a risk assessment (a limit set too low kills a process; an
Executor killed by its limit restarts through its reconcile path and sends nothing
before reconciliation).
```

**Hardening.**
- [ ] The memory table exists as a fact file with p50, p99 and max per process, the
  -Xmx of each IB Gateway, and the VM overhead.
- [ ] Every compose service has a `mem_limit` at least 25% above its measured max; a
  guard test fails if one is missing or lower.
- [ ] The VM memory plus the native reservation fits in the Mac's memory; the step
  stops if it does not.
- [ ] The disk gauge returns NOT_OBSERVED, never OK, for an unreadable volume; a
  property test proves it.
- [ ] The highest-used watched volume decides the level; a test with one volume at
  85% and the rest at 10% returns REDUCING_80.
- [ ] The tape is on its own named volume and `deploy/retention.yaml` has a row per
  licence class in force; nothing in this step deletes a byte.
- [ ] An Executor killed by its memory limit restarts in RECONCILE and sends nothing
  before reconciliation; a test on the dev stack proves it.
- [ ] OD-54's two-cluster cost is written with numbers, and no cluster split is made in
  this step.

**Exit.** The compose files carry measured memory limits, the disk gauge exists with its
thresholds, and the memory budget is a recorded fact.

### Step 7b — Network zones and egress

**Goal.** Every zone runs on its own internal container network whose only exit is a
per-zone egress proxy with an exact allowlist and a log. Native services cannot read a
secret or open an outbound connection. Nothing is reachable from outside the tailnet,
only enrolled owner devices reach the desk, and a weekly probe from outside proves it.
After this step G29 and G30 hold by test, not by intention.

**Depends on.** 7a2.  **Change class.** Significant (new egress path and a security
boundary).  **Open decisions.** none.

```text
You are implementing Step 7b of the granivan roadmap: Network zones and egress.

Read first: CLAUDE.md; docs/roadmap/02-architecture.md (§3.2 zone table, §3.5, §14 rows
"Packet filter" and "Docker socket", G18, G28, G29, G30, G33, G49); docs/roadmap/00-
decisions.md (D18, D48); docs/roadmap/phases/phase-07-operations.md ("Step 7b");
docs/roadmap/01-facts.md (MH-21, UI-28); port sources in inflect-compliance:
docs/implementation-notes/2026-11-08-harness-scanner-egress-proxy.md and
deploy/docker-compose.harness-scanner.yml (design only; the proxy code is not there),
src/app-layer/automation/webhook-safety.ts and src/lib/security/egress-allowlist.ts (the
address checks, to be rewritten as CIDR over parsed addresses),
tests/guards/ssrf-egress-coverage.test.ts (the guard that every outbound sink uses the
checked path), deploy/docker-compose.pipelock.yml and deploy/openshell/README.md
(third-party container hygiene: own minimal env file, pin by digest, preflight every
bind-mount source; pipelock itself is not ported); and the code as built:
deploy/ compose files, the zone env modules of Step 0e, the in-deployment dial of Step
1e, the TLS terminator chosen in Step 1h, the native stub of Step 7a1.

Before you change anything, check that each process in the compose files maps to one
zone of §3.2, that the Step 1e dial refuses non-private addresses, and which TLS
terminator Step 1h chose. If one differs, stop and report the difference. Do not build
around it.

Build:
1. One Docker network per zone (DESK, BRAIN, GATE, VAULT per binding, VENUE, QUANT,
   DATA, LIB, OPS), each `internal: true`. A process joins only its zone's network and
   the networks of the services §3.2 says it may reach. A paper process never joins a
   live network (G41). No `ports:` entry binds a non-loopback address; a loopback
   binding is allowed only for the desk behind the terminator and for Postgres if the
   native updater and the host console need it, each listed in deploy/loopback-ports.yaml.
2. services/egress-proxy (TypeScript, new code; add its row to 02-architecture.md §10 in
   this pull request): an HTTP CONNECT proxy. Run one instance per zone
   (`egress-proxy-<zone>`, one image), each joined to its zone's internal network and to
   one outbound network that no other service joins. It admits only `host:443` pairs on
   the allowlist of the calling service (deploy/egress/<zone>.yaml, one block per
   service). It identifies the calling service by its source address on the zone
   network, resolved from the compose service names through Docker's internal DNS; a
   source it cannot match gets the empty allowlist. It
   matches hosts exactly after parsing (no suffix match, no wildcard), resolves and
   checks that every address is public with CIDR checks over parsed addresses
   (IPv4, IPv6, mapped and NAT64 forms; at least `64:ff9b::/96`, `2002::/16`,
   `198.18.0.0/15`, `224.0.0.0/4`, `240.0.0.0/4` and hex v4-mapped forms such as
   `::ffff:7f00:1`, the gaps the port notes found), pins
   the connection to the checked address, and logs zone, host, decision and bytes, never
   payloads. It never retries a refused or failed connection. An empty allowlist refuses
   everything. A refused request is logged with
   reason `EGRESS_NOT_ALLOWED`. The allowlist is per service inside its zone, and starts
   with only the hosts §3.2 names: `validator-<b>` (the GATE signer), `executor-<b>`,
   QUANT and LIB have none; the VAULT order services and gateways get only their own
   broker's hosts; the VENUE read services likewise. Before you write the IBKR rows,
   measure whether IB Gateway's connection to IBKR passes through an HTTP CONNECT proxy
   and which hosts and ports it uses, and record it as a fact; a port other than 443 is
   its own reviewed entry, and if the gateway cannot use the proxy at all, stop and
   report (do not open a direct route). A new host is a reviewed change
   (G29): a guard test lists the allowlists and fails on a diff without a matching
   entry in docs/egress-hosts.md naming why.
3. The egress proof: packages/core/src/host/egress-proof.ts for the TypeScript services
   and a Python copy in the shared Python package 7R located, both run against one
   shared table of cases so they cannot drift. Every long-running process runs it at
   start and at each session window of the Step 1g0 session table. A container that
   cannot run it (the third-party `ibgw-*` images) is proved at start only, by a
   one-shot container on the same network that compose runs before the gateway starts
   (`depends_on: condition: service_completed_successfully`); under the exception below
   it records a failure and exits 0, so the gateway still starts. Write the gap (no
   session-window proof for the gateways) in the PR body. Four facts per zone: the
   proxy variables point at the proxy; one allowed host passes (where the zone has one); a canary host is
   refused by the proxy; a direct connection that skips the proxy fails. Any fact that
   cannot be observed is a failure. Every result, pass or fail, is a ledger record. A
   failure at start refuses the process start, except for `executor-<b>` and the VAULT
   order services and gateways of its binding: a refusal there would also stop every
   exit (G11, §5.6), so they start, record the failure and PAGE (wired in 7f). Write
   this exception in the PR body for the owner to accept or narrow before merge. A
   failure at a session window is the daily egress self-test failure that §14 makes a
   PAGE (wired in 7f) and sets nothing else.
4. Native fence: pf rules in deploy/pf/granivan.conf, loaded by a LaunchDaemon, that
   block all outbound traffic of the `granivan-lib` user. Measure first whether pf on
   this macOS version can match by user; record it as a fact. If it cannot, record the
   weakening in 02-architecture.md §14 in this pull request and do not claim isolation.
   Prove with the 7a1 stub: as `granivan-lib`, an outbound TCP connect to a public host
   fails and a read of a secret file fails.
5. Tailscale. Measure and record as facts: whether the plan in use offers Tailnet Lock
   (unverified, to be probed here); if it does, enable it and record the signing nodes.
   The ACL (kept in deploy/tailscale/acl.hujson, applied by the owner in the admin
   console) admits only the owner's enrolled devices, by tag or device, to the desk's
   HTTPS port on the Mac and to nothing else. Key expiry disabled on the Mac node only
   (MH-21). Neutral machine and tailnet names, because HTTPS certificates publish them in
   Certificate Transparency logs (MH-21); do not rename after 4h's enrolment unless the
   runbook's re-enrol procedure runs (UI-28). HTTPS certificates for tailnet names
   (MagicDNS on, MH-21) serve the desk through the terminator Step 1h chose; check that
   the certificate name is the relying-party id the 4h passkeys were enrolled on
   (UI-28). Tailscale admin login on a hardware key
   (an owner action). No Tailscale SSH, no Funnel. A read-only host reporter (launchd,
   operator account) runs `tailscale status --json` every 10 minutes and writes the
   Mac's own state and every other device's days left before key expiry to
   <data directory>/host-status/tailnet.json (the directory of 7a1), which the heartbeat
   container (7f) mounts read-only. The days left are shown on the ops page (Step 8d
   item 6); until that page exists, the DIGEST (7f2) lists them.
8. A guard test, in the pattern of the ported egress coverage guard, that every
   outbound network call in the TypeScript and Python services goes through the proxy
   variables or the Step 1e checked dial, and that every host on an allowlist has its
   row in docs/egress-hosts.md.
6. macOS application firewall on, stealth mode on; checked by check-host.sh (7a1).
7. The weekly external port probe (G30): a scheduled CI job (never on a pull request,
   G49) on a hosted runner, outside the tailnet. It needs the Mac's public IPv4 and IPv6
   addresses: find and record how it learns them without putting them in a public log
   (a repository secret updated by the owner, or another source measured here). It runs
   a TCP connect scan of all 65,535 ports on each address and fails on any open port.
   Its result is the job's recorded outcome; a failure is reported to the owner by the
   repository's notifications and, from 7f2 on, in the DIGEST.

Out of scope: secrets (7c), the heartbeat container and alert routing (7f, 7f2).

Tests: in CI on the dev stack: a container in each zone proves the four facts (the
allowed host is a local fake upstream; the canary is a second fake host; no test calls
a real vendor, G49); a refusal test per zone that has no allowlist; a test that a
source address the proxy cannot match to a service is refused; the TypeScript and
Python proofs run against the same case table and give the same results; parser tests for
the allowlist (wildcards and suffixes refused; an empty file refuses everything); CIDR
property tests including every address form named in the port notes; a guard that no
compose `ports:` entry binds a non-loopback address and that every loopback entry is
listed; the item 8 egress coverage guard, failing on a planted direct call. On the Mac
by hand: the pf proof, the Tailnet Lock probe, a connection attempt
from a non-enrolled tailnet device (must fail), and one run of the external probe.

Deliver per the Definition of done. This step is Significant (a new egress path and a
security boundary): the pull request carries a rollback plan (revert to the Step 1i
networks with every zone's egress off except OPS; never "allow all") and a risk
assessment (a too-narrow allowlist stops a feed, which is a stale-data REDUCING by
design).
```

**Hardening.**
- [ ] Each zone's container proves the four facts at start and records the result in
  the ledger; a process whose proof fails does not start, except the Executor and its
  order services and gateways, which start, record and PAGE so that exits are never
  stopped (G11); the owner accepted that exception in the PR.
- [ ] IB Gateway's path to IBKR through the proxy is a recorded fact; no gateway has a
  direct route out.
- [ ] The VAULT order services and VENUE read services reach only their own broker's
  hosts; `executor-<b>` and `validator-<b>` reach no host at all.
- [ ] A direct outbound connection from every zone network fails; the result for Docker
  Desktop internal networks on macOS is a recorded fact.
- [ ] The GATE signer, `executor-<b>`, QUANT and LIB have empty allowlists and every
  outbound attempt from them is refused with `EGRESS_NOT_ALLOWED`.
- [ ] The proxy refuses a host by suffix match, a wildcard entry, a private or mapped
  address (each range listed in item 2), and an empty allowlist; each case has a test.
- [ ] As `granivan-lib`, an outbound connect and a secret-file read both fail; or the
  weakening is written into §14 in the same pull request.
- [ ] No compose `ports:` entry binds a non-loopback address; a guard test fails on one.
- [ ] A tailnet device that is not enrolled cannot open the desk port; recorded run.
- [ ] Tailnet Lock availability is a recorded fact; key expiry is disabled on the Mac
  only; other devices' days left are written by the reporter.
- [ ] The external probe has run once and found no open port on any public address;
  the job never runs on a pull request.
- [ ] No Tailscale SSH and no Funnel: checked by the reporter's output, not only
  written in the runbook.
- [ ] The desk is served on a tailnet HTTPS certificate whose name is the passkeys'
  relying-party id (UI-28); every other device's days left before key expiry reach the
  DIGEST until the Step 8d ops page shows them.
- [ ] Every outbound sink goes through the proxy or the checked dial; the guard test
  fails on a planted direct `fetch` or socket.

**Exit.** Every zone's egress goes through its allowlist with a proof at start, the
desk is reachable only from enrolled devices, and the first external probe is clean.

### Step 7c — Secrets and key custody

**Goal.** Every secret on the Mac is a file that only its own zone can read, and the
live ticket signing key exists, made inside `validator-live`, with its public half in
`executor-live` only. No model-driven process has a secret in its environment, no
container can reach the Docker socket, and each kind of key has a rotation runbook that
has been run once on paper.

**Depends on.** 7b.  **Change class.** Significant (live key material and the live
signing key).  **Open decisions.** OD-07 (read only: the sentinel mount); OD-91
settled.

```text
You are implementing Step 7c of the granivan roadmap: Secrets and key custody.

Read first: CLAUDE.md; docs/roadmap/02-architecture.md (§3.1, §3.3, §3.5, §5.3 sentinel,
§14 row "Docker socket, the operator account, root", §15, §18.5 "Key rotation", G28,
G37, G41); docs/roadmap/00-decisions.md (OD-07, OD-91, D46); docs/roadmap/phases/
phase-07-operations.md ("Step 7c"); docs/roadmap/01-facts.md (MH-15, MH-16, MH-25,
UI-17, UI-18); the port reference in inflect-compliance docs/epic-b-encryption.md and
src/app-layer/jobs/key-rotation.ts (the runbook shape only); and the code as built: the
paper key generation of Step 1d, the zone env modules of Step 0e, the compose files after
7b, the order services of Steps 1b2 and 5a, the host-console CLI of Step 4h.

Before you change anything, check that Step 1d generates the paper key inside
`validator-paper` and never writes it outside its secret path, that every zone env
module reads secrets from files and not from environment variables, and where the
sentinel file of OD-07 is read today. If one differs, stop and report the difference.
Do not build around it.

Build:
1. deploy/secrets.yaml: one row per secret (name, zone, the one or two services that
   mount it, or none for a migrator file, binding, rotation runbook section). It covers
   broker write credentials per binding, read credentials, model keys (slots left empty
   until Phase 10 and 11), the heartbeat token, the off-site backup credential (filled
   in 7e), the APNs `.p8` (empty until OA-9), the release-verification public key
   (filled in 7d), the ticket keys, and the database role passwords of Step 0c (OD-91):
   one file per LOGIN role per binding, `db-<base>-<binding>`, mounted only into that
   role's process. The migrator's file is mounted into no Compose service, so its row
   names none: only the migrate command reads it, on live only inside Step 7d2's
   updater, a launchd job and not a service, during an apply (§3.4).
   Compose secrets are generated from this file (MH-25): each is a single file at
   `/run/secrets/<name>`, granted only to the services listed, mode 0400 inside the
   container. MH-25 does not say whether a file-based Compose secret keeps the mode you
   set on the runtime OD-32 chose: measure the mode inside a container, record it as a
   fact, and make each process refuse to start on a secret file readable by another
   user. The host secrets directory sits under the granivan data directory, owned
   by the operator account, mode 0700, and is listed in the 7e backup exclusions.
2. Guard tests over the generated compose: a secret is granted to services of one zone
   only; a paper service holds no live secret and the reverse (G41); `worker-*`,
   `validator-review-*`, `desk` and every process that calls a model or serves the desk
   has no variable whose name or value matches the secret patterns (keys, tokens,
   passwords); no service mounts `/var/run/docker.sock` or any path that resolves to
   it; no service mounts the secrets directory as a whole. A process that finds a
   secret in its environment at start refuses to start (`SECRET_IN_ENV`).
3. Docker Desktop file sharing limited to the granivan data directory and the secrets
   directory (§14). check-host.sh (7a1) reads the Docker Desktop settings file and fails
   on any other shared path; the settings path is recorded as a fact for the installed
   version.
4. Live ticket signing key: `validator-live` generates the Ed25519 key on first start
   when its secret path is empty, writes the private key to its own secret volume at
   0400, and writes the public half and its fingerprint to the ledger and to a file the
   operator copies into `executor-live`'s secret slot with `granivan key install-public
   --binding live` (a new subcommand of the Step 4h host-console CLI). The private key never leaves the container: there is no export
   command. `executor-live` refuses a ticket signed by any key whose fingerprint is not
   the installed one (`TICKET_KEY_UNKNOWN`), and trusts no paper key. The generation is
   a ledger record naming the fingerprint, never the key. If the ledger already names a
   live fingerprint and the secret path is empty (a lost or wrongly mounted volume),
   `validator-live` refuses to start (`TICKET_KEY_MISSING`) instead of making a new
   key; a new key is made only by the rotation runbook of item 7.
5. Sentinel (OD-07, §5.3): a single host directory, mounted read-only into the
   Executors of both bindings and into no other container, and writable only by the
   operator account through `granivan halt`. Presence sets HALTED; absence means
   nothing; a sentinel the Executor cannot read is treated as present (fail closed).
   Nothing but the owner's `granivan halt` or the owner's own hand writes it; no
   automatic trigger, script or job does. Prove each case.
6. APNs key slot: the notifier holds it and nothing else does. With the slot empty the
   APNs transport refuses to start and says why; the notifier still serves other
   transports.
7. Rotation runbooks in docs/runbooks/key-rotation.md, one section per row of
   deploy/secrets.yaml, each with the same shape: make the new key at the issuer,
   install it while the old one still works, prove it read-only, switch, revoke the old
   one at the issuer, record the fingerprint change in the ledger. Ticket keys rotate
   only with the binding HALTED and no working order, and the new public half is
   installed before the old one is removed. Run the paper ticket key rotation and one
   paper broker credential rotation once and attach the transcript.

Out of scope: backup encryption (7e), the release-verification key (7d).

Tests: guard tests on the generated compose (item 2) that fail on a planted violation;
the live key path tested on the dev stack with a throwaway binding named live in a test
database (never a real credential, G49): generation once, no regeneration when present,
`TICKET_KEY_MISSING` when the ledger names a fingerprint and the path is empty,
refusal of a foreign fingerprint; sentinel tests for present, absent and unreadable;
`SECRET_IN_ENV` test. Fixtures carry no real secrets.

Deliver per the Definition of done. This step is Significant (live key material): the
pull request carries a rollback plan (the live key is never deleted; a bad generation
is fixed by a ticket key rotation with the binding HALTED) and a risk assessment (a
wrong mount refuses a start, which is safe; a wrong grant could give a zone another
zone's key, which the guard tests stop).
```

**Hardening.**
- [ ] Each secret in deploy/secrets.yaml is mounted into the services of one zone only,
  and a guard test fails on a planted second grant.
- [ ] No paper process can read a live secret, and no live process trusts a paper key.
- [ ] No service mounts the Docker socket by any path, and a guard test fails on a
  symlinked path to it.
- [ ] A model-driven or desk process with a secret in its environment refuses to start
  with `SECRET_IN_ENV`.
- [ ] The live ticket private key has no export path; the only record of it is its
  fingerprint in the ledger.
- [ ] `executor-live` refuses a ticket signed by an unknown fingerprint with
  `TICKET_KEY_UNKNOWN`.
- [ ] An unreadable sentinel reads as present; a test proves HALTED results.
- [ ] The sentinel directory is mounted into the Executors only (§5.3, OD-07); a guard
  test fails on a mount into any other service, and no code path other than
  `granivan halt` writes it.
- [ ] With a live fingerprint in the ledger and an empty key path, `validator-live`
  refuses to start with `TICKET_KEY_MISSING` and makes no key.
- [ ] The mode of a secret file inside a container is a recorded fact, and a process
  refuses to start on a secret file another user can read.
- [ ] Docker Desktop shares no path outside the data and secrets directories; check-host
  fails on one.
- [ ] The secrets directory is excluded from every backup set (checked again in 7e).
- [ ] One paper ticket-key rotation and one paper broker credential rotation have run
  from the runbook, with transcripts.

**Exit.** Every secret is a per-zone file at 0400, the live ticket signing key exists
inside `validator-live`, and the rotation runbooks have been run once on paper.

### Step 7d — Releases: signed images, the manifest and the G31 check

**Goal.** CI builds, scans and signs arm64 images and writes a draft release manifest.
Third-party images on the live path are pinned by digest and re-signed. Every live
process knows the digest it runs, and refuses to start, and the live Executor refuses
to send, when a live-path digest is outside the promoted manifest (G31). This step
builds no updater: 7d2 does.

**Depends on.** 7c, 4h.  **Change class.** Significant (a change to `packages/core`,
the Validator, the Executor and the broker services, all soak-frozen; a schema
migration for the digest rows; the removal of the Step 0e live brake).  **Open
decisions.** OD-33 (default may ship: no); OD-90 and OD-92 settled.

```text
Do not start until the owner has answered OD-33.

You are implementing Step 7d of the granivan roadmap: Releases: signed images, the
manifest and the G31 check.

Read first: CLAUDE.md; docs/roadmap/02-architecture.md (§3.1, §3.3 release-verification
key, §4.15, §13.4, G29, G31, G32, G41, G42, G49); docs/roadmap/00-decisions.md (D24,
D47, OD-33 and the owner's answer, OD-65, OD-90, OD-92); docs/roadmap/phases/
phase-07-operations.md ("Step 7d" and "Step 7d2", so you know what 7d2 builds on this);
docs/roadmap/01-facts.md (MH-1, MH-8, MH-24, MK-26); port references in
inflect-compliance: .github/workflows/ghcr-publish.yml, .github/workflows/release.yml,
.releaserc.json, scripts/check-failed-migration.mjs,
scripts/check-applied-migration-drift.mjs, and scripts/entrypoint.sh line 44 as the
counter-example (no migrate on start); and the code as built: the `promotion` table of
Step 4h, the migration tool of Step 0c, the `LIVE_BINDING_ENABLED` constant of Step 0e,
the start path of every live-path process of §4.15, the compose files after 7c.

Before you change anything, check that OD-33 has an answer and that this prompt matches
it; that the Step 4h `promotion` table exists and what it stores; that no container
entrypoint runs migrations; that `LIVE_BINDING_ENABLED` is defined once, in
packages/core, as Step 0e built it, and which code reads it: Step 0e names the start of
every live-binding process (its item 3), the desk's live connection (its item 2), and
its assignment guard and `LIVE_NOT_ENABLED` tests, and any other reader is a
difference; and how each live-path process starts. If one differs, stop and report the
difference. Do not build around it.

Build (for OD-33 answer (a); if the owner chose otherwise, stop and report):
1. CI release workflow, .github/workflows/release.yml (on a tag, never on a pull
   request): build every image for `linux/arm64` only (MH-1); scan before push and fail
   on CRITICAL or HIGH; push by digest, no `latest`; sign each digest with cosign using
   a key pair whose private half is a CI secret and whose public half is the
   release-verification key (§3.3; add its slot to deploy/secrets.yaml of 7c); attach
   an SBOM. Record in the PR body why a key pair and not keyless signing, as a proposal
   for the owner. MH-24 covers only GitHub's own attestations (Enterprise Cloud on a
   private repository, no public log); whether public keyless signing publishes the
   signing identity in a public log is not in 01-facts.md, so check it and record a
   fact before you cite it. Third-party images on the live path (`ibgw-live`,
   `ibgw-read`, MH-8) are not built here: pin each by digest in deploy/third-party.yaml,
   verify its upstream cosign signature in the workflow, and re-sign that digest with
   the release key, so one key verifies every digest. Never follow a moving tag such as
   `stable` (MH-8). CI never reaches the Mac and the repository has no self-hosted
   runner (G32, MH-24).
2. The release manifest (§4.15) as canonical JSON with a schema in packages/core:
   every live-path digest, commit, CI run id, migration ids, schema version, accepted
   schema range, the soak-frozen components changed (computed from the digests against
   the last promoted manifest, G42), the paper evidence, the `tighten_only` flag, and
   the previous manifest's hash. CI writes a draft manifest per release as a workflow
   artefact; it is not authority. Only a row the updater writes after verification
   (7d2), once its hold has ended, is a promoted manifest.
3. Digest rows: a table (schema migration) with one row per running live-path process:
   service, binding, image digest, start time. No container can see Docker (no socket,
   7c), so measure how a container learns its own image digest (for example a value the
   compose file passes from the pinned digest) and record it as a fact. Each live-path
   process writes its own row at start through its own database role (add the INSERT
   grant to each role and list the grants in the PR body). The rows for the third-party
   images, which cannot write, are written by the updater in 7d2; until then a test
   seeds them.
4. G31 in every live process: at start, compare its own image digest with the newest
   promoted manifest (read from the Step 4h `promotion` table) and the schema version
   with the manifest's accepted range; a mismatch, a missing manifest or an unreadable
   row refuses the start with `MANIFEST_NOT_PROMOTED`. Before every send the live
   Executor checks the same for every live-path process of §4.15, not only itself (G31:
   "a running live-path digest"), from the digest rows; a missing or unreadable row
   counts as a mismatch. Paper processes do not run this check. This check replaces
   the source constant `LIVE_BINDING_ENABLED` that Step 0e put in packages/core
   (OD-90): remove the constant and its `LIVE_NOT_ENABLED` refusal, so a live process
   starts only when this check passes. In the same pull request remove Step 0e's
   guard on assigning the constant and its `LIVE_NOT_ENABLED` tests; the
   `MANIFEST_NOT_PROMOTED` start test below replaces them. `LIVE_NOT_ENABLED` is then
   no longer raised: keep it in the closed code union of Step 0e and never reuse it
   (§6.3.1: a code is stable once written). The desk is neither a live nor a paper
   process, and Step 0e item 2 keeps its live connection closed while the constant is
   false. Once the constant is gone the desk opens its live connection with the
   `desk` role, and nothing else gates it (OD-92): the role reads projections and
   appends to `owner_command`, and the acting process verifies each command's owner
   signature (G39). Remove item 2's condition with the constant. This step runs
   before the soak, so Step 13b changes no source file (OD-65 (a)).
5. Migration safety: a guard test that no entrypoint or start script runs migrations;
   the Step 0c migration tool refuses a live target unless it is called with an apply
   token that only 7d2's updater holds (build the refusal and the token check here;
   7d2 mounts the token); a check that an applied migration was not edited and that no
   migration is left failed (the ported `check-failed-migration` and
   `check-applied-migration-drift` ideas, rewritten for the Step 0c tool).

Out of scope: the updater, promotion, the hold, apply, restart and rollback (7d2).

Tests: manifest schema and canonical-hash tests, including a golden manifest; a CI test
of the workflow file that fails if it runs on `pull_request`, names a moving tag, or
has a step on a self-hosted runner; G31 tests on the dev stack with a seeded `promotion`
row and test keys (no real registry, G49): a live Executor started on a digest outside
the manifest refuses to start; a live process with no promoted manifest refuses to
start with `MANIFEST_NOT_PROMOTED`; a live Executor whose digest matches refuses to send
when a seeded `ibgw-live` digest row is stale or missing, and the fake broker counts
zero calls; the migration tool refuses a live target without the apply token; the
no-migrate-on-start guard fails on a planted entrypoint.

Deliver per the Definition of done. This step is Significant (packages/core, the
Validator, the Executor and the broker services change, and a schema migration): the
pull request carries a rollback plan (revert the release workflow; live does not run
before 13a, and the G31 refusal only narrows) and a risk assessment (the Knight Capital
case in MK-26 is the failure G31 exists to prevent: a stale binary on part of the live
path; and removing the Step 0e brake widens when a live process may start and opens
the desk's live connection (OD-92), so state what still holds live: no live process starts without a promoted manifest, and LIVE
authority stays DISABLED under the source constant of Step 1g until Step 8f3 raises it
behind the GO record gate, OD-65).
```

**Hardening.**
- [ ] A live process on a digest outside the promoted manifest refuses to start, and
  the Executor refuses to send, with `MANIFEST_NOT_PROMOTED`.
- [ ] No `LIVE_BINDING_ENABLED` constant remains (OD-90, OD-65), and a live process
  with no promoted manifest still refuses to start with `MANIFEST_NOT_PROMOTED`; a test
  proves it. Step 0e's assignment guard and `LIVE_NOT_ENABLED` tests are removed, and
  the code stays in the union, no longer raised.
- [ ] The desk opens its live connection with the `desk` role and no other gate
  (OD-92); a test against `granivan_live` proves a desk write to an authority row is
  refused.
- [ ] The Executor refuses to send when any live-path process, a third-party gateway
  included, runs a digest outside the manifest or has no digest row; a test plants a
  stale `ibgw-live` digest.
- [ ] No container entrypoint migrates; a guard test fails on a planted one, and the
  migration tool refuses a live target without the updater's apply token.
- [ ] Third-party live-path images are pinned by digest, their upstream signature is
  verified, and no manifest names a moving tag.
- [ ] The release workflow never runs on a pull request, uses no self-hosted runner,
  and never reaches the Mac (G32); a test reads the workflow file.
- [ ] How a container learns its own digest is a recorded fact.

**Exit.** CI produces signed arm64 images and a draft manifest, and every live process
enforces G31 against the promoted manifest on the dev stack.

### Step 7d2 — Releases: updater, promotion and rollback

**Goal.** A native updater on the Mac pulls signed images by digest and verifies them.
A release to live is a manifest the owner signs; the updater verifies it, waits out the
hold, migrates only then, and restarts live processes only outside entry windows.
Rollback is a signed command naming an earlier manifest that has run on the current
schema.

**Depends on.** 7d.  **Change class.** Significant (the live release path, live
migrations, a new egress path for the updater).  **Open decisions.** OD-33 (default may
ship: no), OD-63.

```text
Do not start until the owner has answered OD-33.

You are implementing Step 7d2 of the granivan roadmap: Releases: updater, promotion and
rollback.

Read first: CLAUDE.md; docs/roadmap/02-architecture.md (§3.2 row `updater`, §3.3
release-verification key, §3.4 `updater` role, §3.5 "The updater", §4.15, §5.3, §5.5,
§6.4.1, §6.4.3, §15 points 5, 7 and 9 and its table, G29, G31, G32, G40, G41, G42,
G49); docs/roadmap/00-decisions.md (D24, D47, OD-33 and the owner's answer, OD-63,
OA-16); docs/roadmap/phases/phase-07-operations.md ("Step 7d2"); docs/roadmap/
01-facts.md (MH-2, MH-24, MK-26); port references in inflect-compliance:
deploy/vm-apply/vm.sh, deploy/vm-check/remote.sh, tests/guards/vm-apply-workflow.test.ts
(the fixed action list and its guard), scripts/smoke-prod.mjs (read-only smoke); and the
code as built: the release workflow, manifest schema, digest rows and migration apply
token of Step 7d, the verifier library, `promotion` table, `updater` role and
`owner_command` of Step 4h, the sender lease of Step 1e and the pinned clientId of Step
5a, the session table of Step 1g0, the host-console CLI, the compose files after 7d.

Before you change anything, check that OD-33 has an answer and that this prompt matches
it; that 7d is merged; that the Step 4h verifier verifies a release promotion payload
class; and how a promotion reaches the `promotion` table today. If one differs, stop
and report the difference. Do not build around it.

Build (for OD-33 answer (a); if the owner chose otherwise, stop and report):
1. deploy/updater (TypeScript; §10 puts the updater under deploy/): a native process
   packaged by the 7d release workflow as one Node single executable application for
   darwin/arm64, so the operator account needs no Node install (§3.5: no development
   tooling); the workflow signs the binary with the release key (`cosign sign-blob`).
   It runs from a LaunchDaemon as the operator account, installed by a new `granivan
   install-updater <file>` subcommand of the host-console CLI, which verifies the blob
   signature, clears the quarantine attribute before load (MH-2) and fails if it
   remains. A newer updater is installed the same way by hand; the updater never
   replaces itself. Its egress is one host rule: the registry (G29).
2. Its fixed action list, as in the ported vm-apply pattern but triggered only by a
   signed promotion read from `owner_command` and verified by the updater: pull by
   digest, verify the cosign signature against the pinned release-verification key,
   verify the owner's signature with the Step 4h library, wait out the hold, migrate,
   apply, smoke, record. No other input selects an action. It holds the `updater`
   database role, which writes `promotion` only (§3.4), and writes no trading state.
   It also writes the digest rows of the third-party images it starts (7d item 3);
   add that grant and list it in the PR body. Running live migrations needs DDL rights
   that role does not have and §3.4 names no role for: use the migration credential of
   Step 0c for the live database, with the 7d apply token, mounted only into the
   updater and used only inside an apply, and report the missing §3.4 row in the PR
   body; never widen `updater`. A verifier that cannot read the device registry refuses
   (§15). The updater never retries a step: a migration or apply step cut off mid-way
   (crash, dropped connection) is recorded as UNKNOWN on the `promotion` row, raises a
   PAGE (through `alert_outbox` once 7f exists; until then on the desk and the host
   console), and waits for the owner; it is never run a second time on its own.
3. Promotion: the desk builds the promotion object (manifest hash, target binding
   live, nonce, expiry) and carries the owner's assertion. The updater refuses unless:
   the signature verifies with user verification, for the live binding, inside its
   5-minute expiry (§15 point 5); the dwell holds (D47: 5 trading days on paper on
   these digests with zero reconciliation breaks, read from the paper ledger; for the
   first promotion to live, one contiguous soak segment of at least 4 weeks on these
   exact digests, containing at least 10 trading days and 10 signed APPROVE_EACH
   entries on IBKR paper (G42, D24, D47); or `tighten_only`); every image signature
   verifies; the accepted schema range covers the target schema. The `tighten_only`
   flag is a field of the manifest the owner signs; the updater cannot prove that a
   code change only tightens, so it accepts the flag only when no migration is in the
   manifest, and never on the first promotion to live (D47 lets a tighten-only release
   skip the dwell, never the soak). Write in the PR body that the claim rests on the
   owner's signature. Refusal codes: `PROMOTION_SIGNATURE_INVALID`, `DWELL_NOT_MET`,
   `SOAK_NOT_MET`, `IMAGE_SIGNATURE_INVALID`, `SCHEMA_OUT_OF_RANGE`. A valid promotion
   starts the hold (OD-63; its length is read from the signed Mandate, whose signature
   the updater verifies first; default 10 minutes; if it cannot read a verified length
   it starts no hold and refuses) with a notice to every enrolled device (routed by
   7f2; until then the desk and host console show it, as Step 4h does); a cancel from
   any session during the hold ends it.
4. Apply, after the hold: wait until no live entry window of the Step 1g0 session table
   is within 10 minutes and no entry order is working (§6.4.1); check before migrating
   that the previous manifest's schema range covers the new schema (else refuse,
   `ROLLBACK_TARGET_BROKEN`); run forward-only expand migrations (expand/contract: a
   contract migration that drops or narrows what an earlier manifest reads ships only
   in a later manifest, once no manifest that is still a rollback target needs the old
   shape, so the previous manifest always runs on the current schema); restart live
   processes by digest, stopping the old Executor and confirming it exited before the
   new one starts (§3.5, §6.4.1; the sender lease refuses a second sender,
   `LEASE_NOT_HELD`); run the read-only smoke on the Mac over the tailnet (the ported
   smoke-prod pattern: livez and readyz per zone, broker read session up, each live
   process reports the promoted digest in its digest row, ledger writable and its chain
   verifying, trading state readable, heartbeat fresh; it never mutates and never places
   an order); record that this manifest has run on the current schema. The updater sets and lifts no trading state: its role
   cannot (§3.4), HALTED is the owner's (§5.3), and a REDUCING it lifted by itself
   would break §5.5's signed-lift rule. A failed smoke PAGEs (as in item 2) and is
   recorded on the `promotion` row; the owner narrows with one tap or rolls back by
   signature. Whether a failed smoke should be a §5.5 trigger (a new row and a new
   detector role) is a design question: write it in the PR body and do not build it.
5. Paper releases follow the same path without the owner's signature or the dwell.
6. Rollback: the same signed command naming an earlier manifest; refused unless that
   manifest has run on the current schema (recorded by item 4). It does not run
   down-migrations. Whether rollback waits out the hold is not stated in §15: apply
   the hold and record the question in the PR body.

Out of scope: the CI workflow, the manifest schema and the G31 checks (7d); alert
routing (7f, 7f2).

Tests: updater refusals, one per code, on the dev stack with a local registry and test
keys (no real registry, G49), each showing no hold starts; a promotion signed for
paper, one past its 5-minute expiry and one without the user-verified flag, each
refused; the first live promotion refused (`SOAK_NOT_MET`) with a 4-week segment that
has 9 trading days, and with one that has 9 signed APPROVE_EACH entries; a
`tighten_only` manifest with a migration refused; the hold cancel; restart-window tests
with a working entry order and with an entry window 9 minutes away; a stuck old
Executor gives `LEASE_NOT_HELD` and no second send at the fake broker; the updater
killed during a migration leaves UNKNOWN and a PAGE and does not re-run it; a guard
test that runs the updater's code paths with the `updater` role and proves no write to
`trading_state` or a trigger table is possible; a rollback to a manifest that never ran
on the current schema refused; a manifest whose contract migration drops a column the
previous manifest reads refused with `ROLLBACK_TARGET_BROKEN`; the smoke run with a
read-only database role succeeds and makes no broker call at the fake broker; `install-updater` refuses a file that keeps the
quarantine attribute or whose signature does not verify.

Deliver per the Definition of done. This step is Significant (the live release path):
the pull request carries a rollback plan (unload the updater LaunchDaemon; live keeps
running the last promoted manifest, which G31 still enforces) and a risk assessment
(the Knight Capital case in MK-26: a stale binary on part of the live path; and a
migration run twice).
```

**Hardening.**
- [ ] Only the updater migrates the live database, and only while applying a promoted
  manifest.
- [ ] The updater refuses each of the five promotion codes in a test, and none of them
  starts a hold.
- [ ] The first live promotion is refused without one contiguous 4-week segment on the
  exact digests.
- [ ] Every promotion and rollback object is refused by live when it was signed for
  paper, after its 5-minute expiry, or without the user-verified flag (§15 point 5).
- [ ] A cancel during the hold stops the promotion and is recorded.
- [ ] Live restarts never happen within 10 minutes of an entry window or with a working
  entry order.
- [ ] A failed smoke PAGEs and is recorded; the updater sets and lifts no trading state
  (a guard test runs the updater's code paths with the `updater` role and proves no
  write to `trading_state` or a trigger table is possible).
- [ ] The updater stops the old Executor and confirms its exit before starting the new
  one; a test with a stuck old Executor shows `LEASE_NOT_HELD` and no second send.
- [ ] A migration or apply step cut off mid-way is never re-run by the updater; a test
  kills the updater during a migration and shows UNKNOWN and a PAGE.
- [ ] The first live promotion is refused (`SOAK_NOT_MET`) when the segment has fewer
  than 10 trading days or fewer than 10 signed APPROVE_EACH entries (G42), and a
  `tighten_only` manifest never skips that soak or carries a migration.
- [ ] Rollback to a manifest that never ran on the current schema is refused.
- [ ] Migrations are expand/contract: a contract migration that breaks the previous
  manifest is refused with `ROLLBACK_TARGET_BROKEN`, so the previous manifest always
  runs on the current schema.
- [ ] The smoke is read-only: it runs under a read-only role and makes no broker call.
- [ ] The updater plist is refused if it carries the quarantine attribute; the install
  command clears and checks it, and refuses an unsigned binary.
- [ ] The updater's only egress host is the registry; CI never reaches the Mac.

**Exit.** A signed paper release applies end to end, and a promotion to live is refused
or held exactly as specified on the dev stack.

### Step 7e — Backups and restore

**Goal.** Postgres and the ledger spool are archived continuously, encrypted on the Mac
with a key the owner holds: to a cloud target the Mac's credential cannot delete from
for stores whose licence classes allow it, and otherwise to owner-held media. Until
OA-1 answers, the trading databases and the ledger spool hold IBKR quotes (§16) and go
only to owner-held media. A restore onto a clean volume is written down and has been done
once.

**Depends on.** 7d2.  **Change class.** Significant (a new egress path, a store of every
record, and the restore path that the client order id relies on).  **Open decisions.**
OD-50 (read only).

```text
You are implementing Step 7e of the granivan roadmap: Backups and restore.

Read first: CLAUDE.md; docs/roadmap/02-architecture.md (§3.3 backup key and the
secrets-directory rule, §6.4.2 restore_epoch, §16 licence classes, §18.5 "Restore",
G25, G29, G43); docs/roadmap/00-decisions.md (OD-50, OA-1, D46); docs/roadmap/phases/
phase-07-operations.md ("Step 7e"); docs/roadmap/01-facts.md (MH-26, MH-27, DT-26);
port references in inflect-compliance: .github/workflows/restore-drill-freshness.yml,
tests/guards/deploy-backups-are-root-only.test.ts, docs/disaster-recovery.md (shape
only); and the code as built: the database layout after 7a2 (one or two clusters per
OD-54), the ledger spool of Step 0d, the vendor_blob stores of Step 2b, the restore_epoch
in the client order id of Step 1e, the purge CLI of Step 6h, deploy/secrets.yaml of 7c,
the host-console CLI, `owner_command` and the verifier library of Step 4h.

Before you change anything, check that the client order id carries restore_epoch as
§6.4.2 says, that the ledger spool is a directory you can archive, and which databases
hold IBKR-delivered values or vendor_blob rows of each licence class. If one differs,
stop and report the difference. Do not build around it.

Build:
1. pgBackRest, pinned at 2.59.3 or later (MH-27), in two places. The Postgres
   container gets the pgBackRest client (`archive_command` = `pgbackrest archive-push`)
   and no egress. The `backup` container (OPS zone, §3.2) is the pgBackRest repository
   host, reached from Postgres over pgBackRest's own TLS server protocol on the OPS
   network, and it alone has one egress host: the off-site target (G29). Check in the
   pgBackRest documentation of the pinned version that this repository-host mode exists
   and record it as a fact; if it does not, stop and report rather than give Postgres
   egress. A stanza is created fresh with this version, so no weak subkey from an older
   `stanza-create` exists. WAL archiving on; one full backup weekly, differential daily,
   retention written in deploy/backup.yaml.
2. Encryption: the repository cipher is set; the cipher pass is a secret in
   deploy/secrets.yaml, mounted only into the backup container. The owner holds a copy
   off the Mac (written on paper or in a password manager the owner chooses). The
   wording of §3.3, "never on the Mac's disk unencrypted", and of §3.2, "the backup
   encryption key stays in owner custody", is met only because the secrets directory is
   on the FileVault volume and pgBackRest's cipher is symmetric (aes-256-cbc, MH-27),
   so the container must hold it to encrypt. Say so in the PR body as a reading for the
   owner to accept or narrow; no backup set pushes a byte until the owner has accepted
   it in the PR. The reading is OD-74, whose default may not ship: wait for the owner.
3. The off-site credential may write and read but not delete or overwrite. Measure,
   with a test bucket, which object-store permissions pgBackRest needs when delete is
   refused, and record the fact; retention expiry then happens in the target's own
   lifecycle rules, not from the Mac.
4. Licence gate, fail closed (OD-50, OA-1, DT-26): deploy/backup-sets.yaml lists each
   database and store with its licence classes. A store holding a class whose cloud
   backup is not cleared in the §16 table goes only to owner-held media. Until OA-1 is
   answered, every database holding IBKR-delivered values is in that set. The backup
   container refuses to start if a cloud set holds an uncleared class
   (`BACKUP_LICENCE_NOT_CLEARED`). Every `vendor_blob` store (Step 2b; `THETADATA`
   bytes among them) goes only to owner-held media until OD-50 clears cloud storage for
   its class (the §16 table; the Step 6i register once it exists). Every journal row holds the VenueQuote of its order
   (§16), so until OA-1 answers this covers both trading databases and the ledger
   spool. The owner-held-media set is an encrypted pgBackRest repository on an
   external disk attached to the Mac (not a system a third party can reach, DT-26),
   with WAL archived to it continuously; the owner rotates a second registered disk
   off-site weekly with a new `granivan backup media` subcommand of the host-console
   CLI, which checks the disk's volume UUID against deploy/backup-media.yaml (the
   registered disks). Write in the runbook and the PR body the data loss this leaves if the Mac and
   the attached disk are lost together: everything since the last rotation, up to 7
   days.
   Each backup set records its binding (paper or live) and its database in its
   metadata, and `granivan restore` refuses a set whose binding it cannot read
   (Step 19H-review's seam check reads this field). A database added later is a new
   row in deploy/backup-sets.yaml in the step that creates it: Step 12a adds the
   library database and the stored document bytes (OD-71).
5. The ledger spool is shipped with the WAL. pgBackRest stores only Postgres, so the
   `backup` container copies the spool each minute as files encrypted with the same
   cipher pass (name the tool in the PR body) to the same targets as the database that
   writes it, under a `ledger-spool/` prefix; until OA-1 answers that is the media set
   only (item 4). The secrets directory, logs, the Docker VM disk and the tape volume
   are excluded. A guard test reads the backup configuration and fails if a secrets path
   is included.
6. Backup health is measured, not assumed: last successful archive push, last full,
   last differential, last media copy, last verified restore drill; each with an age,
   written to
   <data directory>/host-status/backup.json and readable by the heartbeat (7f), which
   turns these into alerts.
   A check that cannot read its status is a failure, never OK.
7. docs/runbooks/restore.md and a new `granivan restore --target <empty volume>`
   subcommand of the host-console CLI: restore to
   a point in time on a clean volume; start Postgres with every executor stopped; verify
   the ledger chain from genesis; increment restore_epoch, under an owner signature
   (§6.4.2), before any executor starts, so no client order id can repeat. The owner
   signs a restore-epoch command on the desk (started with every executor stopped);
   `granivan restore` reads it from `owner_command`, verifies it with the Step 4h
   library, raises the epoch and writes the verified object to the ledger. §15's table
   names no verifier for the epoch: record in the PR body that this step uses the host
   console, for the owner to accept or move to the Executor. Build nothing that lets an
   Executor start on an unraised epoch. The restored database carries the
   trading state of the backup point, which may be ACTIVE: the owner sets HALTED with
   `granivan halt` (or the sentinel) before any executor starts, and the restore
   command refuses to start an executor while the binding is not HALTED. Executors
   start in RECONCILE (7a1); the owner lifts, by signature, only after a full
   reconciliation is clean. A restore that cannot verify the chain stops and reports
   where the chain breaks.
8. Do one restore of the paper database onto a clean volume on the Mac, and record the
   time from start to verified chain as a fact.
9. Restore drill freshness (the ported restore-drill-freshness pattern): a monthly
   scheduled restore of the paper database into a scratch volume on the Mac, run by a
   LaunchAgent with every executor of the scratch copy stopped, that verifies the ledger
   chain end to end and writes its date into backup.json. The heartbeat (7f) alerts
   when the last verified drill is older than its limit (a design value, at most 35
   days; write it in the PR body). The drill never starts an executor and never touches
   the running databases.
10. Backup file permissions (the ported deploy-backups-are-root-only guard): a guard test
   that every backup file, media repository path, configuration file and status file
   the deploy writes is owned by the operator account and readable by no other user.

Tests: in CI with a local object store stand-in (MinIO or the filesystem repository; no
cloud target, G49): backup, a refused delete with the write-only credential, restore,
chain verify; the licence gate refusal; the secrets exclusion guard; restore_epoch
increments and an executor started after restore cannot reuse an earlier id against
the fake broker; `granivan restore` refuses to raise the epoch without a verified owner
command and starts no executor on a restored database whose stored state is ACTIVE;
`granivan backup media` refuses a disk whose volume UUID is not registered; a backup
status that cannot be read reports a failure; the backup-permissions guard fails on a
planted file another user can read; the restore drill script starts no executor (a
test runs it against the dev stack and counts zero broker calls at the fake broker). The paper restore on the Mac (item 8)
is run by hand; CI never runs it.

Deliver per the Definition of done. This step is Significant (a new egress path and the
restore path): the pull request carries a rollback plan (stop the backup container;
nothing in the trading path depends on it) and a risk assessment (a lost cipher pass
makes every off-site backup useless; a restore without the epoch bump could repeat a
client order id).
```

**Hardening.**
- [ ] pgBackRest is 2.59.3 or later and the stanza was created with it.
- [ ] Every byte leaving the Mac is encrypted with the repository cipher; a test reads
  the target and finds no plaintext page.
- [ ] The Mac's target credential cannot delete or overwrite; a test proves the refusal.
- [ ] No cloud backup set holds a licence class that is not cleared; the backup
  container refuses to start with `BACKUP_LICENCE_NOT_CLEARED`.
- [ ] The secrets directory is in no backup set; a guard test fails on a planted path.
- [ ] A restore increments restore_epoch before any executor starts; a test proves no
  client order id repeats at the fake broker.
- [ ] A restore stops and names the break if the ledger chain does not verify.
- [ ] The restore epoch is raised only under an owner signature, and the restore command
  starts no executor while the binding is not HALTED; a test restores a database whose
  stored state is ACTIVE and proves no executor starts.
- [ ] Until OA-1 answers, no byte of either trading database or the ledger spool reaches
  a cloud target; the media set archives WAL continuously and the possible loss window
  is written in the runbook.
- [ ] The owner accepted the cipher-pass reading in the PR before any backup pushed.
- [ ] Backup status that cannot be read counts as a failure.
- [ ] One paper restore onto a clean volume has been done on the Mac and timed.
- [ ] `vendor_blob` stores go only to owner-held media until OD-50 clears their class
  for cloud storage.
- [ ] The scheduled restore drill writes its date to backup.json, starts no executor,
  and an overdue drill raises an alert (7f).
- [ ] Every backup file the deploy writes is readable by the operator account only; a
  guard test fails on a planted wider mode.

**Exit.** Continuous encrypted archiving runs, the licence gate holds, and one restore
has been done and recorded.

### Step 7f — Heartbeat, PAGE path and disk actions

**Goal.** An external service learns every minute that the host is alive and, during
trading hours, that it is ready to trade, and pages the owner within 5 minutes when it
stops hearing. Every alert of §18.2 is written by a database trigger into one outbox, and
every PAGE-tier row reaches the owner by SMS and phone call. The disk thresholds of 7a2
act. PUSH and DIGEST rows are written here and delivered from 7f2.

**Depends on.** 7e.  **Change class.** Significant (the disk REDUCING trigger, the PAGE
path the safety rules rely on, and schema migrations).  **Open decisions.** OD-07
(read only).

```text
You are implementing Step 7f of the granivan roadmap: Heartbeat, PAGE path and disk
actions.

Read first: CLAUDE.md; docs/roadmap/02-architecture.md (§3.2 rows `heartbeat` and
`notifier`, §3.4, §5.3, §5.5, §5.6, §6.4.3, §14 row "Monitoring on the same Mac", §15
point 6, §18.1 to §18.4, G25, G29, G40); docs/roadmap/00-decisions.md (D46, OD-07,
OA-10); docs/roadmap/phases/phase-07-operations.md ("Step 7f" and "Step 7f2");
docs/roadmap/01-facts.md (MH-10, MH-28); port references in inflect-compliance:
src/app-layer/jobs/worker-heartbeat.ts and infra/reporters/work-overdue-reporter.sh
(push by proof of work, inverted to outbound pings), src/app-layer/notifications/
processOutbox.ts and src/app-layer/usecases/a2a-push.ts (the trigger-written outbox and
claim-and-lease delivery), src/app-layer/jobs/control-test-runner.ts (a check with
nothing to examine is INCONCLUSIVE), src/app-layer/automation/automation-bus.ts and
src/app-layer/automation/event-contracts.ts (ledger-tail followers by persisted
cursor), src/app-layer/events/webhook-headers.ts and
src/app-layer/integrations/webhook-crypto.ts (signature header and batch id),
tests/unit/prometheus-rules-match-emitted-metrics.test.ts (alert classes held to what
code emits; the canary rule); docs/roadmap/04-port-github.md (LuxAlgo/whale-options
daily vendor canary, rebuilt); and the code as built: the egress scanner of Step 0f,
the trading-state triggers
of Step 4e, the session status rows of Step 5a, the session table of Step 1g0, the disk
gauge of 7a2, the backup status of 7e, the host-status files of 7a1 and 7b, the egress
proof records of 7b, the command table of Step 4h.

Before you change anything, check that trading-state changes and the events of §18.2
are written as rows you can read; that the disk gauge and backup status return
NOT_OBSERVED rather than OK when blind; and whether the Step 4h command table has a
class for acknowledging an alert (7R recorded this). If one differs, stop and report
the difference. Do not build around it.

Build:
1. services/heartbeat (TypeScript, OPS zone; add its row to 02-architecture.md §10 in
   this pull request; one egress host, the heartbeat service, G29): every 60 s it pings
   check A (host alive) and, only while a session of the Step 1g0 table or an open
   structure exists and outside the gateway restart window (§6.4.3), check B (trading
   ready: gateway logged in, read from the Step 5a session status rows, a row older
   than 2 minutes counting as not logged in (a design value; write it in the PR body);
   journal writable; ledger appending; clock in bounds, read from the chrony offset).
   Each ping is sent only after its proof succeeds; a failed proof sends nothing, so
   silence pages. The payload is counts only: open positions, positions expiring within
   2 trading days, trading state, tailnet status (from 7b's tailnet.json). The service's
   grace is set so a missing ping pages by SMS and phone call within 5 minutes (D46).
   Check B's proof writes and reads back a probe row in the journal database, so a
   database that cannot be written (journal or ledger failure, SEND_BLOCKED, Postgres
   down) pages by silence and never depends on an outbox row the same broken database
   would have to hold. While no session and no structure is open, check A's proof
   includes a database read.
2. The heartbeat's database role (migration). §3.4 does not list one. Give it the
   narrowest set that §5.5, §18.1 and this step need: read on the counts, trading state
   and session status; INSERT of a trigger hold of kind DISK only (no clear, no other
   kind, no `trading_state` write); INSERT into `alert_outbox` for its own events; and
   UPDATE of the delivery status of PAGE-tier `alert_outbox` rows. Report the missing
   §3.4 row in the PR body; this needs no new decision id, but it is a change to §3.4
   that the owner reviews.
3. Disk: the heartbeat reads the 7a2 gauge every minute. PUSH_70 writes a PUSH row;
   REDUCING_80 writes a trigger hold of kind DISK through the path §5.5 uses (and stops
   library ingestion and backfills); PAGE_90 writes a PAGE row. NOT_OBSERVED writes a
   PAGE row. The hold never lifts itself: it clears only by the owner's signed lift,
   verified by the Executor (§5.5, G40), and that lift is refused while the gauge reads
   80% or more.
4. alert_outbox (migration): rows written by database triggers on the source rows of
   each §18.2 event (so no writer can forget one), on the updater's UNKNOWN step and
   failed smoke (7d2, PAGE tier), and on a failed egress proof (7b, PAGE tier), plus the
   heartbeat's own events; each
   row carries class, tier, dedup key, runbook anchor name, and counts and codes only.
   Write the class list, with tier and anchor name, in deploy/alert-classes.yaml; 7f2
   writes the runbooks those anchors name and adds the guard that they exist. The list
   covers every row of §18.2. PAGE: missing heartbeat (by silence, item 1), HALTED, an
   order in UNKNOWN, a reconciliation break, a journal or ledger write failure,
   SEND_BLOCKED, disk at 90%, a hard-cap disagreement, an exit that cannot be priced, a
   broker event (assignment, corporate action), `USD_CASH_SHORT`, a position two trading
   days from expiry. PUSH: approval needed, IBKR login needed, REDUCING entered, disk at
   70%, iOS build 14 days from expiry (inactive until Phase 9, OD-34), a widening hold
   started, a device registry change. DIGEST: the daily composition of 7f2. A §18.2
   event whose source row does not exist yet is listed with the step that will create
   it, and its test is marked pending with that step id, never deleted. Where a source
   is a ledger record rather than a table row, the outbox is fed by a follower that
   reads committed ledger records by `(account_id, seq)` from a persisted cursor (the
   ported ledger-tail pattern), so an alert exists only if its record committed. A
   guard test holds deploy/alert-classes.yaml equal to the classes the triggers and the
   heartbeat can write: a class nothing emits, or an emitted class not in the file,
   fails.
5. PAGE delivery: §3.2 lets the notifier reach only `api.push.apple.com`, so PAGE-tier
   rows are delivered by the heartbeat, the one process that reaches the heartbeat
   service. It claims a PAGE row with a lease, signals a dedicated PAGE check of the
   heartbeat service (its fail signal, class code and row id only), and writes the
   delivery status. If the service accepts a signature header on a ping, the signal
   carries an HMAC header and a batch id derived from the row ids (the ported
   webhook-headers pattern, renamed headers); if it does not, record that as a fact and
   rely on the ping URL token in deploy/secrets.yaml. A lease that expires is redelivered once. Measure how the service
   counts SMS and phone calls on a repeated page and record it as a fact. The position
   two trading days from expiry repeats every 30 minutes until acknowledged (§18.2);
   other PAGE classes are sent once and stay on the desk until acknowledged.
   Acknowledging is narrowing (a session and one tap, §15 point 6): use the Step 4h
   command class if one exists; if none exists, stop and report, because adding a
   command class changes §9.3.
6. Power: on each change in 7a1's power.json (AC to battery and back) write a ledger
   record and a DIGEST row. No trading state changes.
7. Work-not-done checks, each with an absence arm, run by the heartbeat: backup ages
   (7e), the restore drill age (7e), the external port probe (7b), the egress self-test
   (7b; a failure is a PAGE row and sets nothing else), chrony skew, the DIGEST of the
   day before, and a daily vendor canary per data vendor in use (one recorded read that
   proves the feed answered; it fails, never skips, when it was not exercised or its
   credentials are absent). A check with nothing to examine is INCONCLUSIVE and writes a
   DIGEST row, never counted as a pass.
8. Canary: one row of a `CANARY` class is written to the outbox every day at a fixed
   time through the same trigger path, on the DIGEST tier; from 7f2 on the DIGEST must
   contain it, and the work-not-done check of item 7 writes a PAGE row when the previous
   DIGEST did not (before 7f2 merges, this check is INCONCLUSIVE). A silent alert path is then itself detected. No canary goes through SMS or
   phone, so it costs none of the MH-28 budget.

Out of scope: the notifier, PUSH delivery, the DIGEST composition, the weekend login
alerts, metrics and logs retention, and the runbooks (7f2).

Tests: on the dev stack with a fake heartbeat endpoint (no vendor, G49): no ping when
the proof fails; check B silent outside sessions with no open structure and in the
restart window; each §18.2 event class produces exactly one outbox row with the right
tier, one test per class; a PAGE row reaches the fake endpoint once and a lease expiry
redelivers once; the expiry PAGE repeats after 30 minutes on the replay clock until
acknowledged; the disk thresholds act at 70, 80 and 90 and on NOT_OBSERVED; a lift of
the DISK hold is refused at 85%; the heartbeat role is refused a hold clear, another
trigger kind and a `trading_state` write; with Postgres stopped no ping is sent;
INCONCLUSIVE never counts as a pass; a scan of every payload sent to the fake endpoint,
with the Step 0f egress scanner, finds no account number and no key pattern; the
alert-class guard fails on a planted class nothing emits and on an emitted class not
in the file; the daily canary row is written once a day on the replay clock; a vendor
canary with no credentials fails rather than skips.

Deliver per the Definition of done. This step is Significant (it writes a REDUCING
trigger and carries the PAGE path): the pull request carries a rollback plan (keep the
heartbeat's pings and disable outbox delivery; the external service still pages on
silence) and a risk assessment (a heartbeat that pings without its proof hides a dead
stack).
```

**Hardening.**
- [ ] A failed proof sends no ping, and silence pages within 5 minutes on a recorded
  test with the real service.
- [ ] Check B is silent outside sessions with no open structure, and in the restart
  window.
- [ ] Every §18.2 event class produces one outbox row through a trigger; a test per
  class.
- [ ] The disk gauge sets REDUCING at 80% through the §5.5 path, and NOT_OBSERVED pages.
- [ ] The DISK hold never lifts itself; only a signed lift clears it, refused while the
  gauge reads 80% or more.
- [ ] The heartbeat's role can insert a DISK hold and nothing else: a test proves a clear,
  another trigger kind and a `trading_state` write are refused.
- [ ] With Postgres stopped, no outbox row is needed for the page: check B (or check A's
  database read) goes silent and the external service pages within 5 minutes; a
  recorded run.
- [ ] Every PAGE-tier row is delivered by the heartbeat through the heartbeat service;
  the notifier delivers no PAGE.
- [ ] The two-trading-days-to-expiry PAGE repeats every 30 minutes until acknowledged;
  how the service counts SMS and calls on a repeat is a recorded fact.
- [ ] A check with nothing to examine is INCONCLUSIVE and never a pass.
- [ ] Payloads carry counts and codes only; a test scans them for an account number
  and a key pattern.
- [ ] deploy/alert-classes.yaml covers every §18.2 row and equals what the code can
  emit; a guard test fails both ways.
- [ ] The daily canary row is written through the trigger path, and a DIGEST without it
  raises a PAGE row from 7f2 on.
- [ ] Each vendor in use has a daily canary that fails, never skips, when not exercised.
- [ ] The restore drill age (7e) is a work-not-done check with an absence arm.

**Exit.** The heartbeat pages on silence, every §18.2 event lands in one outbox, every
PAGE reaches the owner, and the disk thresholds act.

### Step 7f2 — Notifier, DIGEST and runbooks

**Goal.** PUSH-tier alerts reach the owner's phone on a measured transport, or go as a
PAGE where §18.2 says so. The DIGEST goes out at 16:30 ET. The weekend IBKR login is
chased. Each runbook of §18.5 exists, and each alert class links to its section.

**Depends on.** 7f.  **Change class.** Significant (a new egress path for the
notifier).  **Open decisions.** OD-63, OD-07, OD-11, OD-34 (read only).

```text
You are implementing Step 7f2 of the granivan roadmap: Notifier, DIGEST and runbooks.

Read first: CLAUDE.md; docs/roadmap/02-architecture.md (§3.2 row `notifier`, §3.4
`notifier` role, §5.5 row "Weekly IBKR login", §5.6, §14 row "Push notifications", §15
point 7, §18, G25, G29); docs/roadmap/00-decisions.md (D38, D46, OD-07, OD-11, OD-34,
OD-63, OA-9, OA-10, OA-17); docs/roadmap/phases/phase-07-operations.md ("Step 7f2");
docs/roadmap/01-facts.md (MH-10, MH-11, MH-28, MK-8, UI-17, UI-18); port references in
inflect-compliance: src/app-layer/notifications/processOutbox.ts and
src/app-layer/notifications/agentic.ts (claim-and-lease delivery and the routing
matrix; strip tenants and templates), docs/incident-response.md and
src/lib/incidents/deadlines.ts (runbook shape; strip NIS2), docs/slos.md (SLO document
shape), src/lib/mailer.ts (provider seam, only if an email transport is chosen),
.claude/skills/steward/SKILL.md, .claude/skills/identity-chain-diagnostic/SKILL.md and
.claude/skills/VENDORED.md (runbook skills packaging; the content is inflect's); and the
code as built: the metrics and log interface of Step 0f,
`alert_outbox`, deploy/alert-classes.yaml and the heartbeat of 7f, the hold notice of
Step 4h, the worker's trigger detection of Step 4e, the runbooks already written in 7a1,
7c and 7e.

Before you change anything, check that 7f is merged and that every class in
deploy/alert-classes.yaml has a tier and an anchor name; and whether the §5.5 row
"Weekly IBKR login not done" is already detected by the worker (Step 4e). If one
differs, stop and report the difference. Do not build around it.

Build:
1. services/notifier (TypeScript, OPS zone, §10): claims PUSH-tier rows of
   `alert_outbox` with a lease, delivers them, and writes delivery status (its §3.4
   role). It never delivers a PAGE row (7f does). Its egress is one host,
   `api.push.apple.com:443` (§3.2, G29); the APNs transport stays refused until OA-9
   and the iOS app exist (7c).
2. PUSH transport before the iOS app: probe which transport works on the owner's phone
   (APNs needs OA-9 and an app, UI-17; the heartbeat service's own integrations, MH-28,
   list Pushover, ntfy, Telegram and Signal) and record the fact. Any transport host
   other than APNs is a reviewed change to §3.2 and the notifier's allowlist, written
   into §3.2 in this pull request and in the PR body, and carries counts and codes
   only. If none is verified, the notifier hands every widening-hold notice and every
   device-registry change row to the PAGE tier (7f delivers it), and other PUSH classes
   go to the desk and the DIGEST (§15, §18.2).
3. DIGEST at 16:30 ET (§18.2): the notifier composes it from read-only views (the day's
   trades, refusals by code, costs, model spend, disk, open items, every acknowledged
   PAGE whose cause has not cleared, the INCONCLUSIVE checks of 7f, rows past their
   retention age from 7a2, the 7b probe result, every tailnet device's days left before
   key expiry from 7b until the Step 8d ops page shows them, and the 7f canary row) and
   delivers it on the verified PUSH
   transport; the desk shows the same view. MH-28's Business plan allows 50 SMS and 20
   phone calls a month: report the budget the PAGE classes use in the PR body, show the
   SMS and calls left this month in the DIGEST, and write a PUSH row when either is
   below a quarter of the plan (a design value; write it in the PR body).
4. Weekend IBKR login (OD-11): IBKR login needed is a PUSH row at the owner's slot, one
   per IBKR username with its deadline. Unanswered by 19:45 ET Sunday, the worker sets
   REDUCING at that venue through the §5.5 row and a PAGE row is written. If Step 4e did
   not build that detection, build it in the worker with the worker's own role and say
   so in the PR body. The iOS build expiry alert (OD-34) is defined and stays inactive
   until Phase 9.
5. Metrics in Postgres, no trace backend; logs kept 30 days, ids and codes only (§18.4).
   This is the store Step 0f left open: implement 0f's metrics interface (counter,
   histogram, gauge) as Postgres writes and its span calls as no-ops; change no caller.
   docs/slos.md, in the shape of the ported SLO document: heartbeat freshness,
   reconcile lag, snapshot freshness and loop latency, each with its number, how it is
   measured from the Postgres metrics, and the alert class in deploy/alert-classes.yaml
   it maps to. The numbers are granivan's; one without a measurement says "to be
   measured" and names the step.
6. Runbooks in docs/runbooks/: close by hand (IBKR and Alpaca apps, every structure
   type, as a combination, without the host; §5.6), travelling week (AWAY; exits only;
   DIGEST to the phone), lost phone (revoke the device from another enrolled device or
   the host console, then re-enrol, §18.5; with OA-17's open item while it is open),
   restore (links 7e), key rotation (links 7c), vendor outage, restart (links 7a1),
   disk full, page received (what to check first), and HALT by the sentinel (OD-07).
   Every alert class in deploy/alert-classes.yaml names one anchor; a guard test fails
   on a class without one or an anchor that does not exist.
7. Runbook skills, in the ported skill-packaging shape: .claude/skills/ diagnostic
   skills for a development session ("why no trade today", "broker versus ledger
   break", "page received"), each a pointer into its docs/runbooks/ section. A skill
   holds no rule of its own and no command that writes; a guard test fails on a skill
   that names a runbook anchor that does not exist or that contains a write command
   (`granivan halt` excepted, which only narrows).
8. Email: §18.2 names no email leg. If the item 2 probe chooses an email transport,
   put it behind one provider interface (the ported mailer seam), pass the transport
   explicitly (no module-level singleton), and add its SMTP host to the notifier's
   allowlist as in item 2; otherwise build no email.

Out of scope: the heartbeat, PAGE delivery and the outbox triggers (7f); the iOS app
(Phase 9).

Tests: on the dev stack with a fake push endpoint and fake heartbeat endpoint (no
vendor, G49): a PUSH row is delivered once and a lease expiry redelivers once; with no
verified transport, a hold notice and a device-registry change go to the PAGE tier; the
notifier never claims a PAGE row; the Sunday 19:45 ET REDUCING on the replay clock; the
DIGEST at 16:30 ET holds the SMS and calls left and every acknowledged PAGE whose cause
has not cleared; the runbook anchor guard fails on a planted class without an anchor; a
scan of every payload and log line, with the Step 0f egress scanner, finds no account
number and no key pattern; the DIGEST holds the canary row and the tailnet days left;
the skills guard fails on a planted skill with a write command or a dead anchor; the
Postgres metrics store passes 0f's interface tests unchanged.

Deliver per the Definition of done. This step is Significant (a new egress path): the
pull request carries a rollback plan (disable the notifier; PAGE delivery through the
heartbeat is untouched, and the hold notice stays on the desk and host console) and a
risk assessment (a PUSH that never arrives is why anything that must not be missed is a
PAGE, §14).
```

**Hardening.**
- [ ] Every notifier transport host is on its single-host rule (G29); a transport other
  than APNs is written into §3.2 in the same pull request.
- [ ] The PUSH transport in use is a recorded fact; with none verified, hold notices and
  registry changes go as PAGE.
- [ ] SMS and phone calls left this month appear in the DIGEST.
- [ ] An acknowledged PAGE stays in the DIGEST until its cause clears.
- [ ] The weekend login not done by 19:45 ET Sunday sets REDUCING at that venue and
  PAGEs; a test on the replay clock.
- [ ] Every alert class links to an existing runbook anchor; a guard test checks it.
- [ ] Metrics go to Postgres through the Step 0f interface with no caller changed; logs
  are kept 30 days; docs/slos.md maps each SLO to an alert class.
- [ ] Runbook skills hold no rule and no write command; each points at an existing
  runbook anchor.
- [ ] Payloads and logs carry counts and codes only; a test scans them for an account
  number and a key pattern.

**Exit.** Every alert goes out on its tier from one outbox, the DIGEST arrives at 16:30
ET, and the runbooks exist with their links.

### Step 7H-review — Hardening review of Phase 7

**Goal.** Break the host on purpose and show that each failure ends in its named state,
that the owner can recover by the written routine, and that the owner can close a
position without granivan. Re-measure what 7a2 and 0H-evidence measured, now on the Mac
under load.

**Depends on.** 7f2.  **Change class.** Significant (it may change host, release or
alert code to fix what the drills find).  **Open decisions.** none.

```text
You are implementing Step 7H-review of the granivan roadmap: Hardening review of Phase 7.

Read first: CLAUDE.md; every Phase 7 implementation note; docs/roadmap/02-architecture.md
(§5.5, §5.6, §6.4.3, §6.4.6, §13.6, §14, §18, G25, G30, G31, G41); docs/roadmap/
00-decisions.md (D38, D46, D47, OD-07, OA-16); docs/roadmap/phases/phase-07-operations.md ("Step
7H-review"); docs/roadmap/01-facts.md (MH-3, MH-10, MH-15, MH-18, MH-28); the fact files written
in 7a1 to 7f2; docs/runbooks/.

Before you change anything, check that 7a1 to 7f2 are merged, that the paper binding is
healthy and flat or holds only one-lot paper structures, that the live binding holds no
broker credential that can trade (a live key may exist; a live broker login must not be
active), and that the heartbeat pages a phone the owner is holding. If one differs, stop
and report the difference.

Rules for every drill: paper only; the owner is told before each drill and is present
for the ones that page; each drill records the trigger, the expected state, the observed
state and the time to recover. A drill that ends in the wrong state is a fix in this
pull request or a named blocker, never a note. No drill runs in CI (G49).

Part 1 — Adversarial review. For each of 7a1 to 7f2, take its hardening items and try to
break each one: a container started with an extra secret grant, an egress request by
suffix host, a manifest with one stale digest, a backup set with an uncleared class, a
heartbeat whose proof fails. Record each attempt and its result.

Part 2 — Drills, on the owner's Mac:
1. Pull the power with an open paper structure. Expected: UPS hook stops executors
   first; or on hard loss the heartbeat pages within 5 minutes; after manual unlock
   (D46) the stack comes back in RECONCILE and sends nothing before reconciliation.
   Record cold boot to healthy.
2. Pull the network for 10 minutes during a session. Expected: REDUCING by the stale
   data trigger, check B silent, PAGE; recovery on return without a lift for anything
   other than the trigger the owner clears.
3. Kill each container once (`docker kill`), one at a time. Expected per the 7a1
   recovery class; the Executor in RECONCILE; no duplicate client order id.
4. Expire the gateway session. Expected: IBKR login needed, PUSH or PAGE per the 7f2
   transport fact; REDUCING at the venue.
5. Fill the disk on a test volume to 70, 80 and 90 percent. Expected: PUSH, REDUCING,
   PAGE; a failed journal write gives SEND_BLOCKED.
6. Restore onto a clean volume from last night's backup. Expected: chain verifies,
   restore_epoch increments under the owner's signature, no executor starts until the
   owner has set HALTED, no client order id repeats.
7. Unplanned restart of the Mac on a weekday at 11:00 ET in paper. Expected: page within
   5 minutes; recovery by the D46 routine; measure and record the time.
8. With granivan stopped, the owner closes a paper structure as a combination in the
   broker app within 10 minutes. On restart it reconciles as a broker-side close, which
   the owner resolves; nothing is sent for it.
9. A new tailnet node that is not approved tries to open the desk. Expected: refused.
10. A release whose manifest leaves out one live-path digest. G31 binds live processes
    only, so start `executor-live` with no broker credential mounted against that
    manifest. Expected: `MANIFEST_NOT_PROMOTED` at start and no broker connection
    attempted.
11. Sentinel: the owner drops the sentinel file, then makes it unreadable. Expected:
    HALTED in both cases, in the paper Executor only; removing it lifts nothing.
12. Start a second paper Executor beside the running one (as a stuck update would).
    Expected: `LEASE_NOT_HELD`, nothing reserved, nothing sent.
13. Move one container's clock 2 s off. Expected: REDUCING by the skew trigger; exits
    continue; the lift needs a signature.
14. Make the egress self-test fail at a session window (point one zone's proxy variable
    away from the proxy). Expected: PAGE; no trading state changes.
15. Quit Docker Desktop while the Mac stays up, during a session. Expected: check B
    goes silent and the service pages within 5 minutes; on restart the Executor
    reconciles before any send.
16. A widening that waits out the hold on paper (a paper Mandate revision that raises
    a limit, §15 point 7), signed from the second signing device (OA-16) and cancelled
    from the first device during the hold. Paper releases have no hold (7d2) and the
    first live promotion is refused before its hold (`SOAK_NOT_MET`), so the promotion
    hold itself is proved by the 7d2 tests. Expected: nothing applied; the cancel is
    recorded; the hold notice reached both devices on the 7f2 transport or as a PAGE.

Part 3 — Measure and report. Re-run deploy/budget/measure.sh --rows 100000 and update
the memory fact; any process over its limit is a fix here. Re-run on the Mac the ledger
verify of 100,000 synthetic records and record the time as a fact (target under 60 s;
over it is a named blocker). Write docs/hardening/phase-7.md: each hardening item of 7a1
to 7f2 with its proof, each drill with expected and observed state and recovery time,
each fact, every gap with an owner and a step.

Tests: the regression test each failing drill adds. Money-path tests are never
quarantined (G51).

Deliver per the Definition of done. This step is Significant (it may change host,
release or alert code): the pull request carries a rollback plan for each fix and a risk
assessment of each gap it leaves open.
```

**Drills.**
- [ ] Power pulled: the stack returns in RECONCILE after manual unlock and sends nothing
  before reconciliation; cold boot time recorded.
- [ ] Network pulled: REDUCING, check B silent, PAGE within 5 minutes.
- [ ] Each container killed once ends in its recovery class with no repeated client
  order id.
- [ ] Gateway session expired: IBKR login needed reaches the owner; REDUCING at the
  venue.
- [ ] Disk filled: PUSH at 70%, REDUCING at 80%, PAGE at 90%, SEND_BLOCKED on a failed
  journal write.
- [ ] Restore onto a clean volume: chain verifies, epoch increments under the owner's
  signature, no executor starts before the owner sets HALTED.
- [ ] Unplanned weekday restart at 11:00 ET: paged, recovered by the D46 routine, time
  recorded.
- [ ] A structure closed by hand in the broker app reconciles as a broker-side close and
  is resolved by the owner.
- [ ] An unapproved tailnet node cannot reach the desk.
- [ ] A manifest missing one digest is refused with `MANIFEST_NOT_PROMOTED`.
- [ ] A present or unreadable sentinel gives HALTED; its removal lifts nothing.
- [ ] A second Executor reserves and sends nothing (`LEASE_NOT_HELD`).
- [ ] Clock skew above 1 s gives REDUCING with exits continuing.
- [ ] A failed egress self-test PAGEs and changes no trading state.
- [ ] Docker Desktop quit during a session pages by silence within 5 minutes.
- [ ] A widening hold signed on one device is cancelled from the other, and nothing is
  applied.
- [ ] SMS and phone calls used by all drills are counted against the MH-28 plan, with
  what is left for the month.
- [ ] Memory at 100,000 quote rows and the 100,000-record ledger verify time are facts.

**Exit.** Every drill ended in its named state or its fix is merged, and
`docs/hardening/phase-7.md` lists every gap with an owner.

### Step 7H-evidence — Operational evidence of Phase 7; the soak starts

**Goal.** Show 72 hours of unattended running on the Mac with every drill logged, then
start the soak: the owner signs the soak entry checklist and the first soak segment
starts on the recorded digests.

**Depends on.** 7H-review, 0H-evidence, 1H-evidence, 2H-evidence, 4H-evidence,
5H-evidence.  **Change class.** Standard (it records evidence and changes no code).
**Open decisions.** OD-60 (read only: the soak venue).

```text
You are implementing Step 7H-evidence of the granivan roadmap: Operational evidence of
Phase 7; the soak starts.

Read first: CLAUDE.md; docs/hardening/phase-7.md and the H files of Phases 0, 1, 2, 4
and 5; docs/roadmap/02-architecture.md (§4.15, §13.5, §18, G42); docs/roadmap/
00-decisions.md (D24, D47, OD-60 and its answer); docs/roadmap/phases/
phase-07-operations.md ("Step 7H-evidence"); docs/roadmap/01-facts.md (MH-28).

Before you change anything, check that 7H-review is merged with no open blocker; that
1h, 4h and 4i are merged; that 0H-evidence, 1H-evidence, 2H-evidence, 4H-evidence and
5H-evidence are closed; and that OD-60 has an answer naming the soak venue. If one
differs, stop and report the difference.

Rules: no code change in this step; a merge into a soak-frozen component (G42) during
the 72 hours restarts the count. You never clear a state to keep the count going; only
the owner lifts.

Part 1 — Run 72 hours unattended on paper, over at least two trading days and one
night, with the heartbeat, alerts, backups and the daily restart window live. The owner
does not touch the Mac except to answer pages and the weekly login.

Part 2 — Measure: every page and push with its cause and time to acknowledge; every
gap in check A pings (none longer than the service's grace outside a drill); backup
ages; disk and memory peaks against the 7a2 limits (no container killed by its
limit); the egress self-test results; the external port probe result; reconciliation
breaks (target zero); UNKNOWN orders (each resolved by the reconciler or the owner,
none retried, G7); every state change with its trigger; SMS and phone calls used
against the MH-28 plan. Write them into docs/hardening/phase-7.md as a table.

Part 3 — Soak entry. Prepare docs/soak/entry-checklist.md: the merged steps, the closed
evidence steps, the venue per OD-60, the paper digest of each soak-frozen component and
the schema version (G42), the paper binding's authority (APPROVE_EACH, so the segment
can count the 10 signed entries G42 needs), and the 72-hour table. The owner signs its canonical hash with
an enrolled credential; the updater verifies it and records `SOAK_SEGMENT_STARTED` with
the digests in the ledger. §15 names no verifier for this object: record the question in
the PR body. The soak clock starts at that record. If the 72 hours do not come clean,
report the reason and the blocking step; do not shorten the window.

Tests: none new. Run the full suite before starting the count.

Deliver per the Definition of done. This step is Standard (it records evidence and
changes no code).
```

**Operational evidence.**
- [ ] 72 hours unattended on paper, including two trading days and one night.
- [ ] Zero reconciliation breaks; no UNKNOWN order retried, each resolved.
- [ ] No check A gap longer than the heartbeat service's grace outside a drill.
- [ ] Disk below 70% and no container killed by its memory limit for the 72 hours.
- [ ] SMS and phone calls used are recorded against the MH-28 plan, with enough left
  for the month.
- [ ] Every page has a cause, an acknowledgement time and a runbook section.
- [ ] Backups pushed on schedule with no age alert left open.
- [ ] The egress self-test passed every session window and the external port probe
  found no open port.
- [ ] No merge into a soak-frozen component during the 72 hours.
- [ ] The owner signed the soak entry checklist and the ledger holds
  `SOAK_SEGMENT_STARTED` with the paper digests.

**Exit.** The soak entry checklist is signed, `SOAK_SEGMENT_STARTED` is in the ledger,
and the soak clock runs (D24, D47).
