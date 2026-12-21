import { describe, expect, it } from "bun:test";

import {
  clockLabel,
  dateOnly,
  formatDuration,
  formatWhen,
  monthDay,
  parseDate,
  plainTaskText,
} from "../src/page/format";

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

describe("clockLabel and parseDate", () => {
  it("writes a 24-hour time in the 12-hour way", () => {
    expect(clockLabel("00:05")).toBe("오전 12:05");
    expect(clockLabel("09:30")).toBe("오전 9:30");
    expect(clockLabel("12:00")).toBe("오후 12:00");
    expect(clockLabel("14:00")).toBe("오후 2:00");
  });

  it("gives the weekday and the time of a stored value", () => {
    expect(parseDate("2026-12-21T14:00")).toMatchObject({ weekday: "월", time: "14:00" });
    expect(parseDate("2026-12-21")?.time).toBeNull();
    expect(parseDate("nope")).toBeNull();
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
