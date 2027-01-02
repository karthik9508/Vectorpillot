# VectorPilot — Vector Studio

A browser-based vector design app built with **Next.js 16 (App Router)**, **React 19**,
**TypeScript** and **Tailwind CSS v4**. Stage 1 delivered the canvas environment,
Stage 2 added saved documents, downloads and file import, Stage 3 brought pen,
pencil and shape drawing tools, Stage 4 added page setup with print and screen
presets, Stage 5 added a text tool plus groups, alignment, snapping and
switchable dark, grey and light workspace themes, Stage 6 added generated
barcodes and QR codes, including bulk variable-data generation for print, and
Stage 7 adds an AI design agent that builds and edits designs from prompts.
Stage 8 adds a marketing landing page, Supabase Auth account sign-up/sign-in,
protected studio access and per-account document libraries stored in Supabase
Postgres with row-level security.

## What you can do

### Canvas & drawing tools (Stages 1 + 3)

- Infinite dotted workspace with a centered artboard (`1200 × 800` by default)
- Tools: Select (`V`), Pan (`H`), Rectangle (`R`), Text (`T`), plus grouped rail
  buttons with flyout menus: **Shape** (Ellipse `O` / Polygon `Y` / Star `S`),
  **Common design** (diamond, heart, like/thumbs-up, star, lightning, chat,
  check, arrow and shield presets added as editable vector layers centered on
  the artboard), **Code** (combined QR + barcode icon; `Q` QR code / `B`
  barcode) and
  **Line / Pen / Pencil** (`L` / `P` / `N`); the shape and drawing buttons show
  the active tool's icon
- A **Keyboard shortcuts** button at the bottom of the left tool rail opens a
  shortcut reference popover inside the studio; the right inspector no longer
  carries the shortcut list
- **Pen tool**: click to place anchors, click-drag to pull out mirrored Bézier
  handles, click the first anchor to close the contour, `Enter` or double-click
  to finish an open path, `Esc` to cancel
- **Live size badges**: the `W × H` badge follows the drag while drawing any
  shape, text or code (and while drawing with pen/pencil), and stays on the
  current selection (single or multi) as it moves or resizes. A unit dropdown
  in the top toolbar switches between `px`, `mm`, `cm` and `in` for badges,
  inspector layout fields, status bar readouts and page setup; the choice is
  remembered as an editor preference and never saved into documents
- **Pencil tool**: draw freehand strokes that are simplified and smoothed into
  cubic curves automatically
- **Polygon / Star**: drag a bounding box to create a regular six-sided polygon
  or a five-point star, then restyle or resize like any other layer
- Drag to draw, click to select, drag to move, resize with 8 handles
- Shift-click to add or remove layers from the selection, or drag a marquee on
  empty canvas to select everything it touches
- Line shapes expose draggable endpoints; paths show their anchors
- Pan with the Hand tool, `Space` + drag, middle mouse, or trackpad scroll
- Zoom with `Ctrl/⌘` + scroll (anchored at the cursor), buttons, or `0` / `1`
- Inspector for position/size, fill, stroke color & width, corner radius,
  closed-path toggle, opacity; selecting multiple layers (including grouped
  common designs) exposes fill and stroke color controls that apply to every
  matching layer in the selection
- Color fields (inspector fill/stroke/background, code colours, AI task editor
  and AI design needs) include a default palette of regular neutral, brand and
  rainbow colours you can click directly; the native picker and hex input stay
  available for custom values
- **Image tracing**: select an Image layer, open **Set up & preview trace** from
  the inspector's *Image trace* section, and configure the trace before
  generating paths. The setup dialog offers quick presets (Logo & flat art,
  Detailed illustration, Photo & poster, Line art, Stencil), **Color** (2–24
  quantised palette colours) or **Silhouette** mode, detail (Low, Medium, High,
  Ultra — up to 960 px working resolution), smoothing (Sharp, Balanced, Smooth),
  optional solid-background removal with Tight/Standard/Broad tolerance,
  hide-original, and a live processed preview with palette swatches and trace
  resolution. Outlines are fitted as closed cubic Bézier paths with transparent
  holes preserved via even-odd fill. The traced paths are grouped, selected,
  placed over the image and undo as one step; everything runs in the browser
  with no upload.
- Layer list with visibility toggles and nested group rows; rename layers from
  the properties panel
- Undo / redo history (60 steps) for canvas edits
- Custom right-click context menu (the browser menu is suppressed outside text
  fields): shapes and layer rows offer cut/copy/paste, duplicate, delete,
  z-order (bring to front/forward, send backward/to back), group/ungroup and
  inline text/code editing; empty canvas offers paste, select all, undo/redo,
  fit artboard, actual size, page setup, AI agent and bulk codes
- Clipboard and ordering shortcuts: `Ctrl/⌘ C/X/V/D`, `Ctrl/⌘ A` select all,
  `Ctrl/⌘ ]` / `[` bring forward / send backward (add `Shift` for front/back)
- Copy any image from a browser (or screenshot tool) and press `Ctrl/⌘ V` to
  paste it into the workspace as an editable image layer. Supported PNG, JPEG,
  WebP, GIF and AVIF images keep their original bytes, pixels, dimensions and
  transparency when they fit document limits, so the pasted layer looks just
  like the copy; other formats and oversized copies are converted carefully.
  Paste works from the custom right-click menu too.

### Workspace appearance

- The palette button in the status bar switches the workspace behind the
  artboard between **Dark**, **Grey** and **Light** themes
- Each theme has a matching dot grid and artboard shadow, and the choice is
  remembered across reloads
- Workspace colour is an editor preference: it is never saved into documents,
  `.vectorpilot` files or SVG/PNG/PDF exports
- The VectorPilot app mark appears in the browser tab, editor/landing headers
  and installed app icons. A web app manifest (`standalone`) with `viewport-fit=cover`
  and safe-area padding lets the studio fill the whole screen when installed to a
  phone or desktop home screen

### Text (Stage 5)

- **Text tool** (`T`): click to place **artistic text** (Corel-style point text
  that hugs and grows with what you type), or drag to draw a **paragraph text**
  frame that wraps at its width; the caret appears immediately and the tool
  snaps back to Select
- Double-click any text layer to edit it inline with a real textarea overlay that
  matches the canvas typography; `Esc` or `Ctrl/⌘ Enter` finishes, and empty
  boxes are discarded
- Artistic text breaks lines only at Enter, its selection box and size badge
  hug the measured glyphs, and it grows live while you type; paragraph text
  wraps at the frame width (long words break) and its height follows the lines
- Typography panel: content, **Text type** (`Artistic` / `Paragraph`), font
  family grouped by category, size, weight, italic, left/center/right alignment,
  line height and text color
- **Bundled fonts**: 117 self-hosted typefaces plus the system Georgia/Times
  serif and monospace stacks. The catalog covers everyday sans-serif (Inter,
  Roboto, Open Sans, Montserrat, Poppins, Lato, DM Sans, Nunito, Work Sans,
  Quicksand, Ubuntu and more), serif (Playfair Display, Merriweather, Lora,
  Libre Baskerville, EB Garamond, Crimson Pro, Bitter and more), monospace
  (JetBrains Mono, Fira Code, IBM Plex Mono, Inconsolata and more), display
  (Oswald, Bebas Neue, Anton, Bungee and more) and script/handwriting (Dancing
  Script, Pacifico, Lobster, Caveat, Great Vibes and more) fonts. Font licenses
  are included in `public/fonts/LICENSES.txt`
