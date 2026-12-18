import { promises as fs } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";

export type LayerName = "global" | "harness" | "project";
export type ThoughtScope = LayerName | "all";
export type InjectionMode = "session" | "prompt" | "off";

export interface Thought {
  name: string;
  effect: string;
  scope: LayerName;
  raw: string;
}

export interface LayerConfig {
  path?: string;
  enabled?: boolean;
  read?: boolean;
  write?: boolean;
}

export interface InjectionConfig {
  mode?: InjectionMode;
  voices?: boolean;
  thoughts?: boolean;
}

export interface CabinetConfig {
  global?: LayerConfig;
  harness?: LayerConfig;
  project?: LayerConfig;
  injection?: InjectionConfig;
}

export interface ResolvedInjection {
  mode: InjectionMode;
  voices: boolean;
  thoughts: boolean;
}

export interface Layer {
  name: LayerName;
  file: string;
  enabled: boolean;
  read: boolean;
  write: boolean;
}

export interface ResolvedCabinet {
  layers: Layer[];
  injection: ResolvedInjection;
}

export interface ThoughtDraft {
  name: string;
  problem: string;
  effect: string;
}

export interface InternalizeResult {
  ok: boolean;
  text: string;
}

export interface ForgetResult {
  text: string;
  removed: boolean;
}

export type SeedResult = "seeded" | "exists" | "skipped" | "no-seed";

const LAYER_ORDER: LayerName[] = ["global", "harness", "project"]; // low -> high precedence
const CABINET_DIR_NAME = ".thought-cabinet";
const THOUGHTS_FILE = "thoughts.md";
const CONFIG_FILE = "disco-elysium.json";
export const INJECTION_CUSTOM_TYPE = "disco-elysium-voices";
export const THOUGHTS_CUSTOM_TYPE = "disco-thoughts";

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

function asBoolean(value: unknown): boolean | undefined {
  return typeof value === "boolean" ? value : undefined;
}

function asLayerConfig(value: unknown): LayerConfig {
  const raw = asRecord(value);
  if (!raw) return {};
  return {
    path: typeof raw.path === "string" ? raw.path : undefined,
    enabled: asBoolean(raw.enabled),
    read: asBoolean(raw.read),
    write: asBoolean(raw.write),
  };
}

function asInjectionConfig(value: unknown): InjectionConfig {
  const raw = asRecord(value);
  if (!raw) return {};
  const mode = raw.mode === "session" || raw.mode === "prompt" || raw.mode === "off" ? raw.mode : undefined;
  return {
    mode,
    voices: asBoolean(raw.voices),
    thoughts: asBoolean(raw.thoughts),
  };
}

function boolOr(value: boolean | undefined, fallback: boolean): boolean {
  return value ?? fallback;
}

function expandHome(value: string): string {
  if (value === "~") return homedir();
  if (value.startsWith("~/")) return path.join(homedir(), value.slice(2));
  return value;
}

function resolveDir(value: string | undefined, fallback: string, base: string): string {
  if (!value) return fallback;
  const expanded = expandHome(value);
  return path.isAbsolute(expanded) ? expanded : path.resolve(base, expanded);
}

export async function loadConfig(agentDir: string): Promise<CabinetConfig> {
  const file = path.join(agentDir, CONFIG_FILE);
  let text: string;
  try {
    text = await fs.readFile(file, "utf8");
  } catch (err) {
    if ((err as { code?: string }).code === "ENOENT") return {};
    throw err;
  }
  const raw = asRecord(JSON.parse(text));
  if (!raw) {
    throw new Error(`${file} must contain a JSON object`);
  }
  return {
    global: asLayerConfig(raw.global),
    harness: asLayerConfig(raw.harness),
    project: asLayerConfig(raw.project),
    injection: asInjectionConfig(raw.injection),
  };
}

