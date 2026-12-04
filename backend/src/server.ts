import { createAppServer } from './app.ts';
import { loadEnv } from './config/env.ts';
import { createRepository } from './repositories/index.ts';

const env = loadEnv();
const repo = createRepository(env);
const server = createAppServer(env, repo);

server.listen(env.port, '0.0.0.0', () => {
  console.log(`SnapNPay Backend listening on http://0.0.0.0:${env.port} (driver=${repo.driverName}, env=${env.environment})`);
});
