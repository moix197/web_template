import type { MetadataRoute } from "next";
import { getSiteUrl } from "@/lib/siteUrl";

// The site URL is a runtime setting: one Docker image serves several environments.
export const dynamic = "force-dynamic";

export default function robots(): MetadataRoute.Robots {
	const isProduction = process.env.NODE_ENV === "production";

	if (!isProduction) {
		return {
			rules: { userAgent: "*", disallow: "/" },
		};
	}

	const baseUrl = getSiteUrl();
	return {
		rules: {
			userAgent: "*",
			allow: "/",
			disallow: ["/dashboard/", "/api/"],
		},
		...(baseUrl ? { sitemap: `${baseUrl}/sitemap.xml` } : {}),
	};
}
