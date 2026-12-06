#!/usr/bin/env python3
"""Builds the reference notes of the procedural-3d-world skill from the templates beside this file.

    python3 tools/world-skill/build.py           write .claude/skills/procedural-3d-world/references/
    python3 tools/world-skill/build.py --check   change nothing; fail if the built notes are out of date

In a template, a line of the form `@@ path start-end` inside a code fence is replaced by those
lines of the file, with common leading indentation removed. Edit the template, never the built note.

--check fails when source lines under an excerpt have changed or moved. It cannot tell which: read
each excerpt it names, correct the line range in the template, then rebuild. The notes name the
commit they were cut at; change that too when the excerpts are refreshed.
"""
import pathlib, re, sys

here = pathlib.Path(__file__).resolve().parent
repo = here.parent.parent
notes = here / 'notes'
out = repo / '.claude' / 'skills' / 'procedural-3d-world' / 'references'
check = '--check' in sys.argv[1:]

prov, texts = {}, {}
for t in sorted(notes.glob('*.md')):
    lines = []
    for line in t.read_text().splitlines():
        m = re.fullmatch(r'@@ (\S+) (\d+)-(\d+)', line)
        if not m:
            assert not line.startswith('@@'), f'{t.name}: bad include: {line}'
            lines.append(line)
            continue
        path, a, b = m.group(1), int(m.group(2)), int(m.group(3))
        body = (repo / path).read_text().splitlines()[a - 1:b]
        assert len(body) == b - a + 1, f'{t.name}: {path} has no lines {a}-{b}'
        indent = min(len(l) - len(l.lstrip()) for l in body if l.strip())
        lines += [l[indent:] if l.strip() else '' for l in body]
        prov.setdefault(t.name, []).append(f'{path}:{a}-{b}')
    texts[t.name] = '\n'.join(lines) + '\n'

rows = [f'| `{n}` | ' + ', '.join(f'`{p}`' for p in prov[n]) + ' |' for n in sorted(prov)]
stale = []
for name, text in texts.items():
    text = text.replace('<!-- PROVENANCE -->', '\n'.join(rows))
    target = out / name
    if check:
        if not target.exists() or target.read_text() != text:
            stale.append(name)
    else:
        out.mkdir(parents=True, exist_ok=True)
        target.write_text(text)
if check:
    extra = sorted(p.name for p in out.glob('*.md') if p.name not in texts)
    for name in stale:
        print(f'out of date: {name}')
    for name in extra:
        print(f'no template for: {name}')
    print(f'{len(texts) - len(stale)} of {len(texts)} notes match their templates and the source')
    sys.exit(1 if stale or extra else 0)
print(f'wrote {len(texts)} notes with {sum(len(v) for v in prov.values())} excerpts')
