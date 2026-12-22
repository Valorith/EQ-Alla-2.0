"use client";

import { useCallback, useState } from "react";

/**
 * Not every icon id in the database has artwork. When one is missing, show the
 * record's initials instead of the browser's broken-image box.
 */
export function IconImage({
  src,
  name,
  pixelSize,
  className,
  tooltipItemId
}: {
  src: string | null;
  name: string;
  pixelSize: number;
  className: string;
  tooltipItemId?: number;
}) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const tooltipProps = tooltipItemId ? { "data-item-tooltip-id": String(tooltipItemId) } : {};

  // Server-rendered images can fail before React attaches onError, so also check
  // on mount for one that has already finished without any pixels.
  const checkAlreadyFailed = useCallback(
    (image: HTMLImageElement | null) => {
      if (image?.complete && image.naturalWidth === 0 && image.currentSrc) {
        setFailedSrc(src);
      }
    },
    [src]
  );

  if (src && failedSrc !== src) {
    return (
      <img
        ref={checkAlreadyFailed}
        src={src}
        alt=""
        aria-hidden="true"
        width={pixelSize}
        height={pixelSize}
        loading="lazy"
        decoding="async"
        onError={() => setFailedSrc(src)}
        {...tooltipProps}
        className={`${className} shrink-0 border border-white/12 bg-black/20 object-cover shadow-[0_10px_24px_rgba(7,10,15,0.16)]`}
      />
    );
  }

  return (
    <div
      aria-hidden="true"
      {...tooltipProps}
      className={`${className} flex shrink-0 items-center justify-center border border-white/12 bg-[linear-gradient(180deg,rgba(255,255,255,0.18),rgba(255,255,255,0.06))] font-semibold uppercase text-white shadow-[0_10px_24px_rgba(7,10,15,0.16)]`}
    >
      {name.slice(0, 2)}
    </div>
  );
}
