import type { ToolDef } from "./types";

const tools = new Map<string, ToolDef>();

export function registerTool(def: ToolDef): void {
  tools.set(def.id, def);
}

export function getTool(id: string): ToolDef | undefined {
  return tools.get(id);
}

export function listTools(): ToolDef[] {
  return [...tools.values()];
}
