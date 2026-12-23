import { blankComments, lineAt, position, trimSnippet } from "../text.js";
import type { Finding, Rule } from "../types.js";

const CODE = /\.(?:[cm]?[jt]sx?)$/;
const ORIGIN_HDR = String.raw`["']Access-Control-Allow-Origin["']`;
const STAR_ORIGIN = new RegExp(
  String.raw`${ORIGIN_HDR}\s*[,:]\s*["']\*["']|key\s*:\s*${ORIGIN_HDR}\s*,\s*value\s*:\s*["']\*["']`,
  "i",
);
const REFLECT_ORIGIN = new RegExp(
  String.raw`${ORIGIN_HDR}\s*[,:]\s*(?:req|request)\.headers(?:\.get\(\s*["']origin["']\s*\)|\[\s*["']origin["']\s*\]|\.origin)`,
  "i",
);
const CREDENTIALS = /["']Access-Control-Allow-Credentials["']\s*[,:]\s*["']?true|key\s*:\s*["']Access-Control-Allow-Credentials["']\s*,\s*value\s*:\s*["']true["']|credentials\s*:\s*true/i;
const CORS_PKG_OPEN = /cors\s*\(\s*\{[^}]*\borigin\s*:\s*(?:["']\*["']|true)[^}]*\}/i;

export const corsRule: Rule = {
  id: "cors",
  title: "Permissive CORS with credentials",
  description: "API code or config that allows any origin and also allows credentials (cookies / auth headers).",
  run(ctx) {
    const out: Finding[] = [];
    for (const file of ctx.files) {
      if (!CODE.test(file.path)) continue;
      if (!CREDENTIALS.test(file.content)) continue; // cheap check before blanking comments
      const code = blankComments(file.content);
      if (!CREDENTIALS.test(code)) continue;

      const reflect = REFLECT_ORIGIN.exec(code);
      const corsPkg = CORS_PKG_OPEN.exec(code);
      const star = STAR_ORIGIN.exec(code);
      const hit = reflect ?? corsPkg ?? star;
      if (!hit) continue;

      const anyOriginWithCreds = Boolean(reflect) || Boolean(corsPkg && /origin\s*:\s*true/i.test(corsPkg[0]));
      const { line, column } = position(file.content, hit.index);
      out.push({
        ruleId: anyOriginWithCreds ? "cors/reflected-origin-credentials" : "cors/wildcard-credentials",
        severity: anyOriginWithCreds ? "high" : "medium",
        title: anyOriginWithCreds
          ? "CORS echoes any origin and allows credentials"
          : "CORS allows origin * together with credentials",
        file: file.path,
        line,
        column,
        why: anyOriginWithCreds
          ? "Any website a signed-in user visits can call this API with their cookies and read the response."
          : "Browsers refuse credentialed requests when the origin is *, so this is already broken; the common quick fix (echoing the request origin) opens the API to every site.",
        fix: "Allow a fixed list of your own origins, e.g. const allowed = ['https://app.example.com']; and only send Allow-Credentials for those.",
        snippet: trimSnippet(lineAt(file.content, line)),
      });
    }
    return out;
  },
};
