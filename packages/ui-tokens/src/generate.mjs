// Turns tokens.json (the design tokens of record) into two stylesheets, light palette only (SPEC §4.9: dark is
// specified in the tokens but not built):
//   tokens.css  plain CSS variables on :root, for the global stylesheet and for any non-Tailwind consumer
//   theme.css   the same values as a Tailwind v4 `@theme static` block, so utilities (bg-paper, text-ink, font-serif,
//               rounded-md …) and the variables come from one source
// Variable families: --color-*, --font-*, --text-*, --space-*, --radius-*, --shadow-*, --duration-*.

/** `ruleStrong` -> `rule-strong`, `ink2` -> `ink-2`, `onInk2` -> `on-ink-2`. */
export function kebab(name) {
  return name
    .replace(/([a-z])([A-Z])/g, "$1-$2")
    .replace(/([a-zA-Z])(\d)/g, "$1-$2")
    .toLowerCase();
}

/** The flat list of [variable name, value] pairs for a tokens object. */
export function collectVariables(tokens) {
  const vars = [];
  for (const [name, value] of Object.entries(tokens.color.light)) vars.push([`--color-${kebab(name)}`, value]);
  vars.push(["--color-scrim", tokens.color.overlay.scrim]);
  for (const [name, value] of Object.entries(tokens.type.family)) vars.push([`--font-${name}`, value]);
  for (const [name, value] of Object.entries(tokens.type.scale)) vars.push([`--text-${name}`, value]);
  for (const [name, value] of Object.entries(tokens.type.weight)) vars.push([`--font-weight-${name}`, String(value)]);
  for (const [name, value] of Object.entries(tokens.type.lineHeight)) vars.push([`--leading-${name}`, String(value)]);
  for (const [name, value] of Object.entries(tokens.spacing.scale)) vars.push([`--space-${name}`, value]);
  for (const [name, value] of Object.entries(tokens.radius)) vars.push([`--radius-${name}`, value]);
  for (const [name, value] of Object.entries(tokens.shadow)) vars.push([`--shadow-${name}`, value]);
  for (const [name, value] of Object.entries(tokens.motion.duration)) vars.push([`--duration-${name}`, value]);
  vars.push(["--ease-standard", tokens.motion.easing]);
  vars.push(["--content-max", tokens.layout.contentMax]);
  vars.push(["--breakpoint-mobile", tokens.layout.breakpoint.mobile]);
  vars.push(["--breakpoint-wide", tokens.layout.breakpoint.twoCol]);
  for (const [name, value] of Object.entries(tokens.layout.zIndex)) vars.push([`--z-${kebab(name)}`, String(value)]);
  return vars;
}

const HEADER = "/* Generated from tokens.json by scripts/build.mjs. Do not edit. */\n";

function block(selector, vars) {
  return `${selector} {\n${vars.map(([name, value]) => `  ${name}: ${value};`).join("\n")}\n}\n`;
}

export function generateTokensCss(tokens) {
  return `${HEADER}${block(":root", collectVariables(tokens))}`;
}

export function generateThemeCss(tokens) {
  const vars = collectVariables(tokens);
  // Tailwind's spacing utilities multiply one base unit; the named --space-* steps stay available as variables.
  vars.push(["--spacing", tokens.spacing.unit]);
  return `${HEADER}${block("@theme static", vars)}`;
}
