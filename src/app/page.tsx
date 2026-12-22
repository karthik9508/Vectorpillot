import type { Metadata } from "next";
import Link from "next/link";
import { AppIcon } from "@/components/brand/app-icon";
import { BILLING_PRICING, formatInr } from "@/lib/billing/plans";
import {
  buildLandingJsonLd,
  LANDING_FAQ,
  serializeJsonLd,
  SITE_DESCRIPTION,
  SITE_KEYWORDS,
  SITE_NAME,
  SITE_TITLE,
  SITE_URL,
} from "@/lib/seo";
import {
  ArrowRight,
  Barcode,
  Braces,
  Check,
  Download,
  FileText,
  Image as ImageIcon,
  Layers,
  LayoutGrid,
  LockKeyhole,
  MousePointer2,
  PenTool,
  Plus,
  Printer,
  QrCode,
  Shapes,
  ShieldCheck,
  Sparkles,
  Type,
  Undo2,
} from "lucide-react";

export const metadata: Metadata = {
  title: { absolute: SITE_TITLE },
  description: SITE_DESCRIPTION,
  keywords: [
    ...SITE_KEYWORDS,
    "free graphic design app",
    "AI design agent",
    "vector graphics editor",
    "online logo maker",
    "AI poster maker",
  ],
  alternates: { canonical: "/" },
  openGraph: {
    type: "website",
    locale: "en_US",
    url: SITE_URL,
    siteName: SITE_NAME,
    title: SITE_TITLE,
    description: SITE_DESCRIPTION,
  },
  twitter: {
    card: "summary_large_image",
    title: SITE_TITLE,
    description: SITE_DESCRIPTION,
  },
};

const FEATURES = [
  {
    icon: PenTool,
    title: "A canvas that keeps up",
    copy: "Draw with rectangles, ellipses, polygons, stars, pen curves and a smoothed pencil tool. Every shape stays editable.",
    accent: "from-[#ff8a76]/20 to-transparent",
  },
  {
    icon: LayoutGrid,
    title: "Precision without the fuss",
    copy: "Group layers, align and distribute selections, and snap to artboard edges or neighbouring shapes with live guides.",
    accent: "from-sky-400/15 to-transparent",
  },
  {
    icon: Sparkles,
    title: "An AI agent in the toolbar",
    copy: "Describe a poster or a quick edit. Review the constrained action plan first, then apply it as a single undoable step.",
    accent: "from-[#ff8a76]/20 to-transparent",
  },
  {
    icon: QrCode,
    title: "QR and barcode studio",
    copy: "Create styled QR codes plus Code 128, Code 39, EAN-13, EAN-8, UPC-A and ITF barcodes with live validation.",
    accent: "from-emerald-400/15 to-transparent",
  },
  {
    icon: Printer,
    title: "Ready for print and screen",
    copy: "Build multi-page documents with page presets, import every page of a PDF, generate bulk variable-data code sheets and download SVG, 2× PNG, PDF or .vectorpilot files.",
    accent: "from-violet-400/15 to-transparent",
  },
  {
    icon: ShieldCheck,
    title: "Private by default",
    copy: "Sign-in protects the studio and your saved documents live in your own account. Your last edits stay in the browser.",
    accent: "from-amber-400/15 to-transparent",
  },
];

const STEPS = [
  {
    number: "01",
    title: "Start from a blank canvas or a prompt",
    copy: "Draw by hand or ask the AI agent for a poster, social post, story, banner, invitation or business card.",
    icon: Shapes,
  },
  {
    number: "02",
    title: "Shape it your way",
    copy: "Everything lands as normal editable layers. Fine-tune typography, colors, spacing, groups and placement.",
    icon: MousePointer2,
  },
  {
    number: "03",
    title: "Save it and ship it",
    copy: "Keep documents in your account and export clean vectors for the web, presentations or print.",
    icon: Download,
  },
];

const PLAN_ITEMS = [
  "Set page to 1080 × 1080",
  "Add background rectangle",
  "Create headline and subtitle layers",
  "Place QR code linking to your launch page",
  "Align and group the composition",
];

const TOOLS = [
  { icon: MousePointer2, label: "Select" },
  { icon: Shapes, label: "Shapes" },
  { icon: PenTool, label: "Pen" },
  { icon: Type, label: "Text" },
  { icon: QrCode, label: "QR" },
  { icon: Barcode, label: "Barcode" },
];

