"use client";

import { readPageLoadingPreferenceFromBrowser } from "./use-page-loading-preference";

export const minimumLoadingIndicatorMs = 350;

export async function waitForLoadingIndicator(startedAt: number, minimumMs = minimumLoadingIndicatorMs) {
  // The minimum only exists so the full loading animation does not flash. With
  // the animation off, results should appear the moment they arrive.
  if (!readPageLoadingPreferenceFromBrowser()) {
    return;
  }

  const elapsed = performance.now() - startedAt;
  const remaining = minimumMs - elapsed;

  if (remaining <= 0) {
    return;
  }

  await new Promise((resolve) => window.setTimeout(resolve, remaining));
}