- **Fonts manager**: open it from the Typography panel or the Document panel to
  install custom fonts from a TTF, OTF, WOFF or WOFF2 file (15 MB max) or from a
  direct font-file or CSS stylesheet URL such as a Google Fonts link. Installed
  fonts are saved in this browser (IndexedDB, up to 40) and appear in the Font
  menu; they are not written into documents, so another browser shows
  `(not installed)` and uses the fallback stack until the font is installed
  there. Fonts can be removed from the same dialog.
- SVG and PNG exports embed the fonts used by visible text layers. PDF embeds
  bundled and installed TTF/WOFF fonts as TrueType; WOFF2/OTF files and system
  fonts fall back to the base-14 Helvetica/Times/Courier PDF fonts
- Resize handles on paragraph text reflow the wrap width; on artistic text a
  vertical handle scales the type size and a side handle scales the text through
  its width
- Text exports as native `<text>` elements in SVG and as selectable text in PDF,
  and imports from SVG `<text>` elements as artistic text with transforms,
  anchors and font attributes baked in

### Groups, alignment & snapping (Stage 5)

- **Groups**: select two or more layers and press `Ctrl/⌘ G` (or use the layers
  panel / selection inspector) to group them. Clicking any member selects the
  whole group, so it moves, resizes, aligns and deletes as one unit.
  `Ctrl/⌘ Shift G` ungroups.
- Group rows in the layers panel expand to show members, carry a generated
  `Group N` name, and have one visibility toggle for the whole group
- **Alignment**: a single layer aligns to the artboard; two or more layers align
  to their combined bounds. Controls cover left/center/right and top/middle/bottom.
  With layers selected, CorelDRAW-style shortcuts align them directly: `T` top,
  `B` bottom, `C` horizontal center and `V` vertical center. With nothing
  selected, `T`/`B`/`V` still switch to the Text, Barcode and Select tools
- **Distribution**: with three or more layers selected, distribute them evenly
  horizontally or vertically while keeping the outer layers fixed
- **Multi-selection resize**: the combined selection box scales every selected
  layer proportionally, including group members, paths, text and lines
- **Snapping**: moving or resizing snaps to artboard edges/centres and to other
  layers' edges/centres, with magenta alignment guides. The magnet button in the
  status bar toggles snapping on and off.
- Groups and group membership round-trip through saved documents and
  `.vectorpilot` files; SVG, PNG and PDF exports stay flat and unchanged

### Barcodes & QR codes (Stage 6)

- **Barcode tool** (`B`) and **QR code tool** (`Q`) are one-shot tools: click on
  the canvas to place a default-sized code, or drag to set its initial box.
  The new layer is selected so its content can be edited in the inspector
- **Barcode formats**: Code 128, Code 39, EAN-13, EAN-8, UPC-A and ITF
  (Interleaved 2 of 5), with live validation messages for invalid content.
  EAN/UPC check digits are calculated automatically and ITF pads odd-length
  digit strings
- **Barcode customization**: editable content, format, bar color, background
  color, quiet zone (in modules), readable text toggle and caption size
- **QR customization**: editable text/URL (UTF-8), error correction levels
  L/M/Q/H, square / rounded / dots module styles, module color, background
  color and quiet zone
- **Inline editing**: double-click a barcode or QR layer to rewrite its content
  in place, just like text layers
- Codes are stored as editable layers (`data`, format/settings, position, size,
  colors) and render as true vectors on the canvas, in SVG and PNG, and as
  vector paths in PDF exports; they round-trip through saved documents and
  `.vectorpilot` files

### Bulk variable-data codes (Stage 6)

- Open the **Bulk QR & barcode generator** from the toolbar **Bulk codes**
  button, the Document panel, the **Bulk generate…** entry in the Code tools
  flyout, or the **Bulk generate from data…** button at the top of both the QR
  code and barcode inspector sections (which preselects that code type)
- Paste rows or load a `.csv` / `.tsv` / `.txt` file (up to 500 rows). The
  delimiter (comma, tab or semicolon) and header row are auto-detected, and can
  be overridden
- Content templates use `{{column}}` placeholders with header names (or
  `{{1}}` style column numbers), e.g. `https://example.com/{{SKU}}`; click a
  field chip to insert it. One code is generated per data row
- Supports QR codes (same error-correction, module-style, color, size and quiet
  zone options) and every barcode format (including readable caption settings)
- Per-row validation reports invalid content; invalid rows can be skipped or
  block generation
- **Page output** explicitly asks whether generated codes use **Auto pages**
  (fill each page with as many codes as fit, then continue the remaining codes
  on new pages) or **Separate pages** (one code per page with the same
  measurements and layout). Auto pages pages through the result with the
  preview arrows; when a page fills up, the remaining rows flow onto cloned
  continuation pages. Separate pages replaces the current page with the first
  code and inserts one continuation page per remaining row. Documents support
  up to 100 pages; **Download PDF** can still export every page when the output
  exceeds the document page limit
- **Template page** layout source is the default when the current page already
  has a QR code or barcode layer. Place the first code manually with the exact
  position, size, colors and style you want (plus any label text, shapes or
  groups). With **Separate pages**, each row clones the full page layout,
  artboard measurements and placed code settings onto its own page, updating
  every visible code layer of the chosen kind. With **Auto pages**, the
  current page keeps its other layers and placed code style while rows are
  arranged in an editable grid; rows beyond that page's capacity continue on
  new pages cloned from the same template layout
- **Sheet grid** layout source uses the current page size (pixels at 96 DPI)
  with margins, X/Y gaps, auto-fit or fixed rows and columns. **Auto pages**
  places as many codes as fit in that grid on each page and continues the
  remaining codes on new pages (the grid must still fit within the page
  margins); **Separate pages** places one code per page, centered with the
  margin at the configured size and style
- **Insert on canvas / Generate on this page / Generate pages** applies the
  bulk output to the workspace in one undo step; **Download PDF** exports the
  selected page output (auto-flow pages, one page per code, or a multipage
  template PDF) as true vector paths at the current artboard size (or using the
  template layout in template mode)

### AI design agent (Stage 7)

- Open the **AI design agent** from the toolbar **AI** button or the Document
  panel. Describe a social post, marketing poster, wedding/birthday invitation,
  event poster, product advertisement, product label, packaging, business card,
  restaurant menu, certificate, corporate announcement, flyer, story, banner or
  card, or ask to edit the layers already on the canvas
- **Multi-stage design pipeline** (`src/lib/ai/pipeline.ts`): composite prompts
  run intent analysis → category classification → structured brief → creative
  direction/design system → content structure → layout archetype → editable
  object generation → deterministic quality validation/correction. Supported
  categories cover all 18 design kinds above (`custom` included) and 10 styles:
  minimalist, luxury, modern, corporate, bold, vintage, festival, editorial,
  elegant and playful
- **Facts and placeholders**: user-supplied facts (dates, times, venues,
  addresses, prices, offers, sizes, contact details, menu items) are preserved
  verbatim. Missing facts become clearly editable placeholders such as
  `[Add date, time and venue]`, `[Recipient Name]`, `[email · phone · website]`
  or `[Add product details]` — the planner never invents prices, dates,
  addresses, phone numbers or emails
- **Layout, typography and colour**: nine layout archetypes (centered, grid,
  asymmetrical, split, image-led, editorial, product-focused, multi-column,
  decorative-border) selected per category and variation; measured text
  wrapping/fitting prevents clipping and long copy shrinks to fit; semantic
  palette roles (background, surface, panel, text, muted text, accent, accent
  ink, on-accent label, highlight, border) are contrast-validated and adjusted
  automatically for readable text. Tamil and mixed Tamil/English copy stays
  editable with fallback-font notes; QR codes and barcodes sit on white backing
  cards for scannability
