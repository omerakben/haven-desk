# Haven Desk OKF knowledge memory adaptation

Date: 2026-07-03. Status: proposed source document.

This is the authoritative planning document for adapting the Open Knowledge
Format (OKF) and the LLM-wiki pattern into Haven Desk's knowledge base memory
system. It is a design source, not an implementation diff. Where this document
conflicts with older knowledge-base or document plans, treat this as the current
proposal and reconcile the older plan before building.

## Recommendation

Adopt OKF as a project-scoped, file-backed knowledge layer that sits beside the
existing `MemoryFact` loop. Do not replace `MemoryFact`, do not bypass human
review, and do not build a second heavy RAG stack inside the cockpit.

The right shape is:

- `MemoryFact`: fast, atomic personalization facts for prompt injection.
- OKF project bundle: long-form, cited, cross-linked knowledge that compounds
  across sources, questions, and analyses.
- Open WebUI: deep multi-document RAG surface until a narrow cockpit document
  slice is worth building.
- Smart Guide: explicit user-carried handoff that can include selected memory
  facts or OKF excerpts only after the same never-share and preview controls
  apply.

The product direction is Approach 2 below: OKF Lite project wiki. The first
implementation slice should still be Approach 1: an OKF export/import bridge and
validator, because it proves the format without changing the active memory loop.
Then build one local project bundle, strict validation, reviewable diffs, and a
small parser/search layer. Defer autonomous crawling, MCP serving, visual graph
UIs, cross-project federation, and any OKF-as-canonical-memory migration until
the core loop proves valuable.

## Sources reviewed

- Andrej Karpathy, "LLM Wiki", created April 4, 2026:
  <https://gist.github.com/karpathy/442a6bf555914893e9891c11519de94f>
- Google Cloud Blog, "Introducing the Open Knowledge Format", June 12, 2026:
  <https://cloud.google.com/blog/products/data-analytics/how-the-open-knowledge-format-can-improve-data-sharing>
- GoogleCloudPlatform `knowledge-catalog` OKF v0.1 draft spec:
  <https://github.com/GoogleCloudPlatform/knowledge-catalog/blob/main/okf/SPEC.md>
- GoogleCloudPlatform `knowledge-catalog/okf` README, examples, bundles, and
  reference agent directory:
  <https://github.com/GoogleCloudPlatform/knowledge-catalog/tree/main/okf>
- Haven Desk current repo state, especially:
  `cockpit/src/lib/memory.ts`, `cockpit/src/lib/memoryLoop.ts`,
  `cockpit/src/lib/embeddings.ts`, `cockpit/prisma/schema.prisma`,
  `cockpit/src/app/api/smart-guide/bundle/route.ts`,
  `cockpit/src/lib/packs/manifest.ts`, `docs/haven-desk-master-plan.md`, and
  `docs/haven-desk-engineering-roadmap.md`.

## Research synthesis

### Karpathy LLM-wiki pattern

The LLM-wiki idea is a critique of plain query-time RAG. In a normal RAG loop,
the model retrieves chunks from raw documents every time and re-synthesizes the
same knowledge from scratch. The LLM-wiki pattern adds a maintained middle layer:
immutable raw sources feed an LLM-maintained markdown wiki, and the wiki becomes
the compiled, cross-linked, evolving knowledge artifact.

Key mechanics:

- Raw sources are the source of truth and are not modified by the model.
- The generated wiki is owned by the model but inspected and steered by the
  human.
- A schema or agent instruction file defines structure and maintenance rules.
- Ingest is incremental: new sources update summaries, entity pages, concept
  pages, indexes, and logs.
- Query results can themselves become durable wiki pages.
- Periodic lint checks look for contradictions, stale claims, orphan pages,
  missing cross-links, and gaps worth researching.
- `index.md` supports navigation and progressive disclosure.
- `log.md` preserves a chronological change trail.

The product lesson for Haven Desk: memory should not only retrieve facts. It
should compile and maintain useful knowledge that survives the chat turn.

### OKF v0.1

OKF formalizes the LLM-wiki shape as a portable bundle. The spec is intentionally
small:

