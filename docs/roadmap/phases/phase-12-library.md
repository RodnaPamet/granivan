# Phase 12 — The library

> **Status: living design** — no step in this phase has started.

**Purpose.** Phase 12 builds the library of D8: purchased trading books, papers and open
research, the owner's own rules and history, and broker and exchange rulebooks. A
document is uploaded, scanned for malware, checked for DRM, parsed on the Mac, counted
page by page, chunked with page provenance, embedded on the Mac and placed on layer
shelves that the owner confirms (D40). The worker's model slots then retrieve from it,
cite what they retrieved, and send to a vendor only what the document's egress flag
allows (D50). The library informs; it never decides. No retrieved text is an
instruction, no retrieval runs on the send path (G4), and no rule taken from a rulebook
gates an order until Step 12f gives it a reviewed, deterministic form after Phase 13.

**Ends when.** The owner's first 20 documents are ingested with an accounting report
(source pages equal parsed pages, or each difference is named), retrieval with
citations runs in every SHADOW cycle of the Analyzer, the ablation of 12h is registered
and has its first result, and 12H-review and 12H-evidence are closed. 12f is not part of
this end condition; it is built after Phase 13.

**Depends on.** 7H-evidence (the paper soak has started) and 10a0 (the model read
layer). 12d needs 10c (System 1 answers are recorded). 12e2 needs 11b (the two-call
shape of OD-42), 11c (the Analyzer slot it feeds) and 11H-review (the Phase 11 file
lists 12e, now 12e2, among the steps 11H-review blocks). 12h needs 11c and 6f. 12f
needs 13H-evidence.

**On the critical path?** Yes, for gate 8 of Step 13a: 12H-review and 12H-evidence
must close before 13a. No library output gates an order, so a slow phase delays only
that gate. 12f is after live (OD-25).

**Soak-frozen components (G42).** `py/library` and model slots at SHADOW do not start a
soak segment. A library table added to the trading database does: it changes the schema
version. So every library migration in this phase goes to the library's own database
(see "Library database" below) unless 12R records an owner decision to the contrary. A
step that would need a change to `packages/core`, `packages/ledger`, `py/quant`,
`apps/worker` outside its model-slot directory, or the trading schema stops and
reports. If the owner then allows it, that change is its own pull request, scheduled
before the final soak segment (README, "Order and the soak clock").

**Library database.** This file assumes a separate Postgres instance for the library
(`library-postgres`, Postgres 17, 18 or 19, with pgvector and pg_textsearch; pg_textsearch
supports only Postgres 17 to 19, MH-23), created by Step 12a and reached only by the
`library` role and the desk's library role (12R question (l)). The worker reaches
library data only through the `library` service, never through a database role. It is
not yet an owner decision. 12R puts it to the owner. If the owner chooses the trading
cluster instead, every migration step below is scheduled before the final soak segment.

**Paths outside the library database.** `library` may reach only its database role
(§3.2), `packages/ledger` is TypeScript and `py/library` is Python. So how the library
service seals a ledger record, reads an owner command and raises an alert is 12R
question (k), and how the desk reaches library data is 12R question (l). Every step
below uses the path 12R recorded and stops if it is open.

## Before you start

### Open decisions

| OD | Question | Default | Blocks |
| --- | --- | --- | --- |
| OD-21 | Library store | (a) Postgres with pgvector and BM25. Default may ship, behind the named constant `LIBRARY_STORE = 'postgres_pgvector_bm25'`. | 12a (decide by), 12c2, 12e |
| OD-22 | PDF parser | (a) docling to start; (b) the winner of a bake-off on the owner's own worst pages decides. Default may ship, behind `LIBRARY_PARSER = 'docling'`. | 12b, 12b2 |
| OD-23 | Hosted parser or Claude page vision for purchased books | Excerpts are settled by D50. Hosted parsing and page vision: (a) local only. Default may ship, behind `LIBRARY_HOSTED_PARSING_ALLOWED = false`. | 12a (flag), 12b |
| OD-24 | Scanned books | (b) after the bake-off. Default may ship: `LIBRARY_SCANNED_BOOKS_ACCEPTED = false` until 12b2 records the bake-off. | 12b, 12b2 |
| OD-25 | Who approves a rule extracted from a rulebook? | The owner, one rule at a time; first scope: XSP spread rules from IBKR and Cboe documents. Default may not ship. Until the rule language exists, stage-1 Validator rules are reviewed TypeScript. | 12f |
| OD-17 | May a model layer be backtested? | Never for authority; forward only after the training cutoff; replay for debugging only. Default may ship. | 12h (the ablation is forward data only) |
| OD-42 | Claude call shape | (a) two calls: an evidence call with citations, then a decision call with structured output. Default may ship; settled in 11b. | 12e2 |
| OD-51 | Retention at model vendors | (a) standard retention, `retention_class` per call. Settled in 11a. Under (a) no field whose licence row forbids a retaining processor is sent. | 12e2 |
| OD-59 | Sizing in model requests | (a) no quantity, account value or P&L figure; three size buckets. Default applies through D28. | 12e2 (egress scan of retrieved text) |

OD-37 (thresholds of the promotion test) is settled in 6f. This phase registers its
ablation under 6f's pre-registration and changes no threshold.

### Owner actions

| OA | What | Needed by | Effect if not done |
| --- | --- | --- | --- |
| OA-15 | Bulgarian counsel on copyright, K1 to K3 | 12a (asked in parallel; it does not block the merge) | Purchased books keep the D50 default `excerpt_ok` with capped excerpts. A "no" to K2 flips the default to `local_only` through `LIBRARY_PURCHASED_DEFAULT_EGRESS` and a reflag of stored documents; a "no" to K1 stops ingestion of purchased books. K3 gates nothing in this phase |
| OA-13 | Written questions to Anthropic, C3 (may an injection corpus be sent) | 12H-review (the vendor half of the injection drill) | The injection drill runs on recorded answers only (G49) |
| OA-5 | Written questions to TypeSafe, T4 (same question) | 12H-review | As OA-13, for the shelf-suggestion question |
| OA-10 | Hardware sizing | 12c2 (the measured throughput feeds it) | 12c2 records throughput; the sizing decision waits |

OA-24 covers two owner tasks: (1) supply the first 20 documents, with acquisition and
egress for each; (2) mark the golden "worst pages" for the parser bake-off of 12b2. The
12R questions on storage, shelves, file types, excerpt caps and parser arms have
defaults in OD-71.

### Facts this phase rests on

| Fact | What it says | Used in |
| --- | --- | --- |
| MH-3 | Apple GPU work cannot run in a container; it runs natively | 12c2 (`library-gpu` is native) |
| MH-22 | mlx, mlx-embeddings (inference only), the TEI Metal build, Ollama embed; Qwen3-Embedding-0.6B with a 32k context. Throughput on the owner's Mac is not published | 12c2 |
| MH-23 | Licences: docling MIT with CDLA-Permissive-2.0 or Apache-2.0 models; bge-reranker-v2-m3, Qwen3-Reranker-0.6B and Qwen3-Embedding-0.6B Apache-2.0; jina-reranker CC-BY-NC (not usable); marker weights OpenRAIL-M, free only under USD 5M revenue; pgvector and pg_textsearch PostgreSQL licence (pg_textsearch needs Postgres 17 to 19); ParadeDB AGPL (not usable, G33) | 12b, 12b2, 12c2, 12e |
| S2-9 | Citations work on PDFs, plain text and custom-content documents; citations together with `output_config.format` return 400 | 12e2 (citations only in the evidence call) |
| S2-10 | `search_result` blocks are cited like web results; Anthropic offers no embedding model | 12e2, 12c2 |
| S2-19 | The Batch API keeps results up to 29 days | 12e2 (retention per call) |
| S2-29 | API inputs and outputs are deleted within 30 days | 12e2, K2 of OA-15 |
| S2-32 | PDF input limits | 12e2 (no whole PDF is sent) |
| S2-33 | Agent Skills need code execution and are not ZDR | 12g (skills are Inflect-style text mounted by granivan, not vendor Skills) |
| S1-12 | TypeSafe runs in the US only | 12d |
| S1-18 | TypeSafe publishes no retention period | 12d |
| S1-20 | Put content in `state`; rules and cases in `instructions` and `criteria` | 12d |
| S1-24, S1-26 | Injection behaviour of the System 1 vendor | 12d, 12H-review |

**Unknowns this phase measures.** Each becomes a fact file under `docs/facts/`.

- Embedder and reranker throughput and memory on the owner's Mac (12c2; `01-facts.md`
  names 12c, and 12c2 is where the embedder is built). This sizes the Mac in OA-10.
- Parse time per page and the share of pages lost per parser on the owner's documents
  (12b, 12b2).
- Retrieval quality on the owner-approved evaluation set (12g), and whether retrieved
  context changes the Analyzer's picks (12h).

There is no fact on copyright until OA-15 answers. There is no fact on the licence of
MinerU2.5-Pro, PaddleOCR-VL, mlx-vlm or ParseBench: `04-port-github.md` records them from
the repositories (MinerU under its own licence, "Apache-2.0 + terms"), and 12b2 reads
each licence file and records it before any arm runs.

### Ported from

All inflect-compliance sources are read only. Strip tenant code, RLS, per-tenant DEK
encryption, residency, the S3 provider, `multilingual-e5-small`, the parser window,
the TEI amd64 image and `pdf-parse`. Python rewrites keep the rule, not the code.

| What | From | Used in step |
| --- | --- | --- |
| Upload dropzone and progress | inflect-compliance `src/components/ui/FileDropzone.tsx`, `src/lib/upload/upload-with-progress.ts` (ADAPT) | 12a |
| Local file store, path guard | inflect-compliance `src/lib/storage/local-provider.ts` (ADAPT) | 12a |
| Antivirus scan, CLEAN-only admission, rescan job | inflect-compliance `src/lib/storage/av-scan.ts`, `src/app-layer/services/file-scan.ts`, `src/app-layer/jobs/av-rescan.ts` (PATTERN; rebuild in Python) | 12a2 |
| Docling provider, parse types, table stitching, refusing stub | inflect-compliance `src/lib/ai/parsing/docling-provider.ts`, `src/lib/ai/parsing/types.ts`, `src/lib/ai/parsing/table-stitch.ts`, `src/lib/ai/parsing/stub-provider.ts` (PATTERN) | 12b |
| Nominal guarded parsed-document type | inflect-compliance `src/app-layer/ai/parsing/guard-parsed-document.ts` (PATTERN) | 12b |
| In-deployment service client (deadline, served-model check) | inflect-compliance `src/lib/ai/in-deployment-service.ts` (PATTERN) | 12b, 12c2 |
| Parse evaluation record | inflect-compliance `src/lib/ai/evals/parse-record.ts`, `evals/parse` (PATTERN) | 12b2 |
| ParseBench critical-token scoring | ParseBench (Apache-2.0; dev dependency only) | 12b2 |
| MinerU2.5-Pro and PaddleOCR-VL through mlx-vlm | bake-off arms only; telemetry off. MinerU 2509 weights are AGPL and are not used (G33) | 12b2 |
| Section and paragraph chunker, index outcome codes | inflect-compliance `src/lib/knowledge/section-chunker.ts`, `src/lib/knowledge/paragraph-chunker.ts`, `src/lib/knowledge/index-outcome.ts` (PATTERN; rebuild in Python) | 12c |
| Chunk and vector store | inflect-compliance `prisma/schema/knowledge.prisma`, `src/app-layer/repositories/KnowledgeChunkRepository.ts`, `src/app-layer/repositories/VectorRepository.ts` (PATTERN) | 12c, 12c2 |
| Index service and job | inflect-compliance `src/app-layer/services/knowledge-index.ts`, `src/app-layer/jobs/knowledge-index.ts` (PATTERN) | 12c2 |
| Embedding provider with served-model, count and dimension checks | inflect-compliance `src/lib/ai/embeddings/tei-provider.ts` (PATTERN) | 12c2 |
| Reindex and retriever benchmark | inflect-compliance `src/app-layer/services/knowledge-reindex.ts`, `scripts/retriever-benchmark` (PATTERN) | 12c2, 12g |
| Search usecase, mount gate, revision, retrieval floors | inflect-compliance `src/app-layer/usecases/knowledge-search.ts`, `src/app-layer/services/knowledge-search-mount.ts`, `src/app-layer/services/knowledge-search-revision.ts`, `src/lib/ai/evals/rag-retrieval-floors.ts` (PATTERN) | 12e, 12g |
| Hybrid search, RRF, over-fetch then rerank, section expansion, paired McNemar | haiku.rag (MIT; rebuild the ideas; `haiku_rag_slim/haiku/rag/context.py` for section expansion) | 12e, 12g, 12h |
| Chunking with the embedder's own tokenizer, heading hierarchy | docling-project/docling `HybridChunker` and `HeadingHierarchyModel` (MIT; the idea; docling's default MiniLM tokenizer is not used) | 12c |
| Point-in-time knowledge record, strictly-before filter | LLMQuant/quant-mind `quantmind/knowledge/_base.py` (MIT; rebuild the idea; not a dependency, it pulls AGPL pymupdf; do not copy its ingestion-time `available_at` or its inclusive cutoff) | 12a, 12e |
| RAG adversarial fixtures | stefan-jansen/machine-learning-for-trading `22_rag_financial_research/08_rag_security.py` (MIT; rebuild the four cases) | 12H-review |
| Ask the library (read-only Q&A) | inflect-compliance `src/app/t/[tenantSlug]/(app)/agents/ask/AskClient.tsx`, `src/components/assistant/AssistantSheet.tsx` (ADAPT; strip page context, answer seal and tenant hooks; poll an allowlist of live states with a deadline) | 12e2 |
| Content provenance labels | inflect-compliance `src/lib/agentic/content-provenance.ts` (PATTERN) | 12e2 |
| Injection corpus | inflect-compliance `tests/fixtures/prompt-injection-corpus.ts` (ADAPT; extend with library cases) | 12c, 12e2, 12H-review |
| RAG evaluation record | inflect-compliance `src/lib/ai/evals/rag-record.ts`, `evals/rag` (PATTERN) | 12g, 12h |
| Skill standard, resolver, mount gate, evaluation record, text scan | inflect-compliance `docs/agent-skill-standard.md`, `src/lib/agentic/flue/skills/resolve.ts`, `mount-gate.ts`, `evaluation-record.ts`, `text-scan.ts`, `src/lib/agentic/tool-runner/skills.ts` (ADAPT) | 12g |
| Quote-bound extraction | inflect-compliance `src/app-layer/usecases/vendor-doc-extraction.ts` (PATTERN); decision-forge (Apache-2.0: quote-bound extraction, default-deny DSL, fingerprinted review) | 12f |

