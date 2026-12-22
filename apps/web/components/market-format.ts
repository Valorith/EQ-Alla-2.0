export function copperToCoinValue(totalCopper: number) {
  const normalized = Math.max(0, Math.round(totalCopper));

  return {
    pp: Math.floor(normalized / 1000),
    gp: Math.floor((normalized % 1000) / 100),
    sp: Math.floor((normalized % 100) / 10),
    cp: normalized % 10
  };
}

export function copperToLabel(totalCopper: number) {
  const v = copperToCoinValue(totalCopper);
  const parts: string[] = [];
  if (v.pp > 0) parts.push(`${v.pp}pp`);
  if (v.gp > 0) parts.push(`${v.gp}gp`);
  if (v.sp > 0) parts.push(`${v.sp}sp`);
  if (v.cp > 0) parts.push(`${v.cp}cp`);
  return parts.length > 0 ? parts.join(" ") : "0cp";
}

export function copperToShortLabel(totalCopper: number) {
  if (totalCopper >= 1000) {
    const pp = totalCopper / 1000;
    const rounded = Math.round(pp * 10) / 10;
    return rounded === Math.floor(rounded) ? `${rounded}pp` : `${rounded.toFixed(1)}pp`;
  }
  if (totalCopper >= 100) {
    const gp = totalCopper / 100;
    const rounded = Math.round(gp * 10) / 10;
    return rounded === Math.floor(rounded) ? `${rounded}gp` : `${rounded.toFixed(1)}gp`;
  }
  if (totalCopper >= 10) {
    const sp = totalCopper / 10;
    const rounded = Math.round(sp * 10) / 10;
    return rounded === Math.floor(rounded) ? `${rounded}sp` : `${rounded.toFixed(1)}sp`;
  }
  return `${Math.round(totalCopper)}cp`;
}

export function formatDate(value?: string | null, options?: Intl.DateTimeFormatOptions) {
  if (!value) {
    return "Unknown";
  }

  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    return "Unknown";
  }

  return new Intl.DateTimeFormat(
    "en-US",
    options ?? {
      month: "short",
      day: "numeric",
      year: "numeric"
    }
  ).format(parsed);
}
