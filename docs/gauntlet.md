# Reproduce an agent decision

From a QAI checkout with Node 20.19 or later, run `npm ci` once. The Gauntlet uses a fixed lab catalog with whole-dollar prices. Each supplier charges freight once per component order. Each seat needs a computer, a monitor with a matching connector, and a USB input kit.

```sh
node src/index.js gauntlet --fault stockout,lost-ack --out lab
node src/index.js gauntlet --replay lab/trace.json --out checked
```

Open `lab/index.html`. The new computer requires DisplayPort, so the original HDMI monitor must change too. The coordinator reuses the display specialist's other quote. It asks only the computer specialist for new quotes. The plan costs $4,960 including freight. The simulated merchant records one computer order before losing the response. QAI looks up that order before continuing.

Use **Replay** or drag the event slider to inspect a decision. The slider plays the recorded events in logical order, not wall-clock time. **Save run as JSON** exports the full selected trace. Run `gauntlet --replay` on it to recompute decisions using the recorded replies. A changed computed event, truncated history or mismatched result raises an error. Replay checks internal consistency. It does not authenticate the source of the file.

## Change the mission

`--seats` accepts 1–100, `--budget` accepts 1–100000 whole dollars, and `--days` accepts 1–30. Pass comma-separated disruptions with `--fault`. Without that flag the CLI starts with no disruptions.

| Fault | What changes |
| --- | --- |
| `stockout` | The HDMI computer sells out after the first plan. |
| `price` | Its unit price rises to $170. |
| `delay` | The standard input kit now takes nine days. |
| `timeout` | The first display request times out. QAI retries just that request once. |
| `lost-ack` | The computer order succeeds but its response goes missing. A second submission with the same order key returns the existing receipt. |
| `unknown` | The response and receipt lookup both fail. Use instead of `lost-ack`. |

The report runs all combinations of the first four faults under three receipt conditions. Each square represents one of those 48 cases with the current mission limits. The report always uses built-in rule-based agents for new scenarios, even if the recorded trace came from another adapter. A blocked plan never reaches the simulated order stage.

## Resume an interrupted run

```sh
node src/index.js gauntlet --fault lost-ack --pause-after-loss --out stopped
node src/index.js gauntlet --resume stopped/checkpoint.json --out recovered
```

The first command deliberately exits 2 after the lost response, before the retry. QAI replaces `checkpoint.json` after every recorded event. Resume rebuilds the simulated ledger from that prefix, reuses recorded answers and requests only missing replies. Inspect the trace for four submission attempts but three orders. Each output directory must be new. Without `--out`, QAI makes a temporary directory. Exit codes: pass `0`, blocked `1`, review or pause `2`, invalid input or replay error `3`. `--json` prints the trace for completed runs.

## Supply your own agents

`--agent path/to/adapter.js` explicitly executes trusted local Node code. QAI starts a separate process for each requested role and writes one JSON object to stdin. The object contains `role` (`computer`, `display` or `input`), `seats`, `days`, `round`, `attempt` and `offers`. Return an array of eligible offer IDs as JSON on stdout. Keep the alternatives, since other agents can constrain which choices work. Here is a minimal adapter:

```js
const task = JSON.parse(require('node:fs').readFileSync(0, 'utf8'));
const eligible = task.offers.filter(o => o.stock >= task.seats && o.days <= task.days);
console.log(JSON.stringify(eligible.map(o => o.id)));
```

The three roles start concurrently. A timeout after five seconds, an invalid reply or a process failure gets one retry. The coordinator checks the IDs against the catalog and verifies the complete plan. Resume requires the same adapter file and checks its hash. Replay never starts an adapter. Adapters run with your local process permissions. Limit them to read-only sourcing because an interrupted request can be repeated.
