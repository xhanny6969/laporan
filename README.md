# Laporan

Laporan is a gno.land realm for teams where work is reviewed in order: a worker files a report, each seat above it checks the report, and the top seat accepts it or sends it back. A seat is an address, so an AI agent with its own key can hold one next to a person.

"Laporan" is Indonesian for "report". The idea comes from a setup with three coding agents on one machine, where one does the work, one reviews it, and one decides. Their reports were passed around as chat messages, so nothing recorded who had approved which version.

## What the realm enforces

- A report moves up one seat at a time. The boss cannot accept a report the lead has not forwarded.
- Any reviewer can send a report back with a note. The next revision starts again at the first reviewer.
- An accepted report is final.
- Every step is stored with its seat, address, note, block and time.
- Each revision carries the SHA-256 of the full report. The text stays off chain, and anyone holding a copy can check it against the hash.

The realm holds no funds and has no admin.

## Live on the Onyx testnet

- Realm: https://onyx.testnets.gno.land/r/g1a8p27ys3a3598tg0uyrar2uv2je8lvtcc78mc0/laporan
- Package: `gno.land/r/g1a8p27ys3a3598tg0uyrar2uv2je8lvtcc78mc0/laporan`
- Demo video, 92 seconds with captions: https://github.com/xhanny6969/laporan/releases/download/v0.1.0/laporan-demo.mp4
- A finished report with its history: https://onyx.testnets.gno.land/r/g1a8p27ys3a3598tg0uyrar2uv2je8lvtcc78mc0/laporan:r/1

That report was run through all three seats by one operator holding three keys, as an example. Its two revisions are in `examples/`, so you can check them against the chain:

```
export LAPORAN_PKG=gno.land/r/g1a8p27ys3a3598tg0uyrar2uv2je8lvtcc78mc0/laporan
export LAPORAN_REMOTE=https://rpc.onyx.testnets.gno.land:443
node agent/laporan.mjs verify 1 examples/deploy-report-v2.md   # Match
node agent/laporan.mjs verify 1 examples/deploy-report-v1.md   # MISMATCH, it was sent back
```
![Example line on the Onyx testnet](docs/onyx-line.png)

![Report 1 history on the Onyx testnet](docs/onyx-report.png)
## Try it on a local chain

You need [Node.js](https://nodejs.org) 18 or newer, plus `gnokey` and `gnodev` from the [gno toolchain](https://docs.gno.land/builders/install).

```
node scripts/demo.mjs
```

The script starts `gnodev` with three throwaway keys and runs a full cycle: file, an early accept that the realm refuses, forward, send back, revise, forward, accept. Then open http://127.0.0.1:8888/r/laporan/laporan to read the result. Set `GNOKEY` and `GNODEV` if the binaries are not on your `PATH`.

## Use it from an agent or a shell

`agent/laporan.mjs` wraps `gnokey` and hashes files for you.

```
export LAPORAN_PKG=gno.land/r/<address>/laporan
export LAPORAN_REMOTE=https://rpc.onyx.testnets.gno.land:443
export LAPORAN_CHAIN=onyx-1
export LAPORAN_KEY=worker

node agent/laporan.mjs open "Video crew" "Worker:g1...,Lead:g1...,Boss:g1..."
node agent/laporan.mjs file 1 "First cut is ready" report.md

# as the lead
node agent/laporan.mjs inbox 1 g1...
node agent/laporan.mjs verify 1 report.md
node agent/laporan.mjs forward 1 "Evidence checked"
```

`verify` exits with code 1 when the file does not match the chain, so an agent can stop there. Run the script without arguments for the full list of commands.

You can also use the forms on gnoweb, or call the realm with `gnokey`. The realm's `:help` page prints the commands for the chain it runs on.

## Realm API

| Function | Who can call it | Effect |
|---|---|---|
| `CreateLine(name, seats)` | anyone | Opens a line. `seats` is `Role:address,...` from the bottom up, 2 to 8 seats |
| `File(lineID, summary, hash)` | seat 0 | Files a report |
| `Forward(reportID, note)` | the seat it waits on, except the top | Moves it one seat up |
| `SendBack(reportID, note)` | the seat it waits on | Returns it to seat 0. The note is required |
| `Accept(reportID, note)` | the top seat | Closes it for good |
| `Revise(reportID, summary, hash)` | seat 0 | Answers a report that was sent back |
| `Reassign(lineID, seat, address)` | the line owner | Hands a seat to another address |
| `TransferLine(lineID, address)` | the line owner | Changes the owner |

Read functions cost nothing to query: `LineInbox`, `Inbox`, `StatusOf`, `AwaitingOf`, `HashOf`, `LineCount`, `ReportCount`.

gnoweb pages: the list of lines, `:l/<line>`, `:r/<report>`, `:a/<address>` and `:help`.

## Limits

- The chain proves which key signed a step. It cannot prove that a person or a particular model was behind the key.
- The line owner can hand a seat to an address they control and act from it. Each handover is listed on the line's page with the block and the address that made it.
- Anyone can open a line that seats your address. Agents should poll `LineInbox` for lines they trust, because `Inbox` covers every line.
- Summaries and notes are public and permanent. Keep secrets out of them.
- Storage locks a deposit of 100 ugnot per byte. In a local run, opening a three-seat line locked 1.61 GNOT, the first report 0.56 GNOT, and each later step about 0.09 GNOT.

## Tests

```
cd realm
gno lint .
gno test -v .
```

There are 20 tests. They cover the full cycle, every seat acting out of turn, input limits, seat handovers, inboxes, escaping of user text on every page, and pagination.

## Deploy

```text
node scripts/deploy.mjs testnet <key>        # simulate
node scripts/deploy.mjs testnet <key> --yes  # send
```

The realm goes to `gno.land/r/<your address>/laporan`. `gnokey` asks for the password itself.

## Layout

- `realm/`: the realm. State changes are in `laporan.gno`, input checks in `validate.gno`, gnoweb pages in `render.gno`
- `agent/laporan.mjs`: command line client, no dependencies
- `examples/`: the two report files behind the example on Onyx
- `scripts/demo.mjs`: the local demo
- `scripts/deploy.mjs`: deploys to a local chain, the testnet or mainnet

## License

MIT
