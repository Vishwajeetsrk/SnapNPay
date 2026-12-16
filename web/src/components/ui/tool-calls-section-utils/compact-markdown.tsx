const SECRET_PATTERNS: RegExp[] = [
  /sk-[a-zA-Z0-9_-]{12,}/g,
  /AIza[a-zA-Z0-9_-]{16,}/g,
  /AQ\.[a-zA-Z0-9_.-]{16,}/g,
  /Bearer\s+[a-zA-Z0-9_.-]{16,}/gi,
  /-----BEGIN [A-Z ]+-----[\s\S]*?-----END [A-Z ]+-----/g,
];

const SENSITIVE_KEY_RX = /(api[_-]?key|secret|token|password|credential|private[_-]?key|jwt|authorization)/i;

export function redactSensitiveText(input: string): string {
  let out = String(input || "");
  for (const rx of SECRET_PATTERNS) {
    out = out.replace(rx, "[REDACTED]");
  }
  return out;
}

function sanitizeValue(val: unknown, depth = 0): unknown {
  if (depth > 4) return "[truncated]";
  if (typeof val === "string") return redactSensitiveText(val);
  if (typeof val === "number" || typeof val === "boolean" || val == null) return val;
  if (Array.isArray(val)) return val.slice(0, 12).map((item) => sanitizeValue(item, depth + 1));
  if (typeof val === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      if (SENSITIVE_KEY_RX.test(k)) {
        out[k] = "[REDACTED]";
      } else {
        out[k] = sanitizeValue(v, depth + 1);
      }
    }
    return out;
  }
  return String(val);
}

export function CompactMarkdown({ content }: { content: unknown }) {
  if (content === null || content === undefined || content === "") return null;

  if (typeof content === "string") {
    const clean = redactSensitiveText(content);
    return (
      <div className="whitespace-pre-wrap break-words text-[12px] leading-relaxed text-slate-700">
        {clean}
      </div>
    );
  }

  const cleanObj = sanitizeValue(content);
  if (typeof cleanObj === "object" && cleanObj !== null && !Array.isArray(cleanObj)) {
    const entries = Object.entries(cleanObj as Record<string, unknown>);
    return (
      <div className="grid gap-1 text-[11.5px] text-slate-700">
        {entries.map(([k, v]) => (
          <div key={k} className="flex flex-wrap gap-1.5">
            <span className="font-semibold text-slate-500">{k}:</span>
            <span className="break-all text-slate-800">
              {typeof v === "string" || typeof v === "number" || typeof v === "boolean"
                ? String(v)
                : JSON.stringify(v)}
            </span>
          </div>
        ))}
      </div>
    );
  }

  return (
    <pre className="m-0 max-h-40 overflow-auto whitespace-pre-wrap break-words text-[11.5px] leading-relaxed text-slate-700">
      {JSON.stringify(cleanObj, null, 2)}
    </pre>
  );
}
