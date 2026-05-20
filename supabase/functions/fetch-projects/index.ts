
// ============================================================================
// FILE 1: supabase/functions/fetch-projects/index.ts
// ============================================================================
// Reads project data from Notion. Returns a normalized JSON array.
// The frontend never sees the Notion token — the function is the bridge.
// ============================================================================

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";

const NOTION_TOKEN = Deno.env.get("NOTION_TOKEN")!;
const NOTION_PROJECTS_DB_ID = Deno.env.get("NOTION_PROJECTS_DB_ID")!;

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

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const notionRes = await fetch(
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

    if (!notionRes.ok) {
      const err = await notionRes.text();
      throw new Error(`Notion API ${notionRes.status}: ${err}`);
    }

    const notionData = await notionRes.json();

    const projects: Project[] = notionData.results.map((row: any) => ({
      id: row.id,
      name: row.properties.Name?.title?.[0]?.plain_text ?? "Untitled",
      owner: row.properties.Owner?.rich_text?.[0]?.plain_text ?? "",
      status: row.properties.Status?.select?.name ?? "Unknown",
      due_date: row.properties["Due Date"]?.date?.start ?? null,
      last_update: row.properties["Last Update"]?.date?.start ?? null,
      notes: row.properties.Notes?.rich_text?.[0]?.plain_text ?? "",
    }));

    return new Response(JSON.stringify({ projects }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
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