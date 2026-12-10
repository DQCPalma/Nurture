import webpush from 'npm:web-push@3.6.7';
import { postPush } from '../functions/_shared/pushTransport.mjs';

function equal(actual: unknown, expected: unknown) {
  if (actual !== expected) throw new Error(`Expected ${expected}, received ${actual}`);
}

Deno.test('Both production Edge entrypoints serve HTTP with Deno', async () => {
  const serve = Deno.serve;
  const servers: Deno.HttpServer<Deno.NetAddr>[] = [];
  // Bind the production handlers to ephemeral loopback ports for the test.
  Deno.serve = ((handler: Deno.ServeHandler<Deno.NetAddr>) => {
    const server = serve({ hostname: '127.0.0.1', port: 0, onListen() {} }, handler);
    servers.push(server);
    return server;
  }) as typeof Deno.serve;
  try {
    await import('../functions/send-push/index.ts');
    await import('../functions/delete-account/index.ts');
    const [push, deletion] = servers.map((server) => `http://127.0.0.1:${server.addr.port}`);
    const unauthorized = await fetch(push, { method: 'POST' });
    equal(unauthorized.status, 401);
    await unauthorized.body?.cancel();
    const preflight = await fetch(deletion, { method: 'OPTIONS' });
    equal(preflight.status, 200);
    await preflight.body?.cancel();
  } finally {
    Deno.serve = serve;
    await Promise.all(servers.map((server) => server.shutdown()));
  }
});

Deno.test('Deno encrypts and signs a synthetic push and refuses redirects', async () => {
  const vapid = webpush.generateVAPIDKeys();
  const syntheticRecipient = webpush.generateVAPIDKeys();
  const endpoint = 'https://fcm.googleapis.com/fcm/send/synthetic';
  const details = webpush.generateRequestDetails({
    endpoint,
    keys: { p256dh: syntheticRecipient.publicKey, auth: 'c3ludGhldGljLXVzZXIxMA' },
  }, '{"kind":"family_update"}', {
    vapidDetails: { subject: 'mailto:synthetic@example.test', ...vapid },
    TTL: 30,
  });
  equal(await postPush(endpoint, details, (url, init) => {
    equal(url, endpoint);
    if (!init) throw new Error('Missing request options');
    equal(init.redirect, 'error');
    equal(new Headers(init.headers).get('Content-Encoding'), 'aes128gcm');
    if (!init.body || !new Headers(init.headers).has('Authorization')) throw new Error('Unsigned or empty request');
    return Promise.resolve(new Response(null, { status: 201 }));
  }), 201);
});
