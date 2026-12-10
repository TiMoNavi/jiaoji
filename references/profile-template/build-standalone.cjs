const { readFileSync, writeFileSync } = require("node:fs");
const { extname, join } = require("node:path");
const { runInNewContext } = require("node:vm");

const read = (name) => readFileSync(join(__dirname, name), "utf8");
const data = read("profile-data.js");
const window = {};
runInNewContext(data, { window });

const sources = new Set();
function collectImages(value) {
  if (!value || typeof value !== "object") return;
  if (typeof value.src === "string") sources.add(value.src);
  for (const child of Object.values(value)) collectImages(child);
}
collectImages(window.profileData);

const mime = { ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp", ".gif": "image/gif" };
const assets = {};
for (const source of sources) {
  if (/^[a-z][a-z\d+.-]*:/i.test(source) || source.startsWith("//")) continue;
  const type = mime[extname(source).toLowerCase()];
  if (!type) throw new Error("Unsupported image format: " + source);
  assets[source] = "data:" + type + ";base64," + readFileSync(join(__dirname, source)).toString("base64");
}

const script = (source) => "<script>\n" + source.replace(/<\/script/gi, "<\\/script") + "\n</script>";
const html = read("index.html")
  .replace('<link rel="stylesheet" href="template.css">', () => "<style>\n" + read("template.css") + "\n</style>")
  .replace('  <script src="profile-data.js" defer></script>\n', "")
  .replace('  <script src="icons.js" defer></script>\n', "")
  .replace('  <script src="template.js" defer></script>\n', "")
  .replace("</body>", () =>
    script("window.profileAssets = " + JSON.stringify(assets) + ";") + "\n" +
    script(data) + "\n" + script(read("icons.js")) + "\n" + script(read("template.js")) + "\n</body>",
  );
writeFileSync(join(__dirname, "standalone.html"), html);