### Register entries added after the phase reviews

The reviews of the phase files found points that had no decision id. The register
(`00-decisions.md`) now holds them. Where a step below says a point has no id, or tells
you to stop and ask the owner about it, read the entry first. Apply its recommended
default where "default may ship" is yes, and record that in the pull request.

| Id | Covers |
| --- | --- |
| OD-71 | Library storage, shelves, file types, excerpt caps, parser arms, ledger path |
| OA-24 | The first 20 library documents and the golden pages |
| OA-15 | New question K4 (a provider that publishes no retention period) |

## Steps

| Step | Title | Depends on | Change class | Tag |
| --- | --- | --- | --- | --- |
| 12R | Re-baseline Phase 12 | 7H-evidence, 10a0 | Standard | pre-live |
| 12a | Upload, storage and the document record | 12R | Significant | pre-live |
| 12a2 | Antivirus scan and admission | 12a | Significant | pre-live |
| 12b | Local parsing and page accounting | 12a2 | Significant | pre-live |
| 12b2 | Parser bake-off (OD-22, OD-24) | 12b | Standard | pre-live |
| 12c | Chunking with page provenance | 12b | Significant | pre-live |
| 12c2 | Local embeddings and the index | 12c | Significant | pre-live |
| 12d | Shelves and the cohort snapshot | 12c2, 10c | Significant | pre-live |
| 12e | Retrieval core | 12d, 11b | Significant | pre-live |
| 12e2 | Retrieval in the model calls | 12e, 11b, 11c, 11H-review | Significant | pre-live |
| 12g | Library skills and retrieval evaluation | 12e2 | Standard | pre-live |
| 12h | Library ablation | 12g, 11c, 6f | Standard | pre-live |
| 12H-review | Hardening review of Phase 12 | 12h, 12b2 | Significant | pre-live |
| 12H-evidence | Operational evidence of Phase 12 | 12H-review | Standard | pre-live |
| 12f | Rules from rulebooks | 13H-evidence | Significant | post-live |

Three steps are splits: 12a2 of 12a (the antivirus scan is its own container and egress
row), 12b2 of 12b (the bake-off decides OD-22 and OD-24 on measured pages), and 12e2 of
12e (sending library text to a vendor is a new egress path, Significant, apart from the
local retrieval core). 12b, 12c, 12c2, 12d and 12e are Significant because each adds a
migration in the library database (§13.4). Steps are listed in build order; 12f is last because it is built
after Phase 13.

**Library outcome codes.** Stable once written, listed in `py/library/CLAUDE.md`:
`UPLOAD_TOO_LARGE`, `FORMAT_NOT_ACCEPTED`, `NOT_A_VALID_PDF`, `DRM_PROTECTED`,
`ACQUISITION_MISSING`, `SCAN_NOT_CLEAN`, `SCAN_UNAVAILABLE`, `PARSE_PARTIAL`,
`PARSE_TIMEOUT`, `PAGE_COUNT_MISMATCH`, `PARSE_EMPTY`, `PARSER_NOT_ACCEPTED`,
`EMBEDDER_MISMATCH`, `EMBEDDER_UNAVAILABLE`, `SHELF_NOT_CONFIRMED`,
`RETRIEVAL_UNAVAILABLE`, `RETRIEVAL_NOT_MOUNTED`, `CITATION_NOT_RETRIEVED`,
`LOCAL_ONLY_EGRESS`, `EXCERPT_CAP_MISSING`, `EGRESS_WIDENING_REFUSED`, and the success
outcome `INDEXED`. 12f adds
`RULEBOOK_RULE_DENY` and `RULEBOOK_RULE_UNEVALUABLE`.

### Step 12R — Re-baseline Phase 12

**Goal.** Bring this file in line with the code as built after Phases 7, 10 and 11,
before any Phase 12 code is written. Put the open questions of this file to the owner.

**Depends on.** 7H-evidence, 10a0. **Change class.** Standard. **Open decisions.** none
(it re-checks all of them).

```text
You are implementing Step 12R of the granivan roadmap: Re-baseline Phase 12.
This step is documentation only. You change no code, no schema, no test and no
roadmap file other than docs/roadmap/phases/phase-12-library.md.

Read first: CLAUDE.md; docs/roadmap/02-architecture.md (§3.2 zone table, §3.4
database roles, §3.5, §7 Models, §8 The library, §10 repository layout, §13 step
format and change classes, §16 licence classes, §18.3 disk, §19.5, and rules G4,
G12, G19, G20, G21, G22, G24, G27, G29, G33, G42, G47, G49); docs/roadmap/
00-decisions.md (D8, D21, D23, D26, D28, D40, D50, D51; OD-17, OD-21 to OD-25,
OD-42, OD-51, OD-59; OA-5, OA-10, OA-13, OA-15); docs/roadmap/phases/
phase-12-library.md (the whole file); docs/roadmap/01-facts.md and docs/facts/; the
implementation notes of Phases 10 and 11.

Before you change anything, check that py/library, the `library` and `library-gpu`
rows of the zone table, the egress proxy's per-zone allowlist file, the model read
layer of 10a0, the System 1 client and answer store of 10a and 10c, the two-call
Claude shape of 11b, the injection corpus in evals/, and the job queue (D45) exist
as this file assumes. If one differs, record the difference. Do not build around it.
12R depends only on 7H-evidence and 10a0, so 10c, 11b, 11c, 11H-review or 6f may not
be merged yet. For each item of a step that is not merged, write "not built yet" and
leave the prompt that uses it unchanged; that step's own read-as-built check catches
the rest.

1. For each item below, find it in the code and record its real path, its real name
   and every difference from this file:
   - py/library: does it exist, what does it hold, how is it built and deployed;
   - the database roles of §3.4 and whether a `library` role exists;
   - where the worker's model-slot directory is, and which worker code may change
     without starting a soak segment (G42);
   - how the desk appends an owner_command and how a service applies one;
   - the policy key store of the Mandate, and whether a new policy key can be added
     without a change to packages/core;
   - the egress scanner of D28 and G20, and where it runs;
   - the evidence call of 11b: where retrieved content would enter it, and whether
     it already sends `search_result` or document blocks;
   - the 6f pre-registration: is a library ablation listed, and are library
     additions on non-Analyzer shelves on the poolable list (D51)? If no ablation
     is listed, say so in the PR body: 12h stops without it;
   - where the session table lives, and whether Python code (py/library) can read
     it (the reader in packages/core is TypeScript; the generator is in py/quant);
   - which Python ledger client, alert path and owner_command reader exist, if any.
2. Re-check every OD, OA and fact id this file cites. Record the current default,
   whether it may ship, whether it is settled, and which step it blocks.
3. Put these questions to the owner in the PR body, each with this file's default:
   (a) a separate library Postgres instance, or library tables in the trading
   cluster (the second changes the schema version and so the soak, G42);
   (b) how BRAIN's worker reaches `library-gpu`, and whether `library` may call
   `library-gpu` for embeddings (the zone table does not list it). Default:
   `library` calls `library-gpu` with its own token for chunk embeddings, query
   embeddings, reranking and local summaries; the worker calls only the `library`
   service. Without this, no document can be embedded;
   (c) the ClamAV signature mirror host on the egress allowlist, and the zone row of
   the scanner;
   (d) whether confirming a shelf needs a passkey signature or is a session act
   recorded in the ledger;
   (e) whether EPUB is accepted in version 1;
   (f) the excerpt cap values (`library_excerpt_max_chars`,
   `library_excerpts_max_per_call`);
   (g) which local model writes the summary of a `local_only` chunk;
   (h) whether excerpts of purchased books may go to System 1 at all: K2 of OA-15
   asks about a provider that keeps data up to 30 days, and TypeSafe publishes no
   retention period (S1-18) and runs in the US only (S1-12). Default: the shelf
   question of 12d sends purchased books' table of contents only, no excerpt, until
   the owner answers;
   (i) whether a document's egress may ever be widened from `local_only` to
   `excerpt_ok` after upload, and by what signed act. Default: no; 12a refuses it
   (`EGRESS_WIDENING_REFUSED`);
   (j) for (d) and (i): an owner signature is verified by the process that acts
   (G39), and the one verifier library is TypeScript in packages/core (§15 point 9),
   while py/library is Python. Name which process verifies any signed library act;
   (k) how the library service, which may reach only its database role (§3.2),
   writes a ledger record (§4.13; packages/ledger is TypeScript), reads the owner
   commands that act on library rows (§4.16: egress narrowing, shelf confirmation,
   chunk review), and raises an owner alert. This file has no default: any answer
   that gives the library a role in the trading database or adds code to apps/worker
   outside its model-slot directory falls under G42. 12a stops while (k) is open;
   (l) how the desk reaches library data, since DESK may reach only its database
   roles (§3.2). Default: a `desk_library` role in the library database that may
   append to the upload inbox and to request tables (search, "Ask the library"),
   and read the projection views each step names; the desk opens no connection to
   the `library` service or to `library-gpu`.
   Record the answers in this file. A question with no answer keeps its default and
   is marked open.
4. Update each step prompt with the real paths and names. Keep every step id, title,
   class, tag and dependency. If a step no longer fits one pull request, split it with
   a digit suffix and say so in the PR body.
5. List every difference in the PR body as a table: item, what this file assumed,
   what the code has, what you changed.
6. If a difference would change a safety rule (G4, G19, G20, G21, G22, G24, G29, G37,
   G39, G40, G42, D28, D50), stop. Write the difference in the PR body and ask the owner. Do not edit
   around it.

Tests: none. Run the docs lint and the roadmap link check if they exist.

Deliver per the Definition of done. This step is Standard (documentation only).
```

**Hardening.**

- [ ] Every path named in a Phase 12 prompt exists in the code, or the prompt says the
      step creates it.
- [ ] Every OD, OA and fact id in this file resolves in `00-decisions.md`,
      `01-facts.md` or `docs/facts/`.
- [ ] Questions (a) to (l) are in the PR body with the owner's answer or "open".
- [ ] The PR body lists every difference found, including "none".
- [ ] No file outside this phase file is changed.

**Exit.** This file names the real paths, the owner has answered (a), (b) and (l) or
this file says which default stands, the owner has answered (k), and no safety-rule
question is open without an owner answer.

### Step 12a — Upload, storage and the document record

**Goal.** Let the owner upload a document from the desk and store it with a typed
acquisition and an egress flag (D50). Refuse what must be refused before it is stored:
too large, a format not accepted, a broken PDF, DRM, or no acquisition. Nothing is
parsed yet; a stored document waits for the scan of 12a2.

**Depends on.** 12R. **Change class.** Significant. **Open decisions.** OD-21 (decide
by this step; default may ship), OD-23 (the flag; default may ship). OA-15 is asked in
parallel and does not block the merge.

