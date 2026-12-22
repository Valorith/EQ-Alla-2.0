// Largest value of the signed 32-bit integer columns that hold record ids.
const maxRecordId = 2_147_483_647;

/**
 * Parses a record id from a URL segment. Anything that is not a plain positive
 * integer returns null, so callers can answer 404 instead of sending NaN to SQL.
 */
export function parseRecordId(value: string) {
  if (!/^\d{1,10}$/.test(value)) {
    return null;
  }

  const id = Number(value);
  return id > 0 && id <= maxRecordId ? id : null;
}
