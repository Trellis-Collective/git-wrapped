// Local server. Run with: npm start
import http from 'node:http';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { respond } from './github.js';

const PORT = process.env.PORT || 3026;

try {
  process.env.GITHUB_TOKEN ||= execFileSync('gh', ['auth', 'token'], { encoding: 'utf8' }).trim();
} catch {
  console.error('No GitHub access. Run "gh auth login", or set GITHUB_TOKEN.');
  process.exit(1);
}

http.createServer(async (req, res) => {
  const { pathname } = new URL(req.url, 'http://localhost');
  if (pathname === '/') return res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(readFileSync(new URL('public/index.html', import.meta.url)));
  const reply = await respond(pathname);
  res.writeHead(reply.status, Object.fromEntries(reply.headers)).end(Buffer.from(await reply.arrayBuffer()));
}).listen(PORT, '127.0.0.1', () => console.log(`Rate my GitHub: http://localhost:${PORT}`));
