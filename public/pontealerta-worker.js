// Register before Angular so only public resources can reach its cache handler.
self.addEventListener('fetch', (event) => {
  const request = event.request;
  const url = new URL(request.url);
  const isRead = request.method === 'GET' || request.method === 'HEAD';
  const isPublicSource = url.origin === self.location.origin ||
    url.origin === 'https://fonts.googleapis.com' ||
    url.origin === 'https://fonts.gstatic.com';
  const isPrivatePath = /^\/(?:api|auth|users)(?:\/|$)/.test(url.pathname);

  if (!isRead || !isPublicSource || isPrivatePath || request.headers.has('Authorization')) {
    event.stopImmediatePropagation();
  }
});

importScripts('./ngsw-worker.js');
