import { describe, expect, it } from "vitest";
import { parseRupiah, pct, rupiah, rupiahShort, signedPct } from "./format";

describe("format", () => {
  it("formats rupiah the Indonesian way", () => {
    expect(rupiah(237437723.0001)).toBe("237.437.723");
    expect(rupiah(-2403030)).toBe("(2.403.030)");
    expect(rupiahShort(237437723)).toBe("Rp237,4 jt");
    expect(pct(0.3312)).toBe("33,1%");
    expect(signedPct(-0.052)).toBe("−5,2%");
  });

  it("reads amounts typed from a bank statement", () => {
    expect(parseRupiah("174.624.844,50")).toBe(174624844.5);
    expect(parseRupiah("Rp 1.000.000")).toBe(1000000);
    expect(parseRupiah("174624844.5")).toBe(174624844.5);
    expect(parseRupiah("8.621.291")).toBe(8621291);
    expect(parseRupiah("(5.000)")).toBe(-5000);
    expect(parseRupiah("abc")).toBeNull();
    expect(parseRupiah("")).toBeNull();
  });
});
