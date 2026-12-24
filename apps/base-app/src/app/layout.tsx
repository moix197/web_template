import type { Metadata, Viewport } from "next";
import "./globals.css";
import { brand } from "@moix197/product";
import { ThemeProvider } from "@moix197/base-ui";
export const revalidate = 14400; // 1 hour cache

const isProduction = process.env.NODE_ENV === "production";

export const metadata: Metadata = {
	title: brand.title,
	description: brand.description,
	icons: {
		apple: "/icons/apple-touch-icon.png",
	},
	other: {
		"apple-mobile-web-app-capable": "yes",
		"apple-mobile-web-app-status-bar-style": "black-translucent",
		"apple-mobile-web-app-title": brand.name,
	},
	...(isProduction ? {} : { robots: { index: false, follow: false } }),
};

export const viewport: Viewport = {
	width: "device-width",
	initialScale: 1,
	themeColor: [
		{ media: "(prefers-color-scheme: light)", color: brand.themeColor },
		{ media: "(prefers-color-scheme: dark)", color: brand.themeColor },
	],
};

export default function RootLayout({
    children,
}: Readonly<{
    children: React.ReactNode;
}>) {
    return (
        <html lang="en" className="dark">
            <head>
                <script
                    dangerouslySetInnerHTML={{
                        __html: `(function(){var t=localStorage.getItem('theme');if(t==='light'){document.documentElement.classList.remove('dark')}})()`,
                    }}
                />
            </head>
            <body className={``}>
                <ThemeProvider>
                    {/*<AuthProvider> {children}</AuthProvider>*/}
                    {children}
                </ThemeProvider>
            </body>
        </html>
    );
}