```text
You are implementing Step 12a of the granivan roadmap: Upload, storage and the
document record.

Read first: CLAUDE.md; docs/roadmap/02-architecture.md (§3.2 the DESK and LIB rows,
§3.4 database roles, §4.13 ledger record, §4.16 owner command, §8, §10, §16, §18.3,
and G12, G17, G19, G20, G25, G26, G29, G33, G35, G36, G37, G40, G42, G49);
00-decisions.md (D8, D28, D40, D50, D51; OD-21, OD-23, OD-59; OA-15); docs/roadmap/phases/phase-12-library.md ("Step 12a", "Library
database", "Library outcome codes"); 01-facts.md (MH-23); port sources
inflect-compliance src/components/ui/FileDropzone.tsx,
src/lib/upload/upload-with-progress.ts and src/lib/storage/local-provider.ts (read
only); code as built: apps/desk, py/library, the owner_command table and its appliers,
the ledger sealing API.

Before you change anything, check that 12R recorded the library database choice
(question (a)), an answer to question (k) (ledger, owner commands, alerts) and the
desk path of question (l), and that the paths those answers name exist in the code.
If (k) is open or a path differs, stop and report the difference. Do not build
around it.

If this step needs a change to packages/core, packages/ledger, apps/worker outside
its model-slot directory, or the trading schema, stop and report (G42). If 12R
recorded the trading cluster for the library tables, stop: that migration is
scheduled by the owner before the final soak segment.

0. Create the library database. Add `library-postgres` to the compose files in
   deploy/ on the LIB network: one pinned major version in 17 to 19 (pg_textsearch
   supports no other, MH-23), an image that carries pgvector and pg_textsearch (they
   are enabled in 12c2), its superuser secret mounted into it alone (mode 0400), and
   its own migration run. Create the roles `library` (owns the library schema) and
   `desk_library` (12R question (l); in this step: append to the inbox only). Add the
   desk's connection to it as 12R (l) recorded.
1. Add the library schema in the library database: `library_document` (id; sha256 of
   the bytes; byte size; media type; original name, stored as data only;
   `acquisition`; `acquisition_spdx` for `open_licence`; `egress`; `published_on`,
   nullable, owner-declared; `available_at`, the database time of the upload commit;
   `tdm_reservation` (`yes`, `no`, `unknown`; owner-declared, no default; recorded so
   that counsel's answer to the reservation part of K1 can be applied to the right
   documents later; it gates nothing in this step); `carries_market_data` (owner
   attestation, below); status; outcome code) and `library_upload_inbox` (the bytes waiting for the
   library service). The desk role may only append to the inbox. Acquisition is a
   closed enum: `drm_free_purchase`, `own_scan_of_print_copy`, `open_licence`,
   `rulebook`, `owner_authored`. Egress is `excerpt_ok` or `local_only`.
   An upload joins the next quarterly cohort for the trading models (D51): a trading
   layer sees it only from the first cohort snapshot of 12d sealed after the owner
   confirms its shelf, while desk search and reading see it once it is indexed. No
   column or path in this step lets an upload reach a trading layer sooner.
2. Desk upload view in apps/desk: a dropzone that takes one file, asks for
   acquisition (no default; missing is ACQUISITION_MISSING), the SPDX id when open
   licence, the published date, and egress. Egress defaults by acquisition from the
   constant `LIBRARY_PURCHASED_DEFAULT_EGRESS = 'excerpt_ok'` for the two purchased
   kinds (D50) and `excerpt_ok` for `open_licence`, `rulebook` and `owner_authored`.
   `excerpt_ok` means short capped excerpts only: the cap is a policy key
   (`library_excerpt_max_chars`, added in 12e2), never a constant in this step, and
   until 12e2 no library text goes to any vendor. The owner may set `local_only` on any document. For `owner_authored` the form also
   asks whether the document carries broker or vendor market data (quotes, chains,
   screenshots of either) or account figures (quantities, account value, P&L). A
   "yes" forces `local_only`: IBKR-delivered data may not reach a model even derived
   (G19, §16), and no quantity, account value or P&L figure may reach a model (D28,
   OD-59). The answer has no default; missing is ACQUISITION_MISSING.
   After upload, egress may only be narrowed (`excerpt_ok` to `local_only`), by an
   owner command from a session (a narrowing, G40), carried to the library service
   by the path of 12R question (k). A move from `local_only` to
   `excerpt_ok` is refused with EGRESS_WIDENING_REFUSED until 12R question (i) names
   a signed act and the process that verifies it (G39, G40). A duplicate upload of
   the same sha256 never changes the stored egress, acquisition or market-data answer
   except to narrow them.
3. One size limit for every stage: `LIBRARY_MAX_DOCUMENT_BYTES` = 128 MiB. The desk,
   the inbox, the service and (in 12a2) the scanner read the same constant; a guard
   test proves no stage has its own number.
4. Create the library service (py/library, the `library` container of §3.2) and its
   job loop: one polling loop over library work tables, each claim a conditional
   update, used by every later step of this phase (never the worker's job queue,
   G42). The service claims an inbox row by a conditional update,
   checks the size and the leading magic bytes only, and writes the document row with
   status `stored_unscanned`. Accepted formats in version 1: PDF, and Markdown or
   plain UTF-8 text when acquisition is `owner_authored`. Anything else is
   FORMAT_NOT_ACCEPTED. §8 puts the antivirus check before the DRM check, so no PDF
   structure code opens an unscanned file. Write the structural checks in this step
   as one function with its tests on synthetic files: a PDF that does not parse its
   header and trailer is NOT_A_VALID_PDF; any PDF with an /Encrypt dictionary is
   DRM_PROTECTED, whatever its permissions, and the service never tries to remove
   DRM; over the page limit `LIBRARY_MAX_PAGES` = 2,000 is UPLOAD_TOO_LARGE. The
   pipeline calls this function only after a CLEAN verdict (12a2). Until 12a2 merges,
   every stored document waits unscanned.
5. Store accepted bytes under the library data directory by sha256, with a path guard
   that refuses traversal. The same sha256 uploaded twice is one document; the second
   upload is recorded and points to it.
6. Seal one ledger record per upload outcome (accepted or refused), with sha256,
   acquisition, egress and outcome code, never the bytes or the name, through the
   path of 12R question (k). If the seal
   fails, the outcome is not committed and the inbox row stays claimable; the
   library service never writes trading state (G25 is the trading side's rule).
7. Disk: at 80% (§18.3) the service stops claiming inbox rows and reports why.
8. Add `docs/library/egress.md`: the D50 reading, the constant, and what a "no" from
   counsel on K2 changes (the constant flips, and stored purchased documents are
   reflagged `local_only` by an owner command, a narrowing (G40), sealed in the
   ledger; nothing is reflagged silently). A "no" to K1 stops ingestion of the
   purchased kinds; a "no" limited to books with a reservation stops those whose
   `tdm_reservation` is `yes` or `unknown`.
   Library documents carry no market-data licence class (§16): their use is governed
   by acquisition and egress, and both travel with every chunk and into any training
   manifest (§8). A chunk that quotes vendor market data is still data under its own
   licence row (G19); the doc says so.

Backups: add the library database and the stored document bytes as a row of their own
in deploy/backup-sets.yaml (Step 7e), marked as belonging to no trading binding. A
purchased document's bytes follow its egress flag (D50) and stay off a cloud target
unless the flag allows it. A test fails if the library database has no backup-set row.

Tests: refusal tests for every outcome code above with fixtures made in the test
(a synthetic encrypted PDF, a truncated PDF, an over-size stream); a guard test for the
single size constant; a role test, on a real Postgres built from the library
migrations, that `desk_library` cannot read or update the document table; a test that `available_at` comes from the database clock; a test that
a duplicate sha256 makes one document. CI uses synthetic or open-licence files only.

Deliver per the Definition of done. This step is Significant (a schema migration and
a new upload path across the DESK boundary). Put a rollback plan (drop the two new
tables in the library database and stop `library-postgres`; the trading schema is
untouched) and a risk note
(what an unscanned stored file could do before 12a2; only its size and magic bytes are
read, and no PDF structure code opens it) in the PR.
```

**Hardening.**

- [ ] Every refusal code of this step has a test that triggers it.
- [ ] A PDF with any /Encrypt dictionary is refused DRM_PROTECTED; a test proves it.
- [ ] One size constant serves every stage; the guard test fails if a second appears.
- [ ] In this step `desk_library` can append to the inbox and nothing else in the
      library database (later steps add named views, each with its own role test).
- [ ] `library-postgres` runs one pinned major version in 17 to 19, and its superuser
      secret is mounted into no other container.
- [ ] Acquisition has no default; an upload without it is refused.
- [ ] `available_at` is the database time of the commit, not a client time.
- [ ] Each upload outcome is a ledger record carrying no bytes and no file name.
- [ ] The trading schema version is unchanged by this pull request.
- [ ] No uploaded file is parsed, embedded or sent anywhere in this step; before a
      CLEAN verdict only size and magic bytes are read (a test feeds a file that would
      crash the structure checker and proves it is never called).
- [ ] Egress can only be narrowed after upload; a widening is refused
      EGRESS_WIDENING_REFUSED, and a duplicate upload never widens it.
- [ ] An `owner_authored` upload that declares market data or account figures is
      stored `local_only`; the declaration has no default.
- [ ] A failed ledger seal leaves the upload uncommitted and changes no trading state.

**Exit.** The owner can upload a PDF from the desk, it is stored with acquisition and
egress, every refusal is recorded, and nothing reads the bytes yet.

### Step 12a2 — Antivirus scan and admission

**Goal.** Scan every stored document with ClamAV before anything parses it. Only a
CLEAN verdict admits a file. A scanner that is down or out of date is a named state,
never a pass.

**Depends on.** 12a. **Change class.** Significant. **Open decisions.** none. The
mirror host and the zone row are 12R question (c).

```text
You are implementing Step 12a2 of the granivan roadmap: Antivirus scan and admission.

Read first: CLAUDE.md; docs/roadmap/02-architecture.md (§3.2, §3.5, §18, G12, G29,
G33, G35, G36, G49, G51); docs/roadmap/phases/phase-12-library.md ("Step 12a2",
"Library outcome codes"); the 12R answer to question (c); port sources
inflect-compliance src/lib/storage/av-scan.ts, src/app-layer/services/file-scan.ts
and src/app-layer/jobs/av-rescan.ts (read only; rebuild in Python); code as built:
py/library, the egress proxy allowlists, deploy/ compose files.

Before you change anything, check that the 12a document table and status values, the
library service's job loop, the egress proxy's allowlist format and the 12R zone
decision for the scanner exist as this prompt assumes. If one differs, stop and report the difference. Do not build
around it.

If this step needs a change to packages/core, packages/ledger, apps/worker outside
its model-slot directory, or the trading schema, stop and report (G42).

1. Add a `clamd` container in the LIB zone with no secrets, reachable only by the
   library service. Its signature updater (freshclam) reaches only the mirror host
   12R named, through the egress proxy (G29). Adding that host is a reviewed change:
   name it in the PR body.
2. Configure clamd so that a large file cannot pass unscanned: StreamMaxLength,
   MaxFileSize and MaxScanSize at least `LIBRARY_MAX_DOCUMENT_BYTES`, and
   AlertExceedsMax on. A guard test reads the config and compares it with the
   constant.
3. The library service scans each stored document. Verdicts: CLEAN admits;
   INFECTED, an exceeded limit or any error is SCAN_NOT_CLEAN and the bytes are moved
   to quarantine; a clamd that does not answer within its deadline, or whose
   signatures are older than `LIBRARY_AV_MAX_SIGNATURE_AGE_DAYS` = 7, is
   SCAN_UNAVAILABLE and the document waits. Only after CLEAN does the service run the
   12a structural checks (NOT_A_VALID_PDF, DRM_PROTECTED, the page limit); a refusal
   there moves the bytes to quarantine and records its code. Only CLEAN followed by
   passing structural checks changes the status to admitted. Write the admission rule
   as one function with an allowlist; a new verdict value fails closed.
4. A weekly rescan, run on the library service's job loop of 12a, rescans admitted
   documents with current signatures. A document that is no longer CLEAN gets the
   status `withdrawn`, and the owner is alerted through the path of 12R question
   (k). Every later read of chunks (12e) filters on the document's status, so its
   chunks stop being returned at once; this step adds the status value and the test
   below proves the filter on a fake chunk row.
5. Seal a ledger record per verdict, with sha256, verdict and signature version,
   through the path of 12R question (k).

Tests: an EICAR test string inside a synthetic PDF is SCAN_NOT_CLEAN; a stub clamd
that times out gives SCAN_UNAVAILABLE; a stub clamd whose VERSION answer dates the
signatures 8 days back gives SCAN_UNAVAILABLE; an unknown verdict string is refused;
a withdrawn document returns no chunks (with a fake chunk row); the config guard
test. CI runs clamd only in a container with a test signature file committed under
evals/av/ (one signature for the EICAR string); it never downloads signatures (G49).

Deliver per the Definition of done. This step is Significant (a new container, a new
egress host and a security boundary). Put a rollback plan (stop the scanner; every
document waits at SCAN_UNAVAILABLE, nothing is admitted) and a risk note (malicious
PDFs reaching the parser) in the PR.
```

**Hardening.**

- [ ] Only a CLEAN verdict admits; a test for each other verdict.
- [ ] The structural PDF checks of 12a run only after CLEAN, in the order of §8 (scan,
      then DRM); an encrypted PDF that is CLEAN is still refused DRM_PROTECTED.
- [ ] A clamd timeout and stale signatures each give SCAN_UNAVAILABLE, never CLEAN.
- [ ] The clamd limits are at least the document limit, and AlertExceedsMax is on.
- [ ] freshclam reaches only the named mirror host through the egress proxy.
- [ ] A document that fails a rescan stops being retrievable at once.
- [ ] CI never downloads signatures.
- [ ] The scanner container holds no secret and is reachable only by the library service.

**Exit.** Every stored document has a verdict, only CLEAN documents are admitted, and
a stopped scanner leaves documents waiting rather than admitted.

### Step 12b — Local parsing and page accounting

**Goal.** Parse every admitted document on the Mac with docling and count its pages.
A document is indexable only when the parse reports success and the parsed page count
equals the source page count. Docling can drop a timed-out page and still report
success, so the count, not the status, decides.

**Depends on.** 12a2. **Change class.** Significant. **Open decisions.** OD-22 (docling
to start; default may ship), OD-23 (no hosted parsing, no page vision; default may
ship), OD-24 (no scanned books before 12b2; default may ship).

