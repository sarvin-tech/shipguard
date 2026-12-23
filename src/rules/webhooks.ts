import { blankComments, lineAt, position, trimSnippet } from "../text.js";
import type { Finding, Rule, SourceFile } from "../types.js";
import { isClientFile } from "./secrets.js";

const CODE = /\.(?:[cm]?[jt]sx?)$/;
const HANDLER = /export\s+(?:async\s+)?function\s+POST\b|export\s+const\s+POST\b|export\s+default\b|\b(?:app|router|server|api|route|routes|hono|fastify)\s*\.post\s*\(|onRequest\s*\(|Deno\.serve\s*\(|\bserve\s*\(/;
/** Pages, layouts, React components, hooks, email templates and config files: about webhooks, not receivers. */
const NOT_RECEIVER =
  /(?:^|\/)(?:page|layout|template|loading|error|not-found|default)\.[cm]?[jt]sx?$|(?:^|\/)use[-A-Z][\w-]*\.[cm]?[jt]sx?$|(?:^|\/)(?:emails?|templates?|middleware)\/|(?:^|\/)middleware\.[cm]?[jt]s$|\.config\.[cm]?[jt]s$/;
/**
 * Verification handed to an SDK or a helper: `bot.webhooks.slack(req.raw)`, or the signature header
 * read and passed on, e.g. `webhookHandler(body, req.headers.get("stripe-signature"))`.
 */
const DELEGATED = /\.webhooks?\s*\.\s*\w+\s*\(|\bhandleWebhook\w*\s*\(\s*\w+[\s\S]{0,80}signature/i;
const SIGNATURE_HEADER = /(?:headers\.get|headers\[|header)\s*\(?\s*['"][\w-]*signature[\w-]*['"]/i;

interface Provider {
  name: string;
  detect: RegExp;
  verified: RegExp;
  fix: string;
}

const PROVIDERS: Provider[] = [
  {
    name: "Stripe",
    detect: /stripe/i,
    verified: /constructEvent(?:Async)?\s*\(/,
    fix: "Read the raw body and call stripe.webhooks.constructEvent(rawBody, req.headers['stripe-signature'], process.env.STRIPE_WEBHOOK_SECRET) before trusting the event.",
  },
  {
    name: "Twilio",
    detect: /twilio/i,
    verified: /validateRequest(?:WithBody)?\s*\(|validateExpressRequest\s*\(|twilio\.webhook\s*\(/,
    fix: "Check the X-Twilio-Signature header with twilio.validateRequest(authToken, signature, url, params).",
  },
  {
    name: "GitHub",
    detect: /x-github-event|x-hub-signature|@octokit\/webhooks|github/i,
    verified: /\.verify(?:AndReceive)?\s*\(|verifyWebhookSignature|x-hub-signature-256[\s\S]*timingSafeEqual|timingSafeEqual[\s\S]*x-hub-signature-256/i,
    fix: "Compute an HMAC-SHA256 of the raw body with your webhook secret and compare it to X-Hub-Signature-256 using crypto.timingSafeEqual (or use @octokit/webhooks verify()).",
  },
];

/** Any recognisable signature check: an HMAC, a library verify() call, WebCrypto verify. */
const GENERIC_VERIFIED =
  /createHmac\s*\(|\.verify\s*\(|subtle\.verify\s*\(|\bverify[A-Z_]\w*\s*\(|validate\w*(?:Signature|Token|Request|Webhook)\w*\s*\(|(?:token|secret|clientState)\w*\s*!==?\s*[\w.]+|!==?\s*[\w.]*(?:TOKEN|SECRET|clientState)\b/;
const CONSTANT_TIME = /timingSafeEqual|subtle\.verify|\.verify\s*\(|(?:secure|safe|constantTime|timingSafe)Compare|safeEqual/i;
/** Routes that manage webhook settings for a signed-in user, not ones that receive events. */
const USER_AUTH =
  /getServerSession|getSession\s*\(|auth\s*\(\s*\)|currentUser\s*\(|getUser\s*\(|requireAuth|withAuth|isAuthenticated|throwIfNo\w*Access|clerkClient|getAuth\s*\(|\bauth\s*:\s*['"]|\bauthenticat\w*|\bwith(?:Admin|Session|User)\w*\s*\(|headers\.authorization|['"]authorization['"]|\bBearer\b/;
const MANAGEMENT_PATH = /\[[^\]]+\]\/webhooks?(?:\/|\.|$)|:\w+\/webhooks?\b/i;

/** `const sig = req.headers.get("stripe-signature")` followed by `someHelper(body, sig)` (not a log call). */
function passesSignatureOn(code: string): boolean {
  if (!SIGNATURE_HEADER.test(code)) return false;
  for (const m of code.matchAll(/(?:const|let|var)\s+(\w+)\s*=\s*[^;\n]*signature[^;\n]*/gi)) {
    const name = m[1] ?? "";
    const after = code.slice((m.index ?? 0) + m[0].length);
    const call = new RegExp(String.raw`(?<!console\.)\b(\w+)\s*\((?:[^()]|\([^()]*\))*?\b${name}\b`, "g");
    for (const c of after.matchAll(call)) {
      if (!/^(?:if|log|warn|error|info|debug|String|Boolean|JSON|Response|json|stringify)$/i.test(c[1] ?? "")) return true;
    }
  }
  return false;
}

function isWebhookFile(file: SourceFile): boolean {
  if (!CODE.test(file.path) || /\.(test|spec)\.[cm]?[jt]sx?$/.test(file.path)) return false;
  const byPath = /webhook/i.test(file.path);
  const byHeader = !byPath && /stripe-signature|x-twilio-signature|x-hub-signature|x-github-event/i.test(file.content);
  if (!byPath && !byHeader) return false;
  if (isClientFile(file)) return false; // React components and hooks named after webhooks
  if (NOT_RECEIVER.test(file.path) || (/\.[jt]sx$/.test(file.path) && !/\/api\//.test(file.path))) return false;
  return HANDLER.test(file.content);
}

const REJECTS =
  /\bthrow\b|\braise\b|\babort\s*\(|\bhalt\s+4\d\d|\bstatus\s+4\d\d|status\(\s*4\d\d|status:\s*4\d\d|sendStatus\(\s*4\d\d|,\s*4\d\d\s*\)|\bstatusCode\s*=\s*4\d\d|http_response_code\(\s*4\d\d|WriteHeader\(\s*(?:4\d\d|http\.Status(?:BadRequest|Unauthorized|Forbidden))|BadRequest\s*\(|Unauthorized\s*\(/;
const PARSES_BODY = /json\.Unmarshal\s*\(|JSON\.parse\s*\(|json\.loads\s*\(|json_decode\s*\(|ParseEvent\s*\(|fromJson\s*\(|get_json\s*\(/;
/** Server languages where the "verify only if configured" fallback is checked too. */
const BRACE_LANG = /\.(?:php|go|java|kt|cs)$/;
const INDENT_LANG = /\.(?:py|rb)$/;
const STRIPE_VERIFY_ANY = /construct_?event(?:Async)?\s*\(/i;
const SECRET_COND = /secret|signature|\bsig\b|\bsig\s*&&|&&\s*sig\b/i;

/** Index of the `}` that closes the block opening at `open` (naive about braces in strings). */
function closingBrace(code: string, open: number): number {
  let depth = 0;
  for (let i = open; i < code.length; i++) {
    if (code[i] === "{") depth++;
    else if (code[i] === "}" && --depth === 0) return i;
  }
  return -1;
}

/**
 * `if (process.env.STRIPE_WEBHOOK_SECRET && signature) { verify } else { JSON.parse(body) }`:
 * the check runs only when configured, and when the condition reads the signature header,
 * a request that simply omits the header skips it.
 */
function optionalVerification(code: string, verify: RegExp): { index: number; headerControlled: boolean } | null {
  // `if (cond) {` in C-like languages, or Go's `if cond {`; one level of nested parentheses
  for (const m of code.matchAll(/\bif\s*(\((?:[^()]|\([^()]*\))*\)|[^{\n;]+?)\s*\{/g)) {
    const cond = m[1] ?? "";
    if (!SECRET_COND.test(cond)) continue;
    const open = (m.index ?? 0) + m[0].length - 1;
    const close = closingBrace(code, open);
    if (close < 0) continue;
    if (!verify.test(code.slice(open, close))) continue;
    const elseMatch = /^\s*else\s*\{/.exec(code.slice(close + 1));
    if (!elseMatch) {
      // `if (secret) { verify-or-400 }` followed by parsing the body anyway: the parse runs
      // unverified whenever the secret is unset. Only a positive presence test counts.
      const negated = /^\s*\(?\s*!(?!=)|[^!=]==\s*(?:""|''|nil|null|None|undefined)|\bis\s+None\b|\bnot\s/.test(cond);
      const positive = !negated && /secret/i.test(cond);
      if (positive && PARSES_BODY.test(code.slice(close + 1, close + 1 + 600))) {
        return { index: m.index ?? 0, headerControlled: headerControlled(cond) };
      }
      continue;
    }
    const elseOpen = close + 1 + elseMatch[0].length - 1;
    const elseBody = code.slice(elseOpen, closingBrace(code, elseOpen) + 1);
    // `else { return res.status(400) }` fails closed; only a fallback that keeps going counts
    if (REJECTS.test(elseBody)) continue;
    return { index: m.index ?? 0, headerControlled: headerControlled(cond) };
  }
  return null;
}

function headerControlled(cond: string): boolean {
  return /signature|\bsig\b|headers/i.test(cond.replace(/[\w$]*secret\w*/gi, ""));
}

/** Same check for Python and Ruby, where blocks are delimited by indentation and else/end. */
function optionalVerificationIndented(content: string): { index: number; headerControlled: boolean } | null {
  const lines = content.split(/\r?\n/).map((l) => l.replace(/\s+#.*$|^\s*#.*$/, ""));
  const indent = (l: string) => /^\s*/.exec(l)![0].length;
  const offsets: number[] = [];
  let acc = 0;
  for (const raw of content.split("\n")) {
    offsets.push(acc);
    acc += raw.length + 1;
  }
  for (let i = 0; i < lines.length; i++) {
    const m = /^(\s*)(?:if|unless)\s+(.+?):?\s*$/.exec(lines[i]!);
    if (!m || !SECRET_COND.test(m[2] ?? "")) continue;
    if (/^\s*unless\b/.test(lines[i]!)) continue; // `unless secret` is the reject branch
    const base = indent(lines[i]!);
    let j = i + 1;
    const body: string[] = [];
    while (j < lines.length && (lines[j]!.trim() === "" || indent(lines[j]!) > base)) body.push(lines[j++]!);
    if (j >= lines.length || indent(lines[j]!) !== base || !/^\s*else\b/.test(lines[j]!)) continue;
    if (!STRIPE_VERIFY_ANY.test(body.join("\n"))) continue;
    const elseBody: string[] = [];
    let k = j + 1;
    while (k < lines.length && (lines[k]!.trim() === "" || indent(lines[k]!) > base)) elseBody.push(lines[k++]!);
    if (REJECTS.test(elseBody.join("\n"))) continue;
    return { index: offsets[i]! + base, headerControlled: headerControlled(m[2] ?? "") };
  }
  return null;
}

function optionalFinding(file: SourceFile, hit: { index: number; headerControlled: boolean }): Finding {
  const { line, column } = position(file.content, hit.index);
  return {
    ruleId: "webhooks/optional-verification",
    severity: hit.headerControlled ? "high" : "medium",
    title: hit.headerControlled
      ? "Webhook signature is skipped when the request has no signature header"
      : "Webhook signature is only checked when the secret is configured",
    file: file.path,
    line,
    column,
    snippet: trimSnippet(lineAt(file.content, line)),
    why: hit.headerControlled
      ? "The else branch trusts the body as-is, and the sender decides whether the header is present, so a forged event just leaves it out."
      : "If the secret is missing in production (a typo, a new environment), the handler silently accepts unsigned events.",
    fix: "Treat a missing secret or signature as an error: return 400 (or fail at startup) instead of falling back to parsing the unverified body.",
  };
}

/** Non-JS server code: only the fallback check, since handler shapes vary too much to say "never verified". */
function otherLanguages(file: SourceFile): Finding[] {
  if (!STRIPE_VERIFY_ANY.test(file.content)) return [];
  if (BRACE_LANG.test(file.path)) {
    const hit = optionalVerification(blankComments(file.content), STRIPE_VERIFY_ANY);
    return hit ? [optionalFinding(file, hit)] : [];
  }
  if (INDENT_LANG.test(file.path)) {
    const hit = optionalVerificationIndented(file.content);
    return hit ? [optionalFinding(file, hit)] : [];
  }
  return [];
}

export const webhooksRule: Rule = {
  id: "webhooks",
  title: "Unverified webhooks",
  description:
    "Stripe, Twilio and GitHub webhook handlers (and other webhook routes) that never check the request signature, check it only when a secret or header is present, or compare it in non-constant time.",
  run(ctx) {
    const out: Finding[] = [];
    for (const file of ctx.files) {
      if (BRACE_LANG.test(file.path) || INDENT_LANG.test(file.path)) {
        out.push(...otherLanguages(file));
        continue;
      }
      if (!isWebhookFile(file)) continue;
      const code = blankComments(file.content);
      const provider = PROVIDERS.find((p) => p.detect.test(code));
      const verifyRe = provider ? new RegExp(`${provider.verified.source}|${GENERIC_VERIFIED.source}`, "i") : GENERIC_VERIFIED;
      const at = (index: number) => {
        const { line, column } = position(file.content, Math.max(0, index));
        return { file: file.path, line, column, snippet: trimSnippet(lineAt(file.content, line)) };
      };

      if (verifyRe.test(code)) {
        const optional = optionalVerification(code, verifyRe);
        if (optional) out.push(optionalFinding(file, optional));
        if (!provider && /createHmac\s*\(/.test(code) && !CONSTANT_TIME.test(code) && /[!=]==?/.test(code)) {
          out.push({
            ruleId: "webhooks/non-constant-time-compare",
            severity: "low",
            title: "Webhook HMAC compared without a constant-time check",
            ...at(code.search(/createHmac\s*\(/)),
            why: "Comparing signatures with === can leak, through response timing, how many leading characters of a guess were right.",
            fix: "Compare Buffers with crypto.timingSafeEqual (after checking the lengths match).",
          });
        }
        continue;
      }

      if (!provider && (MANAGEMENT_PATH.test(file.path) || USER_AUTH.test(code))) continue;
      // verification happens in an SDK call or a helper that receives the signature header
      if (DELEGATED.test(code) || passesSignatureOn(code)) continue;
      out.push({
        ruleId: provider ? `webhooks/unverified-${provider.name.toLowerCase()}` : "webhooks/unverified",
        severity: provider ? "high" : "medium",
        title: provider
          ? `${provider.name} webhook handler does not verify the signature`
          : "Webhook handler with no signature check",
        ...at(code.search(HANDLER)),
        why: "Webhook URLs are public. Without a signature check, anyone can POST a fake event (for example \"payment succeeded\") and your code will act on it.",
        fix: provider?.fix ?? "Verify the provider's signature header (HMAC of the raw body with a shared secret, compared with crypto.timingSafeEqual) before doing anything with the payload.",
      });
    }
    return out;
  },
};
