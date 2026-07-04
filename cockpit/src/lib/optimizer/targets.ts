export const PROVIDERS = ["anthropic", "google", "openai"] as const;

export type TargetProvider = (typeof PROVIDERS)[number];

export const TOGGLE_IDS = [
  "cot",
  "xmlContainers",
  "bottomConstraints",
  "markdownHierarchy",
  "progressChecks",
] as const;

export type ToggleId = (typeof TOGGLE_IDS)[number];

export type EffortMode = {
  id: string;
  label: string;
  directive: string;
  note?: string;
};

export type TargetGuidance = {
  rule: string;
  sourceUrl: string;
};

export type SpecialCommand = {
  id: string;
  label: string;
  text: string;
  sourceUrl: string;
};

export type TargetPreset = {
  id: "coding" | "agentic" | "writing";
  label: string;
  description: string;
  toggles: Partial<Record<ToggleId, boolean>>;
  guidanceBlock: string;
  sourceUrl: string;
  specialCommandIds?: string[];
};

export type TargetModel = {
  id: string;
  label: string;
  provider: TargetProvider;
  effortModes: EffortMode[];
  defaultEffortId?: string;
  toggleDefaults: Record<ToggleId, boolean>;
  specialCommands?: SpecialCommand[];
  guidance: TargetGuidance[];
  retrievedAt: string;
};

type TargetInput = Omit<TargetModel, "toggleDefaults" | "effortModes" | "guidance"> & {
  effortModes?: EffortMode[];
  toggleDefaults?: Partial<Record<ToggleId, boolean>>;
  guidance?: TargetGuidance[];
};

const RETRIEVED_AT = "2026-07-04";

export const SOURCE_URLS = {
  anthropicModels: "https://platform.claude.com/docs/en/about-claude/models/overview",
  anthropicBestPractices:
    "https://platform.claude.com/docs/en/build-with-claude/prompt-engineering/claude-prompting-best-practices",
  anthropicEffort: "https://platform.claude.com/docs/en/build-with-claude/effort",
  anthropicFable:
    "https://platform.claude.com/docs/en/build-with-claude/prompt-engineering/prompting-claude-fable-5",
  anthropicOpus48:
    "https://platform.claude.com/docs/en/build-with-claude/prompt-engineering/prompting-claude-opus-4-8",
  anthropicSonnet5:
    "https://platform.claude.com/docs/en/build-with-claude/prompt-engineering/prompting-claude-sonnet-5",
  googleModels: "https://ai.google.dev/gemini-api/docs/models",
  googlePrompting: "https://ai.google.dev/gemini-api/docs/prompting-strategies",
  googleThinking: "https://ai.google.dev/gemini-api/docs/thinking",
  googleLongContext: "https://ai.google.dev/gemini-api/docs/long-context",
  openaiModels: "https://developers.openai.com/api/docs/models",
  openaiPromptGuidance: "https://developers.openai.com/api/docs/guides/prompt-guidance",
  openaiReasoning: "https://developers.openai.com/api/docs/guides/reasoning",
} as const;

export const TOGGLE_OPTIONS: { id: ToggleId; label: string; description: string }[] = [
  {
    id: "cot",
    label: "Reasoning cue",
    description: "Ask the target model to work through the task internally before answering.",
  },
  {
    id: "xmlContainers",
    label: "XML sections",
    description: "Wrap Anthropic-style instructions in explicit XML containers.",
  },
  {
    id: "bottomConstraints",
    label: "Bottom task",
    description: "Place the final task and negative constraints at the end for Gemini.",
  },
  {
    id: "markdownHierarchy",
    label: "Markdown hierarchy",
    description: "Use heading-based OpenAI prompt structure.",
  },
  {
    id: "progressChecks",
    label: "Progress checks",
    description: "Ask long-running agents to ground status claims in observable evidence.",
  },
];

const ANTHROPIC_EFFORTS: EffortMode[] = [
  {
    id: "low",
    label: "Low",
    directive: "Use low effort: keep the response fast, scoped, and efficient.",
  },
  {
    id: "medium",
    label: "Medium",
    directive: "Use medium effort: balance capability, speed, and token efficiency.",
  },
  {
    id: "high",
    label: "High",
    directive: "Use high effort: prioritize strong reasoning and reliable output.",
  },
  {
    id: "xhigh",
    label: "Xhigh",
    directive: "Use extra high effort for hard coding, agentic, or multi-step work.",
  },
  {
    id: "max",
    label: "Max",
    directive: "Use max effort only when maximum capability matters more than latency or token spend.",
  },
];

const GOOGLE_LOW_MED_HIGH: EffortMode[] = [
  {
    id: "low",
    label: "Low",
    directive: "Set thinking_level to low for faster responses on straightforward work.",
  },
  {
    id: "medium",
    label: "Medium",
    directive: "Set thinking_level to medium for balanced reasoning and latency.",
  },
  {
    id: "high",
    label: "High",
    directive: "Set thinking_level to high for complex reasoning, coding, and planning.",
  },
];

