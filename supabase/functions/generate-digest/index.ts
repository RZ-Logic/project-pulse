// ============================================================================
// FILE 2: supabase/functions/generate-digest/index.ts
// ============================================================================
// Full pipeline:
//   1. Fetch from Notion (deterministic)
//   2. Hash input state (deterministic)
//   3. Call Anthropic (LLM, advisory)
//   4. Validate output (deterministic, 4 checks)
//   5. Append to ledger (deterministic, via service role)
//   6. Return result
//
// The LLM is bounded by deterministic checks on both sides. This is the
// FinAgent OS pattern miniaturized into one Edge Function.
// ============================================================================

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.39.0";

const NOTION_TOKEN = Deno.env.get("NOTION_TOKEN")!;
const NOTION_PROJECTS_DB_ID = Deno.env.get("NOTION_PROJECTS_DB_ID")!;
const ANTHROPIC_API_KEY = Deno.env.get("ANTHROPIC_API_KEY")!;
const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

// Model is alias-pinned. Update here when you decide to upgrade.
const MODEL = "claude-sonnet-4-6";

// Pricing per million tokens (verify against current Anthropic pricing page at build time)
const INPUT_PRICE_PER_M = 3.0;
const OUTPUT_PRICE_PER_M = 15.0;

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
};

interface Project {
  id: string;
  name: string;
  owner: string;
  status: string;
  due_date: string | null;
  last_update: string | null;
  notes: string;
}

interface ValidationResult {
  status: "Passed" | "Warn" | "Failed";
  failed_checks: string[];
  detail: Record<string, unknown>;
}

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    // ─── 1. Fetch projects (deterministic) ────────────────────────────────
    const projects = await fetchProjects();

    // ─── 2. Hash input state (deterministic, for reproducibility) ─────────
    const inputHash = await hashProjects(projects);

    // ─── 3. Generate digest (LLM) ─────────────────────────────────────────
    const prompt = buildPrompt(projects);
    const anthropicRes = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "x-api-key": ANTHROPIC_API_KEY,
        "anthropic-version": "2023-06-01",
        "content-type": "application/json",
      },
      body: JSON.stringify({
        model: MODEL,
        max_tokens: 1024,
        messages: [{ role: "user", content: prompt }],
      }),
    });

    if (!anthropicRes.ok) {
      const err = await anthropicRes.text();
      throw new Error(`Anthropic API ${anthropicRes.status}: ${err}`);
    }

    const anthropicData = await anthropicRes.json();
    const digestText = anthropicData.content[0].text as string;
    const inputTokens = anthropicData.usage.input_tokens as number;
    const outputTokens = anthropicData.usage.output_tokens as number;
    const tokenCost =
      (inputTokens * INPUT_PRICE_PER_M + outputTokens * OUTPUT_PRICE_PER_M) /
      1_000_000;

    // ─── 4. Validate (deterministic) ──────────────────────────────────────
    const validation = validateDigest(digestText, projects);

    // ─── 5. Append to ledger (deterministic, via service role) ────────────
    const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);
    const { data: ledgerRow, error: insertError } = await supabase
      .from("digest_ledger")
      .insert({
        model: MODEL,
        input_tokens: inputTokens,
        output_tokens: outputTokens,
        token_cost: tokenCost,
        input_hash: inputHash,
        project_count: projects.length,
        output: digestText,
        validation_status: validation.status,
        failed_checks: validation.failed_checks,
        validation_detail: validation.detail,
      })
      .select()
      .single();

    if (insertError) throw insertError;

    // ─── 6. Return ────────────────────────────────────────────────────────
    return new Response(
      JSON.stringify({
        digest: digestText,
        validation,
        ledger_id: ledgerRow.id,
        token_cost: tokenCost,
        model: MODEL,
      }),
      {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      },
    );
  } catch (e) {
    return new Response(
      JSON.stringify({ error: e instanceof Error ? e.message : String(e) }),
      {
        status: 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      },
    );
  }
});

// ─── Helpers ────────────────────────────────────────────────────────────────

