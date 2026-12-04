import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import "./globals.css";

export const metadata: Metadata = {
  title: "Форма — планировщик мебели",
  description: "Планировка комнаты, подбор мебели и расчет сметы",
  manifest: "/manifest.webmanifest",
  icons: { icon: "/assets/icon.svg", apple: "/assets/icon-192.png" },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#f6f7f3",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="ru">
      <body>{children}</body>
    </html>
  );
}
