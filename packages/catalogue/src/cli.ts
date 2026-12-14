import { readFileSync, writeFileSync } from "node:fs";
import { csvToCatalogue } from "./convert.ts";
import { formatIssues } from "./validate.ts";

const [input, output] = process.argv.slice(2);
if (!input || !output) {
  console.error("Usage: pnpm --filter @day31/catalogue convert <input.csv> <output.json>");
  process.exit(2);
}

const result = csvToCatalogue(readFileSync(input, "utf8"));
if (!result.ok) {
  console.error(`Found ${result.errors.length} problem(s) in ${input}:\n`);
  console.error(formatIssues(result.errors));
  process.exit(1);
}
writeFileSync(output, `${JSON.stringify(result.value, null, 2)}\n`);
const { entries, placeholder } = result.value;
console.log(`Wrote ${entries.length} entries to ${output}${placeholder ? " (PLACEHOLDER catalogue, not real content)" : ""}`);
