#!/usr/bin/env node
// Runs the scanner in its own window, like an app. Closing the window closes the scanner.
// The Desktop shortcut runs this (see install-shortcut.ps1).

const fs = require("fs");
const path = require("path");
const { spawn } = require("child_process");

const URL_ = "http://127.0.0.1:5180";
const isUp = () => fetch(URL_ + "/state", { signal: AbortSignal.timeout(2000) }).then(r => r.json()).then(s => "rosterCount" in s).catch(() => false);
const wait = ms => new Promise(r => setTimeout(r, ms));

// A separate Edge profile gives the scanner its own process, so we know when its window closes.
function openWindow() {
  const edge = [process.env["ProgramFiles(x86)"], process.env.ProgramFiles].filter(Boolean)
    .map(d => path.join(d, "Microsoft", "Edge", "Application", "msedge.exe")).find(fs.existsSync);
  if (!edge) { console.error("Microsoft Edge wasn't found. Open http://localhost:5180 in your browser."); return null; }
  const profile = path.join(process.env.LOCALAPPDATA, "DrowsyCraft Scanner", "window");
  return spawn(edge, ["--app=http://localhost:5180", "--user-data-dir=" + profile, "--window-size=860,960", "--no-first-run", "--no-default-browser-check", "--disable-background-mode", "--disable-extensions", "--disable-sync"], { stdio: "ignore" });
}

(async () => {
  process.title = "DrowsyCraft Scanner";
  if (await isUp()) { openWindow()?.unref(); return setTimeout(() => process.exit(0), 1000); } // already running
  require("./scan.cjs"); // serves the page from this process
  for (let i = 0; i < 50 && !(await isUp()); i++) await wait(200);
  const win = openWindow();
  if (!win) return;
  console.log("Close the scanner's window to finish.");
  win.on("exit", () => fetch(URL_ + "/quit", { method: "POST", headers: { Origin: URL_ } }).catch(() => process.exit(0)));
  process.on("exit", () => win.kill()); // the page's Close button ends this process
})();
