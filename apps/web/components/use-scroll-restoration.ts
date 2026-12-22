"use client";

import { useEffect, type RefObject } from "react";

const maxRememberedPositions = 50;
// Long enough for the slowest search to answer; any input ends it sooner.
const restoreTimeoutMs = 16_000;

/**
 * On wide screens the page scrolls inside `<main>`, which browsers do not
 * restore on Back. Result lists also load after navigation, so even window
 * scrolling can land short. Remember the position per URL and re-apply it once
 * the content is tall enough again.
 */
export function useScrollRestoration(mainRef: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const positions = new Map<string, number>();
    const wideScreen = window.matchMedia("(min-width: 1280px)");
    let restoreFrame: number | null = null;

    const getScroller = () => (wideScreen.matches ? mainRef.current : document.scrollingElement);

    const stopRestoring = () => {
      if (restoreFrame !== null) {
        window.cancelAnimationFrame(restoreFrame);
        restoreFrame = null;
      }
    };

    const remember = () => {
      const scroller = getScroller();
      // While restoring, scroll events come from content swapping, not the reader.
      if (!scroller || restoreFrame !== null) {
        return;
      }

      const key = window.location.href;
      positions.delete(key);
      positions.set(key, scroller.scrollTop);

      if (positions.size > maxRememberedPositions) {
        positions.delete(positions.keys().next().value!);
      }
    };

    const handlePopState = () => {
      stopRestoring();
      const target = positions.get(window.location.href);
      if (!target) {
        return;
      }

      const deadline = performance.now() + restoreTimeoutMs;
      let settledFrames = 0;
      const step = () => {
        const scroller = getScroller();
        if (scroller) {
          if (Math.abs(scroller.scrollTop - target) > 1) {
            scroller.scrollTo({ top: target, behavior: "instant" });
          }
          settledFrames = Math.abs(scroller.scrollTop - target) <= 1 ? settledFrames + 1 : 0;
        }

        // Hold the position for a few frames: the outgoing page can be tall
        // enough to accept it just before the restored page replaces it.
        restoreFrame = settledFrames < 30 && performance.now() < deadline ? window.requestAnimationFrame(step) : null;
      };
      restoreFrame = window.requestAnimationFrame(step);
    };

    const listenerOptions = { capture: true, passive: true } as const;
    window.addEventListener("scroll", remember, listenerOptions);
    window.addEventListener("click", remember, listenerOptions);
    window.addEventListener("popstate", handlePopState);
    // Any deliberate input wins over a restore that is still in progress.
    window.addEventListener("wheel", stopRestoring, listenerOptions);
    window.addEventListener("pointerdown", stopRestoring, listenerOptions);
    window.addEventListener("touchstart", stopRestoring, listenerOptions);
    window.addEventListener("keydown", stopRestoring, listenerOptions);

    return () => {
      stopRestoring();
      window.removeEventListener("scroll", remember, listenerOptions);
      window.removeEventListener("click", remember, listenerOptions);
      window.removeEventListener("popstate", handlePopState);
      window.removeEventListener("wheel", stopRestoring, listenerOptions);
      window.removeEventListener("pointerdown", stopRestoring, listenerOptions);
      window.removeEventListener("touchstart", stopRestoring, listenerOptions);
      window.removeEventListener("keydown", stopRestoring, listenerOptions);
    };
  }, [mainRef]);
}
