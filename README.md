# VectorPilot — Vector Studio

A browser-based vector design app built with **Next.js 16 (App Router)**, **React 19**,
**TypeScript** and **Tailwind CSS v4**. Stage 1 delivered the canvas environment,
Stage 2 added saved documents, downloads and file import, Stage 3 brought pen,
pencil and shape drawing tools, Stage 4 added page setup with print and screen
presets, Stage 5 added a text tool plus groups, alignment, snapping and
switchable dark, grey and light workspace themes, Stage 6 added generated
barcodes and QR codes, including bulk variable-data generation for print, and
Stage 7 adds an AI design agent that builds and edits designs from prompts.

## What you can do

### Canvas & drawing tools (Stages 1 + 3)

- Infinite dotted workspace with a centered artboard (`1200 × 800` by default)
- Tools: Select (`V`), Pan (`H`), Rectangle (`R`), Ellipse (`O`), Polygon (`Y`),
  Star (`S`), Text (`T`), Barcode (`B`), QR code (`Q`), plus a grouped
  **Line / Pen / Pencil** button with a flyout menu (`L` / `P` / `N`); the
  button shows the active drawing tool's icon
- **Pen tool**: click to place anchors, click-drag to pull out mirrored Bézier
  handles, click the first anchor to close the contour, `Enter` or double-click
  to finish an open path, `Esc` to cancel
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
  closed-path toggle, opacity
- Layer list with visibility toggles and nested group rows; rename layers from
  the properties panel
- Undo / redo history (60 steps) for canvas edits

### Workspace appearance

- The palette button in the status bar switches the workspace behind the
  artboard between **Dark**, **Grey** and **Light** themes
- Each theme has a matching dot grid and artboard shadow, and the choice is
  remembered across reloads
- Workspace colour is an editor preference: it is never saved into documents,
  `.vectorpilot` files or SVG/PNG/PDF exports

### Text (Stage 5)

- **Text tool** (`T`): click to place an auto-width text box, or drag to set the
  wrap width; the caret appears immediately and the tool snaps back to Select
- Double-click any text layer to edit it inline with a real textarea overlay that
  matches the canvas typography; `Esc` or `Ctrl/⌘ Enter` finishes, and empty
  boxes are discarded
- Text wraps at the box width (long words break), and the box height auto-sizes
  from the wrapped lines and line height
- Typography panel: content, font family (sans/serif/mono), size, weight, italic,
  left/center/right alignment, line height and text color
- Resize handles reflow the wrap width; dragging vertically scales the type
- Text exports as native `<text>` elements in SVG and as selectable text in PDF
  (mapped to the base-14 Helvetica/Times/Courier fonts), and imports from SVG
  `<text>` elements with transforms, anchors and font attributes baked in

### Groups, alignment & snapping (Stage 5)

- **Groups**: select two or more layers and press `Ctrl/⌘ G` (or use the layers
  panel / selection inspector) to group them. Clicking any member selects the
  whole group, so it moves, resizes, aligns and deletes as one unit.
  `Ctrl/⌘ Shift G` ungroups.
- Group rows in the layers panel expand to show members, carry a generated
  `Group N` name, and have one visibility toggle for the whole group
- **Alignment**: a single layer aligns to the artboard; two or more layers align
  to their combined bounds. Controls cover left/center/right and top/middle/bottom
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
  button, the Document panel, a code layer's inspector, or the QR/barcode
  inspector section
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
- Sheet layout uses the current page size (pixels at 96 DPI) with margins, X/Y
  gaps, auto-fit or fixed rows and columns, and a live paginated print preview
- **Insert page** places the previewed page of codes on the canvas as an
  editable group in one undo step; **Download PDF** exports every page as a
  multipage vector PDF sized to the current artboard

### AI design agent (Stage 7)

- Open the **AI design agent** from the toolbar **AI** button or the Document
  panel. Describe a poster, flyer, social post, story, banner, invitation, card
  or business card, or ask to edit the layers already on the canvas
- The agent returns a reviewable plan of constrained editor actions before
  anything changes: page size/background, create/update/move/duplicate/delete,
  select, align, distribute, group/ungroup, QR/barcode creation and code edits
