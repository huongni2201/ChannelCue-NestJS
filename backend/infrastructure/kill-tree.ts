import { type ChildProcess, spawn } from "node:child_process";

/** Dừng tiến trình và mọi tiến trình con. Windows: kill() chỉ dừng cha. */
export function killTree(child: ChildProcess): void {
  if (process.platform !== "win32" || !child.pid) { child.kill("SIGKILL"); return; }
  spawn("taskkill", ["/PID", String(child.pid), "/T", "/F"], { windowsHide: true, stdio: "ignore" }).on("error", () => child.kill());
}
