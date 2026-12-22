import { expect, test } from "vitest";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { publishPair } from "./publish";

test("2つ目の置換に失敗したら両方の旧データを残す", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "land-price-publish-"));
  try {
    await writeFile(path.join(dir, "areas.geojson"), "old areas");
    await writeFile(path.join(dir, "points.geojson"), "old points");
    await expect(
      publishPair(dir, "new areas", "new points", async () => {
        throw new Error("write failed");
      }),
    ).rejects.toThrow("write failed");
    expect(await readFile(path.join(dir, "areas.geojson"), "utf8")).toBe("old areas");
    expect(await readFile(path.join(dir, "points.geojson"), "utf8")).toBe("old points");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
