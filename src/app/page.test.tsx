import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import Home from "./page";

test("トップページをサーバー側で描画できる", () => {
  const html = renderToStaticMarkup(<Home />);
  expect(html).toContain("<h1>地価マップ</h1>");
  expect(html).toContain("JR上位1,000駅と条件を満たす私鉄・地下鉄など");
  expect(html).not.toContain("JR上位800駅と条件を満たす");
  expect(html).toContain("地図に描かれている路線が乗り入れる駅はJR1,000位");
  expect(html).toContain("その他はJR800位の乗降客数を超える駅が候補");
  expect(html).toContain("JR上位1,000駅のうち東京都外の駅から1.2km以内");
  expect(html).toContain("乗降客数が最寄りの対象JR駅（東京都外）より多い候補は残します");
  expect(html).not.toContain("指定7都府県");
  expect(html).not.toContain("地価データを地図で表示します。");
});

test("出典と加工内容が読める", () => {
  const html = renderToStaticMarkup(<Home />);
  expect(html).toContain("国土交通省");
  expect(html).not.toContain("淡色地図");
  expect(html).toContain("つくばエクスプレスと北総線");
  expect(html).toContain("CC BY 4.0");
  expect(html).toContain("2024年度");
  expect(html).toContain("直線1.2km");
  expect(html).toContain("15分超〜60分");
  expect(html).toContain("駅代表点が東京23区外");
  expect(html).toContain("飛び地を含め、ひと続きの土地ごとに面積を判定");
  expect(html).toContain("0.2km²以下の土地");
  expect(html).toContain("半径4.8km以内に他の対象駅が15駅未満");
  expect(html).toContain("1.2km超〜4.8km");
  expect(html).toContain("神奈川県の候補は4.8km以内が除外対象");
  expect(html).toContain("公示1月1日");
  expect(html).toContain("基準地7月1日");
  expect(html).toContain("中央値");
  expect(html).toContain("駅圏外");
  expect(html).toContain("市区町村");
  expect(html).toContain("N03");
});
