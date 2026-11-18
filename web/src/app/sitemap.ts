import type { MetadataRoute } from "next";

export default function sitemap(): MetadataRoute.Sitemap {
  return [
    { url: "https://openvinyl.dev", changeFrequency: "weekly", priority: 1 },
    { url: "https://openvinyl.dev/login", changeFrequency: "yearly", priority: 0.3 },
  ];
}
