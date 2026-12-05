import type { Metadata } from "next";
import { SiteHeader } from "@/components/site-header";
import { TopLoadingBar } from "@/components/top-loading-bar";
import "./globals.css";

export const metadata: Metadata = {
  title: "Volcore — Compute, on demand",
  description: "Find the right GPU, CPU, or machine for your next workload.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>
        <TopLoadingBar />
        <SiteHeader />
        {children}
      </body>
    </html>
  );
}
