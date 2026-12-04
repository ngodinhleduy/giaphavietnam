import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  AtSign, BookOpenText, Check, CircleUser, Eye, HardDrive, Image as ImageIcon, KeyRound, Landmark, LayoutTemplate, Lock, MapPin, MessageSquareText,
  Palette, Plus, RefreshCw, RotateCcw, Save, ShieldCheck, SlidersHorizontal, Sparkles, Trash2, Users,
} from 'lucide-react';
import { api, useApi } from '../lib/api.ts';
import { TEMPLATES, parsePeople, templateOf, type ContactPerson, type TemplateId } from '../../shared/site.ts';
import { Badge, Button, ErrorState, Field, Input, Loading, PageHeader, PasswordInput, Skeleton, StrengthMeter, Switch, Textarea, buttonClass, cx, generatePassword, useToast } from '../components/ui.tsx';
import { defaultPrivacy } from '../../shared/privacy.ts';
import { cleanMapInput, mapEmbedUrl } from '../../shared/map.ts';
import { MapView } from '../components/MapEmbed.tsx';
import { ImageUpload, useMe } from './AdminLayout.tsx';
import { Section } from './Members.tsx';

const RichEditor = lazy(() => import('../components/RichEditor.tsx'));

// Mọi khóa do trang này lưu. Một nút Lưu chung cho cả sáu tab, giống cách người dùng nghĩ: "lưu cấu hình".
const KEYS = ['site_name', 'site_tagline', 'intro', 'foreword', 'banner_file_id', 'intro_image_file_id', 'logo_file_id', 'favicon_file_id',
  'address', 'map_embed', 'contact', 'contact_intro', 'contact_email', 'contact_phone', 'contact_zalo', 'contact_facebook', 'contact_youtube', 'contact_tiktok', 'contact_form',
  'template', 'tree_lines', 'privacy', 'protect_living'];
