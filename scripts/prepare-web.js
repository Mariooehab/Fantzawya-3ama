import { mkdir, copyFile, cp, rm, writeFile } from "node:fs/promises";
import path from "node:path";

const root = process.cwd();
const webDir = path.join(root, "www");
const files = ["index.html","style.css","app.js","app-build-info.js","firebase.js","ai.js","study-stats.js","prayer-utils.js"];

await rm(webDir, { recursive: true, force: true });
await mkdir(webDir, { recursive: true });
for (const file of files) await copyFile(path.join(root, file), path.join(webDir, file));
await cp(path.join(root, "images"), path.join(webDir, "images"), { recursive: true });
const buildNumber = Number(process.env.BUILD_NUMBER || 0);
await writeFile(path.join(webDir, "app-build-info.js"), `export const APP_BUILD_NUMBER = ${Number.isSafeInteger(buildNumber) && buildNumber >= 0 ? buildNumber : 0};`);
console.log("Prepared Android web assets:", files.join(", "));
console.log("Android build number:", buildNumber);