- **Variations**: pick 1–3 design concepts in the needs form. Multiple concepts
  use distinct layout archetypes and structures (never colour-only swaps);
  review them side by side and apply the one you prefer. Extra concepts are
  produced locally so the model is still called at most once
- **Quality validation**: every plan (local or model) gets a deterministic
  report covering out-of-bounds layers, unintended overlaps, contrast, text
  fitting, missing fonts/assets, invalid page dimensions, missing content and
  preserved facts, with targeted automatic corrections. The dialog shows the
  quality score, issues and correction log. An optional env-gated AI reviewer
  can add structured advisory findings (never executes or mutates actions)
- **Progress, cancel and telemetry**: the dialog shows staged progress while
  generating, allows cancelling without touching the current document, prevents
  duplicate concurrent requests, and reports latency, AI call counts, cache
  hits and estimated cost. Repeated local plans are cached in memory for 10
  minutes; malformed model responses and provider failures fall back to the
  local planner with a visible reason
- The agent returns a plan of constrained editor actions: page
  size/background, create/update/move/duplicate/delete, select/select all/
  deselect, align, distribute, reorder (bring to front/forward, send
  backward/to back), group/ungroup, copy/cut/paste through the editor
  clipboard, document rename, page add/duplicate/delete/rename/move/switch
  (including targeting a page number), rectangles/ellipses/lines, polygons
  (triangles, diamonds, hexagons, custom side counts), stars (custom point
  counts and inner radius), custom paths from node lists, artistic or paragraph
  text, QR/barcode creation, bulk QR/barcode sheets from CSV/TSV data, code
  edits, client-side image tracing into editable vector paths, viewport
  fit/actual-size/zoom/pan, workspace snapping/theme/unit preferences and
  occasional minimalist AI image creation. Existing layers can be targeted by
  their name from the current document context, by selection, type, all layers
  or the last-created layer
- **AI images (minimal usage)**: when a prompt asks for a photo, picture,
  illustration, artwork, logo graphic, mascot or background image, the planner
  can add one `create-image` task (explicit commands such as `Generate a
  minimalist illustration of a paper boat` also work offline). An OpenAI image
  model (`gpt-image-2` by default) generates it on the server and it is inserted
  as a normal editable Image layer; vector shapes, text, QR codes and barcodes
  stay real editable layers. Each plan generates at most one image to keep image
  use sparing, and if the image provider is not configured the image task is
  skipped with a note while the rest of the design still applies
- **Confirm needs before generating**: submitting a prompt opens an editable
  needs summary instead of calling the AI immediately. Composite design prompts
  show the detected design type, page size, style, background and accent
  colours, headline, subtitle, button label, facts/details, contact line and
  the number of design concepts (1–3); plain layer-edit prompts show the
  instruction text for confirmation. Nothing is sent to the model until you
  press **Approve & generate**, and approved needs are forwarded to the
  planner as authoritative requirements
- **Generate, apply and close**: after approval the design is generated and
  applied to the workspace as normal editable layers with a single undo
  checkpoint (`Ctrl/⌘ Z` undoes the whole design), then the AI dialog closes.
  Turn off **Apply and close after generating** to review the task list first
  and use **Apply plan**; applying a reviewed plan also closes the dialog. Each
  task reports whether it applied, failed or was skipped
- **Edit any task** in the review flow with its pencil button: change page size
  and background, shape geometry/radius/colour/opacity, polygon sides, star
  points/inner ratio, path nodes/closed state, line endpoints, text content,
  mode and typography, QR/barcode data and colours, bulk code data/template/
  delimiter/header/grid/options, trace mode/colours/detail/smoothing/background
  removal/hide-original, image position/size/opacity, move/duplicate offsets,
  alignment, distribution, stacking order, viewport zoom/pan, workspace
  preferences, document and page names, page moves or page switches. Edited
  values are re-validated through the same sanitizer. If a plan was already
  auto-applied and the dialog stayed open because some tasks failed, opening
  the editor reverts that applied batch only while it is still the latest
  workspace change
- **Image tracing from prompts**: `Trace the selected image with 6 colors and
  high detail`, `Vectorize the logo as a silhouette` or `Convert the image to
  vectors and remove the background` run the same client-side tracer as the
  inspector and add ordinary editable `PathShape` layers in one undo batch.
  The source image stays visible unless the prompt explicitly asks to hide or
  replace it
- A deterministic offline planner is always available with no API key. It
  understands composite layouts plus commands such as `Add a red rectangle
  320x180 at 100, 120`, `Make the selected layers bold and white`, `Distribute
  the selected layers horizontally`, `Add a QR code for https://vectorpilot.app`,
  `Add a 6-point star 180x180 in gold`, `Draw a closed path through 100,100
  260,80 320,240`, `Add an artistic text layer saying "Hello"`, `Add bulk QR
  codes from this CSV: "Name,URL\nHome,https://vectorpilot.tech" with template
  "{{2}}"`, `Trace the selected image with 6 colors`, `Zoom to fit`, `Pan the
  canvas right 120`, `Move page 2 to the top`, `Turn snapping off, use the
  light theme and show units in millimeters`, `Copy the selected layers, then
  paste them`, `Center the title on the page`, `Bring the card to the front`,
  `Rename this document to Launch`, `Add a page and rename it to Cover`,
  `Go to page 2`, or `Generate a minimalist illustration of a paper boat`.
  Explicit image prompts use the configured OpenAI-compatible image provider
  when its key is present.
- **Optional model provider**: set `VECTORPILOT_AI_API_KEY` (or `OPENAI_API_KEY`)
  to route planning through an OpenAI-compatible `/chat/completions` endpoint.
  `VECTORPILOT_AI_BASE_URL` defaults to `https://api.openai.com/v1` (a full
  `/chat/completions` URL is also accepted) and `VECTORPILOT_AI_MODEL` to
  `gpt-4o-mini`. The model is asked for the same JSON plan and every action is
  re-validated by the shared sanitizer and deterministic quality pass before it
  reaches the editor. If a provider rejects JSON mode or `temperature`, the
  request is retried once with a minimal payload; if the model is still
  unavailable or fails, the built-in planner answers instead with a visible
  warning explaining why. Provider keys stay server-side and are never included
  in responses
- **Optional AI reviewer**: set `VECTORPILOT_REVIEW_API_KEY` (or
  `VECTORPILOT_REVIEW_ENABLED=1` to reuse the planner model key) to ask an
  OpenAI-compatible vision/text model for structured advisory findings after
  the deterministic quality pass. `VECTORPILOT_REVIEW_BASE_URL`,
  `VECTORPILOT_REVIEW_MODEL` and `VECTORPILOT_REVIEW_MAX_ATTEMPTS` (1–3) are
  optional; reviewer issues are merged into the quality report and never
  mutate actions. Without a review key the reviewer is skipped
- Press `Ctrl/⌘ Enter` or **Review design needs** to move to the confirmation
  step; examples and recent prompts (stored locally under
  `vectorpilot:ai-history`) are shown in the dialog, along with the active
  planner and an `Images · <model>` pill when AI image generation is configured
- **Tests**: `npm test` runs the deterministic `tsx` pipeline suite in
  `tests/ai-pipeline.test.ts` (categories, styles, Tamil/English copy, long and
  short text, canvas sizes, facts/placeholders, contrast, quality corrections,
  variations, caching, telemetry, reviewer parsing, executor apply/undo and a
  comparison against the captured legacy baseline in
  `tests/snapshots/legacy-ai-baseline.json`)