const GOOGLE_MINIMAL_TO_HIGH: EffortMode[] = [
  {
    id: "minimal",
    label: "Minimal",
    directive: "Set thinking_level to minimal when latency matters and the task is simple.",
  },
  ...GOOGLE_LOW_MED_HIGH,
];

const OPENAI_EFFORTS: EffortMode[] = [
  {
    id: "none",
    label: "None",
    directive: "Use reasoning.effort none for latency-critical work that does not need reasoning.",
  },
  {
    id: "minimal",
    label: "Minimal",
    directive: "Use minimal reasoning and make the prompt explicit enough to avoid premature stopping.",
  },
  {
    id: "low",
    label: "Low",
    directive: "Use low reasoning effort for efficient planning, drafting, and execution.",
  },
  {
    id: "medium",
    label: "Medium",
    directive: "Use medium reasoning effort for the default quality, reliability, and latency balance.",
  },
  {
    id: "high",
    label: "High",
    directive: "Use high reasoning effort for complex judgement, coding, and multi-step work.",
  },
  {
    id: "xhigh",
    label: "Xhigh",
    directive: "Use xhigh reasoning effort when the highest reliability matters more than speed.",
  },
];

const BASE_TOGGLES: Record<ToggleId, boolean> = {
  cot: false,
  xmlContainers: false,
  bottomConstraints: false,
  markdownHierarchy: false,
  progressChecks: false,
};

const PROVIDER_BASELINES: Record<
  TargetProvider,
  {
    effortModes: EffortMode[];
    toggleDefaults: Record<ToggleId, boolean>;
    guidance: TargetGuidance[];
  }
> = {
  anthropic: {
    effortModes: ANTHROPIC_EFFORTS,
    toggleDefaults: { ...BASE_TOGGLES, xmlContainers: true },
    guidance: [
      {
        rule: "Use clear XML-style containers to separate instructions, context, examples, input, and output requirements.",
        sourceUrl: SOURCE_URLS.anthropicBestPractices,
      },
      {
        rule: "Use effort as the first lever for trading off intelligence, latency, and token spend.",
        sourceUrl: SOURCE_URLS.anthropicEffort,
      },
    ],
  },
  google: {
    effortModes: GOOGLE_LOW_MED_HIGH,
    toggleDefaults: { ...BASE_TOGGLES, bottomConstraints: true },
    guidance: [
      {
        rule: "Use direct, well-structured prompts with clear delimiters for context, task, and constraints.",
        sourceUrl: SOURCE_URLS.googlePrompting,
      },
      {
        rule: "For long-context prompts, put the query or question at the end after the context.",
        sourceUrl: SOURCE_URLS.googleLongContext,
      },
      {
        rule: "Use thinking_level to control the maximum depth of Gemini's internal reasoning.",
        sourceUrl: SOURCE_URLS.googleThinking,
      },
    ],
  },
  openai: {
    effortModes: OPENAI_EFFORTS,
    toggleDefaults: { ...BASE_TOGGLES, markdownHierarchy: true },
    guidance: [
      {
        rule: "Give GPT-5 series models precise instructions with the logic and data required to complete the task.",
        sourceUrl: SOURCE_URLS.openaiPromptGuidance,
      },
      {
        rule: "Use reasoning.effort to control the speed, cost, and depth tradeoff.",
        sourceUrl: SOURCE_URLS.openaiReasoning,
      },
      {
        rule: "Ask for Markdown explicitly when the application expects hierarchical Markdown output.",
        sourceUrl: SOURCE_URLS.openaiPromptGuidance,
      },
    ],
  },
};

function target(input: TargetInput): TargetModel {
  const baseline = PROVIDER_BASELINES[input.provider];
  return {
    ...input,
    effortModes: input.effortModes ?? baseline.effortModes,
    toggleDefaults: { ...baseline.toggleDefaults, ...(input.toggleDefaults ?? {}) },
    guidance: [...baseline.guidance, ...(input.guidance ?? [])],
  };
}

