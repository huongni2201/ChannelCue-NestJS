// Chiều phụ thuộc theo docs/architecture.md: module khác chỉ qua public-api, dashboard/shared không kéo features, không vòng import.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";

const walk = (dir: string): string[] => fs.readdirSync(dir, { withFileTypes: true })
  .flatMap((e) => (e.isDirectory() ? walk(path.join(dir, e.name)) : /\.(m?ts|tsx)$/.test(e.name) && !e.name.endsWith(".d.ts") ? [path.join(dir, e.name)] : []));

/** Đường dẫn được import lúc chạy (bỏ `import type`). */
const imports = (file: string) => [...fs.readFileSync(file, "utf8").matchAll(/^(?:import|export)\s+(?!type\b)(?:[^"';]*?\sfrom\s+)?["']([^"']+)["']/gm)].map((m) => m[1]);
const posix = (p: string) => p.split(path.sep).join("/");

test("module backend chỉ dùng module khác qua public-api", () => {
  const bad = walk("backend/modules").flatMap((file) => {
    const own = posix(file).split("/")[2];
    return imports(file).filter((spec) => spec.startsWith(".")).flatMap((spec) => {
      const target = posix(path.join(path.dirname(file), spec));
      const [, scope, other] = target.split("/");
      return scope === "modules" && other !== own && !/\/public-api\.m?js$/.test(target) ? [`${posix(file)} -> ${spec}`] : [];
    });
  });
  assert.deepEqual(bad, []);
});

test("dashboard và shared của frontend không kéo mã tính năng", () => {
  const bad = ["frontend/src/dashboard", "frontend/src/shared"].flatMap(walk)
    .flatMap((file) => imports(file).filter((spec) => /(^@\/|\/)(features|app)\//.test(spec)).map((spec) => `${posix(file)} -> ${spec}`));
  assert.deepEqual(bad, []);
});

test("backend không có vòng import lúc chạy", () => {
  const files = new Set(walk("backend").map(posix));
  const edges = (file: string) => imports(file).filter((s) => s.startsWith(".")).flatMap((spec) => {
    const base = posix(path.join(path.dirname(file), spec)).replace(/\.(m?)js$/, ".$1ts");
    return files.has(base) ? [base] : [];
  });
  const done = new Set<string>(), stack: string[] = [], cycles: string[] = [];
  const visit = (file: string) => {
    if (done.has(file)) return;
    const at = stack.indexOf(file);
    if (at >= 0) { cycles.push([...stack.slice(at), file].join(" -> ")); return; }
    stack.push(file);
    for (const next of edges(file)) visit(next);
    stack.pop();
    done.add(file);
  };
  for (const file of files) visit(file);
  assert.deepEqual(cycles, []);
});
