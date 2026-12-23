import { blankComments, lineAt, position, trimSnippet } from "../text.js";
import type { Finding, Rule, SourceFile } from "../types.js";

const WRITE_OPS = /\b(write|create|update|delete)\b/;

/** For each offset, the chain of `match` paths that encloses it. */
function matchPaths(code: string): (index: number) => string {
  const events: { index: number; path: string | null; open: boolean }[] = [];
  const matchRe = /match\s+(\S+)\s*\{/g;
  const matchOpens = new Map<number, string>();
  for (const m of code.matchAll(matchRe)) matchOpens.set((m.index ?? 0) + m[0].length - 1, m[1] ?? "");
  for (let i = 0; i < code.length; i++) {
    if (code[i] === "{") events.push({ index: i, path: matchOpens.get(i) ?? null, open: true });
    else if (code[i] === "}") events.push({ index: i, path: null, open: false });
  }
  return (index) => {
    const stack: (string | null)[] = [];
    for (const e of events) {
      if (e.index > index) break;
      if (e.open) stack.push(e.path);
      else stack.pop();
    }
    return stack.filter((p): p is string => p !== null).join("");
  };
}

function rulesFinding(
  file: SourceFile,
  index: number,
  ops: string,
  kind: "open" | "test-mode",
  matchPath: string,
): Finding {
  const { line, column } = position(file.content, index);
  const writes = WRITE_OPS.test(ops);
  const store = file.path.includes("storage") ? "Storage" : "Firestore";
  // `{document=**}` / `{allPaths=**}` right under the root covers the whole database or bucket
  const wholeStore = /^\/(?:databases\/\{[^}]+\}\/documents|b\/\{[^}]+\}\/o)\/\{\w+=\*\*\}$/.test(matchPath);
  let severity: Finding["severity"];
  if (kind === "test-mode" || writes) severity = writes ? "critical" : "high";
  else severity = wholeStore ? (store === "Firestore" ? "high" : "medium") : "low";
  const scope = matchPath ? ` on ${matchPath}` : "";
  return {
    ruleId: kind === "open" ? "firebase/open-rules" : "firebase/test-mode-rules",
    severity,
    title:
      kind === "open"
        ? `${store} rule allows ${ops.trim()} for everyone${scope}`
        : `${store} rule still in "test mode" (time-limited open access)`,
    file: file.path,
    line,
    column,
    why:
      kind === "test-mode"
        ? "Test-mode rules let anyone read and write until the date passes, and then lock everyone out, including your app."
        : writes
          ? "Your Firebase config is public by design, so a rule that is always true lets anyone overwrite or delete this data directly, without going through your app."
          : wholeStore
            ? `Anyone can ${store === "Firestore" ? "read every document in the database" : "download every file in the bucket"}, without going through your app.`
            : "Anyone can read this path without signing in. That is fine for public content (listings, public images); check that nothing private is stored here.",
    fix: writes || wholeStore || kind === "test-mode"
      ? "Require authentication and ownership, e.g. allow read, write: if request.auth != null && request.auth.uid == userId;"
      : "If the data is meant to be public, add a shipguard-ignore comment saying so; otherwise require request.auth != null.",
    snippet: trimSnippet(lineAt(file.content, line)),
  };
}

function scanSecurityRules(file: SourceFile): Finding[] {
  const out: Finding[] = [];
  const code = blankComments(file.content);
  const pathAt = matchPaths(code);
  for (const m of code.matchAll(/allow\s+([a-z,\s]+?)\s*(?::\s*if\s+([^;]+))?;/g)) {
    const ops = m[1] ?? "";
    const cond = (m[2] ?? "").trim();
    const at = m.index ?? 0;
    if (cond === "" || cond === "true") out.push(rulesFinding(file, at, ops, "open", pathAt(at)));
    else if (/^request\.time\s*<\s*timestamp\.date\(/.test(cond)) {
      out.push(rulesFinding(file, at, ops, "test-mode", pathAt(at)));
    }
  }
  return out;
}

function scanRealtimeDb(file: SourceFile): Finding[] {
  const out: Finding[] = [];
  for (const m of file.content.matchAll(/"\.(read|write)"\s*:\s*(?:true|"true")/g)) {
    const op = m[1] ?? "read";
    const { line, column } = position(file.content, m.index ?? 0);
    out.push({
      ruleId: "firebase/open-rules",
      severity: op === "write" ? "critical" : "high",
      title: `Realtime Database ".${op}" is true`,
      file: file.path,
      line,
      column,
      why: `Anyone who knows your database URL (it is in your client config) can ${op === "write" ? "write to or wipe" : "read"} everything under this path.`,
      fix: `Use a condition such as ".${op}": "auth != null && auth.uid === $uid".`,
      snippet: trimSnippet(lineAt(file.content, line)),
    });
  }
  return out;
}

export const firebaseRule: Rule = {
  id: "firebase",
  title: "Firebase security rules",
  description: "Firestore / Storage rules that are always true or still in test mode, and open Realtime Database rules.",
  run(ctx) {
    const out: Finding[] = [];
    for (const file of ctx.files) {
      const base = file.path.split("/").pop() ?? "";
      if (base.endsWith(".rules")) out.push(...scanSecurityRules(file));
      else if (/^database\.rules\.json$|rules\.json$/.test(base) && /"rules"\s*:/.test(file.content)) {
        out.push(...scanRealtimeDb(file));
      }
    }
    return out;
  },
};
