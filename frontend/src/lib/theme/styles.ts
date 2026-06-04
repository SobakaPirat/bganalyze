import type { DarkModePalette } from "./palette";

export function buttonStyle(p: DarkModePalette): React.CSSProperties {
  // Use palette background/text tokens while keeping the original app feel.
  // (We can refine these later, but this keeps behavior consistent.)
  const isDark = p.bg === "#1e1e1e";
  return {
    fontSize: 14,
    padding: "6px 14px",
    cursor: "pointer",
    backgroundColor: isDark ? "#333333" : "#f3f4f6",
    color: p.text,
    border: `1px solid ${isDark ? "#555555" : "#d1d5db"}`,
    borderRadius: "4px",
    transition: "all 0.2s",
  };
}

export function tinyButtonStyle(p: DarkModePalette): React.CSSProperties {
  const isDark = p.bg === "#1e1e1e";
  return {
    fontSize: 12,
    padding: "2px 8px",
    cursor: "pointer",
    backgroundColor: isDark ? "#333333" : "#f3f4f6",
    color: p.text,
    border: `1px solid ${isDark ? "#555555" : "#d1d5db"}`,
    borderRadius: "4px",
  };
}

export function panelBg(p: DarkModePalette): React.CSSProperties {
  return {
    backgroundColor: p.bg,
    color: p.text,
  };
}

export function helpModalStyle(p: DarkModePalette): React.CSSProperties {
  return {
    background: p.bg === "#1e1e1e" ? "#2a2a2a" : "#fff",
    borderRadius: 8,
    padding: "24px 32px",
    minWidth: 280,
    boxShadow: "0 4px 24px rgba(0,0,0,0.2)",
    color: p.text,
  };
}
