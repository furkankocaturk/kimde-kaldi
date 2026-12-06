import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';

const root = new URL('./', import.meta.url);
const files = new Map([
  ['index.html', 'text/html; charset=utf-8'],
  ['styles.css', 'text/css; charset=utf-8'],
  ['app.js', 'text/javascript; charset=utf-8'],
  ['config.js', 'text/javascript; charset=utf-8'],
  ['dates.js', 'text/javascript; charset=utf-8'],
  ['records.js', 'text/javascript; charset=utf-8'],
  ['assets/fonts/newsreader-latin.woff2', 'font/woff2'],
  ['assets/fonts/newsreader-latin-ext.woff2', 'font/woff2']
]);
const port = Number(process.env.PORT ?? 4181);
createServer(async (request, response) => {
  const path = new URL(request.url, 'http://localhost').pathname.slice(1) || 'index.html';
  if (!files.has(path) || request.method !== 'GET') {
    response.writeHead(404).end();
    return;
  }
  try {
    const content = await readFile(new URL(path, root));
    response.writeHead(200, {
      'Content-Type': files.get(path),
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff'
    }).end(content);
  } catch {
    response.writeHead(404).end();
  }
}).listen(port, '127.0.0.1', () => console.log('http://127.0.0.1:' + port));
