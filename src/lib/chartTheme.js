import { useEffect, useState } from "react";

export const BRAND_COLORS = {
  cream: "#efd5b6",
  marigold: "#fab247",
  oliveGold: "#cdb550",
  green: "#8eba4e",
  vermilion: "#ec532f",
  buttercup: "#f9ca76",
  plum: "#51426e",
  stone: "#bfbcb4",
  terracotta: "#c48044",
  taupe: "#aa907a",
  apricot: "#f5b26e",
};

export const BRAND_SERIES = [
  "#51426e",
  "#fab247",
  "#8eba4e",
  "#ec532f",
  "#c48044",
  "#cdb550",
  "#f5b26e",
  "#f9ca76",
  "#aa907a",
  "#bfbcb4",
  "#efd5b6",
];

export const BRAND_TOOLTIP_PROPS = {
  contentStyle: {
    borderRadius: 14,
    border: "2px solid #efd5b6",
    backgroundColor: "#ffffff",
    color: "#33274a",
    fontSize: 12,
    boxShadow: "0 10px 24px -6px rgba(81, 66, 110, 0.16)",
    padding: "8px 12px",
  },
  labelStyle: {
    color: "#51426e",
    fontWeight: 700,
    marginBottom: 4,
  },
  itemStyle: {
    color: "#33274a",
    padding: "1px 0",
  },
  cursor: { fill: "rgba(239, 213, 182, 0.35)" },
};

export function useIsCompactScreen(breakpointPx = 640) {
  const [compact, setCompact] = useState(() =>
    typeof window !== "undefined" ? window.innerWidth < breakpointPx : false
  );

  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return undefined;
    const mq = window.matchMedia(`(max-width: ${breakpointPx - 1}px)`);
    const update = () => setCompact(mq.matches);
    update();
    if (typeof mq.addEventListener === "function") {
      mq.addEventListener("change", update);
      return () => mq.removeEventListener("change", update);
    }
    mq.addListener(update);
    return () => mq.removeListener(update);
  }, [breakpointPx]);

  return compact;
}

export function shortLabel(val, max = 10) {
  const s = String(val ?? "").trim();
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
}
