# Target-aware Prompt Optimizer — design

Date: 2026-07-04
Status: approved (maintainer, via Gemini-canvas vision walkthrough + structured design questions + /goal)
Branch: `feat/target-aware-prompt-optimizer`

## Problem

The Prompt Optimizer is a generic rewriter: one box, one system prompt, local Gemma sharpens the text with no awareness of where the prompt will be used. But each frontier vendor publishes different official guidance — a prompt tuned for Anthropic models (XML-tagged sections, effort levels, thinking directives) is structured differently from one tuned for Gemini (main task and negative constraints at the absolute end, thinking levels, think-silently latency modes) or OpenAI models (markdown role hierarchy, strong system blocks, literal instruction-following). Regular users don't know any of this. Haven Desk's promise is that they don't have to.

This is also a product-thesis feature: Haven Desk tools should be specific, not generic. The optimizer becomes the flagship example — the default stays one-click simple, and the advanced layer gives expert-grade, vendor-aligned output.

## Decisions (made by the maintainer during brainstorming)

1. **V1 UI scope: Sandbox + target picker.** The existing page gains a collapsible "Optimize for a specific model" panel: Provider → Model → Effort, toggle chips, presets. One compiled output for the chosen target. Dual Studio (per-field envelope editing, side-by-side vendor tabs, state sync) is an explicit fast-follow, not v1.
2. **Engine: extract → compile.** Stage 1: local Gemma (`chatJson`, temp 0, schema-locked, no memory injection) extracts the rough prompt into the meta-envelope — Goal, Request, Context, Expected Format, Limitations. Stage 2: a pure deterministic compiler renders the vendor-correct scaffold. Structure is never model-generated; content sharpening is.
3. **Model matrix: full current lineups, researched.** Registry entries for Anthropic, Google, and OpenAI models are populated from a research pass over the official docs (the maintainer supplied the canonical links) plus a latest-models sweep — the vendor lineups move fast (e.g. newer Sonnet/Gemini/Flash releases than the team remembers). Models without a model-specific guide inherit the provider baseline. The maintainer manages the registry in code.

## The meta-envelope

