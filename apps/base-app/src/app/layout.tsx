import type { Metadata } from "next";
import "./globals.css";
import { metaData } from "@/data/general";
import { ThemeProvider } from "@moix197/base-ui";
export const revalidate = 14400; // 1 hour cache

export const metadata: Metadata = metaData;

export default function RootLayout({
    children,
}: Readonly<{
    children: React.ReactNode;
}>) {
    return (
        <html lang="en" suppressHydrationWarning>
            <body className={``}>
                <ThemeProvider>
                    {/*<AuthProvider> {children}</AuthProvider>*/}
                    {children}
                </ThemeProvider>
            </body>
        </html>
    );
}
