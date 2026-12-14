// Writes dist/tokens.css, dist/theme.css and dist/tokens.json from ../tokens.json (the package exports `./*` -> dist/*).
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { generateThemeCss, generateTokensCss } from "../src/generate.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const tokens = JSON.parse(readFileSync(join(root, "tokens.json"), "utf8"));
const dist = join(root, "dist");
mkdirSync(dist, { recursive: true });
writeFileSync(join(dist, "tokens.css"), generateTokensCss(tokens));
writeFileSync(join(dist, "theme.css"), generateThemeCss(tokens));
writeFileSync(join(dist, "tokens.json"), JSON.stringify(tokens, null, 2) + "\n");
console.log("ui-tokens: wrote dist/tokens.css, dist/theme.css, dist/tokens.json");
