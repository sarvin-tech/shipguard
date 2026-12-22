import { blankComments, lineAt, position, trimSnippet } from "../text.js";
import type { Finding, Rule, SourceFile } from "../types.js";

const CODE = /\.(?:[cm]?[jt]sx?)$/;
const HANDLER = /export\s+(?:async\s+)?function\s+POST\b|export\s+const\s+POST\b|export\s+default\b|\.post\s*\(|onRequest\s*\(|Deno\.serve\s*\(|serve\s*\(/;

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

const GENERIC_VERIFIED = /createHmac[\s\S]*timingSafeEqual|timingSafeEqual[\s\S]*createHmac|\.verify\s*\(/;

function isWebhookFile(file: SourceFile): boolean {
  if (!CODE.test(file.path) || /\.(test|spec)\.[cm]?[jt]sx?$/.test(file.path)) return false;
  const byPath = /webhook/i.test(file.path);
  const byHeader = /stripe-signature|x-twilio-signature|x-hub-signature|x-github-event/i.test(file.content);
  return (byPath || byHeader) && HANDLER.test(file.content);
}

export const webhooksRule: Rule = {
  id: "webhooks",
  title: "Unverified webhooks",
  description: "Stripe, Twilio and GitHub webhook handlers (and other webhook routes) that never check the request signature.",
  run(ctx) {
    const out: Finding[] = [];
    for (const file of ctx.files) {
      if (!isWebhookFile(file)) continue;
      const code = blankComments(file.content);
      const provider = PROVIDERS.find((p) => p.detect.test(code));
      const verified = provider ? provider.verified.test(code) || GENERIC_VERIFIED.test(code) : GENERIC_VERIFIED.test(code);
      if (verified) continue;
      const idx = code.search(HANDLER);
      const { line, column } = position(file.content, Math.max(0, idx));
      out.push({
        ruleId: provider ? `webhooks/unverified-${provider.name.toLowerCase()}` : "webhooks/unverified",
        severity: provider ? "high" : "medium",
        title: provider
          ? `${provider.name} webhook handler does not verify the signature`
          : "Webhook handler with no signature check",
        file: file.path,
        line,
        column,
        why: "Webhook URLs are public. Without a signature check, anyone can POST a fake event (for example \"payment succeeded\") and your code will act on it.",
        fix: provider?.fix ?? "Verify the provider's signature header (HMAC of the raw body with a shared secret, compared with crypto.timingSafeEqual) before doing anything with the payload.",
        snippet: trimSnippet(lineAt(file.content, line)),
      });
    }
    return out;
  },
};
