import type { Metadata } from "next";
import { ThemeProvider } from "next-themes";
import "@fontsource-variable/geist";
import "@fontsource/instrument-serif/400.css";
import "@fontsource/instrument-serif/400-italic.css";

import "./globals.css";

export const metadata: Metadata = {
  title: "Bookshelf · Free ebooks in Bengali and more",
  description: "Browse open classics, download EPUBs, and read offline in Bengali, English, and more.",
  applicationName: "Bookshelf",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body>
        <ThemeProvider attribute="data-theme" storageKey="bookshelf-theme">
          {children}
        </ThemeProvider>
      </body>
    </html>
  );
}
