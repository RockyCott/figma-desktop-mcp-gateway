import tseslint from "typescript-eslint";
export default [
  {
    ignores: ["node_modules/**", "dist/**", "release/**"],
  },
  {
    files: ["**/*.js", "**/*.mjs", "**/*.ts", "**/*.tsx"],
    rules: {
      "no-debugger": "error",
      "no-eval": "error",
      "no-new-func": "error",
      "no-dupe-keys": "error",
      "no-unreachable": "error",
      "no-case-declarations": "error",
    },
  },
  {
    files: ["**/*.ts", "**/*.tsx"],
    languageOptions: { parser: tseslint.parser },
    plugins: { "@typescript-eslint": tseslint.plugin },
    rules: { "@typescript-eslint/no-explicit-any": "error" },
  },
];
