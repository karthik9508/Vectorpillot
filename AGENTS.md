<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->

# VectorPilot agent guide

VectorPilot is a browser-based vector design studio. It has a public marketing
landing page, Supabase-authenticated accounts, a private SVG editor with drawing,
text, groups, snapping, barcodes/QR codes, document save/import/export, and an AI
design agent. Keep the product name **VectorPilot** in UI copy, docs and code.

## Stack

- Next.js 16.5 App Router with Cache Components, Partial Prefetching and Turbopack
- React 19 + TypeScript (strict) + Tailwind CSS v4 + lucide-react
- Zustand for editor state and history
- Supabase Auth + Supabase Postgres via `@supabase/supabase-js` and `@supabase/ssr`
- No ORM: documents are stored as JSONB columns and queried with the Supabase client
- npm is the package manager (`package-lock.json`); Node 22+

## Commands

```bash
npm run dev       # dev server (also regenerates the Next.js blocks above)
npm run build     # production build; runs TypeScript checking
npm run start     # serve the production build (run build first)
npm run lint      # ESLint flat config
npm test          # deterministic AI pipeline + PDF import + clipboard + trace suites
npx tsc --noEmit  # standalone type check
npm run import:documents -- --email you@example.com  # legacy JSON import
```

`tests/ai-pipeline.test.ts` covers the AI design pipeline (categories, styles,
facts/placeholders, typography, layouts, variations, quality corrections,
caching, telemetry, reviewer parsing, executor apply/undo and comparison with
`tests/snapshots/legacy-ai-baseline.json`). Call `clearDesignPlanCache()`
between cases that depend on cache state. `tests/pdf-import.test.ts` builds
synthetic PDFs and checks the PDF operator interpreter and import flow (paths,
strokes, curves, forms, clipping, text, images/fallback, multi-page and
artboard sizing). `tests/clipboard-image.test.ts` checks MIME sniffing,
clipboard image extraction and exact-byte data URL preservation.
`tests/image-trace.test.ts` checks trace presets/working sizes, background
tolerance detection, boundary label refinement, marching-squares contours
(including holes) and simplification/Bézier fitting. Verify changes
with `tsc`, `lint`, `build`, `npm test`, and manual/HTTP checks against a dev or
production server.

## Routes and auth

| Route | Access | Notes |
| --- | --- | --- |
| `/` | public | Landing page |
| `/login` | public | Combined sign-in / create-account form (email + Google) |
| `/auth/callback` | public | Google OAuth PKCE callback; exchanges code, sets session, redirects to safe `next` |
| `/editor` | signed in | Studio; redirects to `/login?next=/editor` |
| `/api/auth/signup`, `/api/auth/login`, `/api/auth/logout`, `/api/auth/session` | public | Supabase Auth endpoints |
| `/api/auth/oauth/google` | public | Starts Supabase Google OAuth and redirects to Google |
| `/api/documents`, `/api/documents/[id]` | signed in | List/save and load/delete |
| `/api/ai/status`, `/api/ai/plan` | signed in | Planner status and plan generation |
| `/api/billing/status`, `/api/billing/export`, `/api/billing/transfer-key` | signed in | Plan status, Free export quota, draft-key transfer |
| `/api/billing/coupon`, `/api/billing/coupon/release` | signed in | Private coupon validation/discount preview and unpaid reservation release |
| `/api/billing/checkout`, `/api/billing/verify` | signed in | Razorpay order creation (optional coupon) and payment verification |
| `/api/billing/webhook` | signed | Optional Razorpay payment activation webhook |
| `/api/health` | public | Request-time health check |
| `/robots.txt`, `/sitemap.xml`, `/opengraph-image`, `/twitter-image` | public | SEO metadata routes (`robots.ts`, `sitemap.ts`, generated OG/Twitter image) |

- `src/proxy.ts` is the Next 16 **proxy** (the replacement for `middleware.ts`).
  Do not add a `middleware.ts`. It refreshes the `@supabase/ssr` session cookies
  and fast-redirects `/editor` visits without a valid session.
- Page guards call `requireUser("/editor")` from `src/lib/auth/server.ts`.
- API routes call `getApiContext()` (user + authenticated Supabase client) or
  `getApiUser()`, and return `unauthorizedResponse()` when signed out.