const TABS = [
  { id: 'general', label: 'Thông tin', icon: Landmark },
  { id: 'images', label: 'Logo và biểu tượng', icon: ImageIcon },
  { id: 'contact', label: 'Liên hệ và bản đồ', icon: MapPin },
  { id: 'template', label: 'Giao diện', icon: Palette },
  { id: 'display', label: 'Hiển thị', icon: SlidersHorizontal },
  { id: 'privacy', label: 'Chính sách bảo mật', icon: ShieldCheck },
  { id: 'security', label: 'Bảo mật và lưu trữ', icon: Lock },
] as const;
type TabId = (typeof TABS)[number]['id'];
export function SettingsAdmin() {
  const { data, error, loading, reload } = useApi<any>('/admin/settings');
  const [f, setF] = useState<any>({});
  const [people, setPeople] = useState<ContactPerson[]>([]);
  const [busy, setBusy] = useState(false);
  const [privacyKey, setPrivacyKey] = useState(0); // đổi key để trình soạn thảo nạp lại nội dung vừa chép vào
  const [params, setParams] = useSearchParams();
  const toast = useToast();
  useEffect(() => { if (data) { setF(data); setPeople(parsePeople(data.contact_people)); } }, [data]);
  // Bản đồ xem trước chỉ đổi khi rời ô nhập, để không tải lại iframe theo từng ký tự
  const [mapPreview, setMapPreview] = useState('');
  useEffect(() => { if (data) setMapPreview(data.map_embed ?? ''); }, [data]);

  const tab: TabId = TABS.some((t) => t.id === params.get('tab')) ? (params.get('tab') as TabId) : 'general';
  // Trên màn hẹp thanh tab cuộn ngang: đưa tab đang mở vào giữa
  useEffect(() => { document.getElementById(`tab-${tab}`)?.scrollIntoView({ inline: 'center', block: 'nearest' }); }, [tab, data]);
  const dirty = !!data && (KEYS.some((k) => String(f[k] ?? '') !== String(data[k] ?? ''))
    || JSON.stringify(parsePeople(people)) !== JSON.stringify(parsePeople(data.contact_people)));
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  if (loading && !data) return <Loading />;
  if (error || !data) return <ErrorState error={error ?? 'Lỗi'} onRetry={reload} />;

  const bind = (k: string) => ({ value: f[k] ?? '', onChange: (e: any) => setF({ ...f, [k]: e.target.value }) });
  const file = (k: string) => ({ value: f[k] ? Number(f[k]) : null, onChange: (v: number | null) => setF({ ...f, [k]: v ?? '' }) });
  const save = async (body?: any) => {
    setBusy(true);
    try {
      await api.put('/admin/settings', body ?? { ...Object.fromEntries(KEYS.map((k) => [k, f[k] ?? ''])), map_embed: cleanMapInput(f.map_embed ?? ''), contact_people: people });
      toast('Đã lưu cấu hình.');
      reload();
    } catch (e: any) {
      toast(e.message, 'error');
    } finally {
      setBusy(false);
    }
  };
  const setP = (i: number, p: Partial<ContactPerson>) => setPeople((l) => l.map((x, k) => (k === i ? { ...x, ...p } : x)));
  const formOn = f.contact_form !== '0';
  const privacyText = String(f.privacy ?? '').replace(/<[^>]*>/g, '').trim();
  const current = templateOf(data.template);
  const chosen = templateOf(f.template);
  const lines = ['curve', 'straight'].includes(f.tree_lines) ? f.tree_lines : 'ortho';

  return (
    <div className="mx-auto w-full max-w-[80rem] pb-24">
      <PageHeader title="Cấu hình website" subtitle="Tên, hình ảnh, liên hệ và cách trình bày của trang xem." />
      <div role="tablist" aria-label="Nhóm cấu hình" className="flex gap-1 mb-6 border-b border-line overflow-x-auto [scrollbar-width:none]">
        {TABS.map((t) => (
          <button key={t.id} role="tab" type="button" id={`tab-${t.id}`} aria-selected={tab === t.id} aria-controls="settings-panel"
            onClick={() => setParams(t.id === 'general' ? {} : { tab: t.id }, { replace: true })}
            className={cx('relative shrink-0 h-11 px-3 inline-flex items-center gap-2 text-[15px] font-medium whitespace-nowrap cursor-pointer transition-colors rounded-t-md',
              tab === t.id ? 'text-ink after:absolute after:inset-x-2 after:-bottom-px after:h-0.5 after:rounded-full after:bg-accent' : 'text-ink-2 hover:text-ink hover:bg-sunken')}>
            <t.icon aria-hidden className="size-[18px]" strokeWidth={1.75} />{t.label}
          </button>
        ))}
      </div>

      <div id="settings-panel" role="tabpanel" aria-labelledby={`tab-${tab}`}>
        {tab === 'general' && (
          <div className="grid gap-6">
            <Section title="Thông tin gia phả" icon={<Landmark />}>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Tên trang" htmlFor="sn" hint="Hiện ở đầu trang và trên tab trình duyệt."><Input id="sn" {...bind('site_name')} /></Field>
                <Field label="Khẩu hiệu" htmlFor="st" hint="Dòng chữ nghiêng phía trên tên trang."><Input id="st" {...bind('site_tagline')} /></Field>
                <Field label="Lời giới thiệu ngắn" htmlFor="in" className="sm:col-span-2" hint="Một hai câu, hiện ngay dưới tên trang ở trang chủ."><Textarea id="in" rows={3} {...bind('intro')} /></Field>
              </div>
            </Section>
            <Section title="Lời nói đầu" icon={<BookOpenText />} hint="Bài giới thiệu về dòng họ, hiện thành một khối riêng ở trang chủ. Để trống thì khối này ẩn.">
              <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_16rem]">
                <Suspense fallback={<div className="h-64 rounded-lg border border-line-strong bg-surface animate-pulse" />}>
                  <RichEditor value={f.foreword ?? ''} onChange={(v) => setF((x: any) => ({ ...x, foreword: v }))} minHeight={260} placeholder="Viết lời nói đầu..." />
                </Suspense>
                <div>
                  <p className="text-sm font-medium mb-2">Ảnh đi kèm lời nói đầu</p>
                  <ImageUpload {...file('intro_image_file_id')} label="Ảnh" />
                  <p className="mt-2 text-sm text-ink-2">Ví dụ ảnh nhà thờ họ hoặc ảnh họp họ.</p>
                </div>
              </div>
            </Section>
          </div>
        )}

        {tab === 'privacy' && (
          <Section title="Chính sách bảo mật" icon={<ShieldCheck />}
            hint={<>Hiện ở trang <a href="/chinh-sach-bao-mat" target="_blank" rel="noreferrer" className="underline underline-offset-4 text-ink hover:text-accent">/chinh-sach-bao-mat</a>, có liên kết ở chân mọi trang. Để trống thì trang dùng bản mặc định.</>}>
            <div className="mt-1 mb-3 flex flex-wrap items-center gap-2">
              <Badge tone={privacyText ? 'accent' : 'neutral'}>{privacyText ? 'Đang dùng bản riêng' : 'Đang dùng bản mặc định'}</Badge>
              <Button size="sm" icon={<RotateCcw aria-hidden />} onClick={() => { setF((x: any) => ({ ...x, privacy: defaultPrivacy(f.site_name || 'gia phả', f.contact_phone || f.contact_email || '') })); setPrivacyKey((k) => k + 1); }}>
                {privacyText ? 'Thay bằng bản mặc định' : 'Chép bản mặc định vào để sửa'}
              </Button>
              {privacyText && <Button size="sm" variant="ghost" icon={<Trash2 aria-hidden />} onClick={() => { setF((x: any) => ({ ...x, privacy: '' })); setPrivacyKey((k) => k + 1); }}>Xóa bản riêng</Button>}
            </div>
            <Suspense fallback={<div className="h-80 rounded-lg border border-line-strong bg-surface animate-pulse" />}>
              <RichEditor key={privacyKey} value={f.privacy ?? ''} onChange={(v) => setF((x: any) => ({ ...x, privacy: v }))} minHeight={360} placeholder="Viết chính sách bảo mật, hoặc chép bản mặc định vào để sửa..." />
            </Suspense>
          </Section>
        )}

        {tab === 'images' && (
          <Section title="Logo và biểu tượng" icon={<ImageIcon />}>
            <div className="grid gap-8 sm:grid-cols-3">
              <div>
                <p className="text-sm font-medium mb-2">Logo</p>
                <ImageUpload {...file('logo_file_id')} label="Logo" round />
                <p className="mt-2 text-sm text-ink-2">Ảnh vuông. Chưa có thì hiện chữ cái đầu của tên họ.</p>
              </div>
              <div>
                <p className="text-sm font-medium mb-2">Favicon</p>
                <ImageUpload {...file('favicon_file_id')} label="Favicon" />
                <p className="mt-2 text-sm text-ink-2">Biểu tượng trên tab trình duyệt. Ảnh vuông, nét đơn giản.</p>
              </div>
              <div>
                <p className="text-sm font-medium mb-2">Ảnh nền trang chủ</p>
                <ImageUpload {...file('banner_file_id')} label="Ảnh nền" />
                <p className="mt-2 text-sm text-ink-2">Thay cho họa tiết của mẫu trang. Mẫu Tối giản không dùng.</p>
              </div>
            </div>
          </Section>
        )}

        {tab === 'contact' && (
          <div className="grid gap-6 xl:grid-cols-2 items-start">
            <Section title="Nhà thờ họ và bản đồ" icon={<MapPin />}>
              <div className="grid gap-4">
                <Field label="Địa chỉ" htmlFor="ad"><Input id="ad" {...bind('address')} /></Field>
                <Field label="Bản đồ" htmlFor="me" hint="Gõ địa chỉ, dán đường dẫn Google Maps, hoặc dán mã từ Chia sẻ, Nhúng bản đồ, Sao chép HTML.">
                  <Textarea id="me" rows={2} className="font-mono text-sm" {...bind('map_embed')} onBlur={() => setMapPreview(f.map_embed ?? '')} />
                </Field>
                {mapEmbedUrl(mapPreview, f.address)
                  ? <MapView value={mapPreview} address={f.address} title="Xem trước bản đồ" height="h-56" />
                  : <p className="text-sm text-ink-2">Chưa có bản đồ. Bản xem trước hiện khi bạn rời ô nhập.</p>}
              </div>
            </Section>
            <Section title="Kênh liên hệ" icon={<AtSign />}>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Số điện thoại" htmlFor="c-phone" optional><Input id="c-phone" inputMode="tel" {...bind('contact_phone')} /></Field>
                <Field label="Email" htmlFor="c-email" optional><Input id="c-email" type="email" inputMode="email" {...bind('contact_email')} /></Field>
                <Field label="Nhóm Zalo" htmlFor="c-zalo" optional hint="Link bắt đầu bằng https://"><Input id="c-zalo" inputMode="url" placeholder="https://zalo.me/g/..." {...bind('contact_zalo')} /></Field>
                <Field label="Facebook" htmlFor="c-fb" optional><Input id="c-fb" inputMode="url" placeholder="https://facebook.com/..." {...bind('contact_facebook')} /></Field>
                <Field label="YouTube" htmlFor="c-yt" optional><Input id="c-yt" inputMode="url" placeholder="https://youtube.com/@..." {...bind('contact_youtube')} /></Field>
                <Field label="TikTok" htmlFor="c-tt" optional hint="Các mạng xã hội đã điền sẽ hiện ở chân trang và trang Liên hệ."><Input id="c-tt" inputMode="url" placeholder="https://tiktok.com/@..." {...bind('contact_tiktok')} /></Field>
                <Field label="Ghi chú ở chân trang" htmlFor="ct" optional className="sm:col-span-2"><Textarea id="ct" rows={2} {...bind('contact')} /></Field>
              </div>
            </Section>
            <Section title="Người liên hệ" icon={<Users />} hint="Tối đa 8 người. Số điện thoại hiện công khai, chỉ ghi khi người đó đồng ý.">
              <ul className="space-y-3">
                {people.map((p, i) => (
                  <li key={i} className="grid gap-2 grid-cols-[1fr_auto] sm:grid-cols-[1.2fr_1fr_9.5rem_auto] items-center">
                    <Input aria-label={`Họ tên người liên hệ ${i + 1}`} placeholder="Họ tên" value={p.name} maxLength={80} onChange={(e) => setP(i, { name: e.target.value })} className="max-sm:col-span-2" />
                    <Input aria-label={`Vai trò của người liên hệ ${i + 1}`} placeholder="Vai trò" value={p.role} maxLength={80} onChange={(e) => setP(i, { role: e.target.value })} className="max-sm:col-span-2" />
                    <Input aria-label={`Điện thoại của người liên hệ ${i + 1}`} placeholder="Điện thoại" inputMode="tel" value={p.phone} maxLength={30} onChange={(e) => setP(i, { phone: e.target.value })} />
                    <Button variant="ghost" className="hover:text-danger px-2.5" icon={<Trash2 aria-hidden />} aria-label={`Gỡ ${p.name || `người liên hệ ${i + 1}`}`} onClick={() => setPeople((l) => l.filter((_, k) => k !== i))} />
                  </li>
                ))}
              </ul>
              {people.length < 8 && <Button className={people.length ? 'mt-3' : ''} icon={<Plus aria-hidden />} onClick={() => setPeople((l) => [...l, { name: '', role: '', phone: '' }])}>Thêm người</Button>}
            </Section>
            <Section title="Trang Liên hệ" icon={<MessageSquareText />}>
              <div className="grid gap-4">
                <Switch label="Nhận lời nhắn qua form" checked={formOn} onChange={(v) => setF({ ...f, contact_form: v ? '1' : '0' })}
                  description={formOn ? 'Người xem gửi được lời nhắn. Thư vào mục Hòm thư.' : 'Ẩn form. Trang chỉ còn thông tin liên hệ.'} />
                <Field label="Lời dẫn đầu trang" htmlFor="c-intro" optional hint="Để trống thì dùng câu mặc định."><Textarea id="c-intro" rows={3} maxLength={400} {...bind('contact_intro')} /></Field>
                <a href="/lien-he" target="_blank" rel="noreferrer" className={buttonClass('secondary', 'md', 'self-start')}><Eye aria-hidden />Xem trang Liên hệ</a>
              </div>
            </Section>
          </div>
        )}

        {tab === 'template' && (
          <Section title="Mẫu trang" icon={<LayoutTemplate />} hint="Nội dung giữ nguyên. Mỗi mẫu đổi bảng màu, độ bo góc và phần đầu trang chủ của cả trang xem.">
            <div role="radiogroup" aria-label="Mẫu trang" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              {TEMPLATES.map((t) => {
                const on = chosen === t.id;
                return (
                  <div key={t.id} className={cx('rounded-xl border bg-surface overflow-hidden transition-[border-color,box-shadow]', on ? 'border-accent ring-2 ring-accent' : 'border-line hover:border-line-strong hover:shadow-md')}>
                    <button type="button" role="radio" aria-checked={on} onClick={() => setF({ ...f, template: t.id })} className="block w-full text-left cursor-pointer">
                      <TemplateThumb id={t.id} />
                      <span className="block px-4 pt-3 pb-1">
                        <span className="flex items-center gap-2 font-semibold text-ink">
                          <span className={cx('size-[18px] shrink-0 rounded-full border-2 inline-flex items-center justify-center', on ? 'border-accent bg-accent text-white' : 'border-line-strong')}>{on && <Check aria-hidden className="size-3" strokeWidth={3} />}</span>
                          {t.name}
                          {current === t.id && <Badge tone="success">Đang dùng</Badge>}
                        </span>
                        <span className="mt-1.5 block text-sm text-ink-2 leading-snug">{t.desc}</span>
                      </span>
                    </button>
                    <a href={`/?mau=${t.id}`} target="_blank" rel="noreferrer" className="mx-4 mb-3 mt-1 inline-flex items-center gap-1.5 min-h-9 text-sm font-medium text-ink-2 hover:text-ink">
                      <Eye aria-hidden className="size-4" />Xem thử<span className="sr-only"> mẫu {t.name} (mở tab mới)</span>
                    </a>
                  </div>
                );
              })}
            </div>
          </Section>
        )}

        {tab === 'display' && (
          <Section title="Đường nối trên phả đồ" icon={<SlidersHorizontal />} hint="Cách vẽ đường từ cha mẹ xuống con, áp dụng cho cả trang xem và trang quản trị.">
            <div role="radiogroup" aria-label="Đường nối trên phả đồ" className="grid gap-4 sm:grid-cols-3 max-w-3xl">
              {([['ortho', 'Góc vuông', 'Đi xuống, rẽ ngang, rồi xuống từng con.'], ['curve', 'Đường cong', 'Cong mềm từ cha mẹ tới từng con.'], ['straight', 'Đường thẳng', 'Chéo thẳng từ cha mẹ tới từng con.']] as const).map(([id, name, desc]) => {
                const on = lines === id;
                const d = (x: number) => (id === 'ortho' ? `M60,26V44H${x}V62` : id === 'curve' ? `M60,26C60,50 ${x},38 ${x},62` : `M60,26L${x},62`);
                return (
                  <button key={id} type="button" role="radio" aria-checked={on} onClick={() => setF({ ...f, tree_lines: id })}
                    className={cx('rounded-xl border bg-surface p-3 text-left cursor-pointer transition-[border-color,box-shadow]', on ? 'border-accent ring-2 ring-accent' : 'border-line hover:border-line-strong hover:shadow-md')}>
                    <svg viewBox="0 0 120 84" aria-hidden className="w-full rounded-lg bg-sunken">
                      <g fill="none" stroke="#8f8e8a" strokeWidth="1.5">{[22, 60, 98].map((x) => <path key={x} d={d(x)} />)}</g>
                      <g fill="#fff" stroke="#37352f" strokeWidth="1.5">
                        <rect x="46" y="10" width="28" height="16" rx="3" />
                        {[22, 60, 98].map((x) => <rect key={x} x={x - 14} y="62" width="28" height="14" rx="3" />)}
                      </g>
                    </svg>
                    <span className="mt-3 flex items-center gap-2 font-semibold text-ink">
                      <span className={cx('size-[18px] shrink-0 rounded-full border-2 inline-flex items-center justify-center', on ? 'border-accent bg-accent text-white' : 'border-line-strong')}>{on && <Check aria-hidden className="size-3" strokeWidth={3} />}</span>
                      {name}
                    </span>
                    <span className="mt-1 block text-sm text-ink-2">{desc}</span>
                  </button>
                );
              })}
            </div>
          </Section>
        )}

        {tab === 'security' && (
          <div className="grid gap-6 xl:grid-cols-2 items-start">
            <PasscodeSection hasPasscode={data.has_passcode} onSave={save} />
            <Section title="Thông tin người còn sống" icon={<ShieldCheck />}
              hint="Áp dụng cho người xem trang. Người quản lý đăng nhập vẫn thấy đầy đủ.">
              <Switch label="Che thông tin riêng của người còn sống" checked={data.protect_living !== '0'}
                onChange={(v) => save({ protect_living: v ? '1' : '0' })}
                description="Người còn sống chỉ hiện năm sinh. Ngày sinh đầy đủ, quê quán và nghề nghiệp được ẩn trên phả đồ, hồ sơ và file tải về." />
              {!data.has_passcode && (
                <p className="mt-4 flex gap-2 rounded-lg bg-warning-soft px-3 py-2.5 text-sm text-warning">
                  <Lock aria-hidden className="size-4 shrink-0 mt-0.5" />
                  <span>Phả đồ đang để công khai: ai có đường dẫn cũng xem được tên, năm sinh và ảnh của mọi người. Đặt mã xem để chỉ người trong họ xem được.</span>
                </p>
              )}
            </Section>
            <StorageSection />
          </div>
        )}
      </div>

      {tab !== 'security' && (
        <div className="gp-savebar-fixed fixed bottom-0 right-0 left-0 md:left-[220px] lg:left-[240px] 2xl:left-[264px] z-20 border-t border-line bg-surface px-4 sm:px-6 lg:px-8 2xl:px-12 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] flex items-center gap-3">
          <p role="status" className="flex-1 min-w-0 text-sm text-ink-2 truncate">{dirty ? 'Có thay đổi chưa lưu.' : 'Thay đổi chỉ áp dụng sau khi bấm Lưu.'}</p>
          {dirty && <Button icon={<RotateCcw aria-hidden />} onClick={() => { setF(data); setPeople(parsePeople(data.contact_people)); }}><span className="max-sm:sr-only">Bỏ thay đổi</span></Button>}
          <Button variant="primary" icon={<Save aria-hidden />} loading={busy} disabled={!dirty} onClick={() => save()}>Lưu lại</Button>
        </div>
      )}
    </div>
  );
}

