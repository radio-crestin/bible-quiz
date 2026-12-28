import { call } from "./api";

/** Web MCP: the browser's own assistant gets the same tools as ChatGPT or Claude, as the person signed in here. */
interface PageTool {
  name: string;
  description: string;
  inputSchema: unknown;
  annotations: { readOnlyHint: boolean; untrustedContentHint: boolean; consequentialHint: boolean };
  execute(input: unknown): Promise<unknown>;
}
interface ModelContext { registerTool(tool: PageTool, options?: { signal?: AbortSignal }): unknown }
declare global {
  interface Document { modelContext?: ModelContext }
}
interface Offered { name: string; description: string; inputSchema: unknown; readOnly?: boolean; destructive?: boolean }

const watchers = new Set<() => void>();
/** Calls back after an assistant changed a quiz, so that the page shows it. */
export const onToolChange = (tell: () => void) => {
  watchers.add(tell);
  return () => void watchers.delete(tell);
};

export async function offerTools() {
  const context = document.modelContext;
  if (!context) return;
  for (const tool of await call<Offered[]>("GET", "/api/tools"))
    await context.registerTool({
      name: tool.name, description: tool.description, inputSchema: tool.inputSchema,
      annotations: { readOnlyHint: Boolean(tool.readOnly), untrustedContentHint: true, consequentialHint: Boolean(tool.destructive) },
      async execute(input) {
        const answer = await call("POST", `/api/tools/${tool.name}`, input);
        if (!tool.readOnly) watchers.forEach((tell) => tell());
        return answer;
      },
    });
}
