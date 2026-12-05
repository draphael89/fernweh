"""Bake the two dolphin film masks with Adobe Substance 3D Integration Tools 3.1.0.

Use Python 3 and Pillow. Pass the extracted Adobe Mac Integration Tools executable
and the unmodified IE processing archive (MIT). No add-on installation is needed.

https://www.adobe.com/go/substance3d-integrationtools-mac-latest
https://github.com/igor-elovikov/sd-ie-lib/tree/7b8df1bd8fa160e49ef6d4c77e1ad924a1b92270
The published filter lives at lib/ie_processing.sbsar; its editable Designer
source is source/ie_processing/ie_processing.sbs. This script authors the masks
in anatomical rest coordinates. Adobe's engine runs that existing denoise graph.

python3 tools/blender/dolphin_film_bake.py --engine /path/substance_remote_engine \
    --filter /path/ie_processing.sbsar --out /path/study
"""
import argparse
import http.server
import json
import math
import os
from pathlib import Path
import queue
import random
import socket
import subprocess
import tempfile
import threading
import time

from PIL import Image, ImageChops, ImageStat

# Operation and endpoint names from Adobe's Blender 3.1 integration.
SYSTEM = 'Lwnd-CHcT-uJlw-YSw3'
SUBSTANCE = 'm7ef-7gYN-zTGu-4D3w'
SIZE = 1024


def patch(length, side, at, span, height, width):
    return math.exp(-((length - at) / span)**2 - ((side - height) / width)**2)


def author_masks(folder):
    """Rest coordinates run rostrum to tail, and ventral seam to dorsal ridge."""
    coverage, roughness = bytearray(SIZE * SIZE), bytearray(SIZE * SIZE)
    rng = random.Random(913)
    for row in range(SIZE):
        side = 1 - (row + 0.5) / SIZE
        for col in range(SIZE):
            length = -2.45 + 5.1 * (col + 0.5) / SIZE
            melon = patch(length, side, -1.6, .49, .79, .26)
            shoulder = patch(length, side, -.72, .72, .64, .24)
            back = patch(length, side, .4, 1.32, .79, .31)
            throat = patch(length, side, -1.2, .74, .28, .17)
            # Irregular wet bands wrap the shoulder; the chin carries a thinner film.
            ripple = math.sin(82 * length + 13 * side + 3 * math.sin(17 * side + 1.4 * length))
            film = min(1, .11 + .63*melon + .71*shoulder + .44*back + .12*throat)
            detail = .023*ripple + .068*(rng.random() - .5)
            index = row * SIZE + col
            coverage[index] = round(255 * min(1, max(0, .065 + .66*film + .82*detail)))
            roughness[index] = round(255 * min(1, max(0, .267 - .14*film + .36*detail)))
    paths = []
    for name, data in [('coverage', coverage), ('roughness', roughness)]:
        path = folder / (name + '.png')
        Image.frombytes('L', (SIZE, SIZE), bytes(data)).save(path)
        paths.append(path)
    return paths


def send(port, endpoint, operation, data):
    message = dict(type=1, operation=operation, endpoint=endpoint, data=data, timer=time.time())
    with socket.create_connection(('127.0.0.1', port), timeout=15) as connection:
        connection.sendall(json.dumps(message).encode())
        received = bytearray()
        while packet := connection.recv(65536):
            received.extend(packet)
            try:
                result = json.loads(received)
                break
            except json.JSONDecodeError:
                pass
        else:
            raise ConnectionError('The Adobe engine closed before acknowledging its request')
    if result['code'] != 0:
        raise RuntimeError(result['message'])
    return result['data']


