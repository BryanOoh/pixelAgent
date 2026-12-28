import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer, request, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { ViteDevServer } from 'vite';
import { PIXELAGENT_APPLY_PATH, pixelagentVitePlugin } from './vite-plugin.js';

type Middleware = (req: IncomingMessage, res: ServerResponse, next: () => void) => void;

const SOURCE = '<div style={{ color: "red" }} />\n';

let projectRoot: string;
let outsideFile: string;
let middleware: Middleware;
let httpServer: Server;
let host: string;

function payload(sourceFile: string) {
  return JSON.stringify({
    payload: {
      elementSelector: 'div',
      sourceFile,
      lineNumber: 1,
      targetScope: 'this-instance',
      state: 'normal',
      viewport: 'desktop',
      stylingSystem: 'inline',
      changes: [{ property: 'color', oldValue: 'red', newValue: 'blue' }],
    },
  });
}

function post(headers: Record<string, string>, body = payload('App.tsx')) {
  return new Promise<{ status: number; json: any }>((resolvePromise, reject) => {
    const [hostname, port] = host.split(':');
    const req = request({ hostname, port, path: PIXELAGENT_APPLY_PATH, method: 'POST', headers }, (res) => {
      let raw = '';
      res.on('data', (chunk) => (raw += chunk));
      res.on('end', () => resolvePromise({ status: res.statusCode!, json: JSON.parse(raw) }));
    });
    req.on('error', reject);
    req.end(body);
  });
}

beforeAll(async () => {
  const dir = await mkdtemp(join(tmpdir(), 'pa-apply-'));
  projectRoot = join(dir, 'project');
  outsideFile = join(dir, 'outside.tsx');
  await writeFile(outsideFile, SOURCE);
  await mkdir(projectRoot);
  await writeFile(join(projectRoot, 'App.tsx'), SOURCE);

  const plugin = pixelagentVitePlugin();
  (plugin.configureServer as (server: ViteDevServer) => void)({
    config: { root: projectRoot, server: { allowedHosts: ['dev.example.test'] } },
    middlewares: { use: (fn: Middleware) => (middleware = fn) },
    moduleGraph: { getModuleById: () => undefined },
  } as unknown as ViteDevServer);

  httpServer = createServer((req, res) => middleware(req, res, () => res.end()));
  await new Promise<void>((done) => httpServer.listen(0, '127.0.0.1', done));
  host = `127.0.0.1:${(httpServer.address() as AddressInfo).port}`;
});

afterAll(async () => {
  httpServer.close();
  await rm(join(projectRoot, '..'), { recursive: true, force: true });
});

describe('/__pixelagent/apply request checks', () => {
  it('rejects a POST from another origin', async () => {
    const res = await post({ 'Content-Type': 'application/json', Origin: 'https://evil.example' });
    expect(res.status).toBe(403);
    expect(res.json.error).toMatchObject({ code: 'FORBIDDEN', retryable: false });
  });

  it('rejects a Host the dev server does not serve', async () => {
    const res = await post({ 'Content-Type': 'application/json', Host: 'rebind.evil.example:5173' });
    expect(res.status).toBe(403);
  });

  it('rejects a body that is not application/json', async () => {
    const res = await post({ 'Content-Type': 'text/plain', Origin: `http://${host}` });
    expect(res.status).toBe(415);
    expect(res.json.error.code).toBe('UNSUPPORTED_MEDIA_TYPE');
  });

  it('rejects a request that does not come from this computer', () => {
    let body = '';
    const res = { statusCode: 0, setHeader() {}, end: (chunk: string) => (body = chunk) };
    middleware(
      {
        url: PIXELAGENT_APPLY_PATH,
        method: 'POST',
        headers: { host: 'localhost:5173', 'content-type': 'application/json' },
        socket: { remoteAddress: '192.168.0.7' },
      } as unknown as IncomingMessage,
      res as unknown as ServerResponse,
      () => {}
    );
    expect(res.statusCode).toBe(403);
    expect(JSON.parse(body).error.code).toBe('FORBIDDEN');
  });

  it('reads the host of an HTTP/2 request, which has :authority and no Host', () => {
    const res = { statusCode: 0, setHeader() {}, end() {} };
    middleware(
      {
        url: PIXELAGENT_APPLY_PATH,
        method: 'HEAD',
        headers: { ':authority': 'localhost:5173' },
        socket: { remoteAddress: '::1' },
      } as unknown as IncomingMessage,
      res as unknown as ServerResponse,
      () => {}
    );
    expect(res.statusCode).toBe(204);
  });

  it('rejects a source path outside the project', async () => {
    const res = await post({ 'Content-Type': 'application/json', Origin: `http://${host}` }, payload('../outside.tsx'));
    expect(res.status).toBe(500);
    expect(await readFile(outsideFile, 'utf-8')).toBe(SOURCE);
  });

  it('applies a same-origin JSON POST, also on a host in server.allowedHosts', async () => {
    expect(await readFile(join(projectRoot, 'App.tsx'), 'utf-8')).toBe(SOURCE);

    const res = await post({
      'Content-Type': 'application/json',
      Host: 'dev.example.test:5173',
      Origin: 'http://dev.example.test:5173',
    });
    expect(res.status).toBe(200);
    expect(res.json.success).toBe(true);
    expect(await readFile(join(projectRoot, 'App.tsx'), 'utf-8')).toContain('blue');
  });
});
