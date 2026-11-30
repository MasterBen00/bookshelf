"use client";

import { Moon } from "lucide-react";
import { useTheme } from "next-themes";
import { Button } from "@/components/ui/button";
import { useColorMode } from "@/lib/theme";

export function ThemeToggle() {
  const mode = useColorMode();
  const { setTheme } = useTheme();

  return (
    <Button
      type="button"
      variant="ghost"
      className="theme-toggle"
      aria-pressed={mode === "dark"}
      onClick={() => setTheme(mode === "dark" ? "light" : "dark")}
    >
      <Moon aria-hidden="true" />
      <span>Dark mode</span>
    </Button>
  );
}
