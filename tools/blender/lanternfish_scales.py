"""Bake the lanternfish flank with Adobe's Substance 3D Integration Tools.

Use the same engine and IE filter as dolphin_film_bake.py. Pass --engine, --filter
and --out. Copy lanternfish-scales.png to assets after reviewing the two fields.
U runs from peduncle to nose and V runs from belly to dorsal ridge.
"""
import argparse
import math
from pathlib import Path
from random import Random

from PIL import Image
from dolphin_film_bake import SIZE, bake


def smooth(a, b, x):
    t = min(1.0, max(0.0, (x-a)/(b-a)))
    return t*t*(3.0-2.0*t)


def flank_maps(folder):
    rng = Random(59)
    # Rows overlap aft like scales. Their axes follow the turn of the flank.
    rows = [[rng.uniform(-1, 1) for _ in range(38)] for _ in range(18)]
    coverage, roughness = bytearray(SIZE*SIZE), bytearray(SIZE*SIZE)
    for y in range(SIZE):
        v = 1 - (y+.5)/SIZE
        for x in range(SIZE):
            u = (x+.5)/SIZE
            band = smooth(.09,.26,u)*(1-smooth(.73,.90,u))*smooth(.08,.24,v)*(1-smooth(.72,.94,v))
            row = 14*v + .59*math.sin(4.3*u-.9) - 1.3*(u-.55)**2
            j = math.floor(row)
            col = 31*u + .5*(j % 2) + .16*math.sin(2.1*row)
            i = math.floor(col)
            tone = rows[j+1][i+1]
            height = row-j-.5
            rim = smooth(.045,.23, abs((col-i) - (.28+.95*height*height)))
            flank = math.exp(-((v-.49+.055*math.sin(5*u))/.265)**2)
            granular = rng.uniform(-.034,.034)
            plate = band*flank*(.31+.49*rim+.13*tone) + granular
            gloss = .46 - .27*plate + band*(.06*(1-rim)-.025*tone) + .42*granular
            index = y*SIZE+x
            coverage[index] = round(255*min(1,max(0,.045+plate)))
            roughness[index] = round(255*min(1,max(0,gloss)))
    paths = []
    for name, data in [('coverage',coverage),('roughness',roughness)]:
        path = folder/(name+'.png')
        Image.frombytes('L',(SIZE,SIZE),bytes(data)).save(path)
        paths.append(path)
    return paths


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--engine', type=Path, required=True)
    parser.add_argument('--filter', type=Path, required=True)
    parser.add_argument('--out', type=Path, required=True)
    args = parser.parse_args()
    bake(args.engine.resolve(),args.filter.resolve(),args.out.resolve(),flank_maps,'lanternfish-scales.png')
