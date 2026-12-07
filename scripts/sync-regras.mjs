#!/usr/bin/env node
// Copies payroll2's pure hour rules into lib/regras/ (same relative paths), rewriting "@/lib/…"
// imports to relative ones. Usage: node scripts/sync-regras.mjs [payroll2Dir] (default ../payroll2).
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const src = path.resolve(process.argv[2] ?? process.env.PAYROLL2_DIR ?? path.join(root, "..", "payroll2"));
const dest = path.join(root, "lib", "regras");
const FILES = [
  "overtime/calculator.ts",
  "overtime/config.ts",
  "overtime/payroll.ts",
  "overtime/types.ts",
  "schedule/resolve.ts",
  "schedule/constants.ts",
  "attendance/grid.ts",
  "money/format.ts",
  "domain/types.ts",
];

let sha = "desconhecido";
try {
  sha = execFileSync("git", ["-C", src, "rev-parse", "--short", "HEAD"], { encoding: "utf8" }).trim();
} catch {
  // Not a git checkout: keep the placeholder.
}

for (const rel of FILES) {
  const from = path.join(src, "lib", rel);
  const to = path.join(dest, rel);
  let text = fs.readFileSync(from, "utf8");
  text = text.replace(/(["'])@\/lib\/([^"']+)\1/g, (_m, q, target) => {
    let r = path.relative(path.dirname(rel), target).split(path.sep).join("/");
    if (!r.startsWith(".")) r = `./${r}`;
    return `${q}${r}${q}`;
  });
  if (/@\/lib\//.test(text)) throw new Error(`${rel}: import "@/lib/…" não reescrito`);
  fs.mkdirSync(path.dirname(to), { recursive: true });
  fs.writeFileSync(to, `// Copiado de payroll2@${sha} por scripts/sync-regras.mjs — não editar; rode \`pnpm sync-regras\`.\n${text}`);
}
console.log(`lib/regras: ${FILES.length} arquivos de payroll2@${sha}`);
