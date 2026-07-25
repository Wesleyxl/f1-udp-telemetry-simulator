import * as path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export function parseArgs(argv: string[]): Record<string, string | boolean> {
  const out: Record<string, string | boolean> = {};
  for (let i = 0; i < argv.length; i++) {
    const token = argv[i];
    if (!token.startsWith("--")) continue;
    const key = token.slice(2);
    const next = argv[i + 1];
    if (!next || next.startsWith("--")) {
      out[key] = true;
    } else {
      out[key] = next;
      i++;
    }
  }
  return out;
}

export function asString(
  value: string | boolean | undefined,
  fallback: string,
): string {
  if (typeof value === "string" && value.length > 0) return value;
  return fallback;
}

export function asNumber(
  value: string | boolean | undefined,
  fallback: number,
): number {
  if (typeof value !== "string") return fallback;
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

export function asBool(
  value: string | boolean | undefined,
  fallback: boolean,
): boolean {
  if (value === undefined) return fallback;
  if (typeof value === "boolean") return value;
  const v = value.toLowerCase();
  if (v === "false" || v === "0" || v === "no") return false;
  return true;
}

export function recordingsDir(): string {
  return path.join(__dirname, "..", "recordings");
}

export function defaultArecPath(name: string): string {
  const safe = name.replace(/[^a-zA-Z0-9_-]+/g, "-").replace(/^-|-$/g, "");
  return path.join(recordingsDir(), `${safe || "session"}.arec`);
}
