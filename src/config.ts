import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

import { SEVERITIES, type Severity } from "./types.js";

export type RuleSetting = Severity | "off";

export interface Config {
  /** Rule family ("webhooks") or exact rule id ("webhooks/unverified") -> "off" or a new severity. */
  rules?: Record<string, RuleSetting>;
  /** Extra folders or relative paths to skip. */
  exclude?: string[];
  /** Default for --fail-on. */
  failOn?: Severity | "none";
}

export const CONFIG_FILES = [".shipguardrc", ".shipguardrc.json"];

export class ConfigError extends Error {}

const SETTINGS = new Set<string>([...SEVERITIES, "off"]);

/** Validate an already-parsed config object; throws ConfigError with a readable message. */
export function validateConfig(raw: unknown, source: string): Config {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    throw new ConfigError(`${source}: expected a JSON object`);
  }
  const obj = raw as Record<string, unknown>;
  const known = new Set(["$schema", "rules", "exclude", "failOn"]);
  for (const key of Object.keys(obj)) {
    if (!known.has(key)) throw new ConfigError(`${source}: unknown key "${key}" (allowed: rules, exclude, failOn)`);
  }
  const config: Config = {};
  if (obj.rules !== undefined) {
    if (typeof obj.rules !== "object" || obj.rules === null || Array.isArray(obj.rules)) {
      throw new ConfigError(`${source}: "rules" must be an object like { "cors": "off" }`);
    }
    config.rules = {};
    for (const [id, value] of Object.entries(obj.rules as Record<string, unknown>)) {
      if (typeof value !== "string" || !SETTINGS.has(value)) {
        throw new ConfigError(`${source}: rule "${id}" must be "off" or one of ${SEVERITIES.join(", ")}`);
      }
      config.rules[id] = value as RuleSetting;
    }
  }
  if (obj.exclude !== undefined) {
    if (!Array.isArray(obj.exclude) || obj.exclude.some((e) => typeof e !== "string")) {
      throw new ConfigError(`${source}: "exclude" must be an array of strings`);
    }
    config.exclude = obj.exclude as string[];
  }
  if (obj.failOn !== undefined) {
    if (typeof obj.failOn !== "string" || (obj.failOn !== "none" && !(SEVERITIES as readonly string[]).includes(obj.failOn))) {
      throw new ConfigError(`${source}: "failOn" must be one of ${SEVERITIES.join(", ")}, none`);
    }
    config.failOn = obj.failOn as Severity | "none";
  }
  return config;
}

export function loadConfigFile(file: string): Config {
  let text: string;
  try {
    text = readFileSync(file, "utf8");
  } catch {
    throw new ConfigError(`cannot read config file ${file}`);
  }
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (err) {
    throw new ConfigError(`${file}: invalid JSON (${(err as Error).message})`);
  }
  return validateConfig(raw, file);
}

/** The config file in the scanned folder, if there is one. */
export function findConfig(root: string): string | null {
  for (const name of CONFIG_FILES) {
    const p = path.join(root, name);
    if (existsSync(p)) return p;
  }
  return null;
}

/**
 * What a config says about one rule id. An exact id wins over its family
 * ("webhooks/unverified" over "webhooks").
 */
export function settingFor(ruleId: string, rules: Config["rules"]): RuleSetting | undefined {
  if (!rules) return undefined;
  if (rules[ruleId] !== undefined) return rules[ruleId];
  const family = ruleId.split("/")[0] ?? ruleId;
  return rules[family];
}