- **Apply plan** runs the tasks through the normal editor store as editable
  layers and records a single undo checkpoint (`Ctrl/⌘ Z` undoes the whole
  plan). Each task reports whether it applied or why it was skipped or failed
- A deterministic offline planner is always available with no API key. It
  understands composite layouts plus commands such as `Add a red rectangle
  320x180 at 100, 120`, `Make the selected layers bold and white`, `Distribute
  the selected layers horizontally`, or `Add a QR code for https://vectorpilot.app`
- **Optional model provider**: set `VECTORPILOT_AI_API_KEY` (or `OPENAI_API_KEY`)
  to route planning through an OpenAI-compatible `/chat/completions` endpoint.
  `VECTORPILOT_AI_BASE_URL` defaults to `https://api.openai.com/v1` and
  `VECTORPILOT_AI_MODEL` to `gpt-4o-mini`. The model is asked for the same JSON plan
  and every action is re-validated by the shared sanitizer before it reaches
  the editor; if the model is missing or fails, the built-in planner answers
  instead with a visible note
- Prompt with `Ctrl/⌘ Enter`; examples and recent prompts (stored locally under
  `vectorpilot:ai-history`) are shown in the dialog, along with the active planner

### Documents & files (Stage 2)

- **Save** the current design to the VectorPilot API (`Ctrl/⌘ S`), with an inline
  document title and a live saved/unsaved indicator
- **Open** any saved document from the documents dialog (`Ctrl/⌘ O`), with
  delete support and per-document timestamps
- **Download** the design as:
  - **SVG** — editable vector output
  - **PNG** — 2× raster export (up to 4096 px)
  - **PDF** — print-ready vector document at 72 DPI page size
  - **.vectorpilot** — editable VectorPilot JSON document
- **Import** from your computer:
  - **Images** (PNG, JPEG, WebP, GIF, BMP, AVIF) are added as a layer on
    top of the current design. Large files are downscaled to 2048 px and
    re-encoded so documents stay compact; transparency is preserved.
  - `.vectorpilot` / `.json` VectorPilot documents (legacy `.coral` files also
    import), restoring artboard and layers
  - `.svg` artwork, converting `path`, `rect`, `circle`, `ellipse`, `line` and
    `text` elements (nested groups, transforms and inherited paint are baked into
    the shapes; path data supports moves, lines, cubic, smooth, quadratic and
    closed commands, while arcs and other unsupported elements are skipped
    with a notice)
- Unsaved-change warnings when closing the tab or replacing the canvas
- Toast feedback for save, open, import, delete and download actions

Saved documents live in `.data/documents.json` (gitignored). This file-backed
store is intentionally small: swapping it for SQLite/Postgres in a later stage
only needs the same five functions in `src/lib/documents/storage.ts`.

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

```bash
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000). The API is served by the
same Next.js process.

The AI design agent works offline with its built-in planner. To enable the
optional OpenAI-compatible model provider, create `.env.local`:

```bash
VECTORPILOT_AI_API_KEY=sk-...
VECTORPILOT_AI_BASE_URL=https://api.openai.com/v1   # optional
VECTORPILOT_AI_MODEL=gpt-4o-mini                    # optional
```

`OPENAI_API_KEY`, `OPENAI_BASE_URL` and `OPENAI_MODEL` are accepted as
fallbacks. Restart `npm run dev` after changing environment variables.

```bash
npm run build   # production build (Turbopack)
npm run start   # serve the production build
npm run lint    # ESLint flat config
```

## API

| Method   | Route                 | Purpose                                  |
| -------- | --------------------- | ---------------------------------------- |
| `GET`    | `/api/health`         | Request-time health check                |
| `GET`    | `/api/documents`      | List saved document summaries            |
| `POST`   | `/api/documents`      | Create or update a document (upsert)     |
| `GET`    | `/api/documents/[id]` | Load one full document                   |
| `DELETE` | `/api/documents/[id]` | Delete a document                        |
| `GET`    | `/api/ai/status`      | Report active AI planner (local/model)   |
| `POST`   | `/api/ai/plan`        | Turn a prompt + document summary into an AI plan |

All request-time handlers call `connection()` so they stay request-time under
Cache Components. Document payloads are validated and normalized in
`src/lib/documents/model.ts` before they reach the renderer or storage. AI plan
requests are length-limited and sanitized, and model responses pass through
`sanitizeAgentPlan` before the route returns them.

## Project structure

```
src/app/page.tsx                    Editor entry point (server component)
src/app/api/health/route.ts         Request-time health endpoint
src/app/api/documents/              List/save + load/delete routes
src/app/api/ai/                     Plan + status routes for the AI agent
src/components/editor/
  editor-shell.tsx                  Layout, shortcuts, unsaved warning
  toolbar.tsx                       Brand, undo/redo, title, file actions
  document-title.tsx                Editable name + save status
  document-actions.tsx              New/open/import/save/download controls
  documents-dialog.tsx              Saved documents browser
  page-setup-dialog.tsx             Page presets + custom size dialog
  bulk-codes-dialog.tsx             Bulk QR/barcode variable-data generator
  ai-agent-dialog.tsx               AI prompt, plan review and apply dialog
  toaster.tsx                       Action feedback toasts
  tool-rail.tsx                     Tool switcher with grouped drawing menu
  canvas.tsx                        SVG canvas, pointer interactions, overlays
  inspector.tsx                     Properties, layers, shortcuts reference
  status-bar.tsx                    Tool, cursor, layer count, zoom controls
