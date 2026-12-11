import { expect, test } from "@playwright/test";
import { pngBuffer, signIn } from "./fixtures";

test.describe("feed", () => {
  test("has the redesign's layout on a phone", async ({ page }) => {
    await signIn(page, "alice");

    // Bottom bar: Home, Reels, Create in the middle, Chats and Menu.
    const bar = page.getByRole("navigation", { name: "Main" }).last();
    const tabs = bar.getByRole("button");
    await expect(tabs).toHaveCount(5);
    for (const [i, name] of [/^Home$/, /^Reels$/, /^Create$/, /^Chats/, /^Menu/].entries()) {
      await expect(tabs.nth(i)).toHaveAccessibleName(name);
    }
    await expect(bar.getByRole("button", { name: "Home" })).toHaveAttribute("aria-current", "page");
    // Dave's request shows on the Menu tab (Friends is the first thing in the menu).
    await expect(bar.getByRole("button", { name: "Menu, 1 friend request" })).toBeVisible();
    // The bar slides in when the page opens; measure once it has settled.
    const viewport = page.viewportSize()!;
    // A floating glass bar: just above the bottom edge, inset from both sides and centred.
    await expect.poll(async () => {
      const box = (await bar.boundingBox())!;
      const gap = viewport.height - (box.y + box.height);
      return gap >= 4 && gap <= 24;
    }).toBe(true);
    const box = (await bar.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(8);
    expect(Math.abs(box.x + box.width / 2 - viewport.width / 2)).toBeLessThanOrEqual(1);

    // Top bar: search and notifications; Chats and Menu are tabs.
    await expect(bar.getByRole("button", { name: /^Menu/ })).toBeVisible();
    await expect(page.getByRole("button", { name: /^Notifications/ })).toBeVisible();
    await expect(page.getByRole("button", { name: "Search" })).toBeVisible();
    await expect(bar.getByRole("button", { name: /^Chats/ })).toBeVisible();

    // Bob's post is in the feed and nothing scrolls sideways.
    await expect(page.getByText("Saturday at Lekki Conservation Centre")).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  });

  test("a new post appears first, once, even after a double tap", async ({ page }) => {
    await signIn(page, "alice");
    const text = `Hello from the e2e test ${Date.now()}`;
    await page.getByRole("button", { name: /What's on your mind/ }).click();
    const dialog = page.getByRole("dialog");
    await dialog.locator("textarea").first().fill(text);
    await dialog.getByRole("button", { name: "Post", exact: true }).evaluate((b: HTMLButtonElement) => { b.click(); b.click(); });
    await expect(dialog).toBeHidden();

    const firstPost = page.locator("main .feed-section").filter({ has: page.getByRole("button", { name: /^Like/ }) }).first();
    await expect(firstPost).toContainText(text);
    await expect(page.getByText(text)).toHaveCount(1);
  });

  test("several photos show as a collage and open in the viewer", async ({ page }) => {
    await signIn(page, "alice");
    await page.getByRole("button", { name: /What's on your mind/ }).click();
    const dialog = page.getByRole("dialog");
    await dialog.locator('input[type=file][multiple]').setInputFiles(
      Array.from({ length: 7 }, (_, i) => ({ name: `photo-${i + 1}.png`, mimeType: "image/png", buffer: pngBuffer(i) }))
    );
    await expect(dialog.getByRole("img", { name: /Attached photo/ })).toHaveCount(7);
    await dialog.locator("textarea").first().fill("Meetup photos");
    await dialog.getByRole("button", { name: "Post", exact: true }).click();
    await expect(dialog).toBeHidden();

    // Newest first (a retry of this test leaves an earlier copy further down).
    const plus = page.getByRole("button", { name: "Open photo 5 of 7, 2 more" }).first();
    await expect(plus).toBeVisible();
    await expect(plus).toContainText("+2");
    await plus.click();

    const viewer = page.getByRole("dialog");
    await expect(viewer.getByText("5 of 7", { exact: true })).toBeVisible();
    // On a phone you swipe (the arrows are for screen readers and wide screens); the arrow keys work too.
    await page.keyboard.press("ArrowRight");
    await expect(viewer.getByText("6 of 7", { exact: true })).toBeVisible();
    await page.keyboard.press("ArrowLeft");
    await expect(viewer.getByText("5 of 7", { exact: true })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(viewer).toBeHidden();
  });

  test("the header and bottom bar stay put when changing tabs, as in Facebook's app", async ({ page }) => {
    await signIn(page, "alice");
    const bar = page.getByRole("navigation", { name: "Main" }).last();
    // Tag the bars; if a page change rebuilt them, the tags would be gone.
    await page.locator("header").first().evaluate((el) => el.setAttribute("data-kept", "1"));
    await bar.evaluate((el) => el.setAttribute("data-kept", "1"));

    for (const tab of ["Chats", "Menu", "Home"]) {
      await bar.getByRole("button", { name: new RegExp(`^${tab}`) }).click();
      await expect(bar.getByRole("button", { name: new RegExp(`^${tab}`) })).toHaveAttribute("aria-current", "page");
      await expect(page.locator("header[data-kept]")).toHaveCount(1);
      await expect(page.locator("nav[data-kept]")).toHaveCount(1);
    }
  });

  test("the Menu tab is a full page with shortcuts, and Create → Post opens the composer", async ({ page }) => {
    await signIn(page, "alice");
    await page.getByRole("navigation", { name: "Main" }).last().getByRole("button", { name: /^Menu/ }).click();
    await expect(page).toHaveURL(/\/menu$/);
    await expect(page.getByRole("heading", { level: 1, name: "Menu" })).toBeVisible();
    await expect(page.getByText("Alice Johnson")).toBeVisible();
    await page.getByRole("navigation", { name: "Shortcuts" }).getByRole("button", { name: "Events" }).click();
    await expect(page).toHaveURL(/\/events$/);
    // The ➕ in the middle of the tab bar: Post opens the composer.
    await page.getByRole("navigation", { name: "Main" }).last().getByRole("button", { name: "Create" }).click();
    await page.getByRole("menuitem", { name: "Post" }).click();
    await expect(page.getByRole("dialog").getByText("Create post")).toBeVisible();
  });

  test("Hide post (in the ⋯ menu) hides a friend's post and asks why, as on Facebook", async ({ page }) => {
    await signIn(page, "alice");
    const post = page.locator(".feed-section")
      .filter({ hasText: "Saturday at Lekki Conservation Centre" })
      .filter({ has: page.getByRole("button", { name: "Post options" }) })
      .last();
    await expect(post.getByText("Lekki, Lagos")).toBeVisible();
    await post.getByRole("button", { name: "Post options" }).click();
    await page.getByRole("menuitem", { name: "Hide post" }).click();

    const panel = page.getByRole("region", { name: "Post hidden" });
    await expect(panel.getByText("Why aren't you interested?")).toBeVisible();
    await panel.getByRole("button", { name: "Seen it before" }).click();
    await expect(panel.getByText(/Thanks\. You'll see fewer posts like this/)).toBeVisible();
    await expect(panel.getByRole("button", { name: /Snooze Bob Martins for 30 days/ })).toBeVisible();
    await expect(page.getByText("Saturday at Lekki Conservation Centre")).toBeHidden();

    // Still hidden after a reload; Unhide brings it back.
    await page.reload();
    await expect(page.getByText("Saturday at Lekki Conservation Centre")).toBeHidden();
    await page.evaluate(() => localStorage.removeItem("cloudbook_hidden_posts"));
    await page.reload();
    await expect(page.getByText("Saturday at Lekki Conservation Centre")).toBeVisible();
  });

  test("double-tapping a photo likes the post", async ({ page }) => {
    await signIn(page, "alice");
    await page.getByRole("button", { name: /What's on your mind/ }).click();
    const dialog = page.getByRole("dialog");
    await dialog.locator("input[type=file][multiple]").setInputFiles([{ name: "p.png", mimeType: "image/png", buffer: pngBuffer(1) }]);
    await expect(dialog.getByRole("img", { name: "Attached photo" })).toBeVisible();
    await dialog.locator("textarea").first().fill("Double tap me");
    await dialog.getByRole("button", { name: "Post", exact: true }).click();
    await expect(dialog).toBeHidden();

    const post = page.locator("main .feed-section").filter({ hasText: "Double tap me" }).first();
    await post.getByRole("button", { name: "Open photo" }).dblclick();
    await expect(post.getByRole("button", { name: /Like/, pressed: true })).toBeVisible();
    await expect(page.getByRole("dialog")).toBeHidden();
  });
});
