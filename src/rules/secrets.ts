import { isEnvFile, isEnvTemplate } from "../files.js";
import { maskIn, maskSecret } from "../mask.js";
import { lineAt, position, trimSnippet } from "../text.js";
import type { Finding, Rule, Severity, SourceFile } from "../types.js";

interface SecretPattern {
  id: string;
  label: string;
  regex: RegExp;
  severity: Severity;
  fix: string;
  /** Optional extra check on the matched value. */
  accept?: (value: string) => boolean;
}

const ROTATE = "Rotate (revoke and re-create) the key in the provider's dashboard, then load it from a server-side environment variable.";

function jwtRole(token: string): string | null {
  const payload = token.split(".")[1];
  if (!payload) return null;
  try {
    const json = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as { role?: unknown };
    return typeof json.role === "string" ? json.role : null;
  } catch {
    return null;
  }
}

export const SECRET_PATTERNS: SecretPattern[] = [
  {
    id: "supabase-service-role",
    label: "Supabase service_role key",
    regex: /\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g,
    accept: (v) => jwtRole(v) === "service_role",
    severity: "critical",
    fix: "The service_role key bypasses row level security. Keep it only in server code (API routes, edge functions); the browser should use the anon/publishable key. " + ROTATE,
  },
  {
    id: "supabase-secret-key",
    label: "Supabase secret key",
    regex: /\bsb_secret_[A-Za-z0-9_-]{20,}/g,
    severity: "critical",
    fix: "Secret keys bypass row level security. Use them only on the server. " + ROTATE,
  },
  {
    id: "stripe-live-secret",
    label: "Stripe live secret key",
    regex: /\b[rs]k_live_[0-9a-zA-Z]{20,}/g,
    severity: "critical",
    fix: "Anyone with this key can act on your live Stripe account. " + ROTATE,
  },
  {
    id: "stripe-test-secret",
    label: "Stripe test secret key",
    regex: /\b[rs]k_test_[0-9a-zA-Z]{20,}/g,
    severity: "medium",
    fix: "Test keys cannot move real money but do expose your test data and settings. Move it to a server-side environment variable.",
  },
  {
    id: "stripe-webhook-secret",
    label: "Stripe webhook signing secret",
    regex: /\bwhsec_[0-9a-zA-Z]{20,}/g,
    severity: "high",
    fix: "With the signing secret, anyone can forge webhook events your app will trust. " + ROTATE,
  },
  {
    id: "openai-key",
    label: "OpenAI API key",
    regex: /\bsk-(?:proj-|svcacct-|admin-)?[A-Za-z0-9_-]{20,}T3BlbkFJ[A-Za-z0-9_-]{16,}|\bsk-proj-[A-Za-z0-9_-]{40,}/g,
    severity: "critical",
    fix: "API keys are billed to you; a leaked key can run up usage. Call the API from your server only. " + ROTATE,
  },
  {
    id: "anthropic-key",
    label: "Anthropic API key",
    regex: /\bsk-ant-(?:api|admin)\d{2}-[A-Za-z0-9_-]{40,}/g,
    severity: "critical",
    fix: "API keys are billed to you. Call the API from your server only. " + ROTATE,
  },
  {
    id: "private-key",
    label: "Private key",
    regex:
      /-----BEGIN (?:RSA |EC |DSA |OPENSSH |PGP |ENCRYPTED )?PRIVATE KEY(?: BLOCK)?-----(?:(?:\\n|[A-Za-z0-9+/=\s])*?-----END (?:RSA |EC |DSA |OPENSSH |PGP |ENCRYPTED )?PRIVATE KEY(?: BLOCK)?-----)?/g,
    severity: "critical",
    fix: "Private keys (including Firebase/Google service-account JSON) give full access to whatever they sign for. Remove the file from the repo, add it to .gitignore and create a new key.",
  },
  {
    id: "github-token",
    label: "GitHub token",
    regex: /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{36}\b|\bgithub_pat_[A-Za-z0-9_]{50,}/g,
    severity: "high",
    fix: ROTATE,
  },
  {
    id: "aws-access-key",
    label: "AWS access key ID",
    regex: /\bAKIA[0-9A-Z]{16}\b/g,
    severity: "high",
    fix: "Deactivate the access key in IAM and use a role or a server-side secret store instead.",
  },
];

const PLACEHOLDER = /x{5,}|your[_-]?|example|placeholder|dummy|changeme|redacted|\*{3}|\.\.\.|<[^>]*>/i;

