"use strict";
const fs = require("node:fs");
const path = require("node:path");
const { createHash } = require("node:crypto");
const read = (name) => fs.readFileSync(path.join(__dirname, name), "utf8").replaceAll("\r\n", "\n");
const hash = (code) => createHash("sha256").update(code).digest("base64");
function build() {
  const assets = [
    "missing-early-close.csv",
    "complete.csv",
    "plan.json",
    "dates.csv",
    "two-missing.csv",
    "four-dates.csv",
    "five-dates.csv",
    "three-missing.csv",
  ];
  const examples = JSON.stringify(
    Object.fromEntries(assets.map((name) => [name, read("examples/" + name)])),
  ).replaceAll("<", "\\u003c");
  const css = "\n" + read("src/style.css");
  const js = [
    "\n/*",
    read("LICENSE"),
    "*/",
    "(() => {",
    '"use strict";',
    read("src/history.js"),
    read("src/bounds.js"),
    "const B=createBounds({readTable,priceFields});",
    "const examples = " + examples + ";",
    read("src/charts.js"),
    read("src/inspection.js"),
    read("src/app.js"),
    "})();\n",
  ].join("\n");
  if (/<\/script/i.test(js) || /<\/style/i.test(css)) throw Error("Unexpected tag in bundled source");
  const values = { CSS: css, CSS_HASH: hash(css), JS: js, JS_HASH: hash(js) };
  const template = read("src/index.html");
  if (!template.includes("<style>@@CSS@@</style>") || !template.includes("<script>@@JS@@</script>"))
    throw Error("Unexpected content around CSP-pinned markers");
  for (const key of Object.keys(values)) {
    if (template.split("@@" + key + "@@").length !== 2) throw Error("Expected one marker for " + key);
  }
  return template.replace(/@@([A-Z_]+)@@/g, (_, k) => values[k]);
}
if (require.main === module) {
  const page = build();
  if (process.argv.includes("--check")) {
    if (read("index.html") !== page) throw Error("Run node build.cjs to update index.html.");
  } else fs.writeFileSync(path.join(__dirname, "index.html"), page);
}
module.exports = build;