- A knowledge bundle is a directory tree of markdown files.
- Every non-reserved markdown concept file has YAML frontmatter and a body.
- The only required frontmatter field is a non-empty `type`.
- Recommended fields include `title`, `description`, `resource`, `tags`, and
  `timestamp`.
- Reserved filenames are `index.md` for directory listings and `log.md` for
  update history.
- Markdown links express graph relationships. Absolute bundle-relative links are
  preferred for stability.
- A `# Citations` section should support external claims.
- Consumers should be permissive: tolerate unknown fields, unknown types, broken
  links, missing optional fields, and missing indexes.

The Google OKF repository includes reference bundles, sample recipes, a reference
agent, tests, and an HTML graph visualizer. For Haven Desk, the important part is
the format. The reference agent is useful evidence, not something to import as
the product architecture.

### What OKF adds to Haven Desk

Haven Desk already has strong memory primitives, but they are fact-shaped:
`MemoryFact` rows are short, categorized, project-scoped, embedding-ranked, and
human reviewed. That is appropriate for prompt injection and personalization. It
is not enough for a growing knowledge base about a project, business, household,
course, or research topic.

OKF adds:

- Long-form synthesis with citations.
- Stable local files a human or agent can inspect without SQLite or app code.
- Cross-links between people, documents, projects, decisions, workflows, and
  source references.
- Versionable, diffable knowledge updates.
- A bridge format for packs, Open WebUI knowledge links, local agents, and future
  MCP surfaces.
- A clean separation between raw evidence and model-generated synthesis.

## Current Haven Desk constraints

These are load-bearing. The OKF layer must preserve them.

- The cockpit server makes no outbound LLM calls. Any model step runs through the
  local Ollama engine.
- Local Gemma is the target model tier. Designs must not require frontier-model
  reasoning to maintain the knowledge base.
- Long-term user memory is human-gated. Model output may propose changes, but it
  must not silently edit active durable memory.
- `MemoryFact.neverShare` is a share-surface control. Locked facts can still be
  used locally, but must be stripped from Smart Guide bundles and any future
  external handoff bundle.
- `MemoryFact.frontierDerived` already marks facts suggested from pasted-back
  frontier answers. OKF pages need equivalent provenance.
- `cockpit/projects/` is gitignored because it may contain local, private, or
  customer data.
- `uploads/`, SQLite files, and local data must remain uncommitted.
- Existing exports intentionally omit `Settings` because it can contain secrets.
  OKF backup/export must make the same kind of explicit inclusion and exclusion
  decisions.
- Full local backup, reviewed OKF project export, pack/public export, and Smart
  Guide handoff are different data classes. Do not reuse full-backup semantics
  for portable OKF output.
- Structured extraction routes should avoid injecting large memory blocks into
  `chatJson` calls. The repo already learned that full memory injection can make
  local structured extraction too slow.
- Code review and third-party text analysis routes do not inject personal memory.
  OKF must not reintroduce that leak path.

## Strengths and weaknesses

### LLM-wiki strengths

- Compounds over time instead of rediscovering knowledge on every query.
- Turns useful answers into durable artifacts.
- Fits the way agents already work with files, diffs, search, and logs.
- Lets the human curate sources while the model handles bookkeeping.
- Makes contradictions and stale claims explicit instead of hidden in retrieval.

### LLM-wiki weaknesses

- Taxonomy drift is likely without fixed local conventions.
- Silent edits can corrupt trust if the user cannot review the diff.
- Generated synthesis can launder hallucinations unless citations are required.
- Raw-source copyright, privacy, and storage rules must be explicit.
- Large markdown graphs eventually need search and lint tools beyond `index.md`.
- Multi-agent writes can race unless there is a single review/apply path.

### OKF strengths

- Minimal and portable: markdown plus YAML frontmatter.
- Human-readable and agent-readable without SDKs.
- Diffable and backup-friendly.
- Flexible enough for personal, business, research, and data-catalog knowledge.
- Index files support progressive disclosure, which matters for local model
  context windows.
