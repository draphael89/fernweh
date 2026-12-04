// The list of runs behind each row of docs/hunter/02-targets.md.
const S = (name, o) => ({ name, expr: `model.session(${JSON.stringify(o)})` });

export function jobsFor(worlds) {
  const jobs = [];
  for (const seed of worlds) {
    for (const bot of ['skilled', 'cautious', 'careless', 'slow', 'greedy', 'peaceful', 'hover', 'hare', 'raven', 'wader', 'hopper', 'flier']) {
      jobs.push(S(`R1h ${bot} ${seed}`, { seed, rules: 'R1h', bot }));
    }
    jobs.push(S(`R1h skilled-dice2 ${seed}`, { seed, rules: 'R1h', bot: 'skilled', dice: 2 }));
    for (const bot of ['skilled', 'cautious']) jobs.push(S(`R1h-off ${bot} ${seed}`, { seed, rules: 'R1h', bot, on: false }));
    jobs.push(S(`R1h-blind skilled ${seed}`, { seed, rules: 'R1h', bot: 'skilled', blind: true, minutes: 8 }));
    for (const rules of ['R1', 'R2']) for (const bot of ['skilled', 'cautious', 'careless']) jobs.push(S(`${rules} ${bot} ${seed}`, { seed, rules, bot }));
    jobs.push(S(`R2-off skilled ${seed}`, { seed, rules: 'R2', bot: 'skilled', on: false }));
    for (const bot of ['slow', 'greedy', 'peaceful', 'wader', 'flier', 'hover', 'hopper']) jobs.push(S(`R2 ${bot} ${seed}`, { seed, rules: 'R2', bot }));
    jobs.push(S(`R2 skilled-dice2 ${seed}`, { seed, rules: 'R2', bot: 'skilled', dice: 2 }));
  }
  // Twenty staged meetings with each hunter, four a world.
  for (const [rules, hunters] of [['R1h', ['wolves', 'bear', 'eagle', 'follower']], ['R2', ['wolves', 'bear', 'eagle', 'gleaner']]]) {
    for (const h of hunters) for (let i = 0; i < 20; i++) jobs.push({ name: `escape ${rules} ${h} ${i}`, expr: `model.escapes(${worlds[i % worlds.length]}, '${rules}', '${h}', ${i})` });
  }
  for (const h of ['wolves', 'bear', 'eagle', 'follower']) {
    for (let i = 0; i < 20; i++) for (const blind of [false, true]) jobs.push({ name: `take ${blind ? 'blind' : 'skilled'} ${h} ${i}`, expr: `model.takes(${worlds[i % worlds.length]}, 'R1h', '${h}', ${i}, 'skilled', ${blind})` });
  }
  for (const seed of worlds) {
    for (const rules of ['R1h', 'R2']) {
      jobs.push(S(`arena ${rules} greedy ${seed}`, { seed, rules, bot: 'greedy', closed: true }));
      jobs.push(S(`arena ${rules} sixfold ${seed}`, { seed, rules, bot: 'greedy', closed: true, sixfold: true }));
      jobs.push(S(`arena ${rules} peaceful ${seed}`, { seed, rules, bot: 'peaceful', closed: true }));
    }
    for (const k of ['hare', 'deer', 'aurochs', 'wolf', 'bear', 'eagle', 'raven', 'flamingo', 'fish']) {
      jobs.push({ name: `skin on ${k} ${seed}`, expr: `model.changes(${seed}, 'R1h', '${k}', true)` });
      if (seed === worlds[0]) jobs.push({ name: `skin off ${k} ${seed}`, expr: `model.changes(${seed}, 'R1h', '${k}', false)` });
    }
    for (const on of [true, false]) jobs.push({ name: `calls ${on ? 'on' : 'off'} ${seed}`, expr: `model.calls(${seed}, ${on}, 30)` });
  }
  return jobs;
}
