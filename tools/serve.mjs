// Static file server for local play. No dependencies, no caching.
//   node tools/serve.mjs [--port 4377]
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { join, normalize, extname, dirname, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.css': 'text/css', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json',
  '.ogg': 'audio/ogg',
};

export function startServer({ port = 0, host = '127.0.0.1', root = ROOT, quiet = false } = {}) {
  const server = createServer(async (req, res) => {
    try {
      const path = decodeURIComponent(new URL(req.url ?? '/', 'http://x').pathname);
      let file = normalize(join(root, path));
      if (file !== root && !file.startsWith(root + sep)) return void res.writeHead(403).end('forbidden');
      if ((await stat(file).catch(() => null))?.isDirectory()) file = join(file, 'index.html');
      const body = await readFile(file);
      res.writeHead(200, { 'content-type': TYPES[extname(file).toLowerCase()] ?? 'application/octet-stream', 'cache-control': 'no-store' });
      res.end(body);
    } catch {
      res.writeHead(404, { 'content-type': 'text/plain' }).end('not found');
    }
  });
  return new Promise((resolve, reject) => {
    let next = port;
    server.on('error', (e) => {
      if (e.code === 'EADDRINUSE' && port && next < port + 20) server.listen(++next, host);
      else reject(e);
    });
    server.once('listening', () => {
      const url = `http://${host}:${server.address().port}/`;
      if (!quiet) console.log(`Fernweh is at ${url}`);
      resolve({ url, close: () => new Promise((r) => server.close(() => r())) });
    });
    server.listen(next, host);
  });
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const i = process.argv.indexOf('--port');
  startServer({ port: i > 0 ? Number(process.argv[i + 1]) : Number(process.env.PORT) || 4377 });
}
