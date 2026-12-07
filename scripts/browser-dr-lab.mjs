// Browser simulation. All upstream DNS names resolve to loopback or fail.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createServer as tls } from 'node:https';
import { spawn, execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { extname, join, resolve } from 'node:path';
import { performance } from 'node:perf_hooks';

const files = resolve(process.argv[2] || 'dist/frontend-sistema-alertas/browser');
const temp = mkdtempSync(join(tmpdir(), 'ponte-dr-browser-'));
const alternate = 'https://ponte-lab.onrender.com';
const issuer = 'https://auth.pontealerta.site/realms/Integrador2Realm';
const listen = server => new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
let primaryUp = true, backupUp = true, keycloakUp = false, approved = false;
const reads = [];
const makeApp = mirror => createServer((req, res) => {
  const path = new URL(req.url, 'http://localhost').pathname;
  if (path === '/continuity.json') {
    return res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ contingencyOrigin: alternate, publicMirror: mirror }));
  }
  const target = join(files, path);
  const file = existsSync(target) && statSync(target).isFile() ? target : join(files, 'index.html');
  const content = { '.html': 'text/html', '.js': 'application/javascript', '.mjs': 'application/javascript',
    '.json': 'application/json', '.css': 'text/css' };
  res.writeHead(200, { 'Content-Type': content[extname(file)] ?? 'application/octet-stream', 'Cache-Control': 'no-cache' }).end(readFileSync(file));
});
const main = makeApp(false);
const mirror = makeApp(true);
execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1',
  '-subj', '/CN=localhost', '-keyout', join(temp, 'key'), '-out', join(temp, 'cert')], { stdio: 'ignore' });
const upstream = tls({ key: readFileSync(join(temp, 'key')), cert: readFileSync(join(temp, 'cert')) }, (req, res) => {
  const host = req.headers.host.split(':')[0];
  const standby = host === 'ponte-lab.onrender.com';
  const path = new URL(req.url, 'http://localhost').pathname;
  reads.push({ host, path, method: req.method, authenticated: Boolean(req.headers.authorization) });
  const available = standby ? backupUp : primaryUp;
  const data = path === '/health'
    ? { status: available ? 'ok' : 'degraded', database: available ? 'up' : 'down',
      service: standby ? 'contingency' : 'primary', capabilities: { read: available, receive: false },
      snapshotAt: new Date().toISOString(), failbackApproved: approved }
    : host === 'auth.pontealerta.site' ? (keycloakUp ? { issuer } : {})
    : path === '/alerts' ? [{ id: 'lab', title: standby ? 'Boletín alternativo' : 'Boletín principal', severity: 'GREEN' }] : [];
  // Emulate the previous primary health contract, where PostgreSQL failure still returned 200.
  const status = path === '/health' ? 200 : available ? 200 : 503;
  res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store',
    'Access-Control-Allow-Origin': req.headers.origin ?? '*',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization' }).end(JSON.stringify(data));
});
await Promise.all([main, mirror, upstream].map(listen));
const origin = server => 'http://127.0.0.1:' + server.address().port;
const maps = ['api.pontealerta.site', 'ponte-lab.onrender.com', 'auth.pontealerta.site']
  .map(host => `MAP ${host} 127.0.0.1:${upstream.address().port}`).join(', ');
const chrome = spawn(process.env.CHROME_BIN || 'google-chrome', [
  '--headless', '--disable-background-networking', '--disable-extensions', '--no-first-run',
  '--ignore-certificate-errors', `--host-resolver-rules=${maps}, MAP * ~NOTFOUND, EXCLUDE 127.0.0.1`,
  '--remote-debugging-port=0', '--user-data-dir=' + temp, 'about:blank'
], { stdio: 'ignore' });
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
let ws;
try {
  let port;
  for (let attempt = 0; attempt < 80 && !port; attempt++) {
    try { port = readFileSync(join(temp, 'DevToolsActivePort'), 'utf8').split('\n')[0]; }
    catch { await delay(100); }
  }
  const [page] = await (await fetch('http://127.0.0.1:' + port + '/json/list')).json();
  ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((ok, reject) => { ws.onopen = ok; ws.onerror = reject; });
  let seq = 0;
  const pending = new Map();
  ws.onmessage = event => {
    const reply = JSON.parse(event.data);
    const handler = pending.get(reply.id);
    if (handler) {
      pending.delete(reply.id);
      if (reply.error) handler.reject(reply.error);
      else handler.resolve(reply.result);
    }
  };
  const cdp = (method, params = {}) => new Promise((resolve, reject) => {
    pending.set(++seq, { resolve, reject });
    ws.send(JSON.stringify({ id: seq, method, params }));
  });
  const evaluate = async expression => {
    const result = await cdp('Runtime.evaluate', { expression, returnByValue: true });
    return result.result.value;
  };
  const seen = async (expression, max = 55_000) => {
    const began = Date.now();
    do {
      try { if (await evaluate(`Boolean(${expression})`)) return Date.now() - began; } catch {}
      await delay(250);
    } while (Date.now() - began < max);
    throw new Error('Browser condition timed out: ' + expression);
  };
  const pageText = text => `document.body?.innerText.includes(${JSON.stringify(text)})`;
  await cdp('Page.navigate', { url: origin(main) + '/feed' });
  await seen(pageText('Boletín principal'));
  console.log('NORMAL en Chrome');
  primaryUp = false;
  const detection = await seen(pageText('Boletín alternativo'));
  console.log('DEGRADED, failover real con temporizadores del navegador en', detection, 'ms');
  backupUp = false;
  await seen(pageText('Sin acceso a los servidores'), 100_000);
  await seen(pageText('Datos guardados'));
  console.log('OFFLINE, boletín anterior visible desde almacenamiento local');
  backupUp = true;
  primaryUp = true;
  await seen(pageText('Recuperación en curso'));
  assert.equal(await evaluate("!!document.querySelector('.continuity button')"), false);
  keycloakUp = true;
  approved = true;
  await seen("document.querySelector('.continuity button')");
  await evaluate("document.querySelector('.continuity button').click()");
  await seen("!document.querySelector('.continuity') && " + pageText('Boletín principal'));
  console.log('RECOVERING → NORMAL tras aprobación, salud y Keycloak');
  const previousFrontend = origin(main);
  main.closeAllConnections();
  await new Promise(resolve => main.close(resolve));
  await assert.rejects(fetch(previousFrontend + '/feed'));
  primaryUp = false;
  await cdp('Page.navigate', { url: origin(mirror) + '/feed' });
  await seen(pageText('Boletín alternativo'));
  assert.equal(await evaluate("localStorage.getItem('pontealerta_access_token')"), null);
  assert.ok(reads.filter(item => item.host === 'ponte-lab.onrender.com').every(item => item.method === 'GET' && !item.authenticated));
  console.log('Frontend alternativo con el servidor estático principal apagado; origen e identidad aislados');
} finally {
  ws?.close();
  chrome.kill();
  for (const server of [main, mirror, upstream]) server.close();
  await delay(400);
  try { rmSync(temp, { recursive: true, force: true }); } catch {}
}
