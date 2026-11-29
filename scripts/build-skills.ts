// Bundles the built-in skill packs (packages/skills/packs/<id>/SKILL.md + variables.json) into
// packages/skills/src/builtin.generated.ts, so Workers, Next.js and Node read them alike.
// Run after editing a pack: `node scripts/build-skills.ts`. A test fails while it is stale.
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { renderBuiltinSkills } from "../packages/skills/src/build.ts";

const out = join(import.meta.dirname, "..", "packages", "skills", "src", "builtin.generated.ts");
writeFileSync(
  out,
  renderBuiltinSkills(join(import.meta.dirname, "..", "packages", "skills", "packs")),
);
console.log(`wrote ${out}`);
