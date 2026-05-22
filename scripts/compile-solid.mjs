import { transformAsync } from "@babel/core";
import ts from "@babel/preset-typescript";
import solid from "babel-preset-solid";
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";

async function findTsx(dir) {
  const entries = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      entries.push(...(await findTsx(path)));
    } else if (entry.name.endsWith(".tsx")) {
      entries.push(path);
    }
  }
  return entries;
}

for (const src of await findTsx("src")) {
  const dest = src.replace(/^src[\\/]/, "dist/").replace(/\.tsx$/, ".js");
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