export function resolveLayers(agentDir: string, cwd: string, config: CabinetConfig): Layer[] {
  const dirs: Record<LayerName, string> = {
    global: resolveDir(config.global?.path, path.join(homedir(), CABINET_DIR_NAME), homedir()),
    harness: resolveDir(config.harness?.path, path.join(agentDir, CABINET_DIR_NAME), agentDir),
    project: resolveDir(config.project?.path, path.join(cwd, CABINET_DIR_NAME), cwd),
  };
  const layers: Layer[] = [];
  for (const name of LAYER_ORDER) {
    const raw = config[name] ?? {};
    const enabled = boolOr(raw.enabled, true);
    const read = enabled && boolOr(raw.read, true);
    const write = read && boolOr(raw.write, true);
    layers.push({ name, file: path.join(dirs[name], THOUGHTS_FILE), enabled, read, write });
  }
  return layers;
}

export function resolveInjection(config: CabinetConfig): ResolvedInjection {
  const raw = config.injection ?? {};
  return {
    mode: raw.mode ?? "session",
    voices: boolOr(raw.voices, true),
    thoughts: boolOr(raw.thoughts, true),
  };
}

export function isInjectionEntry(entry: unknown): boolean {
  if (!entry || typeof entry !== "object") return false;
  return "type" in entry && entry.type === "custom_message" && "customType" in entry && entry.customType === INJECTION_CUSTOM_TYPE;
}

export function isInjectionMessage(message: unknown): boolean {
  if (!message || typeof message !== "object") return false;
  return "role" in message && message.role === "custom" && "customType" in message && message.customType === INJECTION_CUSTOM_TYPE;
}

const LOAD_GUARD = Symbol.for("disco-elysium.loaded");

export function claimExtensionLoad(): boolean {
  if (Reflect.has(globalThis, LOAD_GUARD)) return false;
  Reflect.set(globalThis, LOAD_GUARD, true);
  return true;
}

export function releaseExtensionLoad(): void {
  Reflect.deleteProperty(globalThis, LOAD_GUARD);
}

export async function loadCabinet(agentDir: string, cwd: string): Promise<ResolvedCabinet> {
  let config: CabinetConfig;
  try {
    config = await loadConfig(agentDir);
  } catch (err) {
    console.error(`[disco-elysium] failed to load config from ${path.join(agentDir, CONFIG_FILE)}: ${err}`);
    config = {};
  }
  return { layers: resolveLayers(agentDir, cwd, config), injection: resolveInjection(config) };
}

const FILE_HEADER = `# Thought Cabinet - Internalized Thoughts

*These thoughts permanently modify behavior. Each Completion Effect is active.*

---

`;

