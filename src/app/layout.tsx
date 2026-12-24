import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import "@fontsource-variable/libre-franklin/index.css";
import "./globals.css";

export const metadata: Metadata = { title: "Milaan", description: "Checks supplier invoices against orders, deliveries and GST rules." };
export const viewport: Viewport = { themeColor: [{ media: "(prefers-color-scheme: light)", color: "#ffffff" }, { media: "(prefers-color-scheme: dark)", color: "#17181a" }] };

export default function Layout({ children }: { children: ReactNode }) {
  return <html lang="en"><body>{children}</body></html>;
}
