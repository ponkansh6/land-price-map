import { mkdir, mkdtemp, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";

export async function publishPair(
  dir: string,
  areas: string,
  points: string,
  replacePoints: (from: string, to: string) => Promise<void> = rename,
): Promise<void> {
  await mkdir(dir, { recursive: true });
  const stage = await mkdtemp(path.join(dir, ".publish-"));
  const areaPath = path.join(dir, "areas.geojson");
  const pointPath = path.join(dir, "points.geojson");
  const stagedArea = path.join(stage, "areas.geojson");
  const stagedPoint = path.join(stage, "points.geojson");
  try {
    let oldArea: Buffer | null;
    try {
      oldArea = await readFile(areaPath);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
      oldArea = null;
    }
    await Promise.all([writeFile(stagedArea, areas), writeFile(stagedPoint, points)]);
    if (oldArea) await writeFile(path.join(stage, "old-areas.geojson"), oldArea);
    await rename(stagedArea, areaPath);
    try {
      await replacePoints(stagedPoint, pointPath);
    } catch (error) {
      if (oldArea) await rename(path.join(stage, "old-areas.geojson"), areaPath);
      else await rm(areaPath, { force: true });
      throw error;
    }
  } finally {
    await rm(stage, { recursive: true, force: true });
  }
}
