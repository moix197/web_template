import type { MetadataRoute } from "next";

// scope is "/" (whole origin). Per-tenant manifest scopes are not viable
// with path-based tenants on a shared origin — each tenant path is not
// a distinct install identity. Tenant branding is surfaced in the install
// prompt UI (if used), not here.
export default function manifest(): MetadataRoute.Manifest {
	return {
		id: "/",
		name: "Timioo",
		short_name: "Timioo",
		description: "Wedding Video Project Management",
		start_url: "/",
		scope: "/",
		display: "standalone",
		orientation: "portrait-primary",
		background_color: "#0a0a0a",
		theme_color: "#1EE5C2",
		icons: [
			{
				src: "/icons/icon-192.png",
				sizes: "192x192",
				type: "image/png",
				purpose: "any",
			},
			{
				src: "/icons/icon-192-maskable.png",
				sizes: "192x192",
				type: "image/png",
				purpose: "maskable",
			},
			{
				src: "/icons/icon-512.png",
				sizes: "512x512",
				type: "image/png",
				purpose: "any",
			},
			{
				src: "/icons/icon-512-maskable.png",
				sizes: "512x512",
				type: "image/png",
				purpose: "maskable",
			},
		],
	};
}
