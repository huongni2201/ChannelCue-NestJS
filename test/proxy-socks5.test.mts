import assert from 'node:assert/strict';
import http from 'node:http';
import net from 'node:net';
import { test } from 'node:test';
import { requestViaProxy } from '../dist/backend/modules/social/platforms/proxy.js';

/** SOCKS5 server tối thiểu: chỉ hỗ trợ CONNECT theo tên miền, bắt buộc user/pass khi `creds` có giá trị. */
function socksServer(creds: { user: string; pass: string } | null, seen: { host: string; port: number }[]) {
  return net.createServer((client) => {
    let stage: 'greet' | 'auth' | 'request' | 'piped' = 'greet';
    client.on('error', () => client.destroy());
    client.on('data', (b) => {
      if (stage === 'greet') {
        const wanted = creds ? 0x02 : 0x00;
        if (!b.subarray(2, 2 + b[1]).includes(wanted)) return void client.end(Buffer.from([5, 0xff]));
        client.write(Buffer.from([5, wanted]));
        stage = creds ? 'auth' : 'request';
      } else if (stage === 'auth') {
        const ulen = b[1];
        const user = b.subarray(2, 2 + ulen).toString();
        const pass = b.subarray(3 + ulen, 3 + ulen + b[2 + ulen]).toString();
        const ok = user === creds!.user && pass === creds!.pass;
        client.write(Buffer.from([1, ok ? 0 : 1]));
        if (ok) stage = 'request'; else client.end();
      } else if (stage === 'request') {
        assert.equal(b[3], 3, 'client must send the hostname, not a resolved address');
        const host = b.subarray(5, 5 + b[4]).toString();
        const port = b.readUInt16BE(5 + b[4]);
        seen.push({ host, port });
        const upstream = net.connect({ host: '127.0.0.1', port }, () => {
          client.write(Buffer.from([5, 0, 0, 1, 0, 0, 0, 0, 0, 0]));
          stage = 'piped';
          client.pipe(upstream);
          upstream.pipe(client);
        });
        upstream.on('error', () => client.end(Buffer.from([5, 5, 0, 1, 0, 0, 0, 0, 0, 0])));
      }
    });
  });
}

const listen = (server: net.Server | http.Server) =>
  new Promise<number>((resolve) => server.listen(0, '127.0.0.1', () => resolve((server.address() as net.AddressInfo).port)));

test('requestViaProxy tunnels an http request through a socks5 proxy', async (t) => {
  const target = http.createServer((req, res) => {
    res.setHeader('content-type', 'text/plain');
    res.end(`${req.method} ${req.url} host=${req.headers.host}`);
  });
  const seen: { host: string; port: number }[] = [];
  const proxy = socksServer(null, seen);
  const [targetPort, proxyPort] = [await listen(target), await listen(proxy)];
  t.after(() => { target.close(); proxy.close(); });

  const resp = await requestViaProxy(`socks5://127.0.0.1:${proxyPort}`, { url: `http://localtarget.test:${targetPort}/a?b=1`, timeoutMs: 5000 }).catch((e) => e);
  // localtarget.test does not resolve here, but the fake proxy dials 127.0.0.1 itself, as a remote-resolving proxy would.
  assert.ok(!(resp instanceof Error), String(resp));
  assert.equal(resp.status, 200);
  assert.equal(resp.bodyBuffer.toString(), `GET /a?b=1 host=localtarget.test:${targetPort}`);
  assert.deepEqual(seen, [{ host: 'localtarget.test', port: targetPort }]);
});

test('socks5 proxy with username and password', async (t) => {
  const target = http.createServer((_req, res) => res.end('ok'));
  const proxy = socksServer({ user: 'u s', pass: 'p@ss' }, []);
  const [targetPort, proxyPort] = [await listen(target), await listen(proxy)];
  t.after(() => { target.close(); proxy.close(); });
  const url = `http://127.0.0.1:${targetPort}/`;

  const good = await requestViaProxy(`socks5h://u%20s:p%40ss@127.0.0.1:${proxyPort}`, { url, timeoutMs: 5000 });
  assert.equal(good.bodyBuffer.toString(), 'ok');

  await assert.rejects(
    requestViaProxy(`socks5://u%20s:wrong@127.0.0.1:${proxyPort}`, { url, timeoutMs: 5000 }),
    /wrong username or password/,
  );
  await assert.rejects(
    requestViaProxy(`socks5://127.0.0.1:${proxyPort}`, { url, timeoutMs: 5000 }),
    /rejected the authentication methods/,
  );
});

test('socks5 reports a failed CONNECT', async (t) => {
  const proxy = socksServer(null, []);
  const proxyPort = await listen(proxy);
  t.after(() => proxy.close());
  await assert.rejects(
    requestViaProxy(`socks5://127.0.0.1:${proxyPort}`, { url: 'http://127.0.0.1:1/', timeoutMs: 5000 }),
    /socks5 connect failed: reply code 5/,
  );
});