def bake(engine, archive, output, masks=author_masks, atlas_name='dolphin-film.png'):
    output.mkdir(exist_ok=True, parents=True)
    completed = queue.Queue()
    class Callback(http.server.BaseHTTPRequestHandler):
        def do_POST(self):
            result = json.loads(self.rfile.read(int(self.headers['Content-Length'])))
            self.send_response(200)
            self.end_headers()
            if result.get('operation') == 25:
                completed.put(result['data'])
        def log_message(self, *_):
            pass

    with tempfile.TemporaryDirectory(dir=output) as tmp, http.server.HTTPServer(('127.0.0.1', 0), Callback) as server:
        folder = Path(tmp)
        source = masks(folder)
        threading.Thread(target=server.serve_forever, daemon=True).start()
        with socket.socket() as sock:
            sock.bind(('127.0.0.1', 0))
            port = sock.getsockname()[1]
        args = [str(engine), f'-p={port}', '-e=sse2', '-c=2', '-mb=512']
        process = subprocess.Popen(args, cwd=engine.parent, stdout=subprocess.DEVNULL)
        try:
            client = dict(pid=os.getpid(), host='127.0.0.1', port=server.server_port, key='BLD', name='Blender')
            deadline = time.monotonic() + 20
            while True:
                try:
                    send(port, SYSTEM, 10, {'app': client})
                    break
                except ConnectionRefusedError:
                    if process.poll() is not None or time.monotonic() > deadline:
                        raise RuntimeError('The Substance engine did not start')
                    time.sleep(.15)
            archive_data = send(port, SUBSTANCE, 20, {'app': client, 'substance': {
                'name': 'Dolphin film', 'file': str(archive), '$outputsize': [10, 10], 'normal_format': 1}})
            graph = next(g for g in archive_data['graphs'] if g['label'] == 'IE|Denoise')
            inputs = {i['identifier']: i for i in graph['inputs']}
            request = {'app': client, 'substance': {'uuid': archive_data['uuid'], 'graph_idx': graph['index']}}
            for field in source:
                # Preserve the boundary of the cheek patch while averaging local film breakup.
                for name, value in [('input', str(field)), ('sigma', 2.2), ('kSigma', 2.0), ('threshold', .15)]:
                    item = inputs[name]
                    settings = {k: item[k] for k in ('id', 'type', 'identifier')}
                    send(port, SUBSTANCE, 24, {**request, 'input': {**settings, 'value': value}})
                send(port, SUBSTANCE, 25, {**request, 'render': {'path': str(folder), 'outputs': [
                    {'identifier': 'output', 'enabled': True, 'format': 'BMP', 'bitdepth': '8'}]}})
                done = completed.get(timeout=100)
                with Image.open(done['outputs'][0]['path']) as result:
                    baked = result.convert('L')
                    low, high = baked.getextrema()
                    if baked.size != (SIZE, SIZE) or low == high:
                        raise ValueError('Expected a spatially varying full-resolution native bake')
                    with Image.open(field) as authored:
                        delta = ImageChops.difference(authored, baked)
                        if not delta.getbbox():
                            raise ValueError('The filter returned the unprocessed input')
                        rms = ImageStat.Stat(delta).rms[0]
                    print(f'{field.stem}: native range {low}–{high}/255, input-to-output RMS {rms:.2f}/255')
                    baked.save(output / field.name)
            pack_runtime_atlas(output, atlas_name)
        finally:
            process.terminate()
            process.wait(timeout=10)
            server.shutdown()


def pack_runtime_atlas(folder, atlas_name):
    """Pack the linear coverage and roughness fields; both flanks share the atlas."""
    fields = []
    for name in ('coverage', 'roughness'):
        with Image.open(folder / (name + '.png')) as image:
            fields.append(image.convert('L').resize((256, 96), Image.Resampling.BOX))
    Image.merge('RGB', (*fields, Image.new('L', fields[0].size))).save(folder / atlas_name)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--engine', type=Path, required=True)
    parser.add_argument('--filter', type=Path, required=True)
    parser.add_argument('--out', type=Path, required=True)
    args = parser.parse_args()
    bake(args.engine.resolve(), args.filter.resolve(), args.out.resolve())