- The verified user id must always come from `getApiContext()`. Never trust an
  owner id, user id or session from the request body or query string.
- Server Components cannot write cookies. Sessions are refreshed by the proxy,
  and every request creates a fresh Supabase client with `createSupabaseServerClient()`.
- Signup may require email confirmation: the route returns
  `{ user, requiresEmailConfirmation: true }` and no session. The form shows a
  check-inbox notice and the user signs in after confirming. Do not assume
  `signUp()` always produces a session.
- Logout revokes the Supabase session and deletes all `sb-*-auth-token*` cookies.
- Missing Supabase env: auth routes return `503`, protected APIs return `401`,
  `/editor` redirects to login, and the login page shows a configuration notice.
- Keep auth error copy friendly and specific: duplicate account → `409`,
  unconfirmed email → `403`, bad credentials → `401`, rate limit → `429`.

## Supabase database

- Config lives in `src/lib/supabase/config.ts`: `NEXT_PUBLIC_SUPABASE_URL` and
  `NEXT_PUBLIC_SUPABASE_ANON_KEY` (or `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`).
- The schema is `supabase/migrations/0001_vectorpilot_documents.sql`:
  - `public.documents` with `id uuid` PK, `owner_id uuid` → `auth.users`,
    JSONB `artboard`/`groups`/`shapes`, `shape_count`, `version`, timestamps.
  - RLS enabled; `anon` revoked; `authenticated` granted CRUD.
  - Policies compare `(select auth.uid()) = owner_id`.
- `supabase/migrations/0002_vectorpilot_pages.sql` adds an optional JSONB
  `pages` column for multi-page documents. When that migration has not been
  applied yet, `storage.ts` falls back to storing the page list inside the
  `artboard` JSONB as `_pages` (and a `pageCount` hint for list summaries), so
  saves keep working; apply the migration when possible and do not remove the
  fallback from `storage.ts`/`resolvePages` without updating this note.
- Apply migrations in the Supabase SQL Editor or with `supabase db push`. When
  changing the schema, add a new numbered migration instead of editing one that
  may already be applied, then update `src/lib/documents/storage.ts` and the
  types in `src/lib/documents/model.ts`.
- `supabase/migrations/0003_vectorpilot_billing.sql` adds `public.subscriptions`,
  `public.design_exports`, `public.billing_payments` and the `security definer`
  RPCs `consume_design_export`, `transfer_design_export_key` and
  `activate_pro_subscription`. It enforces the Free plan's 3 distinct design
  exports per calendar month (Asia/Kolkata) and lets only the service role grant
  Pro. Until this migration is applied, billing status reports `billingReady:
  false` and exports fail open so the studio keeps working; apply it to enforce
  the quota.
- `supabase/migrations/0004_vectorpilot_coupon_redemptions.sql` adds
  `public.coupon_redemptions` and the service-role-only `security definer` RPCs
  `coupon_redemption_status`, `reserve_coupon_redemption`,
  `confirm_coupon_redemption` and `release_coupon_redemption`. Coupon checkout
  reserves one of 50 distinct-account slots per coupon before returning a
  discounted Razorpay order, confirmation happens before Pro activation, and
  unpaid reservations are released on checkout dismiss/failure or expire after
  24 hours. If this migration is not applied, coupon validation/checkout fails
  closed with `coupon_unavailable` while full-price checkout still works.
- `SUPABASE_SERVICE_ROLE_KEY` is server-only and used by
  `scripts/import-local-documents.mjs` and the billing routes (Pro activation).
  Never expose it to browser code.
- Test connectivity without secrets: `/auth/v1/settings` with the anon key, and
  querying `rest/v1/documents` (a `PGRST205` error means the migration has not
  been applied). A `PGRST205` error on `rest/v1/subscriptions` means migration
  `0003` has not been applied.

## Documents

- App-level documents use camelCase (`ownerId`, `createdAt`) and map to
  snake_case columns in `storage.ts`.
- `DOCUMENT_VERSION` is 5. `parseDocumentInput()` in
  `src/lib/documents/model.ts` validates and normalizes every payload
  (limits: 10,000 shapes per page, 100 pages, 4,000 path nodes, 20,000 text
  characters, 32 MB image data URLs, ±1,000,000 coordinates, 120-character
  names). Top-level `artboard`/`groups`/`shapes` mirror the first page for
  legacy clients while `pages` stores the full ordered page list.