### Landing page & accounts (Stage 8)

- The public landing page at `/` introduces VectorPilot, its AI design agent,
  feature set and workflow, with clear paths to create an account or sign in
- `/login` provides a combined auth page: **Sign in** and **Create account**
  tabs with inline validation, password visibility toggle and friendly errors
- **Continue with Google** starts Supabase Google OAuth (`/api/auth/oauth/google`).
  The callback at `/auth/callback` exchanges the PKCE code for a Supabase
  session and sends the user to their original destination (default `/editor`).
  New Google users get an account automatically; canceled consent and OAuth
  failures return to `/login` with a friendly message
- Accounts and sessions are handled by **Supabase Auth** (email + password and
  Google OAuth). Passwords are hashed and managed by Supabase and never stored
  by VectorPilot; the display name is saved in the account's `full_name` user
  metadata (or comes from the Google profile name)
- `@supabase/ssr` keeps the Supabase session in HttpOnly cookies. The proxy
  refreshes access tokens before `/editor`, `/login` and `/api/*` requests
- **The studio at `/editor` is private**: the proxy redirects visitors without
  a session straight to `/login?next=/editor`, and the page verifies the session
  with `supabase.auth.getUser()` before rendering; unauthenticated API calls
  return `401`
- If the Supabase project requires email confirmation, sign-up shows a
  "check your inbox" notice and the user signs in after confirming. With email
  confirmation disabled, sign-up signs the user straight into the studio
- The editor toolbar shows the signed-in account and a **Sign out** menu
- All document and AI API routes require a valid Supabase session and return
  `401` without one
- Documents live in the Supabase Postgres `public.documents` table. Row-level
  security policies (`owner_id = auth.uid()`) scope every read, insert, update
  and delete to the signed-in account, and the API also filters by owner
- Signing out revokes the Supabase session and clears the auth cookies, then
  returns to the landing page

### Plans & billing

- Every account starts on the **Free** plan: up to **3 distinct designs per
  calendar month** (Asia/Kolkata) can be exported as SVG, PNG, PDF,
  `.vectorpilot` or a bulk-code PDF. Exporting the same design again in the same
  month is free, and saving a draft transfers its counted export to the saved
  document so it is not counted twice
- **Pro** removes the monthly export cap. Pricing is **₹399/month** or
  **₹2,999/year** (INR). Pro is activated through **Razorpay Orders checkout**
  with server-side signature and order/payment verification; each payment covers
  one billing period (manual renewal extends an active plan from its expiry)
- The landing page includes a public pricing section (`/#pricing`). In the
  editor, the account menu and Download menu show the current plan and monthly
  usage; Free accounts get an upgrade dialog when the export limit is reached
- Exports are gated by `POST /api/billing/export`, which calls the
  `consume_design_export` SQL function so the Free limit is enforced per account
  in Postgres. `POST /api/billing/verify` and the optional
  `POST /api/billing/webhook` activate Pro idempotently per Razorpay payment id
- Configure `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET` and the server-only
  `SUPABASE_SERVICE_ROLE_KEY`, and apply
  `supabase/migrations/0003_vectorpilot_billing.sql`. Without the migration the
  studio warns that billing is unavailable and exports fail open; without the
  Razorpay keys the Free cap still works and upgrades show a "payments not
  configured" notice. `RAZORPAY_WEBHOOK_SECRET` is optional for buyers who close
  the browser before the checkout handler runs
- Private promotional coupons can be configured with the server-only
  `BILLING_COUPONS` env variable (comma-separated `CODE:PERCENT` entries, 1–99).
  The upgrade dialog has a neutral coupon field, and `POST /api/billing/coupon`
  plus `POST /api/billing/checkout` validate codes server-side without exposing
  them in the page or client bundle. Each code is capped at **50 distinct
  accounts** through `0004_vectorpilot_coupon_redemptions.sql`: checkout reserves
  a slot, verification confirms it, and dismissed/failed checkouts release it.
  The applied percentage is stored in the Razorpay order notes and re-checked by
  `/api/billing/verify` and the webhook against the discounted amount

### SEO & discoverability

- Target keywords: **Graphic Design**, **Vector Designs App**, **Online
  Graphic Design** and **AI Graphic Design**. The landing page `title`,
  description, keywords, hero/H2/FAQ copy and structured data all include these
  phrases naturally
- `src/lib/seo.ts` is the single source for the canonical site URL
  (`NEXT_PUBLIC_SITE_URL`, defaulting to `https://vectorpilot.tech`), titles,
  descriptions, keyword list, landing FAQ copy and the JSON-LD graph
  (`Organization`, `WebSite`, `SoftwareApplication` with Free/Pro offers and
  `FAQPage`). The visible FAQ section and `FAQPage` schema share the same
  `LANDING_FAQ` array
- `src/app/opengraph-image.tsx` and `twitter-image.tsx` generate the 1200×630
  social share card; `robots.ts` allows the public site, disallows `/api/` and
  `/editor`, and points to `sitemap.ts` (sitemap lists the landing page only)
- `/login` and `/editor` send `noindex` robots metadata so private pages stay
  out of search results
- Set `GOOGLE_SITE_VERIFICATION` (or `NEXT_PUBLIC_GOOGLE_SITE_VERIFICATION`) to
  the Search Console HTML-tag token to emit the verification meta tag; it is
  read at build time, so rebuild after changing it

### Documents & files (Stage 2)

- **Save** the current design to the VectorPilot API (`Ctrl/⌘ S`), with an inline
  document title and a live saved/unsaved indicator
- **Open** any saved document from the documents dialog (`Ctrl/⌘ O`), with
  delete support and per-document timestamps
- **Pages panel** in the inspector manages multi-page documents: switch pages,
  add, duplicate, reorder, rename and delete pages (up to 100 pages per
  document). Each page has its own artboard size/background, layers and groups,
  and page operations are undoable. Unsaved-change warnings include page edits
- **Download** the design as:
  - **SVG** — editable vector output of the current page
  - **PNG** — 2× raster export of the current page (up to 4096 px)
  - **PDF** — print-ready vector document with every page at 72 DPI
  - **.vectorpilot** — editable VectorPilot JSON document with all pages
- **Import** from your computer:
  - **Images** (PNG, JPEG, WebP, GIF, BMP, AVIF) are added as a layer on
    top of the current design. Large files are downscaled to 2048 px and
    re-encoded so documents stay compact; transparency is preserved.
  - `.vectorpilot` / `.json` VectorPilot documents (legacy `.coral` files also
    import), restoring pages, artboards and layers
  - **PDF documents**: every page imports as its own workspace page (up to 100
    pages), replacing the current document; each page adopts its PDF page size
    mapped to 96 DPI. Vector fills, strokes, curves, fills with holes, embedded
    form XObjects, solid colours, clipping boxes and axis-aligned text are
    interpreted with PDF.js into editable VectorPilot path and text layers, and
    embedded raster images become image layers. Gradients/patterns, rotated or
    vertically scaled text, dashed strokes and complex clipping masks are
    skipped or approximated with a notice. Pages that produce no editable
    artwork (for example scanned PDFs) fall back to a full-page PNG image layer.
    Larger PDFs import their first 100 pages with a notice; password-protected
    PDFs are rejected with a clear message.
  - `.svg` artwork, converting `path`, `rect`, `circle`, `ellipse`, `line` and
    `text` elements (nested groups, transforms and inherited paint are baked into
    the shapes; path data supports moves, lines, cubic, smooth, quadratic and
    closed commands, while arcs and other unsupported elements are skipped
    with a notice)