- Permissive consumers make partial generated bundles useful.

### OKF weaknesses

- The spec intentionally does not solve access control, write permissions,
  conflict resolution, sensitive-data classification, or vector indexing.
- Link relationships are untyped unless producers add conventions.
- Conformance is too loose to be a product-quality gate by itself.
- A markdown bundle can leak sensitive data more easily than SQLite rows because
  it is browseable and copyable.
- External URLs in citations are not evidence unless the source was captured or
  remains accessible.

### Haven Desk fit

Haven Desk is a strong fit because it already has:

- Project scoping.
- Human review for memory.
- Local embeddings through `embeddinggemma`.
- Pack metadata and knowledge-source concepts.
- Smart Guide consent and never-share concepts.
- Export/import coverage tests for content models.

The risk is also clear: adding OKF as a hidden autonomous agent would break the
product's trust model. Adding OKF as a reviewed, local, file-backed knowledge
surface strengthens the product.

## Product principle

OKF in Haven Desk should feel like "project memory that became readable", not
like a developer wiki feature.

For a non-technical user, the feature should answer:

- What does Haven Desk know about this project?
- Which source supports that claim?
- What changed recently?
- What is stale, contradictory, or missing?
- What can I safely include in a larger-model handoff?

For an agent or power user, the feature should answer:

- Which files define the project knowledge bundle?
- Which pages are OKF-conformant?
- Which pages are safe to load into context?
- Which facts came from local sources versus a frontier handoff?
- Which proposed updates are waiting for review?

## Why, how, what

### Why

Haven Desk needs memory at two scales. Atomic facts make everyday prompts better,
but they do not preserve the shape of a project. A user dealing with a lease,
vehicle paperwork, a client, a course, a home renovation, or a small business
needs timelines, entities, decisions, obligations, contradictions, and citations.
Plain RAG can answer questions from documents, but it does not create a durable
synthesis unless the answer is saved somewhere structured.

OKF gives Haven Desk a local, portable, reviewable format for that synthesis.

### How

Each project gets a local OKF bundle. The app reads and writes it through a small
server-side library that:

- Parses frontmatter and markdown bodies.
- Validates OKF conformance plus Haven Desk-specific safety rules.
- Maintains `index.md` and `log.md`.
- Stores lightweight page metadata and embeddings in SQLite for fast listing and
  search.
- Uses local Gemma to propose concept pages, updates, and lint findings.
- Shows diffs before applying model-generated updates.
- Creates or updates `MemoryFact` rows only through the existing pending review
  path.

### What

The first product slice should be "Project Knowledge" inside Documents or
Projects:

- A project knowledge overview page generated from accepted facts, notes, tasks,
  documents, and user-approved source summaries.
- A source list with immutable raw-source references.
- A cited concept page format.
- A "learn from this source" action that proposes OKF page updates and pending
  `MemoryFact` candidates.
- A "knowledge health" check that proposes fixes for broken links, uncited
  claims, stale summaries, contradictions, and orphan pages.
- An export option that includes the OKF bundle as local files, not just DB rows.

## Export and privacy classes

OKF is portable by design, which increases sensitive-data blast radius. A plain
markdown bundle is easier to copy, sync, index, or publish accidentally than a
local SQLite database. Haven Desk should define export classes before shipping
OKF.

| Class | Purpose | `neverShare` behavior | User copy |
| --- | --- | --- | --- |
| Full private backup | Move or restore the same local install data | May include locked facts so restore preserves local state | Plaintext private backup; warn clearly and consider encryption later |
| Reviewed OKF project export | Portable project knowledge for the user to inspect or move | Exclude locked facts and pages from generated portable pages unless the user chose the full private backup class | Preview exact files before writing |
| Pack/public export | Shareable starter content or examples | Exclude locked or private content always | Reviewed, redacted, no user data |
| Smart Guide handoff | User-carried prompt for another AI | Exclude locked facts and pages server-side | Live preview plus receipt counts only |

Do not claim "export" without naming which class it is. The first OKF export
slice should be project-scoped, reviewed, redacted, and previewed. Full backup
can remain separate and should be labeled as private plaintext local backup.

