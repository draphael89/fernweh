// The sifter reads the world's memory. Every event knows what caused it; a story is a
// chain of three or more such links, across at least two kinds of thing, that nobody
// arranged. Events the director fired never count toward the three.

const NAMES = {
  hare: 'a hare', deer: 'a deer', aurochs: 'one of the great horned beasts', wolf: 'a wolf', bear: 'a bear',
  eagle: 'an eagle', raven: 'a raven', flamingo: 'a flamingo', fish: 'a fish', dolphin: 'a dolphin',
  serpent: 'the thing in the deep', human: 'you', bird: 'you',
};
const n = (e, i) => NAMES[e.sp[i]] || 'something';
const Cap = (s) => s[0].toUpperCase() + s.slice(1);

// chain: event types oldest first; each must be an ancestor of the next.
export const STORIES = [
  { key: 'relay', title: 'The relay', chain: ['hunt', 'relay', 'kill'], tell: ([h, , k]) => `The pack ran ${n(h, 1)} in turns, a fresh wolf taking the lead as the last one tired, until ${n(k, 1)} fell.` },
  { key: 'stolen', title: 'Stolen supper', chain: ['hunt', 'kill', 'steal'], tell: ([, k, s]) => `Wolves brought down ${n(k, 1)}, and then ${n(s, 0)} came and took it from them.` },
  { key: 'ravens-told', title: 'The ravens told', chain: ['kill', 'ravens', 'follow'], tell: ([k]) => `Ravens wheeled over where ${n(k, 1)} died, and ${NAMES.bear} that had seen none of it followed them there.` },
  { key: 'fire-gift', title: 'What the fire gave', chain: ['ignite', 'fire_flee', 'hunt', 'kill'], tell: ([, , h, k]) => `Fire drove the creatures out of cover. ${Cap(n(h, 0))} was waiting, and ${n(k, 1)} never reached the far side.` },
  { key: 'fire-trample', title: 'Ahead of the flames', chain: ['fire_flee', 'stampede', 'trample'], tell: ([, , t]) => `A herd fled the burning ground so blindly that ${n(t, 0)} went under its hooves.` },
  { key: 'storm-trample', title: 'The thunder herd', chain: ['lightning', 'startle', 'stampede', 'trample'], tell: ([, , , t]) => `Lightning split the sky, the herd broke, and ${n(t, 0)} was in the way.` },
  { key: 'hunter-trampled', title: 'The hunter under the hooves', chain: ['hunt', 'alarm', 'stampede', 'trample'], when: ([, , , t]) => t.sp[0] === 'wolf', tell: () => 'The wolves started a stampede they could not outrun.' },
  { key: 'crushed', title: 'Crushed in the flight', chain: ['hunt', 'alarm', 'stampede', 'trample'], when: ([, , , t]) => t.sp[0] !== 'wolf', tell: ([, , , t]) => `Wolves put a herd to flight, and it was ${n(t, 0)}, not the quarry, that was crushed.` },
  { key: 'herd-stands', title: 'The herd turns', chain: ['hunt', 'alarm', 'stand', 'gore'], tell: () => 'The great beasts stopped running, turned their horns outward, and drove the wolves off bleeding.' },
  { key: 'horn', title: 'The price of the horn', chain: ['stand', 'gore', 'gored'], tell: () => 'A wolf tried the standing herd and died on a horn.' },
  { key: 'between', title: 'Between two hunters', chain: ['hunt', 'alarm', 'stoop', 'kill'], when: ([, , s]) => s.sp[0] === 'eagle', tell: ([h, , , k]) => `Running from ${n(h, 0)}, ${n(k, 1)} broke into the open, and the eagle was already falling.` },
  { key: 'adopted', title: 'Taken in', chain: ['kill', 'orphan', 'adopt'], tell: ([k]) => `${Cap(n(k, 1))} was killed. Its young one wandered until another mother let it stay.` },
  { key: 'orphan-fate', title: 'The orphan', chain: ['kill', 'orphan', 'hunt', 'kill'], tell: ([k]) => `When ${n(k, 1)} fell, its young was left behind. The hunters found it soon after.` },
  { key: 'eagle-robbed', title: 'Mobbed from the meal', chain: ['kill', 'ravens', 'mob'], when: ([k]) => k.sp[0] === 'eagle', tell: () => 'The ravens ganged up on an eagle and drove it off its own catch.' },
  { key: 'deep-wakes', title: 'Something below stirs', chain: ['seahunt', 'baitball', 'frenzy', 'rise'], tell: () => 'The dolphins churned the water into a boil of fish, and far underneath, something woke and began to rise.' },
  { key: 'deep-takes', title: 'Taken from below', chain: ['baitball', 'frenzy', 'rise', 'kill'], when: ([, , r]) => r.sp[0] === 'serpent', tell: ([, , , k]) => `The feast drew it up. ${Cap(n(k, 1))} was there, and then it was not.` },
  { key: 'deep-scatter', title: 'The pod breaks', chain: ['frenzy', 'rise', 'scatter'], tell: () => 'The feeding stopped at once. Every dolphin fled from what was coming up.' },
  { key: 'plunder', title: 'Plunder from above', chain: ['seahunt', 'baitball', 'stoop', 'kill'], tell: () => 'The dolphins did the work of herding the school. The eagle took the profit.' },
  { key: 'howl-called', title: 'The howl is heard', chain: ['kill', 'howl', 'rival'], tell: () => 'A pack howled over its kill, and across the valley another pack lifted its heads and came.' },
  { key: 'war', title: 'Two packs', chain: ['howl', 'rival', 'clash'], tell: () => 'The howl brought rivals, and the two packs fought over the dead until one broke.' },
  { key: 'bear-driven', title: 'Too many teeth', chain: ['kill', 'steal', 'mobbed'], tell: () => 'A bear took the wolves’ kill. The whole pack came back at it until it gave the meat up.' },
  { key: 'ravens-theft', title: 'Led to the table', chain: ['ravens', 'follow', 'steal'], tell: () => 'The ravens led a bear to a kill, and it shouldered the hunters aside.' },
  { key: 'pink', title: 'The pink cloud', chain: ['hunt', 'flush', 'stoop', 'kill'], tell: ([, , , k]) => `A hunt on the shore threw the flamingos into the air, and the eagle picked ${n(k, 1)} out of the cloud.` },
  { key: 'traveller', title: 'Because you walked there', chain: ['alarm', 'hunt', 'kill'], when: ([a]) => a.sp.includes('human'), tell: ([, , k]) => `You startled them, and ${n(k, 0)} was quick to notice. ${Cap(n(k, 1))} paid for it.` },
  { key: 'gaze-trample', title: 'The panic', chain: ['turned', 'panic', 'stampede', 'trample'], tell: () => 'Every beast turned to face the same empty place, and then ran from it, over one another.' },
  { key: 'relentless', title: 'Twice hunted', chain: ['hunt', 'giveup', 'hunt', 'kill'], tell: ([, , , k]) => `The pack gave up, gathered itself, and came again. The second time ${n(k, 1)} had nothing left.` },
  { key: 'fend-pack', title: 'Hooves in the dark', chain: ['hunt', 'fend', 'giveup'], tell: () => 'The pack closed in, took a kick from your horse, and broke off into the trees.' },
  { key: 'fend-bear', title: 'Stood your ground', chain: ['charge', 'fend', 'giveup'], tell: () => 'A bear charged you, met your horse’s rear-kick, and lumbered back into cover.' },
  { key: 'fend-interrupt', title: 'Too close to fly', chain: ['hunt', 'interrupt', 'fend'], tell: () => 'A predator lunged as you gathered to take wing, and your hooves drove it back.' },
  { key: 'rescue', title: 'Out of the sky', chain: ['hunt', 'alarm', 'rescue'], tell: ([h, , r]) => `You plunged low over ${n(h, 0)}, scattering the chase before ${n(r, 2)} could fall.` },
  { key: 'herded', title: 'Turned the herd', chain: ['call', 'alarm', 'stampede'], when: ([c]) => c.sp.includes('human'), tell: () => 'Your sharp call sent the herd thundering away across the valley.' },
];

