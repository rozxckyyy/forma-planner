// Retire the worker already installed by previous versions of Forma.
self.addEventListener('install', event => event.waitUntil(self.skipWaiting()));

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    try {
      const keys = await caches.keys();
      await Promise.all(keys
        .filter(key => key.startsWith('forma-next-') || /^forma-v\d+$/.test(key))
        .map(key => caches.delete(key)));
    } finally {
      await self.registration.unregister();
    }
  })());
});
