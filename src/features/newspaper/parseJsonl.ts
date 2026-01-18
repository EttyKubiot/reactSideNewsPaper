export function parseJsonlLines(raw: string): unknown[] {
  if (!raw) return [];
  const lines = raw.split(/\r?\n/);
  const out: unknown[] = [];
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    try {
      out.push(JSON.parse(trimmed) as unknown);
    } catch {
      // Ignore malformed lines; keep reading.
    }
  }
  return out;
}
