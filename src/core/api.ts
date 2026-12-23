/** Shapes shared by the browser and the server. */
export const TOOLS = ['explain', 'docs', 'errors', 'diff', 'readme'] as const;
export type Tool = (typeof TOOLS)[number];

export const MAX_INPUT = 40_000;
export const MIN_PASSWORD = 10;

export interface RunRequest {
  tool: Tool;
  input: string;
  filename?: string;
  /** Extra material. For errors, this is the code around the failing line. */
  context?: string;
  /** What the person wants to know, in their own words. */
  question?: string;
  save?: boolean;
}
export interface User {
  id: string;
  email: string;
}
export interface Session {
  user: User | null;
  ai: { available: boolean; model: string | null; dailyLimit: number; remaining: number | null };
}
export interface RunSummary {
  id: string;
  tool: Tool;
  title: string;
  createdAt: string;
}
export interface Run extends RunSummary {
  input: string;
  output: string;
  model: string;
}
export type RunEvent =
  | { type: 'start'; model: string; redacted: number }
  | { type: 'text'; text: string }
  | { type: 'done'; id: string | null; remaining: number; cutOff: boolean }
  | { type: 'error'; message: string };
