#!/usr/bin/env node
// Command line client for the Laporan realm. It wraps gnokey, hashes report
// files, and checks a file against the hash on chain. No dependencies.

import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const USAGE = `Usage: node laporan.mjs <command> [arguments]

Read:
  inbox <line> <address>            reports on a line that wait on an address
  show <report>                     status, history and next step of a report
  verify <report> <file>            check a file against the hash on chain

Write (signs with LAPORAN_KEY):
  open <name> <Role:address,...>    open a line, seats listed bottom to top
  file <line> <summary> <file>      file a report
  revise <report> <summary> <file>  answer a report that was sent back
  forward <report> [note]           pass a report one seat up
  sendback <report> <note>          return a report for correction
  accept <report> [note]            accept a report (top seat only)

Environment:
  LAPORAN_PKG       package path of the realm (required)
  LAPORAN_KEY       gnokey key name or address (required to write)
  LAPORAN_REMOTE    RPC endpoint, default http://127.0.0.1:26657
  LAPORAN_CHAIN     chain ID, default dev
  LAPORAN_HOME      gnokey home directory, default gnokey's own
  LAPORAN_PASSWORD  key password for unattended use; gnokey asks if unset
  GNOKEY            path to the gnokey binary, default gnokey`;

export function settings(env = process.env) {
  return {
    pkg: env.LAPORAN_PKG,
    key: env.LAPORAN_KEY,
    remote: env.LAPORAN_REMOTE || "http://127.0.0.1:26657",
    chain: env.LAPORAN_CHAIN || "dev",
    home: env.LAPORAN_HOME,
    password: env.LAPORAN_PASSWORD,
    gnokey: env.GNOKEY || "gnokey",
  };
}

export function hashFile(path) {
  return createHash("sha256").update(readFileSync(path)).digest("hex");
}

function run(cfg, args, options = {}) {
  const res = spawnSync(cfg.gnokey, args, { encoding: "utf8", ...options });
  if (res.error) throw new Error(`cannot run ${cfg.gnokey}: ${res.error.message}`);
  const out = `${res.stdout ?? ""}${res.stderr ?? ""}`;
  if (res.status !== 0 || out.includes("--= Error =--")) {
    const data = out.match(/^Data: (.+)$/m)?.[1] ?? out.trim();
    const reason = data.match(/^errors\.FmtError\{format:"(.*)", args:/)?.[1] ?? data;
    throw new Error(reason || `gnokey exited with code ${res.status}`);
  }
  return out;
}

function query(cfg, path, data) {
  const out = run(cfg, ["query", path, "-data", data, "-remote", cfg.remote]);
  return out.slice(out.indexOf("data: ") + "data: ".length).trim();
}

// evalString evaluates a realm function that returns one string.
function evalString(cfg, expr) {
  const out = query(cfg, "vm/qeval", `${cfg.pkg}.${expr}`);
  const match = out.match(/^\("(.*)" string\)$/s);
  if (!match) throw new Error(`unexpected answer: ${out}`);
  return match[1];
}

export function call(cfg, fn, args) {
  if (!cfg.key) throw new Error("set LAPORAN_KEY to the key that should sign");
  const argv = ["maketx", "call"];
  if (cfg.home) argv.push("-home", cfg.home);
  if (cfg.password !== undefined) argv.push("-insecure-password-stdin");
  argv.push("-pkgpath", cfg.pkg, "-func", fn);
  for (const arg of args) argv.push("-args", arg);
  argv.push("-gas-fee", "20000ugnot", "-gas-wanted", "20000000");
  argv.push("-chainid", cfg.chain, "-remote", cfg.remote, cfg.key);

  const out = run(
    cfg,
    argv,
    cfg.password === undefined
      ? { stdio: ["inherit", "pipe", "pipe"] }
      : { input: `${cfg.password}\n` },
  );
  return {
    id: out.match(/^\((\d+) uint64\)/m)?.[1],
    hash: out.match(/TX HASH:\s+(\S+)/)?.[1],
  };
}

export const inbox = (cfg, line, address) =>
  evalString(cfg, `LineInbox(${id(line)},${JSON.stringify(address)})`)
    .split(",")
    .filter(Boolean);

export const show = (cfg, report) => query(cfg, "vm/qrender", `${cfg.pkg}:r/${id(report)}`);

export function verify(cfg, report, path) {
  const onChain = evalString(cfg, `HashOf(${id(report)})`);
  const local = hashFile(path);
  return { ok: onChain === local, onChain, local };
}

function id(value) {
  if (!/^[1-9]\d*$/.test(value)) throw new Error(`"${value}" is not an ID`);
  return value;
}

function main(argv) {
  const [command, ...args] = argv;
  const arity = {
    inbox: [2, 2], show: [1, 1], verify: [2, 2], open: [2, 2], file: [3, 3],
    revise: [3, 3], forward: [1, 2], sendback: [2, 2], accept: [1, 2],
  }[command];
  if (!arity || args.length < arity[0] || args.length > arity[1]) {
    console.error(USAGE);
    return 2;
  }

  const cfg = settings();
  if (!cfg.pkg) throw new Error("set LAPORAN_PKG to the package path of the realm");
  const [a, b, c] = args;
  const done = (text, tx) => console.log(`${text}\ntx ${tx.hash}`);

  switch (command) {
    case "inbox": {
      const ids = inbox(cfg, a, b);
      console.log(ids.length ? ids.join("\n") : "Nothing is waiting.");
      return 0;
    }
    case "show":
      console.log(show(cfg, a));
      return 0;
    case "verify": {
      const res = verify(cfg, a, b);
      console.log(res.ok ? `Match: ${res.local}` : `MISMATCH\non chain ${res.onChain}\nfile     ${res.local}`);
      return res.ok ? 0 : 1;
    }
    case "open": {
      const tx = call(cfg, "CreateLine", [a, b]);
      done(`Opened line ${tx.id}`, tx);
      return 0;
    }
    case "file": {
      const tx = call(cfg, "File", [id(a), b, hashFile(c)]);
      done(`Filed report ${tx.id}`, tx);
      return 0;
    }
    case "revise":
      done(`Revised report ${a}`, call(cfg, "Revise", [id(a), b, hashFile(c)]));
      return 0;
    case "forward":
      done(`Forwarded report ${a}`, call(cfg, "Forward", [id(a), b ?? ""]));
      return 0;
    case "sendback":
      done(`Sent back report ${a}`, call(cfg, "SendBack", [id(a), b]));
      return 0;
    case "accept":
      done(`Accepted report ${a}`, call(cfg, "Accept", [id(a), b ?? ""]));
      return 0;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    process.exitCode = main(process.argv.slice(2));
  } catch (err) {
    console.error(`Error: ${err.message}`);
    process.exitCode = 1;
  }
}