export class Sifter {
  constructor(life, { onStory = null } = {}) {
    this.life = life;
    this.found = [];
    this.kinds = new Map();
    this.seen = new Set();
    this.onStory = onStory;
    this.byEnd = new Map();
    for (const s of STORIES) {
      const end = s.chain.at(-1);
      if (!this.byEnd.has(end)) this.byEnd.set(end, []);
      this.byEnd.get(end).push(s);
    }
    life.on((e) => this.consider(e));
  }

  lineage(e) {
    const out = [e];
    let at = e;
    while (at.cause && out.length < 14) {
      at = this.life.eventById.get(at.cause);
      if (!at) break;
      out.push(at);
    }
    return out;
  }

  consider(e) {
    const list = this.byEnd.get(e.type);
    if (!list) return;
    const line = this.lineage(e);
    for (const story of list) {
      const picked = [];
      let want = story.chain.length - 1;
      for (let i = 0; i < line.length && want >= 0; i++) {
        if (line[i].type === story.chain[want]) picked[want--] = line[i];
        else if (i === 0) break;
      }
      if (want >= 0) continue;
      if (picked.filter((x) => x.by !== 'director').length < 3) continue;
      const systems = new Set();
      for (const x of picked) {
        for (const sp of x.sp) systems.add(sp);
        if (x.type === 'lightning' || x.type === 'ignite') systems.add('weather');
        if (x.type === 'turned' || x.type === 'panic') systems.add('unearthly');
      }
      const rivalPacks = story.key === 'war' && picked.some((x) => x.who.length >= 2 && x.who[0] !== x.who[1]);
      if (systems.size < 2 && !rivalPacks) continue;
      if (story.when && !story.when(picked)) continue;
      const key = `${story.key}:${picked[0].id}`;
      if (this.seen.has(key)) continue;
      this.seen.add(key);
      const telling = {
        key: story.key, title: story.title, text: story.tell(picked), t: e.t, x: e.x, z: e.z,
        events: picked.map((x) => x.id), involvesPlayer: picked.some((x) => x.sp.includes('human') || x.sp.includes('bird')),
      };
      this.found.push(telling);
      if (this.found.length > 400) this.found.shift();
      this.kinds.set(story.key, (this.kinds.get(story.key) || 0) + 1);
      this.onStory?.(telling);
    }
  }
}
