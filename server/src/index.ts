import { env } from './config/env.js';
import { createHttpServer } from './app.js';
import { startMatchingScheduler, stopMatchingScheduler } from './services/matchingService.js';
import { closeRealtimeServer } from './services/realtime.js';
import { prewarmCatalogCaches } from './routes/catalogRoutes.js';
import { getCommercialConfig, getMatchingConfig } from './services/configService.js';
import { getCatalogMaps } from './lib/catalogLookup.js';

const { server } = createHttpServer();

server.on('error', (err: NodeJS.ErrnoException) => {
  if (err.code === 'EADDRINUSE') {
    console.error(
      `[SERVER] Port ${env.port} is already in use by another running server process. Stop the other terminal/process first, then re-run npm run dev.`
    );
    process.exit(1);
  }
  console.error('[SERVER] Fatal HTTP server error:', err);
  process.exit(1);
});

server.listen(env.port, () => {
  console.log(`ServeCircle API + Socket.IO listening on http://localhost:${env.port}`);
  startMatchingScheduler(4000);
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
