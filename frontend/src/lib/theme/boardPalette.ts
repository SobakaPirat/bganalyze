import type { DarkModePalette } from "./palette";

export type BoardColors = {
  surface: string;
  pointLight: string;
  pointDark: string;
  border: string;
  bar: string;
  checkerBlack: string;
  checkerWhite: string;
  text: string;
  pipText: string;
  cubeFill: string;
  cubeStroke: string;
  crawfordFill: string;
};

export function getBoardColors(palette: DarkModePalette, darkMode: boolean): BoardColors {
  // Keep current look-and-feel from Board.tsx
  if (darkMode) {
    return {
      surface: "#2a2a2a",
      pointLight: "#3a3a3a",
      pointDark: "#1a1a1a",
      border: "#555555",
      bar: "#1a1a1a",
      checkerBlack: "#555555",
      checkerWhite: "#e0e0e0",
      text: palette.text,
      pipText: palette.text,
      cubeFill: "#2a2a2a",
      cubeStroke: palette.text,
      crawfordFill: "#f00",
    };
  }

  return {
    surface: "#DEDEDE",
    pointLight: "#FAFAFA",
    pointDark: "#A8A8A8",
    border: "#000",
    bar: "#C0C0C0",
    checkerBlack: "#555",
    checkerWhite: "#fff",
    text: palette.text,
    pipText: "#333",
    cubeFill: "#fff",
    cubeStroke: "#000",
    crawfordFill: "#c00",
  };
}
