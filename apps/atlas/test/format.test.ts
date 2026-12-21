import { describe, expect, it } from "bun:test";

import { dateOnly, formatDuration, formatWhen, monthDay, plainTaskText } from "../src/page/format";

describe("formatWhen", () => {
  it("adds the weekday and keeps the time", () => {
    expect(formatWhen("2026-12-21T14:00")).toBe("2026-12-21 (월) 14:00");
    expect(formatWhen("2026-12-21 09:30")).toBe("2026-12-21 (월) 09:30");
    expect(formatWhen("2026-12-27")).toBe("2026-12-27 (일)");
  });

  it("returns null for anything that is not a date", () => {
    expect(formatWhen("yesterday")).toBeNull();
    expect(formatWhen("2026-13-40")).toBeNull();
    expect(formatWhen("2026-02-30")).toBeNull();
    expect(formatWhen(20261221)).toBeNull();
    expect(formatWhen(undefined)).toBeNull();
  });
});

describe("date parts", () => {
  it("cuts the day and the month and day out of a stored value", () => {
    expect(dateOnly("2026-12-21T14:00")).toBe("2026-12-21");
    expect(monthDay("2026-12-05")).toBe("12-05");
    expect(monthDay(null)).toBeNull();
    expect(dateOnly("nope")).toBeNull();
  });
});

describe("formatDuration", () => {
  it("writes minutes and ignores values that are not a positive number", () => {
    expect(formatDuration(45)).toBe("45m");
    expect(formatDuration(0)).toBeNull();
    expect(formatDuration(-5)).toBeNull();
    expect(formatDuration("45")).toBeNull();
    expect(formatDuration(Number.NaN)).toBeNull();
  });
});

describe("plainTaskText", () => {
  it("keeps the alias of a wikilink or its target", () => {
    expect(plainTaskText("Do [[ISS-21 Move|the move]] and [[DEC-4 Layout]]")).toBe(
      "Do the move and DEC-4 Layout",
    );
    expect(plainTaskText("  plain  ")).toBe("plain");
  });
});
