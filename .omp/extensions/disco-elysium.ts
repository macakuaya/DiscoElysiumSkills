import { getAgentDir, type ExtensionAPI } from "@oh-my-pi/pi-coding-agent";
import { claimExtensionLoad, isInjectionMessage, releaseExtensionLoad } from "../../lib/thought-cabinet.ts";
import { registerThoughtExtension, thoughtSeedCandidates, type ThoughtExtensionAdapter } from "../../lib/extension.ts";

type OmpContext = {
  cwd: string;
  agent: { kind: string };
  ui: { notify(message: string, level: "success" | "warning" | "error"): void };
  sessionManager: { buildSessionContext: () => { messages: readonly unknown[] } };
};

type OmpEvent = { reason?: string; prompt?: unknown };

function hasInjectedMessage(ctx: OmpContext): boolean {
  try {
    return ctx.sessionManager.buildSessionContext().messages.some(isInjectionMessage);
  } catch {
    return false;
  }
}

export default function discoElysium(pi: ExtensionAPI) {
  if (!claimExtensionLoad()) return;

  const z = pi.zod;

  pi.setLabel("Disco Elysium Skills");
  pi.on("session_shutdown", () => releaseExtensionLoad());

  const adapter: ThoughtExtensionAdapter<OmpContext, OmpEvent> = {
    agentDir: getAgentDir,
    seedCandidates: () => thoughtSeedCandidates(getAgentDir(), import.meta.url),
    hasInjectedMessage,
    promptFrom: (event) => ("prompt" in event && typeof event.prompt === "string" ? event.prompt : ""),
    skipBeforeStart: (event) => event.reason === "revive",
    skipSessionStart: (ctx) => ctx.agent.kind !== "main",
    log: {
      warn: (message) => pi.logger.warn(message),
      error: (message) => pi.logger.error(message),
    },
    notify: (ctx, message, level) => ctx.ui.notify(message, level),
    textResult: (text) => ({ content: [{ type: "text" as const, text }] }),
    injectionAttribution: "agent",
    schemas: {
      list: z.object({}),
      internalize: z.object({
        name: z.string().describe("Thought name"),
        problem: z.string().describe("What situation or pattern prompted this thought"),
        completion_effect: z.string().describe("The permanent behavioral change"),
        scope: z.enum(["project", "harness", "global"]).optional().describe("Which cabinet to write to (default: project)"),
      }),
      forget: z.object({
        name: z.string().describe("Thought name to remove"),
        scope: z.enum(["project", "harness", "global", "all"]).optional().describe("Which cabinet to remove from. Omit to forget one layer at a time (project first, then harness, then global); \"all\" removes it from every writable cabinet"),
      }),
    },
  };

  registerThoughtExtension(pi, adapter);
}
