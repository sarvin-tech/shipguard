import type { Rule } from "../types.js";
import { corsRule } from "./cors.js";
import { envFilesRule } from "./env-files.js";
import { firebaseRule } from "./firebase.js";
import { secretsRule } from "./secrets.js";
import { supabaseRule } from "./supabase.js";
import { webhooksRule } from "./webhooks.js";

export const RULES: Rule[] = [secretsRule, envFilesRule, supabaseRule, firebaseRule, webhooksRule, corsRule];
