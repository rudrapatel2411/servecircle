import { env } from './config/env.js';
import { createHttpServer } from './app.js';
import { startMatchingScheduler, stopMatchingScheduler } from './services/matchingService.js';
import { closeRealtimeServer } from './services/realtime.js';
import { prewarmCatalogCaches } from './routes/catalogRoutes.js';
import { getCommercialConfig, getMatchingConfig } from './services/configService.js';
import { getCatalogMaps } from './lib/catalogLookup.js';

const { server } = createHttpServer();

server.listen(env.port, () => {
  console.log(`ServeCircle API + Socket.IO listening on http://localhost:${env.port}`);
  startMatchingScheduler(8000);
  // Pre-warm read caches non-blockingly so first exhibition request is instant
  void Promise.all([
    prewarmCatalogCaches(),
    getCatalogMaps(),
    getCommercialConfig(),
    getMatchingConfig(),
  ]).catch(() => {});
});

function shutdown() {
  stopMatchingScheduler();
  closeRealtimeServer();
  server.close(() => {
    process.exit(0);
  });
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
