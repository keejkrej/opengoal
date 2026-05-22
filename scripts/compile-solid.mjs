import { transformAsync } from "@babel/core";
import ts from "@babel/preset-typescript";
import solid from "babel-preset-solid";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname } from "node:path";

const entries = ["src/tui/app.tsx"];

for (const src of entries) {
  const dest = src.replace(/^src\//, "dist/").replace(/\.tsx$/, ".js");
  const code = await readFile(src, "utf8");
  const result = await transformAsync(code, {
    filename: src,
    configFile: false,
    babelrc: false,
    presets: [[solid, { moduleName: "@opentui/solid", generate: "universal" }], ts],
  });

  if (!result?.code) {
    throw new Error(`Failed to compile ${src}`);
  }

  await mkdir(dirname(dest), { recursive: true });
  await writeFile(dest, result.code);
}