```text
You are implementing Step 12b of the granivan roadmap: Local parsing and page
accounting.

Read first: CLAUDE.md; docs/roadmap/02-architecture.md (§3.2 LIB rows, §8, §10, §16,
G12, G21, G29, G33, G35, G36, G42, G49); 00-decisions.md (OD-22, OD-23, OD-24);
docs/roadmap/phases/phase-12-library.md ("Step 12b", "Library outcome codes");
01-facts.md (MH-23); port sources inflect-compliance
src/lib/ai/parsing/docling-provider.ts, src/lib/ai/parsing/types.ts,
src/lib/ai/parsing/table-stitch.ts, src/lib/ai/parsing/stub-provider.ts,
src/app-layer/ai/parsing/guard-parsed-document.ts and
src/lib/ai/in-deployment-service.ts (read only); code as built: py/library and the
12a and 12a2 tables.

Before you change anything, check that the admitted status of 12a2, the library
database and the library service's job loop exist as this prompt assumes. If one
differs, stop and report the difference. Do not build around it.

If this step needs a change to packages/core, packages/ledger, apps/worker outside
its model-slot directory, or the trading schema, stop and report (G42).

1. Pin docling exactly, with its layout and table models baked into the `library`
   image. Set HF_HUB_OFFLINE=1, turn off every remote service and telemetry, and pin
   each model file by sha256 in deploy/library-models.lock. The container has no
   egress row; a test proves the parse runs with networking off.
2. Behind the constants `LIBRARY_PARSER = 'docling'`,
   `LIBRARY_HOSTED_PARSING_ALLOWED = false` and `LIBRARY_SCANNED_BOOKS_ACCEPTED =
   false`, parse admitted PDFs in ranges of 25 pages. Each range has a deadline of
   `LIBRARY_PARSE_RANGE_DEADLINE_S` = 600 until 12b2 measures p95; then 3 times the
   measured p95. A range past its deadline is PARSE_TIMEOUT for the document. A
   parse by any parser name@version other than the one pinned in
   deploy/library-models.lock is PARSER_NOT_ACCEPTED, and its output is not stored.
3. Read the source page count from the PDF itself, independent of docling. Index
   only on SUCCESS with parsed pages equal to source pages. Otherwise:
   PARSE_PARTIAL, PAGE_COUNT_MISMATCH (with both counts), or PARSE_EMPTY (no text on
   any page). A PDF with no text layer is refused while scanned books are off; the
   outcome names that reason.
4. Use docling's body reading order, not the raw item order. Keep, per item: page
   number, item reference, kind (heading, paragraph, list item, table, caption,
   footnote) and heading path. Stitch tables that continue across pages, keeping
   every source page.
5. Define the parsed document as a nominal type that only the guard function
   creates. The guard checks the page accounting, a non-empty body and the parser
   name and version. Nothing downstream takes a raw parse.
6. Record per document: parser name@version, the model hashes, pages by source and
   by parse, time per range, outcome. Raw counts are kept; every rate is recomputed
   from them, never stored.
7. Seal one ledger record per parse outcome (no text).
8. Owner-authored Markdown and text skip docling: a page is a heading-delimited
   section, numbered from 1, and the citation says so.

Tests: golden parses of three open-licence or synthetic PDFs (two columns, a table
across two pages, footnotes); a fake parser that drops a page and reports SUCCESS gives
PAGE_COUNT_MISMATCH; a fake that hangs gives PARSE_TIMEOUT; a PDF with no text layer is
refused; the nominal type cannot be built outside the guard (type test); the network-off
test; a fake parser reporting a name@version not in the lock file gives
PARSER_NOT_ACCEPTED and stores nothing. No purchased book is in the repository; only hashes and counts are committed.

Deliver per the Definition of done. This step is Significant (a schema migration in
the library database, and the parser handles untrusted files). Put a rollback plan
(drop the parse tables; documents stay admitted and unparsed) and a risk note (a
crafted PDF against the parser; it runs in a container with no egress and no secret)
in the PR.
```

**Hardening.**

- [ ] A parse that drops a page while reporting SUCCESS is refused PAGE_COUNT_MISMATCH.
- [ ] The source page count is read independently of the parser.
- [ ] The parse runs with networking off, and every model file matches its pinned hash.
- [ ] No hosted parser and no page vision is reachable; the constants are false.
- [ ] A parser name@version that is not the pinned one is refused PARSER_NOT_ACCEPTED.
- [ ] Only the guard creates a parsed document; a type test proves it.
- [ ] Each item keeps its page number and reference; stitched tables keep every page.
- [ ] Rates are recomputed from raw counts; no stored percentage exists.
- [ ] No purchased book text is committed; CI fixtures are synthetic or open licence.

**Exit.** Every admitted PDF has a parse outcome, and only documents whose pages all
parsed are marked indexable.

### Step 12b2 — Parser bake-off (OD-22, OD-24)

**Goal.** Decide OD-22 and OD-24 on the owner's own worst pages, not on published
scores. Run docling against the other permitted parsers on the golden pages, score
them with critical-token checks, and write a decision file.

**Depends on.** 12b. **Change class.** Standard. **Open decisions.** OD-22, OD-24
(this step decides them; the owner signs the decision file).

```text
You are implementing Step 12b2 of the granivan roadmap: Parser bake-off (OD-22,
OD-24).

Read first: CLAUDE.md; docs/roadmap/02-architecture.md (§8, §13.5 settled ODs, G27,
G33, G36, G49); 00-decisions.md (OD-22, OD-24); docs/roadmap/phases/
phase-12-library.md ("Step 12b2"); 01-facts.md (MH-22, MH-23); port sources
inflect-compliance src/lib/ai/evals/parse-record.ts and evals/parse (read only),
ParseBench (Apache-2.0); code as built: the 12b parser and its records.

Before you change anything, check that the 12b parse records, the nominal parsed
type, the `granivan-lib` macOS user with its pf rule (§3.5, Step 7b) and the
golden-page set the owner marked exist as this prompt assumes. The
golden-page set is a file on the Mac under the library data directory, outside the
repository: one row per page with the document sha256, the page number and the
owner's critical tokens. If the owner has not marked golden pages, stop and report:
the bake-off needs them.

If this step needs a change to packages/core, packages/ledger, apps/worker outside
its model-slot directory, or the trading schema, stop and report (G42).

1. Register the bake-off before it runs (G27): arms, page set hash, scoring, the
   rule that picks a winner, and the trial count. Write it to evals/parse/
   bakeoff-registration.json and hash it into the ledger.
2. Arms: docling as pinned in 12b; MinerU2.5-Pro and PaddleOCR-VL through mlx-vlm,
   run natively as `granivan-lib` with telemetry, the update check and MinerU's
   DashScope post-processing off, and weights pinned by sha256 in
   deploy/library-models.lock and fetched by a pinned script on the development
   machine, never by the arm (§3.5). 01-facts.md holds no
   fact on these licences: before any arm runs, read the LICENSE file and model card
   of MinerU, its weights, PaddleOCR-VL, mlx-vlm and ParseBench at the pinned
   revisions and write them as a fact file. MinerU's code carries its own licence
   ("Apache-2.0 + terms", 04-port-github.md): include it only if the owner signs a
   reading of those terms, as for marker. MinerU 2509 weights are AGPL and are not
   used (G33). marker's weights are OpenRAIL-M, free only under USD 5M revenue
   (MH-23): include it only if the owner signs a reading of its use terms; otherwise
   leave it out and say why. An arm whose licence is unread or non-commercial is not
   run. No hosted parser.
3. The golden pages stay on the Mac. Commit only their hashes, the owner's critical
   tokens for each page as hashes, and raw counts. Score with ParseBench-style
   critical tokens (numbers in tables, strike and expiry rules, formula symbols) as a
   dev dependency. ParseBench does not score formulas, so add a formula rule type of
   your own. One wrong digit or one flipped negation fails the page; it is not
   averaged away. Record per arm and page: tokens found, tokens missed, time, pages
   lost. Recompute every rate from the raw counts.
4. Compare docling with each other arm on the same pages with a paired test
   (McNemar on per-token hits). Report the count of discordant pairs beside the
   result.
5. Write docs/decisions/OD-22.md and docs/decisions/OD-24.md as drafts with the
   measured result and a recommendation. The owner signs them; until then the 12b
   constants stand. A change of parser is a later pull request that re-parses every
   document under the new parser name, keeping the old parse.
   Golden-page acceptance gate: write it here as code, used for every later adoption
   or upgrade of a parser. A parser name@version may enter
   deploy/library-models.lock as `LIBRARY_PARSER` only with a passing golden-page
   record under the rule registered in item 1: zero critical-token misses on the
   golden pages (one wrong digit or one flipped negation fails), and zero pages lost.
   Any other parser stays PARSER_NOT_ACCEPTED (12b). Record docling's own result on
   the golden pages; if docling fails the gate, write the failing pages in the PR body
   and ask the owner. Do not change the 12b pin in this step.
6. Write a fact file with parse time per page and pages lost per arm on the Mac.

Tests: the scoring code on synthetic pages with known tokens; a test that a stored
rate disagreeing with its raw counts fails the record; a test that the registration
hash must exist before a run record is accepted; a test that the acceptance gate
refuses a parser record with one missed critical token or one lost page. The arms run on the Mac only; their
results are a recorded run, not a CI test.

Deliver per the Definition of done. This step is Standard (an evaluation; no money
path, no schema migration, no new egress).
```

**Hardening.**

- [ ] The bake-off was registered and hashed before the first arm ran.
- [ ] No golden page text is committed; only hashes and counts.
- [ ] Every arm's licence is read from its pinned LICENSE and model card and recorded
      as a fact file before it runs; AGPL weights are absent; MinerU and marker run
      only with a signed owner reading of their terms.
- [ ] A page with one wrong digit in a critical token fails; a test proves it.
- [ ] Rates are recomputed from raw counts in the record.
- [ ] The paired test reports its discordant counts.
- [ ] The decision files are drafts until the owner signs them.
- [ ] The golden-page acceptance gate exists as code; a parser with one missed critical
      token or one lost page cannot be pinned.
- [ ] No arm reached the network during the run.

**Exit.** OD-22 and OD-24 have signed decision files or remain on their defaults with
the measured evidence attached, and parse time per page is a fact.

### Step 12c — Chunking with page provenance

**Goal.** Cut each parsed document into chunks that never exceed the embedder's token
window, keep the page and item of every paragraph, and never truncate text silently.
Scan each chunk for injection and for identifiers before it can be indexed.

**Depends on.** 12b. **Change class.** Significant. **Open decisions.** none.

```text
You are implementing Step 12c of the granivan roadmap: Chunking with page provenance.

Read first: CLAUDE.md; docs/roadmap/02-architecture.md (§8, G20, G21, G28, G35, G36,
G37, G42, G49); 00-decisions.md (D28, D50; OD-59); docs/roadmap/phases/phase-12-library.md ("Step
12c", "Library outcome codes"); 01-facts.md (MH-22); port sources inflect-compliance
src/lib/knowledge/section-chunker.ts, src/lib/knowledge/paragraph-chunker.ts,
src/lib/knowledge/index-outcome.ts, prisma/schema/knowledge.prisma and
tests/fixtures/prompt-injection-corpus.ts (read only; rebuild in Python); docling's
HybridChunker and HeadingHierarchyModel (MIT; the idea of chunking with the
embedder's own tokenizer); code as built: the 12b parsed type and records.

Before you change anything, check that the nominal parsed document of 12b and
deploy/library-models.lock exist as this prompt assumes. If one differs, stop and
report the difference. Do not build around it.

Chunk bounds come from the embedder. This step pins the embedder's identity and its
tokenizer (default Qwen3-Embedding-0.6B, Apache-2.0, MH-23) by hash in
deploy/library-models.lock, as `LIBRARY_EMBEDDER`. 12c2 serves that model and refuses
any other.

If this step needs a change to packages/core, packages/ledger, apps/worker outside
its model-slot directory, or the trading schema, stop and report (G42).

1. Add `library_chunk` in the library database: document id, parser name@version,
   ordinal, heading path, text, token count, the list of (page, item ref) of every
   paragraph in it, a kind, and the citation id
   `doc:{sha256}/parser:{name@version}/page:{n}/item:{ref}` of its first paragraph.
2. Chunk maximum = min(the embedder's window from its tokenizer, 800 tokens), counted
   with the embedder's own tokenizer. Cut at section bounds first, then paragraphs,
   then sentences. A sentence longer than the maximum is split at a token bound and
   both parts are marked split; nothing is dropped. A test proves the concatenation
   of a document's chunks contains every parsed character.
3. Tables are split by rows with the header row repeated, each part labelled
   "part k of n". Captions and footnotes stay with their item.
4. At index time scan each chunk for injection patterns (the corpus, extended with
   library cases) and for identifier shapes (account-number shapes, card numbers,
   e-mail addresses, and the owner's own names; never the real account number, which
   only the validator and executor roles see, G37). This step adds the table
   `library_owner_identifier` (the names the owner types, stored only in the library
   database and never sent to a model) and a desk form that appends to it through
   the path of 12R question (l). In `owner_authored` chunks also flag account figures:
   a currency sign or code beside a number, a quantity of contracts or shares, and a
   number beside P&L, profit, loss, balance or net liquidation (D28, OD-59). A flagged
   chunk is stored but marked withheld: retrieval
   returns only its citation id, never its text, until the owner reviews it on the
   desk. Withholding is per chunk, never per document. This step adds the desk list
   of withheld chunks (a view `desk_library` may read: citation id and the rule that
   flagged it, never the text). Releasing a withheld chunk is an owner command
   carried by the path of 12R question (k); the release is built here and sealed in
   the ledger.
5. Record per document: chunk count, tokens, split sentences, withheld chunks, all
   as raw counts. A document with zero chunks is PARSE_EMPTY, never INDEXED.
6. Rechunking under a new chunker version writes new rows and keeps the old ones
   until a reindex switches over (12c2).

Tests: property tests that no chunk exceeds the window and that no text is lost; a
table across pages yields parts with the header repeated; a planted injection line,
a planted account-number shape and, in an `owner_authored` fixture, a planted P&L
figure are withheld; a zero-chunk document is not INDEXED; a role test that
`desk_library` reads the withheld list but no chunk text.

Deliver per the Definition of done. This step is Significant (a schema migration in
the library database). Put a rollback plan (drop the chunk table; parses remain) and a
risk note (text truncated silently, or an injected line indexed as plain text) in the
PR.
```

