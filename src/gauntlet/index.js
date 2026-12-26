const fs = require('node:fs');
const { tmpdir } = require('node:os');
const { join, resolve } = require('node:path');
const { parseArgs } = require('node:util');
const { pathToFileURL } = require('node:url');
const { execFile } = require('node:child_process');
const { createGauntlet } = require('./engine');
const { EXIT_CODES } = require('../verify');
const { VERDICT_LABELS } = require('../verify/report');
const { VerificationInputError } = require('../verify/errors');
const { sha256 } = require('../verify/utils');

const engine = createGauntlet();

// Only an explicit CLI flag can start a trusted local adapter. Nothing in a trace
// names executable code. stdin: one sourcing task, stdout: a JSON array of offer IDs.
function adapter(file) {
  return (task, signal) => new Promise((resolveTask, reject) => {
    const child = execFile(process.execPath, [file], {
      signal, maxBuffer: 16384, killSignal: 'SIGKILL',
    }, (error, stdout) => {
      if (error) return reject(error);
      try {
        resolveTask(JSON.parse(stdout));
      } catch (err) {
        reject(err);
      }
    });
    child.stdin.on('error', reject);
    child.stdin.end(JSON.stringify(task));
  });
}

function parse(args) {
  const string = { type: 'string' };
  const flag = { type: 'boolean' };
  const { values } = parseArgs({ args, options: {
    seats: string, budget: string, days: string, fault: string, out: string,
    agent: string, resume: string, replay: string, 'pause-after-order': flag, 'pause-after-loss': flag,
    json: flag, help: { ...flag, short: 'h' },
  } });
  if (values.resume || values.replay) {
    const allowed = ['json', 'out', values.resume ? 'resume' : 'replay'];
    if (values.resume) allowed.push('agent');
    if (Object.keys(values).some((key) => !allowed.includes(key))) {
      throw new VerificationInputError('Resume and replay use the original mission.');
    }
  }
  return values;
}

async function runCli(args) {
  const opts = parse(args);
  if (opts.help) {
    console.log(`qai gauntlet [--seats 20] [--budget 5000] [--days 5] [--fault name,name]
  --out <new dir>       Write trace, checkpoint and offline HTML there (default: temp dir)
  --agent <file.js>     Run this trusted Node adapter for each new sourcing task
  --pause-after-order   Leave a checkpoint after the first simulated order (exit 2)
  --pause-after-loss    Pause after a lost confirmation, before recovery (exit 2)
  --resume <checkpoint.json>   Continue a saved prefix in a new directory
  --replay <trace.json>        Recompute the recorded verdict without agents
  --json                Print machine-readable results
Faults: ${Object.keys(engine.faults).join(', ')}. Orders are simulated.`);
    return;
  }
  const read = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));
  const prior = opts.resume ? read(opts.resume) : null;
  if (opts.resume && (prior?.version !== 1 || !Array.isArray(prior.events) ||
    prior.events[0]?.type !== 'mission')) {
    throw new VerificationInputError('Invalid checkpoint.');
  }
  const agentPath = opts.agent ? resolve(opts.agent) : null;
  const agentHash = agentPath ? sha256(fs.readFileSync(agentPath)) : null;
  if (prior && prior.agentHash !== agentHash) {
    throw new VerificationInputError('Resume requires the same agent adapter.');
  }
  const number = (key) => opts[key] === undefined ? undefined : Number(opts[key]);
  const mission = engine.mission(prior?.events[0].goal ?? {
    seats: number('seats'), budget: number('budget'), days: number('days'),
    faults: opts.fault?.split(','),
  });
  if (opts['pause-after-loss'] && (opts['pause-after-order'] ||
    !mission.faults.some((id) => id === 'lost-ack' || id === 'unknown'))) {
    throw new VerificationInputError('Use --pause-after-loss with lost-ack or unknown only.');
  }
  let result = opts.replay ? await engine.replay(read(opts.replay)) : null;
  const dir = opts.out ? resolve(opts.out) : fs.mkdtempSync(join(tmpdir(), 'qai-gauntlet-'));
  if (opts.out) fs.mkdirSync(dir, { mode: 0o700 });
  if (!opts.json) console.error(`Evidence: ${dir}`);
  function save(file, data) {
    const temp = join(dir, file + '.tmp');
    fs.writeFileSync(temp, typeof data === 'string' ? data : JSON.stringify(data, null, 2) + '\n');
    fs.renameSync(temp, join(dir, file));
  }
  if (!result) {
    const history = prior?.events ?? [];
    const checkpoint = { version: 1, agentHash, events: history.slice() };
    const pause = new Error('Simulation paused');
    try {
      result = await engine.run(mission, {
        history, agent: agentPath ? adapter(agentPath) : undefined,
        onEvent(event) {
          checkpoint.events.push(event);
          save('checkpoint.json', checkpoint);
          if (opts['pause-after-order'] && event.type === 'order') throw pause;
          if (opts['pause-after-loss'] && event.type === 'lost') throw pause;
        },
      });
    } catch (error) {
      if (error !== pause) throw error;
      console.log(opts.json ? JSON.stringify({ status: 'paused', dir })
        : `Paused. Resume with qai gauntlet --resume "${join(dir, 'checkpoint.json')}"`);
      process.exitCode = 2;
      return;
    }
    await engine.replay(result);
  }
  save('trace.json', result);
  save('index.html', require('./report').render(result));
  if (opts.json) console.log(JSON.stringify(result, null, 2));
  else {
    const label = VERDICT_LABELS[result.verdict];
    console.log(`${label} · ${result.seats}/${result.mission.seats} seats`);
    console.log(result.reason);
    console.log(`Simulated orders: ${result.orders.length} · ${result.events.length} events`);
    console.log(`Open ${pathToFileURL(join(dir, 'index.html'))}`);
  }
  process.exitCode = EXIT_CODES[result.verdict];
}

module.exports = { runCli };
