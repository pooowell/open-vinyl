import type { MetadataRoute } from "next";

export default function sitemap(): MetadataRoute.Sitemap {
  return [{ url: "https://openvinyl.dev", changeFrequency: "weekly", priority: 1 }];
}