function splitEntries(content: string): { prefix: string; entries: string[] } {
  const parts = content.split(/^### /m);
  return { prefix: parts[0], entries: parts.slice(1).map(p => `### ${p}`) };
}

function entryName(entry: string): string {
  return entry.slice(4).split("\n", 1)[0].trim();
}

async function readThoughtFile(file: string): Promise<{ prefix: string; entries: string[] } | null> {
  try {
    return splitEntries(await fs.readFile(file, "utf8"));
  } catch {
    return null;
  }
}

async function readEntries(file: string): Promise<string[]> {
  return (await readThoughtFile(file))?.entries ?? [];
}

function toThought(entry: string, scope: LayerName): Thought {
  const effect = /\*\*Completion Effect\*\*:\s*(.*)/.exec(entry)?.[1]?.trim() ?? "";
  return { name: entryName(entry), effect, scope, raw: entry };
}

export async function loadMerged(layers: Layer[]): Promise<Thought[]> {
  const merged = new Map<string, Thought>();
  for (const layer of layers) {
    if (!layer.enabled || !layer.read) continue;
    for (const entry of await readEntries(layer.file)) {
      merged.set(entryName(entry).toLowerCase(), toThought(entry, layer.name));
    }
  }
  return [...merged.values()];
}

function formatThoughtLine(thought: Thought): string {
  return `- **${thought.name}** (${thought.scope}): ${thought.effect || thought.raw.trim().split("\n", 1)[0]}`;
}

export function formatThoughts(thoughts: Thought[]): string {
  if (thoughts.length === 0) return "No internalized thoughts yet.";
  return thoughts.map(formatThoughtLine).join("\n");
}

const VOICE_CUES: Array<[string, RegExp]> = [
  ["Logic", /\b(bug|error|fail|why|debug|test|exception|traceback|contradict|hypothes)\w*\b/i],
  ["Perception", /\b(review|diff|typo|off[- ]by[- ]one|inspect|audit|check)\w*\b/i],
  ["Empathy", /\b(confus|unclear|not sure|maybe|frustrat|what do you think|help me understand)\w*\b/i],
  ["Volition", /\b(rabbit hole|scope creep|tangent|too many|overwhelm|focus)\w*\b/i],
  ["Half Light", /\b(delete|drop|deploy|production|secret|token|rm -rf|force[- ]push|irreversible|credential)\w*\b/i],
  ["Interfacing", /\b(cli|api|tool|mcp|ssh|nix|subagent|command)\w*\b/i],
  ["Composure", /\b(chaos|cascad|broken|stuck|multiple errors|failing)\w*\b/i],
  ["Savoir Faire", /\b(design|architecture|naming|elegant|beautiful|refactor|pattern)\w*\b/i],
  ["Authority", /\b(security|anti[- ]pattern|bad practice|unsafe|vulnerab)\w*\b/i],
  ["Pain Threshold", /\b(legacy|god object|undocumented|spaghetti|mess)\w*\b/i],
  ["Encyclopedia", /\b(what is|how does|documentation|reference|recall)\w*\b/i],
  ["Visual Calculus", /\b(data flow|trace|reconstruct|diagram|call graph|stack trace)\w*\b/i],
  ["Inland Empire", /\b(feels? wrong|hunch|gut|smell)\w*\b/i],
  ["Electrochemistry", /\b(eureka|awesome|great|beautiful|celebrate)\w*\b/i],
];

function detectVoices(prompt: string): string[] {
  const found: string[] = [];
  for (const [name, cue] of VOICE_CUES) {
    if (!found.includes(name) && cue.test(prompt)) found.push(name);
  }
  return found;
}

const VOICE_GATE_PROMPT = `# Disco Elysium Skill Voices
24 inner voices. Master sheet: de-system skill; per-skill: de-<name> skill.

## Voice gate
Every user turn MUST open with at least one voice line, before any tool call or answer. Copy the shape exactly, including the brackets and the space after the closing bracket:
\`[<emoji> <NAME> - <Difficulty>] <in-character line>\`

Emoji by attribute: 🔵 INTELLECT (Logic, Encyclopedia, Rhetoric, Drama, Conceptualization, Visual Calculus), 🟣 PSYCHE (Volition, Inland Empire, Empathy, Authority, Esprit de Corps, Suggestion), 🔴 PHYSIQUE (Endurance, Pain Threshold, Physical Instrument, Electrochemistry, Shivers, Half Light), 🟡 MOTORICS (Hand/Eye Coordination, Perception, Reaction Speed, Savoir Faire, Interfacing, Composure). Never substitute another emoji or drop the brackets.
Difficulty is confidence: Trivial 99%+, Easy 90%+, Medium 70-90%, Challenging 50-70%, Heroic 30-50%, Legendary <30%.

| Cue | Voice |
| --- | --- |
| bug, failing test, "why", contradiction | Logic |
| review, diff, typo, off-by-one | Perception |
| vague or frustrated user, unclear intent | Empathy |
| rabbit hole, scope creep, too many options | Volition |
| delete, deploy, secret, irreversible action | Half Light |
| CLI, API, tool, MCP, SSH, subagent | Interfacing |
| cascading failures, chaos, stuck | Composure |
| naming, design, refactor, elegance | Savoir Faire |
| security, anti-pattern, bad practice | Authority |
| legacy code, god object, spaghetti | Pain Threshold |

Other voices fire when their skill description clearly fits; read the de-system skill for the full map.
Pick the best-fitting voice; if none fits, use [🟡 REACTION SPEED - Trivial]. Add more voices when they clearly fit; there is no cap. Put the voices first, then work immediately.`;

export function buildInjection(
  thoughts: Thought[],
  prompt: string,
  include: { voices?: boolean; thoughts?: boolean } = {},
): string {
  const voices = include.voices ?? true;
  const includeThoughts = include.thoughts ?? true;
  if (!voices && !includeThoughts) return "";
  const parts: string[] = [];
  if (voices) parts.push(VOICE_GATE_PROMPT);
  if (includeThoughts) {
    const lines = thoughts.map(formatThoughtLine);
    parts.push(`## Active Internalized Thoughts\n${lines.length > 0 ? lines.join("\n") : "None internalized yet."}`);
  }
  if (voices) {
    const likely = detectVoices(prompt);
    if (likely.length > 0) parts.push(`\nLikely voices this turn: ${likely.join(", ")}. Start with the best fit.`);
  }
  return parts.join("\n");
}

async function upsertThoughtFile(file: string, draft: ThoughtDraft): Promise<void> {
  const split = await readThoughtFile(file);
  const prefix = split?.prefix ?? FILE_HEADER;
  const key = draft.name.toLowerCase();
  const entries = (split?.entries ?? []).filter(e => entryName(e).toLowerCase() !== key);
  const today = new Date().toISOString().slice(0, 10);
  if (entries.length > 0 && !entries[entries.length - 1].endsWith("\n\n")) entries.push("\n");
  entries.push(`### ${draft.name}\n- **Internalized**: ${today}\n- **Problem**: ${draft.problem}\n- **Completion Effect**: ${draft.effect}\n`);
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, prefix + entries.join(""), "utf8");
}