Shared across all vendors (shape from Anthropic's published goal/context/request/output/constraints template, which generalizes):

```ts
type PromptEnvelope = {
  goal: string;            // larger task + who benefits + what success enables
  request: string;         // one-sentence concrete ask (falls back to raw prompt)
  context: string;         // background data/facts the model should treat as given
  expectedFormat: string;  // explicit output shape
  limitations: string;     // negative constraints / boundaries
};
```

Every field except `request` may be empty; empty sections are omitted from the scaffold entirely (never rendered as blank tags or headers).

## Components

All paths under `cockpit/src`.

### `lib/optimizer/targets.ts` — the registry (the product)

Pure data + types. Shape:

```ts
type EffortMode = { id: string; label: string; directive: string; note?: string };
type ToggleId = "cot" | "xmlContainers" | "bottomConstraints" | /* per research */ string;

type TargetModel = {
  id: string;              // "fable-5"
  label: string;           // "Fable 5"
  provider: "anthropic" | "google" | "openai";
  effortModes: EffortMode[];       // provider defaults, model can override
  toggleDefaults: Record<ToggleId, boolean>; // provider-smart defaults
  specialCommands?: { id: string; label: string; text: string; sourceUrl: string }[];
  guidance: { rule: string; sourceUrl: string }[]; // distilled, cited
  retrievedAt: string;     // ISO date of the research pass
};
```

Rules:
- Every guidance entry and special command cites a `sourceUrl` from the official docs. Anything the research pass could not verify against fetched vendor content stays out.
- Provider-level baselines + model-level deltas; adding a model is a data entry, not a code change.
- Registry invariant unit tests: every model has a valid provider, ≥1 effort mode, non-empty cited guidance, valid toggle ids.

### `lib/optimizer/compile.ts` — deterministic compiler

`compileTargetPrompt(envelope, target, options)` → string. Pure string work, no I/O, no model. Provider families:

- **Anthropic:** XML-tagged sections (goal/context/constraints/task/output), thinking directives when the effort mode calls for them, special-command lines (e.g. loop-style continuation for the Agentic preset), few-shot slot reserved for the fast-follow.
- **Google (Gemini):** system framing and context first; the main task and negative constraints placed at the absolute end of the prompt (the bottom-placement rule from Google's Gemini prompting guidance); thinking-level directive from the effort mode.
- **OpenAI:** markdown hierarchy (`# Role`, `## Instructions`, `## Output format`), explicit output schema block, reasoning-effort directive.

Toggles modify compilation (CoT adds a step-by-step reasoning instruction in the vendor's idiom; XML containers can be forced on/off; bottom-placement likewise). Presets (Coding / Agentic / Writing) are registry data: a toggle bundle + an extra guidance block.

### `lib/optimizer/extract.ts` — the gated model step

`extractEnvelope(rawPrompt)` via `chatJson` on the light model: temp 0, JSON-schema-locked to `PromptEnvelope`, explicit don't-invent rules ("if the prompt names no output format, return an empty string — never guess one"). No memory injection (structured calls on the light model slow to minutes with a fact block — documented perf lesson). Deterministic gate after the call: trim fields, `request` falls back to the raw prompt verbatim when empty, hard caps on field lengths.

### `POST /api/optimize/compile` — new route

Body: `{ prompt, targetId, effortId, toggles, presetId? }`. Flow: validate → `assertOllamaReady()` (the model the route actually runs) → extract → compile → one-shot JSON `{ compiled, envelope, target: {label, effortLabel}, chars }`. The existing `POST /api/optimize` (default streaming path) is untouched — zero regression risk for the default flow.

### `tools/prompt-optimizer/page.tsx` — UI

The page becomes a client component that keeps the default flow pixel-identical (same `useAiTool` streaming, same save-after-run, same refine row) and adds the collapsible advanced panel below the textarea:

- Provider segmented control → model select (filtered) → effort select (per-provider labels).
- Toggle chips seeded from the model's `toggleDefaults` the moment a model is picked (the "auto-configurator" behavior: picking Anthropic turns XML on).
- Preset chips (Coding / Agentic / Writing) — one tap sets toggles + adds the preset block.
- With a target active, Run calls `/api/optimize/compile`, shows elapsed-time feedback ("Running… 12s", the one-shot pattern QA pipeline uses), renders the compiled prompt with char count, Copy, Export .md, and Save (save-after-run verbatim: original + compiled via the existing `POST /api/prompts`).
- Clearing the target returns the page to the default behavior exactly.

## Error handling / degradation

- Engine down → the standard 503 health-gate response and banner; the panel still renders.
- Extraction call failure after readiness checks → a clean JSON error response; the route never leaks an unhandled model/JSON exception to the user.
- Extraction garbage/empty → the gate above; compile always succeeds on a gated envelope.
- Compile is pure and cannot fail at runtime; malformed request bodies → 400.

## Security / local-first

No new network paths. The compiled prompt leaves the machine only by the user's hand (copy/download — the Smart Guide manual-carry trust model). Doc knowledge is baked into the registry at build time; the app never fetches vendor sites at runtime. No memory facts flow into the extract call, so nothing private can leak into a compiled prompt unless the user typed it (the raw prompt is the only input).

## Testing

- **Unit (the bulk):** compiler invariants per provider — Gemini ordering (task + negative constraints literally last), Anthropic XML balance, OpenAI header hierarchy, effort directive rendering, toggle and preset effects, empty-section omission, length caps. Registry invariants as above. Extract gate: fallbacks, caps.
- **Route:** mocked `chatJson` → response shape, 400/503 behavior.
- **E2e (route-mocked):** open panel → pick provider/model → toggles auto-seed → run → compiled output + copy visible; default flow regression (run without target streams as before).
- **Live:** full walkthrough on real Gemma before ship (extract quality on a messy prompt, all three providers compiled, copy).

## Research protocol (one-time, during build)

Fan-out agents fetch the maintainer-supplied official links (Anthropic platform docs + blog, Google Workspace/Cloud/ai.google.dev guides, OpenAI platform/developers docs) plus each vendor's current model listing. Distill: current model lineup, per-model guidance deltas, effort/thinking modes, special commands. Every distilled rule carries its source URL; a synthesis step merges into the registry draft; unverifiable items are dropped. Links that 404 or redirect are recorded as such — secondary sources may inform *understanding* but only vendor-owned pages may be *cited* in the registry.

## Out of scope (explicit fast-follows)

- Dual Studio mode (per-field envelope editing, state sync, smart-parse of pasted envelopes).
- Multi-target tabs (compile all vendors at once, side-by-side).
- Prompt health analyzer / diff view / SDK snippets.
- User-editable registry (the maintainer manages it in code for now).

## Ship gates

Per-commit: `env -u NODE_ENV` — lint, unit, e2e, build. Live Chrome verification on real Gemma. Codex adversarial review (builder/verifier separation) before merge to main.
