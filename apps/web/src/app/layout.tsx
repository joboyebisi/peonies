import type { Metadata, Viewport } from "next";
import { PwaRegistrar } from "@/components/PwaRegistrar";
import { TopNav } from "@/components/TopNav";
import "./globals.css";

const SITE_URL =
  process.env.NEXT_PUBLIC_SITE_URL ||
  "https://peonies-web-416644305334.europe-west2.run.app";

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  applicationName: "Peonies",
  title: {
    default: "Peonies — Connected Visit & Care Companion",
    template: "%s | Peonies",
  },
  description:
    "Private NHS & HIPAA-aligned visit capture, Wear OS medication reminders, and offline pharmacy safety.",
  keywords: [
    "Peonies",
    "NHS Care Companion",
    "Wear OS",
    "Pharmacy Verification",
    "HIPAA Safe Harbor",
    "Firebase AI Logic",
  ],
  manifest: "/manifest.webmanifest",
  appleWebApp: {
    capable: true,
    title: "Peonies",
    statusBarStyle: "default",
  },
  openGraph: {
    type: "website",
    siteName: "Peonies",
    title: "Peonies — Connected Visit & Care Companion",
    description:
      "Private visit capture, Wear OS medication reminders, and offline pharmacy safety.",
    url: SITE_URL,
  },
  twitter: {
    card: "summary_large_image",
    title: "Peonies — Connected Visit & Care Companion",
    description:
      "Private visit capture, Wear OS medication reminders, and offline pharmacy safety.",
  },
  formatDetection: {
    telephone: false,
  },
};

export const viewport: Viewport = {
  themeColor: "#0c6b68",
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link
          href="https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;500;600;700&display=swap"
          rel="stylesheet"
        />
      </head>
      <body className="min-h-screen antialiased">
        <PwaRegistrar />
        <TopNav />
        <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6">{children}</main>
      </body>
    </html>
  );
}
