// Builds the demo apps with obviously fake, non-working keys.
// The values are assembled at runtime so this repository never contains a string
// that looks like a real credential (which would also trip GitHub push protection).
import { cpSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";

const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
const jwt = (role) =>
  [b64({ alg: "HS256", typ: "JWT" }), b64({ iss: "supabase", ref: "shipguard-demo", role, iat: 1700000000, exp: 2000000000 }), "ShipguardDemoSignatureNotReal000000"].join(".");

export const FAKE = {
  STRIPE_LIVE: ["sk", "live", "51ShipguardDemoKeyNotReal0000000000"].join("_"),
  STRIPE_WHSEC: ["whsec", "ShipguardDemoSigningSecret00000000"].join("_"),
  OPENAI: ["sk", "proj", "ShipguardDemoKeyNotReal" + "A1b2C3d4".repeat(5)].join("-"),
  SUPABASE_SERVICE_ROLE: jwt("service_role"),
  SUPABASE_ANON: jwt("anon"),
  PRIVATE_KEY_JSON: ["-----BEGIN ", "PRIVATE KEY-----\\nMIIEvQIBADANShipguardDemoNotARealKey\\n-----END ", "PRIVATE KEY-----\\n"].join(""),
};

function fill(text) {
  return text.replace(/\{\{([A-Z_]+)\}\}/g, (m, k) => FAKE[k] ?? m);
}

/** Copy a fixture template to `dest`, replacing {{TOKENS}} with fake keys. */
export function materialize(src, dest) {
  cpSync(src, dest, { recursive: true });
  const walk = (dir) => {
    for (const name of readdirSync(dir)) {
      const p = path.join(dir, name);
      if (statSync(p).isDirectory()) walk(p);
      else writeFileSync(p, fill(readFileSync(p, "utf8")));
    }
  };
  walk(dest);
  return dest;
}
