import { spawn, spawnSync } from "node:child_process";

/**
 * Starts the backend and frontend dev servers together without adding a root
 * dependency. Extra arguments are forwarded to the frontend dev server, so
 * `npm run dev -- --port 5174` works when the default port is busy.
 */

function start(name, args) {
  const child = spawn("npm", args, {
    stdio: "inherit",
    shell: process.platform === "win32",
  });
  return { name, child };
}

const extraArgs = process.argv.slice(2);
const frontendArgs = ["--prefix", "frontend", "run", "dev"];
if (extraArgs.length > 0) {
  frontendArgs.push("--", ...extraArgs);
}

const processes = [
  start("backend", ["--prefix", "backend", "run", "dev"]),
  start("frontend", frontendArgs),
];
let stopping = false;

function stop(code) {
  if (stopping) return;
  stopping = true;

  for (const { child } of processes) {
    if (!child.pid) continue;
    if (process.platform === "win32") {
      spawnSync("taskkill", ["/pid", String(child.pid), "/T", "/F"], {
        stdio: "ignore",
      });
    } else {
      child.kill("SIGTERM");
    }
  }

  process.exit(code);
}

process.on("SIGINT", () => stop(0));
process.on("SIGTERM", () => stop(0));

for (const { name, child } of processes) {
  child.on("exit", (code) => {
    if (stopping) return;
    console.error(`[dev] ${name} exited with code ${code ?? "unknown"}`);
    stop(code ?? 1);
  });
}