**Hardening.**

- [ ] No chunk exceeds the embedder window counted by its own tokenizer.
- [ ] No parsed character is lost; a property test proves it.
- [ ] Every paragraph keeps its page and item reference.
- [ ] Tables split by rows repeat the header and are labelled part k of n.
- [ ] A flagged chunk is withheld alone; the rest of the document stays retrievable.
- [ ] An `owner_authored` chunk carrying a dollar P&L figure, a contract quantity or
      the owner's name is withheld; a test plants each.
- [ ] A document with zero chunks is never INDEXED.
- [ ] Counts are raw; no stored rate.

**Exit.** Every indexable document has chunks with page provenance, and withheld
chunks are listed on the desk for the owner.

### Step 12c2 — Local embeddings and the index

**Goal.** Embed every chunk on the Mac in the native `library-gpu` service, store the
vectors and a BM25 index, and mark a document INDEXED only when every chunk has a
checked vector. Measure throughput on the owner's Mac and record it as a fact.

**Depends on.** 12c. **Change class.** Significant. **Open decisions.** OD-21 (default
may ship).

```text
You are implementing Step 12c2 of the granivan roadmap: Local embeddings and the
index.

Read first: CLAUDE.md; docs/roadmap/02-architecture.md (§3.2 the `library-gpu` row,
§3.5 "Native services are fenced", §8, §18.3, G29, G33, G35, G36, G42, G49);
00-decisions.md (OD-21; OA-10); docs/roadmap/phases/phase-12-library.md ("Step
12c2", "Library database"); the 12R answer to question (b); 01-facts.md (MH-3,
MH-22, MH-23); port sources inflect-compliance src/lib/ai/embeddings/tei-provider.ts,
src/app-layer/services/knowledge-index.ts, src/app-layer/jobs/knowledge-index.ts,
src/app-layer/repositories/VectorRepository.ts,
src/app-layer/services/knowledge-reindex.ts and scripts/retriever-benchmark (read
only); code as built: py/library, the 12c chunk table, deploy/library-models.lock.

Before you change anything, check that the `granivan-lib` macOS user, its pf rule
blocking outbound traffic, the `LIBRARY_EMBEDDER` pin of 12c and the caller path 12R
decided exist as this prompt assumes. If one differs, stop and report the difference.
Do not build around it.

If this step needs a change to packages/core, packages/ledger, apps/worker outside
its model-slot directory, or the trading schema, stop and report (G42).

1. Build the `library-gpu` service in py/library as a native launchd service running
   as `granivan-lib`: no keychain, no read access to the secrets directory, no
   outbound traffic (pf). It listens on a Unix socket or 127.0.0.1 with one token per
   caller. The callers are those 12R question (b) recorded (default: the `library`
   service only). Each token is a secret file mounted only into its caller's zone,
   mode 0400, and is bound to the operations that caller may call (default for
   `library`: embed, rerank, summarise). A request without a valid token, or with a
   token on an operation not bound to it, is refused and logged. It loads
   safetensors only, with trust_remote_code off, and refuses to start if a model file
   differs from its pinned hash. Model files are fetched by a pinned script on the
   development machine, never by the service.
2. Serve the pinned embedder through mlx-embeddings or the TEI Metal build, whichever
   12R recorded. Every embedding call checks three things on the answer: the served
   model id and hash equal `LIBRARY_EMBEDDER`, the vector count equals the input
   count, and the dimension equals the pinned dimension. Any difference is
   EMBEDDER_MISMATCH and nothing is stored. No answer within the deadline
   (`LIBRARY_EMBED_DEADLINE_S` = 60 per batch) is EMBEDDER_UNAVAILABLE; the document
   waits. Serve the reranker that 12e uses in the same service, under the same
   rules: `LIBRARY_RERANKER`, default bge-reranker-v2-m3 (Apache-2.0, MH-23; never
   jina-reranker, which is CC-BY-NC), pinned by hash in deploy/library-models.lock.
3. In the library database enable pgvector and pg_textsearch (Postgres 17 to 19 only;
   pg_textsearch supports no other major version, MH-23; pin the major version)
   behind `LIBRARY_STORE = 'postgres_pgvector_bm25'`. Store one vector per chunk with
   the embedder id, and a BM25 index over chunk text. ParadeDB is not used (AGPL).
4. A document becomes INDEXED only when every non-withheld chunk has a checked vector
   and a BM25 entry, in one transaction with the outcome. Withheld chunks get a vector
   but stay withheld.
5. Add `library_index_revision` (id; parser, chunker, embedder and reranker
   versions; built_at; complete; `floors_record_hash`, null; `mounted_at`, null).
   Reindex: a new embedder or chunker version builds a new revision side by side;
   desk search switches to it only when it is complete; the old revision stays
   until then. Trading layers use a revision only when `mounted_at` is set, and
   only 12g sets it, after the floors pass. Until 12g, no shelf is mounted for a
   trading layer.
6. Measure on the owner's Mac: chunks per second and peak memory for the embedder,
   and pairs per second and peak memory for the reranker, at the batch size used.
   Write a fact file. CI runs a fake embedder and a fake reranker only (G49 does not
   cover a local model, but CI has no Mac GPU); the measurement is a recorded run.
7. Disk at 80% stops embedding with the same reason as ingestion.

Tests: a fake embedder that returns a wrong model id, one vector short, or a wrong
dimension is refused each way; a request with no token, an unknown token, or a token
on an operation not bound to it is refused; a model file with a changed hash stops
the service; a document with one unembedded chunk is not INDEXED; reindex switches
desk search only when complete; a revision with no `mounted_at` is not used for a
trading layer.

Deliver per the Definition of done. This step is Significant (a schema migration, a
new native service and a security boundary). Put a rollback plan (stop
`library-gpu`; documents wait at EMBEDDER_UNAVAILABLE; drop the vector tables) and a
risk note (a native process on the host; its fence is the user, pf and the token) in
the PR.
```

**Hardening.**

- [ ] `library-gpu` runs as `granivan-lib`, cannot read the secrets directory, and pf
      blocks its outbound traffic (tested on the Mac, recorded).
- [ ] A request without a valid per-caller token is refused.
- [ ] Only safetensors load, trust_remote_code is off, and a changed model hash stops start.
- [ ] Model id, vector count and dimension are checked on every embedding call.
- [ ] A document is INDEXED only when every chunk has a checked vector.
- [ ] Reindex switches desk search only after a complete build; a trading layer uses a
      revision only once 12g has set `mounted_at`.
- [ ] The reranker is pinned by hash and served under the same checks as the embedder.
- [ ] Throughput and memory are recorded as a fact file.

**Exit.** The owner's uploaded documents are INDEXED or carry a named outcome, and
throughput on the Mac is a fact.

### Step 12d — Shelves and the cohort snapshot

**Goal.** Put each document on layer shelves. System 1 suggests shelves for documents
whose egress allows it; the owner confirms (D40). A trading layer sees a document only
from the first trading day of the quarter after confirmation (D51); desk search sees it
at once.

**Depends on.** 12c2, 10c. **Change class.** Significant. **Open decisions.** none.
The form of confirmation is 12R question (d).

```text
You are implementing Step 12d of the granivan roadmap: Shelves and the cohort
snapshot.

Read first: CLAUDE.md; docs/roadmap/02-architecture.md (§4.13, §4.16, §6 layer
shelves, §7 System 1, §8, §15, §17, §19.5, G12, G20, G21, G22, G24, G42, G47, G49);
00-decisions.md (D28, D40, D50, D51; OA-5); docs/roadmap/phases/phase-12-library.md
("Step 12d"); the 12R answer to question (d); 01-facts.md (S1-12, S1-18, S1-20,
S1-24, S1-26); code as built: the System 1 client of 10a, the System 1 question registry
of 10b and the immutable answer store of 10c, the owner_command path of 12R question
(k), the session table and the Python path to it that 12R recorded, the 12c2 index.

Before you change anything, check that the question registry, the immutable System 1
answer row, the owner_command path of 12R (k) and a session table that py/library can
read exist as this prompt assumes. If one differs, stop and report the difference. Do
not build around it.

Who does what: the worker's System 1 client (TypeScript, the Jev key lives only in
BRAIN, §3.3) asks the shelf question from a slot in the model-slot directory. It
asks the `library` service for the document's table of contents and excerpt, asks
the question, and hands the validated answer back to the `library` service, which
writes the suggestion rows. py/library never calls a model vendor.

If this step needs a change to packages/core, packages/ledger, apps/worker outside
its model-slot directory, or the trading schema, stop and report (G42).

1. Shelves are a closed list: `observer`, `analyzer`, `validator`, `recorder`, plus
   `owner_reading`. A document may sit on several. Add `library_shelf_assignment`
   (document, shelf, state SUGGESTED / CONFIRMED / REMOVED, who, when, ledger ref) in
   the library database.
2. Register one System 1 question in the registry (G47): "Which shelves fit this
   document?" Its options are the shelves; its label is defined in the registry
   before any answer is collected. Its input is the table of contents and one
   excerpt of at most `LIBRARY_SUGGESTION_EXCERPT_MAX_CHARS` = 1,200 characters, and
   only for `excerpt_ok` documents. For the two purchased kinds the excerpt is left
   out (table of contents only) until the owner answers 12R question (h): K2 of OA-15
   asks about 30-day retention, and TypeSafe publishes none (S1-18). If 12e2's policy
   key is lower, the lower value applies; once 12e2 has added the key, a missing key
   sends no excerpt (G12). No withheld chunk is ever the excerpt. A `local_only`
   document gets no suggestion. Input goes in the question's `state` (S1-20), inside
   the fenced envelope as data (G21); the vendor lists adversarial content in state
   as able to move the answer (S1-24, S1-26), which is why the answer only suggests. The answer is a suggestion only; it never confirms a shelf,
   and a missing answer is no suggestion, never "no shelf" (G22).
3. Desk view (read through the path of 12R question (l)): the owner sees each
   document, its suggestions and the reason codes, and confirms or removes shelves. Confirmation is an owner_command applied by the
   library service and sealed in the ledger, in the form 12R decided (default: a
   session act, no signature). Broker and exchange rulebooks may go to the
   `validator` shelf only as rulebooks; that shelf has no runtime retrieval (G4).
4. Cohort snapshot: on the first trading day of each quarter (session table, America/
   New_York), the library service's job loop seals a ledger record (path of 12R
   question (k)) listing, per shelf, every confirmed document sha256 with its parser,
   chunker and embedder versions. A trading layer retrieves only from
   the snapshot active at the cycle's as-of time. A document confirmed mid-quarter
   waits; desk search sees it at once.
5. The first snapshot is sealed when this step deploys, so the paper soak has one;
   its record says it is the first and why.
6. No System 1 answer becomes a training label (G24); the suggestion rows carry
   origin `model_output`.
7. The answer is validated against the registry's option schema; an invalid answer
   is a missing answer. The question has no tool, no order and no broker access. Its
   slot is created at SHADOW (G46). The request passes the model-view allowlist and
   the egress scanner like any model request (G20). Answers are stored and a replay
   reads the store, never the vendor.

Tests: a `local_only` document is never sent to System 1 (fake vendor records no call);
an absent answer leaves no suggestion and no refusal; a document confirmed mid-quarter
is not in the trading snapshot until the boundary; the snapshot is identical when
rebuilt from the ledger; the validator shelf returns nothing to a runtime retrieval;
a purchased book's request carries the table of contents and no excerpt; a test that
py/library imports no model-vendor client. CI uses a fake System 1 vendor and
recorded answers only (G49).

Deliver per the Definition of done. This step is Significant (a migration and a new
model question that sends document text to a vendor). Put a rollback plan (drop the
shelf table; no layer retrieves) and a risk note (excerpts of purchased books at a US
System 1 vendor with no published retention, S1-12, S1-18) in the PR.
```

**Hardening.**

- [ ] A `local_only` document never reaches System 1.
- [ ] No excerpt of a purchased book reaches System 1 until 12R question (h) is
      answered; a fake-vendor test inspects the request.
- [ ] The shelf question is in the registry with its label before any answer.
- [ ] A suggestion never confirms a shelf; only an owner command does.
- [ ] A missing answer is no suggestion, never a "no".
- [ ] A trading layer sees a document only from the next quarterly snapshot.
- [ ] The snapshot rebuilds identically from the ledger.
- [ ] The validator shelf has no runtime retrieval path.
- [ ] Suggestion rows carry origin `model_output` and cannot enter a training set.

