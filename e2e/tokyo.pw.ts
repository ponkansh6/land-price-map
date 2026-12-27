import { expect, test } from "@playwright/test";

test("配信データで東京23区内と駅密集地は徒歩15分圏のみ、区外の立川は広域駅圏も選べる", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "駅・市区町村" }).click();
  const search = page.getByLabel("駅名で絞り込み");
  for (const name of ["新宿", "渋谷", "名古屋", "金山", "荻窪", "藤が丘", "立川"]) {
    await search.fill(name);
    await expect(
      page.getByRole("button", { name: name + "駅 15分以内", exact: true }).first(),
    ).toBeVisible();
    const wide = page.getByRole("button", { name: name + "駅 15分超〜60分", exact: true });
    if (["新宿", "渋谷", "名古屋", "金山", "荻窪"].includes(name))
      await expect(wide).toHaveCount(0);
    else await expect(wide.first()).toBeVisible();
  }
  await page.getByRole("button", { name: "立川駅 15分超〜60分", exact: true }).click();
  await expect(page.getByRole("heading", { name: "立川駅（広域駅圏）" })).toBeVisible();
  await expect(page.locator(".point-item")).toHaveCount(9);
});
