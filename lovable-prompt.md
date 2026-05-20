# Lovable prompt

This is the **initial generation prompt** used to scaffold the Project Pulse frontend. It is preserved as written, but it does not describe the architecture that actually shipped. Read the note below before using it.

## What changed between this prompt and the shipped build

The original prompt instructs Lovable to call the backend through the Supabase JavaScript SDK: `supabase.functions.invoke()` for the Edge Functions and the supabase-js client for the ledger table read. The first pass did exactly that, and it failed.

The cause was a cross-project artifact. When Lovable's Supabase connector is added to a workspace, Lovable provisions its own Supabase project, separate from the project where the Edge Functions and the `digest_ledger` table actually live. The SDK calls resolved against Lovable's auto-provisioned project, which has no Edge Functions and no ledger table, so the Ledger tab returned a 401 and the function calls pointed at the wrong place.

The fix was to drop the SDK entirely and call the real project's endpoints with direct `fetch()`. All three tabs now do this:

- **Projects** calls the Edge Function URL directly: `GET https://<project-ref>.supabase.co/functions/v1/fetch-projects`
- **Digest** calls the Edge Function URL directly: `POST https://<project-ref>.supabase.co/functions/v1/generate-digest`
- **Ledger** calls PostgREST directly: `GET https://<project-ref>.supabase.co/rest/v1/digest_ledger?select=*&order=created_at.desc`

One non-obvious header detail worth flagging, because it is the gotcha that produced the 401. The two Edge Function calls need only an `Authorization: Bearer <publishable-key>` header. The direct PostgREST call to `digest_ledger` needs **both** an `apikey` header and an `Authorization: Bearer` header, with the same publishable key in each. PostgREST rejects the request with a 401 if the `apikey` header is missing, even when `Authorization` is present.

A second gotcha, encountered the same session: if the project has migrated to Supabase's new key system (`sb_publishable_` / `sb_secret_`), the legacy JWT anon key (`eyJ...`) is disabled. Edge Function calls with `Verify JWT = OFF` tolerate a stale legacy key, but the direct PostgREST call does not. The Ledger tab is the canary because it is the only tab making a direct REST call, so it is the first place a stale key surfaces. Use the current `sb_publishable_` key.

The reason for documenting this rather than rewriting the prompt to pretend the SDK worked: the SDK-to-direct-fetch switch is the most interesting architectural decision in the build, and the cross-project artifact is the kind of thing a real reviewer hits. The honest path is more useful than a clean fiction.

The shipped frontend source is at `src/routes/index.tsx`. Read it for the exact, working implementation. The prompt below is the starting point, not the destination.

---

## ORIGINAL PROMPT (starting point, see note above)

Build a single-page internal tool called **Project Pulse**. Three tabbed views, no auth, designed to feel like a focused operations dashboard, not a marketing site.

### Visual design

- Dark theme. Background `#0f172a` (slate-900). Text near-white `#e2e8f0`.
- Single accent color: `#0ea5a4` (teal). Use it for the active tab, the primary button, and active state highlights only. Everything else neutral.
- Font: Inter, system fallback.
- Generous whitespace. The tool should breathe.
- Cards use `#1e293b` (slate-800) backgrounds with a subtle border `#334155`.
- No gradients. No shadows beyond a soft `0 1px 2px rgba(0,0,0,0.3)`. No icons unless absolutely necessary.

### Layout

Three tabs at the top: **Projects**, **Digest**, **Ledger**. Active tab gets the teal underline. App title "Project Pulse" in the top-left, small monospace caption below it: `Notion · Supabase · Claude Sonnet 4.6`.

### Tab 1: Projects

Fetch the project list from the Supabase Edge Function `fetch-projects`. The response shape is `{ projects: [{ id, name, owner, status, due_date, last_update, notes }] }`.

> SHIPPED IMPLEMENTATION: call it with a direct fetch, not the SDK:
> ```
> GET https://<project-ref>.supabase.co/functions/v1/fetch-projects
> Header: Authorization: Bearer <publishable-key>
> ```

Render as a clean grid with these columns: **Name**, **Owner**, **Status**, **Due**, **Last Update**. The Notes field shows in an expandable row, not in the main grid.

