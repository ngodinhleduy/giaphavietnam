// Entry cho Node (Docker trên VPS hoặc NAS).
import { serve } from '@hono/node-server';
import { serveStatic } from '@hono/node-server/serve-static';
import { Hono } from 'hono';
import { readFileSync, existsSync } from 'node:fs';
import { join, dirname, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp } from './app.ts';
import { openNodeDb } from './db-node.ts';
import { googleDriveStorage, noStorage, type Storage } from './storage.ts';
import { localStorage } from './storage-local.ts';
import { pcloudStorage } from './storage-pcloud.ts';
import { SITE_HEADERS } from '../shared/headers.ts';

const root = join(dirname(fileURLToPath(import.meta.url)), '../..');
const env = process.env;

const secret = env.JWT_SECRET ?? (env.NODE_ENV === 'production' ? '' : 'dev-secret-dev-secret-dev-secret-0000');
if (secret.length < 32) {
  console.error('Thiếu JWT_SECRET (tối thiểu 32 ký tự).');
  process.exit(1);
}

const db = openNodeDb(env.DB_FILE ?? join(root, 'data/giapha.db'), join(root, 'migrations'));

// Mọi storage đã cấu hình đều dùng được để đọc; STORAGE quyết định nơi ghi file mới.
const readers: Record<string, Storage> = {
  local: localStorage(env.STORAGE_DIR ?? join(root, 'data/uploads')),
};
if (env.GDRIVE_REFRESH_TOKEN)
  readers.gdrive = googleDriveStorage(
    {
      clientId: env.GDRIVE_CLIENT_ID ?? '',
      clientSecret: env.GDRIVE_CLIENT_SECRET ?? '',
      refreshToken: env.GDRIVE_REFRESH_TOKEN,
      folderId: env.GDRIVE_FOLDER_ID,
    },
    db,
  );
const pcloud = env.PCLOUD_CLIENT_ID && env.PCLOUD_CLIENT_SECRET
  ? { clientId: env.PCLOUD_CLIENT_ID, clientSecret: env.PCLOUD_CLIENT_SECRET, apiBase: env.PCLOUD_API_BASE }
  : undefined;
if (pcloud) readers.pcloud = pcloudStorage(pcloud, db);
const kind = env.STORAGE ?? (readers.gdrive ? 'gdrive' : 'local');
const storage: Storage = readers[kind] ?? noStorage();
console.log(`[storage] ghi vào: ${storage.kind}; đọc được: ${Object.keys(readers).join(', ')}`);

const api = createApp(() => ({ db, storage, secret, readers, pcloud }));
const app = new Hono();
app.route('/', api);

const dist = join(root, 'dist');
if (existsSync(dist)) {
  // Header bảo mật cho trang HTML và file tĩnh (API tự gắn header của nó)
  app.use('*', async (c, next) => {
    await next();
    if (c.req.path.startsWith('/api/')) return;
    for (const [k, v] of Object.entries(SITE_HEADERS)) {
      // HSTS chỉ có nghĩa khi chạy qua https; đặt trên http nội bộ là thừa
      if (k === 'Strict-Transport-Security' && new URL(c.req.url).protocol !== 'https:') continue;
      c.res.headers.set(k, v);
    }
  });
  const rel = relative(process.cwd(), dist) || '.';
  app.use('/assets/*', serveStatic({ root: rel }));
  app.use('*', serveStatic({ root: rel }));
  // SPA fallback. Đọc lại mỗi lần để không bị lệch sau khi build lại.
  app.get('*', (c) => c.html(readFileSync(join(dist, 'index.html'), 'utf8')));
}

const port = Number(env.PORT ?? 8787);
serve({ fetch: app.fetch, port }, () => console.log(`[giapha] http://localhost:${port}`));