const PRICING_TIERS = [
  {
    name: "Free",
    price: formatInr(0),
    cadence: "",
    description: "For quick concepts and occasional exports.",
    features: [
      "3 distinct design exports every month",
      "All drawing, text, QR and barcode tools",
      "AI design agent and image tracing",
      "SVG, PNG, PDF and .vectorpilot downloads",
    ],
    cta: "Start creating free",
    href: "/login?mode=signup",
    highlighted: false,
    badge: null as string | null,
  },
  {
    name: "Pro Monthly",
    price: formatInr(BILLING_PRICING.monthly),
    cadence: "/month",
    description: "For regular design work with no export cap.",
    features: [
      "Unlimited design exports",
      "Bulk-code PDF exports included",
      "Multi-page documents and all fonts",
      "Billed monthly · manual renewal",
    ],
    cta: "Get Pro monthly",
    href: "/editor?upgrade=monthly",
    highlighted: false,
    badge: null as string | null,
  },
  {
    name: "Pro Yearly",
    price: formatInr(BILLING_PRICING.yearly),
    cadence: "/year",
    description: "The best value for studios and print workflows.",
    features: [
      "Unlimited design exports",
      "Everything in Pro Monthly",
      "Priority for a full year of designs",
      "Billed once a year · save 37%",
    ],
    cta: "Get Pro yearly",
    href: "/editor?upgrade=yearly",
    highlighted: true,
    badge: "Best value" as string | null,
  },
];

