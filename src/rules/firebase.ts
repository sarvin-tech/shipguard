import { blankComments, lineAt, position, trimSnippet } from "../text.js";
import type { Finding, Rule, SourceFile } from "../types.js";

const WRITE_OPS = /\b(write|create|update|delete)\b/;

function rulesFinding(file: SourceFile, index: number, ops: string, kind: "open" | "test-mode"): Finding {
  const { line, column } = position(file.content, index);
  const writes = WRITE_OPS.test(ops);
  const store = file.path.includes("storage") ? "Storage" : "Firestore";
  return {
    ruleId: kind === "open" ? "firebase/open-rules" : "firebase/test-mode-rules",
    severity: writes ? "critical" : "high",
    title:
      kind === "open"
        ? `${store} rule allows ${ops.trim()} for everyone`
        : `${store} rule still in "test mode" (time-limited open access)`,
    file: file.path,
    line,
    column,
    why:
      kind === "open"
        ? `Your Firebase config is public by design, so a rule that is always true lets anyone ${writes ? "overwrite or delete" : "download"} this data directly, without going through your app.`
        : "Test-mode rules let anyone read and write until the date passes, and then lock everyone out, including your app.",
    fix: "Require authentication and ownership, e.g. allow read, write: if request.auth != null && request.auth.uid == userId;",
    snippet: trimSnippet(lineAt(file.content, line)),
  };
}

function scanSecurityRules(file: SourceFile): Finding[] {
  const out: Finding[] = [];
  const code = blankComments(file.content);
  for (const m of code.matchAll(/allow\s+([a-z,\s]+?)\s*(?::\s*if\s+([^;]+))?;/g)) {
    const ops = m[1] ?? "";
    const cond = (m[2] ?? "").trim();
    if (cond === "" || cond === "true") out.push(rulesFinding(file, m.index ?? 0, ops, "open"));
    else if (/^request\.time\s*<\s*timestamp\.date\(/.test(cond)) {
      out.push(rulesFinding(file, m.index ?? 0, ops, "test-mode"));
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