/** Ảnh thu nhỏ vẽ bằng CSS, mô phỏng phần đầu trang chủ của từng mẫu. */
function TemplateThumb({ id }: { id: TemplateId }) {
  // data-tpl nạp đúng bảng màu và độ bo góc của mẫu vào ô xem trước (xem index.css), nên ô này luôn khớp với trang thật.
  const bar = (w: string, tone: string, h = 'h-1.5') => <span className={cx('block rounded-sm', h, w, tone)} />;
  // Bốn mẫu bổ sung: ô xem trước vẽ đúng bố cục của mẫu (chia đôi, khung giữa, menu dọc, cột hẹp)
  if (id === 'gom-lam')
    return (
      <span aria-hidden data-tpl={id} className="relative block aspect-[16/10] overflow-hidden bg-bg">
        <span className="absolute inset-x-0 top-0 flex h-[12%] items-center gap-1 border-b border-line px-[6%]"><span className="size-1.5 rounded-full bg-accent" />{bar('w-[16%]', 'bg-ink', 'h-1')}</span>
        <span className="absolute left-[6%] top-[20%] flex w-[40%] flex-col gap-1.5">
          <span className="h-1.5 w-[45%] rounded-full bg-accent-soft" />{bar('w-full', 'bg-ink', 'h-2.5')}{bar('w-[70%]', 'bg-ink/30')}
          <span className="mt-1 flex gap-1"><span className="h-2.5 w-8 rounded-full bg-accent" /><span className="h-2.5 w-8 rounded-full border border-ink/50" /></span>
        </span>
        <span className="gp-lac absolute right-[6%] top-[18%] h-[40%] w-[42%] rounded-xl !bg-[length:120px_52px]" />
        <span className="absolute inset-x-[6%] bottom-[8%] top-[66%] flex gap-[3%]">
          {[0, 1, 2].map((k) => <span key={k} className="flex flex-1 flex-col overflow-hidden rounded-lg border border-line bg-surface"><span className="h-1/2 bg-accent-soft" /><span className="p-[6%]">{bar('w-[70%]', 'bg-ink', 'h-1')}</span></span>)}
        </span>
      </span>
    );
  if (id === 'hoang-thanh')
    return (
      <span aria-hidden data-tpl={id} className="relative block aspect-[16/10] overflow-hidden bg-bg">
        <span className="absolute inset-x-0 top-0 flex h-[12%] items-center gap-1 border-b border-line px-[6%]"><span className="size-1.5 rounded-full bg-accent" />{bar('w-[16%]', 'bg-ink', 'h-1')}</span>
        <span className="gp-lac absolute inset-x-0 top-[12%] flex h-[62%] items-center justify-center !bg-[length:150px_64px]">
          <span className="flex w-[52%] flex-col items-center gap-1.5 border border-gold-bright bg-cham px-[6%] py-[7%] outline outline-1 outline-offset-2 outline-gold-bright/60">
            <span className="size-1.5 rotate-45 bg-gold-bright" />{bar('w-[80%]', 'bg-white', 'h-2.5')}{bar('w-[55%]', 'bg-white/45')}
            <span className="mt-1 flex gap-1"><span className="h-2.5 w-7 bg-gold-bright" /><span className="h-2.5 w-7 border border-white/70" /></span>
          </span>
        </span>
        <span className="absolute bottom-0 left-1/2 top-[74%] w-px bg-line-strong" />
        <span className="absolute left-[14%] top-[80%] h-[12%] w-[32%] border border-line bg-surface" /><span className="absolute right-[14%] top-[86%] h-[12%] w-[32%] border border-line bg-surface" />
        <span className="absolute left-1/2 top-[84%] size-1.5 -translate-x-1/2 rotate-45 bg-accent" />
      </span>
    );
  if (id === 'ngoi-reu')
    return (
      <span aria-hidden data-tpl={id} className="relative flex aspect-[16/10] overflow-hidden bg-bg">
        <span className="flex w-[24%] flex-col gap-1.5 bg-cham p-[5%]">
          <span className="size-2 rounded-full bg-accent" />{bar('w-full', 'bg-white', 'h-1')}
          <span className="mt-1.5 flex flex-col gap-1.5">{bar('w-[80%]', 'bg-gold-bright', 'h-1')}{bar('w-[65%]', 'bg-white/40', 'h-1')}{bar('w-[75%]', 'bg-white/40', 'h-1')}{bar('w-[55%]', 'bg-white/40', 'h-1')}</span>
        </span>
        <span className="flex flex-1 flex-col gap-1.5 p-[6%]">
          {bar('w-[70%]', 'bg-ink', 'h-2.5')}{bar('w-[50%]', 'bg-ink/30')}
          <span className="gp-lac mt-1 h-[26%] rounded-lg !bg-[length:120px_52px]" />
          <span className="mt-1 flex flex-1 gap-[5%]">
            <span className="flex flex-1 flex-col justify-around border-y border-line">{bar('w-[80%]', 'bg-ink', 'h-1')}{bar('w-[60%]', 'bg-ink/30', 'h-1')}{bar('w-[70%]', 'bg-ink', 'h-1')}</span>
            <span className="w-[32%] rounded-md border border-line bg-surface p-[5%]">{bar('w-full', 'bg-accent', 'h-1')}</span>
          </span>
        </span>
      </span>
    );
  if (id === 'muc-tau')
    return (
      <span aria-hidden data-tpl={id} className="relative flex aspect-[16/10] flex-col items-center gap-1.5 overflow-hidden bg-bg px-[26%] pt-[7%]">
        <span className="size-4 bg-gold" />{bar('w-full', 'bg-ink', 'h-2.5')}<span className="h-0.5 w-4 bg-ink" />{bar('w-[70%]', 'bg-ink/30', 'h-1')}
        <span className="mt-1.5 flex w-full items-center gap-1.5"><span className="h-px flex-1 bg-line-strong" />{bar('w-[24%]', 'bg-ink', 'h-1')}<span className="h-px flex-1 bg-line-strong" /></span>
        <span className="flex w-full flex-col divide-y divide-line">
          {[0, 1, 2].map((k) => <span key={k} className="flex items-center gap-2 py-1.5">{bar('w-[14%]', 'bg-ink/30', 'h-1')}{bar(k === 1 ? 'w-[52%]' : 'w-[66%]', 'bg-ink', 'h-1')}</span>)}
        </span>
      </span>
    );
  const darkHero = id === 'trong-dong' || id === 'son';
  const tone = darkHero ? 'bg-white' : 'bg-ink';
  const sub = darkHero ? 'bg-white/45' : 'bg-ink/30';
  return (
    <span aria-hidden data-tpl={id} className="relative block aspect-[16/10] overflow-hidden bg-bg">
      {/* Thanh menu */}
      <span className="absolute inset-x-0 top-0 h-[12%] flex items-center gap-1 px-[6%] bg-bg border-b border-line">
        <span className="size-1.5 rounded-full bg-accent" />{bar('w-[16%]', 'bg-ink', 'h-1')}
        <span className="ml-auto flex gap-1">{bar('w-3', 'bg-accent', 'h-1')}{bar('w-3', 'bg-ink/30', 'h-1')}{bar('w-3', 'bg-ink/30', 'h-1')}</span>
      </span>
      {/* Phần đầu trang */}
      <span className={cx('absolute inset-x-0 top-[12%] h-[50%] overflow-hidden',
        id === 'trong-dong' && 'bg-cham', id === 'giay-do' && 'bg-do', id === 'son' && 'gp-lac !bg-[length:150px_64px]', id === 'toi-gian' && 'bg-bg')}>
        {id === 'trong-dong' && <img src="/hoa-tiet/trong-dong.webp" alt="" className="absolute left-1/2 top-1/2 w-[80%] max-w-none -translate-x-1/2 -translate-y-1/2 opacity-70" />}
        {id === 'giay-do' && <img src="/hoa-tiet/rong.webp" alt="" className="absolute -right-[8%] top-1/2 w-[62%] -translate-y-1/2 opacity-70" />}
        <span className={cx('absolute inset-x-[8%] top-[22%] flex flex-col gap-1.5', darkHero ? 'items-center' : 'items-start', id === 'giay-do' && 'right-[48%]')}>
          {bar(id === 'giay-do' ? 'w-[92%]' : 'w-[52%]', tone, 'h-2.5')}{bar(id === 'giay-do' ? 'w-[70%]' : 'w-[38%]', sub)}
          <span className="mt-1 flex gap-1">
            <span className={cx('h-2.5 w-8 rounded-sm', darkHero ? 'bg-surface' : 'bg-accent')} />
            <span className={cx('h-2.5 w-8 rounded-sm border', darkHero ? 'border-white/70' : 'border-ink/50')} />
          </span>
        </span>
      </span>
      {/* Thẻ nội dung: cho thấy màu nhấn và độ bo góc của mẫu */}
      <span className="absolute inset-x-[6%] top-[54%] bottom-[8%] flex gap-[4%]">
        {[0, 1, 2].map((k) => (
          <span key={k} className="flex-1 rounded-xl border border-line bg-surface p-[5%] flex flex-col gap-1">
            <span className="size-2.5 rounded-lg bg-accent-soft border border-accent/40" />
            {bar('w-[70%]', 'bg-ink', 'h-1')}{bar('w-[45%]', 'bg-accent', 'h-1')}
          </span>
        ))}
      </span>
    </span>
  );
}

