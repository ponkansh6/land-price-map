import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import Home from "./page";

test("トップページをサーバー側で描画できる", () => {
  expect(renderToStaticMarkup(<Home />)).toContain("<h1>地価マップ</h1>");
});
