# Target-aware Prompt Optimizer implementation plan

Date: 2026-07-04
Status: implemented on `feat/target-aware-prompt-optimizer`
Source spec: `docs/superpowers/specs/2026-07-04-target-aware-prompt-optimizer-design.md`

## Architecture

The feature keeps the existing default Prompt Optimizer path intact:

- `POST /api/optimize` remains the streaming generic optimizer.
- `tools/prompt-optimizer` still supports save-after-run through `POST /api/prompts`.
- The advanced target-aware path is isolated behind `POST /api/optimize/compile`.

The new target-aware path is split into three local-only layers:

1. Registry: `cockpit/src/lib/optimizer/targets.ts`
   - Static provider/model registry for Anthropic, Google, and OpenAI.
   - Provider defaults, effort modes, toggle defaults, presets, guidance, and official source URLs.
   - No runtime network fetches.

2. Extract gate: `cockpit/src/lib/optimizer/extract.ts`
   - Calls local Ollama through `chatJson`.
   - Uses `getEffectiveConfig()` so base URL stays behind the local-engine guard.
   - Uses temp 0 and a locked JSON schema for `PromptEnvelope`.
   - Does not inject memory facts.
   - Normalizes, trims, caps fields, and falls `request` back to the raw prompt.

3. Deterministic compiler: `cockpit/src/lib/optimizer/compile.ts`
   - Pure string work, no I/O and no model call.
   - Anthropic output: XML sections by default, effort directive, optional reasoning/progress/preset blocks.
   - Gemini output: context and framing first, main task and negative constraints at the end by default.
   - OpenAI output: Markdown hierarchy with reasoning-effort guidance.

## Runtime flow

1. User types a rough prompt.
2. User can either:
   - leave target blank and run the existing streaming optimizer, or
   - open "Optimize for a specific model", choose provider/model/effort/toggles/preset, then run the compile path.
3. Compile route validates request shape, target model, effort, preset, and toggle ids.
4. Compile route checks `assertOllamaReady()`.
5. Local Gemma extracts the envelope through `extractEnvelope()`.
6. `compileTargetPrompt()` renders the provider-specific scaffold.
7. Route returns `{ compiled, envelope, target, chars }`.
8. UI renders the compiled prompt with char count, Copy, Export .md, and Save.
9. Save persists the exact visible result via `POST /api/prompts` with `source: "target-aware-optimizer"`.

## File map

- `cockpit/src/components/tools/PromptOptimizer.tsx`
  - Target-aware client UI and one-shot compile state.
- `cockpit/src/components/tools/AiOutput.tsx`
  - Adds optional export button label support.
- `cockpit/src/app/tools/prompt-optimizer/page.tsx`
  - Thin page wrapper around the dedicated optimizer component.
- `cockpit/src/app/api/optimize/compile/route.ts`
  - Validated one-shot target compile route.
- `cockpit/src/lib/optimizer/targets.ts`
  - Registry, provider helpers, presets, and toggle metadata.
- `cockpit/src/lib/optimizer/extract.ts`
  - PromptEnvelope schema, extraction call, and deterministic normalization.
- `cockpit/src/lib/optimizer/compile.ts`
  - Provider compilers and option resolution.

## Verification coverage

- Registry invariants:
  - `cockpit/src/lib/optimizer/targets.test.ts`
- Compiler invariants:
  - `cockpit/src/lib/optimizer/compile.test.ts`
  - Covers Anthropic XML escaping/omission, Gemini end ordering, OpenAI heading hierarchy, presets, toggles, and invalid options.
- Extract gate:
  - `cockpit/src/lib/optimizer/extract.test.ts`
- Route behavior:
  - `cockpit/src/app/api/optimize/compile/route.test.ts`
  - Covers validation, health-gate passthrough, and one-shot response shape.
- Browser flow:
  - `cockpit/e2e/prompt-optimizer.spec.ts`
  - Covers target picker auto-seeding, compile call body, rendered compiled output, and save-after-run verbatim persistence.

## Official registry sources checked

- Anthropic model and prompting docs:
  - `https://platform.claude.com/docs/en/about-claude/models/overview`
  - `https://platform.claude.com/docs/en/build-with-claude/effort`
  - `https://platform.claude.com/docs/en/build-with-claude/prompt-engineering/claude-prompting-best-practices`
- Google Gemini docs:
  - `https://ai.google.dev/gemini-api/docs/models`
  - `https://ai.google.dev/gemini-api/docs/prompting-strategies`
  - `https://ai.google.dev/gemini-api/docs/thinking`
  - `https://ai.google.dev/gemini-api/docs/long-context`
- OpenAI docs:
  - `https://developers.openai.com/api/docs/models`
  - `https://developers.openai.com/api/docs/guides/prompt-guidance`
  - `https://developers.openai.com/api/docs/guides/reasoning`

## Ship gates run

From `cockpit/`:

```bash
npm run lint
npm run test:unit
npm run test:e2e
npm run build
```
