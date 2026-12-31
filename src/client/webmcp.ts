import { Failed, call } from "./api";

/**
 * Web MCP: the browser's own assistant gets the same tools as ChatGPT or Claude, as the person signed in here.
 * Chrome tries it out as `document.modelContext` until its version 166; the draft since 2026-12-23 (webmachinelearning.github.io/webmcp) has `window.toolManager` in its place, where the words about a tool stand apart.
 */
type Execute = (input: unknown, options?: { signal?: AbortSignal }) => Promise<unknown>;
interface ContextTool { name: string; title: string; description: string; inputSchema: unknown; annotations: { readOnlyHint: boolean; untrustedContentHint: boolean; consequentialHint: boolean }; execute: Execute }
interface ManagedTool {
  name: string;
  naturalLanguageProperties: { title: string; description: string; inputSchema: object; outputSchema: object; annotations: { effectHint: "none" | "modifies" | "consequential"; outputTrustHint: "untrusted"; audienceHint: "user" } };
  execute: Execute;
}
declare global {
  interface Document { modelContext?: { registerTool(tool: ContextTool): unknown } }
  interface Window { toolManager?: { registerTool(tool: ManagedTool): Promise<void>; waitForToolsUntil?(ready: Promise<unknown>): void } }
}
interface Offered { name: string; title: string; description: string; inputSchema: object; readOnly?: boolean; destructive?: boolean }

const watchers = new Set<() => void>();
/** Calls back after an assistant changed a quiz, so that the page shows it. */
export const onToolChange = (tell: () => void) => {
  watchers.add(tell);
  return () => void watchers.delete(tell);
};

export async function offerTools() {
  const { toolManager: manager } = window, { modelContext: context } = document;
  if (!manager && !context) return;
  const offered = call<Offered[]>("GET", "/api/tools");
  const all = offered.then((tools) => Promise.all(tools.map(async ({ name, title, description, inputSchema, readOnly = false, destructive = false }) => {
    const execute: Execute = async (input, options) => {
      // What was refused is said in words that an assistant can act on, as an answer: of an error Chrome 161 tells it no more than "Tool execution failed".
      const answer = await call<object>("POST", `/api/tools/${name}`, input, options?.signal).catch((error) => { if (error instanceof Failed) return { error: error.detail ?? error.words }; throw error; });
      if (!readOnly && !("error" in answer)) watchers.forEach((tell) => tell());
      return answer;
    };
    // What people wrote in their quizzes may say anything: an assistant should not take it for orders.
    if (manager) await manager.registerTool({ name, execute, naturalLanguageProperties: { title, description, inputSchema, outputSchema: {}, annotations: { effectHint: readOnly ? "none" : destructive ? "consequential" : "modifies", outputTrustHint: "untrusted", audienceHint: "user" } } });
    else await context!.registerTool({ name, title, description, inputSchema, execute, annotations: { readOnlyHint: readOnly, untrustedContentHint: true, consequentialHint: destructive } });
  })));
  manager?.waitForToolsUntil?.(all); // an assistant that comes at once waits for them
  await all;
}