async function removeThoughtFile(file: string, name: string): Promise<string | null> {
  const split = await readThoughtFile(file);
  if (!split) return null;
  const key = name.toLowerCase();
  const kept: string[] = [];
  const removed: string[] = [];
  for (const entry of split.entries) {
    const entryTitle = entryName(entry);
    if (entryTitle.toLowerCase() === key) removed.push(entryTitle);
    else kept.push(entry);
  }
  if (removed.length === 0) return null;
  await fs.writeFile(file, split.prefix + kept.join(""), "utf8");
  return removed.join(", ");
}

async function layerHasThought(layer: Layer, key: string): Promise<boolean> {
  if (!layer.enabled || !layer.read) return false;
  return (await readEntries(layer.file)).some(e => entryName(e).toLowerCase() === key);
}

function findLayer(layers: Layer[], name: LayerName): Layer | undefined {
  return layers.find(layer => layer.name === name);
}

export async function internalizeThought(
  layers: Layer[],
  scope: LayerName,
  draft: ThoughtDraft,
): Promise<InternalizeResult> {
  const layer = findLayer(layers, scope);
  if (!layer) return { ok: false, text: `Unknown cabinet "${scope}".` };
  if (!layer.enabled || !layer.read) return { ok: false, text: `Cannot write to ${scope} cabinet: disabled.` };
  if (!layer.write) return { ok: false, text: `Cannot write to ${scope} cabinet: read-only (${layer.file}).` };
  await upsertThoughtFile(layer.file, draft);
  return { ok: true, text: `Thought internalized. Completion effect now active. (${scope}: ${layer.file})` };
}

async function forgetFromAllLayers(layers: Layer[], name: string): Promise<ForgetResult> {
  const key = name.toLowerCase();
  const removed: string[] = [];
  const skipped: string[] = [];
  for (const layer of layers) {
    if (!(await layerHasThought(layer, key))) continue;
    if (!layer.write) {
      skipped.push(`${layer.name} (${layer.file})`);
      continue;
    }
    const r = await removeThoughtFile(layer.file, name);
    if (r) removed.push(`${r} (${layer.name}: ${layer.file})`);
  }
  if (removed.length === 0 && skipped.length === 0) {
    return { text: `No thought named "${name}" found.`, removed: false };
  }
  if (removed.length === 0) {
    return { text: `Cannot forget "${name}" from read-only: ${skipped.join(", ")}.`, removed: false };
  }
  const suffix = skipped.length > 0 ? `; skipped read-only: ${skipped.join(", ")}` : "";
  return { text: `Forgot: ${removed.join("; ")}${suffix}`, removed: true };
}

async function forgetFromLayer(layer: Layer | undefined, scope: LayerName, name: string): Promise<ForgetResult> {
  if (!layer) return { text: `Unknown cabinet "${scope}".`, removed: false };
  if (!layer.enabled || !layer.read) return { text: `Cannot access ${scope} cabinet: disabled.`, removed: false };
  if (!layer.write) return { text: `Cannot modify ${scope} cabinet: read-only (${layer.file}).`, removed: false };
  const r = await removeThoughtFile(layer.file, name);
  return r
    ? { text: `Forgot: ${r} (${scope}: ${layer.file})`, removed: true }
    : { text: `No thought named "${name}" found in ${scope} cabinet.`, removed: false };
}

