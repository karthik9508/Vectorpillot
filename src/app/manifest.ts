import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: "VectorPilot — Online Graphic Design & AI Vector Design App",
    short_name: "VectorPilot",
    description:
      "Online graphic design and AI vector design in your browser, with QR and barcode tools, multi-page documents and SVG, PNG and PDF export.",
    start_url: "/editor",
    scope: "/",
    display: "standalone",
    orientation: "any",
    background_color: "#0b0d11",
    theme_color: "#0b0d11",
    categories: ["design", "graphics", "productivity"],
    icons: [
      {
        src: "/icons/icon-192.png",
        sizes: "192x192",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/icons/icon-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/icons/icon-maskable-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
    ],
  };
}
