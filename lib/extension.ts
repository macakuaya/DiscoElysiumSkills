import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  INJECTION_CUSTOM_TYPE,
  parseInternalizeArgs,
  THOUGHTS_CUSTOM_TYPE,
  ThoughtCabinet,
  type ThoughtDraft,
} from "./thought-cabinet.ts";

export type NotifyLevel = "success" | "warning" | "error";

export interface ThoughtExtensionAdapter<Ctx extends { cwd: string }, Event> {
  agentDir(): string;
  seedCandidates(): string[];
  hasInjectedMessage(ctx: Ctx): boolean;
  promptFrom(event: Event): string;
  skipBeforeStart?(event: Event): boolean;
  skipSessionStart?(ctx: Ctx): boolean;
  log: {
    warn(message: string): void;
    error(message: string): void;
  };
  notify(ctx: Ctx, message: string, level: NotifyLevel): void;
  textResult(text: string): unknown;
  schemas: {
    list: unknown;
    internalize: unknown;
    forget: unknown;
  };
  injectionAttribution?: "agent";
}

interface ThoughtExtensionHost<Ctx extends { cwd: string }, Event> {
  on(event: "session_start", handler: (event: unknown, ctx: Ctx) => Promise<void> | void): unknown;
  on(event: "before_agent_start", handler: (event: Event, ctx: Ctx) => Promise<unknown> | unknown): unknown;
  registerTool(tool: unknown): unknown;
  registerCommand(name: string, command: { description: string; handler: (args: string, ctx: Ctx) => Promise<void> }): unknown;
  sendMessage(message: { customType: string; content: string; display: boolean }, options?: { triggerTurn?: boolean }): unknown;
}

interface InternalizeParams {
  name: string;
  problem: string;
  completion_effect: string;
  scope?: "project" | "harness" | "global";
}

interface ForgetParams {
  name: string;
  scope?: "project" | "harness" | "global" | "all";
}

export function thoughtSeedCandidates(agentDir: string, extensionUrl: string): string[] {
  return [
    path.join(path.dirname(fileURLToPath(extensionUrl)), "..", "..", "skills", "de-thought-cabinet", "thoughts.md"),
    path.join(agentDir, "skills", "de-thought-cabinet", "thoughts.md"),
  ];
}

