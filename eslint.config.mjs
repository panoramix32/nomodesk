// One flat config for the whole workspace. Every package runs `eslint .` from its own directory; ESLint finds this file
// by searching upward. Rules are syntactic (no type information), so lint never waits for a dependency build.
import { defineConfig, globalIgnores } from "eslint/config";
import jsxA11y from "eslint-plugin-jsx-a11y";
import reactHooks from "eslint-plugin-react-hooks";
import tseslint from "typescript-eslint";

export default defineConfig([
  globalIgnores([
    "**/node_modules/",
    "**/dist/",
    "**/.next/",
    "**/.turbo/",
    "**/.forge-report/",
    "**/coverage/",
    "**/.data/",
    "**/next-env.d.ts",
    "**/test-results/",
    "**/playwright-report/",
    ".claude/",
    ".forge/",
  ]),
  tseslint.configs.recommended,
  {
    rules: {
      "@typescript-eslint/consistent-type-imports": ["error", { fixStyle: "inline-type-imports" }],
      "@typescript-eslint/no-unused-vars": ["error", { argsIgnorePattern: "^_", varsIgnorePattern: "^_" }],
      "no-console": ["error", { allow: ["warn", "error"] }],
      eqeqeq: ["error", "smart"],
    },
  },
  {
    // Command-line entry points, build scripts and test harnesses talk to the terminal.
    files: ["**/scripts/**", "**/*.config.*", "e2e/**", "**/src/migrate.ts", "**/src/seed.ts", "**/src/cli/**"],
    rules: { "no-console": "off" },
  },
  {
    files: ["apps/web/**/*.{ts,tsx}", "**/*.tsx"],
    extends: [reactHooks.configs.flat.recommended, jsxA11y.flatConfigs.recommended],
  },
]);