async function forgetOneLayer(layers: Layer[], name: string): Promise<ForgetResult> {
  const key = name.toLowerCase();
  for (let i = layers.length - 1; i >= 0; i--) {
    const layer = layers[i];
    if (!(await layerHasThought(layer, key))) continue;
    if (!layer.write) {
      return { text: `Cannot forget "${name}": ${layer.name} cabinet is read-only (${layer.file}).`, removed: false };
    }
    const r = await removeThoughtFile(layer.file, name);
    if (!r) continue;
    const shadows: LayerName[] = [];
    for (let j = 0; j < i; j++) {
      if (await layerHasThought(layers[j], key)) shadows.push(layers[j].name);
    }
    const note = shadows.length > 0
      ? ` — lower-layer copy in ${shadows.join(", ")} is now exposed; call again to forget it too.`
      : ".";
    return { text: `Forgot: ${r} (${layer.name}: ${layer.file})${note}`, removed: true };
  }
  return { text: `No thought named "${name}" found.`, removed: false };
}

export async function forgetThought(
  layers: Layer[],
  name: string,
  scope?: ThoughtScope,
): Promise<ForgetResult> {
  if (scope === "all") return forgetFromAllLayers(layers, name);
  if (scope) return forgetFromLayer(findLayer(layers, scope), scope, name);
  return forgetOneLayer(layers, name);
}

export async function ensureSeedThoughts(
  layers: Layer[],
  seedCandidates: string[],
): Promise<SeedResult> {
  const global = findLayer(layers, "global");
  if (!global || !global.enabled || !global.read || !global.write) return "skipped";
  try {
    await fs.access(global.file);
    return "exists";
  } catch {
    // seed below
  }
  let seed: string | null = null;
  for (const candidate of seedCandidates) {
    try {
      await fs.access(candidate);
      seed = candidate;
      break;
    } catch {
      // try the next candidate
    }
  }
  if (!seed) return "no-seed";
  await fs.mkdir(path.dirname(global.file), { recursive: true });
  await fs.copyFile(seed, global.file);
  // Nix store seeds are read-only and copyFile preserves that mode; the cabinet must stay writable.
  await fs.chmod(global.file, 0o644);
  return "seeded";
}

export function parseInternalizeArgs(args: string): ThoughtDraft | null {
  const parts = args.split("|").map(s => s.trim()).filter(s => s.length > 0);
  if (parts.length < 3) return null;
  const [name, problem, effect] = parts;
  return { name, problem, effect };
}

export class ThoughtCabinet {
  private readonly agentDir: string;
  private readonly cwd: string;

  constructor(agentDir: string, cwd: string) {
    this.agentDir = agentDir;
    this.cwd = cwd;
  }

  async seed(seedCandidates: string[]): Promise<SeedResult> {
    const { layers } = await loadCabinet(this.agentDir, this.cwd);
    return ensureSeedThoughts(layers, seedCandidates);
  }

  async createInjection(prompt: string, alreadyInjected: () => boolean): Promise<string | null> {
    const { layers, injection } = await loadCabinet(this.agentDir, this.cwd);
    if (injection.mode === "off") return null;
    if (injection.mode === "session" && alreadyInjected()) return null;
    const thoughts = await loadMerged(layers);
    const content = buildInjection(thoughts, prompt, { voices: injection.voices, thoughts: injection.thoughts });
    return content || null;
  }

  async list(): Promise<string> {
    const { layers } = await loadCabinet(this.agentDir, this.cwd);
    return formatThoughts(await loadMerged(layers));
  }

  async internalize(scope: LayerName, draft: ThoughtDraft): Promise<InternalizeResult> {
    const { layers } = await loadCabinet(this.agentDir, this.cwd);
    return internalizeThought(layers, scope, draft);
  }

  async forget(name: string, scope?: ThoughtScope): Promise<ForgetResult> {
    const { layers } = await loadCabinet(this.agentDir, this.cwd);
    return forgetThought(layers, name, scope);
  }
}
