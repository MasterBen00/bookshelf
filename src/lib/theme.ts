"use client";

import { useTheme } from "next-themes";
import { useSyncExternalStore } from "react";

function subscribeToHydration() {
  return () => {};
}

export function useColorMode(): "light" | "dark" {
  const { resolvedTheme } = useTheme();
  return useSyncExternalStore(
    subscribeToHydration,
    () => resolvedTheme === "dark" ? "dark" : "light",
    () => "light",
  );
}
