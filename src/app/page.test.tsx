import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import Home from "./page";

test("トップページをサーバー側で描画できる", () => {
  const html = renderToStaticMarkup(<Home />);
  expect(html).toContain("<h1>地価マップ</h1>");
  expect(html).toContain("2026年 地価公示・住宅地");
  expect(html).not.toContain("地価データを地図で表示します。");
});

test("出典と加工内容が読める", () => {
  const html = renderToStaticMarkup(<Home />);
  expect(html).toContain("国土交通省");
  expect(html).toContain("国土地理院");
  expect(html).toContain("CC BY 4.0");
  expect(html).toContain("中央値");
});