src/lib/editor/
  types.ts                          Shape / viewport / history types
  store.ts                          Zustand store (shapes, groups, selection, history)
  canvas-theme.ts                   Workspace colour themes and persistence
  geometry.ts                       Screen↔world math, bounds and resize helpers
  arrange.ts                        Align and distribute helpers
  snapping.ts                       Snap targets, move/resize snapping, guides
  path.ts                           Bézier path data, smoothing, polygon/star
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
src/lib/documents/
  model.ts                          Shared types + payload validation
  storage.ts                        Serialized JSON-file storage (server)
  actions.ts                        Save/open/delete/download/import actions
  export.ts                         SVG/PNG/PDF/.vectorpilot downloads
  pdf.ts                            Dependency-free vector PDF writer
  import.ts                         System file import entry point
  import-image.ts                   Raster images → data URLs
  import-svg.ts                     SVG parser → editor shapes
src/lib/ui/
  store.ts                          Dialog UI state
  toast.ts                          Toast store
```

## Keyboard shortcuts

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
| `Ctrl/⌘ G`             | Group selection                 |
| `Ctrl/⌘ ⇧ G`           | Ungroup selection               |
| `Ctrl/⌘ S`             | Save document                   |
| `Ctrl/⌘ O`             | Open saved documents            |
| `Ctrl/⌘ Enter`         | Plan with the AI agent          |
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
8. **Stage 8 — Accounts**: auth, per-user workspaces, sharing permissions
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
  `vectorpilot:canvas-theme`; it changes only the editor chrome around the artboard,
  so saved documents and exports stay identical across themes.
- The artboard size drives every export: SVG uses the page as its `viewBox`,
  PNG renders at 2× the page (capped at 4096 px), and PDF uses the page size in
  points (72 DPI). Bulk PDFs share resources across pages and repeat the
  current page size for every sheet.
- Bulk code parsing, templating, validation and grid layout live in
  `src/lib/editor/bulk-codes.ts`; the dialog renders a lightweight preview from
  the same layout math and inserts real editable layers using the standard
  factories.
- The AI agent shares one constrained plan format between the offline planner
  and the optional model route (`src/lib/ai/types.ts`). Model output is never
  trusted directly: it is parsed into a plan, sanitized action by action, and
  executed by `src/lib/ai/executor.ts` inside one history batch. No AI settings
  are stored in documents; the model is configured only through server
  environment variables (`VECTORPILOT_AI_API_KEY` / `OPENAI_API_KEY`,
  `VECTORPILOT_AI_BASE_URL`, `VECTORPILOT_AI_MODEL`) and runs without a key in local mode.
- New shapes use the VectorPilot accent (`#FF6B57`) and rounded corners by default;
  tweak them in `src/lib/editor/factories.ts`.
- The file-backed store is single-process and intended for local development.
  Use a real database before deploying to a serverless host with a read-only
  filesystem.
