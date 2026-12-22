import { describe, expect, it } from "vitest";
import { parseRecordId } from "./record-id";

describe("parseRecordId", () => {
  it("accepts plain positive integers", () => {
    expect(parseRecordId("1001")).toBe(1001);
    expect(parseRecordId("2147483647")).toBe(2147483647);
  });

  it.each(["", "0", "abc", "-1", "1.5", "1e3", " 5", "0x10", "2147483648", "99999999999", "NaN"])("rejects %j", (value) => {
    expect(parseRecordId(value)).toBeNull();
  });
});