export const TARGET_PRESETS: TargetPreset[] = [
  {
    id: "coding",
    label: "Coding",
    description: "Implementation, debugging, review, and test-driven repair prompts.",
    toggles: { cot: true, progressChecks: true },
    guidanceBlock:
      "Treat this as a software engineering task: define the desired change, inspect the relevant code, make the smallest correct edit, and validate with the appropriate tests.",
    sourceUrl: SOURCE_URLS.openaiPromptGuidance,
  },
  {
    id: "agentic",
    label: "Agentic",
    description: "Longer autonomous workflows with tool use, checkpoints, and evidence.",
    toggles: { cot: true, progressChecks: true },
    guidanceBlock:
      "Keep working until the task is actually complete or blocked by missing user input. Ground progress claims in observable evidence and avoid stopping on a mere plan.",
    sourceUrl: SOURCE_URLS.anthropicFable,
    specialCommandIds: ["ground-progress"],
  },
  {
    id: "writing",
    label: "Writing",
    description: "Clear prose, summaries, emails, plans, and human-facing drafts.",
    toggles: { cot: false, progressChecks: false },
    guidanceBlock:
      "Optimize for the reader: preserve intent, lead with the outcome, keep structure readable, and avoid unnecessary jargon.",
    sourceUrl: SOURCE_URLS.anthropicFable,
  },
];

