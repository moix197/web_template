import type { Metadata, Viewport } from "next";
import "./globals.css";
import { metaData } from "@/data/general";
import { ThemeProvider } from "@moix197/base-ui";
export const revalidate = 14400; // 1 hour cache

const isProduction = process.env.NODE_ENV === "production";

export const metadata: Metadata = {
	...metaData,
	...(isProduction ? {} : { robots: { index: false, follow: false } }),
};

export const viewport: Viewport = {
	width: "device-width",
	initialScale: 1,
	themeColor: [
		{ media: "(prefers-color-scheme: light)", color: "#1EE5C2" },
		{ media: "(prefers-color-scheme: dark)", color: "#1EE5C2" },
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