const PUBLIC_HINT = /NEXT_PUBLIC_|VITE_|EXPO_PUBLIC_|REACT_APP_|NUXT_PUBLIC_|GATSBY_/;
const PUBLIC_PREFIX = /^(?:NEXT_PUBLIC_|VITE_|EXPO_PUBLIC_|REACT_APP_|PUBLIC_|NUXT_PUBLIC_|GATSBY_)/;
const SENSITIVE_NAME = /SECRET|SERVICE_ROLE|SERVICE_KEY|PRIVATE|PASSWORD|OPENAI|ANTHROPIC|DATABASE_URL|DB_URL|(?:^|_)SK(?:_|$)/;
/** Feature flags and settings that merely mention a sensitive word (NEXT_PUBLIC_DISABLE_EMAIL_PASSWORD_SIGNIN). */
const FLAG_NAME = /DISABLE|ENABLE|SHOW|HIDE|ALLOW|FEATURE|FLAG|LENGTH|(?:^|_)(?:MIN|MAX)_|POLICY|RESET|FORGOT|SIGN_?IN|SIGN_?UP|LOGIN|_URL$|_PAGE$|_PATH$|_ROUTE$/;

/** Unit-test files and test fixture folders. */
export const TEST_PATH = /(?:^|\/)(?:__tests__|__mocks__|__fixtures__|test|tests|spec|e2e)\/|\.(?:test|spec)\.[cm]?[jt]sx?$|_test\.(?:go|py)$|(?:^|\/)test_[^/]*\.py$/;

