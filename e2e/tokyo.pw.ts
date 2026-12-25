import { expect, test } from "@playwright/test";

test("配信データで東京23区外の駅だけ広域駅圏に切り替えられる", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "駅・市区町村" }).click();
  const search = page.getByLabel("駅名で絞り込み");
  for (const name of ["新宿", "四ツ谷", "吉祥寺", "立川"]) {
    await search.fill(name);
    await expect(
      page.getByRole("button", { name: name + "駅 15分以内", exact: true }).first(),
    ).toBeVisible();
    const wide = page.getByRole("button", { name: name + "駅 15分超〜60分", exact: true });
    if (name === "新宿" || name === "四ツ谷") await expect(wide).toHaveCount(0);
    else await expect(wide.first()).toBeVisible();
  }
  await page.getByRole("button", { name: "立川駅 15分超〜60分", exact: true }).first().click();
  await expect(page.getByRole("heading", { name: "立川駅（広域駅圏）" })).toBeVisible();
});