- Document ids are UUIDs in Postgres. Non-UUID ids and documents owned by another
  account return `404`; a duplicate id insert (`23505`) also maps to `404` so ids
  cannot be probed.
- `shape_count` is derived from the sum of shapes across every page on each
  save; keep it in sync if the write path changes.
- `.vectorpilot` files and legacy `.coral` files share the `VectorPilotFile`
  shape. Preserve both formats when changing document fields: `.vectorpilot`
  writes `pages` plus first-page top-level fields, and legacy files without
  `pages` load as one page.
- System import accepts images, SVG, `.vectorpilot`/`.coral`/JSON and PDF.
  Raster images are added as image layers; SVG and VectorPilot documents replace
  the workspace; PDFs are read with `pdfjs-dist` in `import-pdf.ts` (up to 100
  pages) into one page per PDF page, with each page's artboard set to that PDF
  page size at 96 DPI. `pdf-vector.ts` interprets the page operator list into
  editable layers: fills/strokes/curves/forms become `PathShape`s (multi-loop
  fills use `holes` with even-odd), axis-aligned text becomes artistic
  `TextShape`s, raster XObjects become `ImageShape`s, and clip regions are
  tracked as bounding boxes. Unsupported operators (gradients/patterns,
  rotated/vertical text, dashes, non-default caps/joins, blend/soft masks)
  produce warnings and are skipped or approximated. A page with no extracted
  shapes falls back to a full-page PNG render; empty pages stay empty. Extra
  PDF pages beyond the limit import with a notice. Tests for the interpreter and
  import flow live in `tests/pdf-import.test.ts`.
- The legacy `.data/documents.json` file is no longer read at runtime. Leave it
  untouched; it can be imported into an existing account with the import script.

## Editor

- The canvas is SVG-based and coordinates are artboard pixels at 100% zoom.
  Shapes are kept in z-order in the `shapes` array.
- Groups are membership on the flat shape list (`groupId`), not a second tree.
  Clicking a member selects the whole group; exports stay flat.
- `src/lib/editor/store.ts` (Zustand) is the single source of truth for shapes,
  groups, selection, viewport, document metadata and history (60 steps).
- Multi-page workspaces store an ordered `pages` list (each with its own
  `artboard`, `groups`, `shapes` and name) plus `activePageId`. The store mirrors
  the active page at top-level `shapes`/`groups`/`artboard`; its wrapped `set`
  keeps `pages` synchronized on every mutation, and history snapshots include
  the whole `pages` list. The Pages panel (`pages-panel.tsx`, rendered by
  `inspector.tsx`) switches, adds, duplicates, reorders, renames and deletes
  pages. SVG/PNG export the active
  page; PDF and `.vectorpilot` export all pages; saved documents persist all
  pages and `shape_count` sums every page.
- Use `checkpoint()` before a single user-visible mutation, and
  `runHistoryBatch()` when one action mutates several times (AI apply, bulk code
  insert, page setup) so it undoes as one step.
- Right-click belongs to the studio: `editor-shell.tsx` suppresses the browser
  menu except inside real text fields, `canvas.tsx` opens the custom menu for
  shapes and empty canvas, and layer rows in `inspector.tsx` reuse it. The menu
  lives in `context-menu.tsx` and is driven by `src/lib/ui/context-menu.ts`;
  clipboard/duplicate/z-order actions are store methods so shortcuts
  (`Ctrl/⌘ C/X/V/D/A`, `[`/`]`) and menu items stay in sync. The internal
  clipboard is never saved into documents. CorelDRAW-style alignment shortcuts
  (`T` top, `B` bottom, `C` horizontal center, `V` vertical center) apply to the
  current selection before tool letters; with nothing selected, `T`/`B`/`V`
  still switch tools.
- Browser clipboard images paste into the workspace through the `paste` event in
  `editor-shell.tsx` and `src/lib/documents/clipboard-image.ts`. PNG, JPEG,
  WebP, GIF and AVIF copies keep their exact bytes and natural dimensions when
  they fit document limits; other formats or oversized copies are decoded and
  re-encoded through canvas while keeping transparency/quality as high as
  possible. Pasted images become ordinary undoable `ImageShape` layers selected
  for immediate move/resize, and text fields keep native paste. In-app shape
  copy still uses the internal clipboard; switching focus away makes an external
  clipboard image win, and the context menu Paste action can read system
  clipboard images via `navigator.clipboard.read()` when supported.