- Unsaved-change warnings when closing the tab or replacing the workspace
- Toast feedback for save, open, import, delete and download actions

Saved documents live in the Supabase Postgres `public.documents` table, owned
by the signed-in account and protected by row-level security (see
`supabase/migrations/0001_vectorpilot_documents.sql`). The storage module in
`src/lib/documents/storage.ts` maps between the table's JSONB columns and the
shared document types. Multi-page documents use the optional `pages` column
added by `supabase/migrations/0002_vectorpilot_pages.sql`; until that migration
is applied, the same page list is stored inside the `artboard` JSONB as
`_pages` so saves keep working.

### Page setup (Stage 4)

- Open **Page setup** from the toolbar frame button or the Document panel
- Presets for print and screen work, with live thumbnails:
  - **Print** — A4, A3, US Letter, US Legal, Poster (default `1200 × 800`)
  - **Screen & social** — Square, Story, HD, 4K
- **Custom size** with a unit dropdown (`px`, `mm`, `cm`, `in`) and a one-click
  width/height swap; switching units converts the current values so the physical
  page size stays the same
- Sizes are clamped to `16–10000` px at 96 DPI, and presets are shown in their
  native unit (mm for paper, in for US sizes)
- The page will be refit to the viewport after applying; layer positions are
  preserved
- Page size is part of the document: it saves with the design, survives
  `.vectorpilot` round-trips, drives SVG/PNG/PDF export dimensions, and can be undone
- New documents reset to the default `1200 × 800` page

## Getting started

