import type { MetadataRoute } from "next";
import { getSiteUrl, isProductionDeployment } from "@/lib/site";

export default function robots(): MetadataRoute.Robots {
  // Les déploiements de preview ne doivent jamais être indexés (contenu dupliqué).
  if (!isProductionDeployment()) {
    return { rules: { userAgent: "*", disallow: "/" } };
  }
  return {
    rules: { userAgent: "*", allow: "/", disallow: ["/api/"] },
    sitemap: new URL("/sitemap.xml", getSiteUrl()).toString(),
  };
}
