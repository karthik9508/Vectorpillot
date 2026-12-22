import type { MetadataRoute } from "next";
import { SITE_URL } from "@/lib/seo";

// The public site is currently the landing page; the editor and login are
// private (noindex) routes and stay out of the sitemap.
export default function sitemap(): MetadataRoute.Sitemap {
  return [
    {
      url: `${SITE_URL}/`,
      lastModified: new Date("2026-12-22T00:00:00.000Z"),
      changeFrequency: "weekly",
      priority: 1,
    },
  ];
}