function PasscodeSection({ hasPasscode, onSave }: { hasPasscode: boolean; onSave: (b: any) => Promise<void> }) {
  const [code, setCode] = useState('');
  return (
    <Section title="Mã bảo mật phả đồ" icon={<Lock />} hint="Người xem phải nhập mã này mới thấy cây phả hệ, hồ sơ và ngày giỗ. Bài viết, sự kiện và album vẫn công khai.">
      <p className="mb-4">{hasPasscode ? <Badge tone="success">Đang bật</Badge> : <Badge tone="accent">Đang tắt: ai có link cũng xem được phả đồ</Badge>}</p>
      <Field label={hasPasscode ? 'Mã mới' : 'Đặt mã'} htmlFor="pc" hint="Tối thiểu 6 ký tự, dễ đọc qua điện thoại. Đổi mã sẽ khóa lại phả đồ với mọi người đang xem.">
        <div className="flex flex-wrap gap-2">
          <PasswordInput id="pc" autoComplete="off" value={code} onChange={(e) => setCode(e.target.value)} className="w-full sm:w-64" />
          <Button type="button" icon={<Sparkles aria-hidden />} onClick={() => setCode(generatePassword(8).toLowerCase())}>Tạo ngẫu nhiên</Button>
        </div>
      </Field>
      <div className="flex flex-wrap gap-2 mt-4">
        <Button variant="primary" icon={<KeyRound aria-hidden />} disabled={code.length < 6} onClick={async () => { await onSave({ passcode: code }); setCode(''); }}>Lưu mã</Button>
        {hasPasscode && <Button variant="danger" onClick={() => confirm('Tắt mã bảo mật? Ai có link cũng sẽ xem được phả đồ.') && onSave({ passcode: '' })}>Tắt mã</Button>}
      </div>
    </Section>
  );
}

