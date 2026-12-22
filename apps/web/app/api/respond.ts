import { NextResponse } from "next/server";

const catalogRouteTimeoutMs = 15_000;

class RouteTimeoutError extends Error {}

/** Reads an optional number param, ignoring anything that is not a finite number. */
export function optionalNumber(searchParams: URLSearchParams, key: string) {
  const value = searchParams.get(key)?.trim();
  if (!value) return undefined;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

/**
 * Runs a catalog query with a time limit and answers with JSON either way.
 * Failures are never cacheable, so one bad moment is not replayed to everyone.
 */
export async function respondWithCatalog<T>(label: string, resolve: () => Promise<T> | T) {
  let timer: ReturnType<typeof setTimeout> | undefined;

  try {
    const data = await Promise.race([
      resolve(),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new RouteTimeoutError(`${label} timed out after ${catalogRouteTimeoutMs}ms`)), catalogRouteTimeoutMs);
      })
    ]);

    return NextResponse.json({ data }, { headers: { "Cache-Control": "public, max-age=30, stale-while-revalidate=120" } });
  } catch (error) {
    const isTimeout = error instanceof RouteTimeoutError;
    console.error(`${label} request failed`, { error });

    return NextResponse.json(
      { error: isTimeout ? `${label} timed out.` : `${label} failed.` },
      { status: isTimeout ? 504 : 500, headers: { "Cache-Control": "no-store" } }
    );
  } finally {
    clearTimeout(timer);
  }
}
