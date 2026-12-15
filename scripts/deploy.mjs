#!/usr/bin/env node
// Deploys the realm under the address namespace of a gnokey key:
//
//   node scripts/deploy.mjs <local|testnet|mainnet> <key> [--yes]
//
// Without --yes it only simulates. gnokey asks for the key's password itself
// unless LAPORAN_PASSWORD is set. The tests are deployed with the realm so
// anyone can read them on chain.

import { spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const networks = {
  local: { chain: "dev", remote: "http://127.0.0.1:26657", web: "http://127.0.0.1:8888" },
  testnet: { chain: "onyx-1", remote: "https://rpc.onyx.testnets.gno.land:443", web: "https://onyx.testnets.gno.land" },
  mainnet: { chain: "gnoland-1", remote: "https://rpc.gno.land:443", web: "https://gno.land" },
};

const [network, key, flag] = process.argv.slice(2);
const net = networks[network];
if (!net || !key || (flag && flag !== "--yes")) {
  console.error("Usage: node scripts/deploy.mjs <local|testnet|mainnet> <key> [--yes]");
  process.exit(2);
}

const gnokey = process.env.GNOKEY || "gnokey";
const password = process.env.LAPORAN_PASSWORD;
const home = process.env.LAPORAN_HOME ? ["-home", process.env.LAPORAN_HOME] : [];

const list = spawnSync(gnokey, ["list", ...home], { encoding: "utf8" });
if (list.error) {
  console.error(`Error: cannot run ${gnokey}: ${list.error.message}`);
  process.exit(1);
}
const address = list.stdout
  .split("\n")
  .map((line) => line.match(/^\d+\. (.+) \(\w+\) - addr: (g1\w+)/))
  .find((match) => match && (match[1] === key || match[2] === key))?.[2];
if (!address) {
  console.error(`Error: no key named "${key}". Create it with: gnokey add ${key}`);
  process.exit(1);
}

const path = `gno.land/r/${address}/laporan`;
const realm = join(dirname(fileURLToPath(import.meta.url)), "..", "realm");
const staging = mkdtempSync(join(tmpdir(), "laporan-deploy-"));

try {
  for (const name of readdirSync(realm)) {
    if (name.endsWith(".gno")) {
      writeFileSync(join(staging, name), readFileSync(join(realm, name)));
    }
  }
  writeFileSync(join(staging, "gnomod.toml"), `module = "${path}"\ngno = "0.9"\n`);

  console.log(`${flag ? "Deploying" : "Simulating"} ${path} on ${net.chain}`);
  const res = spawnSync(
    gnokey,
    [
      "maketx", "addpkg", ...home,
      ...(password === undefined ? [] : ["-insecure-password-stdin"]),
      "-pkgpath", path, "-pkgdir", staging,
      "-gas-fee", "150000ugnot", "-gas-wanted", "150000000",
      "-max-deposit", "6000000ugnot",
      "-simulate", flag ? "test" : "only",
      "-chainid", net.chain, "-remote", net.remote,
      key,
    ],
    password === undefined
      ? { stdio: "inherit" }
      : { input: `${password}\n`, stdio: ["pipe", "inherit", "inherit"] },
  );
  if (res.status !== 0) {
    process.exitCode = 1;
  } else if (flag) {
    console.log(`\nRealm: ${net.web}/${path.slice("gno.land/".length)}`);
  } else {
    console.log("\nNothing was sent. Run again with --yes to deploy.");
  }
} finally {
  rmSync(staging, { recursive: true, force: true });
}
