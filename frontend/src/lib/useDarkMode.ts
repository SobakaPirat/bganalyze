import { useEffect, useMemo, useState } from "react";

export type Theme = "light" | "dark";

export type DarkModePalette = {
  bg: string;
  text: string;
  border: string;
  accentBg: string;
  accentText: string;
};

const LIGHT: DarkModePalette = {
  bg: "#ffffff",
  text: "#000000",
  border: "#e5e7eb",
  accentBg: "#f9fafb",
  accentText: "#666666",
};

const DARK: DarkModePalette = {
  bg: "#1e1e1e",
  text: "#e0e0e0",
  border: "#404040",
  accentBg: "#2a2a2a",
  accentText: "#b3b3b3",
};

/**
 * Global dark-mode state + side-effect for body/html background + colors.
 */
export function useDarkMode(initial: boolean = false) {
  const [darkMode, setDarkMode] = useState<boolean>(initial);

  useEffect(() => {
    const bgColor = darkMode ? DARK.bg : LIGHT.bg;
    const textColor = darkMode ? DARK.text : LIGHT.text;

    document.body.style.backgroundColor = bgColor;
    document.body.style.color = textColor;
    document.documentElement.style.backgroundColor = bgColor;
  }, [darkMode]);

  const palette = useMemo<DarkModePalette>(() => (darkMode ? DARK : LIGHT), [darkMode]);

  return {
    darkMode,
    setDarkMode,
    palette,
  };
}

