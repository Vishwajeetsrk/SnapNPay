import { createAppServer } from '../src/app.ts';
import { loadEnv } from '../src/config/env.ts';
import { createRepository } from '../src/repositories/index.ts';

async function main() {
  const env = loadEnv();
  const repo = createRepository(env);
  const server = createAppServer(env, repo);
  await new Promise<void>((resolve) => server.listen(0, resolve));
  const addr = server.address() as { port: number };
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  try {
    const h = await fetch(`${baseUrl}/health`);
    const healthJson = await h.json();
    console.log('Health:', healthJson);

    const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'alice@example.org' }),
    });
    const loginJson = (await loginRes.json()) as { token: string };
    const bootRes = await fetch(`${baseUrl}/api/bootstrap`, {
      headers: { Authorization: `Bearer ${loginJson.token}` },
    });
    const bootJson = (await bootRes.json()) as { ok: boolean; lists: unknown[] };
    console.log('Bootstrap ok:', bootJson.ok, 'lists count:', bootJson.lists?.length);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
