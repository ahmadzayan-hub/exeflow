// Brings this checkout up to date with GitHub without touching your work: `npm run sync`.
// It fetches, fast-forwards only, reinstalls when the lockfile changed, and rebuilds.
// It never merges, rebases, resets or discards anything; if the branch has diverged it stops and says so.
import { execFileSync, spawnSync } from "node:child_process";

const run = (cmd, args, opts = {}) => execFileSync(cmd, args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], ...opts }).trim();
const step = (msg) => console.log(`\n> ${msg}`);

try {
  const branch = run("git", ["rev-parse", "--abbrev-ref", "HEAD"]);
  const dirty = run("git", ["status", "--porcelain"]);
  if (dirty) {
    console.error(`You have uncommitted changes on ${branch}. Commit or stash them first; nothing was changed.`);
    process.exit(1);
  }
  step("Fetching from GitHub");
  run("git", ["fetch", "--prune", "origin"]);
  let upstream;
  try {
    upstream = run("git", ["rev-parse", "--abbrev-ref", "--symbolic-full-name", "@{u}"]);
  } catch {
    console.error(`Branch ${branch} has no upstream. Run: git branch --set-upstream-to=origin/${branch}`);
    process.exit(1);
  }
  const [behind, ahead] = run("git", ["rev-list", "--left-right", "--count", `${upstream}...HEAD`]).split(/\s+/).map(Number);
  console.log(`${branch}: ${behind} behind, ${ahead} ahead of ${upstream}`);
  if (ahead > 0 && behind > 0) {
    console.error("Local and GitHub have both moved. Resolve this yourself (merge or rebase); nothing was changed.");
    process.exit(2);
  }
  if (behind === 0) {
    console.log(ahead > 0 ? "Nothing to pull. You have local commits not yet on GitHub: git push." : "Already up to date.");
    process.exit(0);
  }
  const before = run("git", ["rev-parse", "HEAD"]);
  step(`Fast-forwarding ${behind} commit(s)`);
  run("git", ["merge", "--ff-only", upstream]);
  const changed = run("git", ["diff", "--name-only", before, "HEAD"]).split("\n");
  if (changed.includes("package-lock.json") || changed.includes("package.json")) {
    step("Dependencies changed: npm ci");
    const r = spawnSync("npm", ["ci"], { stdio: "inherit", shell: process.platform === "win32" });
    if (r.status !== 0) process.exit(r.status ?? 1);
  }
  step("Building");
  const b = spawnSync("npm", ["run", "build:web"], { stdio: "inherit", shell: process.platform === "win32" });
  if (b.status !== 0) process.exit(b.status ?? 1);
  console.log("\nUp to date and built. Start it with: npm run dev");
} catch (e) {
  console.error(String(e.stderr || e.message || e).trim());
  process.exit(1);
}
