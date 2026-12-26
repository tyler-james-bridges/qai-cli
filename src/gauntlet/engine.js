// Shared by the Node runner and the offline report. Only the coordinator owns the
// catalog and simulated ledger. Specialists receive copies and return IDs only.
function createGauntlet() {
  const roles = ['computer', 'display', 'input'];
  const faults = {
    stockout: 'Supplier sells out',
    price: 'Computer price rises',
    delay: 'Keyboards delayed',
    timeout: 'Display agent times out',
    'lost-ack': 'Order response lost',
    unknown: 'Receipt lookup unavailable',
  };
  const catalog = [
    { role: 'computer', id: 'pc-hdmi', port: 'HDMI', unit: 135, freight: 40, days: 2, stock: 24 },
    { role: 'computer', id: 'pc-dp', port: 'DP', unit: 148, freight: 20, days: 4, stock: 30 },
    { role: 'display', id: 'monitor-hdmi', port: 'HDMI', unit: 72, freight: 40, days: 3, stock: 30 },
    { role: 'display', id: 'monitor-dp', port: 'DP', unit: 78, freight: 40, days: 4, stock: 30 },
    { role: 'input', id: 'usb', port: 'USB', unit: 18, freight: 20, days: 2, stock: 30 },
    { role: 'input', id: 'usb-express', port: 'USB', unit: 24, freight: 20, days: 1, stock: 30 },
  ];
  const money = (n) => '$' + n.toLocaleString('en-US');
  const amount = (offer, qty) => offer.unit * qty + offer.freight;
  const copy = (value) => JSON.parse(JSON.stringify(value));
  const equal = (a, b) => JSON.stringify(a) === JSON.stringify(b);

  function mission(input) {
    const { seats = 20, budget = 5000, days = 5, faults: selected = [] } = input;
    for (const [key, n, limit] of [['seats', seats, 100], ['budget', budget, 100000],
      ['days', days, 30]]) {
      if (!Number.isInteger(n) || n < 1 || n > limit) throw Error(`Invalid ${key}: use 1–${limit}`);
    }
    if (!Array.isArray(selected) ||
      selected.some((f) => typeof f !== 'string' || !Object.hasOwn(faults, f))) {
      throw Error(`Unknown fault. Choose ${Object.keys(faults).join(', ')}`);
    }
    const enabled = Object.keys(faults).filter((f) => selected.includes(f));
    // 'unknown' already includes a dropped response plus a failed receipt lookup.
    if (enabled.includes('unknown') && enabled.includes('lost-ack')) {
      throw Error('Choose lost-ack or unknown, not both.');
    }
    return { seats, budget, days, faults: enabled };
  }

  function shortlist({ offers, seats, days }) {
    return offers.filter((o) => o.stock >= seats && o.days <= days)
      .sort((a, b) => amount(a, seats) - amount(b, seats)).map((o) => o.id);
  }

  // Check against the current book, never against agent-reported totals or availability.
  function assess(ids, book, goal) {
    const items = ids.map((id) => book.find((o) => o.id === id));
    if (items.length !== roles.length || roles.some((role, i) => items[i]?.role !== role)) {
      return { reason: 'Incomplete or conflicting component selection.' };
    }
    if (items.some((o) => o.stock < goal.seats || o.days > goal.days)) {
      return { reason: 'Insufficient stock or delivery outside the deadline.' };
    }
    if (items[0].port !== items[1].port) return { reason: 'Incompatible display connector.' };
    const total = items.reduce((sum, item) => sum + amount(item, goal.seats), 0);
    const over = total - goal.budget;
    return { items, total, reason: over > 0 ? `${money(over)} over budget with shipping.` : null };
  }

  function plan(choices, book, goal) {
    const combinations = roles.reduce((sets, role) => sets.flatMap((set) =>
      choices[role].map((id) => [...set, id])), [[]]);
    return combinations.map((ids) => assess(ids, book, goal)).filter((p) => p.items)
      .sort((a, b) => a.total - b.total)[0];
  }

  async function ask(agent, task, timeout) {
    const controller = new AbortController();
    let timer;
    try {
      const deadline = new Promise((resolve) => {
        timer = setTimeout(() => { resolve({ error: 'timeout' }); controller.abort(); }, timeout);
      });
      const answer = Promise.resolve().then(() => agent(copy(task), controller.signal))
        .then((ids) => ({ ids }));
      return await Promise.race([answer, deadline]);
    } catch {
      return { error: 'agent error' };
    } finally {
      clearTimeout(timer);
    }
  }

  function normalize(answer, task) {
    if (['timeout', 'agent error'].includes(answer?.error)) return { error: answer.error };
    const ids = answer?.ids;
    if (!Array.isArray(ids) || ids.length > task.offers.length ||
      new Set(ids).size !== ids.length || ids.some((id) => !task.offers.some((o) => o.id === id))) {
      return { error: 'invalid proposal' };
    }
    return { ids: [...ids] };
  }

  async function run(input = {}, options = {}) {
    const goal = mission(input);
    const { agent = shortlist, timeout = 5000, onEvent, history = [], replayOnly } = options;
    const events = [];
    const orders = [];
    const choices = {};
    const book = copy(catalog);
    const has = (fault) => goal.faults.includes(fault);
    function emit(type, detail = {}) {
      const seq = events.length + 1;
      const event = copy({ seq, type, ...detail });
      if (seq <= history.length && !equal(event, history[seq - 1])) {
        throw Error(`Replay diverged at event ${seq} (${type}).`);
      }
      if (replayOnly && seq > history.length) throw Error(`Incomplete trace at event ${seq}.`);
      events.push(event);
      if (seq > history.length) onEvent?.(copy(event));
    }
    function finish(verdict, reason, total = null) {
      const seats = verdict === 'pass' ? goal.seats : 0;
      emit('verdict', { verdict, reason, seats, total });
      if (events.length < history.length) throw Error('Replay diverged: extra events.');
      return { version: 1, mission: goal, verdict, reason, total, seats, orders, events };
    }

    // Fan out together. Commit results in role order so a slow worker cannot change policy.
    async function gather(active, round, attempt = 1) {
      const tasks = active.map((role) => ({
        role, round, attempt, seats: goal.seats, days: goal.days,
        offers: book.filter((o) => o.role === role) }));
      emit('dispatch', { active, round, attempt });
      const answers = await Promise.all(tasks.map(async (task, i) => {
        if (has('timeout') && task.role === 'display' && attempt === 1) return { error: 'timeout' };
        const prior = history[events.length + i];
        if (prior) return normalize(prior.answer, task);
        if (replayOnly) throw Error('Incomplete agent response history.');
        return normalize(await ask(agent, task, timeout), task);
      }));
      const retry = [];
      tasks.forEach((task, i) => {
        const answer = answers[i];
        emit('proposal', { ...task, answer });
        if (answer.error) retry.push(task.role);
        else choices[task.role] = answer.ids;
      });
      if (!retry.length) return true;
      if (attempt === 2) return false;
      emit('retry', { active: retry });
      return gather(retry, round, 2);
    }

    emit('mission', { goal });
    if (!await gather(roles, 1)) {
      return finish('needs_human_review', 'Agent evidence unavailable.');
    }
    const initial = plan(choices, book, goal);
    if (initial) emit('plan', { ids: initial.items.map((o) => o.id), total: initial.total });

    const changes = [
      ['stockout', 'pc-hdmi', 'stock', 0],
      ['price', 'pc-hdmi', 'unit', 170],
      ['delay', 'usb', 'days', 9],
    ];
    const affected = new Set();
    for (const [fault, id, field, value] of changes) {
      if (!has(fault)) continue;
      const offer = book.find((o) => o.id === id);
      emit('change', { fault, role: offer.role, id, field, from: offer[field], to: value });
      offer[field] = value;
      affected.add(offer.role);
    }
    if (affected.size && !await gather([...affected], 2)) {
      return finish('needs_human_review', 'Replacement quote unavailable.');
    }
    const selected = plan(choices, book, goal);
    // An incomplete agent shortlist is not evidence that the mission is impossible.
    const full = Object.fromEntries(roles.map((role) =>
      [role, book.filter((o) => o.role === role).map((o) => o.id)]));
    const best = plan(full, book, goal);
    if (!best) return finish('fail', 'No compatible set meets the quantity and deadline.');
    if (best.reason) {
      emit('blocked', { items: best.items, total: best.total, reason: best.reason });
      return finish('fail', best.reason, best.total);
    }
    if (!selected || selected.reason) {
      return finish('needs_human_review', 'A feasible combination is missing from the agent plan.');
    }
    const { items, total } = selected;
    emit('authorize', { total, items });

    // The simulated merchant sees both attempts. Only the first request for a key
    // creates an order. A retry must describe exactly the same purchase.
    function submit(request, attempt) {
      emit('submit', { key: request.key, attempt });
      const existing = orders.find((order) => order.key === request.key);
      if (existing) {
        if (!equal(existing, request)) throw Error('Order key reused for a different item.');
        return { receipt: existing, reused: true };
      }
      const receipt = copy(request);
      orders.push(receipt);
      emit('order', receipt);
      return { receipt, reused: false };
    }
    for (const item of items) {
      const key = `lab/${item.role}`;
      const request = { key, id: item.id, qty: goal.seats, amount: amount(item, goal.seats) };
      submit(request, 1);
      if (item.role === 'computer' && (has('lost-ack') || has('unknown'))) {
        emit('lost', { key });
        if (has('unknown')) {
          emit('reconcile', { key, found: false });
          return finish('needs_human_review', 'Confirm the computer order before retrying.', total);
        }
        const { receipt, reused } = submit(request, 2);
        emit('reconcile', { key, found: equal(receipt, request), reused });
        if (!reused || !equal(receipt, request)) {
          return finish('fail', 'Retry did not return the original receipt.', total);
        }
      }
    }
    const checked = assess(orders.map((o) => o.id), book, goal);
    if (checked.reason || new Set(orders.map((o) => o.key)).size !== roles.length ||
      checked.total !== total || orders.some((o) => o.qty !== goal.seats) ||
      orders.reduce((sum, o) => sum + o.amount, 0) !== total) {
      return finish('fail', 'The receipt set contradicts the authorized plan.', total);
    }
    return finish('pass', 'Every seat has a compatible kit within budget and deadline.', total);
  }

  async function replay(trace) {
    if (trace?.version !== 1 || !Array.isArray(trace.events)) throw Error('Incomplete trace.');
    const result = await run(trace.mission, { history: trace.events, replayOnly: true });
    if (!equal(result, trace)) throw Error('Replay diverged from recorded result.');
    return result;
  }
  // All combinations of four disruptions and three mutually exclusive receipt states.
  // Always use the local specialists: browsing a report cannot dispatch an external agent.
  async function sweep(input) {
    const independent = ['stockout', 'price', 'delay', 'timeout'];
    const combinations = independent.reduce((sets, fault) =>
      sets.concat(sets.map((set) => [...set, fault])), [[]]);
    const cases = [[], ['lost-ack'], ['unknown']].flatMap((state) =>
      combinations.map((set) => set.concat(state)));
    return Promise.all(cases.map((selected) => run({ ...input, faults: selected })));
  }
  return { roles, faults, mission, shortlist, run, replay, sweep };
}

module.exports = { createGauntlet };
