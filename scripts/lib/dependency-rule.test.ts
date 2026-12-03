import { describe, expect, it } from "vitest";
import {
  checkDependencyRule,
  extractImports,
  kindOf,
  packageOfSpecifier,
  type WorkspacePackage,
} from "./dependency-rule.ts";

const pkg = (
  name: string,
  dir: string,
  declared: string[] = [],
  imported: string[] = declared,
): WorkspacePackage => ({ name: `@zerocanvas/${name}`, dir, declared, imported });

const base = [
  pkg("model", "packages/model"),
  pkg("ops", "packages/ops", ["@zerocanvas/model"]),
  pkg("layout", "packages/layout"),
  pkg("protocol", "packages/protocol"),
  pkg("billing", "packages/billing"),
  pkg("ui", "packages/ui"),
  pkg("editor", "packages/editor", ["@zerocanvas/ui", "@zerocanvas/ops"]),
  pkg("web", "apps/web", ["@zerocanvas/editor"]),
  pkg("worker-jobs", "workers/jobs", ["@zerocanvas/billing"]),
];

describe("kindOf", () => {
  it("classifies packages", () => {
    expect(kindOf({ name: "@zerocanvas/ops", dir: "packages/ops" })).toBe("core");
    expect(kindOf({ name: "@zerocanvas/editor", dir: "packages/editor" })).toBe("ui");
    expect(kindOf({ name: "@zerocanvas/web", dir: "apps/web" })).toBe("app");
    expect(kindOf({ name: "@zerocanvas/worker-mcp", dir: "workers/mcp" })).toBe("worker");
    expect(kindOf({ name: "@zerocanvas/db", dir: "packages/db" })).toBe("package");
  });
});

describe("extractImports", () => {
  it("finds static, type, dynamic, re-export and require specifiers and strips subpaths", () => {
    const src = `
      import { a } from "@zerocanvas/model";
      import type { B } from '@zerocanvas/ops/types';
      export * from "@zerocanvas/layout";
      import "@zerocanvas/protocol/side-effect";
      const c = await import("@zerocanvas/billing");
      const d = require("@zerocanvas/db");
      import x from "react";
    `;
    expect(extractImports(src)).toEqual([
      "@zerocanvas/billing",
      "@zerocanvas/db",
      "@zerocanvas/layout",
      "@zerocanvas/model",
      "@zerocanvas/ops",
      "@zerocanvas/protocol",
    ]);
  });

  it("ignores non-workspace specifiers", () => {
    expect(packageOfSpecifier("@zerocanvasish/x")).toBeNull();
    expect(packageOfSpecifier("@zerocanvas/ops/deep/file")).toBe("@zerocanvas/ops");
  });
});

describe("checkDependencyRule", () => {
  it("accepts the documented layout", () => {
    expect(checkDependencyRule(base)).toEqual([]);
  });

  it("rejects core packages depending on non-core packages", () => {
    const v = checkDependencyRule([
      ...base.filter((p) => p.name !== "@zerocanvas/model"),
      pkg("model", "packages/model", ["@zerocanvas/billing"]),
    ]);
    expect(v.map((x) => x.message)).toEqual([
      expect.stringContaining("core packages (model, ops, layout, protocol) may only depend"),
    ]);
  });

  it("rejects workers importing UI packages", () => {
    const v = checkDependencyRule([
      ...base,
      pkg("worker-agent", "workers/agent", ["@zerocanvas/ui"]),
    ]);
    expect(v).toEqual([
      {
        pkg: "@zerocanvas/worker-agent",
        message: "workers must not import UI package @zerocanvas/ui",
      },
    ]);
  });

  it("rejects anything importing a worker or app", () => {
    const v = checkDependencyRule([
      ...base,
      pkg("renderer", "packages/renderer", ["@zerocanvas/worker-jobs"]),
    ]);
    expect(v[0]?.message).toContain("deploy units");
  });

  it("rejects undeclared imports", () => {
    const v = checkDependencyRule([
      ...base,
      pkg("skills", "packages/skills", [], ["@zerocanvas/billing"]),
    ]);
    expect(v[0]).toEqual({
      pkg: "@zerocanvas/skills",
      message: "imports @zerocanvas/billing but does not declare it in package.json",
    });
  });

  it("rejects cycles", () => {
    const v = checkDependencyRule([
      pkg("a", "packages/a", ["@zerocanvas/b"]),
      pkg("b", "packages/b", ["@zerocanvas/a"]),
    ]);
    expect(v.map((x) => x.message)).toContain(
      "dependency cycle: @zerocanvas/a → @zerocanvas/b → @zerocanvas/a",
    );
  });
});
