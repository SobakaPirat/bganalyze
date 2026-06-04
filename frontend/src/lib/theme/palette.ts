export type ThemeMode = "light" | "dark";

export type DarkModePalette = {
  bg: string;
  text: string;
  border: string;
  accentBg: string;
  accentText: string;

  // extra tokens used across UI
  borderAlt: string;
  secondary: string;
  selectedBg: string;
};

export const LIGHT: DarkModePalette = {
  bg: "#ffffff",
  text: "#000000",
  border: "#e5e7eb",
  accentBg: "#f9fafb",
  accentText: "#666666",
  borderAlt: "#f3f4f6",
  secondary: "#888888",
  selectedBg: "#dbeafe",
};

export const DARK: DarkModePalette = {
  bg: "#1e1e1e",
  text: "#e0e0e0",
  border: "#404040",
  accentBg: "#2a2a2a",
  accentText: "#b3b3b3",
  borderAlt: "#2a2a2a",
  secondary: "#888888",
  selectedBg: "#1e40af",
};

export function getMode(darkMode: boolean): ThemeMode {
  return darkMode ? "dark" : "light";
}

export function getPalette(darkMode: boolean): DarkModePalette {
  return darkMode ? DARK : LIGHT;
}
