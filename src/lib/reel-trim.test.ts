import { describe, expect, it } from "vitest";
import { formatSeconds, initialTrim, moveEnd, moveStart, shiftTrim } from "./reel-trim";

describe("reel trim", () => {
  it("starts with the whole video, or its first minute", () => {
    expect(initialTrim(20)).toEqual({ start: 0, end: 20 });
    expect(initialTrim(200)).toEqual({ start: 0, end: 60 });
  });

  it("keeps at least a second and at most a minute", () => {
    expect(moveStart({ start: 0, end: 10 }, 9.8)).toEqual({ start: 9, end: 10 });
    expect(moveStart({ start: 30, end: 90 }, 5)).toEqual({ start: 30, end: 90 });
    expect(moveEnd({ start: 10, end: 20 }, 10.2, 300)).toEqual({ start: 10, end: 11 });
    expect(moveEnd({ start: 10, end: 20 }, 200, 300)).toEqual({ start: 10, end: 70 });
    expect(moveEnd({ start: 10, end: 20 }, 200, 40)).toEqual({ start: 10, end: 40 });
  });

  it("slides the window without leaving the video", () => {
    expect(shiftTrim({ start: 10, end: 20 }, 100, 50)).toEqual({ start: 40, end: 50 });
    expect(shiftTrim({ start: 10, end: 20 }, -100, 50)).toEqual({ start: 0, end: 10 });
  });

  it("labels lengths simply", () => {
    expect(formatSeconds(4.25)).toBe("4.3s");
    expect(formatSeconds(42.4)).toBe("42s");
    expect(formatSeconds(65)).toBe("1:05");
  });
});
