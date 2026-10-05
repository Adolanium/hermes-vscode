// Builds the extension icons from the Hermes Agent mark (MIT, NousResearch/hermes-agent assets/).
// Usage: node scripts/make-icons.mjs <path to hermes-agent checkout>
import { Resvg } from "@resvg/resvg-js";
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

const repo = process.argv[2] ?? "../hermes-agent";
const read = (name) => readFileSync(path.join(repo, "assets", name), "utf8");

// Marketplace icon: the dark app tile.
const tile = new Resvg(read("icon-master-dark.svg"), { fitTo: { mode: "width", value: 256 } });
writeFileSync("media/icon.png", tile.render().asPng());

// Activity-bar glyph: the light mark's figure alone, painted with currentColor so it follows the theme.
const light = read("icon-master.svg");
const figure = light.match(/<svg x=[\s\S]*?<\/svg>/)?.[0];
if (!figure) throw new Error("Unexpected icon-master.svg structure");
const glyph = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="72 104 873 873">${figure.replace(/fill:#000000/g, "fill:currentColor")}</svg>\n`;
writeFileSync("media/hermes-glyph.svg", glyph);

// Preview of the glyph at activity-bar sizes, for eyeballing legibility.
const preview = glyph.replace(/currentColor/g, "#cccccc");
for (const size of [24, 48]) {
  const png = new Resvg(preview, { fitTo: { mode: "width", value: size }, background: "#181818" }).render().asPng();
  writeFileSync(path.join(process.env.TEMP ?? "/tmp", `hermes-glyph-${size}.png`), png);
}
console.log("wrote media/icon.png, media/hermes-glyph.svg");
