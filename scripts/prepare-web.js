import { mkdir, copyFile, rm } from "node:fs/promises";
import path from "node:path";

const root = process.cwd();
const webDir = path.join(root, "www");
const files = ["index.html","style.css","app.js","firebase.js","ai.js","study-stats.js","prayer-utils.js"];

await rm(webDir, { recursive: true, force: true });
await mkdir(webDir, { recursive: true });
for (const file of files) await copyFile(path.join(root, file), path.join(webDir, file));
console.log("Prepared Android web assets:", files.join(", "));