## Proposed OKF bundle shape

Initial project bundle:

```text
knowledge/
  index.md
  log.md
  overview.md
  people/
    index.md
  projects/
    index.md
  decisions/
    index.md
  workflows/
    index.md
  documents/
    index.md
  references/
    index.md
  raw/
    README.md
```

Notes:

- `raw/README.md` must itself be a valid OKF concept if it is markdown. Raw
  originals should usually be stored as PDF, TXT, HTML, image, or JSON files, or
  mirrored as first-class `references/*.md` concepts with frontmatter.
- `references/` stores source cards that cite original material and describe how
  it was captured.
- `documents/` stores summaries and extracted obligations for user documents.
- `decisions/` stores accepted conclusions, tradeoffs, and why/how/what analysis.
- `workflows/` stores recurring procedures and task patterns.
- `overview.md` is the human landing page for the bundle.

Root `index.md` may declare the OKF version if the implementation follows the
OKF v0.1 exception for root index frontmatter:

```yaml
---
okf_version: "0.1"
haven_bundle_version: 1
project_id: "<project id>"
---
```

Non-reserved concept pages should use OKF frontmatter plus Haven Desk extensions:

```yaml
---
type: Haven Project Brief
title: Client onboarding summary
description: Current source-backed summary of how this client is onboarded.
resource: haven://project/<project-id>/knowledge/projects/client-onboarding
tags: [client, onboarding]
timestamp: 2026-07-03T00:00:00Z
haven:
  project_id: "<project id>"
  review_status: reviewed
  privacy: private
  share_policy: local_only
  never_share: false
  generated_by: local-gemma
  frontier_derived: false
  source_ids: ["src_..."]
  source_hashes: ["sha256:..."]
  updated_from: []
  memory_fact_ids: []
---
```

The `haven` object is producer-defined metadata. OKF consumers must tolerate it.
Haven Desk consumers should preserve it on round trip.

Raw sources need their own append-only metadata before a true LLM-wiki loop
ships. Minimum fields: id, sha256, source type, local path or DB locator,
captured time, privacy, and never-share state. Wiki pages, memory facts, and
indexes cite raw source IDs and hashes. They do not replace raw evidence.

## Workflows

### Ingest

1. User adds a source by paste, upload, capture, or pack install.
2. App stores the raw source or source card immutably.
3. Local model proposes:
   - one `references/` concept,
   - updates to existing concept pages,
   - new pages when needed,
   - pending `MemoryFact` candidates when atomic facts are useful.
4. User reviews a file diff and fact candidates.
5. App applies approved OKF file updates, appends `log.md`, refreshes `index.md`,
   and leaves rejected suggestions out.

### Query

1. User asks a project knowledge question.
2. App reads `index.md`, page metadata, and local embeddings to choose a small
   page set.
3. Local model answers from selected pages and cites page paths or source cards.
4. User can save the answer as:
   - an OKF concept page,
   - a note or idea,
   - pending `MemoryFact` candidates,
   - tasks through the existing review flow.

### Lint

Knowledge health should be a proposal generator, not an auto-fixer.

Checks:

- Missing or invalid frontmatter.
- Missing `type`.
- Broken links.
- Orphan pages not listed in an index.
- Claims without citations in source-backed sections.
- Source cards without captured source metadata.
- Stale pages where newer sources contradict older summaries.
- Duplicate concepts with similar titles or embeddings.
- Sensitive pages eligible for never-share review.

Every model-generated lint fix becomes a reviewable diff.

### Smart Guide handoff

OKF pages can eventually be included in Smart Guide bundles, but only under the
same consent model as facts:

- Nothing is preselected.
- Never-share blocks at the server endpoint.
- The live preview shows the exact text.
- The receipt records counts and target, not content.
- Frontier-derived pasted-back answers are marked on saved notes, facts, and OKF
  pages.

## Three implementation approaches

### Approach 1: OKF export bridge

Summary: Generate OKF bundles from existing SQLite data on export. Do not let the
app read OKF as an active knowledge source yet.

