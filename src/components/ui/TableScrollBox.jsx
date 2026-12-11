import * as React from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Wraps any data table with:
 * - Bounded vertical height + sticky headers so long lists never stretch the page
 * - Synced top horizontal scrollbar + left/right scroll nudges when the table is wider than the viewport
 * - Touch-friendly smooth scrolling on phones and tablets
 */
export function TableScrollBox({
  children,
  className = "",
  maxHeightClass = "max-h-[min(62vh,540px)]",
  showTopControls = true,
}) {
  const bodyRef = React.useRef(null);
  const topTrackRef = React.useRef(null);
  const syncingRef = React.useRef(false);
  const [scrollInfo, setScrollInfo] = React.useState({
    hasX: false,
    scrollWidth: 0,
    canLeft: false,
    canRight: false,
  });

  const measure = React.useCallback(() => {
    const el = bodyRef.current;
    if (!el) return;
    const sw = el.scrollWidth;
    const cw = el.clientWidth;
    const hasX = sw - cw > 4;
    const sl = el.scrollLeft;
    setScrollInfo((prev) => {
      const canLeft = hasX && sl > 2;
      const canRight = hasX && sl + cw < sw - 2;
      if (
        prev.hasX === hasX &&
        prev.scrollWidth === sw &&
        prev.canLeft === canLeft &&
        prev.canRight === canRight
      ) {
        return prev;
      }
      return { hasX, scrollWidth: sw, canLeft, canRight };
    });
  }, []);

  React.useEffect(() => {
    const el = bodyRef.current;
    if (!el) return undefined;
    measure();

    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(measure) : null;
    if (ro) {
      ro.observe(el);
      if (el.firstElementChild) ro.observe(el.firstElementChild);
    }
    window.addEventListener("resize", measure, { passive: true });
    return () => {
      if (ro) ro.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [measure, children]);

  const onBodyScroll = () => {
    const el = bodyRef.current;
    if (!el) return;
    if (!syncingRef.current && topTrackRef.current) {
      syncingRef.current = true;
      topTrackRef.current.scrollLeft = el.scrollLeft;
      requestAnimationFrame(() => {
        syncingRef.current = false;
      });
    }
    measure();
  };

  const onTopScroll = () => {
    const top = topTrackRef.current;
    const body = bodyRef.current;
    if (!top || !body || syncingRef.current) return;
    syncingRef.current = true;
    body.scrollLeft = top.scrollLeft;
    requestAnimationFrame(() => {
      syncingRef.current = false;
    });
    measure();
  };

  const nudge = (dir) => {
    const el = bodyRef.current;
    if (!el) return;
    const delta = Math.max(180, Math.round(el.clientWidth * 0.65)) * dir;
    el.scrollBy({ left: delta, behavior: "smooth" });
  };

  return (
    <div className={cn("relative w-full min-w-0", className)}>
      {showTopControls && scrollInfo.hasX && (
        <div className="flex items-center gap-1.5 px-2.5 py-1.5 bg-[#fdf8f1] border-b border-[#efd5b6]">
          <button
            type="button"
            onClick={() => nudge(-1)}
            disabled={!scrollInfo.canLeft}
            aria-label="Scroll table left"
            className="h-6 w-6 rounded-full inline-flex items-center justify-center border border-[#efd5b6] bg-white text-[#51426e] hover:bg-[#f9ca76]/45 disabled:opacity-35 shrink-0"
          >
            <ChevronLeft className="w-3.5 h-3.5" />
          </button>
          <div
            ref={topTrackRef}
            onScroll={onTopScroll}
            className="wmg-top-xbar flex-1 overflow-x-auto overflow-y-hidden h-3.5 flex items-center"
            aria-label="Horizontal table scrollbar"
          >
            <div style={{ width: scrollInfo.scrollWidth, height: 1 }} />
          </div>
          <button
            type="button"
            onClick={() => nudge(1)}
            disabled={!scrollInfo.canRight}
            aria-label="Scroll table right"
            className="h-6 w-6 rounded-full inline-flex items-center justify-center border border-[#efd5b6] bg-white text-[#51426e] hover:bg-[#f9ca76]/45 disabled:opacity-35 shrink-0"
          >
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
      <div
        ref={bodyRef}
        onScroll={onBodyScroll}
        className={cn(
          "wmg-table-scroll relative w-full overflow-auto",
          maxHeightClass
        )}
      >
        {children}
      </div>
    </div>
  );
}

export default TableScrollBox;