export function isClientFile(file: SourceFile): boolean {
  if (/^\s*["']use client["']/m.test(file.content)) return true;
  if (/\.(?:html|vue|svelte)$/.test(file.path)) return true;
  if (/(?:^|\/)(?:public|static|components|hooks|client)\//.test(file.path)) return true;
  if (/(?:^|\/)pages\//.test(file.path) && !/(?:^|\/)pages\/api\//.test(file.path)) return true;
  return false;
}

/** Cheap pre-check: every pattern above starts with one of these. Skips most files in one pass. */
const ANY_PREFIX = /eyJ|sb_secret_|[rs]k_(?:live|test)_|whsec_|\bsk-|PRIVATE KEY|\bgh[pousr]_|github_pat_|AKIA/;

function findSecrets(text: string): { pattern: SecretPattern; value: string; index: number }[] {
  const hits: { pattern: SecretPattern; value: string; index: number }[] = [];
  if (!ANY_PREFIX.test(text)) return hits;
  for (const pattern of SECRET_PATTERNS) {
    for (const m of text.matchAll(pattern.regex)) {
      const value = m[0];
      if (PLACEHOLDER.test(value)) continue;
      if (pattern.accept && !pattern.accept(value)) continue;
      hits.push({ pattern, value, index: m.index ?? 0 });
    }
  }
  return hits;
}

const CREDENTIAL_NAME =
  /SECRET|PASSWORD|PASSWD|PRIVATE_KEY|TOKEN|API_?KEY|ACCESS_KEY|SERVICE_ROLE|SERVICE_KEY|DATABASE_URL|DB_URL|MONGO(?:DB)?_URI|REDIS_URL|CONNECTION_STRING/;
const NOT_CREDENTIAL_NAME = /PUBLISHABLE|ANON_KEY|_URL_PUBLIC|TOKEN_(?:EXPIRY|EXPIRES|TTL|LIFETIME)|_(?:LENGTH|ROUNDS|TTL)$/;
const URL_NAME = /_URL$|_URI$|CONNECTION_STRING/;
const LOCAL_HOST = /^(?:localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\]|host\.docker\.internal|[A-Za-z0-9_-]+)$/; // no dot = docker service name

function looksReal(name: string, value: string): boolean {
  if (value.length < 8 || PLACEHOLDER.test(value) || /^\$\{?[A-Z_]/.test(value)) return false;
  if (/^(?:true|false|null|none|\d+)$/i.test(value)) return false;
  if (URL_NAME.test(name)) {
    // a connection string is only a secret if it carries a password for a non-local host
    const m = /^[a-z][a-z0-9+.-]*:\/\/[^:/@\s]+:([^@\s]+)@([^:/?\s]+)/i.exec(value);
    if (!m) return false;
    return !LOCAL_HOST.test(m[2] ?? "");
  }
  return true;
}

export interface EnvSecretLine {
  line: number;
  name: string;
}

/**
 * Lines of an env file that hold something worth protecting: a value in a known
 * secret format, or a credential-named variable with a real-looking value.
 * Public keys (anon, publishable), placeholders and local-only connection strings don't count.
 */
export function envSecretLines(content: string): EnvSecretLine[] {
  const out: EnvSecretLine[] = [];
  content.split(/\r?\n/).forEach((raw, i) => {
    const m = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/.exec(raw);
    if (!m) return;
    const name = m[1] ?? "";
    const value = (m[2] ?? "").trim().replace(/\s+#.*$/, "").replace(/^["']|["']$/g, "");
    if (!value) return;
    const known = findSecrets(value).length > 0;
    const named = CREDENTIAL_NAME.test(name.toUpperCase()) && !NOT_CREDENTIAL_NAME.test(name.toUpperCase()) && looksReal(name.toUpperCase(), value);
    if (known || named) out.push({ line: i + 1, name });
  });
  return out;
}

/** Everything that looks like a secret in a string; used to mask snippets everywhere. */
export function secretValuesIn(text: string): string[] {
  return findSecrets(text).map((h) => h.value);
}

function scanEnvFile(file: SourceFile): Finding[] {
  const out: Finding[] = [];
  const template = isEnvTemplate(file.path);
  const lines = file.content.split(/\r?\n/);
  lines.forEach((raw, i) => {
    const m = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/.exec(raw);
    if (!m) return;
    const name = m[1] ?? "";
    const value = (m[2] ?? "").trim().replace(/^["']|["']$/g, "");
    const secrets = findSecrets(value);
    const snippet = trimSnippet(maskIn(raw, secrets.map((s) => s.value)));
    const isPublic = PUBLIC_PREFIX.test(name);

    if (isPublic && (secrets.length > 0 || (SENSITIVE_NAME.test(name) && value && !PLACEHOLDER.test(value)))) {
      out.push({
        ruleId: "secrets/public-env",
        severity: "critical",
        title: `Secret in a browser-exposed env var (${name})`,
        file: file.path,
        line: i + 1,
        column: 1,
        why: `Variables starting with ${PUBLIC_PREFIX.exec(name)?.[0]} are inlined into the JavaScript bundle at build time, so anyone who opens your site can read this value.`,
        fix: "Rename it without the public prefix, read it only in server code, and rotate the value since it may already have shipped.",
        snippet,
      });
      return;
    }
    if (template) {
      for (const s of secrets) {
        out.push({
          ruleId: `secrets/${s.pattern.id}`,
          severity: "high",
          title: `${s.pattern.label} in an env template`,
          file: file.path,
          line: i + 1,
          column: 1,
          why: "Env templates are meant to be committed, so a real value here ends up in git history.",
          fix: "Replace it with a placeholder and rotate the real key.",
          snippet,
        });
      }
    }
  });
  return out;
}

export const secretsRule: Rule = {
  id: "secrets",
  title: "Hardcoded secrets",
  description:
    "API keys, service-role keys and private keys in source files, and secrets placed in browser-exposed env vars (NEXT_PUBLIC_, VITE_, ...).",
  run(ctx) {
    const findings: Finding[] = [];
    for (const file of ctx.files) {
      if (isEnvFile(file.path)) {
        findings.push(...scanEnvFile(file));
        continue;
      }
      if (file.path.endsWith(".gitignore")) continue;

      const client = isClientFile(file);
      const testFile = TEST_PATH.test(file.path);
      const hits = findSecrets(file.content);
      const allValues = hits.map((h) => h.value);
      for (const h of hits) {
        const { line, column } = position(file.content, h.index);
        findings.push({
          ruleId: `secrets/${h.pattern.id}`,
          severity: testFile ? "low" : client ? "critical" : h.pattern.severity,
          title: testFile
            ? `${h.pattern.label} in a test file (check it is a fake)`
            : client
              ? `${h.pattern.label} in client-side code`
              : `${h.pattern.label} hardcoded in source`,
          file: file.path,
          line,
          column,
          why: client
            ? `This file is bundled for the browser, so the key (${maskSecret(h.value)}) is visible to every visitor.`
            : `Anything committed to the repo is visible to everyone with access to it, including its full history. Found ${maskSecret(h.value)}.`,
          fix: h.pattern.fix,
          snippet: trimSnippet(maskIn(lineAt(file.content, line), allValues)),
        });
      }

      // code that reads a sensitive value through a public env var name
      const seen = new Set<string>();
      if (!PUBLIC_HINT.test(file.content)) continue;
      for (const m of file.content.matchAll(/\b((?:NEXT_PUBLIC_|VITE_|EXPO_PUBLIC_|REACT_APP_|NUXT_PUBLIC_|GATSBY_)[A-Z0-9_]+)/g)) {
        const name = m[1] ?? "";
        if (!SENSITIVE_NAME.test(name) || FLAG_NAME.test(name) || seen.has(name)) continue;
        seen.add(name);
        const { line, column } = position(file.content, m.index ?? 0);
        findings.push({
          ruleId: "secrets/public-env",
          severity: "high",
          title: `Sensitive value read from a public env var (${name})`,
          file: file.path,
          line,
          column,
          why: "Public-prefixed env vars are embedded in the client bundle. A name like this usually means a server secret is being shipped to the browser.",
          fix: "Use a non-public variable and move the code that needs it into a server route or server action.",
          snippet: trimSnippet(maskIn(lineAt(file.content, line), allValues)),
        });
      }
    }
    return findings;
  },
};
