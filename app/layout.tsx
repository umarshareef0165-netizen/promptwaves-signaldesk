import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "SignalDesk — Autonomous Multi-Agent Research Desk",
  description:
    "An autonomous multi-agent AI research desk for first-time investors: research, debate, judge, verify, forecast, risk-manage and explain — every claim cited, manipulation quarantined. promptwaves 2026.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
