// ============================================================
// Regex Escaping & Log Secret Redaction Helpers
// ============================================================

export function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

const SENSITIVE_KEY_PATTERN =
  /password|secret|token|hash|authorization|cookie|apikey|api_key|mfasecret/i;

export function redactSensitiveFields<T>(input: T): T {
  if (!input || typeof input !== 'object') return input;
  if (Array.isArray(input)) {
    return input.map((item) => redactSensitiveFields(item)) as unknown as T;
  }
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(input as Record<string, unknown>)) {
    if (SENSITIVE_KEY_PATTERN.test(k)) {
      out[k] = '[REDACTED]';
    } else if (v && typeof v === 'object' && !(v instanceof Date)) {
      out[k] = redactSensitiveFields(v);
    } else {
      out[k] = v;
    }
  }
  return out as T;
}
