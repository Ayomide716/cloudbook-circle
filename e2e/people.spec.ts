import { expect, test } from "@playwright/test";
import { signIn } from "./fixtures";

const ids = () => JSON.parse(process.env.E2E_IDS ?? "{}") as Record<string, string>;

test.describe("profiles and friends", () => {
  test("a friend's profile says Friends and offers Message", async ({ page }) => {
    await signIn(page, "alice");
    await page.goto(`/profile/${ids().bob}`);
    await expect(page.getByRole("heading", { level: 1, name: "Bob Martins" })).toBeVisible();
    await expect(page.getByRole("button", { name: /^Friends\. Unfriend/ })).toBeVisible();
    await expect(page.getByRole("button", { name: "Message", exact: true })).toBeVisible();
  });

  test("your own profile has Facebook's header: stats, Add to story, Edit profile and chips", async ({ page }) => {
    await signIn(page, "alice");
    const bar = page.getByRole("navigation", { name: "Main" }).last();
    // As on Facebook: the Menu tab (your photo), then your profile at the top of the menu.
    await bar.getByRole("button", { name: "Menu" }).click();
    await page.getByRole("button", { name: /View your profile/ }).click();
    await expect(page).toHaveURL(new RegExp(`/profile/${ids().alice}$`));
    await expect(bar.getByRole("button", { name: "Menu" })).toHaveAttribute("aria-current", "page");
    await expect(page.getByRole("heading", { level: 1, name: "Alice Johnson" })).toBeVisible();
    await expect(page.getByRole("button", { name: "1 friend, see all" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Add to story" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Edit profile" })).toBeVisible();
    const chips = page.getByRole("navigation", { name: "Profile sections" });
    // The same tabs on every profile: Posts, Photos and About always; Videos and Albums only once
    // there are some (an album is made from Photos).
    await expect(chips.getByRole("button", { name: /^Posts/ })).toBeVisible();
    await expect(chips.getByRole("button", { name: /^Photos/ })).toBeVisible();
    await expect(chips.getByRole("button", { name: /^About/ })).toBeVisible();
    await expect(chips.getByRole("button", { name: /^Videos/ })).toHaveCount(0);
    await expect(chips.getByRole("button", { name: /^Albums/ })).toHaveCount(0);

    await page.getByRole("button", { name: "Add to story" }).click();
    await expect(page).toHaveURL(/\/$/);
    await expect(page.getByRole("dialog")).toBeVisible();
  });

  test("an incoming request can be accepted from the profile", async ({ page }) => {
    await signIn(page, "alice");
    await page.goto(`/profile/${ids().dave}`);
    await page.getByRole("button", { name: "Accept" }).click();
    await expect(page.getByRole("button", { name: /^Friends\. Unfriend/ })).toBeVisible();
  });
});

test.describe("groups", () => {
  test("creating a group makes you its admin and opens it", async ({ page }) => {
    await signIn(page, "bob");
    await page.goto("/groups");
    await page.getByRole("button", { name: "Start a group" }).first().click();
    const name = `E2E Group ${Date.now()}`;
    const dialog = page.getByRole("dialog");
    // Two steps: a name (and photo), then who can join.
    await dialog.getByLabel("Group name").fill(`  ${name}  `);
    await dialog.getByRole("button", { name: "Next" }).click();
    await dialog.getByRole("button", { name: "Create and invite friends" }).click();

    // The new group opens with the invite list; close it to see the group.
    await expect(page).toHaveURL(/\/groups\/[0-9a-f-]{36}/);
    await expect(page.getByRole("dialog")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toBeHidden();
    await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
    // A member's main button invites people (Leave is in the ⋯ menu).
    await expect(page.getByRole("button", { name: "Invite", exact: true })).toBeVisible();
    await page.getByRole("tablist", { name: "Group sections" }).getByRole("tab", { name: /^Members/ }).click();
    await expect(page.getByText("Creator · admin")).toBeVisible();
  });

  test("nobody can make themselves admin of someone else's group", async ({ page, request }) => {
    await signIn(page, "dave");
    const token = await page.evaluate(() => {
      const key = Object.keys(localStorage).find((k) => k.includes("auth-token"));
      return key ? JSON.parse(localStorage.getItem(key)!).access_token : null;
    });
    const db = (await import("./fixtures")).admin();
    const { data: group } = await db.from("groups").insert({ name: "Guarded", created_by: ids().alice }).select().single();

    const res = await request.post(`${process.env.E2E_SUPABASE_URL}/rest/v1/group_members`, {
      headers: { apikey: process.env.E2E_SUPABASE_ANON_KEY!, Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      data: { group_id: group!.id, user_id: ids().dave, role: "admin" },
    });
    expect(res.status()).toBe(403);
  });
});
