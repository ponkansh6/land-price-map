import { expect, test } from "vitest";
import { buildZoneFeatures, classifyDistance, nearestStation } from "./jr-zones";

test("1200mは圏内", () => {
  expect(classifyDistance(1200)).toBe("inside");
  expect(classifyDistance(1200.01)).toBe("outside");
  expect(classifyDistance(1199.99)).toBe("inside");
  expect(classifyDistance(null)).toBe("outside");
});

test("駅セルと圏外で地点を一度ずつ集計する", () => {
  const station = {
    stationId: "s1",
    stationName: "中央",
    coordinates: [139, 35] as [number, number],
  };
  const points = [
    {
      id: "a",
      code: "00001",
      address: "a",
      price: 100,
      coordinates: [139, 35] as [number, number],
    },
    {
      id: "b",
      code: "00001",
      address: "b",
      price: 300,
      coordinates: [139.03, 35] as [number, number],
    },
  ];
  const area = {
    type: "Feature" as const,
    geometry: {
      type: "Polygon" as const,
      coordinates: [
        [
          [138.99, 34.99],
          [139.04, 34.99],
          [139.04, 35.01],
          [138.99, 35.01],
          [138.99, 34.99],
        ],
      ],
    },
    properties: { code: "00001", name: "A市" },
  };
  const result = buildZoneFeatures([area], points, [station]);
  expect(result.areas.map((f) => [f.properties.zone, f.properties.count]).sort()).toEqual([
    ["inside", 1],
    ["outside", 1],
  ]);
  expect(result.assignments.get("a")?.stationId).toBe("s1");
  expect(result.assignments.get("b")).toBeNull();
});

test("最寄り駅を列挙順によらず選び、1200m圏外は含めない", () => {
  const stations = [
    { stationId: "b", stationName: "近い", coordinates: [139, 35] as [number, number] },
    { stationId: "a", stationName: "遠い", coordinates: [139.02, 35] as [number, number] },
  ];
  expect(nearestStation([139.001, 35], stations)?.stationId).toBe("b");
  expect(nearestStation([139.05, 35], stations)).toBeNull();
});
