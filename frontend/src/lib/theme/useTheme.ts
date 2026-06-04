import { useEffect, useMemo, useState } from "react";
import { getPalette, type DarkModePalette } from "./palette";

export type UseThemeResult = {
  darkMode: boolean;
  setDarkMode: React.Dispatch<React.SetStateAction<boolean>>;
  palette: DarkModePalette;
};

/**
 * Global dark-mode state + side-effect for body/html background + colors.
 * Provides a single palette source for the whole UI.
 */
export function useTheme(initial: boolean = false): UseThemeResult {
  const [darkMode, setDarkMode] = useState<boolean>(initial);

  useEffect(() => {
    const palette = getPalette(darkMode);
    document.body.style.backgroundColor = palette.bg;
    document.body.style.color = palette.text;
    document.documentElement.style.backgroundColor = palette.bg;
  }, [darkMode]);

  const palette = useMemo<DarkModePalette>(() => getPalette(darkMode), [darkMode]);

  return {
    darkMode,
    setDarkMode,
    palette,
  };
}