- The keyboard shortcut reference lives in `src/lib/editor/shortcuts.ts` and
  opens from the **Keyboard shortcuts** button at the bottom of the left tool
  rail (`ShortcutsFlyoutButton` in `tool-rail.tsx`); the right inspector does
  not render a shortcut list. Keep that reference in sync when adding or
  changing key bindings.
- Workspace theme (dark/grey/light) and the size unit (px/mm/cm/in) are editor
  preferences stored in `localStorage`; they must never be saved into documents
  or exports. The unit drives the on-canvas size badges (shown while drawing a
  shape and for the current selection), the inspector layout fields, the status
  bar readouts and the page setup dialog's initial unit.
- Default colour swatches live in `src/lib/editor/color-palette.ts` and render
  through `src/components/editor/color-swatches.tsx` on every colour field. They
  are UI presets only: clicking one stores an ordinary lowercase hex colour in
  the document, so keep new hex presets plain 6-digit values.
- Geometry is always stored in pixels at 96 DPI. Use `formatUnitValue`,
  `formatSizeLabel`, `fromUnitValue` and `toPixels` from `page-presets.ts` to
  convert at the UI boundary; never persist converted values.
- Text layers have `mode: "artistic" | "paragraph"`. New text from a click
  (and imported SVG `<text>`) is artistic: lines break only at newlines, the
  width is measured from the content in `layoutText()`, and bounds/selection
  hug the glyphs. Dragging with the Text tool creates a paragraph frame that
  wraps at `shape.width`; legacy documents without `mode` sanitize to paragraph.
  Both modes share `layoutText`, `textLineX` and `textLineY` across the canvas,
  SVG/PDF export and the size badges. AI `create-text` actions stay paragraph
  because their alignment and placement assume an explicit wrap width.
- Built-in text fonts live in `TEXT_FONT_OPTIONS` (`src/lib/editor/text.ts`) with
  self-hosted WOFF files in `public/fonts` (licenses in
  `public/fonts/LICENSES.txt`) and `@font-face` rules in `src/app/fonts.css`,
  imported by `src/app/layout.tsx`. The 17 original families are declared in
  `text.ts`; the 100 additional everyday fonts live in
  `src/lib/editor/font-catalog.ts` (`ADDITIONAL_FONTS`, with the WOFF variants
  present on disk) and are mapped into `TEXT_FONT_OPTIONS` at module load.
  Keep the existing `sans`/`serif`/`mono` stacks first and unchanged for document
  compatibility; add new bundled fonts to `font-catalog.ts` (or `text.ts` for a
  special stack), copy their WOFF files, add matching `@font-face` rules and
  append the license text. `BUNDLED_FONT_COUNT` derives the count shown in the
  Fonts dialog.
- Custom fonts are installed in `fonts-dialog.tsx` and managed by
  `src/lib/editor/fonts.ts`: TTF/OTF/WOFF/WOFF2 validation, `FontFace` loading
  and IndexedDB persistence under `vectorpilot-fonts`. They are browser-local
  preferences and must never be saved into documents or exports as font data;
  text layers store only the CSS stack. Missing stacks must show
  `(not installed)` in the inspector and fall back through the stack.
- SVG/PNG exports embed used font data with `buildExportFontCss`; PDF embeds
  TrueType/WOFF fonts through `src/lib/documents/pdf-fonts.ts` and falls back to
  the base-14 fonts for WOFF2/OTF and system stacks. Call
  `clearTextMeasureCache()` when font faces load or fonts are installed/removed
  so text re-measures. AI `normalizeFontFamily` accepts bundled ids, labels and
  family names; `openAiPrompt()` derives its font id list from
  `TEXT_FONT_OPTIONS`, so new bundled fonts are included automatically.
- Preserve existing behavior when touching the editor: undo/redo, groups,
  snapping, alignment/distribution, page setup, barcodes/QR, text editing,
  exports and `.coral` / `.vectorpilot` compatibility.
