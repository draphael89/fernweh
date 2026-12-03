// Turns Suno stem exports into the pieces the game plays (assets/music/).
//
//   node tools/music.mjs <stems-dir>
//
// <stems-dir> holds one folder per piece (fjord, steppe, green, sand, aurora), each with
// the unzipped "<Title> (<Stem>).mp3" files. Needs ffmpeg with libopus.
//
// Each piece becomes up to three layers that the game can balance on their own:
//   bed    the ground it stands on (pads, bass, drones)
//   lead   whoever is singing the tune
//   pulse  drums and percussion, which arrive when you run
// cut into 30 s Opus pieces that overlap by a quarter second, so only a little is ever
// decoded at once and every layer stays sample-locked.
import { execFileSync, spawnSync } from 'node:child_process';
import { readdirSync, mkdirSync, rmSync, writeFileSync, mkdtempSync, statSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';

const OUT = join(dirname(fileURLToPath(import.meta.url)), '..', 'assets', 'music');
const RATE = 48000;
const CHUNK = 30;
const OVERLAP = 0.25;
// Every piece is brought to the same loudness, with room left above it.
const LUFS = -20;

// Stem names are Suno's guesses at instruments; the desert's "Vocals" is its lead reed.
const PIECES = {
  fjord: { bed: ['Strings', 'Synth', 'Bass'], lead: ['Keyboard', 'Woodwinds'] },
  steppe: { bed: ['Bass', 'Synth', 'Strings'], lead: ['Guitar', 'Woodwinds', 'Keyboard'], pulse: ['Percussion', 'Drums'] },
  green: { bed: ['Synth', 'Bass', 'FX', 'Backing Vocals'], lead: ['Keyboard', 'Woodwinds', 'Guitar', 'Vocals'], pulse: ['Percussion', 'Drums'] },
  sand: { bed: ['Synth', 'Bass', 'Strings', 'FX'], lead: ['Vocals', 'Woodwinds', 'Keyboard', 'Guitar', 'Brass'], pulse: ['Percussion', 'Drums'] },
  aurora: { bed: ['Synth', 'Strings', 'Bass', 'FX'], lead: ['Keyboard', 'Guitar', 'Woodwinds', 'Backing Vocals'], pulse: ['Percussion', 'Drums'] },
};
const BITRATE = { bed: '80k', lead: '96k', pulse: '80k' };

const src = process.argv[2];
if (!src) {
  console.error('usage: node tools/music.mjs <stems-dir>');
  process.exit(1);
}

const ffmpeg = (args) => execFileSync('ffmpeg', ['-v', 'error', '-y', ...args]);

function mix(inputs, out, filter = '') {
  const graph = `amix=inputs=${inputs.length}:normalize=0${filter}`;
  ffmpeg([...inputs.flatMap((f) => ['-i', f]), '-filter_complex', graph, '-ar', String(RATE), '-ac', '2', '-c:a', 'pcm_f32le', out]);
}

function loudness(file) {
  const { stderr } = spawnSync('ffmpeg', ['-hide_banner', '-nostats', '-i', file, '-af', 'ebur128', '-f', 'null', '-'], { encoding: 'utf8' });
  return Number(/I:\s+(-?[\d.]+) LUFS/.exec(stderr.slice(stderr.lastIndexOf('Summary:')))[1]);
}

const samples = (file) => Number(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=duration_ts', '-of', 'csv=p=0', file]).toString().trim());

const work = mkdtempSync(join(tmpdir(), 'fernweh-music-'));
const manifest = { chunk: CHUNK, overlap: OVERLAP, pieces: {} };
let bytes = 0;
try {
  rmSync(OUT, { recursive: true, force: true });
  for (const [id, layers] of Object.entries(PIECES)) {
    const dir = join(src, id);
    const files = readdirSync(dir).filter((f) => f.endsWith('.mp3'));
    const stem = (name) => {
      const hit = files.find((f) => f.endsWith(`(${name}).mp3`));
      if (!hit) throw new Error(`${id}: no "${name}" stem in ${dir}`);
      return join(dir, hit);
    };
    const used = Object.values(layers).flat();
    const spare = files.filter((f) => !used.some((n) => f.endsWith(`(${n}).mp3`)));
    if (spare.length) throw new Error(`${id}: stems not placed in any layer: ${spare.join(', ')}`);

    const all = join(work, `${id}.wav`);
    mix(used.map(stem), all);
    const gain = LUFS - loudness(all);
    const total = samples(all);
    const chunks = Math.ceil((total / RATE - OVERLAP) / CHUNK);
    mkdirSync(join(OUT, id), { recursive: true });
    for (const [layer, names] of Object.entries(layers)) {
      const whole = join(work, `${id}-${layer}.wav`);
      mix(names.map(stem), whole, `,volume=${gain.toFixed(2)}dB`);
      for (let i = 0; i < chunks; i++) {
        const from = i * CHUNK * RATE;
        const to = Math.min(total, from + (CHUNK + OVERLAP) * RATE);
        const out = join(OUT, id, `${layer}-${i}.ogg`);
        // -map_metadata -1: the stems carry the maker's account name and song ids, which stay out of the game.
        ffmpeg(['-i', whole, '-af', `atrim=start_sample=${from}:end_sample=${to},asetpts=PTS-STARTPTS`, '-map_metadata', '-1', '-c:a', 'libopus', '-b:a', BITRATE[layer], out]);
        bytes += statSync(out).size;
      }
    }
    manifest.pieces[id] = { seconds: +(total / RATE).toFixed(4), chunks, layers: Object.keys(layers) };
    console.log(`${id}: ${(total / RATE).toFixed(1)} s, ${Object.keys(layers).join(' + ')}, ${chunks} pieces, ${gain.toFixed(1)} dB`);
  }
  writeFileSync(join(OUT, 'manifest.json'), `${JSON.stringify(manifest, null, 1)}\n`);
  console.log(`${(bytes / 1e6).toFixed(1)} MB in ${OUT}`);
} finally {
  rmSync(work, { recursive: true, force: true });
}
