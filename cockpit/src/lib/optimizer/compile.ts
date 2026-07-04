import type { PromptEnvelope } from "@/lib/optimizer/extract";
import {
  getTargetPreset,
  isToggleId,
  type TargetModel,
  type TargetPreset,
  type ToggleId,
} from "@/lib/optimizer/targets";

export type CompileOptions = {
  effortId: string;
  toggles?: Partial<Record<ToggleId, boolean>>;
  presetId?: string | null;
};

type ResolvedCompileOptions = {
  effortDirective: string;
  effortLabel: string;
  toggles: Record<ToggleId, boolean>;
  preset?: TargetPreset;
};

function clean(value: string): string {
  return value.trim();
}

function xmlBlock(tag: string, content: string): string | null {
  const value = clean(content);
  if (!value) return null;
  // Content goes in VERBATIM. The tags are prompt delimiters, not real XML --
  // entity-escaping corrupted what the target model actually reads
  // (`a && b` became `a &amp;&amp; b`), which is worse than a stray closing
  // tag inside prose that frontier models handle fine.
  return `<${tag}>\n${value}\n</${tag}>`;
}

function section(title: string, content: string): string | null {
  const value = clean(content);
  return value ? `${title}\n${value}` : null;
}

function compact(parts: Array<string | null | undefined>): string {
  return parts.filter((part): part is string => Boolean(part && part.trim())).join("\n\n").trim();
}

function validateToggleOverrides(overrides?: Partial<Record<ToggleId, boolean>>) {
  if (!overrides) return;
  for (const key of Object.keys(overrides)) {
    if (!isToggleId(key)) throw new Error(`Unknown toggle '${key}'.`);
  }
}

export function resolveCompileOptions(target: TargetModel, options: CompileOptions): ResolvedCompileOptions {
  validateToggleOverrides(options.toggles);
  const effort = target.effortModes.find((mode) => mode.id === options.effortId);
  if (!effort) throw new Error(`Unknown effort '${options.effortId}' for ${target.label}.`);
  const preset = getTargetPreset(options.presetId);
  if (options.presetId && !preset) throw new Error(`Unknown preset '${options.presetId}'.`);

  return {
    effortDirective: effort.directive,
    effortLabel: effort.label,
    toggles: {
      ...target.toggleDefaults,
      ...(preset?.toggles ?? {}),
      ...(options.toggles ?? {}),
    },
    preset,
  };
}

function presetBlock(preset?: TargetPreset): string | null {
  return preset ? `Preset: ${preset.label}\n${preset.guidanceBlock}` : null;
}

function specialCommandBlock(target: TargetModel, preset?: TargetPreset): string | null {
  const ids = preset?.specialCommandIds ?? [];
  if (!ids.length || !target.specialCommands?.length) return null;
  const commands = target.specialCommands.filter((command) => ids.includes(command.id));
  if (!commands.length) return null;
  return compact(commands.map((command) => `${command.label}: ${command.text}`));
}

function reasoningCue(provider: TargetModel["provider"], toggles: Record<ToggleId, boolean>): string | null {
  if (!toggles.cot) return null;
  if (provider === "openai") {
    return "Reason through the task internally before answering. Provide only the final answer unless the user explicitly asks for reasoning.";
  }
  if (provider === "google") {
    return "Use the selected thinking level to reason internally before producing the final answer.";
  }
  return "Think carefully through the task before answering. Keep internal reasoning private and return only the requested result.";
}

function progressCheck(toggles: Record<ToggleId, boolean>): string | null {
  return toggles.progressChecks
    ? "For long-running work, audit progress claims against concrete evidence before reporting them."
    : null;
}

function compileAnthropic(
  envelope: PromptEnvelope,
  target: TargetModel,
  resolved: ResolvedCompileOptions
): string {
  const intro = compact([
    resolved.effortDirective,
    reasoningCue("anthropic", resolved.toggles),
    progressCheck(resolved.toggles),
    presetBlock(resolved.preset),
    specialCommandBlock(target, resolved.preset),
  ]);

  if (!resolved.toggles.xmlContainers) {
    return compact([
      intro,
      section("Goal:", envelope.goal),
      section("Context:", envelope.context),
      section("Task:", envelope.request),
      section("Output format:", envelope.expectedFormat),
      section("Constraints:", envelope.limitations),
    ]);
  }

  return compact([
    intro,
    xmlBlock("goal", envelope.goal),
    xmlBlock("context", envelope.context),
    xmlBlock("task", envelope.request),
    xmlBlock("output_format", envelope.expectedFormat),
    xmlBlock("constraints", envelope.limitations),
  ]);
}

function compileGoogle(
  envelope: PromptEnvelope,
  target: TargetModel,
  resolved: ResolvedCompileOptions
): string {
  const limitations = section("Negative constraints:", envelope.limitations);
  const beforeTask = compact([
    resolved.effortDirective,
    reasoningCue("google", resolved.toggles),
    progressCheck(resolved.toggles),
    presetBlock(resolved.preset),
    section("Goal:", envelope.goal),
    section("Context:", envelope.context),
    section("Expected response format:", envelope.expectedFormat),
    resolved.toggles.bottomConstraints ? null : limitations,
  ]);

  return compact([
    beforeTask,
    section("Main task:", envelope.request),
    resolved.toggles.bottomConstraints ? limitations : null,
  ]);
}

function compileOpenAI(
  envelope: PromptEnvelope,
  _target: TargetModel,
  resolved: ResolvedCompileOptions
): string {
  const role = "You are a careful assistant helping complete the user's task accurately and directly.";
  const instructions = compact([
    resolved.effortDirective,
    reasoningCue("openai", resolved.toggles),
    progressCheck(resolved.toggles),
    presetBlock(resolved.preset),
  ]);

  if (!resolved.toggles.markdownHierarchy) {
    return compact([
      section("Role:", role),
      section("Instructions:", instructions),
      section("Goal:", envelope.goal),
      section("Context:", envelope.context),
      section("Task:", envelope.request),
      section("Output format:", envelope.expectedFormat),
      section("Constraints:", envelope.limitations),
    ]);
  }

  return compact([
    section("# Role", role),
    section("## Instructions", instructions),
    section("## Goal", envelope.goal),
    section("## Context", envelope.context),
    section("## Task", envelope.request),
    section("## Output format", envelope.expectedFormat),
    section("## Constraints", envelope.limitations),
  ]);
}

export function compileTargetPrompt(
  envelope: PromptEnvelope,
  target: TargetModel,
  options: CompileOptions
): string {
  const resolved = resolveCompileOptions(target, options);
  if (target.provider === "anthropic") return compileAnthropic(envelope, target, resolved);
  if (target.provider === "google") return compileGoogle(envelope, target, resolved);
  return compileOpenAI(envelope, target, resolved);
}