Scope:

- Add a pure OKF serializer for `Project`, active `MemoryFact`, selected notes,
  tasks, prompts, and pack knowledge sources.
- Emit `index.md`, `log.md`, and concept pages into an export ZIP or folder.
- Add a validator test fixture.

Strengths:

- Lowest risk.
- Proves OKF shape without changing user workflows.
- Helps backups, portability, and future agents.

Weaknesses:

- Does not deliver a compounding wiki.
- Users still cannot browse or query OKF inside the app.
- Round trip import is hard if OKF is generated from multiple DB models.

Best use:

- A first spike or compatibility bridge.

Product verdict:

- Build this first. Useful but not enough. This is a bridge to the memory
  product, not the final memory product.

### Approach 2: OKF Lite project wiki

Summary: Add a project-scoped OKF bundle that Haven Desk reads and updates
through human-reviewed proposals.

Scope:

- Add OKF parser, validator, index/log generator, and page metadata index.
- Store local bundle files under the project's private data area.
- Add "Project Knowledge" UI to list pages, sources, health checks, and proposed
  diffs.
- Reuse `embeddinggemma` for page search.
- Route atomic learnings into pending `MemoryFact`.
- Include OKF bundle files in backup/export as an explicit data class.

Strengths:

- Delivers the actual LLM-wiki compounding value.
- Preserves local-first and human-review guarantees.
- Fits current project, memory, Smart Guide, and pack architecture.
- Avoids a full RAG rebuild.

Weaknesses:

- Requires careful file/write locking and backup behavior.
- Needs a real diff review UI to preserve trust.
- Needs a better data-directory decision before a signed installer.

Best use:

- Recommended path for the first product implementation.

Product verdict:

- Best balance of user value, architecture fit, and controllable risk.

### Approach 3: Full OKF knowledge engine

Summary: Build a broader local knowledge engine with watched folders, automated
lint, graph visualization, local MCP serving, Open WebUI sync, and optional OKF
import/export federation.

Scope:

- Everything in Approach 2.
- File watchers for source folders.
- Local MCP server exposing approved OKF pages and deterministic tools.
- Graph viewer, backlinks, and typed relation search.
- Open WebUI knowledge-base sync or deep links.
- Pack-distributed OKF starter bundles.

Strengths:

- Turns Haven Desk into a strong local knowledge platform.
- Gives Claude, Codex, Open WebUI, and other local agents a shared substrate.
- Makes packs more powerful.

Weaknesses:

- Highest blast radius.
- Easy to violate "propose, never silently write" if automation is rushed.
- Requires privacy UX before watched folders or external agent access.
- Can distract from the first-mile product experience.

Best use:

- Horizon work after Approach 2 is stable and actively used.

Product verdict:

- Directionally right, but too large for the next slice.

Rejected variant:

- Do not make OKF the canonical replacement for `MemoryFact` in the first
  architecture. That would throw away the existing lifecycle, embeddings,
  soft-delete behavior, `sourceKey` pack seeding, merge review, `neverShare`, and
  Open WebUI division of labor before there is proof that users benefit.

## Implementation strategy

### Phase 0: Source document and decision

Deliverables:

- This document.
- Maintainer decision on Approach 1 first and Approach 2 as the product path.
- Open questions resolved enough to start a small implementation plan.

Acceptance:

- `docs/README.md` links this document.
- No runtime behavior changes.

### Phase 1: OKF utilities

Deliverables:

- `cockpit/src/lib/okf/parse.ts`: parse frontmatter and body.
- `cockpit/src/lib/okf/validate.ts`: OKF conformance plus Haven rules.
- `cockpit/src/lib/okf/index.ts`: generate `index.md` entries from page
  metadata.
- `cockpit/src/lib/okf/log.ts`: append ISO-date log entries.
- Unit fixtures for valid bundle, invalid concept, reserved filenames, unknown
  fields, broken links tolerated, and Haven-specific warnings.

Acceptance:

- Pure unit tests pass without Ollama.
- Unknown frontmatter fields round trip.
- Consumers warn but do not reject soft OKF issues.