Status renders as a pill badge with these colors:
- `Not Started`: slate (neutral)
- `In Progress`: teal (active)
- `Blocked`: red (`#dc2626`)
- `Done`: slate, dimmed

Two filter dropdowns above the grid: filter by Status, filter by Owner. Both default to "All."

Loading state: a centered spinner with the text `Reading from Notion…`.

### Tab 2: Digest

A single primary button labeled **Generate Weekly Digest** at the top-center, teal background, white text.

When clicked, call the Edge Function `generate-digest`. The response shape is:
```
{
  digest: string,
  validation: {
    status: "Passed" | "Warn" | "Failed",
    failed_checks: string[],
    detail: object
  },
  ledger_id: string,
  token_cost: number,
  model: string
}
```

> SHIPPED IMPLEMENTATION: call it with a direct fetch, not the SDK:
> ```
> POST https://<project-ref>.supabase.co/functions/v1/generate-digest
> Headers: Authorization: Bearer <publishable-key>, Content-Type: application/json
> ```
> Also guard for an application-level error in the JSON body (`if (data?.error) throw ...`), since a 200 response can still carry a handled error from the function.

While waiting, show `Generating digest…` with a spinner. The call takes 5 to 15 seconds.

Once received, render:
1. A pill badge with the validation status: green for Passed, amber for Warn, red for Failed.
2. If `failed_checks` is non-empty, render below the badge a small list: `Failed checks: project_name_coverage` (etc).
3. The digest text in a preserved-whitespace block, large readable font, ample padding.
4. A small footer line: `Logged to ledger as {ledger_id} · {model} · ${token_cost.toFixed(4)}`.

The button stays available. Clicking it again generates a fresh digest and replaces the displayed one.

### Tab 3: Ledger

Read the digest history from the `digest_ledger` table, ordered by `created_at` descending. Show as a table:

| Created | Model | Projects | Status | Tokens | Cost |
|---|---|---|---|---|---|
| 2026-05-19 14:32 | claude-sonnet-4-6 | 12 | [badge] | 1,874 | $0.0097 |

> SHIPPED IMPLEMENTATION: read PostgREST directly, not via the supabase-js client. This is the call that originally 401'd:
> ```
> GET https://<project-ref>.supabase.co/rest/v1/digest_ledger?select=*&order=created_at.desc
> Headers: apikey: <publishable-key>, Authorization: Bearer <publishable-key>
> ```
> Both headers are required. Missing `apikey` is the cause of the 401.
> Defensively read the project count as `project_count ?? projects_count ?? 0` and tokens as `(input_tokens ?? 0) + (output_tokens ?? 0)`, since column naming drifted during the build. Guard `failed_checks` with `Array.isArray()` before mapping.

Clicking a row expands it inline to show the full `output` text and the `failed_checks` array if any.

`created_at` formatted as `YYYY-MM-DD HH:mm`.
`token_cost` formatted as `$0.0000` (four decimals).
Validation badge uses the same color logic as the Digest view.

Empty state: `No digests generated yet. Try the Digest tab.`

### Error handling

Any backend call that errors should show a non-modal banner at the top of the view with the error message and a retry button. Do not hide errors silently. (The retry button is what surfaced the 401 cleanly during the build, since the error string included the status code.)

### Accessibility

Keyboard navigable. Tabs activate on Enter. Buttons have visible focus rings in teal.

### Tone

The whole app should feel like an internal tool someone built for themselves and is mildly annoyed if you waste their time. No emojis. No "Welcome!" headers. No tooltips explaining what a project is.

---

## Reproduction notes

1. Set `VITE_SUPABASE_ANON_KEY` to the project's current `sb_publishable_` key. If the value is a stale legacy JWT (`eyJ...`), the Ledger tab will 401 while the Edge Function tabs keep working, because the JWT-off Edge Functions tolerate a stale key and the direct PostgREST call does not.
2. The `<project-ref>` in all three URLs is the Supabase project that holds the Edge Functions and the `digest_ledger` table. It is NOT the project Lovable auto-provisions for its own connector. If you let Lovable wire the SDK, it will point at the wrong project.
3. Do not iterate on visual taste past three or four prompt rounds. Past that you are polishing into diminishing returns.