type StorageState = {
  active: string; available: string[];
  counts: { storage: string; n: number; bytes: number }[];
  pcloud: { configured: boolean; connected: boolean };
};
const STORE_NAME: Record<string, string> = { gdrive: 'Google Drive', pcloud: 'pCloud', local: 'Thư mục trên máy chủ' };
const mb = (n: number) => (n >= 1024 ** 3 ? `${(n / 1024 ** 3).toFixed(1)} GB` : `${(n / 1024 ** 2).toFixed(1)} MB`);

/** Nơi lưu file: xem trạng thái từng nơi, kết nối pCloud, chọn nơi ghi file mới và chuyển file cũ sang. */
function StorageSection() {
  const st = useApi<StorageState>('/admin/storage');
  const toast = useToast();
  const [params, setParams] = useSearchParams();
  const [checks, setChecks] = useState<Record<string, { ok: boolean; message: string } | 'busy'>>({});
  const [busy, setBusy] = useState('');
  const [move, setMove] = useState<{ done: number; total: number; errors: { id: number; name: string; message: string }[]; running: boolean } | null>(null);
  const stop = useRef(false);

  // Quay về từ trang xin quyền của pCloud
  useEffect(() => {
    const r = params.get('pcloud');
    if (!r) return;
    toast(r === 'ok' ? 'Đã kết nối pCloud.' : 'Chưa kết nối được pCloud. Hãy thử lại.', r === 'ok' ? 'success' : 'error');
    params.delete('pcloud');
    setParams(params, { replace: true });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  if (st.loading && !st.data) return <Section title="Lưu trữ file" icon={<HardDrive />}><Skeleton className="h-24" /></Section>;
  if (!st.data) return <Section title="Lưu trữ file" icon={<HardDrive />}><p className="text-danger text-sm">{st.error ? String((st.error as any).message ?? st.error) : 'Không tải được trạng thái lưu trữ.'}</p></Section>;
  const d = st.data;
  const count = (k: string) => d.counts.find((x) => x.storage === k);
  const kinds = [...new Set([...d.available, ...d.counts.map((x) => x.storage), 'pcloud'])];
  const pending = d.counts.filter((x) => x.storage !== d.active).reduce((a, x) => a + x.n, 0);
  const callback = `${location.origin}/api/admin/storage/pcloud/callback`;

  const check = async (k: string) => {
    setChecks((c) => ({ ...c, [k]: 'busy' }));
    const r = await api.get<{ ok: boolean; message: string }>(`/admin/storage/check?kind=${k}`).catch((e) => ({ ok: false, message: e.message }));
    setChecks((c) => ({ ...c, [k]: r }));
  };
  const act = async (key: string, fn: () => Promise<unknown>, done: string) => {
    setBusy(key);
    try { await fn(); toast(done); st.reload(); } catch (e: any) { toast(e.message, 'error'); } finally { setBusy(''); }
  };
  const migrate = async () => {
    stop.current = false;
    const total = pending;
    const errors: { id: number; name: string; message: string }[] = [];
    let done = 0;
    setMove({ done, total, errors, running: true });
    try {
      while (!stop.current) {
        const r = await api.post<{ moved: number; remaining: number; errors: typeof errors }>(`/admin/storage/migrate?skip=${errors.map((e) => e.id).join(',')}`, {});
        done += r.moved;
        errors.push(...r.errors);
        setMove({ done, total, errors: [...errors], running: true });
        if (r.remaining - errors.length <= 0 || (!r.moved && !r.errors.length)) break;
      }
    } catch (e: any) {
      toast(e.message, 'error');
    }
    setMove({ done, total, errors: [...errors], running: false });
    st.reload();
  };

  return (
    <Section title="Lưu trữ file" icon={<HardDrive />}
      hint="Ảnh và tài liệu tải lên được ghi vào nơi đang dùng. File cũ ở nơi khác vẫn hiện bình thường cho tới khi bạn chuyển sang.">
      <ul className="grid gap-3">
        {kinds.map((k) => {
          const ready = d.available.includes(k) && (k !== 'pcloud' || d.pcloud.connected);
          const c = count(k);
          const res = checks[k];
          return (
            <li key={k} className={cx('rounded-lg border p-4', d.active === k ? 'border-accent bg-accent-soft/40' : 'border-line')}>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                <p className="font-semibold text-ink">{STORE_NAME[k] ?? k}</p>
                {d.active === k ? <Badge tone="success">Đang dùng</Badge> : ready ? <Badge>Sẵn sàng</Badge> : <Badge tone="gold">Chưa kết nối</Badge>}
                <p className="text-sm text-ink-2">{c ? `${c.n} file, ${mb(c.bytes)}` : 'Chưa có file'}</p>
                <div className="ml-auto flex flex-wrap gap-2">
                  {ready && <Button size="sm" loading={res === 'busy'} icon={<RefreshCw aria-hidden />} onClick={() => check(k)}>Kiểm tra</Button>}
                  {ready && d.active !== k && (
                    <Button size="sm" variant="primary" loading={busy === `use-${k}`}
                      onClick={() => act(`use-${k}`, () => api.put('/admin/storage/active', { kind: k }), `File mới sẽ lưu ở ${STORE_NAME[k] ?? k}.`)}>Dùng nơi này</Button>
                  )}
                  {k === 'pcloud' && d.pcloud.configured && !d.pcloud.connected && (
                    <a href="/api/admin/storage/pcloud/connect" className={buttonClass('primary', 'sm')}>Kết nối pCloud</a>
                  )}
                  {k === 'pcloud' && d.pcloud.connected && d.active !== 'pcloud' && (
                    <Button size="sm" loading={busy === 'off'} onClick={() => act('off', () => api.del('/admin/storage/pcloud'), 'Đã ngắt kết nối pCloud.')}>Ngắt kết nối</Button>
                  )}
                </div>
              </div>
              {res && res !== 'busy' && <p role="status" className={cx('mt-2 text-sm', res.ok ? 'text-success' : 'text-danger')}>{res.message}</p>}
              {k === 'pcloud' && !d.pcloud.configured && (
                <ol className="mt-3 grid gap-2 text-sm text-ink-2 list-decimal pl-5">
                  <li>Vào <a className="text-accent underline underline-offset-4" href="https://docs.pcloud.com/my_apps/" target="_blank" rel="noreferrer">docs.pcloud.com/my_apps</a>, tạo một app mới.</li>
                  <li>Trong app, ô <b>Redirect URIs</b> nhập đúng địa chỉ này: <code className="break-all rounded bg-sunken px-1.5 py-0.5 font-mono text-[13px] text-ink">{callback}</code></li>
                  <li>Vào Cloudflare, Worker của trang, Settings, Variables and Secrets. Thêm hai biến, <b>tick ô Secret</b>: <code className="font-mono text-ink">PCLOUD_CLIENT_ID</code> và <code className="font-mono text-ink">PCLOUD_CLIENT_SECRET</code>, rồi Deploy.</li>
                  <li>Tải lại trang này, nút Kết nối pCloud sẽ hiện.</li>
                </ol>
              )}
            </li>
          );
        })}
      </ul>

      {(pending > 0 || move) && (
        <div className="mt-4 rounded-lg bg-sunken p-4">
          <p className="font-medium text-ink">
            {move ? `Đã chuyển ${move.done} / ${move.total} file sang ${STORE_NAME[d.active] ?? d.active}` : `Còn ${pending} file nằm ngoài ${STORE_NAME[d.active] ?? d.active}`}
          </p>
          <p className="mt-1 text-sm text-ink-2">File được chép sang, bản gốc ở nơi cũ giữ nguyên. Có thể dừng giữa chừng rồi chạy tiếp, không chuyển trùng.</p>
          {move && (
            <div role="progressbar" aria-valuemin={0} aria-valuemax={move.total} aria-valuenow={move.done} aria-label="Tiến độ chuyển file" className="mt-3 h-2 overflow-hidden rounded-full bg-line">
              <div className="h-full bg-accent transition-[width]" style={{ width: `${move.total ? Math.round((move.done / move.total) * 100) : 100}%` }} />
            </div>
          )}
          {move && move.errors.length > 0 && (
            <details className="mt-3 text-sm">
              <summary className="cursor-pointer text-danger">{move.errors.length} file chưa chuyển được</summary>
              <ul className="mt-2 grid gap-1 text-ink-2">{move.errors.slice(0, 20).map((e) => <li key={e.id}>{e.name}: {e.message}</li>)}</ul>
            </details>
          )}
          <div className="mt-3 flex gap-2">
            {move?.running
              ? <Button size="sm" onClick={() => { stop.current = true; }}>Dừng</Button>
              : pending > 0 && <Button size="sm" variant="primary" onClick={migrate}>{move ? 'Chạy tiếp' : `Chuyển ${pending} file`}</Button>}
          </div>
        </div>
      )}
    </Section>
  );
}

/** Tài khoản của người đang đăng nhập: mọi vai trò đều vào được. */
export function AccountPage() {
  return (
    <div className="mx-auto w-full max-w-[60rem]">
      <PageHeader title="Tài khoản của tôi" />
      <AccountSection />
    </div>
  );
}

function AccountSection() {
  const me = useMe();
  const [name, setName] = useState(me?.display_name ?? '');
  const [pw, setPw] = useState({ current: '', next: '', confirm: '' });
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  const mismatch = !!pw.confirm && pw.next !== pw.confirm;
  return (
    <Section title="Tài khoản của bạn" icon={<CircleUser />} hint={`Đăng nhập với tên @${me?.username ?? ''}, vai trò ${me?.role === 'admin' ? 'quản trị viên' : me?.branch ? `biên tập viên (${me.branch})` : 'biên tập viên'}.`}>
      <div className="grid gap-8 lg:grid-cols-2">
        <div className="space-y-3">
          <Field label="Tên hiển thị" htmlFor="me-name">
            <Input id="me-name" value={name} onChange={(e) => setName(e.target.value)} />
          </Field>
          <Button disabled={!name.trim() || name === me?.display_name} onClick={async () => {
            try { await api.put(`/admin/admins/${me!.id}`, { display_name: name }); toast('Đã lưu. Tải lại trang để cập nhật tên.'); } catch (e: any) { toast(e.message, 'error'); }
          }}>Lưu tên</Button>
        </div>
        <form className="space-y-3" onSubmit={async (e) => {
          e.preventDefault();
          if (mismatch) return;
          setBusy(true);
          try { await api.put('/admin/password', { current: pw.current, next: pw.next }); setPw({ current: '', next: '', confirm: '' }); toast('Đã đổi mật khẩu.'); }
          catch (err: any) { toast(err.message, 'error'); } finally { setBusy(false); }
        }}>
          <Field label="Mật khẩu hiện tại" htmlFor="me-cur" required>
            <PasswordInput id="me-cur" autoComplete="current-password" value={pw.current} onChange={(e) => setPw({ ...pw, current: e.target.value })} />
          </Field>
          <Field label="Mật khẩu mới" htmlFor="me-new" required hint={<StrengthMeter value={pw.next} />}>
            <PasswordInput id="me-new" autoComplete="new-password" value={pw.next} onChange={(e) => setPw({ ...pw, next: e.target.value })} />
          </Field>
          <Field label="Nhập lại mật khẩu mới" htmlFor="me-conf" required error={mismatch ? 'Hai mật khẩu chưa khớp.' : undefined}>
            <PasswordInput id="me-conf" autoComplete="new-password" value={pw.confirm} onChange={(e) => setPw({ ...pw, confirm: e.target.value })} aria-invalid={mismatch} />
          </Field>
          <Button type="submit" variant="primary" loading={busy} disabled={!pw.current || pw.next.length < 8 || pw.next !== pw.confirm}>Đổi mật khẩu</Button>
        </form>
      </div>
    </Section>
  );
}