### Phase 2: OKF export bridge

Deliverables:

- Export active project memory into a conformant OKF bundle.
- Include `MemoryFact` values as `type: Haven Memory Fact` pages or grouped
  concept sections.
- Include pack `knowledgeSources` as `references/` cards.
- Validate generated output.
- Treat this as reviewed OKF project export, not full backup. Locked or private
  content is excluded from generated portable pages unless the user chose the
  full private backup class.

Acceptance:

- Exported bundle passes OKF validator.
- Sensitive fields and settings remain excluded.
- `neverShare` content is excluded from reviewed OKF export and Smart Guide
  handoff. Full private backup remains a separately labeled operation.

### Phase 3: File-backed project bundle

Deliverables:

- Project-level bundle location in the private data area.
- Append-only raw-source metadata with content hash and privacy policy.
- SQLite metadata cache for concept path, title, type, description, tags, hash,
  embedding, project id, sensitivity, and provenance.
- Reindex command that reads files and refreshes metadata.
- Backup/export inclusion or a separate "Export knowledge bundle" action.

Acceptance:

- Manual concept files can be added and indexed.
- Broken concept files surface warnings, not app crashes.
- No local user data is committed.

### Phase 4: Ingest proposals

Deliverables:

- Source card creation.
- Local model proposal for concept-page updates.
- Diff review UI.
- Pending `MemoryFact` candidates from the same source.

Acceptance:

- Model output cannot directly edit reviewed pages.
- Applying a proposal updates files, `index.md`, `log.md`, and metadata.
- Rejecting a proposal leaves no durable page change.

### Phase 5: Query and save-back

Deliverables:

- Project knowledge search using title/body BM25-style text matching plus
  existing embedding relevance.
- Answer route that reads selected OKF pages, not all pages.
- Save answer as OKF page, note, task review, or pending fact.

Acceptance:

- Answers cite OKF page paths or source cards.
- The selected context is visible to the user.
- Local model failure degrades gracefully.

### Phase 6: Knowledge health

Deliverables:

- Deterministic checks for OKF structure and links.
- Model-assisted checks for contradictions and stale claims.
- Review queue for proposed fixes.

Acceptance:

- Health check never auto-applies model changes.
- Findings name affected files and source evidence.
- Unit tests cover parser/link/citation checks.

### Phase 7: Smart Guide and agent mesh integration

Deliverables:

- OKF excerpt picker in Smart Guide.
- Never-share and sensitivity filtering for OKF excerpts.
- Frontier-derived provenance on OKF pages created from pasted-back answers.
- Optional local MCP read-only surface after privacy page and approval queue are
  in place.

Acceptance:

- No OKF content is preselected for handoff.
- Locked or private pages are stripped server-side.
- Handoff receipts record counts only.

## Data model notes

Prefer files as the durable body of knowledge. Use SQLite as an index, cache, and
review queue.

Likely future models:

```prisma
model OkfBundle {
  id        String   @id @default(cuid())
  projectId String?
  rootPath  String
  createdAt DateTime @default(now())
  updatedAt DateTime @updatedAt
}

model OkfPage {
  id              String   @id @default(cuid())
  bundleId        String
  conceptId       String
  path            String
  type            String
  title           String?
  description     String?
  tags            String?
  hash            String
  embedding       String?
  sensitivity     String   @default("normal")
  frontierDerived Boolean  @default(false)
  createdAt       DateTime @default(now())
  updatedAt       DateTime @updatedAt
}
```

This is intentionally illustrative, not a final schema. Before implementation,
decide whether `rootPath` can be stable across macOS and Windows installers or
whether bundle storage must be abstracted behind the existing data-directory
logic.

## Use cases

### Personal admin

User drops in notices, insurance letters, lease docs, vehicle paperwork, school
messages, or benefit PDFs. Haven Desk creates source cards, a timeline, entities,
obligations, due dates, and unresolved questions. Atomic reminders become tasks;
durable context becomes OKF pages.

### Small business operations

