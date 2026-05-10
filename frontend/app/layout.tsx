import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "hush · 私語",
  description: "End-to-end encrypted messenger.",
  manifest: "/manifest.json",
  icons: {
    icon: "/icons/logo-removebg-preview.png",
    apple: "/icons/logo-removebg-preview.png",
  },
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#fbf8f1" },
    { media: "(prefers-color-scheme: dark)", color: "#16191f" },
  ],
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="zh-Hant">
      <body className="min-h-screen bg-app text-ink font-sans antialiased">
        {children}
      </body>
    </html>
  );
}
