import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

const root = join(__dirname, "..", "..");

test("apagar presell não apaga conversões (FK conversions.presell_id = SET NULL)", () => {
  const schema = readFileSync(join(root, "prisma", "schema.prisma"), "utf8");
  const model = schema.match(/model Conversion \{[\s\S]*?\n\}/)?.[0] ?? "";
  const rel = model.match(/presell\s+PresellPage\?\s+@relation\([^)]*\)/)?.[0] ?? "";
  assert.match(rel, /onDelete: SetNull/);
  assert.doesNotMatch(rel, /onDelete: Cascade/);
});

test("existe migração que aplica SET NULL na FK conversions_presell_id_fkey", () => {
  const dir = join(root, "prisma", "migrations");
  const sql = readdirSync(dir)
    .filter((d) => d.includes("presell_set_null"))
    .map((d) => readFileSync(join(dir, d, "migration.sql"), "utf8"))
    .join("\n");
  assert.match(sql, /DROP CONSTRAINT IF EXISTS "conversions_presell_id_fkey"/);
  assert.match(sql, /ON DELETE SET NULL/);
});
