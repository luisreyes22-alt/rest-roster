// Turns app.jsx into plain JavaScript (app.js) ahead of time, so phones don't have to download
// a 2.7 MB translator and translate the app every time it opens. Run after editing app.jsx:
//   npm run build:app
// tests/build.test.cjs fails while app.js is older than app.jsx.
const fs = require("node:fs");
const path = require("node:path");
const esbuild = require("esbuild");

const root = path.join(__dirname, "..");
const HEADER = "// Built from app.jsx by scripts/build-app.cjs: edit app.jsx, then run `npm run build:app`.\n";

function build() {
  const source = fs.readFileSync(path.join(root, "app.jsx"), "utf8");
  // Only the JSX is translated (to React.createElement, as Babel did) and spaces are dropped;
  // the code's own names stay, so errors still point at readable functions.
  const out = esbuild.transformSync(source, {
    loader: "jsx", jsx: "transform", minifyWhitespace: true, minifySyntax: true, legalComments: "none",
    sourcefile: "app.jsx", charset: "utf8",
  });
  return HEADER + out.code;
}

if (require.main === module) {
  const code = build();
  fs.writeFileSync(path.join(root, "app.js"), code);
  console.log(`app.js: ${Math.round(code.length / 1024)} KB`);
}
module.exports = { build };
