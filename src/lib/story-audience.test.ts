import { beforeEach, describe, expect, it } from "vitest";
import { readStoryAudience, writeStoryAudience } from "./story-audience";

describe("story audience", () => {
  beforeEach(() => localStorage.clear());

  it("starts on Friends", () => {
    expect(readStoryAudience("u1")).toBe("everyone");
  });

  it("remembers the last pick per person", () => {
    writeStoryAudience("u1", "close_friends");
    expect(readStoryAudience("u1")).toBe("close_friends");
    expect(readStoryAudience("u2")).toBe("everyone");
    writeStoryAudience("u1", "everyone");
    expect(readStoryAudience("u1")).toBe("everyone");
  });
});
