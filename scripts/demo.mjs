#!/usr/bin/env node
// Runs the whole flow on a local chain: starts gnodev with three throwaway
// keys, files a report, shows a skipped seat being refused, sends the report
// back, revises it and accepts it. The chain keeps running until Ctrl+C.

import { spawn, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { call, hashFile, inbox, settings, verify } from "../agent/laporan.mjs";

const realm = join(dirname(fileURLToPath(import.meta.url)), "..", "realm");
const gnokey = process.env.GNOKEY || "gnokey";
const gnodev = process.env.GNODEV || "gnodev";
const home = mkdtempSync(join(tmpdir(), "laporan-demo-"));
const web = "http://127.0.0.1:8888/r/laporan/laporan";

let node;
let stopping = false;
function stop(code) {
  if (stopping) return;
  stopping = true;
  const finish = () => {
    rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    process.exit(code);
  };
  if (!node || node.exitCode !== null) return finish();
  node.once("exit", finish);
  node.kill();
}
process.on("SIGINT", () => stop(0));
process.on("SIGTERM", () => stop(0));

function addKey(name) {
  const add = spawnSync(
    gnokey,
    ["add", "-home", home, "-insecure-password-stdin", "-quiet", "-nobackup", name],
    { input: "\n\n", encoding: "utf8" },
  );
  if (add.error) throw new Error(`cannot run ${gnokey}: ${add.error.message}`);
  const list = spawnSync(gnokey, ["list", "-home", home], { encoding: "utf8" });
  const address = list.stdout.match(new RegExp(`\\. ${name} \\(local\\) - addr: (g1\\w+)`))?.[1];
  if (!address) throw new Error(`key ${name} was not created: ${add.stderr}`);
  return address;
}

async function startChain() {
  try {
    await fetch(web);
  } catch {
    node = spawn(gnodev, ["local", "-home", home, "-interactive=false", "-no-watch", "."], {
      cwd: realm, // gnodev only loads the workspace it is started in
      stdio: "ignore",
    });
    let failure;
    node.once("error", (err) => (failure = `cannot run ${gnodev}: ${err.message}`));
    node.once("exit", (code) => (failure ??= `gnodev exited with code ${code}`));
    for (let i = 0; i < 60; i++) {
      if (failure) throw new Error(failure);
      try {
        if ((await fetch(web)).ok) return;
      } catch {}
      await new Promise((resolve) => setTimeout(resolve, 1000));
    }
    throw new Error("gnodev did not start within a minute");
  }
  throw new Error("port 8888 is in use: stop the other gnodev first");
}

function step(who, text) {
  console.log(`${who.padEnd(7)} ${text}`);
}

try {
  const worker = addKey("worker");
  const lead = addKey("lead");
  const boss = addKey("boss");
  console.log("Starting a local chain...");
  await startChain();

  const base = { ...settings({}), pkg: "gno.land/r/laporan/laporan", home, gnokey, password: "" };
  const as = (key) => ({ ...base, key });
  const report = join(home, "report.md");

  const line = call(as("boss"), "CreateLine", [
    "Video crew",
    `Worker:${worker},Lead:${lead},Boss:${boss}`,
  ]).id;
  step("boss", `opened line ${line}: Worker > Lead > Boss`);

  writeFileSync(report, "# First cut\n\n45 seconds, rendered at 1080x1920.\n");
  const id = call(as("worker"), "File", [line, "First cut is ready", hashFile(report)]).id;
  step("worker", `filed report ${id}`);

  let refused;
  try {
    call(as("boss"), "Accept", [id, ""]);
  } catch (err) {
    refused = err.message;
  }
  if (!refused?.includes("only seat 1 (Lead)")) throw new Error(`the boss skipped the lead: ${refused}`);
  step("boss", "tried to accept early and was refused: the report waits on the lead");

  step("lead", `inbox: report ${inbox(base, line, lead).join(", ")}`);
  step("lead", `checked the file against the chain: ${verify(base, id, report).ok ? "match" : "MISMATCH"}`);
  call(as("lead"), "Forward", [id, "Evidence checked"]);
  step("lead", "forwarded it");
  call(as("boss"), "SendBack", [id, "Audio clips at 0:42"]);
  step("boss", 'sent it back: "Audio clips at 0:42"');

  writeFileSync(report, "# Second cut\n\n45 seconds, audio limited to -1 dBTP.\n");
  step("lead", `new file against the old hash: ${verify(base, id, report).ok ? "match" : "mismatch, as it should be"}`);
  call(as("worker"), "Revise", [id, "Second cut, audio fixed", hashFile(report)]);
  step("worker", "filed revision 2");
  call(as("lead"), "Forward", [id, "Audio is clean now"]);
  step("lead", "forwarded it");
  call(as("boss"), "Accept", [id, "Ship it"]);
  step("boss", "accepted it");

  console.log(`\nFull history: ${web}:r/${id}`);
  if (process.argv.includes("--exit")) stop(0);
  else console.log("Press Ctrl+C to stop the chain.");
} catch (err) {
  console.error(`Error: ${err.message}`);
  stop(1);
}