export default function LandingPage() {
  const jsonLd = buildLandingJsonLd();

  return (
    <div className="min-h-dvh overflow-x-hidden bg-[#080a0e] pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)] text-zinc-200 selection:bg-[#ff6b57]/35 selection:text-white">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: serializeJsonLd(jsonLd) }}
      />

      {/* Header */}
      <header className="sticky top-0 z-50 border-b border-white/5 bg-[#080a0e]/80 pt-[env(safe-area-inset-top)] backdrop-blur-xl">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between px-5 sm:px-8">
          <Link href="/" className="flex items-center gap-3">
            <AppIcon className="size-8 drop-shadow-[0_6px_12px_rgba(255,107,87,0.28)]" />
            <span className="text-sm font-semibold tracking-tight text-white">
              VectorPilot
            </span>
          </Link>

          <nav className="hidden items-center gap-8 text-xs font-medium text-zinc-400 md:flex">
            <a href="#features" className="transition-colors hover:text-white">
              Features
            </a>
            <a href="#ai-agent" className="transition-colors hover:text-white">
              AI agent
            </a>
            <a href="#workflow" className="transition-colors hover:text-white">
              How it works
            </a>
            <a href="#pricing" className="transition-colors hover:text-white">
              Pricing
            </a>
            <a href="#faq" className="transition-colors hover:text-white">
              FAQ
            </a>
          </nav>

          <div className="flex items-center gap-2">
            <Link
              href="/login"
              className="hidden h-9 items-center rounded-lg px-3.5 text-xs font-medium text-zinc-300 transition-colors hover:bg-white/5 hover:text-white sm:inline-flex"
            >
              Sign in
            </Link>
            <Link
              href="/editor"
              className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-gradient-to-b from-[#ff7d69] to-[#f25843] px-4 text-xs font-semibold text-white shadow-lg shadow-[#ff6b57]/20 transition-all hover:brightness-105"
            >
              Open studio
              <ArrowRight className="size-3.5" strokeWidth={2} />
            </Link>
          </div>
        </div>
      </header>

      {/* Hero */}
      <section className="relative">
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 overflow-hidden"
        >
          <div className="absolute -top-40 left-[8%] h-[480px] w-[480px] rounded-full bg-[#ff6b57]/10 blur-[120px]" />
          <div className="absolute right-[4%] top-20 h-[420px] w-[420px] rounded-full bg-sky-500/[0.07] blur-[120px]" />
          <div className="absolute inset-0 opacity-[0.22] [background-image:radial-gradient(rgba(255,255,255,0.16)_1px,transparent_1px)] [background-size:28px_28px] [mask-image:radial-gradient(ellipse_at_top,black,transparent_70%)]" />
        </div>

        <div className="relative mx-auto grid max-w-7xl items-center gap-16 px-5 pb-24 pt-16 sm:px-8 min-[960px]:grid-cols-[1.02fr_1fr] min-[960px]:gap-8 lg:gap-12 lg:pb-32 lg:pt-24">
          <div>
            <div className="inline-flex items-center gap-2 rounded-full border border-[#ff6b57]/20 bg-[#ff6b57]/10 px-3 py-1.5 text-[11px] font-medium text-[#ff9a8c]">
              <span className="relative flex size-1.5">
                <span className="absolute inline-flex size-full animate-ping rounded-full bg-[#ff8a76] opacity-70" />
                <span className="relative inline-flex size-1.5 rounded-full bg-[#ff8a76]" />
              </span>
              AI graphic design agent now built in
            </div>

            <h1 className="mt-6 max-w-2xl text-4xl font-semibold leading-[1.06] tracking-[-0.03em] text-white sm:text-5xl lg:text-[64px]">
              Online graphic design &amp; vector design,{" "}
              <span className="bg-gradient-to-r from-[#ffb3a6] via-[#ff7d69] to-[#ff5a3f] bg-clip-text text-transparent">
                powered by AI.
              </span>
            </h1>

            <p className="mt-6 max-w-xl text-base leading-relaxed text-zinc-400 sm:text-lg">
              VectorPilot is an online graphic design app for vector designs —
              posters, logos, social graphics, print layouts and scannable
              codes. Draw it yourself or let the AI graphic design agent start
              the layout from a prompt, then refine every layer on the canvas.
            </p>

            <div className="mt-8 flex flex-col gap-3 sm:flex-row">
              <Link
                href="/login?mode=signup"
                className="group inline-flex h-12 items-center justify-center gap-2 rounded-xl bg-gradient-to-b from-[#ff7d69] to-[#f25843] px-6 text-sm font-semibold text-white shadow-xl shadow-[#ff6b57]/20 transition-all hover:brightness-105"
              >
                Start creating free
                <ArrowRight
                  className="size-4 transition-transform group-hover:translate-x-0.5"
                  strokeWidth={2}
                />
              </Link>
              <Link
                href="/editor"
                className="inline-flex h-12 items-center justify-center gap-2 rounded-xl border border-white/10 bg-white/[0.04] px-6 text-sm font-medium text-zinc-200 transition-colors hover:border-white/20 hover:bg-white/[0.07] hover:text-white"
              >
                Open the studio
              </Link>
            </div>

            <ul className="mt-7 flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-zinc-500">
              <li className="inline-flex items-center gap-1.5">
                <Check className="size-3.5 text-emerald-400" strokeWidth={2} />
                Free to start
              </li>
              <li className="inline-flex items-center gap-1.5">
                <Check className="size-3.5 text-emerald-400" strokeWidth={2} />
                No install needed
              </li>
              <li className="inline-flex items-center gap-1.5">
                <Check className="size-3.5 text-emerald-400" strokeWidth={2} />
                SVG, PNG, PDF export
              </li>
            </ul>
          </div>

          {/* Editor preview */}
          <div className="relative mx-auto w-full max-w-[580px] min-[960px]:mx-0">
            <div
              aria-hidden
              className="absolute -inset-5 rounded-[32px] bg-gradient-to-tr from-[#ff6b57]/15 via-transparent to-sky-400/10 blur-2xl"
            />

            <div className="relative overflow-hidden rounded-2xl border border-white/10 bg-[#101319] shadow-2xl shadow-black/60">
              {/* top bar */}
              <div className="flex h-11 items-center gap-3 border-b border-white/5 bg-[#131720] px-3.5">
                <AppIcon className="size-5" />
                <span className="hidden text-[10px] font-medium text-zinc-300 sm:inline">
                  Launch poster
                </span>
                <span className="hidden items-center gap-1 text-[9px] text-zinc-600 sm:inline-flex">
                  <span className="size-1 rounded-full bg-emerald-400" />
                  Saved
                </span>
                <div className="ml-auto flex items-center gap-1.5">
                  <span className="grid size-6 place-items-center rounded-md border border-white/5 bg-white/[0.03] text-zinc-500">
                    <Undo2 className="size-3" strokeWidth={1.75} />
                  </span>
                  <span className="inline-flex h-6 items-center gap-1 rounded-md border border-[#ff6b57]/25 bg-[#ff6b57]/10 px-2 text-[9px] font-medium text-[#ff9a8c]">
                    <Sparkles className="size-2.5" strokeWidth={1.75} />
                    AI
                  </span>
                  <span className="inline-flex h-6 items-center rounded-md bg-gradient-to-b from-[#ff7d69] to-[#f25843] px-2.5 text-[9px] font-semibold text-white">
                    Save
                  </span>
                </div>
              </div>

              <div className="grid h-[330px] grid-cols-[42px_1fr] sm:h-[380px] sm:grid-cols-[42px_1fr_150px]">
                {/* tool rail */}
                <div className="flex flex-col items-center gap-1 border-r border-white/5 bg-[#0e1117] py-3">
                  {TOOLS.map((tool, index) => {
                    const Icon = tool.icon;
                    return (
                      <span
                        key={tool.label}
                        title={tool.label}
                        className={`grid size-7 place-items-center rounded-lg ${
                          index === 0
                            ? "bg-[#ff6b57]/15 text-[#ff9485]"
                            : "text-zinc-600"
                        }`}
                      >
                        <Icon className="size-3.5" strokeWidth={1.75} />
                      </span>
                    );
                  })}
                </div>

                {/* canvas */}
                <div className="relative flex items-center justify-center overflow-hidden bg-[#0b0e13] p-5 [background-image:radial-gradient(rgba(255,255,255,0.12)_1px,transparent_1px)] [background-size:18px_18px]">
                  <div className="relative aspect-square w-full max-w-[270px] overflow-hidden rounded-sm bg-[#fff7ef] shadow-2xl shadow-black/50 ring-1 ring-black/20">
                    <div className="absolute -right-10 -top-10 size-40 rounded-full bg-[#ff6b57]" />
                    <div className="absolute -left-8 bottom-10 size-24 rounded-full border-[14px] border-[#1b1f29]" />
                    <div className="absolute left-5 top-5 flex items-center gap-1.5">
                      <span className="h-1 w-5 rounded-full bg-[#1b1f29]" />
                      <span className="h-1 w-2.5 rounded-full bg-[#ff6b57]" />
                    </div>
                    <div className="absolute left-5 top-12 max-w-[190px]">
                      <p className="text-[8px] font-semibold uppercase tracking-[0.22em] text-[#ff6b57]">
                        New drop · 2026
                      </p>
                      <p className="mt-1.5 font-sans text-[38px] font-bold leading-[0.9] tracking-[-0.05em] text-[#1b1f29]">
                        Launch
                        <br />
                        week.
                      </p>
                    </div>
                    <div className="absolute bottom-5 left-5 right-5 flex items-end justify-between">
                      <div className="space-y-1">
                        <span className="block h-1 w-24 rounded-full bg-[#1b1f29]/25" />
                        <span className="block h-1 w-16 rounded-full bg-[#1b1f29]/15" />
                      </div>
                      <div className="grid size-12 place-items-center rounded-md bg-white p-1 shadow-sm ring-1 ring-black/10">
                        <div className="grid size-full grid-cols-3 gap-0.5">
                          {Array.from({ length: 9 }).map((_, index) => (
                            <span
                              key={index}
                              className={`rounded-[1px] ${
                                [0, 1, 3, 5, 8, 7].includes(index)
                                  ? "bg-[#1b1f29]"
                                  : "bg-transparent"
                              }`}
                            />
                          ))}
                        </div>
                      </div>
                    </div>
                    {/* selection outline */}
                    <div className="absolute left-[17px] top-[45px] h-[140px] w-[175px] rounded border border-[#2f7df6]/70">
                      {["-left-1 -top-1", "-right-1 -top-1", "-bottom-1 -left-1", "-bottom-1 -right-1"].map(
                        (position) => (
                          <span
                            key={position}
                            className={`absolute ${position} size-2 rounded-[2px] border border-[#2f7df6] bg-white`}
                          />
                        ),
                      )}
                    </div>
                  </div>
                </div>

                {/* inspector */}
                <div className="hidden border-l border-white/5 bg-[#0e1117] p-3 sm:block">
                  <p className="text-[9px] font-semibold uppercase tracking-[0.16em] text-zinc-500">
                    Layers
                  </p>
                  <div className="mt-2.5 space-y-1.5">
                    {[
                      { label: "Headline", active: true, color: "bg-[#ff6b57]" },
                      { label: "QR code", active: false, color: "bg-zinc-500" },
                      { label: "Accent circle", active: false, color: "bg-[#ff6b57]" },
                      { label: "Background", active: false, color: "bg-zinc-500" },
                    ].map((layer) => (
                      <div
                        key={layer.label}
                        className={`flex items-center gap-2 rounded-md px-2 py-1.5 text-[9px] ${
                          layer.active
                            ? "bg-[#ff6b57]/10 text-zinc-100"
                            : "text-zinc-500"
                        }`}
                      >
                        <span className={`size-1.5 rounded-full ${layer.color}`} />
                        {layer.label}
                      </div>
                    ))}
                  </div>
                  <p className="mt-5 text-[9px] font-semibold uppercase tracking-[0.16em] text-zinc-500">
                    Fill
                  </p>
                  <div className="mt-2 flex items-center gap-2 rounded-md border border-white/5 bg-white/[0.03] px-2 py-1.5">
                    <span className="size-3 rounded-sm bg-[#ff6b57]" />
                    <span className="font-mono text-[9px] text-zinc-400">
                      #FF6B57
                    </span>
                  </div>
                  <div className="mt-4 grid grid-cols-2 gap-1.5">
                    <div className="rounded-md border border-white/5 bg-white/[0.03] px-2 py-1.5">
                      <p className="text-[8px] text-zinc-600">Width</p>
                      <p className="text-[9px] text-zinc-300">1080</p>
                    </div>
                    <div className="rounded-md border border-white/5 bg-white/[0.03] px-2 py-1.5">
                      <p className="text-[8px] text-zinc-600">Height</p>
                      <p className="text-[9px] text-zinc-300">1080</p>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* Floating AI plan card */}
            <div className="absolute -bottom-6 left-3 right-3 rounded-xl border border-white/10 bg-[#141821]/95 p-3.5 shadow-2xl shadow-black/60 backdrop-blur sm:-left-6 sm:right-auto sm:w-[290px]">
              <div className="flex items-center gap-2">
                <span className="grid size-6 place-items-center rounded-lg bg-[#ff6b57]/15 text-[#ff9485]">
                  <Sparkles className="size-3.5" strokeWidth={1.75} />
                </span>
                <div className="min-w-0">
                  <p className="truncate text-[11px] font-medium text-zinc-100">
                    “Create a launch poster with a QR code”
                  </p>
                  <p className="text-[9px] text-zinc-500">
                    Plan ready · 8 actions · one undo step
                  </p>
                </div>
              </div>
              <div className="mt-3 flex items-center gap-1.5">
                <span className="inline-flex h-6 items-center gap-1 rounded-md bg-gradient-to-b from-[#ff7d69] to-[#f25843] px-2.5 text-[9px] font-semibold text-white">
                  Apply plan
                </span>
                <span className="inline-flex h-6 items-center rounded-md border border-white/10 px-2.5 text-[9px] text-zinc-400">
                  Review
                </span>
              </div>
            </div>

            {/* Floating export chip */}
            <div className="absolute -right-2 -top-4 hidden items-center gap-2 rounded-xl border border-white/10 bg-[#141821]/95 px-3 py-2 shadow-xl shadow-black/50 backdrop-blur sm:flex">
              <Download className="size-3.5 text-emerald-400" strokeWidth={1.75} />
              <span className="text-[10px] font-medium text-zinc-200">
                SVG · PNG · PDF
              </span>
            </div>
          </div>
        </div>
      </section>

      {/* Capability strip */}
      <section className="relative border-y border-white/5 bg-white/[0.015]">
        <div className="mx-auto grid max-w-7xl grid-cols-2 gap-6 px-5 py-8 sm:px-8 lg:grid-cols-4">
          {[
            { value: "12", label: "Drawing and editing tools" },
            { value: "6", label: "Barcode and QR formats" },
            { value: "4", label: "Download formats" },
            { value: "1", label: "Undo step for AI plans" },
          ].map((stat) => (
            <div key={stat.label} className="text-center lg:text-left">
              <p className="text-2xl font-semibold tracking-tight text-white sm:text-3xl">
                {stat.value}
              </p>
              <p className="mt-1 text-[11px] text-zinc-500">{stat.label}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Features */}
      <section id="features" className="relative scroll-mt-20 py-24 sm:py-28">
        <div className="mx-auto max-w-7xl px-5 sm:px-8">
          <div className="max-w-2xl">
            <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-[#ff8f7f]">
              Everything in one canvas
            </p>
            <h2 className="mt-3 text-3xl font-semibold tracking-[-0.025em] text-white sm:text-4xl">
              Online graphic design and vector tools, without the learning
              curve.
            </h2>
            <p className="mt-4 text-sm leading-relaxed text-zinc-400 sm:text-base">
              From quick social graphics to print-ready code sheets, VectorPilot
              keeps your online graphic design workflow focused on making the
              thing.
            </p>
          </div>

          <div className="mt-12 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {FEATURES.map((feature) => {
              const Icon = feature.icon;
              return (
                <article
                  key={feature.title}
                  className="group relative overflow-hidden rounded-2xl border border-white/8 bg-white/[0.025] p-6 transition-colors hover:border-white/15 hover:bg-white/[0.04]"
                >
                  <div
                    aria-hidden
                    className={`pointer-events-none absolute -right-10 -top-10 size-36 rounded-full bg-gradient-to-br ${feature.accent} opacity-70 blur-2xl`}
                  />
                  <span className="relative grid size-10 place-items-center rounded-xl border border-white/10 bg-[#12161e] text-[#ff9a8c] shadow-lg shadow-black/30">
                    <Icon className="size-4.5" strokeWidth={1.75} />
                  </span>
                  <h3 className="relative mt-5 text-base font-medium tracking-tight text-white">
                    {feature.title}
                  </h3>
                  <p className="relative mt-2 text-sm leading-relaxed text-zinc-400">
                    {feature.copy}
                  </p>
                </article>
              );
            })}
          </div>
        </div>
      </section>

      {/* AI agent */}
      <section
        id="ai-agent"
        className="relative scroll-mt-20 overflow-hidden border-y border-white/5 bg-[#0b0e14] py-24 sm:py-28"
      >
        <div
          aria-hidden
          className="pointer-events-none absolute left-1/2 top-0 h-[380px] w-[720px] -translate-x-1/2 rounded-full bg-[#ff6b57]/10 blur-[130px]"
        />
        <div className="relative mx-auto grid max-w-7xl items-center gap-14 px-5 sm:px-8 lg:grid-cols-2">
          <div>
            <p className="inline-flex items-center gap-2 rounded-full border border-[#ff6b57]/20 bg-[#ff6b57]/10 px-3 py-1 text-[11px] font-medium text-[#ff9a8c]">
              <Sparkles className="size-3" strokeWidth={2} />
              AI graphic design agent
            </p>
            <h2 className="mt-5 max-w-xl text-3xl font-semibold tracking-[-0.025em] text-white sm:text-4xl">
              Describe the design. Review the plan. Make it yours.
            </h2>
            <p className="mt-4 max-w-lg text-sm leading-relaxed text-zinc-400 sm:text-base">
              VectorPilot&apos;s AI graphic design agent never makes surprise
              changes. It turns your prompt into a readable list of editor
              actions, applies them through the same history as manual edits,
              and keeps every layer editable.
            </p>

            <ul className="mt-7 space-y-3">
              {[
                "Works offline with a built-in deterministic planner — no API key required",
                "Optional OpenAI-compatible model provider configured on the server",
                "Every plan is validated before it reaches your canvas",
                "The whole plan applies and undoes as one history step",
              ].map((item) => (
                <li key={item} className="flex items-start gap-2.5 text-sm text-zinc-300">
                  <span className="mt-0.5 grid size-4 shrink-0 place-items-center rounded-full bg-emerald-400/15 text-emerald-400">
                    <Check className="size-2.5" strokeWidth={2.5} />
                  </span>
                  {item}
                </li>
              ))}
            </ul>

            <Link
              href="/editor"
              className="group mt-8 inline-flex h-11 items-center gap-2 rounded-xl border border-white/10 bg-white/[0.04] px-5 text-sm font-medium text-white transition-colors hover:border-[#ff6b57]/40 hover:bg-[#ff6b57]/10"
            >
              Try the AI agent in the studio
              <ArrowRight
                className="size-4 text-[#ff9a8c] transition-transform group-hover:translate-x-0.5"
                strokeWidth={2}
              />
            </Link>
          </div>

          <div className="relative">
            <div className="overflow-hidden rounded-2xl border border-white/10 bg-[#10141c] shadow-2xl shadow-black/50">
              <div className="flex items-center justify-between border-b border-white/5 px-4 py-3">
                <div className="flex items-center gap-2 text-xs font-medium text-zinc-200">
                  <span className="grid size-6 place-items-center rounded-lg bg-[#ff6b57]/15 text-[#ff9a8c]">
                    <Sparkles className="size-3.5" strokeWidth={1.75} />
                  </span>
                  AI design agent
                </div>
                <span className="rounded-full border border-emerald-400/20 bg-emerald-400/10 px-2 py-0.5 text-[9px] font-medium text-emerald-300">
                  Local planner ready
                </span>
              </div>

              <div className="space-y-4 p-4 sm:p-5">
                <div className="ml-auto max-w-[90%] rounded-2xl rounded-br-md border border-[#ff6b57]/15 bg-[#ff6b57]/10 px-4 py-3 text-sm leading-relaxed text-zinc-100">
                  Create a 1080 × 1080 launch poster with a bold headline, warm
                  coral accent and a QR code to vectorpilot.app.
                </div>

                <div className="max-w-[95%] rounded-2xl rounded-bl-md border border-white/8 bg-white/[0.03] p-4">
                  <div className="flex items-center justify-between">
                    <p className="text-xs font-medium text-zinc-200">
                      Proposed plan
                    </p>
                    <span className="text-[10px] text-zinc-500">
                      5 of 8 actions shown
                    </span>
                  </div>
                  <ul className="mt-3 space-y-2">
                    {PLAN_ITEMS.map((item, index) => (
                      <li
                        key={item}
                        className="flex items-center gap-2.5 rounded-lg border border-white/5 bg-black/20 px-3 py-2 text-xs text-zinc-300"
                      >
                        <span className="grid size-4 shrink-0 place-items-center rounded bg-[#ff6b57]/15 text-[8px] font-semibold text-[#ff9a8c]">
                          {index + 1}
                        </span>
                        {item}
                      </li>
                    ))}
                  </ul>
                  <div className="mt-4 flex items-center gap-2">
                    <span className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-gradient-to-b from-[#ff7d69] to-[#f25843] px-3 text-[11px] font-semibold text-white">
                      Apply plan
                      <ArrowRight className="size-3" strokeWidth={2} />
                    </span>
                    <span className="inline-flex h-8 items-center rounded-lg border border-white/10 px-3 text-[11px] text-zinc-400">
                      Edit prompt
                    </span>
                    <span className="ml-auto inline-flex items-center gap-1 text-[10px] text-zinc-500">
                      <Undo2 className="size-3" strokeWidth={1.75} />
                      One undo step
                    </span>
                  </div>
                </div>
              </div>
            </div>

            <div className="absolute -bottom-4 -right-3 hidden items-center gap-2 rounded-xl border border-white/10 bg-[#151a24] px-3 py-2 text-[10px] text-zinc-300 shadow-xl shadow-black/50 sm:flex">
              <LockKeyhole className="size-3.5 text-[#ff9a8c]" strokeWidth={1.75} />
              API keys stay on the server
            </div>
          </div>
        </div>
      </section>

      {/* Workflow */}
      <section id="workflow" className="scroll-mt-20 py-24 sm:py-28">
        <div className="mx-auto max-w-7xl px-5 sm:px-8">
          <div className="mx-auto max-w-2xl text-center">
            <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-[#ff8f7f]">
              How it works
            </p>
            <h2 className="mt-3 text-3xl font-semibold tracking-[-0.025em] text-white sm:text-4xl">
              From first idea to finished file in three moves.
            </h2>
            <p className="mt-4 text-sm leading-relaxed text-zinc-400 sm:text-base">
              Three steps from a blank artboard or an AI prompt to a finished
              vector design file ready for screen or print.
            </p>
          </div>

          <div className="mt-14 grid gap-5 md:grid-cols-3">
            {STEPS.map((step) => {
              const Icon = step.icon;
              return (
                <article
                  key={step.number}
                  className="relative rounded-2xl border border-white/8 bg-white/[0.025] p-7"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-xs text-[#ff8f7f]">
                      {step.number}
                    </span>
                    <span className="grid size-9 place-items-center rounded-xl border border-white/10 bg-[#12161e] text-zinc-300">
                      <Icon className="size-4" strokeWidth={1.75} />
                    </span>
                  </div>
                  <h3 className="mt-6 text-lg font-medium tracking-tight text-white">
                    {step.title}
                  </h3>
                  <p className="mt-2.5 text-sm leading-relaxed text-zinc-400">
                    {step.copy}
                  </p>
                </article>
              );
            })}
          </div>

          {/* Tool + export chips */}
          <div className="mt-10 flex flex-wrap items-center justify-center gap-2.5">
            {[
              { icon: Shapes, label: "Vector shapes" },
              { icon: PenTool, label: "Bézier paths" },
              { icon: Layers, label: "Groups & layers" },
              { icon: QrCode, label: "QR codes" },
              { icon: Barcode, label: "1D barcodes" },
              { icon: LayoutGrid, label: "Bulk code sheets" },
              { icon: Type, label: "Editable text & fonts" },
              { icon: ImageIcon, label: "Image layers" },
              { icon: LayoutGrid, label: "Multi-page documents" },
              { icon: FileText, label: "PDF import & export" },
              { icon: Braces, label: ".vectorpilot files" },
            ].map((chip) => {
              const Icon = chip.icon;
              return (
                <span
                  key={chip.label}
                  className="inline-flex items-center gap-1.5 rounded-full border border-white/8 bg-white/[0.025] px-3 py-1.5 text-[11px] text-zinc-400"
                >
                  <Icon className="size-3 text-[#ff8f7f]" strokeWidth={1.75} />
                  {chip.label}
                </span>
              );
            })}
          </div>
        </div>
      </section>

      {/* Pricing */}
      <section
        id="pricing"
        className="relative scroll-mt-20 border-y border-white/5 bg-white/[0.015] py-24 sm:py-28"
      >
        <div className="mx-auto max-w-7xl px-5 sm:px-8">
          <div className="mx-auto max-w-2xl text-center">
            <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-[#ff8f7f]">
              Plans &amp; pricing
            </p>
            <h2 className="mt-3 text-3xl font-semibold tracking-[-0.025em] text-white sm:text-4xl">
              Start free. Go Pro when you need unlimited exports.
            </h2>
            <p className="mt-4 text-sm leading-relaxed text-zinc-400 sm:text-base">
              Every account can create, edit and save designs. Free includes 3
              distinct design exports each month; Pro unlocks unlimited
              downloads for {formatInr(BILLING_PRICING.monthly)}/month or{" "}
              {formatInr(BILLING_PRICING.yearly)}/year.
            </p>
          </div>

          <div className="mt-12 grid gap-4 lg:grid-cols-3">
            {PRICING_TIERS.map((tier) => (
              <article
                key={tier.name}
                className={`relative flex flex-col rounded-2xl border p-6 ${
                  tier.highlighted
                    ? "border-[#ff6b57]/40 bg-gradient-to-b from-[#1a1214] via-[#11141b] to-[#0e1218] shadow-2xl shadow-[#ff6b57]/10"
                    : "border-white/8 bg-white/[0.025]"
                }`}
              >
                {tier.badge && (
                  <span className="absolute right-5 top-5 rounded-full border border-[#ff6b57]/30 bg-[#ff6b57]/10 px-2 py-0.5 text-[9px] font-semibold uppercase tracking-wide text-[#ff9a8c]">
                    {tier.badge}
                  </span>
                )}
                <h3 className="text-base font-medium tracking-tight text-white">
                  {tier.name}
                </h3>
                <p className="mt-4 flex items-end gap-1">
                  <span className="text-4xl font-semibold tracking-[-0.03em] text-white">
                    {tier.price}
                  </span>
                  {tier.cadence && (
                    <span className="pb-1 text-xs text-zinc-500">
                      {tier.cadence}
                    </span>
                  )}
                </p>
                <p className="mt-2 text-sm text-zinc-400">
                  {tier.description}
                </p>

                <ul className="mt-5 flex-1 space-y-2.5">
                  {tier.features.map((feature) => (
                    <li
                      key={feature}
                      className="flex items-start gap-2.5 text-sm text-zinc-300"
                    >
                      <span className="mt-0.5 grid size-4 shrink-0 place-items-center rounded-full bg-emerald-400/15 text-emerald-400">
                        <Check className="size-2.5" strokeWidth={2.5} />
                      </span>
                      {feature}
                    </li>
                  ))}
                </ul>

                <Link
                  href={tier.href}
                  className={`mt-6 inline-flex h-10 items-center justify-center gap-1.5 rounded-xl px-4 text-xs font-semibold transition-all ${
                    tier.highlighted
                      ? "bg-gradient-to-b from-[#ff7d69] to-[#f25843] text-white shadow-lg shadow-[#ff6b57]/20 hover:brightness-105"
                      : "border border-white/10 bg-white/[0.04] text-zinc-200 hover:border-white/20 hover:bg-white/[0.07] hover:text-white"
                  }`}
                >
                  {tier.cta}
                  <ArrowRight className="size-3.5" strokeWidth={2} />
                </Link>
              </article>
            ))}
          </div>

          <p className="mt-6 text-center text-[11px] text-zinc-500">
            Prices are in INR. Pro payments are one-time charges for the
            selected billing period; renewal is manual.
          </p>
        </div>
      </section>

      {/* FAQ */}
      <section id="faq" className="scroll-mt-20 py-24 sm:py-28">
        <div className="mx-auto max-w-3xl px-5 sm:px-8">
          <div className="text-center">
            <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-[#ff8f7f]">
              FAQ
            </p>
            <h2 className="mt-3 text-3xl font-semibold tracking-[-0.025em] text-white sm:text-4xl">
              Online graphic design questions, answered.
            </h2>
            <p className="mt-4 text-sm leading-relaxed text-zinc-400 sm:text-base">
              Everything you need to know about using VectorPilot as your vector
              design app and AI graphic design tool.
            </p>
          </div>

          <div className="mt-10 space-y-3">
            {LANDING_FAQ.map((item, index) => (
              <details
                key={item.question}
                open={index === 0}
                className="group rounded-2xl border border-white/8 bg-white/[0.025] px-5 py-4 transition-colors open:border-white/15 open:bg-white/[0.04]"
              >
                <summary className="flex cursor-pointer list-none items-center justify-between gap-4 text-sm font-medium text-zinc-100 [&::-webkit-details-marker]:hidden">
                  {item.question}
                  <Plus
                    className="size-4 shrink-0 text-zinc-500 transition-transform group-open:rotate-45 group-open:text-[#ff9a8c]"
                    strokeWidth={1.75}
                  />
                </summary>
                <p className="mt-3 text-sm leading-relaxed text-zinc-400">
                  {item.answer}
                </p>
              </details>
            ))}
          </div>
        </div>
      </section>

      {/* CTA */}
      <section className="border-t border-white/5 px-5 pb-24 pt-24 sm:px-8 sm:pb-28 sm:pt-28">
        <div className="relative mx-auto max-w-5xl overflow-hidden rounded-3xl border border-white/10 bg-gradient-to-br from-[#1a1214] via-[#11141b] to-[#0e1218] px-6 py-12 text-center shadow-2xl shadow-black/40 sm:px-12 sm:py-16">
          <div
            aria-hidden
            className="pointer-events-none absolute left-1/2 top-0 h-64 w-[520px] -translate-x-1/2 rounded-full bg-[#ff6b57]/15 blur-[100px]"
          />
          <div className="relative">
            <span className="mx-auto grid size-11 place-items-center rounded-2xl border border-[#ff6b57]/25 bg-[#ff6b57]/10 text-[#ff9a8c]">
              <Sparkles className="size-5" strokeWidth={1.75} />
            </span>
            <h2 className="mx-auto mt-5 max-w-2xl text-3xl font-semibold tracking-[-0.025em] text-white sm:text-4xl">
              Your next design is one prompt — or one pen stroke — away.
            </h2>
            <p className="mx-auto mt-4 max-w-xl text-sm leading-relaxed text-zinc-400">
              Create a free VectorPilot account and open the studio in seconds.
              No credit card, no downloads.
            </p>
            <div className="mt-8 flex flex-col items-center justify-center gap-3 sm:flex-row">
              <Link
                href="/login?mode=signup"
                className="group inline-flex h-12 items-center justify-center gap-2 rounded-xl bg-gradient-to-b from-[#ff7d69] to-[#f25843] px-7 text-sm font-semibold text-white shadow-xl shadow-[#ff6b57]/20 transition-all hover:brightness-105"
              >
                Create your free account
                <ArrowRight
                  className="size-4 transition-transform group-hover:translate-x-0.5"
                  strokeWidth={2}
                />
              </Link>
              <Link
                href="/login"
                className="inline-flex h-12 items-center justify-center rounded-xl border border-white/10 bg-white/[0.03] px-7 text-sm font-medium text-zinc-200 transition-colors hover:border-white/20 hover:bg-white/[0.06] hover:text-white"
              >
                Sign in
              </Link>
            </div>
          </div>
        </div>
      </section>

      {/* Footer */}
      <footer className="border-t border-white/5">
        <div className="mx-auto flex max-w-7xl flex-col items-center justify-between gap-4 px-5 pb-[max(1.75rem,env(safe-area-inset-bottom))] pt-7 text-xs text-zinc-500 sm:flex-row sm:px-8">
          <div className="flex items-center gap-2.5">
            <AppIcon className="size-6" />
            <span>
              VectorPilot — online graphic design &amp; AI vector design app
            </span>
          </div>
          <div className="flex items-center gap-5">
            <Link href="/login" className="transition-colors hover:text-zinc-200">
              Sign in
            </Link>
            <Link href="/editor" className="transition-colors hover:text-zinc-200">
              Studio
            </Link>
            <span className="inline-flex items-center gap-1.5">
              <span className="size-1.5 rounded-full bg-emerald-400" />
              Built with Next.js
            </span>
          </div>
        </div>
      </footer>
    </div>
  );
}