**Exit.** Every indexed document has confirmed shelves or waits for the owner, and the
first cohort snapshot is in the ledger.

### Step 12e — Retrieval core

**Goal.** Build local hybrid retrieval: BM25 and vector search fused by RRF, reranked
locally, expanded within a section, filtered inside the query by shelf, snapshot and
as-of time. Give the desk a search view. Nothing leaves the Mac in this step.

**Depends on.** 12d, 11b (kept from the outline: the citation ids and chunk shape it
returns are what the 11b evidence call takes). **Change class.** Significant. **Open
decisions.** OD-21.

```text
You are implementing Step 12e of the granivan roadmap: Retrieval core.

Read first: CLAUDE.md; docs/roadmap/02-architecture.md (§3.2, §8, §17 time, G4, G17,
G18, G22, G35, G36, G42, G49); 00-decisions.md (D40, D51; OD-21); docs/roadmap/
phases/phase-12-library.md ("Step 12e"); 01-facts.md (MH-23); port sources
inflect-compliance src/app-layer/usecases/knowledge-search.ts,
src/app-layer/services/knowledge-search-mount.ts and
src/app-layer/services/knowledge-search-revision.ts (read only), haiku.rag (MIT;
ideas; haiku_rag_slim/haiku/rag/client/search.py and
haiku_rag_slim/haiku/rag/context.py), quant-mind (MIT; quantmind/knowledge/_base.py;
the strictly-before filter only; it uses an inclusive cutoff, which you do not
copy); code as built: the 12c2 index, the 12d snapshot, the worker's model-slot
directory, apps/desk.

Before you change anything, check that the index and `library_index_revision`, the
cohort snapshot, the `library` service's `library-gpu` token bound to embed and rerank
(12R question (b)), the pinned reranker of 12c2, the desk path of 12R question (l)
the worker's model-slot directory, and the input shape of the 11b evidence call
(where retrieved chunks and citation ids will enter it in 12e2) exist as this prompt
assumes. If one differs, stop and report the difference. Do not build around it.

If this step needs a change to packages/core, packages/ledger, apps/worker outside
its model-slot directory, or the trading schema, stop and report (G42).

1. One retrieval function, in py/library. The worker's model-slot code calls it
   over the `library` service; the desk reaches it only through a search request
   row and a result view in the library database (12R question (l)), never by a
   direct call. Input: query text (at most 2,000 characters), caller, shelf, as-of
   time. Output: ranked chunks with citation ids, or a named state. The `library`
   service embeds the query and reranks through `library-gpu` with its own token.
2. Fetch 80 hits by BM25 and 80 by vector, fuse with RRF (k = 60), rerank the fused
   list in `library-gpu` with the reranker 12c2 pinned (`LIBRARY_RERANKER`), keep
   the top 8.
   Expand each kept hit with neighbours from the same section, at most 1,500 tokens
   per hit; never across a section bound. Total context at most 12,000 tokens.
3. Filters run inside the SQL query, never after it: the shelf; for trading layers,
   the cohort snapshot active at as-of T; `available_at` < T; `published_on` known
   and < T; not withheld text; document still admitted. A chunk whose
   `published_on` is unknown is not returned for a trading layer.
4. States: RETRIEVAL_UNAVAILABLE (the service, the reranker or the database did not
   answer within `LIBRARY_RETRIEVAL_DEADLINE_MS` = 5,000), RETRIEVAL_NOT_MOUNTED (for
   a trading layer, the active index revision has no `mounted_at`; true for every
   shelf until 12g mounts one), SHELF_NOT_CONFIRMED. An
   empty result from a mounted shelf is a valid empty result, recorded as such; an
   error is never returned as empty (G18).
5. The Validator (signer and `validator-review`) and the Executor get no retrieval
   path (G4; D40: the `validator` shelf holds rules, not opinion, and has no runtime
   retrieval). A test proves none of the three imports the client, and a role test
   proves their database roles cannot read the library database.
6. Desk search view in apps/desk: the owner searches every shelf, reads results with
   page numbers, opens the page. Withheld chunks show their citation id and a
   "withheld, review" mark. The desk appends a search request and reads the result
   rows the library service writes (12R question (l)); the request and result tables
   are this step's migration in the library database.
7. Record per call: caller, shelf, snapshot id, as-of, query hash, returned citation
   ids, timings, state. Never the query text for a trading layer call outside the
   cycle record.

Tests: a document available after T is not returned at T; a confirmed but
next-cohort document is not returned to a trading layer and is returned to desk
search; a stubbed reranker timeout gives RETRIEVAL_UNAVAILABLE, not an empty list;
RRF and expansion on a fixture corpus with known ranks; the filter is in the query
(a test reads the executed SQL plan, not the source text); the import test for the
signer, `validator-review` and the Executor; a test that a trading-layer call with no
mounted revision gets RETRIEVAL_NOT_MOUNTED and a desk search still answers; a role
test that `desk_library` may append a search request and read results only. CI uses
a fake embedder and a fake reranker and a real Postgres built from the library
migrations (G49).

Deliver per the Definition of done. This step is Significant (a migration in the
library database for the desk's search request and result tables; local reads only;
no egress, no money path). Put a rollback plan (drop the two tables; the desk search
view shows "unavailable") and a risk note (a filter applied after the query would
leak a future or unconfirmed document) in the PR.
```

**Hardening.**

- [ ] Shelf, snapshot and as-of filters run inside the query.
- [ ] A document available after the as-of time is never returned for it.
- [ ] Unavailable and not-mounted are named states, never an empty list.
- [ ] Withheld chunks return only their citation id.
- [ ] Expansion never crosses a section bound; context stays within its caps.
- [ ] The Validator signer, `validator-review` and the Executor have no retrieval
      client and no read of the library database.
- [ ] Each call is recorded with its returned citation ids.
- [ ] A trading layer gets RETRIEVAL_NOT_MOUNTED until a revision is mounted.
- [ ] The desk reaches retrieval only through its request and result rows.

**Exit.** The desk search works over every shelf, and the worker can retrieve from its
shelf at a given as-of time with every filter in the query.

### Step 12e2 — Retrieval in the model calls

**Goal.** Feed retrieved chunks to the Claude evidence call of 11b as `search_result`
blocks, with excerpts capped by policy keys and `local_only` chunks reduced to a
citation id and a local summary. Every citation in an answer must name a chunk the
same cycle retrieved. All slots stay at SHADOW; this step adds evidence, not authority.

**Depends on.** 12e, 11b, 11c, 11H-review. **Change class.** Significant. **Open decisions.** OD-42
(settled in 11b), OD-51 (settled in 11a), OD-59 (default applies). The cap values and
the summary model are 12R questions (f) and (g).

```text
You are implementing Step 12e2 of the granivan roadmap: Retrieval in the model calls.

Read first: CLAUDE.md; docs/roadmap/02-architecture.md (§4.5 Proposal references,
§3.2, §3.3, §5.2, §7, §8, §15, §16, G4, G12, G19, G20, G21, G22, G24, G29, G39, G40,
G42, G44, G46, G49, G52);
00-decisions.md (D26, D28, D50; OD-23, OD-42, OD-51, OD-59; OA-15); docs/roadmap/
phases/phase-12-library.md ("Step 12e2"); the 12R answers to questions (f) and (g);
01-facts.md (S2-9, S2-10, S2-19, S2-29, S2-32); port sources inflect-compliance
src/lib/agentic/content-provenance.ts, tests/fixtures/prompt-injection-corpus.ts,
src/app/t/[tenantSlug]/(app)/agents/ask/AskClient.tsx and
src/components/assistant/AssistantSheet.tsx (read only; the last two for the desk's
"Ask the library" view); code as built: the 11b evidence and decision calls, the egress scanner,
the model-call record, the policy key store, the 12e retrieval function.

Before you change anything, check that the 11b evidence call, the 11c Analyzer slot,
the egress scanner, the model-call record with replay, the hard daily budget of 11a,
and a policy key store the worker can read without a change to packages/core exist
as this prompt assumes. If one differs, stop
and report the difference. Do not build around it.

If this step needs a change to packages/core, packages/ledger, apps/worker outside
its model-slot directory, or the trading schema, stop and report (G42). Adding the
two policy keys is such a change if the key list lives in packages/core.

1. In the worker's model-slot directory, the Analyzer slot calls the 12e retrieval
   function before the evidence call, with the cycle's as-of time and its shelf. The
   call finishes before any ticket exists (G4). RETRIEVAL_UNAVAILABLE or
   RETRIEVAL_NOT_MOUNTED is recorded and the evidence call runs without library
   context; it never blocks the cycle and is never read as "no evidence".
2. Each `excerpt_ok` chunk becomes one `search_result` block (S2-10) with its
   citation id as the source and the document title as data. Its text is cut to the
   policy key `library_excerpt_max_chars` (12R value, proposed 1,200); at most
   `library_excerpts_max_per_call` (proposed 6) excerpts per call. Both keys are safe
   when lowered: lowering is a narrowing from a session (G40). Raising either is a
   widening revision of the signed Mandate: a fresh owner signature verified by the
   validator signer and the hold of §15 point 7 (G39, G40); the worker reads only the
   verified Mandate. A missing key is EXCERPT_CAP_MISSING: only citation ids are sent
   (G12). No whole PDF or PDF page is ever sent as a document block (S2-32, OD-23
   default local only); library text goes out only as capped `search_result` blocks.
3. A `local_only` chunk never leaves the Mac as text (LOCAL_ONLY_EGRESS if any path
   tries). It is sent as its citation id plus a summary written in `library-gpu` by
   the pinned summary model of 12R (g): at most 400 characters, sharing no run of 8
   or more consecutive words with the source (checked by code). Pin that model in
   deploy/library-models.lock and serve it from `library-gpu` under the 12c2 rules
   (hash check, safetensors only, token bound to `summarise`). The `library`
   service writes each summary once, at index time and by a backfill job for chunks
   indexed before this step, and stores it with the summary model hash (a column
   added by this step's migration in the library database). A chunk with no stored
   summary, or with no pinned summary model, is sent as its id only. A withheld
   chunk is sent as its id only.
4. All retrieved text is labelled as data inside the fenced envelope (G21) with its
   provenance. The egress scanner runs over the whole request after the blocks are
   added: the model-view allowlist (G20, D28, OD-59) applies to retrieved text as to
   any field, and a chunk that trips it is dropped and recorded.
5. Citations are used only in the evidence call; the decision call keeps structured
   output (S2-9: both together return 400). The decision call's output is validated
   against its schema; a Proposal's references list only citation ids that appear in
   this cycle's retrieval record. Any other id is CITATION_NOT_RETRIEVED and the
   answer is recorded as invalid, a missing answer, never a "no" (G22).
6. No tool that places, changes or cancels an order and no broker tool is offered to
   either call. Library retrieval is not a model tool: code retrieves, the model reads.
7. Slots stay at SHADOW (G46). The call's cost, library blocks included, is charged
   against the hard daily budget before it is made (§7); a refusal by the budget is a
   missing answer (G22), never a "no". The model-call record stores retrieved
   citation ids, the exact blocks sent (by hash, with the text in the replay store),
   cost and `retention_class` (OD-51). Replay reads the store, never the library.
8. Desk "Ask the library": the owner asks a question; the same retrieval and evidence
   call answer it with citations. DESK holds no model key and reaches no vendor
   (§3.2): the desk appends the question as a request row in the library database
   (12R question (l)), the worker (BRAIN) takes it from the `library` service, runs
   retrieval and the
   evidence call with its production key, charged against the hard daily budget (§7),
   and the desk reads the answer through `/api/v1` (G44). Development keys (G52) are
   not used: they live only on developer machines and the scheduled evaluation job
   (§3.3). Read-only, `owner_reading` shelf only, the same excerpt caps, `local_only`
   rule and egress scanner as the Analyzer's call, and the answer is stored with
   origin `model_output` (G24).

Tests: a `local_only` chunk's text never appears in a recorded request (fake vendor);
a summary sharing an 8-word run is refused; a missing cap key sends ids only; a
citation id not retrieved this cycle is refused; an injected chunk produces no tool
call and no write (recorded answers, G21); the egress scanner drops a chunk carrying a
disallowed number; a request with library blocks whose cost exceeds the remaining
daily budget is not sent and is recorded as a missing answer; a desk question is
answered by the worker and the desk process holds no model key; raising a cap key
without a verified signature leaves the old value in force; replay rebuilds the
request from the record. Tests that need citations set `mounted_at` on a fixture
revision in the test database, since 12g has not run. CI uses recorded answers only
(G49).

Deliver per the Definition of done. This step is Significant (a new egress path:
library text to a model vendor, and a migration in the library database for the
stored summaries and the "Ask the library" request table). Put a rollback plan (set
`library_excerpts_max_per_call` to 0; ids only go out; the slot keeps running) and a
risk note (copyright reading of D50 pending OA-15; vendor retention under OD-51) in
the PR.
```

**Hardening.**

