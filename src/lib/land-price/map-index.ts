import type { OverviewArea } from "./area-details";
import type { PointFeature } from "./collections";

export function buildAreaIndex(areas: OverviewArea[]) {
  const byId = new Map<string, OverviewArea>(),
    inner = new Map<string, OverviewArea>(),
    wide = new Map<string, OverviewArea>();
  const station: OverviewArea[] = [],
    outside: OverviewArea[] = [];
  const groups = new Map<string, OverviewArea[]>();
  const labels = new Map<OverviewArea, string>();
  for (const area of areas) {
    const p = area.properties;
    byId.set(p.areaId, area);
    const id = area.mergedInto ?? p.areaId;
    if (!groups.has(id)) groups.set(id, []);
    groups.get(id)!.push(area);
    if (p.kind === "wide") {
      wide.set(p.stationId, area);
      continue;
    }
    if (p.kind === "station") {
      inner.set(p.stationId, area);
      station.push(area);
    } else outside.push(area);
    labels.set(
      area,
      (p.kind === "station" ? p.stationName + "駅" : p.name)
        .normalize("NFKC")
        .toLocaleLowerCase("ja"),
    );
  }
  station.sort(({ properties: a }, { properties: b }) =>
    a.kind === "station" && b.kind === "station" ? a.rank - b.rank : 0,
  );
  outside.sort(({ properties: a }, { properties: b }) =>
    a.kind === "outside" && b.kind === "outside" ? a.code.localeCompare(b.code, "en") : 0,
  );
  return {
    byId,
    group(area: OverviewArea) {
      return groups.get(area.mergedInto ?? area.properties.areaId)!;
    },
    inner,
    wide,
    search(kind: "station" | "outside", query: string) {
      const list = kind === "station" ? station : outside;
      const q = query.normalize("NFKC").trim().toLocaleLowerCase("ja");
      return q ? list.filter((a) => labels.get(a)!.includes(q)) : list;
    },
  };
}

export function buildPointIndex(points: PointFeature[]) {
  const byId = new Map<string, PointFeature>();
  const byArea = new Map<string, PointFeature[]>();
  for (const p of points) {
    const { areaId, id } = p.properties;
    byId.set(id, p);
    if (!byArea.has(areaId)) byArea.set(areaId, []);
    byArea.get(areaId)!.push(p);
  }
  for (const group of byArea.values())
    group.sort(
      ({ properties: a }, { properties: b }) => b.price - a.price || a.id.localeCompare(b.id, "en"),
    );
  return { byId, byArea };
}
