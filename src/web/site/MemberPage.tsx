import { Link, useParams } from 'react-router-dom';
import { RichContent } from '../components/RichContent.tsx';
import { useApi } from '../lib/api.ts';
import type { MemberBrief, MemberDetail } from '../lib/types.ts';
import { formatDate, lifespan } from '../lib/format.ts';
import { Container, Crumbs } from './SiteLayout.tsx';
import { Avatar, Badge, ErrorState, LinkButton, Loading, cx } from '../components/ui.tsx';
import { MapView } from '../components/MapEmbed.tsx';
import { canChiYear, solarToLunar } from '../../shared/lunar.ts';
import { ChevronRight, MapPin, Network } from 'lucide-react';

/** "Tức 12/4 âm lịch, năm Bính Tuất" cho ngày có đủ ngày tháng năm; ngày chỉ có năm thì không ghi. */
function lunarNote(iso?: string | null) {
  if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return undefined;
  const [y, mo, d] = iso.split('-').map(Number);
  const l = solarToLunar(d, mo, y);
  return `Tức ${l.day}/${l.month}${l.leap ? ' nhuận' : ''} âm lịch, năm ${canChiYear(l.year)}`;
}

export function MemberPage() {
  const { id } = useParams();
  const { data: m, error, loading, reload } = useApi<MemberDetail>(`/members/${id}`);
  if (loading) return <Loading />;
  if (error)
    return (
      <Container size="narrow" className="py-10">
        <ErrorState error={error.locked ? 'Cần nhập mã bảo mật ở trang Phả đồ để xem hồ sơ.' : error} onRetry={reload} />
        {error.locked && <Link to="/pha-do" className="inline-block mt-4 text-accent font-medium">Đến trang Phả đồ</Link>}
      </Container>
    );
  if (!m) return null;
  // [nhãn, giá trị, ghi chú]. Ngày đủ ngày tháng năm thì ghi thêm ngày âm tương ứng.
  const facts: [string, string | null | undefined, string?][] = [
    ['Ngày sinh', formatDate(m.birth_date), lunarNote(m.birth_date)],
    ['Ngày mất', m.is_deceased ? formatDate(m.death_date) || 'Không rõ' : null, lunarNote(m.death_date)],
    ['Ngày giỗ', m.death_lunar_day ? `${m.death_lunar_day}/${m.death_lunar_month} âm lịch` : null, m.death_lunar_day ? 'Hằng năm' : undefined],
    ['Cha ruột', m.is_blood ? null : m.birth_father],
    ['Mẹ ruột', m.is_blood ? null : m.birth_mother],
    ['Quê quán', m.is_blood ? null : m.origin_place],
    ['Địa chỉ thường trú', m.hometown],
    ['Nghề nghiệp', m.occupation],
  ];
  const hasBurial = !!m.is_deceased && !!(m.burial_place || m.burial_map);
  const shown = facts.filter(([, v]) => v);
  const parents = [m.father, m.mother].filter(Boolean) as MemberBrief[];
  const life = lifespan(m);
  const h2 = 'font-serif text-xl font-semibold text-ink';
  const card = 'rounded-xl border border-line bg-surface';
  return (
    // Hồ sơ là trang đọc: giới hạn bề rộng và canh giữa, không kéo dãn theo màn hình rộng
    <Container className="py-6 sm:py-10">
      <Crumbs items={[{ to: '/pha-do', label: 'Phả đồ' }]} current={m.full_name} />

      {/* Phần đầu: ảnh, tên, vị trí trong họ, lối sang cây phả hệ. Gói trong một khối để không trôi về góc trái. */}
      <header className={cx(card, 'flex flex-col gap-5 p-5 sm:flex-row sm:items-center sm:gap-7 sm:p-7')}>
        <div className="flex items-center gap-4 sm:contents">
          <span className="sm:hidden"><Avatar m={m} size={88} /></span>
          <span className="max-sm:hidden"><Avatar m={m} size={144} /></span>
          <div className="min-w-0 flex-1">
            <h1 className="font-serif text-2xl font-semibold leading-tight text-balance text-ink sm:text-4xl">{m.full_name}</h1>
            {m.alias && <p className="mt-1 text-ink-2 sm:text-lg">{m.alias}</p>}
            {life && <p className="mt-1 text-ink-2 sm:text-lg">{life}</p>}
            <div className="mt-3 flex flex-wrap gap-2 max-sm:hidden"><Tags m={m} /></div>
            {parents.length > 0 && (
              <p className="mt-3 text-ink-2 max-sm:hidden">
                Con của{' '}
                {parents.map((p, i) => (
                  <span key={p.id}>{i > 0 && ' và '}<Link to={`/thanh-vien/${p.id}`} className="font-medium text-accent underline-offset-4 hover:underline">{p.full_name}</Link></span>
                ))}
              </p>
            )}
          </div>
        </div>
        <div className="flex flex-wrap gap-2 sm:hidden"><Tags m={m} /></div>
        <LinkButton to={`/pha-do?focus=${m.id}`} icon={<Network aria-hidden />} className="shrink-0 max-sm:w-full sm:self-start">Xem trên cây phả hệ</LinkButton>
      </header>

      <div className="mt-6 grid items-start gap-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] lg:gap-8">
        <div className="grid min-w-0 gap-6">
          {shown.length > 0 && (
            <section aria-labelledby="h-facts" className={cx(card, 'p-5 sm:p-6')}>
              <h2 id="h-facts" className={h2}>Thông tin</h2>
              {/* Nhãn một cột cố định, giá trị canh trái: mắt chạy một đường thẳng, địa chỉ dài không bị đẩy lệch */}
              <dl className="mt-2 divide-y divide-line">
                {shown.map(([k, v, note]) => (
                  <div key={k} className="grid gap-x-6 gap-y-0.5 py-3 sm:grid-cols-[9.5rem_minmax(0,1fr)]">
                    <dt className="text-ink-2">{k}</dt>
                    <dd>
                      <span className="block font-medium text-ink">{v}</span>
                      {note && <span className="block text-sm text-ink-2">{note}</span>}
                    </dd>
                  </div>
                ))}
              </dl>
            </section>
          )}
          {m.bio && (
            <section aria-labelledby="h-bio" className={cx(card, 'p-5 sm:p-6')}>
              <h2 id="h-bio" className={h2}>Tiểu sử</h2>
              <RichContent html={m.bio} className="mt-3 max-w-[68ch]" />
            </section>
          )}
          {hasBurial && (
            <section aria-labelledby="h-burial" className={cx(card, 'overflow-hidden')}>
              <div className="p-5 sm:p-6">
                <h2 id="h-burial" className={h2}>Nơi an nghỉ</h2>
                {m.burial_place && <p className="mt-3 flex items-start gap-2 whitespace-pre-line text-ink-2"><MapPin aria-hidden className="mt-1 size-[18px] shrink-0" /><span>{m.burial_place}</span></p>}
              </div>
              <MapView value={m.burial_map} address={m.burial_place} title={`Bản đồ nơi an nghỉ của ${m.full_name}`} height="h-64 sm:h-80" />
            </section>
          )}
        </div>

        <aside aria-labelledby="h-family" className={cx(card, 'min-w-0 p-5 sm:p-6')}>
          <h2 id="h-family" className={h2}>Gia đình</h2>
          {/* Nhóm chưa có ai thì không hiện, để khỏi lặp dòng "Chưa có thông tin" ba lần */}
          {!parents.length && !m.spouses.length && !m.children.length ? <p className="mt-3 text-ink-2">Chưa có thông tin về cha mẹ, vợ chồng và con.</p> : (
            <div className="mt-4 grid gap-6">
              <Relatives title="Cha mẹ" list={parents} role={(r) => (r.gender === 'male' ? 'Cha' : 'Mẹ')} />
              <Relatives title="Vợ / chồng" list={m.spouses}
                role={(s: any) => `${s.gender === 'male' ? 'Chồng' : 'Vợ'}${m.spouses.length > 1 ? ` thứ ${s.order_no}` : ''}`} />
              <Relatives title={`Con (${m.children.length})`} list={m.children} role={(r) => (r.gender === 'male' ? 'Con trai' : 'Con gái')} />
            </div>
          )}
        </aside>
      </div>
    </Container>
  );
}