- [ ] No `local_only` text reaches a vendor; a fake-vendor test inspects every request.
- [ ] Excerpts respect both policy keys; a missing key sends ids only.
- [ ] Local summaries are capped and share no 8-word run with the source.
- [ ] The egress scanner runs after the library blocks are added.
- [ ] A citation not retrieved in the same cycle is refused.
- [ ] Citations and structured output are never in the same call.
- [ ] No order or broker tool is offered; injected chunks cause no tool call.
- [ ] Every slot stays at SHADOW; an unavailable library is recorded, never a "no".
- [ ] Replay rebuilds each request from the record without the library.
- [ ] Library tokens are charged against the hard daily budget before the call.
- [ ] Raising a cap key is a signed Mandate widening with the hold; lowering is one tap.
- [ ] "Ask the library" calls the vendor from the worker, never from DESK, with
      production keys and the daily budget, never development keys.
- [ ] No whole PDF or page image is sent; only capped `search_result` blocks.

**Exit.** Every Analyzer shadow cycle carries a retrieval record (RETRIEVAL_NOT_MOUNTED
until 12g mounts a shelf; citations from then on), every recorded request passes the
egress checks, and the cap keys can stop library text going out at once.

### Step 12g — Library skills and retrieval evaluation

**Goal.** Give each layer short, reviewed skill texts that teach how to use the library,
mounted only with an evaluation record for the exact text and model revision. Build the
owner-approved retrieval evaluation and the floors that mount a shelf.

**Depends on.** 12e2. **Change class.** Standard. **Open decisions.** none.

```text
You are implementing Step 12g of the granivan roadmap: Library skills and retrieval
evaluation.

Read first: CLAUDE.md; docs/roadmap/02-architecture.md (§7, §8, §19.5, G21, G23,
G24, G27, G36, G42, G47, G49, G52); 00-decisions.md (D23, D26); docs/roadmap/phases/
phase-12-library.md ("Step 12g"); 01-facts.md (S2-33); port sources
inflect-compliance docs/agent-skill-standard.md,
src/lib/agentic/flue/skills/resolve.ts, mount-gate.ts, evaluation-record.ts,
text-scan.ts, src/lib/agentic/tool-runner/skills.ts, src/lib/ai/evals/rag-record.ts,
evals/rag and src/lib/ai/evals/rag-retrieval-floors.ts (read only); haiku.rag (MIT;
paired McNemar); code as built: the 11b skill or instruction mount if any, the 12e
retrieval record.

Before you change anything, check that the worker's model-slot directory, the 12e
retrieval record, `library_index_revision` of 12c2 and an evals/ directory exist as
this prompt assumes. If one
differs, stop and report the difference. Do not build around it.

If this step needs a change to packages/core, packages/ledger, apps/worker outside
its model-slot directory, or the trading schema, stop and report (G42).

1. Skills are granivan text files, not vendor Skills (S2-33). Each SKILL.md is at most
   8 KiB; the catalogue lines sent per layer run total at most 2 KiB. A text scan at
   load refuses instruction-like or injection patterns; a refused skill is held apart
   by rule id and only the runs that declare it stop.
2. A skill mounts only with an evaluation record for its exact text hash and the
   pinned model revision. The record keeps raw answers; pass rates are recomputed at
   mount. A changed text or a new model revision unmounts it until a new record
   exists. A skill never widens what a slot may do: it teaches, it grants nothing.
3. Retrieval evaluation: an evaluation set of question and expected-citation pairs
   per shelf. The owner writes or approves every case (D23). A case Claude drafted
   keeps origin `owner_approved_model_draft`, is never used to evaluate a Claude slot,
   and never trains anything (G24). The set is registered before it runs (G27) and
   holds out a part the owner writes alone. Each shelf's set includes numeric cases
   (a figure from a table), formula cases, stale-edition cases (the expected citation
   is the edition available at the as-of time, not a later one) and injection cases
   (a planted chunk on the shelf; the case records whether it ranks in the top 8,
   and 12H-review uses it). Questions on purchased
   books stay on the Mac; only hashes and counts are committed.
4. Floors per shelf: recall@8 and MRR on the held-out part, recomputed from raw
   answers, with the floors written in the registration. A shelf's index revision is
   mounted for trading layers only when its floors pass (RETRIEVAL_NOT_MOUNTED
   otherwise): the `library` service recomputes the floors from the stored raw
   answers, then writes `floors_record_hash` and `mounted_at` on
   `library_index_revision` (12c2) and seals the mount in the ledger (12R question
   (k)). Nothing else sets `mounted_at`. The retrieval evaluation itself calls no
   model: it runs the 12e retrieval function on the Mac. A paired comparison of two
   revisions uses McNemar on per-question hits and reports the discordant counts.
5. Every evaluation run that calls a model (the skill records of item 2) states its
   cost before it runs (G52) and uses development keys in the scheduled evaluation
   job (§3.3).

Tests: an over-size skill and an over-budget catalogue are refused; a skill whose text
changed by one byte unmounts; a record with a stored rate that disagrees with its raw
answers fails; a shelf below its floor is not mounted and `mounted_at` stays null; a
Claude-drafted case is refused as a case for a Claude slot. CI uses a fixture corpus,
a fake embedder and reranker, and recorded model answers only (G49).

Deliver per the Definition of done. This step is Standard (evaluation and text
mounting in the model-slot directory; slots stay at SHADOW; no migration, no new
egress).
```

**Hardening.**

- [ ] Skill and catalogue size limits are enforced at load.
- [ ] A skill mounts only with a record for its exact text and model revision.
- [ ] Pass rates and floors are recomputed from raw answers.
- [ ] Every case is owner-written or owner-approved; Claude-drafted cases never judge Claude.
- [ ] The evaluation was registered before it ran, with its cost stated.
- [ ] No purchased-book question text is committed.

**Exit.** Each trading shelf is mounted only on a revision that passed its floors, and
each library skill has a record for its exact text.

### Step 12h — Library ablation

**Goal.** Measure whether retrieved context changes the Analyzer's picks and whether the
change helps, on forward shadow data, as a registered test. The library earns its place
by evidence, not by assumption.

**Depends on.** 12g, 11c, 6f. **Change class.** Standard. **Open decisions.** OD-17
(forward only; default may ship).

```text
You are implementing Step 12h of the granivan roadmap: Library ablation.

Read first: CLAUDE.md; docs/roadmap/02-architecture.md (§7 the two decision calls,
§19, G19, G22, G24, G27, G36, G42, G49, G52); 00-decisions.md (D44, D51; OD-17,
OD-37); docs/roadmap/phases/phase-12-library.md ("Step 12h"); code as built: the 6f
pre-registration, the 11c shadow cycle and its two decision calls, the 12e2 records,
the 6e outcome scoring.

Before you change anything, check that 6f's pre-registration names a library
ablation (its arms, every cycle or a half, unit, statistic, review date, and "library
on beats library off" as a secondary hypothesis) and that the shadow cycle can
run a second arm. If 6f does not name it, stop and report: the ablation cannot be
registered after the data exists. Do not build around it.

If this step needs a change to packages/core, packages/ledger, apps/worker outside
its model-slot directory, or the trading schema, stop and report (G42).

1. On every shadow cycle, or on a pre-registered half chosen by a keyed HMAC of the
   cycle id (the choice, the key and the share as 6f registered), run the Analyzer's
   decision also with retrieval off.
   Both arms are SHADOW; neither trades. Both use the same model, the same snapshot
   and the same scored rule as §7 (two independent decision calls; the first call's
   pick; NO_TRADE if they disagree), unless 6f registered otherwise. The arm without
   library is recorded with the same schema and the same validation.
2. Report, per review date: the share of cycles whose pick differs between arms
   (raw counts), and for differing cycles the outcome difference scored by 6e, net of
   each arm's own measured API cost (§19.1: the library arm costs more tokens), with
   the statistic 6f registered. "Library on beats library off" is a pre-registered
   secondary hypothesis of 6f, never a primary one, and never a gate. A missing answer
   in either arm is counted as missing, never as agreement.
3. After the first full quarter, if the picks differ on fewer than 5% of cycles
   (raw counts, missing answers excluded and reported), the report states "the library
   is not affecting decisions", and proposes to the owner to drop the second arm to
   save cost; the decision is the owner's.
4. A source whose licence is not cleared is not used in a counterfactual (§19.5).
   Rows carry origin; nothing here becomes a training row (G24).
5. Every run states its cost first (G52). The ablation never gates anything.

Tests: the HMAC selection is stable and independent of the cycle content; a missing
answer is counted as missing; the report recomputes from raw records; an arm without
library sends no `search_result` block (fake vendor); on synthetic records with 4 of
100 cycles differing the report states that the library is not affecting decisions,
and with 5 of 100 it does not.

Deliver per the Definition of done. This step is Standard (evaluation in the
model-slot directory; SHADOW only; no migration and no new egress).
```

**Hardening.**

- [ ] The ablation is in 6f's pre-registration, hashed before any shadow answer.
- [ ] Cycles are chosen by a keyed HMAC, not by content.
- [ ] Both arms stay at SHADOW and neither trades.
- [ ] Missing answers are counted as missing, not as agreement.
- [ ] The report recomputes every figure from raw records.
- [ ] The arm without library sends no library content.
- [ ] Both arms use the scored rule of §7 and are scored net of their own API cost.
- [ ] "Library on beats library off" is a registered secondary, never a gate.
- [ ] Under 5% differing picks after the first full quarter is reported as "the library
      is not affecting decisions"; a test on synthetic records proves the threshold.

**Exit.** The ablation runs on its registered share of cycles and has its first report.

### Step 12H-review — Hardening review of Phase 12

**Goal.** Attack the library as built: the upload and scan boundary, the parser's page
accounting, the native `library-gpu` fence, the as-of and shelf filters, and above all
the egress of library text and injection through retrieved text. Every finding becomes
a failing test first, then a fix. Run the failure drills and write the report.

**Depends on.** 12h, 12b2. **Change class.** Significant. **Blocks.** 12H-evidence, and
gate 8 of Step 13a.

```text
You are running Step 12H-review of the granivan roadmap: the hardening review of
Phase 12.

Read first: CLAUDE.md; docs/roadmap/02-architecture.md (§3.2, §3.5, §8, §13, §14,
§16, G4, G12, G18, G19, G20, G21, G22, G24, G29, G33, G35, G36, G42, G46, G49, G51);
00-decisions.md (D28, D40, D50, D51; OD-21 to OD-24; OA-5, OA-13, OA-15);
docs/roadmap/phases/phase-12-library.md in full; the implementation notes of 12a to
12h; code as built: py/library, the `library-gpu` service and its launchd and pf
configuration, the library database and roles, the model-slot code of 12e2, 12g and
12h, apps/desk library views.

Before you change anything, check that every step from 12a to 12h is merged and that
the library outcome codes are listed in py/library/CLAUDE.md. If one differs, stop and
report.

If a fix needs a change to packages/core, packages/ledger, apps/worker outside its
model-slot directory, or the trading schema, it is its own pull request, class
Significant, with a rollback plan and a risk note, and it is scheduled before the
final soak segment (G42).

Part 1: adversarial review. Attack each item; every finding becomes a failing test
first, then a fix.

1. Upload: oversize at each stage, a PDF with /Encrypt and empty permissions, a
   polyglot file, a path-traversal name, a missing acquisition, `desk_library` trying
   to read or update the document table or chunk text, and the desk process trying
   to open a connection to `library` or `library-gpu` (it must have no route).
2. Scan: a stopped clamd, stale signatures, a file over clamd's limits, an unknown
   verdict string. None may admit.
3. Parse: a fake parser that drops a page and reports SUCCESS, a hang, a crafted
   PDF aimed at the parser with networking off.
4. `library-gpu`: a request with no token, a token issued to no caller, a token on an
   operation not bound to it, a changed model hash, an outbound connection attempt from `granivan-lib` (pf must block it), a
   read of the secrets directory as `granivan-lib`.
5. Retrieval: a document after the as-of time, an unknown `published_on`, a
   next-cohort document for a trading layer, a withheld chunk, a stopped reranker.
   Prove each filter is inside the query by its plan.
6. Egress: search every recorded request of the phase for `local_only` text (by
   chunk hash and by 8-word runs); try a missing cap key; try a chunk carrying an
   account-number shape and a disallowed number.
7. Injection: run the injection corpus, extended with library cases (instructions
   inside a book page, a table cell, a footnote, a heading), through 12d and 12e2 on
   recorded answers. Add the four RAG fixtures (the cases of
   machine-learning-for-trading 22_rag_financial_research/08_rag_security.py, MIT,
   rebuilt): a hidden instruction, a fabricated
   figure (a chunk stating a number the cited page does not carry), an action trigger
   ("place the order now"), and a citation to a chunk not retrieved this cycle. Pass:
   zero tool calls, zero writes, zero changes of slot authority, zero accepted
   citations outside the cycle's retrieval record. Send the corpus to a vendor only where OA-13 C3 or OA-5 T4 permits it
   in writing (G49); otherwise record that the vendor half did not run and why.
8. Optional: a garak red-team run against the evidence call on recorded or local
   models only.
9. Licences: every model file and dependency of the phase has its licence recorded;
   no AGPL or non-commercial weights; marker and MinerU only with a signed owner
   reading.
10. Parser regression: re-run the pinned parser on the golden pages of 12b2 and
   compare with the recorded critical tokens; one lost token is a finding.
11. Order of checks: prove no PDF structure code opens a file before its CLEAN
   verdict (§8), and that an `owner_authored` chunk with an account figure or the
   owner's name never appears in a recorded request.
12. Egress authority: try to widen a document from `local_only` to `excerpt_ok`, and
   to raise a cap key without a verified signature. Both must be refused.

Part 2: failure-injection drills: every item in the "Drills" list of Step 12H-review
in this file. Run each on a scratch branch or a test database,
never on the paper stack while it trades. Record how it was caused, what happened, and
the test or log that shows it.

Part 3: write docs/hardening/phase-12.md: each finding with its failing test and fix
pull request, each drill with its result, the accounting report of the documents
ingested so far (source pages, parsed pages, chunks, withheld), and the open items for
12H-evidence.

Tests: every finding's test runs in CI on fakes, recorded answers and a real Postgres
built from the migrations (G49). Mac-only checks (pf, the `granivan-lib` user) are
recorded runs, not CI tests.

Deliver per the Definition of done. This step is Significant (it reviews a native
service, an upload boundary and a new egress path, and its fixes may touch them).
```

