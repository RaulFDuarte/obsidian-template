#!/usr/bin/env node
// Compila o Quests (repo próprio, ~/codes/quests) para extension/quests/, a página de nova aba da extensão.
// O build fica versionado aqui de propósito: o vault chega a outros PCs (Windows) pelo git, onde o repo do
// Quests não existe, e a nova aba não pode virar página de erro. Rode de novo a cada mudança no Quests.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const AQUI = path.dirname(fileURLToPath(import.meta.url));
const QUESTS = path.resolve(process.env.QUESTS_DIR ?? path.join(AQUI, "../../../quests"));
const DESTINO = path.join(AQUI, "extension/quests");

if (!fs.existsSync(path.join(QUESTS, "package.json"))) {
  console.error(`Quests não encontrado em ${QUESTS} (defina QUESTS_DIR).`);
  process.exit(1);
}
const npm = process.platform === "win32" ? "npm.cmd" : "npm";
const rodar = (...args) => execFileSync(npm, args, { cwd: QUESTS, stdio: "inherit", shell: process.platform === "win32" });
if (!fs.existsSync(path.join(QUESTS, "node_modules"))) rodar("ci");
rodar("run", "build", "--", "--outDir", DESTINO, "--emptyOutDir");
console.log(`Quests em ${path.relative(process.cwd(), DESTINO) || DESTINO}. Recarregue a extensão em brave://extensions.`);
