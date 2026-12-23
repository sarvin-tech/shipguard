import { lineAt, position, trimSnippet } from "../text.js";
import type { Finding, Rule, ScanContext, SourceFile } from "../types.js";

const IDENT = String.raw`(?:"[^"]+"|[A-Za-z_][\w$]*)`;
const QUALIFIED = String.raw`(${IDENT}(?:\s*\.\s*${IDENT})?)`;

/** Blank out SQL comments but keep offsets so line numbers stay right. */
export function stripSqlComments(sql: string): string {
  return sql.replace(/--[^\n]*|\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, " "));
}

export function normalizeTable(raw: string): { schema: string; name: string; key: string } {
  const parts = raw.split(".").map((p) => p.trim().replace(/^"|"$/g, "").toLowerCase());
  const [schema, name] = parts.length === 2 ? [parts[0]!, parts[1]!] : ["public", parts[0]!];
  return { schema, name, key: `${schema}.${name}` };
}

interface Located {
  file: SourceFile;
  index: number;
}

function finding(loc: Located, partial: Omit<Finding, "file" | "line" | "column" | "snippet">): Finding {
  const { line, column } = position(loc.file.content, loc.index);
  return {
    ...partial,
    file: loc.file.path,
    line,
    column,
    snippet: trimSnippet(lineAt(loc.file.content, line)),
  };
}

const SQL_SIGNAL = /\bauth\.(?:uid|jwt|role)\s*\(|\bauth\.users\b|\bstorage\.(?:buckets|objects)\b|\bto\s+(?:anon|authenticated)\b|\bsupabase_\w+\b/i;
const MANIFEST = /(?:^|\/)(?:package\.json|requirements\.txt|pyproject\.toml|pubspec\.yaml|Gemfile|go\.mod)$/;

/**
 * True when the scanned project uses Supabase. Missing RLS only matters there: Supabase
 * exposes the public schema over its REST API, a plain Postgres database (Prisma,
 * Drizzle, Rails ...) does not, so the same CREATE TABLE is fine elsewhere.
 */
export function usesSupabase(ctx: ScanContext): boolean {
  return ctx.files.some(
    (f) =>
      /(?:^|\/)supabase\//.test(f.path) ||
      (MANIFEST.test(f.path) && /supabase/i.test(f.content)) ||
      (f.path.endsWith(".sql") && SQL_SIGNAL.test(stripSqlComments(f.content))),
  );
}

export const supabaseRule: Rule = {
  id: "supabase",
  title: "Supabase row level security",
  description:
    "In projects that use Supabase: tables in the public schema created without row level security, RLS being disabled, and policies that allow everything with `true` (read-only ones as a low-severity review note).",
  run(ctx) {
    if (!usesSupabase(ctx)) return [];
    const sqlFiles = ctx.files.filter((f) => f.path.endsWith(".sql"));
    const created = new Map<string, Located & { display: string }>();
    const enabled = new Set<string>();
    const findings: Finding[] = [];

    for (const file of sqlFiles) {
      const sql = stripSqlComments(file.content);
      const createRe = new RegExp(
        String.raw`create\s+(?:unlogged\s+)?table\s+(?:if\s+not\s+exists\s+)?${QUALIFIED}`,
        "gi",
      );
      for (const m of sql.matchAll(createRe)) {
        const t = normalizeTable(m[1] ?? "");
        if (t.schema !== "public") continue; // only the API-exposed schema by default
        if (!created.has(t.key)) created.set(t.key, { file, index: m.index ?? 0, display: t.name });
      }
      const rlsRe = new RegExp(
        String.raw`alter\s+table\s+(?:if\s+exists\s+)?(?:only\s+)?${QUALIFIED}\s+(enable|disable|force)\s+row\s+level\s+security`,
        "gi",
      );
      for (const m of sql.matchAll(rlsRe)) {
        const t = normalizeTable(m[1] ?? "");
        const action = (m[2] ?? "").toLowerCase();
        if (action === "disable") {
          enabled.delete(t.key);
          findings.push(
            finding({ file, index: m.index ?? 0 }, {
              ruleId: "supabase/rls-disabled",
              severity: "high",
              title: `Row level security disabled on "${t.name}"`,
              why: "With RLS off, anyone holding your public anon key can read and change every row through the auto-generated API.",
              fix: `Keep RLS on and add policies for the access you need: alter table ${t.name} enable row level security;`,
            }),
          );
        } else {
          enabled.add(t.key);
        }
      }

      const policyRe = new RegExp(
        String.raw`create\s+policy\s+(?:"[^"]*"|\w+)\s+on\s+${QUALIFIED}([\s\S]*?);`,
        "gi",
      );
      for (const m of sql.matchAll(policyRe)) {
        const t = normalizeTable(m[1] ?? "");
        const body = (m[2] ?? "").toLowerCase();
        const usingTrue = /using\s*\(\s*true\s*\)/.test(body);
        const checkTrue = /with\s+check\s*\(\s*true\s*\)/.test(body);
        if (!usingTrue && !checkTrue) continue;
        // `to service_role` only: that role bypasses RLS anyway, so the policy exposes nothing
        const roles = /\bto\s+([\w\s,"]+?)(?=\s+(?:using|with)\b|$)/.exec(body)?.[1];
        if (roles && roles.split(",").every((r) => r.trim().replace(/"/g, "") === "service_role")) continue;
        const command = /\bfor\s+(select|insert|update|delete|all)\b/.exec(body)?.[1] ?? "all";
        const authenticatedOnly = /\bto\s+authenticated\b/.test(body);
        const writes = command !== "select";
        // A public read policy is a normal design for catalogues (products, prices, posts),
        // so it is a review note, not a failure; writes for everyone are not.
        const severity = writes ? "high" : "low";
        const who = authenticatedOnly ? "any signed-in user" : "anyone with your anon key";
        findings.push(
          finding({ file, index: m.index ?? 0 }, {
            ruleId: "supabase/policy-always-true",
            severity,
            title: `Policy on "${t.name}" allows ${command.toUpperCase()} for every row`,
            why: writes
              ? `\`true\` means ${who} can ${command === "all" ? "read and modify" : command} every row, including other users' data.`
              : `\`true\` makes every row readable by ${who}. That is fine for truly public data (e.g. a product catalogue) and a leak for anything else.`,
            fix: "Scope the policy to the owner, e.g. using (auth.uid() = user_id) / with check (auth.uid() = user_id).",
          }),
        );
      }
    }

    for (const [key, loc] of created) {
      if (enabled.has(key)) continue;
      findings.push(
        finding(loc, {
          ruleId: "supabase/rls-missing",
          severity: "high",
          title: `Table "${loc.display}" has no row level security`,
          why: "Tables in the public schema are reachable through Supabase's REST API with the anon key that ships in your frontend. Without RLS there is no per-row check at all.",
          fix: `Add: alter table ${loc.display} enable row level security; then create policies for the access you need.`,
        }),
      );
    }
    return findings;
  },
};
