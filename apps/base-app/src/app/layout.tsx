import type { Metadata } from "next";
import "./globals.css";
import { metaData } from "@/data/general";
import { ThemeProvider } from "@moix197/base-ui";
export const revalidate = 14400; // 1 hour cache

const isProduction = process.env.NODE_ENV === "production";

export const metadata: Metadata = {
	...metaData,
	...(isProduction ? {} : { robots: { index: false, follow: false } }),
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