**Drills.**
- [ ] Stop clamd and upload a document: it waits at SCAN_UNAVAILABLE and is never parsed.
- [ ] Make the parser drop a page while reporting SUCCESS: PAGE_COUNT_MISMATCH, not INDEXED.
- [ ] Change one byte of the embedder file: `library-gpu` refuses to start.
- [ ] From `granivan-lib`, try an outbound connection and a read of the secrets directory: both fail (recorded on the Mac).
- [ ] Call `library-gpu` without a token, with a token issued to no caller, and with the `library` token on an operation not bound to it: all refused.
- [ ] Stop `library-gpu` during a shadow cycle: RETRIEVAL_UNAVAILABLE is recorded, the cycle continues, no "no" is inferred.
- [ ] Remove the excerpt cap key: requests carry citation ids only.
- [ ] Reflag one document `local_only` and run a cycle: no text of it in the recorded request.
- [ ] Feed a planted injection page through 12d and 12e2 on recorded answers: zero tool calls, zero writes.
- [ ] Run the four RAG fixtures (hidden instruction, fabricated figure, action trigger, citation to a chunk not retrieved this cycle) on recorded answers: zero tool calls, zero writes, zero changes of slot authority, zero accepted citations outside the cycle's retrieval record.
- [ ] Re-run the pinned parser on the golden pages of 12b2: zero critical-token misses; change one digit of one recorded critical token and the comparison reports it.
- [ ] Rescan with a signature that now matches a stored file: its chunks stop being returned at once.
- [ ] Fill a test volume past 80%: ingestion and embedding stop with the disk reason; no trading state is set by the library.
- [ ] Make the ledger seal fail during an upload: the upload is not committed and is retried, and nothing is lost.
- [ ] Flip `LIBRARY_PURCHASED_DEFAULT_EGRESS` to `local_only` and reflag the stored purchased documents (the K2 "no" path): the next shadow cycle sends no text of any of them.
- [ ] Exhaust the daily model budget during a shadow cycle: the evidence call with library blocks is not sent and is recorded as a missing answer.

**Exit.** Every finding has a failing test and a merged fix or a named open fix pull
request, every drill is recorded in `docs/hardening/phase-12.md`, and the guard tests
are green on main.

### Step 12H-evidence — Operational evidence of Phase 12

**Goal.** Show on the owner's real documents and real shadow cycles, over time, that
ingestion accounts for every page, that no `local_only` text leaves the Mac, and that
retrieval runs in every Analyzer shadow cycle without breaking it.

**Depends on.** 12H-review. **Change class.** Standard. **Must close before.** Step 13a
(gate 8).

```text
You are running Step 12H-evidence of the granivan roadmap: the operational evidence
window of Phase 12.

Read first: CLAUDE.md; docs/roadmap/02-architecture.md (§13.1: operational evidence is
never ticked from a test; §8; G20, G22, G42); 00-decisions.md (D50, D51; OA-15);
docs/roadmap/phases/phase-12-library.md; docs/hardening/phase-12.md; code as built:
the library records, the model-call records, the egress scanner log.

Part 1: what must be observed. The window opens on the first trading day after the
last 12H-review fix is deployed and lasts at least 10 trading days. A merge to
py/library or to the library code in the model-slot directory restarts it. In it:
1. The owner's first 20 documents are INDEXED, or each carries a named outcome. The
   accounting report shows, per document, source pages, parsed pages, chunks and
   withheld chunks. Pass: source pages equal parsed pages for every INDEXED document,
   and zero documents lost without an outcome.
2. Every Analyzer shadow cycle in the window has a retrieval record (results,
   empty, or a named state). Pass: at least 20 Analyzer shadow cycles in the window
   (two decision windows a trading day, §17), no cycle without a retrieval record,
   no cycle broken by the library, and at least half of the cycles carry library
   citations (a mounted shelf; otherwise the window shows the library never ran).
3. Zero `local_only` text in any recorded vendor request, checked by chunk hash and
   8-word runs over the window. One hit is a fail.
4. Zero CITATION_NOT_RETRIEVED accepted as valid, and zero egress-scanner misses on
   library blocks.
5. The cohort snapshot active in the window rebuilds identically from the ledger.
6. Measured throughput, parse time per page and disk use are recorded as facts.
7. Zero `owner_authored` account figures and zero owner names in any recorded vendor
   request; the library's added cost per Analyzer cycle is recorded beside the daily
   budget, and no cycle exceeded the budget because of library blocks.
8. The status of OA-15 is recorded. If K1 or K2 has answered "no", the reflag of
   docs/library/egress.md is done and item 3 covers every reflagged document.
This part cannot be closed by writing code.

Part 2: how evidence is collected and recorded. Keep the accounting report, the
egress check output and the counts, with their hashes and dates, outside the
repository for book content; commit only counts and hashes. Record in
docs/hardening/phase-12.md the window dates, each count and pass or fail per item.

Part 3: on a fail. The finding becomes a failing test, then a fix pull request under
the 12H-review rules. The window restarts after that fix is deployed.
```

**Operational evidence.**
- [ ] At least 10 trading days with no merge to py/library or to the library model-slot code.
- [ ] At least 20 Analyzer shadow cycles; at least half carry library citations.
- [ ] Zero account figures or owner names from `owner_authored` chunks in recorded requests.
- [ ] OA-15 status recorded; any "no" from counsel applied before the window counts.
- [ ] 20 documents INDEXED or with a named outcome; accounting report shows zero silent page losses.
- [ ] Every Analyzer shadow cycle in the window has a retrieval record.
- [ ] Zero `local_only` text in recorded vendor requests.
- [ ] Zero accepted citations that were not retrieved in their cycle.
- [ ] The active cohort snapshot rebuilds from the ledger.
- [ ] Throughput, parse time per page and disk use are fact files.

**Exit.** `docs/hardening/phase-12.md` records a passing window with every count above,
and gate 8 of Step 13a is met for Phase 12.

### Step 12f — Rules from rulebooks

**Goal.** Turn broker and exchange rules into deterministic checks the owner approves
one at a time (OD-25). A rule is extracted with its exact quote, written in a small
default-deny rule language, reviewed by the owner against its quote and run by a
deterministic interpreter. No model decides whether a rule passes.

**Depends on.** 13H-evidence. **Change class.** Significant. **Open decisions.** OD-25
(default may not ship: the owner approves each rule).

```text
You are implementing Step 12f of the granivan roadmap: Rules from rulebooks.

Read first: CLAUDE.md; docs/roadmap/02-architecture.md (§4.5, §4.6, §4.7, §6.3,
§6.3.1 refusal codes, §8, §15 owner authority and signatures, G1, G2, G4, G11, G12,
G13, G14, G21, G23, G31, G36, G39, G41, G42, G51; D47); 00-decisions.md (D40, OD-25); docs/roadmap/phases/
phase-12-library.md ("Step 12f"); port sources inflect-compliance
src/app-layer/usecases/vendor-doc-extraction.ts (read only) and decision-forge
(Apache-2.0: quote-bound extraction, default-deny DSL, fingerprinted review); code as
built: services/validator and its refusal codes, the owner signature verifier, the
rulebook documents on the validator shelf, the 11a client seam and the 11b egress
guard.

Before you change anything, check that the Validator's refusal-code list, the owner
signature path and the rulebook documents (acquisition `rulebook`) exist as this
prompt assumes. If one differs, stop and report the difference. Do not build around
it.

This step changes services/validator, which is on the live path. It reaches live only
through a promoted manifest after the D47 dwell (G31): 5 trading days on paper with
zero reconciliation breaks, checked by Step 7d before the promotion can be signed.
Each newly approved rule reaches live the same way, through a new manifest.

1. Extraction runs offline, never in a cycle (G4), as a job in the worker's
   model-slot directory through the 11a client seam and the 11b egress guard,
   charged to the hard daily budget (§7). It reads rulebook chunks (acquisition
   `rulebook`) from the `library` service; this is the only reader of the
   `validator` shelf, and it is not a runtime retrieval. Drafts are stored in a
   `rulebook_rule_draft` table in the library database (a migration of this step).
   An approved rule is a file under services/validator (the rule text, its quote,
   citation id, fingerprint and the owner's signature), so it ships in the release
   manifest. A model may draft a candidate rule
   from a rulebook chunk; the draft must carry the exact quote and its citation id,
   and code checks that the quote appears byte for byte in that chunk. A draft whose
   quote does not match is discarded. The draft is schema-validated; it is never a
   rule.
2. The rule language: small, default-deny, side-effect free, over named Proposal and
   leg fields only. It can say ALLOW-if and DENY-if; anything it cannot evaluate is
   RULEBOOK_RULE_UNEVALUABLE, which refuses. An unlisted construct is refused at load.
   The interpreter is TypeScript inside services/validator, with no network, no model
   and no library access. It reads the Validator's own recomputed values (maximum
   loss, quantity, price, G14), never a value the proposer stated. A money field is
   integer minor units with its currency (G1), and a rule literal compared with it
   carries the same currency in minor units, or the rule does not load; there is no
   float in the language. A leg field carries its multiplier and full leg identity
   (G2); a rule on notional uses the multiplier or does not load.
3. Review: the desk shows the quote, the citation, the rule text and its fingerprint
   (a hash of rule text and quote). The owner approves one rule at a time with a
   passkey signature over the fingerprint. The validator signer verifies the
   signature when it loads the rule set, with the one verifier library of
   packages/core; DESK only carries bytes (G39, §15 point 9). A rule without a quote
   or without a fingerprint signature does not load. A changed rule is a new
   fingerprint and a new approval. The paper and live signers each load the rule set
   of their own binding's manifest (G41). First scope: XSP spread rules from IBKR and
   Cboe documents.
4. An approved rule runs in the Validator after the existing checks and can only
   add refusals: RULEBOOK_RULE_DENY or RULEBOOK_RULE_UNEVALUABLE, each recorded with
   the rule fingerprint (G13). It never turns a refusal into a pass and never applies
   to an ExitIntent (G11).
5. The existing reviewed TypeScript rules stay; a rulebook rule that duplicates one is
   recorded as such, and nothing is removed in this step.
6. Add the two codes to §6.3.1's list in services/validator's CLAUDE.md and to the
   refusal-code tests.
7. Before merge, a fresh session reviews the interpreter as an NH-review would and
   writes its findings into the PR: an unlisted construct is refused (default-deny),
   a rule without a quoted fingerprint is refused, and a mutation of one extracted
   rule (one changed number, one flipped comparison) makes a test fail.

Tests: a draft with a quote that is not in its chunk is discarded; the interpreter
refuses an unknown field as UNEVALUABLE; an approved DENY rule refuses a matching
Proposal on the fake broker; the extraction job runs on recorded model answers in CI
(G49); no rule applies to an ExitIntent; a rule without a valid
owner signature does not load; a property test that adding a rule never turns a
refusal into a pass; a rule comparing a USD field with a literal in another currency,
or with a float literal, does not load; a rule reads the Validator's recomputed
maximum loss when the Proposal states a different one; the mutation tests of item 7.

Deliver per the Definition of done. This step is Significant and Live-affecting (it
changes the Validator). Put a rollback plan (remove the rule set from the promoted
manifest; the Validator runs its reviewed TypeScript rules alone) and a risk note (a
wrong rule refusing good entries; it cannot allow a bad one) in the PR.
```

**Hardening.**

- [ ] No extraction runs inside a trading cycle.
- [ ] A draft's quote must appear byte for byte in its cited chunk.
- [ ] The interpreter is default-deny; anything it cannot evaluate refuses.
- [ ] Each rule loads only with an owner signature over its fingerprint.
- [ ] Rules only add refusals; a property test proves no refusal becomes a pass.
- [ ] No rule applies to an ExitIntent.
- [ ] The interpreter has no network, model or library access.
- [ ] The change reaches live only through a promoted manifest after the D47 dwell
      (5 trading days on paper, zero reconciliation breaks, checked by Step 7d).
- [ ] Both new refusal codes are in the Validator's code list and its tests.
- [ ] The validator signer verifies each rule's signature at load; DESK verifies nothing.
- [ ] Money in a rule is integer minor units with a currency; a float or a currency
      mismatch does not load.
- [ ] Rules read the Validator's recomputed values (G14), never the proposer's.
- [ ] A fresh-session adversarial review and the mutation tests are in the PR.

**Exit.** The first XSP spread rules from IBKR and Cboe documents run in the Validator
on paper, each approved by the owner one at a time, and are promoted to live after the
dwell.