export const TARGET_MODELS: TargetModel[] = [
  target({
    id: "claude-fable-5",
    label: "Claude Fable 5",
    provider: "anthropic",
    retrievedAt: RETRIEVED_AT,
    specialCommands: [
      {
        id: "ground-progress",
        label: "Ground progress",
        text: "Before reporting progress, audit each claim against observable evidence from this run. If something is not verified, say so plainly.",
        sourceUrl: SOURCE_URLS.anthropicFable,
      },
    ],
    guidance: [
      {
        rule: "Give the model the larger intent behind the request, especially for long-running work.",
        sourceUrl: SOURCE_URLS.anthropicFable,
      },
      {
        rule: "For higher effort settings, constrain scope so the model does not add features or abstractions beyond the task.",
        sourceUrl: SOURCE_URLS.anthropicFable,
      },
    ],
  }),
  target({
    id: "claude-opus-4-8",
    label: "Claude Opus 4.8",
    provider: "anthropic",
    retrievedAt: RETRIEVED_AT,
    guidance: [
      {
        rule: "Use xhigh for most coding and agentic use cases; use at least high for intelligence-sensitive work.",
        sourceUrl: SOURCE_URLS.anthropicOpus48,
      },
      {
        rule: "Tune verbosity explicitly when the product needs a fixed communication style.",
        sourceUrl: SOURCE_URLS.anthropicOpus48,
      },
    ],
  }),
  target({
    id: "claude-sonnet-5",
    label: "Claude Sonnet 5",
    provider: "anthropic",
    retrievedAt: RETRIEVED_AT,
    guidance: [
      {
        rule: "High is the default effort; raise to xhigh for the hardest coding and agentic tasks.",
        sourceUrl: SOURCE_URLS.anthropicSonnet5,
      },
      {
        rule: "Use adaptive-thinking-aware prompts and leave enough output budget for thinking plus the final answer.",
        sourceUrl: SOURCE_URLS.anthropicSonnet5,
      },
    ],
  }),
  target({
    id: "claude-haiku-4-5",
    label: "Claude Haiku 4.5",
    provider: "anthropic",
    retrievedAt: RETRIEVED_AT,
    effortModes: ANTHROPIC_EFFORTS.filter((mode) => ["low", "medium", "high"].includes(mode.id)),
    guidance: [
      {
        rule: "Use Haiku when speed matters more than the maximum available capability.",
        sourceUrl: SOURCE_URLS.anthropicModels,
      },
    ],
  }),
  target({
    id: "gemini-3-5-flash",
    label: "Gemini 3.5 Flash",
    provider: "google",
    retrievedAt: RETRIEVED_AT,
    effortModes: GOOGLE_MINIMAL_TO_HIGH,
    guidance: [
      {
        rule: "Use Gemini 3.5 Flash for sustained frontier performance on agentic and coding tasks.",
        sourceUrl: SOURCE_URLS.googleModels,
      },
    ],
  }),
  target({
    id: "gemini-3-1-pro-preview",
    label: "Gemini 3.1 Pro Preview",
    provider: "google",
    retrievedAt: RETRIEVED_AT,
    guidance: [
      {
        rule: "Use Gemini 3.1 Pro Preview for advanced intelligence, complex problem solving, and agentic coding.",
        sourceUrl: SOURCE_URLS.googleModels,
      },
    ],
  }),
  target({
    id: "gemini-3-flash-preview",
    label: "Gemini 3 Flash Preview",
    provider: "google",
    retrievedAt: RETRIEVED_AT,
    effortModes: GOOGLE_MINIMAL_TO_HIGH,
    guidance: [
      {
        rule: "Use Gemini 3 Flash Preview when frontier-class performance at lower cost is the target.",
        sourceUrl: SOURCE_URLS.googleModels,
      },
    ],
  }),
  target({
    id: "gemini-3-1-flash-lite",
    label: "Gemini 3.1 Flash-Lite",
    provider: "google",
    retrievedAt: RETRIEVED_AT,
    effortModes: GOOGLE_LOW_MED_HIGH,
    guidance: [
      {
        rule: "Use Gemini 3.1 Flash-Lite for cost-efficient multimodal work where latency matters.",
        sourceUrl: SOURCE_URLS.googleModels,
      },
    ],
  }),
  target({
    id: "gemini-2-5-pro",
    label: "Gemini 2.5 Pro",
    provider: "google",
    retrievedAt: RETRIEVED_AT,
    guidance: [
      {
        rule: "Use Gemini 2.5 Pro for complex tasks that need deep reasoning and coding capability.",
        sourceUrl: SOURCE_URLS.googleModels,
      },
    ],
  }),
  target({
    id: "gemini-2-5-flash",
    label: "Gemini 2.5 Flash",
    provider: "google",
    retrievedAt: RETRIEVED_AT,
    guidance: [
      {
        rule: "Use Gemini 2.5 Flash for low-latency, high-volume tasks that still require reasoning.",
        sourceUrl: SOURCE_URLS.googleModels,
      },
    ],
  }),
  target({
    id: "gemini-2-5-flash-lite",
    label: "Gemini 2.5 Flash-Lite",
    provider: "google",
    retrievedAt: RETRIEVED_AT,
    guidance: [
      {
        rule: "Use Gemini 2.5 Flash-Lite for the fastest and most budget-friendly multimodal target in the 2.5 family.",
        sourceUrl: SOURCE_URLS.googleModels,
      },
    ],
  }),
  target({
    id: "gpt-5-6-preview",
    label: "GPT-5.6 Preview",
    provider: "openai",
    retrievedAt: RETRIEVED_AT,
    guidance: [
      {
        rule: "GPT-5.6 is a preview target for selected trusted partners; inherit the current GPT-5 family prompt baseline.",
        sourceUrl: SOURCE_URLS.openaiModels,
      },
    ],
  }),
  target({
    id: "gpt-5-5",
    label: "GPT-5.5",
    provider: "openai",
    retrievedAt: RETRIEVED_AT,
    defaultEffortId: "medium",
    guidance: [
      {
        rule: "Use GPT-5.5 as the flagship target for complex reasoning and coding.",
        sourceUrl: SOURCE_URLS.openaiModels,
      },
      {
        rule: "Medium reasoning effort is the default starting point for GPT-5.5.",
        sourceUrl: SOURCE_URLS.openaiReasoning,
      },
    ],
  }),
  target({
    id: "gpt-5-4",
    label: "GPT-5.4",
    provider: "openai",
    retrievedAt: RETRIEVED_AT,
    guidance: [
      {
        rule: "Use GPT-5.4 as a more affordable target for coding and professional work.",
        sourceUrl: SOURCE_URLS.openaiModels,
      },
    ],
  }),
  target({
    id: "gpt-5-4-mini",
    label: "GPT-5.4 mini",
    provider: "openai",
    retrievedAt: RETRIEVED_AT,
    guidance: [
      {
        rule: "Use GPT-5.4 mini when lower latency and lower cost matter more than maximum capability.",
        sourceUrl: SOURCE_URLS.openaiModels,
      },
    ],
  }),
  target({
    id: "gpt-5-4-nano",
    label: "GPT-5.4 nano",
    provider: "openai",
    retrievedAt: RETRIEVED_AT,
    effortModes: OPENAI_EFFORTS.filter((mode) => ["none", "minimal", "low", "medium"].includes(mode.id)),
    guidance: [
      {
        rule: "Use GPT-5.4 nano for the smallest OpenAI target when latency and cost dominate.",
        sourceUrl: SOURCE_URLS.openaiModels,
      },
    ],
  }),
];

export const PROVIDER_LABELS: Record<TargetProvider, string> = {
  anthropic: "Anthropic",
  google: "Google",
  openai: "OpenAI",
};

export function getTargetModel(id: string): TargetModel | undefined {
  return TARGET_MODELS.find((model) => model.id === id);
}

export function getTargetPreset(id?: string | null): TargetPreset | undefined {
  if (!id) return undefined;
  return TARGET_PRESETS.find((preset) => preset.id === id);
}

export function getModelsForProvider(provider: TargetProvider): TargetModel[] {
  return TARGET_MODELS.filter((model) => model.provider === provider);
}

export function getDefaultEffortId(targetModel: TargetModel): string {
  if (targetModel.defaultEffortId && targetModel.effortModes.some((mode) => mode.id === targetModel.defaultEffortId)) {
    return targetModel.defaultEffortId;
  }
  return (
    targetModel.effortModes.find((mode) => mode.id === "high") ??
    targetModel.effortModes.find((mode) => mode.id === "medium") ??
    targetModel.effortModes[0]
  ).id;
}

export function isToggleId(value: string): value is ToggleId {
  return (TOGGLE_IDS as readonly string[]).includes(value);
}
