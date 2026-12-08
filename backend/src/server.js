import { config } from './config.js';
import { createApp } from './app.js';
import { createDemoService } from './db/seed.js';

if (config.isProduction && !config.databaseUrl) {
  throw new Error('DATABASE_URL is required in production');
}

const service = await createDemoService({ url: config.databaseUrl, dataDir: config.localDataDir });
const app = createApp(service, { corsOrigins: config.corsOrigins });

app.listen(config.port, () => {
  console.log(`API listening on port ${config.port} (database: ${config.databaseUrl ? 'DATABASE_URL' : config.localDataDir})`);
});
