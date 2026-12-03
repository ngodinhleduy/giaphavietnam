// Storage adapter cho pCloud. Chạy được trên Workers và Node (chỉ dùng fetch).
// Token không nằm trong biến môi trường: quản trị viên bấm "Kết nối pCloud" ở trang quản trị,
// pCloud trả mã về /api/admin/storage/pcloud/callback, máy chủ đổi mã lấy token rồi lưu trong bảng settings.
import type { DB } from './db.ts';
import type { Storage } from './storage.ts';

export interface PCloudConfig {
  clientId: string;
  clientSecret: string;
  /** Chỉ dùng khi thử với máy chủ giả lập. Bình thường host lấy từ lúc kết nối (US: api.pcloud.com, EU: eapi.pcloud.com). */
  apiBase?: string;
}

const HOSTS = ['api.pcloud.com', 'eapi.pcloud.com'];
const FOLDER = 'GiaPha-Storage';

export class PCloudError extends Error {}

const setting = async (db: DB, key: string) => (await db.first<{ value: string }>('SELECT value FROM settings WHERE key = ?', [key]))?.value ?? '';
const save = (db: DB, key: string, value: string) => db.run('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)', [key, value]);

/** Địa chỉ trang xin quyền của pCloud. state là chuỗi ngẫu nhiên dùng một lần, kiểm tra lại ở callback. */
export function pcloudAuthorizeUrl(cfg: PCloudConfig, redirectUri: string, state: string): string {
  const q = new URLSearchParams({ client_id: cfg.clientId, response_type: 'code', redirect_uri: redirectUri, state });
  return `https://my.pcloud.com/oauth2/authorize?${q}`;
}

/** Đổi mã lấy token và lưu lại. hostname do pCloud gửi kèm ở callback, cho biết tài khoản nằm ở vùng nào. */
export async function pcloudConnect(cfg: PCloudConfig, db: DB, code: string, hostname?: string): Promise<void> {
  const host = cfg.apiBase ?? `https://${hostname && HOSTS.includes(hostname) ? hostname : HOSTS[0]}`;
  const q = new URLSearchParams({ client_id: cfg.clientId, client_secret: cfg.clientSecret, code });
  const res = await fetch(`${host}/oauth2_token?${q}`);
  const j = (await res.json().catch(() => ({}))) as { result?: number; access_token?: string; error?: string };
  if (!res.ok || j.result !== 0 || !j.access_token) throw new PCloudError(`pCloud từ chối mã kết nối${j.error ? `: ${j.error}` : ''}. Hãy bấm Kết nối lại.`);
  await save(db, 'pcloud_token', j.access_token);
  await save(db, 'pcloud_host', host);
  await db.run("DELETE FROM settings WHERE key = 'pcloud_folder_id'");
}

export const pcloudConnected = async (db: DB) => !!(await setting(db, 'pcloud_token'));

export async function pcloudDisconnect(db: DB): Promise<void> {
  await db.run("DELETE FROM settings WHERE key IN ('pcloud_token', 'pcloud_host', 'pcloud_folder_id')");
}

export function pcloudStorage(cfg: PCloudConfig, db: DB): Storage {
  let auth: { token: string; host: string } | null = null;
  let folderId = '';

  async function session() {
    if (auth) return auth;
    const token = await setting(db, 'pcloud_token');
    if (!token) throw new PCloudError('Chưa kết nối pCloud. Vào Cấu hình website, tab Bảo mật và lưu trữ, bấm Kết nối pCloud.');
    return (auth = { token, host: cfg.apiBase ?? ((await setting(db, 'pcloud_host')) || `https://${HOSTS[0]}`) });
  }

  /** Gọi một hàm API. pCloud luôn trả HTTP 200, lỗi nằm ở trường result. */
  async function call<T>(method: string, params: Record<string, string | number>, init?: RequestInit): Promise<T> {
    const s = await session();
    const q = new URLSearchParams(Object.entries(params).map(([k, v]) => [k, String(v)]));
    const res = await fetch(`${s.host}/${method}?${q}`, { ...init, headers: { ...(init?.headers as Record<string, string> | undefined), authorization: `Bearer ${s.token}` } });
    const j = (await res.json().catch(() => null)) as ({ result: number; error?: string } & T) | null;
    if (!j) throw new PCloudError(`pCloud trả lời không hợp lệ (mã ${res.status}).`);
    if (j.result === 1000 || j.result === 2000 || j.result === 2094) {
      auth = null;
      throw new PCloudError('pCloud không còn nhận quyền truy cập cũ. Hãy bấm Kết nối pCloud lại.');
    }
    if (j.result === 2008) throw new PCloudError('pCloud đã hết dung lượng.');
    if (j.result !== 0) throw new PCloudError(`pCloud báo lỗi ${j.result}${j.error ? `: ${j.error}` : ''}`);
    return j;
  }

  async function folder(): Promise<string> {
    if (folderId) return folderId;
    const saved = await setting(db, 'pcloud_folder_id');
    if (saved) return (folderId = saved);
    const j = await call<{ metadata: { folderid: number } }>('createfolderifnotexists', { folderid: 0, name: FOLDER });
    folderId = String(j.metadata.folderid);
    await save(db, 'pcloud_folder_id', folderId);
    return folderId;
  }

  return {
    kind: 'pcloud',
    async put(name, mime, data) {
      const form = new FormData();
      form.append('file', new Blob([data as BlobPart], { type: mime }), name);
      // renameifexists: hai ảnh trùng tên không ghi đè lên nhau. nopartial: không giữ file tải dở.
      const j = await call<{ metadata: { fileid: number }[] }>('uploadfile', { folderid: await folder(), filename: name, nopartial: 1, renameifexists: 1 }, { method: 'POST', body: form });
      const id = j.metadata?.[0]?.fileid;
      if (!id) throw new PCloudError('pCloud nhận file nhưng không trả về mã file.');
      return String(id);
    },
    async get(id) {
      let link: { hosts: string[]; path: string };
      try {
        link = await call<{ hosts: string[]; path: string }>('getfilelink', { fileid: id, skipfilename: 1 });
      } catch (e) {
        if (e instanceof PCloudError && /lỗi 2009/.test(e.message)) return null;
        throw e;
      }
      // Link gắn với địa chỉ IP đã xin. Thử lần lượt các máy chủ pCloud đưa ra.
      let last = '';
      for (const h of link.hosts ?? []) {
        const res = await fetch(`${h.includes('://') ? h : `https://${h}`}${link.path}`);
        if (res.ok && res.body) return { body: res.body };
        last = `${res.status} ${(await res.text().catch(() => '')).slice(0, 120)}`;
      }
      throw new PCloudError(`Không tải được file từ pCloud (${last || 'không có máy chủ'}).`);
    },
    async remove(id) {
      await call('deletefile', { fileid: id }).catch(() => {});
    },
    async check() {
      const u = await call<{ email: string; quota: number; usedquota: number }>('userinfo', {});
      const gb = (n: number) => (n / 1024 ** 3).toFixed(1);
      await folder();
      return `pCloud OK (${u.email}), đã dùng ${gb(u.usedquota)} / ${gb(u.quota)} GB.`;
    },
  };
}