function Tags({ m }: { m: MemberDetail }) {
  return (
    <>
      {m.generation && <Badge tone="accent">Đời thứ {m.generation}</Badge>}
      <Badge>{m.gender === 'male' ? 'Nam' : 'Nữ'}</Badge>
      {!m.is_blood && <Badge>{m.gender === 'female' ? 'Con dâu' : 'Con rể'}</Badge>}
      {m.branch && <Badge tone="gold">{m.branch}</Badge>}
      {m.is_deceased ? <Badge>Đã mất</Badge> : null}
    </>
  );
}

/** Một nhóm người thân. Mỗi người một dòng đủ rộng cho họ tên dài, kèm vai (Cha, Mẹ, Con trai...) và năm sinh, năm mất. */
function Relatives({ title, list, role }: { title: string; list: MemberBrief[]; role: (m: MemberBrief) => string }) {
  if (!list.length) return null;
  return (
    <section>
      <h3 className="mb-2 text-sm font-semibold uppercase tracking-wide text-ink-2">{title}</h3>
      {(
        <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-1">
          {list.map((r) => (
            <li key={r.id}>
              <Link to={`/thanh-vien/${r.id}`} className="group flex min-h-14 items-center gap-3 rounded-lg border border-line bg-bg/60 p-2.5 transition-colors hover:border-line-strong hover:bg-sunken">
                <Avatar m={r} size={44} />
                <span className="min-w-0 flex-1">
                  <span className="block font-medium leading-snug text-ink">{r.full_name}</span>
                  <span className="block text-sm text-ink-2">{[role(r), lifespan(r)].filter(Boolean).join(' · ')}</span>
                </span>
                <ChevronRight aria-hidden className="size-4 shrink-0 text-ink-3 transition-transform group-hover:translate-x-0.5 motion-reduce:transform-none" />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