User maintains client FAQs, service policies, estimates, support calls, vendor
notes, recurring workflows, and team decisions. Packs can seed starter pages, but
the business-specific knowledge grows locally.

### Research and learning

User studies a course, book, market, technical topic, or certification. Each
source creates summary and concept pages; questions become saved analyses; lint
finds unlinked themes and contradictions.

### Household and family

User keeps school routines, appointment prep, household procedures, meal
constraints, and vendor/service notes. Sensitive pages need stronger default
privacy copy because readable markdown can expose more than a single memory fact.

### Product and engineering work

Haven Desk itself can use OKF bundles for implementation plans, decisions, risk
logs, specs, and evidence. This would pair with current docs but should stay out
of user-data paths unless explicitly exported.

### Smart Guide preparation

User wants a larger model to help with a high-stakes draft. OKF gives a clean,
cited local brief. The user selects exact excerpts, sees the preview, and carries
it by hand. Nothing is sent by the cockpit.

## Guardrails

- Model-generated OKF updates require human approval.
- Raw sources are immutable. If a source is corrected, add a new source version.
- Claims in source-backed pages should cite source cards or external URLs.
- The app should warn on uncited factual claims in reviewed pages.
- Never-share facts and private OKF pages must be stripped server-side before
  handoff bundles.
- Frontmatter may include producer fields, but `type` remains required.
- Unknown OKF types and fields must not crash consumers.
- Broken links are warnings, not hard failures.
- Large pages should be chunked by headings before model context injection.
- No external web crawler runs by default. If later added, it must require an
  explicit source allowlist and page cap.
- External URLs inside OKF are inert citations unless the user explicitly asks
  to fetch a source.
- OKF import must not reuse `/api/import` backup semantics. It needs its own
  parser, path safety checks, file/count caps, and proposal-only import path.
- Import should never apply active memory facts or reviewed OKF updates without
  preserving provenance.
- Markdown rendering must use an OKF safety profile: raw HTML disabled, URL
  schemes filtered, remote images blocked by default, and external domains shown
  visibly.
- OKF files must be covered by backup/export decisions before shipping.
- Any local MCP surface is read-only until the approval queue exists.

## Verification plan

Minimum gates for an implementation:

- Unit: frontmatter parse, malformed YAML, missing `type`, unknown fields
  preserved, reserved filenames, root index version frontmatter, invalid log
  dates.
- Unit: absolute and relative link extraction, broken-link warning, orphan-page
  warning, generated index entries.
- Unit: citation-section detection and source-card references.
- Unit: never-share filtering for Smart Guide OKF excerpts.
- Unit: export/import or bundle export coverage.
- E2E: create project knowledge bundle, add source, review proposed page diff,
  apply, verify page appears in index/log.
- E2E: rejected proposal does not modify files.
- E2E: query cites page paths and shows context used.
- E2E: Smart Guide preview strips locked OKF content.
- Manual: live local Gemma smoke for one real source and one health check.

## Open questions

1. Where should installed-user OKF bundles live outside a dev checkout:
   `cockpit/projects/`, an app data directory, or user-selected folders?
2. Should OKF pages be editable directly in the cockpit, or should v1 only apply
   reviewed model proposals and imports?
3. Should raw source copies be included in the same export as concept pages, or
   should export separate "knowledge synthesis" from "source archive"?
4. What is the first user-facing surface: Documents, Projects, Memory, or a new
   Project Knowledge tab?
5. How strict should citation warnings be for personal notes versus factual
   source summaries?
6. Should packs be allowed to ship starter OKF bundles, or only `knowledgeSources`
   pointers until the validator matures?
7. What is the page-size limit before a concept must be split for local model
   context reliability?

## Decision

Default to Approach 1 first, then Approach 2 as the product path.

Start small:

1. Build parser and validator.
2. Export current project memory to OKF.
3. Prove import/round-trip behavior without silently activating new facts.
4. Add file-backed project bundle indexing.
5. Add one reviewed ingest flow.
6. Add query and health checks after the review loop is trusted.

This preserves the existing Haven Desk thesis: local, inspectable, useful to
non-technical users, and honest about what the app knows and what it does not.