async function fetchProjects(): Promise<Project[]> {
  const res = await fetch(
    `https://api.notion.com/v1/databases/${NOTION_PROJECTS_DB_ID}/query`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${NOTION_TOKEN}`,
        "Notion-Version": "2022-06-28",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ page_size: 100 }),
    },
  );
  if (!res.ok) throw new Error(`Notion ${res.status}: ${await res.text()}`);
  const data = await res.json();
  return data.results.map((row: any) => ({
    id: row.id,
    name: row.properties.Name?.title?.[0]?.plain_text ?? "Untitled",
    owner: row.properties.Owner?.rich_text?.[0]?.plain_text ?? "",
    status: row.properties.Status?.select?.name ?? "Unknown",
    due_date: row.properties["Due Date"]?.date?.start ?? null,
    last_update: row.properties["Last Update"]?.date?.start ?? null,
    notes: row.properties.Notes?.rich_text?.[0]?.plain_text ?? "",
  }));
}

async function hashProjects(projects: Project[]): Promise<string> {
  // Sort by name for stability — same set of projects always produces same hash
  const sorted = [...projects].sort((a, b) => a.name.localeCompare(b.name));
  const json = JSON.stringify(sorted);
  const buf = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(json),
  );
  return Array.from(new Uint8Array(buf))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function buildPrompt(projects: Project[]): string {
  return `You are preparing notes for a weekly project review meeting.

Below is the current state of all active projects, as JSON:

${JSON.stringify(projects, null, 2)}

Write a focused weekly digest of 200-300 words covering:

1. **Portfolio health** — one sentence on overall state (how many on-track, blocked, off-schedule).
2. **Top 2 risks** that need leadership attention this week. Reference the specific project names.
3. **Top 2 wins** worth celebrating. Reference the specific project names.
4. **One open question** for the team, ending with a question mark.

Rules:
- Only reference projects by their exact name from the input data.
- Do not introduce projects, owners, or facts that are not in the input.
- If you state a number (e.g. "3 projects are blocked"), it must match the input data exactly.
- End with the open question.

Begin the digest now.`;
}

function validateDigest(
  digest: string,
  projects: Project[],
): ValidationResult {
  const failed: string[] = [];
  const detail: Record<string, unknown> = {};

  // ─── Check 1: Coverage of in-progress + blocked projects ──────────────
  const needAttention = projects.filter(
    (p) => p.status === "In Progress" || p.status === "Blocked",
  );
  const digestLower = digest.toLowerCase();
  const named = needAttention.filter((p) =>
    digestLower.includes(p.name.toLowerCase()),
  );
  const coverage =
    needAttention.length === 0 ? 1 : named.length / needAttention.length;
  detail.coverage = {
    ratio: coverage,
    named: named.length,
    total: needAttention.length,
    missed: needAttention
      .filter((p) => !digestLower.includes(p.name.toLowerCase()))
      .map((p) => p.name),
  };
  if (coverage < 0.8) failed.push("project_name_coverage");

  // ─── Check 2: Word count bounds ───────────────────────────────────────
  const wordCount = digest.trim().split(/\s+/).length;
  detail.word_count = wordCount;
  if (wordCount < 150 || wordCount > 400) failed.push("length_bounds");

  // ─── Check 3: Question presence ───────────────────────────────────────
  const hasQuestion = digest.includes("?");
  detail.has_question = hasQuestion;
  if (!hasQuestion) failed.push("question_presence");

  // ─── Check 4: Blocked-count accuracy ──────────────────────────────────
  const actualBlocked = projects.filter((p) => p.status === "Blocked").length;
  // Match patterns like "3 projects are blocked", "three blocked", "3 blocked"
  const numericClaim = digest.match(
    /(\d+)\s+(?:project|projects?)?\s*(?:are\s+|is\s+|currently\s+)?blocked/i,
  );
  if (numericClaim) {
    const claimed = parseInt(numericClaim[1], 10);
    detail.blocked_claim = { claimed, actual: actualBlocked };
    if (claimed !== actualBlocked) failed.push("blocked_count_accuracy");
  }

  // ─── Status grading ───────────────────────────────────────────────────
  let status: "Passed" | "Warn" | "Failed";
  if (failed.length === 0) status = "Passed";
  else if (failed.length === 1) status = "Warn";
  else status = "Failed";

  return { status, failed_checks: failed, detail };
}
