// Reads the raw lines of a judged run and prints every row of docs/hunter/02-targets.md.
//   node tools/hunt-model/report.mjs docs/hunter/model-401-405.jsonl
import { readFileSync } from 'node:fs';

const lines = readFileSync(process.argv[2], 'utf8').trim().split('\n').map((l) => JSON.parse(l));
const errors = lines.filter((l) => l.error);
const all = new Map(lines.filter((l) => !l.error).map((l) => [l.name, l.result]));
const seeds = [...new Set(lines.map((l) => l.result?.seed).filter(Boolean))].sort();
const of = (rules, bot) => seeds.map((s) => all.get(`${rules} ${bot} ${s}`));
const pct = (n, d) => (d ? `${Math.round((100 * n) / d)}%` : '-');
const mean = (a) => a.reduce((x, y) => x + y, 0) / (a.length || 1);
const median = (a) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];
const t = (x) => (x === null ? 'never' : Math.round(x));
const row = (...c) => console.log(`| ${c.join(' | ')} |`);
console.log(`worlds ${seeds.join(' ')}; ${lines.length} runs, ${errors.length} errors ${errors.map((e) => e.name).join(', ')}`);

for (const rules of ['R1h', 'R1', 'R2']) {
  console.log(`\n== ${rules}: sessions ==`);
  row('bot', 'first take s', 'first threat s', 'standing', 'caught', 'meals answered', 'calm', 'hunting', 'hunted (eye)', 'dread', 'spells', 'longest calm s', 'ground spells mean s');
  for (const bot of ['skilled', 'cautious', 'careless', 'slow', 'greedy', 'peaceful', 'hover', 'hare', 'raven', 'wader', 'hopper', 'flier', 'skilled-dice2']) {
    const a = of(rules, bot);
    if (a.some((x) => !x)) continue;
    const share = (k) => Math.round(100 * mean(a.map((x) => x.shares[k])));
    row(bot, a.map((x) => t(x.firstKill)).join(' '), a.map((x) => t(x.firstThreat)).join(' '), a.map((x) => x.standing).join(' '), a.map((x) => x.caught).join(' '),
      a.map((x) => `${x.found}/${x.meals}`).join(' '), share('calm'), share('hunting'), `${share('hunted')} (${Math.round(100 * mean(a.map((x) => x.byEye)))})`, share('dreading'),
      a.map((x) => x.spells).join(' '), a.map((x) => x.longestCalm).join(' '), `${a.map((x) => x.groundSpellMean).join(' ')}`);
  }
  for (const off of ['skilled', 'cautious']) {
    const a = of(`${rules}-off`, off);
    if (a.some((x) => !x)) continue;
    console.log(`control, rule off, ${off}: first threat ${a.map((x) => t(x.firstThreat)).join(' ')}; meals answered ${a.map((x) => `${x.found}/${x.meals}`).join(' ')}; hunted ${a.map((x) => x.shares.hunted).join(' ')}`);
  }
}
const blind = of('R1h-blind', 'skilled');
console.log(`\ncontrol, blind bot, 8 min: first take ${blind.map((x) => t(x?.firstKill ?? null)).join(' ')}`);

console.log('\n== T6: stands at most 60% of skilled, worlds of five ==');
for (const rules of ['R1h', 'R2']) {
  const s = of(rules, 'skilled');
  const parts = ['hover', 'hare', 'raven', 'wader', 'hopper', 'flier', 'skilled-dice2'].map((bot) => {
    const a = of(rules, bot);
    return a.some((x) => !x) ? null : `${bot} ${a.filter((x, i) => x.standing <= 0.6 * s[i].standing).length}/5`;
  }).filter(Boolean);
  console.log(rules, parts.join(', '));
}

console.log('\n== T7 and T8 ==');
row('rules', 'hunter', 'a free exit exists', 'skilled gets away', '(and keeps it)', 'standing still: caught', 'careless loses', 'standing still loses');
for (const [rules, hunters] of [['R1h', ['wolves', 'bear', 'eagle', 'follower']], ['R2', ['wolves', 'bear', 'eagle', 'gleaner']]]) {
  for (const h of hunters) {
    const a = lines.filter((l) => l.name.startsWith(`escape ${rules} ${h} `) && !l.error).map((l) => l.result);
    const n = a.length;
    const free = a.filter((m) => ['throw', 'run', 'wade'].some((k) => m[k] && !m[k].caught && m[k].kept)).length;
    const lost = (v) => v.caught || !v.kept;
    row(rules, h, pct(free, n), pct(a.filter((m) => !m.skilled.caught).length, n), pct(a.filter((m) => !m.skilled.caught && m.skilled.kept).length, n),
      pct(a.filter((m) => m.still.caught).length, n), pct(a.filter((m) => lost(m.careless)).length, n), pct(a.filter((m) => lost(m.still)).length, n));
  }
}
for (const h of ['wolves', 'bear', 'eagle', 'follower']) {
  const f = (k) => lines.filter((l) => l.name.startsWith(`take ${k} ${h} `) && !l.error).map((l) => l.result);
  console.log(`take ${h}: skilled ${pct(f('skilled').filter((x) => x.took).length, f('skilled').length)}, blind ${pct(f('blind').filter((x) => x.took).length, f('blind').length)}`);
}

console.log('\n== T9: closed arena ==');
for (const rules of ['R1h', 'R2']) for (const how of ['greedy', 'sixfold', 'peaceful']) {
  const a = seeds.map((s) => all.get(`arena ${rules} ${how} ${s}`));
  const out = a.map((x) => {
    const kinds = Object.keys(x.before);
    const gone = kinds.filter((k) => !x.low[k]);
    const thin = kinds.filter((k) => x.low[k] && x.low[k] < 0.25 * x.before[k]);
    const g = (o) => ['hare', 'deer', 'aurochs'].reduce((s, k) => s + (o[k] || 0), 0);
    return `kills ${x.kills}, lost [${gone}], under a quarter [${thin}], grazers ${pct(g(x.low), g(x.before))}`;
  });
  console.log(`${rules} ${how}:\n   ${out.join('\n   ')}`);
}

console.log('\n== T10: what a skin changes (of who hunts, who flees, ground movement, verb) ==');
for (const k of ['hare', 'deer', 'aurochs', 'wolf', 'bear', 'eagle', 'raven', 'flamingo', 'fish']) {
  const a = seeds.map((s) => all.get(`skin on ${k} ${s}`));
  const off = all.get(`skin off ${k} ${seeds[0]}`);
  console.log(`${k}: ${a.map((x) => x.n).join(' ')} of 4 (hunted by ${[...new Set(a.flatMap((x) => x.worn.hunts))]}; flees it ${[...new Set(a.flatMap((x) => x.worn.flees))]}); row off still differs in [${Object.keys(off.differs).filter((q) => off.differs[q])}]`);
}

console.log('\n== T11: a 3.6-meal body gets a second mouth within 60 s ==');
for (const on of ['on', 'off']) console.log(on, seeds.map((s) => { const x = all.get(`calls ${on} ${s}`); return `${s}: ${x.came}% of ${x.n} (light ${x.light})`; }).join(', '));