- Adding a shape type touches several places: `src/lib/editor/types.ts`,
  `factories.ts`, `model.ts` sanitization, `canvas.tsx`, `inspector.tsx`,
  `svg.ts`, `documents/export.ts`, `documents/pdf.ts`, `import-svg.ts`, and the
  AI action types/sanitizer/executor. Search for an existing type such as
  `barcode` or `text` to find every switch and union.
- Keep canvas rendering, SVG export and PDF export consistent; codes, text and
  paths are drawn as real vectors, never flattened bitmaps.
- Bulk QR/barcode generation (`bulk-codes.ts`, `bulk-codes-dialog.tsx`) has two
  layout sources and an explicit **Page output** choice (Auto pages vs Separate
  pages). **Template page** source reads the placed code's geometry/style from
  the active page; **Sheet grid** uses margins/gaps/auto-fit or fixed
  rows/columns. **Auto pages** fills each page with up to `layout.perPage`
  valid rows and continues remaining rows on new pages, with a page navigator
  and PDF covering every page: template source keeps the page's other layers,
  groups, artboard and code style while replacing visible code layers with the
  grid (continuation pages clone the same template layout), and grid source
  grids codes into each page using the computed layout (the first page keeps
  the current page's other layers when inserted). The layout must still fit on
  one page (size/margins/gaps errors block generation). **Separate pages** puts
  one code per page with identical measurements/layout: template source clones
  the active page for every row (replacing visible code layers of the chosen
  kind with the row's value while preserving the page size, other layers, and
  code position/size/style), while sheet-grid source builds centered one-code
  pages. Multi-page output is applied in one history batch via
  `applyTemplatePages`; a single auto page of grid codes inserts on the current
  page in one undo step. Defaults follow the existing page: template + separate
  pages when the active page contains a QR/barcode layer, otherwise sheet grid
  + auto pages. The 100-page document limit blocks workspace insertion when
  auto-flow or separate output needs more pages than remain, while PDF export
  still covers every row when the limit is exceeded. Both QR code and barcode
  inspector sections show the same **Bulk generate from data…** button and the
  Code tools flyout includes a bulk entry; `openBulkCodes(kind)` preselects the
  requested code type.
- Image tracing (`src/lib/editor/trace.ts`, `image-trace-panel.tsx`,
  `image-trace-dialog.tsx`) produces ordinary closed Bézier `PathShape` layers
  in one history batch and is purely client-side. The inspector panel opens the
  pre-trace setup dialog with presets (`TRACE_PRESETS`), palette/detail/
  smoothing/background-tolerance controls, live quantised preview
  (`traceImagePreview`, capped at `TRACE_PREVIEW_MAX_DIMENSION`) and progress
  (`onProgress`). Keep it self-contained (no server route or upload), cap path
  and node counts per detail level so traced results stay editable/saveable,
  and preserve the source image layer unless the user opts to hide it.
  Palette seeding excludes high-gradient pixels and boundary labels are refined
  spatially; keep these deterministic helpers covered by
  `tests/image-trace.test.ts`.
- Common design presets live in `src/lib/editor/common-shapes.ts` and open from
  the tool rail's **Common design** flyout (`tool-rail.tsx`). Presets are filled
  24×24 SVG icon paths parsed into ordinary closed Bézier `PathShape` layers
  (one per contour, grouped together when a preset has several contours),
  centered on the artboard and inserted in one undo step. The flyout contains
  only the preset picker (no palette controls); presets insert with the default
  fill and stroke from `common-shapes.ts` and stay recolorable afterwards through
  the inspector's **Appearance**/**Color** controls. Keep presets as regular
  `path` shapes rather than new shape types or bitmaps so canvas, exports, PDF
  and document sanitization stay shared; adding a preset only needs its path
  data in that module. The parser supports `M/L/H/V/C/S/Q/T/Z` (absolute and
  relative), not arcs. Ellipse, polygon and star share the tool rail's **Shape**
  flyout (`BASIC_SHAPE_TOOLS` / `ToolFlyoutButton`) while Rectangle and Text stay
  individual rail buttons.
- `PathShape.holes` holds optional inner contour loops (used for transparent
  cut-outs in traces) rendered with the even-odd fill rule. When touching path
  rendering or geometry, update the outer `nodes` and every `holes` loop in
  `path.ts` (`buildPathD`), `canvas.tsx`, `svg.ts`, `pdf.ts` (`f*`/`B*`),
  `geometry.ts` (translate/geometryPatch/resize) and `documents/model.ts`
  sanitization, where holes share the per-path `MAX_PATH_NODES` budget.

## AI design agent

- One constrained plan format (`src/lib/ai/types.ts`) is shared by the offline
  planner and the optional model provider.
- Never execute model output directly. Parse it, sanitize every action with
  `src/lib/ai/actions.ts`, and apply it through `src/lib/ai/executor.ts` inside
  one history batch.
- Composite design prompts run through the deterministic multi-stage pipeline in
  `src/lib/ai/pipeline.ts` (intent/category/brief in `design-intent.ts`, design
  system in `design-system.ts`, colours in `color-intelligence.ts`, measured
  typography in `typography.ts`, content in `content.ts`, layouts in
  `layout-engine.ts`, decorative vectors in `assets.ts`, validation/correction
  in `quality.ts`). `planner-design.ts` is a thin bridge kept for legacy call
  sites (`isCompositeDesignPrompt`, `inferDesignBrief`, `buildDesignPlan`).
  `layout-engine.ts` needs the matching module when adding a shape/action type.
- Facts must never be invented: keep user-supplied facts verbatim and turn
  missing dates, venues, prices, recipients, contact lines or menu items into
  clearly editable bracketed placeholders with notes. Support all 18 brief kinds
  and 10 styles; category keywords include Tamil terms, and Tamil copy uses the
  system fallback font with notes.
- The local pipeline runs up to 3 variations with distinct layout archetypes
  (`archetypeFor`, never colour-only) and caches results in memory (10 min TTL,
  64 entries); call `clearDesignPlanCache()` in tests. Plans carry `quality`,
  `stages`, `archetype`, `variationId`/`variationName`. `validateAndCorrectPlan`
  and `validateModelPlan` re-check both local and model plans. Telemetry
  (request id, latency, stage timings, provider, cache, call counts, tokens,
  estimated cost, errors) is returned by `/api/ai/plan`; never include API keys
  or other secrets in responses.
- Optional reviewer env (`src/lib/ai/reviewer.ts`, advisory only, merges
  structured issues into the quality report): `VECTORPILOT_REVIEW_API_KEY`,
  `VECTORPILOT_REVIEW_ENABLED=1` (reuse planner key), `VECTORPILOT_REVIEW_BASE_URL`,
  `VECTORPILOT_REVIEW_MODEL`, `VECTORPILOT_REVIEW_MAX_ATTEMPTS` (1–3).
- The deterministic offline planner must keep working with no API key. Optional
  provider env: `VECTORPILOT_AI_API_KEY` (or `OPENAI_API_KEY`),
  `VECTORPILOT_AI_BASE_URL` (default `https://api.openai.com/v1`; a full
  `/chat/completions` URL is also accepted), `VECTORPILOT_AI_MODEL` (default
  `gpt-4o-mini`).
- Optional AI image env (used for occasional `create-image` tasks, at most one
  per plan): `VECTORPILOT_IMAGE_API_KEY` (or `OPENAI_IMAGE_API_KEY` /
  `OPENAI_API_KEY`), `VECTORPILOT_IMAGE_BASE_URL` (default
  `https://api.openai.com/v1`), `VECTORPILOT_IMAGE_MODEL` (default
  `gpt-image-2`), `VECTORPILOT_IMAGE_SIZE` (default auto: square, portrait or
  landscape from the image layer slot and approved brief) and
  `VECTORPILOT_IMAGE_QUALITY` (defaults to `low` for `gpt-image*` models).
  Image tasks are attached server-side after sanitization as validated
  `data:image/...;base64,...` URLs; never accept model-supplied image data.
  `buildDesignImagePrompt` in `image.ts` enriches the planner's subject prompt
  with the approved brief (kind, style, palette, title, canvas) and the server
  picks an output size matching the slot so generated artwork fits the design.
  Without an image key the image task is dropped with a plan note.
- The AI dialog always asks for confirmation before calling the planner. For
  composite design prompts it infers an editable `DesignBrief`
  (`src/lib/ai/brief.ts`: kind, size, style, colours, headline, subtitle, CTA,
  details/facts, contact) and shows it in `ai-needs-form.tsx`, including a
  1–3 design-concepts picker and a plain edit prompt confirms the instruction
  text. Approving submits `{ prompt, brief?, variations? }` to `/api/ai/plan`;
  `parsePlanRequest` validates `variations` (1–3, default 1);
  `sanitizeDesignBrief` re-validates the brief server-side and the approved
  fields override conflicting details in both the model request
  (`approvedNeeds`) and the offline planner (`createLocalPlan` brief arg).
  Never call the model from the dialog before approval.
- After approval the dialog auto-applies successful single-concept plans and
  closes; if the user turns off auto-apply, or when multiple design concepts
  were requested, generated plans are reviewed in the dialog first (pick a
  concept, optional inline task edits) and applying a successful plan closes
  the dialog. Both paths use the same sanitizer and `applyAgentPlan` single
  history batch. Plans with failed tasks stay open for inspection. The dialog
  shows staged progress, supports cancelling (current document stays untouched),
  blocks duplicate concurrent requests, and displays quality, variations,
  stages and telemetry. Model failures fall back to the local planner with
  `fallbackReason` shown in the dialog; the HTTP request retries once with a
  minimal payload if a provider rejects JSON mode/temperature. `/api/ai/plan`
  forwards `request.signal` for cancellation and responds with
  `Cache-Control: private, no-store`.
- Each plan task can be edited inline in review mode
  (`src/components/editor/ai-task-editor.tsx`); edits are re-validated with
  `sanitizeAgentAction` before replacing the task action. If a plan was already
  applied and the dialog stayed open because of failures, starting an edit
  reverts that single history batch only while it is still the latest
  workspace change, then lets the edited plan be re-applied.
- AI settings are server-only and are never stored in documents. Never send the
  API key to the client or include it in error responses.
- Adding an AI action means updating the action types, the sanitizer, the
  executor, the provider prompt/schema, and the offline planner.

## Plans and billing

- Plans: **Free** = 3 distinct design exports per calendar month (IST);
  **Pro** = unlimited exports at ₹399/month or ₹2,999/year (INR).
- Server enforcement lives in `src/lib/billing/server.ts` and the
  `/api/billing/*` routes. Never trust a plan or quota value from the client;
  the verified user comes from `getApiContext()` and usage is written by the
  SQL RPCs.
- Every export path (`downloadDesign` for SVG/PNG/PDF/.vectorpilot and the
  bulk-codes PDF download) must call `authorizeDesignExport()` before generating
  a file. A design is keyed by `doc:<documentId>` for saved documents and
  `draft:<draftId>` for unsaved workspaces; saving a draft calls
  `/api/billing/transfer-key` so the same design is not counted twice.
- Razorpay is server-only (`src/lib/billing/razorpay.ts`): orders are created
  in `/api/billing/checkout`, and `/api/billing/verify` (plus the optional
  signed webhook) cross-checks the order and payment with Razorpay before
  calling the service-role `activate_pro_subscription` RPC. Pro is a one-time
  payment per period with manual renewal; paying again extends from the current
  expiry. Never send `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET` or the
  service-role key to the browser.
- Env: `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `SUPABASE_SERVICE_ROLE_KEY`,
  optional `RAZORPAY_WEBHOOK_SECRET` and optional private `BILLING_COUPONS`
  (comma-separated `CODE:PERCENT`, 1–99). Without Razorpay keys, upgrades show
  a not-configured notice while the Free cap still applies (once migration
  `0003` is applied). The Razorpay webhook endpoint verifies the
  `X-Razorpay-Signature` HMAC over the raw body, accepts `payment.captured` and
  `order.paid`, ignores other signed events with `2xx`, and re-verifies each
  payment with Razorpay before idempotent activation; see the README for the
  dashboard setup steps.
- Promotional coupons live only in server env (`src/lib/billing/coupons.ts`):
  validate codes on the server in `/api/billing/coupon` and
  `/api/billing/checkout`, compute discounted paise server-side, record
  `coupon_percent` in Razorpay order notes, and have `verifyOrderPayment()`
  re-check the discounted order/payment amount. Coupons are capped at 50
  distinct accounts per code (`MAX_COUPON_REDEMPTIONS` in
  `coupon-redemptions.ts` + migration `0004`); never enforce or trust limits from
  the client. Never add real coupon codes to source, docs, `.env.example`,
  `NEXT_PUBLIC_*` variables or public pages; the upgrade dialog only shows a
  neutral coupon input and applied discount.
- Billing UI: landing pricing section (`src/app/page.tsx`), plan badge/usage in
  `user-menu.tsx` and the Download menu (`document-actions.tsx`), and
  `upgrade-dialog.tsx` for plan selection + Razorpay Checkout. `/editor?upgrade=monthly|yearly`
  opens the upgrade dialog after sign-in. Keep prices and limits in
  `src/lib/billing/plans.ts` so UI and server stay in sync.

## SEO

- Target keywords: Graphic Design, Vector Designs App, Online Graphic Design,
  AI Graphic Design. Keep the landing page title/description/hero/FAQ copy
  keyword-focused without stuffing.
- `src/lib/seo.ts` holds the canonical site URL (`NEXT_PUBLIC_SITE_URL`,
  default `https://vectorpilot.tech`), title/description/keywords, the
  `LANDING_FAQ` list (shared by the visible FAQ section and FAQPage JSON-LD) and
  `buildLandingJsonLd()` (Organization, WebSite, SoftwareApplication offers,
  FAQPage). `src/app/layout.tsx` owns `metadataBase`, title template, default
  Open Graph/Twitter metadata and robots directives; `src/app/page.tsx` overrides
  them for the landing page and renders the JSON-LD `<script>`.
- `/login` and `/editor` must stay `noindex`; `/robots.txt` allows the public
  site and disallows `/api/` and `/editor`. When adding public pages, add them
  to `src/app/sitemap.ts` and `src/lib/seo.ts` as needed.

## Conventions

- TypeScript strict mode, `@/*` → `src/*`, double quotes, 2-space indentation,
  trailing commas. Follow the style of the surrounding file.
- Default to Server Components; add `"use client"` only for interactive UI
  (editor, dialogs, forms, menus).
- Next 16 Cache Components: request-time work needs `await connection()` in GET
  route handlers or `await io()` in helpers used during prerendering
  (`getCurrentUser()` already does this). `cookies()` is async.
- API JSON responses that touch user data set
  `Cache-Control: private, no-store`. Log server failures with `console.error`
  and return a short, friendly message without internal details.
- Use ISO strings for timestamps at boundaries.
- UI follows the existing dark zinc/white-opacity surfaces, lucide icons, the
  `#FF6B57` accent, accessible labels, disabled/loading states and toast
  feedback.
- Brand identity: `src/components/brand/app-icon.tsx` is the single UI app mark
  and must stay in sync with `src/app/favicon.ico`, `icon.svg`, `apple-icon.png`
  and `public/icons/*` (manifest icons). Keep `manifest.ts` standalone entry and
  `viewportFit: "cover"` / safe-area padding intact so the app fills the screen
  cleanly when installed.
- Keep `.env.example` and `README.md` in sync when adding routes, env vars,
  migrations or user-facing behavior. `.env*` is gitignored except
  `.env.example`; never commit `.env`, `.env.local`, `.data/` or `.next/`.
- When testing against a real Supabase project, avoid creating accounts in the
  user's project unless asked; email confirmation and email rate limits may
  apply. Prefer disposable test data and clean it up.

## Verification checklist

1. `npx tsc --noEmit`, `npm run lint`, `npm run build`.
2. Signed out: `/editor` → `/login?next=%2Feditor`; protected APIs → `401`;
   `/login` renders without a config warning when env is set.
3. Signed in: `/editor` renders, session endpoint returns the user, logout
   revokes the session and clears cookies.
4. Documents: create → list → get → update → delete; a second account cannot
   read, overwrite or delete the first account's document (expect `404`).
5. Exports/imports: SVG import, `.vectorpilot` / `.coral` round-trip, PNG and PDF
   output still render the document correctly.
6. AI: status reports the active planner; plan generation works with no API key;
   applying a plan is a single undo step.
7. Billing: `/api/billing/status` requires auth and reports plan/usage; with
   migration `0003` applied a Free account can export 3 distinct designs per
   month and re-export them; a fourth design returns `402`; Pro activation is
   idempotent per Razorpay payment id.