export function registerThoughtExtension<Ctx extends { cwd: string }, Event>(
  host: unknown,
  adapter: ThoughtExtensionAdapter<Ctx, Event>,
): void {
  // Harness ExtensionAPI overloads differ; this is the structural shape the shared wiring uses.
  const pi = host as ThoughtExtensionHost<Ctx, Event>;
  const cabinetFor = (ctx: Ctx) => new ThoughtCabinet(adapter.agentDir(), ctx.cwd);

  pi.on("session_start", async (_event: unknown, ctx: Ctx) => {
    if (adapter.skipSessionStart?.(ctx)) return;
    try {
      const result = await cabinetFor(ctx).seed(adapter.seedCandidates());
      if (result === "no-seed") {
        adapter.log.warn("[disco-elysium] no seed thoughts.md found, skipping global cabinet seeding");
      }
    } catch (err) {
      adapter.log.error(`[disco-elysium] failed to seed global thought cabinet: ${err}`);
    }
  });

  pi.on("before_agent_start", async (event: Event, ctx: Ctx) => {
    if (adapter.skipBeforeStart?.(event)) return;
    try {
      const prompt = adapter.promptFrom(event);
      const content = await cabinetFor(ctx).createInjection(prompt, () => adapter.hasInjectedMessage(ctx));
      if (!content) return;
      const message: Record<string, unknown> = { customType: INJECTION_CUSTOM_TYPE, display: false };
      if (adapter.injectionAttribution) message.attribution = adapter.injectionAttribution;
      message.content = content;
      return { message };
    } catch (err) {
      adapter.log.error(`[disco-elysium] voice injection failed: ${err}`);
    }
  });

  pi.registerTool({
    name: "list_thoughts",
    label: "List Thoughts",
    description: "List all active internalized thoughts, merged from the global, harness, and project thought cabinets.",
    parameters: adapter.schemas.list,
    async execute(_toolCallId: unknown, _params: unknown, _signal: unknown, _onUpdate: unknown, ctx: Ctx) {
      try {
        return adapter.textResult(await cabinetFor(ctx).list());
      } catch (err) {
        return adapter.textResult(`Error listing thoughts: ${err}`);
      }
    },
  });

  pi.registerTool({
    name: "internalize_thought",
    label: "Internalize Thought",
    description: "Internalize a persistent behavioral change into the thought cabinet. Writes to the project cabinet by default; pass scope \"harness\" or \"global\" for another layer.",
    parameters: adapter.schemas.internalize,
    async execute(
      _toolCallId: unknown,
      params: InternalizeParams,
      _signal: unknown,
      _onUpdate: unknown,
      ctx: Ctx,
    ) {
      try {
        const draft: ThoughtDraft = {
          name: params.name,
          problem: params.problem,
          effect: params.completion_effect,
        };
        const result = await cabinetFor(ctx).internalize(params.scope ?? "project", draft);
        return adapter.textResult(result.text);
      } catch (err) {
        return adapter.textResult(`Error internalizing thought: ${err}`);
      }
    },
  });

  pi.registerTool({
    name: "forget_thought",
    label: "Forget Thought",
    description: "Remove an internalized thought by name. Without scope, forgets one layer at a time (project first, then harness, then global). Scope \"all\" removes it from every writable cabinet at once.",
    parameters: adapter.schemas.forget,
    async execute(
      _toolCallId: unknown,
      params: ForgetParams,
      _signal: unknown,
      _onUpdate: unknown,
      ctx: Ctx,
    ) {
      try {
        const result = await cabinetFor(ctx).forget(params.name, params.scope);
        return adapter.textResult(result.text);
      } catch (err) {
        return adapter.textResult(`Error forgetting thought: ${err}`);
      }
    },
  });

  pi.registerCommand("thoughts", {
    description: "Show active internalized thoughts (merged global + harness + project)",
    handler: async (_args: string, ctx: Ctx) => {
      try {
        const content = await cabinetFor(ctx).list();
        pi.sendMessage({ customType: THOUGHTS_CUSTOM_TYPE, content, display: true }, { triggerTurn: false });
      } catch (err) {
        adapter.notify(ctx, `Failed to list thoughts: ${err}`, "error");
      }
    },
  });

  pi.registerCommand("internalize", {
    description: "Internalize a thought (project cabinet): /internalize <name> | <problem> | <completion effect>",
    handler: async (args: string, ctx: Ctx) => {
      const draft = parseInternalizeArgs(args);
      if (!draft) {
        adapter.notify(ctx, "Usage: /internalize <name> | <problem> | <completion effect>", "error");
        return;
      }
      try {
        const result = await cabinetFor(ctx).internalize("project", draft);
        adapter.notify(ctx, result.text, result.ok ? "success" : "error");
      } catch (err) {
        adapter.notify(ctx, `Failed to internalize thought: ${err}`, "error");
      }
    },
  });

  pi.registerCommand("forget-thought", {
    description: "Forget an internalized thought, one layer at a time (project, then harness, then global): /forget-thought <name>",
    handler: async (args: string, ctx: Ctx) => {
      const name = args.trim();
      if (!name) {
        adapter.notify(ctx, "Usage: /forget-thought <name>", "error");
        return;
      }
      try {
        const result = await cabinetFor(ctx).forget(name);
        adapter.notify(ctx, result.text, result.removed ? "success" : "warning");
      } catch (err) {
        adapter.notify(ctx, `Failed to forget thought: ${err}`, "error");
      }
    },
  });
}
