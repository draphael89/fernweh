"""Render and check the portable dolphin portrait in a native Hydra Storm process.

Requires usdrecord, usdtree and Pillow. Fixed cameras, pose and lights come
from the package. Anonymous comparisons are made with stronger session layers.
Run: python3 tools/usd-portrait-check.py "Dolphin portrait.usdz" ./portraits
"""
import argparse
from pathlib import Path
import subprocess
import tempfile

from PIL import Image, ImageChops, ImageStat


CAMERAS = {"portrait": ("PortraitCamera", 1300), "shoulder": ("ShoulderCamera", 1000),
           "tail": ("TailCamera", 1000)}
MATERIALS = ("AuthoredSkin", "MappedSkin", "Cornea")
MAPS = ("FilmCoverage", "FilmRoughness")
CONTEXTS = {"MaterialX/OpenPBR": "_Mtlx", "USD Preview Surface": ""}


def run(command, cwd=None):
    result = subprocess.run(command, cwd=cwd, capture_output=True, text=True, check=False)
    log = result.stdout + result.stderr
    if result.returncode:
        raise RuntimeError(log or f"{command[0]} failed")
    return log


def session(choice, fallback=False, overrides=None):
    """The test can change texture values without changing the bound material."""
    lines = ['#usda 1.0', 'over "Portrait" (', f'    variants = {{ string wetFilm = "{choice}" }}', ') {']
    if fallback or overrides:
        lines.append('    over "Looks" {')
        for material in MATERIALS:
            lines.append(f'        over "{material}" {{')
            if fallback:
                lines.append('            token outputs:mtlx:surface.connect = None')
            if material == "MappedSkin":
                for node, texture in (overrides or {}).items():
                    lines.extend([f'            over "{node}" {{',
                                  f'                asset inputs:file = @{texture}@',
                                  '            }'])
            lines.append('        }')
        lines.append('    }')
    lines.append('}')
    return '\n'.join(lines) + '\n'


def render(stage, scratch, camera, width, image, source):
    layer = scratch / "selection.usda"
    layer.write_text(source, encoding="utf-8")
    # Some delegates report success after attempting a stage's RenderProduct.
    # Require this particular exposure, even when an earlier PNG already exists.
    recording = scratch / "storm-frame.png"
    recording.unlink(missing_ok=True)
    log = run(["usdrecord", "--renderer", "Storm", "--disableCameraLight", "--camera", camera,
               "--imageWidth", str(width), "--color", "sRGB", "--sessionLayer", str(layer),
               str(stage), str(recording)], cwd=scratch)
    for line in log.splitlines():
        if "coding error" in line.lower() or "cannot open image" in line.lower():
            raise RuntimeError(log)
    if not recording.exists():
        raise RuntimeError(f"Storm did not write {image}\n{log}")
    recording.replace(image)
    return [line for line in log.splitlines() if "warning" in line.lower()]


def image_delta(first, second):
    with Image.open(first) as authored, Image.open(second) as mapped:
        if authored.size != mapped.size:
            raise ValueError("The exposures have different image dimensions")
        first_alpha = authored.convert("RGBA").getchannel("A")
        next_alpha = mapped.convert("RGBA").getchannel("A")
        if ImageChops.difference(first_alpha, next_alpha).getextrema()[1] > 2:
            raise ValueError("Changing the surface changed its silhouette or opacity")
        covered = first_alpha.point(lambda a: 255 if a > 127 else 0)
        visible = covered.histogram()[255]
        if not visible:
            raise ValueError("Storm produced an empty frame")
        rgb = authored.convert("RGB")
        if max(ImageStat.Stat(rgb, covered).stddev) < 2:
            raise ValueError("The covered portion of the frame has no shaded detail")
        difference = ImageChops.difference(rgb, mapped.convert("RGB"))
        r, g, b = difference.split()
        largest = ImageChops.lighter(ImageChops.lighter(r, g), b)
        changed = sum(largest.histogram(mask=covered)[2:])
        return authored.size, visible, changed, sum(ImageStat.Stat(difference, covered).mean) / 3


def check_textures(stage, scratch):
    # Override grayscale image assets on one graph at a time, keeping the real
    # mesh, UVs, maps on the other graph, primvars, lights and camera untouched.
    colors = []
    for value in [0, 255]:
        path = scratch / f"scalar-{value}.png"
        Image.new("RGB", (32, 32), (value,) * 3).save(path)
        colors.append(path)

    def response(nodes, fallback=False):
        pictures = [scratch / "black.png", scratch / "white.png"]
        for picture, color in zip(pictures, colors):
            data = {node: color for node in nodes}
            render(stage, scratch, "/Portrait/ShoulderCamera", 400, picture,
                   session("mapped", fallback, data))
        return image_delta(*pictures)[3]

    for fallback in [False, True]:
        label = "Universal-only fallback" if fallback else "Native selection"
        changes = {name: response([node + suffix for node in MAPS], fallback)
                   for name, suffix in CONTEXTS.items()}
        active = [name for name, difference in changes.items() if difference > 0.05]
        print(f"{label}: black/white covered RGB responses {changes}")
        if len(active) != 1:
            raise ValueError(f"Could not isolate one rendered material graph: {changes}")
        context = active[0]
        if fallback and context != "USD Preview Surface":
            raise ValueError("Disconnecting the MaterialX surfaces did not select the universal graph")
        for node in MAPS:
            difference = response([node + CONTEXTS[context]], fallback)
            print(f"  {context}, {node}: {difference:.3f}/255")
            if difference <= 0.05:
                raise ValueError(f"The active {context} graph ignored {node}")


def main():
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("stage", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--width", type=int, help="override the authored camera widths")
    parser.add_argument("--camera", action="append", choices=CAMERAS,
                        help="repeat to select views (default: portrait and shoulder)")
    args = parser.parse_args()
    if args.width is not None and args.width < 16:
        parser.error("--width must be at least 16 pixels")
    stage, output = args.stage.resolve(strict=True), args.output.resolve()
    output.mkdir(parents=True, exist_ok=True)
    print(run(["usdrecord", "--version"]).strip())
    warnings = set()
    with tempfile.TemporaryDirectory(dir=output) as folder:
        scratch = Path(folder)
        for view in args.camera or ["portrait", "shoulder"]:
            camera, native_width = CAMERAS[view]
            camera_path = "/Portrait/" + camera
            tree = run(["usdtree", "--flatten", "--mask", camera_path, str(stage)])
            if f"{camera} [def Camera]" not in tree:
                raise ValueError(f"Missing authored camera {camera_path}")
            images = []
            for choice in ["authored", "mapped"]:
                image = output / f"{view}-{choice}.png"
                warnings.update(render(stage, scratch, camera_path, args.width or native_width,
                                       image, session(choice)))
                images.append(image)
            (w, h), visible, changed, mean = image_delta(*images)
            if changed < max(8, visible // 10000):
                raise ValueError("Storm did not resolve a wet-film change in this frame")
            print(f"{view} {w}×{h}: {visible:,} covered pixels, {changed:,} changed by at least 2/255, "
                  f"mean RGB difference {mean:.3f}/255")
        check_textures(stage, scratch)
    for warning in sorted(warnings):
        print(warning)


if __name__ == "__main__":
    main()
