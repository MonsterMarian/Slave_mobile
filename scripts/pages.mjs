// Web verze Slave na https://monstermarian.github.io/Slave_mobile/ : build s basePath -> větev gh-pages.
// Data jsou jen po přihlášení (Supabase Auth + RLS). Spuštění: npm run pages
import { execSync } from "node:child_process";
import { mkdtempSync, cpSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const sh = (cmd, opts = {}) => execSync(cmd, { stdio: "inherit", ...opts });
const remote = execSync("git remote get-url origin").toString().trim();
const dir = mkdtempSync(join(tmpdir(), "slave-pages-"));

try {
  sh("npm run build", { env: { ...process.env, PAGES_BASE_PATH: "/Slave_mobile" } });
  sh("git init -q -b gh-pages", { cwd: dir });
  // navázat na dosavadní gh-pages (bez --force); první nasazení větev teprve založí
  try {
    sh(`git fetch -q ${remote} gh-pages`, { cwd: dir, stdio: "ignore" });
    sh("git reset -q --soft FETCH_HEAD", { cwd: dir });
  } catch {}
  cpSync("out", dir, { recursive: true });
  writeFileSync(join(dir, ".nojekyll"), ""); // bez toho GitHub Pages zahodí složku _next
  sh("git add -A", { cwd: dir });
  sh(`git -c user.name=Slave -c user.email=pages@localhost commit -q -m "web ${new Date().toISOString()}"`, { cwd: dir });
  sh(`git push -q ${remote} gh-pages`, { cwd: dir });
} finally {
  rmSync(dir, { recursive: true, force: true });
  sh("npm run build"); // out/ zpátky bez basePath pro Capacitor
}