1. Create a project at [supabase.com](https://supabase.com).
2. Apply the database migrations in `supabase/migrations/` in order
   (`0001_vectorpilot_documents.sql`, `0002_vectorpilot_pages.sql`,
   `0003_vectorpilot_billing.sql`, then
   `0004_vectorpilot_coupon_redemptions.sql`): paste them into the Supabase
   **SQL Editor** and run them, or use the Supabase CLI with
   `supabase db push`. Multi-page saves also have a JSONB fallback, but applying
   `0002` stores pages in the dedicated `pages` column. `0003` adds
   subscriptions, design export usage, payment receipts and the billing RPCs
   (including the Free export cap). `0004` adds private coupon reservations with
   the 50-user cap.
3. Copy `.env.example` to `.env.local` and add the values from **Project
   Settings → API**: `NEXT_PUBLIC_SUPABASE_URL` and
   `NEXT_PUBLIC_SUPABASE_ANON_KEY` (the anon or publishable key;
   `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` is also accepted).
4. Install dependencies and start the dev server:

```bash
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) to see the landing page.
Create an account from **Start creating free** (or go straight to `/login`),
then you will be taken to the protected `/editor` studio.

Authentication emails (confirmation links, password resets) are sent by
Supabase Auth. If **Confirm email** is enabled in Authentication → Providers →
Email, new users confirm their address before signing in and the sign-up form
shows a check-inbox notice; disable it for instant sign-up during local
development. Add `http://localhost:3000` (and your production URL) under
Authentication → URL Configuration when using email links.

To enable **Continue with Google**:

1. In the [Google Cloud Console](https://console.cloud.google.com/apis/credentials),
   configure the OAuth consent screen and create an **OAuth client ID** of type
   **Web application**. Add your app origins (`http://localhost:3000` and
   `https://vectorpilot.tech`) under **Authorized JavaScript origins**, and add
   Supabase's callback `https://<project-ref>.supabase.co/auth/v1/callback`
   under **Authorized redirect URIs**.
2. In the Supabase Dashboard, open **Authentication → Providers → Google**,
   enable the provider, paste the Google **Client ID** and **Client Secret**,
   and save.
3. In **Authentication → URL Configuration**, add the app callback URLs:
   `http://localhost:3000/auth/callback` and
   `https://vectorpilot.tech/auth/callback` (and set the Site URL to your
   production origin). The app redirects to `/auth/callback?next=...` after
   Google consent.

No extra environment variables are needed for Google sign-in; if
`NEXT_PUBLIC_SITE_URL` is set, use the same origin in the Supabase redirect
URLs. Without the provider configured, the button returns to `/login` with a
"not enabled" notice while email/password auth keeps working.

The AI design agent works offline with its built-in planner. To enable the
OpenAI-compatible model provider, add these to `.env.local` (or `.env`, see
`.env.example`):

```bash
VECTORPILOT_AI_API_KEY=sk-...
VECTORPILOT_AI_BASE_URL=https://api.openai.com/v1   # optional; full /chat/completions URL also works
VECTORPILOT_AI_MODEL=gpt-4o-mini                    # optional
```

`OPENAI_API_KEY`, `OPENAI_BASE_URL` and `OPENAI_MODEL` are accepted as
fallbacks. Other OpenAI-compatible providers work by changing the base URL and
model (for example OpenRouter, Groq, Together, Ollama or a local gateway).
Restart `npm run dev` after changing environment variables; the AI agent status
pill should show `Model · <model>` instead of `Built-in local planner`.

DeepSeek uses its OpenAI-compatible API, so configure `.env.local` with:

```bash
VECTORPILOT_AI_API_KEY=sk-...
VECTORPILOT_AI_BASE_URL=https://api.deepseek.com
VECTORPILOT_AI_MODEL=deepseek-chat
```

`deepseek-chat` returns structured JSON plans reliably; the status pill should
show `Model · deepseek-chat` after restarting the dev server.

DeepSeek returns text plans only, so occasional AI image generation uses a
separate OpenAI-compatible image provider. Add an OpenAI key to `.env.local`:

```bash
VECTORPILOT_IMAGE_API_KEY=sk-...                    # OpenAI key; not the DeepSeek key
VECTORPILOT_IMAGE_BASE_URL=https://api.openai.com/v1  # optional
VECTORPILOT_IMAGE_MODEL=gpt-image-2                 # optional; e.g. gpt-image-2 or gpt-image-1-mini
VECTORPILOT_IMAGE_SIZE=1024x1024                    # optional; default auto-fits the image slot
VECTORPILOT_IMAGE_QUALITY=low                       # optional; defaults to low for gpt-image models
```

`OPENAI_API_KEY`, `OPENAI_BASE_URL` and `OPENAI_IMAGE_MODEL` are accepted as
fallbacks. DeepSeek plans the design, then the server enriches the plan's image
subject prompt with the approved design kind, style, palette and title so the
OpenAI-generated artwork stays relevant to the layout; when no size is set it
picks square, portrait or landscape from the image layer's aspect ratio (and
falls back to `1024x1024`). The server requests at most one image per plan only
when the prompt asks for visual artwork, converts `b64_json` or image URLs into
a self-contained PNG/JPEG/WebP data URL, and rejects oversized or invalid
results. When image generation is configured the AI dialog shows an
`Images · <model>` pill; without an image key the image task is skipped with a
visible plan note.

To enable Pro upgrades, add your Razorpay credentials and the server-only
Supabase service-role key to `.env.local` (or `.env` on the server):

```bash
SUPABASE_SERVICE_ROLE_KEY=your-service-role-key  # server-only, used for billing activation
RAZORPAY_KEY_ID=rzp_test_...                     # or rzp_live_...
RAZORPAY_KEY_SECRET=...
# Optional webhook (Razorpay dashboard → Webhooks → payment.captured):
RAZORPAY_WEBHOOK_SECRET=...
# Optional private coupons (comma-separated CODE:PERCENT entries):
# BILLING_COUPONS=PRIVATE_CODE:25
```

Private coupons are capped at **50 distinct accounts per code** by default. The
server reserves a slot atomically when a discounted Razorpay order is created,
confirms it on payment verification (or webhook) and releases it if checkout is
dismissed or fails; pending reservations expire after 24 hours. This requires
migration `0004_vectorpilot_coupon_redemptions.sql`; without it coupon checkout
reports that coupon redemptions are temporarily unavailable while normal
full-price checkout keeps working.

The webhook URL is `https://<your-domain>/api/billing/webhook`. Without Razorpay
keys the studio still runs with the Free plan cap (once migration `0003` is
applied) and the upgrade dialog explains that online payments are not configured.
Pro upgrades are one-time payments for the chosen period (₹399/month or
₹2,999/year); paying again while Pro is active extends the expiry date.

### Razorpay webhook setup

The server exposes `POST /api/billing/webhook`. The normal checkout
`/api/billing/verify` path activates Pro immediately after payment, while the
webhook backs it up if the buyer closes the browser before that request runs.
Both paths cross-check the order and payment with Razorpay and activate Pro
idempotently per payment id.

1. Generate a random webhook secret (for example 32 random bytes encoded as
   base64url). Put the same value in `.env.local` locally and `/opt/vectorpilot/app/.env`
   on the server as `RAZORPAY_WEBHOOK_SECRET=...`, then restart the app. Never
   commit the secret or expose it to browser code.
2. In the Razorpay Dashboard open **Accounts & Settings → Webhooks** and click
   **+ Add New Webhook**.
   - **URL**: `https://vectorpilot.tech/api/billing/webhook`
   - **Secret**: the same value as `RAZORPAY_WEBHOOK_SECRET`
   - **Alert email**: an address that should receive webhook failure notices
   - **Active events**: `payment.captured` and `order.paid`
3. Save the webhook. Live and Test mode keep separate webhook lists; if you test
   with `rzp_test_...` keys, create a Test-mode webhook too and keep the secret
   in sync with the environment being tested.
4. Test a payment or use Razorpay's webhook delivery logs to confirm deliveries
   return `2xx`. Endpoint responses: `503` when `RAZORPAY_WEBHOOK_SECRET` is
   missing, `400` for an invalid signature or unverifiable payment, `200` with
   `{ ok: true, ignored: true }` for unrelated events, and `200` with activation
   status for a verified payment. Razorpay retries non-2xx deliveries with
   exponential backoff for 24 hours.
5. The route verifies `X-Razorpay-Signature` as an HMAC-SHA256 of the raw request
   body using the webhook secret before parsing the JSON, then re-fetches the
   order and payment from Razorpay to verify amount, currency, interval and
   account before calling the service-role activation RPC.

Documents saved by earlier versions in `.data/documents.json` can be copied into
an existing Supabase Auth account. The import script needs the server-only
service-role key in `.env.local` (`SUPABASE_SERVICE_ROLE_KEY` — never expose it
to the browser):

```bash
npm run import:documents -- --email you@example.com
```

```bash
npm run build   # production build (Turbopack)
npm run start   # serve the production build
npm run lint    # ESLint flat config
```

## API

| Method   | Route                 | Auth | Purpose                                  |
| -------- | --------------------- | ---- | ---------------------------------------- |
| `GET`    | `/`                   | —    | Public landing page                      |
| `GET`    | `/login`              | —    | Sign-in / create-account page            |
| `GET`    | `/editor`             | ✅   | Protected vector studio                  |
| `POST`   | `/api/auth/signup`    | —    | Create an account and start a session   |
| `POST`   | `/api/auth/login`     | —    | Sign in and set the session cookie      |
| `GET`    | `/api/auth/oauth/google` | — | Start Google OAuth via Supabase        |
| `GET`    | `/auth/callback`      | —    | Exchange the OAuth code for a session    |
| `POST`   | `/api/auth/logout`    | —    | Clear the session cookie                 |
| `GET`    | `/api/auth/session`   | —    | Return the current signed-in user        |
| `GET`    | `/api/health`         | —    | Request-time health check                |
| `GET`    | `/robots.txt`         | —    | Crawl rules and sitemap URL              |
| `GET`    | `/sitemap.xml`        | —    | XML sitemap of public pages              |
| `GET`    | `/opengraph-image`, `/twitter-image` | — | Generated 1200×630 social share card |
| `GET`    | `/api/documents`      | ✅   | List the account's document summaries    |
| `POST`   | `/api/documents`      | ✅   | Create or update a document (upsert)     |
| `GET`    | `/api/documents/[id]` | ✅   | Load one full document                   |
| `DELETE` | `/api/documents/[id]` | ✅   | Delete a document                        |
| `GET`    | `/api/ai/status`      | ✅   | Report active AI planner (local/model)   |
| `POST`   | `/api/ai/plan`        | ✅   | Turn a prompt + document summary into an AI plan |
| `GET`    | `/api/billing/status` | ✅   | Plan, expiry and monthly export usage    |
| `POST`   | `/api/billing/export` | ✅   | Authorize an export and count a distinct design (Free cap) |
| `POST`   | `/api/billing/transfer-key` | ✅ | Move draft export usage to a saved document |
| `POST`   | `/api/billing/coupon` | ✅   | Validate a private coupon and preview discounted plan prices |
| `POST`   | `/api/billing/coupon/release` | ✅ | Release an unpaid coupon reservation on checkout close/failure |
| `POST`   | `/api/billing/checkout` | ✅ | Create a Razorpay order for Pro monthly/yearly (optional coupon) |
| `POST`   | `/api/billing/verify` | ✅   | Verify checkout signature + payment and activate/extend Pro |
| `POST`   | `/api/billing/webhook` | signed | Optional Razorpay `payment.captured` webhook |

Request-time handlers call `connection()` so they stay request-time under Cache
Components. Page guards use `requireUser()` and API handlers use
`getApiContext()` / `getApiUser()` with `unauthorizedResponse()` from
`src/lib/auth/server.ts`. Sessions are verified with Supabase Auth, and document
queries run through the request-scoped Supabase client so row-level security
applies. Document payloads are validated and normalized in
`src/lib/documents/model.ts` before they reach the renderer or storage. AI plan
requests are length-limited and sanitized, and model responses pass through
`sanitizeAgentPlan` before the route returns them.

## Project structure

```
src/app/page.tsx                    Public landing page (SEO copy, FAQ, JSON-LD)
src/app/robots.ts                   robots.txt (allow public, block /api + /editor)
src/app/sitemap.ts                  sitemap.xml for public pages
src/app/opengraph-image.tsx         Generated Open Graph share image
src/app/twitter-image.tsx           Generated Twitter share image
src/lib/seo.ts                      Site URL, titles, keywords, FAQ and JSON-LD
src/app/login/page.tsx              Auth page wrapper (redirects signed-in users)
src/app/auth/callback/route.ts      OAuth PKCE code exchange + session cookies
src/app/editor/page.tsx             Protected editor entry point
src/proxy.ts                        Supabase session refresh + /editor redirect
src/app/api/health/route.ts         Request-time health endpoint
src/app/api/auth/                   Signup, login, Google OAuth, logout and session routes
src/app/api/documents/              List/save + load/delete routes (auth required)
src/app/api/ai/                     Plan + status routes for the AI agent (auth required)
src/app/api/billing/                Plan status, export quota, coupon, checkout, verify and webhook routes
src/components/auth/
  auth-form.tsx                     Sign-in / create-account form
src/components/brand/
  app-icon.tsx                      VectorPilot app mark (matches favicon/icons)
src/components/editor/
  editor-shell.tsx                  Layout, shortcuts, unsaved warning
  toolbar.tsx                       Brand, undo/redo, title, file actions, account
  user-menu.tsx                     Signed-in account menu + sign out
  document-title.tsx                Editable name + save status
  document-actions.tsx              New/open/import/save/download controls
  documents-dialog.tsx              Saved documents browser
  page-setup-dialog.tsx             Page presets + custom size dialog
  bulk-codes-dialog.tsx             Bulk QR/barcode variable-data generator
  ai-agent-dialog.tsx               AI prompt, plan review and apply dialog
  toaster.tsx                       Action feedback toasts
  tool-rail.tsx                     Tool switcher, Common design and shortcuts popover
  canvas.tsx                        SVG canvas, pointer interactions, overlays
  context-menu.tsx                  Right-click menu (clipboard, ordering, canvas)
  image-trace-dialog.tsx            Pre-trace setup, presets and live preview
  inspector.tsx                     Properties, pages and layers
  pages-panel.tsx                   Page thumbnails, switching and page actions
  status-bar.tsx                    Tool, cursor, page/layer count, zoom controls
  upgrade-dialog.tsx                Free/Pro comparison, usage and Razorpay checkout
src/lib/editor/
  types.ts                          Shape / viewport / history types
  store.ts                          Zustand store (shapes, groups, selection, history)
  canvas-theme.ts                   Workspace colour themes and persistence
  geometry.ts                       Screen↔world math, bounds and resize helpers
  arrange.ts                        Align and distribute helpers
  snapping.ts                       Snap targets, move/resize snapping, guides
  path.ts                           Bézier path data, smoothing, polygon/star
  common-shapes.ts                  Common design preset icons + path parsing
  shortcuts.ts                      Shortcut reference data for the tool rail popover
  trace.ts                          Client-side raster image tracing to paths
  text.ts                           Text wrapping, measurement, line layout
  codes.ts                          Barcode encoders, QR matrix and shared geometry
  bulk-codes.ts                     CSV/TSV parsing, templates, grid layout, bulk pages
  page-presets.ts                   Page size presets, limits, matching
  factories.ts                      Shape defaults, naming, ids
  svg.ts                            SVG serialization (export)
src/lib/ai/
  types.ts                          Plan, action, target and context types
  actions.ts                        Plan/action sanitizers + colour/font helpers
  context.ts                        Compact document summary for planning
  planner-shared.ts                 Prompt parsing and layout helpers
  planner-design.ts                 Composite poster/card/social layouts
  planner.ts                        Offline deterministic prompt planner
  executor.ts                       Applies a validated plan as one undo step
  provider-prompt.ts                Model system prompt + action schema
  server.ts                         Env-configured model + local fallback
src/lib/auth/
  types.ts                          Public user type, validation + user mapping
  server.ts                         Page guards + API auth helpers
  redirect.ts                       Safe post-login paths + public request origin
  oauth.ts                          Google OAuth callback/error mapping
src/lib/billing/
  plans.ts                          Free/Pro pricing, limits, usage types and formatters
  server.ts                         Plan status, export quota RPCs and Pro activation
  coupons.ts                        Server-only coupon config, hashing and discount quotes
  coupon-redemptions.ts             Atomic 50-user coupon reservation/confirmation RPCs
  schema.ts                         Shared no-store headers + missing-schema detection
  razorpay.ts                       Server-only Razorpay Orders client + signature verification
  actions.ts                        Client export gating + draft-key transfer
  checkout.ts                       Lazy Razorpay Checkout browser script loader
  store.ts                          Client plan/usage store seeded by the editor page
src/lib/supabase/
  config.ts                         Env config + auth cookie name helper
  server.ts                         Request-scoped @supabase/ssr server client
  admin.ts                          Server-only service-role client for billing activation
src/lib/documents/
  model.ts                          Shared types + payload validation
  storage.ts                        Supabase Postgres storage (RLS-scoped)
  actions.ts                        Save/open/delete/download/import actions
  export.ts                         SVG/PNG/PDF/.vectorpilot downloads
  pdf.ts                            Dependency-free vector PDF writer
  import.ts                         System file import entry point
  import-image.ts                   Raster images → data URLs
  clipboard-image.ts                Browser clipboard images → faithful image layers
  import-pdf.ts                     PDF pages → editable layers or PNG fallback (PDF.js)
  pdf-vector.ts                     PDF operator-list interpreter → editor shapes
  import-svg.ts                     SVG parser → editor shapes
src/lib/ui/
  store.ts                          Dialog UI state
  context-menu.ts                   Right-click menu position/target state
  toast.ts                          Toast store
supabase/migrations/
  0001_vectorpilot_documents.sql    documents table + RLS policies
  0002_vectorpilot_pages.sql        optional JSONB pages column for multi-page documents
  0003_vectorpilot_billing.sql      subscriptions, design_exports, payments + quota/activation RPCs
  0004_vectorpilot_coupon_redemptions.sql  private coupon reservations + 50-user cap RPCs
scripts/
  import-local-documents.mjs        Legacy .data JSON → Supabase import
```

## Keyboard shortcuts

Click the **Keyboard shortcuts** (keyboard icon) button at the bottom of the
left tool rail to open the in-studio shortcut reference.

| Key                    | Action                          |
| ---------------------- | ------------------------------- |
| `V` / `H`              | Select tool / Pan tool          |
| `R` / `O` / `L`        | Rectangle / Ellipse / Line      |
| `Y` / `S`              | Polygon / Star                  |
| `P` / `N`              | Pen / Pencil                    |
| `T`                    | Text tool                       |
| `B` / `Q`              | Barcode / QR code tool          |
| `Enter`                | Finish the current pen path     |
| `Space` + drag         | Pan the canvas                  |
| `Ctrl/⌘` + scroll      | Zoom at cursor                  |
| `0` / `1`              | Fit artboard / 100%             |
| `+` / `-`              | Zoom in / out                   |
| `Shift` + click        | Add/remove a layer from selection |
| `T` / `B` / `C` / `V` | Align selection: top / bottom / center / vertical center |
| `Ctrl/⌘ A`             | Select all layers               |
| `Ctrl/⌘ C` / `X` / `V` | Copy / cut / paste layers or clipboard images |
| `Ctrl/⌘ D`             | Duplicate selection             |
| `Ctrl/⌘ ]` / `[`       | Bring forward / send backward   |
| `Ctrl/⌘ ⇧ ]` / `[`     | Bring to front / send to back   |
| `Ctrl/⌘ G`             | Group selection                 |
| `Ctrl/⌘ ⇧ G`           | Ungroup selection               |
| `Ctrl/⌘ S`             | Save document                   |
| `Ctrl/⌘ O`             | Open saved documents            |
| `Ctrl/⌘ Enter`         | Plan with the AI agent          |
| `F`                    | Toggle app fullscreen (no tabs) |
| Arrows (`Shift`)       | Nudge selection 1px (10px)      |
| `Delete` / `Backspace` | Delete selection                |
| `Ctrl/⌘ Z`, `Shift`    | Undo / redo                     |
| `Esc`                  | Back to Select, then deselect   |

## Roadmap

1. **Stage 1 — Canvas environment** ✅
2. **Stage 2 — Save, download & import** ✅
3. **Stage 3 — Pen, pencil & drawing tools** ✅
4. **Stage 4 — Page setup & document presets** ✅
5. **Stage 5 — Deeper vector tools** ✅ text and typography, groups, alignment,
   distribution, snapping and workspace colour themes
6. **Stage 6 — Barcodes & QR codes** ✅ generated vector codes with formats,
   editable content, colors, quiet zones and module styles, plus bulk
   variable-data generation from CSV/TSV and multipage print PDF export
7. **Stage 7 — AI automation** ✅ reviewable AI design plans from prompts,
   offline planner with optional OpenAI-compatible model provider, single-step
   undo apply
8. **Stage 8 — Accounts** ✅ landing page, Supabase Auth sign-up/sign-in,
   protected studio/API routes and per-account documents in Supabase Postgres
   with row-level security
9. **Stage 9 — Delivery**: export presets, component libraries, more file formats
10. **Stage 10 — Collaboration**: multiplayer presence, comments, version history

## Notes

- Coordinates are stored in artboard units (pixels at 100% zoom), so documents
  stay resolution-independent.
- The canvas is SVG-based: shapes stay crisp at any zoom and the document maps
  cleanly to SVG export.
- Images are embedded as data URLs inside the document, so saved documents and
  `.vectorpilot` downloads are self-contained. PDF export keeps JPEGs as JPEG and
  embeds everything else as compressed RGB with an alpha mask.
- Freeform paths store anchors plus absolute Bézier control points. Pen paths,
  pencil strokes, polygons and stars all export natively to SVG and PDF; the
  canvas, downloads and `.vectorpilot` files share the same path model.
- Text layers store their content and typography rather than outlines: SVG keeps
  editable `<text>` elements, and PDF uses the built-in Helvetica, Times and
  Courier families (chosen from the font stack and weight/italic settings).
  `mode: "artistic"` layers measure their width from the typed lines (only
  newlines break lines); `mode: "paragraph"` layers wrap at `width`. Legacy
  documents without `mode` load as paragraph text so their layout is unchanged.
- Groups are membership on the flat shape list (`groupId`) rather than a second
  tree: rendering and export still walk shapes in z-order, while the editor
  expands a group click into a multi-selection.
- Snapping targets are the artboard edges/centre and every visible, unselected
  layer's edges/centres. Guides are transient and never saved with the document.
- Barcode symbologies are encoded in `src/lib/editor/codes.ts` and QR matrices
  come from the small MIT-licensed `qrcode-generator` package (with UTF-8 byte
  encoding enabled). Codes are never flattened to bitmaps in documents: the
  canvas, SVG and PDF all draw the same bars/modules from the stored data.
- `qrcode-generator` only supplies the QR matrix; all layout, quiet zones,
  colors, captions and module shapes are handled by VectorPilot's shared geometry.
- The workspace colour (dark, grey or light) is stored in `localStorage` under
  `vectorpilot:canvas-theme` and the size unit under `vectorpilot:size-unit`;
  they change only the editor chrome and readouts, so saved documents and
  exports stay identical across themes and units.
- The artboard size drives every export: SVG uses the page as its `viewBox`,
  PNG renders at 2× the page (capped at 4096 px), and PDF uses the page size in
  points (72 DPI). Bulk PDFs share resources across pages and repeat the
  current page size for every sheet.
- The app icon is defined in `src/components/brand/app-icon.tsx` and mirrored by
  `src/app/favicon.ico`, `src/app/icon.svg`, `src/app/apple-icon.png` and the
  manifest icons under `public/icons/`. `src/app/manifest.ts` serves the
  installable web app manifest with `start_url: "/editor"` and `display: "standalone"`,
  while `viewport-fit=cover` plus `env(safe-area-inset-*)` padding keeps the
  toolbar and status bar clear of notches in full-screen mode.
- Bulk code parsing, templating, validation, grid layout, auto-flow grid/template
  page building and template-page cloning live in `src/lib/editor/bulk-codes.ts`;
  the dialog renders a lightweight grid preview or an SVG preview of the
  current template page page-by-page for auto-page and separate-page output and
  inserts real editable layers/pages using the standard factories. Generated
  pages are applied atomically through the editor store's one-history-step
  `applyTemplatePages` action.
- Image tracing runs entirely client-side: `src/lib/editor/trace.ts` draws the
  image to a detail-scaled canvas (220/380/640/960 px max dimension for
  Low/Medium/High/Ultra), applies an edge-preserving bilateral filter,
  optionally removes a solid border-connected background using a configurable
  tolerance, builds the palette from weighted median-cut plus perceptual k-means
  seeded from flat interior pixels (so anti-aliased edge blends do not pollute
  the palette), or isolates a dominant foreground silhouette, despeckles and
  absorbs tiny regions into their neighbours, snaps boundary labels with a
  colour-plus-spatial refinement pass, extracts sub-pixel iso-contours with a
  blurred mask and marching squares, and fits corner-aware cubic Bézier curves
  after closed Ramer–Douglas–Peucker simplification. Each traced layer is an
  ordinary closed `PathShape` in workspace coordinates, optionally carrying
  `holes` inner loops rendered with the even-odd fill rule in the canvas, SVG
  and PDF exports (and persisted by document sanitization). The inspector's
  `image-trace-panel.tsx` opens `image-trace-dialog.tsx`, which shows a live
  pre-trace quantised preview (`traceImagePreview`), presets and setup controls
  before inserting the paths as one grouped undo batch and optionally hiding the
  source image. Tracing adds ordinary editable path layers, so exports and saved
  documents need no special handling.
- The AI agent shares one constrained plan format between the offline planner
  and the optional model route (`src/lib/ai/types.ts`). Model output is never
  trusted directly: it is parsed into a plan, sanitized action by action, and
  executed by `src/lib/ai/executor.ts` inside one history batch. Image trace
  tasks are computed asynchronously before that batch starts so the resulting
  paths still undo as one step. Workspace preferences changed by the agent
  (snapping, canvas theme, size unit) stay editor-only and are never written
  into documents or exports. No AI settings are stored in documents; the model
  is configured only through server environment variables
  (`VECTORPILOT_AI_API_KEY` / `OPENAI_API_KEY`, `VECTORPILOT_AI_BASE_URL`,
  `VECTORPILOT_AI_MODEL`) and runs without a key in local mode.
- New shapes use the VectorPilot accent (`#FF6B57`) and rounded corners by default;
  tweak them in `src/lib/editor/factories.ts`.
- Accounts and sessions are provided by Supabase Auth (`@supabase/supabase-js`
  + `@supabase/ssr`), including Google OAuth via `/api/auth/oauth/google` and
  `/auth/callback`. Passwords never touch VectorPilot storage; the app only
  reads the verified user and their `full_name` metadata.
- Free/Pro billing lives in `public.subscriptions`, `public.design_exports` and
  `public.billing_payments` (migration `0003`). RLS lets accounts read only their
  own rows; usage is written through `security definer` RPCs, and Pro activation
  is restricted to the server-only service-role key so browser code can never
  grant itself a plan. Monthly quota periods use the Asia/Kolkata calendar.
- Documents are stored in the Supabase Postgres `public.documents` table with
  JSONB columns for artboard/groups/shapes and row-level security policies
  keyed on `owner_id = auth.uid()`. The API uses the signed-in user's Supabase
  client, so RLS is enforced in the database as well as in application filters.
- Configure `.env.local` from `.env.example`; the public Supabase URL and anon
  key are safe for the browser, while the service-role key is used only by the
  local import script and must never be exposed to client code.
- `VECTORPILOT_AUTH_SECRET`/`AUTH_SECRET` and the local `.data/users.json`,
  `.data/auth-secret` and `.data/documents.json` files are no longer used by the
  running app. The legacy `.data/documents.json` file can be imported into an
  existing account with `npm run import:documents -- --email you@example.com`
  (requires `SUPABASE_SERVICE_ROLE_KEY` in `.env.local`).
