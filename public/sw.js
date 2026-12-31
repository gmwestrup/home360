/* Household data and authentication responses always go to the server. */
self.addEventListener('fetch', event => {
  if (event.request.mode !== 'navigate' || new URL(event.request.url).origin !== self.location.origin) return;
  event.respondWith(fetch(event.request).catch(() => new Response(
    '<!doctype html><meta name="viewport" content="width=device-width"><title>Home360 offline</title><main><h1>Home360 is offline</h1><p>Reconnect to your Home360 server, then reload this page.</p></main>',
    { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8' } },
  )));
});

