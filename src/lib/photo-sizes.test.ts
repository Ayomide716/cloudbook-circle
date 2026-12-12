import { describe, expect, it } from "vitest";
import { smallPhoto, withSmall } from "./photo-sizes";

const full = "https://media.example.com/post-images/u1/a.webp";
const small = "https://media.example.com/post-images/u1/b.webp";

describe("photo sizes", () => {
  it("keeps the small copy's path after # and finds it again", () => {
    const url = withSmall(full, small);
    expect(url).toBe(`${full}#s=post-images%2Fu1%2Fb.webp`);
    expect(smallPhoto(url)).toBe(small);
  });
  it("keeps a photo's saved size", () => {
    const url = withSmall(`${full}#w=1080&h=1440`, small);
    expect(url).toContain("w=1080");
    expect(smallPhoto(url)).toBe(small);
  });
  it("leaves older photos as they are", () => {
    expect(smallPhoto(full)).toBe(full);
    expect(smallPhoto(`${full}#w=10&h=10`)).toBe(`${full}#w=10&h=10`);
    expect(smallPhoto(null)).toBeNull();
    expect(withSmall(full, null)).toBe(full);
  });
  it("keeps a copy on another server whole", () => {
    const other = "https://cdn.other.com/x.webp";
    expect(smallPhoto(withSmall(full, other))).toBe(other);
  });
});
