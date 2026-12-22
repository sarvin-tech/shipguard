/**
 * Mask a secret so a report never reprints it. Keeps a short, well-known prefix
 * (so you can tell which kind of key it is) and the last 4 characters (so you can
 * match it against your provider's dashboard).
 */
const KNOWN_PREFIXES = [
  "sk_live_", "sk_test_", "rk_live_", "rk_test_", "whsec_", "sk-proj-", "sk-ant-", "sk-",
  "sb_secret_", "ghp_", "gho_", "github_pat_", "AKIA", "xoxb-", "xoxp-", "eyJ",
];

export function maskSecret(secret: string): string {
  if (secret.includes("PRIVATE KEY")) return "-----BEGIN … PRIVATE KEY----- [redacted]";
  const prefix = KNOWN_PREFIXES.find((p) => secret.startsWith(p)) ?? "";
  if (secret.length <= prefix.length + 8) return `${prefix}****`;
  return `${prefix}****${secret.slice(-4)}`;
}

export function maskIn(text: string, secrets: string[]): string {
  let out = text;
  for (const s of secrets) if (s) out = out.split(s).join(maskSecret(s));
  return out;
}
