import { readFile, writeFile } from "node:fs/promises";
import { promisify } from "node:util";
import { brotliCompress, constants } from "node:zlib";

const compress = promisify(brotliCompress);
await Promise.all(
  ["areas", "points"].map(async (name) => {
    const path = `public/data/2026/${name}.geojson`;
    const data = await readFile(path);
    const encoded = await compress(data, {
      params: {
        [constants.BROTLI_PARAM_QUALITY]: 9,
        [constants.BROTLI_PARAM_MODE]: constants.BROTLI_MODE_TEXT,
      },
    });
    await writeFile(`${path}.br`, encoded);
  }),
);
