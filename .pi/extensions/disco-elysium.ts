import { getAgentDir, type AgentToolResult, type ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";
import { claimExtensionLoad, isInjectionEntry, releaseExtensionLoad } from "../../lib/thought-cabinet.ts";
import { registerThoughtExtension, thoughtSeedCandidates, type ThoughtExtensionAdapter } from "../../lib/extension.ts";

type PiContext = {
  cwd: string;
  ui: { notify(message: string, level: "info" | "warning" | "error"): void };
  sessionManager: { buildContextEntries: () => readonly unknown[] };
};

type PiEvent = { messageType: "user"; prompt: string } | { messageType: "custom" };

function textResult(text: string): AgentToolResult<undefined> {
  return { content: [{ type: "text", text }], details: undefined };
}

function hasInjectedMessage(ctx: PiContext): boolean {
  try {
    return ctx.sessionManager.buildContextEntries().some(isInjectionEntry);
  } catch {
    return false;
  }
}

const adapter: ThoughtExtensionAdapter<PiContext, PiEvent> = {
  agentDir: getAgentDir,
  seedCandidates: () => thoughtSeedCandidates(getAgentDir(), import.meta.url),
  hasInjectedMessage,
  promptFrom: (event) => (event.messageType === "user" ? event.prompt : ""),
  log: {
    warn: (message) => console.warn(message),
    error: (message) => console.error(message),
  },
  notify: (ctx, message, level) => ctx.ui.notify(message, level === "success" ? "info" : level),
  textResult,
  schemas: {
    list: Type.Object({}),
    internalize: Type.Object({
      name: Type.String({ description: "Thought name" }),
      problem: Type.String({ description: "What situation or pattern prompted this thought" }),
      completion_effect: Type.String({ description: "The permanent behavioral change" }),
      scope: Type.Optional(Type.Union([Type.Literal("project"), Type.Literal("harness"), Type.Literal("global")], { description: "Which cabinet to write to (default: project)" })),
    }),
    forget: Type.Object({
      name: Type.String({ description: "Thought name to remove" }),
      scope: Type.Optional(Type.Union([Type.Literal("project"), Type.Literal("harness"), Type.Literal("global"), Type.Literal("all")], { description: "Which cabinet to remove from. Omit to forget one layer at a time (project first, then harness, then global); \"all\" removes it from every writable cabinet" })),
    }),
  },
};

export default function discoElysium(pi: ExtensionAPI) {
  if (!claimExtensionLoad()) return;
  pi.on("session_shutdown", () => releaseExtensionLoad());
  registerThoughtExtension(pi, adapter);
}
