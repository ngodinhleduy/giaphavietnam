import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { select } from 'd3-selection';
import 'd3-transition';
import { zoom as d3zoom, zoomIdentity, zoomTransform, type ZoomBehavior, type ZoomTransform } from 'd3-zoom';
import type { Marriage, MemberBrief } from '../lib/types.ts';
import { fileUrl } from '../lib/api.ts';
import { initials, year } from '../lib/format.ts';
import { Minus, Plus, Scan } from 'lucide-react';
import { FullscreenButton } from './ui.tsx';

// Thẻ dọc: ảnh vuông kín bề ngang ở trên (lề trên, trái, phải bằng nhau), bên dưới là tên, dòng đời và vai, dòng tuổi.
// Vợ chồng là các ô liền nhau trong cùng một thẻ (SPOUSE_GAP = 0): một cặp rộng 256px thay cho 406px của kiểu thẻ ngang.
const CW = 128;
const SPOUSE_GAP = 0;
const GAP_X = 18;
/** Lề quanh ảnh, bằng nhau ở ba phía */
const PAD = 8;
const PH = CW - PAD * 2;
const PX = PAD;
const PY = PAD;
/** Đường chân chữ của dòng tên đầu tiên, và khoảng cách dòng */
const NAME_Y = PY + PH + 20;
const NAME_LH = 16;
// Đủ chỗ cho tên ba dòng, dòng đời và dòng tuổi
const CH = NAME_Y + NAME_LH * 2 + 17 + 15 + 10;
const ROW_H = CH + 64;
// Kiểu xem ngang: mỗi đời một cột, cây mọc từ trái sang phải, anh chị em xếp chồng dọc. Thẻ nằm ngang, vợ chồng là các ô chồng lên nhau.
const RW = 244;
const RH = 72;
const GAP_Y = 12;
const COL_W = RW + 64;
/** Chiều cao dải tiêu đề đời ở mép trên khi xem ngang */
const GEN_H = 34;
export type TreeDir = 'down' | 'right';
/** Bề rộng cột đời cố định ở mép trái khung phả đồ */
const GEN_W = 56;
/** Màu thẻ của người đã mất, dùng chung cho cây và phần chú thích */
export const DEAD = { card: '#e3ddd1', line: '#b3aa9b', frame: '#b9b1a3' };

export type TreeOptions = {
  hideSpouses: boolean;
  coupleLines: boolean; // nối con từ điểm giữa vợ chồng thay vì từ cha/mẹ
  maxGen: number | null;
  collapsed: Set<number>;
  rootId: number | null;
};

/** c: bốn góc được bo (trên trái, trên phải, dưới phải, dưới trái), tức các góc nằm ở mép ngoài của thẻ */
type Node = { m: MemberBrief; x: number; y: number; w: number; h: number; spouse: boolean; hiddenKids: number; hasKids: boolean; c: [boolean, boolean, boolean, boolean]; gen: number | null };
type Unit = { key: string; x: number; y: number; w: number; h: number; n: number };
type Link = { d: string; key: string };

export function useTreeModel(members: MemberBrief[], marriages: Marriage[]) {
  return useMemo(() => {
    const byId = new Map(members.map((m) => [m.id, m]));
    const spouses = new Map<number, number[]>();
    for (const mr of [...marriages].sort((a, b) => a.order_no - b.order_no)) {
      if (!byId.has(mr.husband_id) || !byId.has(mr.wife_id)) continue;
      spouses.set(mr.husband_id, [...(spouses.get(mr.husband_id) ?? []), mr.wife_id]);
      spouses.set(mr.wife_id, [...(spouses.get(mr.wife_id) ?? []), mr.husband_id]);
    }
    const spouseOnly = new Set(
      members
        .filter((m) => !m.is_blood && !byId.has(m.father_id ?? -1) && !byId.has(m.mother_id ?? -1) && spouses.get(m.id)?.length)
        .map((m) => m.id),
    );
    const primaryParent = (m: MemberBrief): number | null => {
      const f = m.father_id && byId.get(m.father_id);
      const mo = m.mother_id && byId.get(m.mother_id);
      if (f && !spouseOnly.has(f.id)) return f.id;
      if (mo && !spouseOnly.has(mo.id)) return mo.id;
      return (f || mo || null)?.id ?? null;
    };
    const yr = (m: MemberBrief) => (m.birth_date ? parseInt(m.birth_date, 10) : 9999);
    const children = new Map<number, MemberBrief[]>();
    for (const m of members) {
      const p = primaryParent(m);
      if (p != null && !spouseOnly.has(m.id)) children.set(p, [...(children.get(p) ?? []), m]);
    }
    for (const list of children.values())
      list.sort((a, b) => (a.birth_order ?? 99) - (b.birth_order ?? 99) || yr(a) - yr(b) || a.id - b.id);
    const roots = members
      .filter((m) => !spouseOnly.has(m.id) && primaryParent(m) == null)
      .sort((a, b) => (a.generation ?? 1) - (b.generation ?? 1) || a.id - b.id);
    return { byId, spouses, spouseOnly, children, roots, primaryParent };
  }, [members, marriages]);
}

export type TreeModel = ReturnType<typeof useTreeModel>;

export type TreeLines = 'ortho' | 'curve' | 'straight';
function layout(model: TreeModel, opt: TreeOptions, lines: TreeLines = 'ortho', dir: TreeDir = 'down') {
  if (dir === 'right') return layoutRight(model, opt, lines);
  const nodes: Node[] = [];
  const links: Link[] = [];
  const units: Unit[] = [];
  const width = new Map<number, number>();
  const visibleKids = (id: number) => {
    const m = model.byId.get(id)!;
    if (opt.collapsed.has(id)) return [];
    if (opt.maxGen && (m.generation ?? 1) >= opt.maxGen) return [];
    return model.children.get(id) ?? [];
  };
  const shownSpouses = (id: number) =>
    opt.hideSpouses ? [] : (model.spouses.get(id) ?? []).filter((s) => model.spouseOnly.has(s));
  const unitW = (id: number) => CW + shownSpouses(id).length * (CW + SPOUSE_GAP);

  const measure = (id: number): number => {
    const kids = visibleKids(id);
    const kw = kids.reduce((s, k) => s + measure(k.id), 0) + Math.max(0, kids.length - 1) * GAP_X;
    const w = Math.max(unitW(id), kw);
    width.set(id, w);
    return w;
  };

  const place = (id: number, left: number, y: number) => {
    const m = model.byId.get(id)!;
    const w = width.get(id)!;
    const uw = unitW(id);
    const ux = left + (w - uw) / 2;
    const all = model.children.get(id) ?? [];
    const kids = visibleKids(id);
    const sp = shownSpouses(id);
    nodes.push({ m, x: ux, y, w: CW, h: CH, spouse: false, hiddenKids: all.length - kids.length, hasKids: all.length > 0, c: [true, !sp.length, !sp.length, true], gen: m.generation });
    units.push({ key: `u${id}`, x: ux, y, w: uw, h: CH, n: sp.length + 1 });
    sp.forEach((sid, i) => {
      const sx = ux + (i + 1) * (CW + SPOUSE_GAP);
      const last = i === sp.length - 1;
      nodes.push({ m: model.byId.get(sid)!, x: sx, y, w: CW, h: CH, spouse: true, hiddenKids: 0, hasKids: false, c: [false, last, last, false], gen: m.generation });
    });
    const kw = kids.reduce((s, k) => s + width.get(k.id)!, 0) + Math.max(0, kids.length - 1) * GAP_X;
    let cx = left + (w - kw) / 2;
    const yb = y + CH;
    const midY = yb + (ROW_H - CH) / 2;
    for (const k of kids) {
      const kw2 = width.get(k.id)!;
      const childUnit = unitW(k.id);
      const childX = cx + (kw2 - childUnit) / 2 + CW / 2;
      let ax = ux + CW / 2;
      if (opt.coupleLines) {
        const other = k.father_id === id ? k.mother_id : k.father_id;
        const si = other != null ? sp.indexOf(other) : -1;
        if (si >= 0) ax = ux + (si + 1) * (CW + SPOUSE_GAP) - SPOUSE_GAP / 2;
      }
      // Kiểu đường nối cha con: góc vuông, cong mềm, hoặc chéo thẳng
      const yc = y + ROW_H;
      links.push({ key: `p${id}-${k.id}`, d: lines === 'curve' ? `M${ax},${yb}C${ax},${midY + 6} ${childX},${midY - 6} ${childX},${yc}`
        : lines === 'straight' ? `M${ax},${yb}L${childX},${yc}` : `M${ax},${yb}V${midY}H${childX}V${yc}` });
      place(k.id, cx, y + ROW_H);
      cx += kw2 + GAP_X;
    }
  };

  const roots = opt.rootId && model.byId.has(opt.rootId) ? [model.byId.get(opt.rootId)!] : model.roots;
  let left = 0;
  for (const r of roots) {
    measure(r.id);
    const g0 = opt.rootId ? 0 : ((r.generation ?? 1) - 1) * ROW_H;
    place(r.id, left, g0);
    left += width.get(r.id)! + GAP_X * 3;
  }
  // Đảm bảo hàng (đời) thẳng nhau khi có nhiều gốc ở các đời khác nhau
  const xs = nodes.map((n) => n.x);
  const ys = nodes.map((n) => n.y);
  const bounds = nodes.length
    ? { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs) + CW, y1: Math.max(...ys) + CH + 24 }
    : { x0: 0, y0: 0, x1: 0, y1: 0 };
  return { nodes, links, bounds, units };
}


/** Xếp theo cột đời: trục sâu là x (mỗi đời một cột), trục dàn anh chị em là y. Cùng thuật toán với layout dọc, đổi trục. */
function layoutRight(model: TreeModel, opt: TreeOptions, lines: TreeLines) {
  const nodes: Node[] = [];
  const links: Link[] = [];
  const units: Unit[] = [];
  const height = new Map<number, number>();
  const visibleKids = (id: number) => {
    const m = model.byId.get(id)!;
    if (opt.collapsed.has(id)) return [];
    if (opt.maxGen && (m.generation ?? 1) >= opt.maxGen) return [];
    return model.children.get(id) ?? [];
  };
  const shownSpouses = (id: number) =>
    opt.hideSpouses ? [] : (model.spouses.get(id) ?? []).filter((s) => model.spouseOnly.has(s));
  const unitH = (id: number) => RH * (1 + shownSpouses(id).length);
  const measure = (id: number): number => {
    const kids = visibleKids(id);
    const kh = kids.reduce((s, k) => s + measure(k.id), 0) + Math.max(0, kids.length - 1) * GAP_Y;
    const h = Math.max(unitH(id), kh);
    height.set(id, h);
    return h;
  };
  const place = (id: number, top: number, x: number) => {
    const m = model.byId.get(id)!;
    const h = height.get(id)!;
    const uh = unitH(id);
    const uy = top + (h - uh) / 2;
    const all = model.children.get(id) ?? [];
    const kids = visibleKids(id);
    const sp = shownSpouses(id);
    nodes.push({ m, x, y: uy, w: RW, h: RH, spouse: false, hiddenKids: all.length - kids.length, hasKids: all.length > 0, c: [true, true, !sp.length, !sp.length], gen: m.generation });
    units.push({ key: `u${id}`, x, y: uy, w: RW, h: uh, n: sp.length + 1 });
    sp.forEach((sid, i) => {
      const last = i === sp.length - 1;
      nodes.push({ m: model.byId.get(sid)!, x, y: uy + (i + 1) * RH, w: RW, h: RH, spouse: true, hiddenKids: 0, hasKids: false, c: [false, false, last, last], gen: m.generation });
    });
    const kh = kids.reduce((s, k) => s + height.get(k.id)!, 0) + Math.max(0, kids.length - 1) * GAP_Y;
    let cy = top + (h - kh) / 2;
    const xr = x + RW;
    const xc = x + COL_W;
    const midX = xr + (COL_W - RW) / 2;
    for (const k of kids) {
      const kh2 = height.get(k.id)!;
      const childY = cy + (kh2 - unitH(k.id)) / 2 + RH / 2;
      let ay = uy + RH / 2;
      if (opt.coupleLines) {
        const other = k.father_id === id ? k.mother_id : k.father_id;
        const si = other != null ? sp.indexOf(other) : -1;
        if (si >= 0) ay = uy + (si + 1) * RH;
      }
      links.push({ key: `p${id}-${k.id}`, d: lines === 'curve' ? `M${xr},${ay}C${midX + 6},${ay} ${midX - 6},${childY} ${xc},${childY}`
        : lines === 'straight' ? `M${xr},${ay}L${xc},${childY}` : `M${xr},${ay}H${midX}V${childY}H${xc}` });
      place(k.id, cy, xc);
      cy += kh2 + GAP_Y;
    }
  };
  const roots = opt.rootId && model.byId.has(opt.rootId) ? [model.byId.get(opt.rootId)!] : model.roots;
  let top = 0;
  for (const r of roots) {
    measure(r.id);
    place(r.id, top, opt.rootId ? 0 : ((r.generation ?? 1) - 1) * COL_W);
    top += height.get(r.id)! + GAP_Y * 3;
  }
  const bounds = nodes.length
    ? { x0: Math.min(...nodes.map((n) => n.x)), y0: Math.min(...nodes.map((n) => n.y)), x1: Math.max(...nodes.map((n) => n.x)) + RW + 24, y1: Math.max(...nodes.map((n) => n.y + n.h)) }
    : { x0: 0, y0: 0, x1: 0, y1: 0 };
  return { nodes, links, bounds, units };
}

/** Hình ô của một người: chỉ bo các góc nằm ở mép ngoài của thẻ, để các ô vợ chồng ghép liền nhau */
function cellPath(n: Node, inset = 0): string {
  const R = 6, a = inset, b = n.w - inset, t = inset, d = n.h - inset;
  const [tl, tr, br, bl] = n.c.map((on) => (on ? R : 0));
  const arc = (r: number, dx: number, dy: number) => (r ? `a${r},${r} 0 0 1 ${dx * r},${dy * r}` : '');
  return `M${a + tl},${t}H${b - tr}${arc(tr, 1, 1)}V${d - br}${arc(br, -1, 1)}H${a + bl}${arc(bl, -1, -1)}V${t + tl}${arc(tl, 1, -1)}Z`;
}

/** Dòng "Đời 5 | Con ruột": đời của người đó (dâu, rể theo đời của vợ hoặc chồng) và vai trong phả */
function roleLine(n: Node, hasParent: boolean): string {
  const m = n.m as MemberBrief & { child_type?: string; title_role?: string | null };
  const role = n.spouse ? (m.gender === 'female' ? 'Vợ' : 'Chồng')
    : m.child_type === 'adopted' ? 'Con nuôi'
    : m.child_type === 'out_of_wedlock' ? 'Ngoài giá thú'
    : hasParent ? (m.birth_order === 1 ? 'Con trưởng' : m.birth_order ? `Con thứ ${m.birth_order}` : 'Con ruột')
    : n.gen === 1 ? 'Thủy tổ' : '';
  return [n.gen ? `Đời ${n.gen}` : '', role].filter(Boolean).join(' · ');
}

/** Dòng tuổi. Còn sống: "28 tuổi (SN 1998)". Đã mất: "49 tuổi (1920 - 1969)". Thiếu năm nào thì bỏ phần không tính được. */
function ageLine(m: MemberBrief, thisYear: number): string {
  const b = parseInt(String(year(m.birth_date) || ''), 10) || null;
  const d = parseInt(String(year(m.death_date) || ''), 10) || null;
  if (m.is_deceased) {
    if (!b && !d) return 'Đã mất';
    const span = `${b ?? '?'} - ${d ?? '?'}`;
    return b && d && d >= b ? `${d - b} tuổi (${span})` : `(${span})`;
  }
  if (!b) return '';
  const age = thisYear - b;
  return age >= 0 && age < 130 ? `${age} tuổi (SN ${b})` : `SN ${b}`;
}

function wrapName(name: string, max = 16): string[] {
  if (name.length <= max) return [name];
  const words = name.split(/\s+/);
  const lines: string[] = [''];
  for (const w of words) {
    const cur = lines[lines.length - 1];
    if ((cur + ' ' + w).trim().length <= max) lines[lines.length - 1] = (cur + ' ' + w).trim();
    else lines.push(w);
  }
  // Thẻ dọc đủ chỗ cho ba dòng. Tên dài hơn nữa thì cắt ở dòng cuối.
  if (lines.length > 3) return [lines[0], lines[1], lines.slice(2).join(' ').slice(0, max - 1) + '…'];
  return lines;
}

export type FamilyTreeHandle = {
  fit: () => void;
  centerOn: (id: number) => void;
  zoomBy: (k: number) => void;
  exportSvg: () => string;
  exportPng: () => Promise<Blob | null>;
};

export const FamilyTree = forwardRef<FamilyTreeHandle, {
  model: TreeModel;
  options: TreeOptions;
  selectedId: number | null;
  highlight: Set<number>;
  onSelect: (id: number) => void;
  onToggle: (id: number) => void;
  showPhotos?: boolean;
  /** Kiểu đường nối, lấy từ Cấu hình website > Hiển thị */
  lines?: string;
  /** down: cây mọc xuống, mỗi đời một hàng. right: mỗi đời một cột, cây mọc sang phải. */
  dir?: TreeDir;
}>(function FamilyTree({ model, options, selectedId, highlight, onSelect, onToggle, showPhotos = true, lines, dir = 'down' }, ref) {
  const right = dir === 'right';
  const svgRef = useRef<SVGSVGElement>(null);
  const gRef = useRef<SVGGElement>(null);
  const zoomRef = useRef<ZoomBehavior<SVGSVGElement, unknown> | null>(null);
  const [t, setT] = useState<ZoomTransform>(zoomIdentity);
  const { nodes, links, bounds, units } = useMemo(() => layout(model, options, lines === 'curve' || lines === 'straight' ? lines : 'ortho', dir), [model, options, lines, dir]);
  // Mỗi đời một dải (hàng khi xem dọc, cột khi xem ngang): nhãn "Đời n" ghim ở mép và nền xen kẽ để dễ dò
  const rows = useMemo(() => {
    const m = new Map<number, number>();
    for (const n of nodes) { const at = right ? n.x : n.y; if (!n.spouse && n.m.generation && !m.has(at)) m.set(at, n.m.generation); }
    return [...m].map(([y, gen]) => ({ y, gen })).sort((a, b) => a.y - b.y);
  }, [nodes, right]);
  const thisYear = new Date().getFullYear();
  const pos = useMemo(() => new Map(nodes.filter((n) => !n.spouse || !nodes.some((o) => o.m.id === n.m.id && !o.spouse)).map((n) => [n.m.id, n])), [nodes]);

  useEffect(() => {
    const svg = select(svgRef.current!);
    // Quy ước như Figma: lăn chuột hoặc vuốt hai ngón là di chuyển; chụm hai ngón (trình duyệt báo wheel kèm ctrlKey)
    // hoặc giữ Ctrl/Cmd khi lăn là phóng to, thu nhỏ.
    const z = d3zoom<SVGSVGElement, unknown>()
      .scaleExtent([0.08, 2.5])
      .filter((e: any) => (e.type === 'wheel' ? e.ctrlKey || e.metaKey : !e.ctrlKey && !e.button))
      // Chụm trackpad cho delta nhỏ, một nấc chuột cho delta 100: chặn trên để một nấc không phóng quá 25%
      .wheelDelta((e: any) => Math.max(-0.32, Math.min(0.32, -e.deltaY * (e.deltaMode === 1 ? 0.05 : e.deltaMode ? 1 : 0.01))))
      .on('zoom', (e) => setT(e.transform));
    zoomRef.current = z;
    svg.call(z).on('dblclick.zoom', null);
    const el = svgRef.current!;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      if (e.ctrlKey || e.metaKey) return;
      const unit = e.deltaMode === 1 ? 16 : e.deltaMode ? el.clientHeight : 1;
      // Chuột thường chỉ có trục dọc: giữ Shift để đi ngang
      const dx = (e.shiftKey && !e.deltaX ? e.deltaY : e.deltaX) * unit;
      const dy = (e.shiftKey && !e.deltaX ? 0 : e.deltaY) * unit;
      const k = zoomTransform(el).k;
      z.translateBy(svg, -dx / k, -dy / k);
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => {
      el.removeEventListener('wheel', onWheel);
      svg.on('.zoom', null);
    };
  }, []);

  const fit = () => {
    const svg = svgRef.current;
    if (!svg || !zoomRef.current || !nodes.length) return;
    const { width, height } = svg.getBoundingClientRect();
    // Chừa chỗ cho dải đời ghim ở mép (trái khi xem dọc, trên khi xem ngang) và cụm nút điều khiển
    const leadX = rows.length && !right ? GEN_W + 64 : 64;
    const leadY = rows.length && right ? GEN_H + 8 : 0;
    const bw = bounds.x1 - bounds.x0 + leadX;
    const bh = bounds.y1 - bounds.y0 + leadY;
    const kFit = Math.min(1, (width - 48) / bw, (height - 48) / bh);
    // Không thu nhỏ quá mức đọc được: chữ 13px ở 0,75 còn khoảng 10px, ảnh còn 54px
    const k = Math.max(kFit, width < 640 ? 0.6 : 0.75);
    const root = nodes.find((n) => !n.spouse);
    const big = k > kFit;
    let tx = (width - bw * k) / 2 - (bounds.x0 - leadX) * k;
    let ty = Math.max(24, (height - bh * k) / 2) - (bounds.y0 - leadY) * k;
    if (big && root) {
      // Cây lớn hơn khung: neo vào cụ tổ. Xem dọc thì cụ ở giữa phía trên, xem ngang thì cụ ở mép trái, giữa chiều cao.
      if (right) { tx = leadX + 16 - root.x * k; ty = bh * k > height ? height / 2 - (root.y + root.h / 2) * k : ty; }
      else { tx = width / 2 - (root.x + root.w / 2) * k; ty = 24 - bounds.y0 * k; }
    }
    select(svg).transition().duration(350).call(zoomRef.current.transform as any, zoomIdentity.translate(tx, ty).scale(k));
  };

  const centerOn = (id: number) => {
    const svg = svgRef.current;
    const n = pos.get(id);
    if (!svg || !n || !zoomRef.current) return;
    const { width, height } = svg.getBoundingClientRect();
    const k = Math.max(t.k, 0.8);
    select(svg)
      .transition()
      .duration(450)
      .call(zoomRef.current.transform as any, zoomIdentity.translate(width / 2 - (n.x + n.w / 2) * k, height / 2 - (n.y + n.h / 2) * k).scale(k));
  };

  // Fit khi đổi gốc / bộ lọc lớn
  const fitKey = `${options.rootId}|${options.maxGen}|${options.hideSpouses}|${model.roots.length}|${model.byId.size}|${dir}`;
  useEffect(() => {
    const id = requestAnimationFrame(fit);
    return () => cancelAnimationFrame(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fitKey]);

  const serialize = (withImages: boolean) => {
    const pad = 32;
    const lead = right ? 0 : 64; // lề trái cho nhãn đời (xem dọc)
    const top = right ? 28 : 0; // lề trên cho nhãn đời (xem ngang)
    const w = bounds.x1 - bounds.x0 + pad * 2 + lead;
    const h = bounds.y1 - bounds.y0 + pad * 2 + top;
    const clone = gRef.current!.cloneNode(true) as SVGGElement;
    clone.setAttribute('transform', `translate(${pad + lead - bounds.x0},${pad + top - bounds.y0})`);
    clone.querySelectorAll('[data-noexport]').forEach((el) => el.remove());
    clone.querySelectorAll('[data-exportonly]').forEach((el) => el.removeAttribute('display'));
    if (!withImages) clone.querySelectorAll('image').forEach((el) => el.remove());
    else clone.querySelectorAll('image').forEach((el) => el.setAttribute('href', location.origin + el.getAttribute('href')));
    const defs = svgRef.current!.querySelector('defs')!.outerHTML;
    return {
      w,
      h,
      text: `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" font-family="Be Vietnam Pro, Arial, sans-serif"><rect width="100%" height="100%" fill="#ffffff"/>${defs}${clone.outerHTML}</svg>`,
    };
  };

  useImperativeHandle(ref, () => ({
    fit,
    centerOn,
    zoomBy: (k) => zoomRef.current && select(svgRef.current!).transition().duration(200).call(zoomRef.current.scaleBy as any, k),
    exportSvg: () => serialize(false).text,
    exportPng: async () => {
      const { w, h, text } = serialize(false);
      const scale = Math.min(2, 16000 / Math.max(w, h));
      const img = new Image();
      img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(text);
      await img.decode();
      const c = document.createElement('canvas');
      c.width = Math.round(w * scale);
      c.height = Math.round(h * scale);
      const ctx = c.getContext('2d')!;
      ctx.scale(scale, scale);
      ctx.drawImage(img, 0, 0);
      return new Promise((r) => c.toBlob(r, 'image/png'));
    },
  }));

  return (
    <svg ref={svgRef} className="w-full h-full touch-none cursor-grab active:cursor-grabbing select-none" role="tree"
      aria-label="Cây phả hệ">
      <defs>
        <filter id="gp-gray"><feColorMatrix type="saturate" values="0" /></filter>
        <clipPath id="gp-avatar"><rect x={PX} y={PY} width={PH} height={PH} /></clipPath>
        <clipPath id="gp-avatar-r"><rect x={PAD} y={PAD} width={RH - PAD * 2} height={RH - PAD * 2} /></clipPath>
      </defs>
      <g ref={gRef} transform={t.toString()}>
        <g aria-hidden="true">
          {rows.map((r, i) => (
            <g key={r.y}>
              {i % 2 === 1 && (right
                ? <rect data-noexport x={r.y - (COL_W - RW) / 2} y={bounds.y0 - 20000} width={COL_W} height={bounds.y1 - bounds.y0 + 40000} fill="#f7f7f5" />
                : <rect data-noexport x={bounds.x0 - 20000} y={r.y - (ROW_H - CH) / 2} width={bounds.x1 - bounds.x0 + 40000} height={ROW_H} fill="#f7f7f5" />)}
              {/* Nhãn đời nằm trong cây chỉ dùng khi xuất ảnh. Trên màn hình đã có dải đời ghim ở mép. */}
              {right
                ? <text data-exportonly display="none" x={r.y + RW / 2} y={bounds.y0 - 12} textAnchor="middle" fontSize="12" fontWeight="500" fill="#6b6a66">Đời {r.gen}</text>
                : <text data-exportonly display="none" x={bounds.x0 - 28} y={r.y + CH / 2 + 4} textAnchor="end" fontSize="12" fontWeight="500" fill="#6b6a66">Đời {r.gen}</text>}
            </g>
          ))}
        </g>
        <g fill="none" stroke="#5f5a52" strokeWidth="1.5">
          {links.map((l) => <path key={l.key} d={l.d} />)}
        </g>
        {/* Nền thẻ: một khung chung cho cả vợ chồng. Vẽ trước các ô để ô tô màu đè lên. */}
        <g aria-hidden="true">
          {units.map((u) => <rect key={u.key} x={u.x} y={u.y} width={u.w} height={u.h} rx="6" fill="#ffffff" />)}
        </g>
        {nodes.map((n) => {
          const m = n.m;
          const sel = selectedId === m.id;
          const hit = highlight.has(m.id);
          const lines = right ? [m.full_name.length > 23 ? m.full_name.slice(0, 22).trimEnd() + '…' : m.full_name] : wrapName(m.full_name);
          // Ảnh và chữ: xem dọc thì ảnh trên, chữ canh giữa bên dưới; xem ngang thì ảnh trái, chữ canh trái bên phải
          const ph = right ? RH - PAD * 2 : PH;
          const tx = right ? PAD + ph + 10 : CW / 2;
          const ty = right ? 25 : NAME_Y;
          const anchor = right ? 'start' : 'middle';
          return (
            <g key={`${n.spouse ? 's' : 'n'}${m.id}`} transform={`translate(${n.x},${n.y})`} role="treeitem"
              aria-label={[m.full_name, roleLine(n, model.primaryParent(m) != null), ageLine(m, thisYear)].filter(Boolean).join(', ')} aria-selected={sel} tabIndex={0}
              className="cursor-pointer outline-none"
              onClick={(e) => { e.stopPropagation(); onSelect(m.id); }}
              onKeyDown={(e) => e.key === 'Enter' && onSelect(m.id)}>
              {/* Người đã mất: cả ô ngả xám, khung ảnh xám đậm, ảnh đen trắng. Người còn sống: ô trắng (dâu, rể: kem nhạt).
                  Khác nhau về độ sáng chứ không chỉ về màu, nên người mù màu vẫn phân biệt được; dòng năm cũng khác ("Sinh 1946" và "1820 – 1890"). */}
              <path d={cellPath(n)} fill={hit ? '#f3e2dc' : m.is_deceased ? DEAD.card : n.spouse ? '#faf6ef' : '#ffffff'} />
              {showPhotos && m.photo_file_id ? (
                <image href={fileUrl(m.photo_file_id)} x={PX} y={PY} width={ph} height={ph} clipPath={right ? 'url(#gp-avatar-r)' : 'url(#gp-avatar)'}
                  preserveAspectRatio="xMidYMid slice" filter={m.is_deceased ? 'url(#gp-gray)' : undefined} />
              ) : (
                <>
                  <rect x={PX} y={PY} width={ph} height={ph} fill={m.is_deceased ? DEAD.frame : '#f3eee4'} />
                  <text x={PX + ph / 2} y={PY + ph / 2 + (right ? 8 : 14)} textAnchor="middle" fontSize={right ? 24 : 40} fontWeight="500" fill={m.is_deceased ? '#3d3832' : '#201b17'}
                    fontFamily="Newsreader, Noto Serif, Georgia, serif">{initials(m.full_name).slice(-1)}</text>
                </>
              )}
              {/* Khung ảnh: viền đen mảnh, không hoa văn */}
              <rect x={PX} y={PY} width={ph} height={ph} fill="none" stroke={m.is_deceased ? '#5a554d' : '#141414'} strokeWidth={right ? 1.5 : 2} />
              <text x={tx} y={ty} textAnchor={anchor} fontSize="13.5" fontWeight="600" fill={m.is_deceased ? '#3d3832' : '#201b17'}>
                {lines.map((l, i) => <tspan key={i} x={tx} dy={i ? NAME_LH : 0}>{l}</tspan>)}
              </text>
              <text x={tx} y={ty + (lines.length - 1) * NAME_LH + 17} textAnchor={anchor} fontSize="11.5" fontWeight="500" fill={m.is_deceased ? '#4c443c' : '#4c443c'}>
                {roleLine(n, model.primaryParent(m) != null)}
              </text>
              <text x={tx} y={ty + (lines.length - 1) * NAME_LH + 32} textAnchor={anchor} fontSize="11" fill={m.is_deceased ? '#4c443c' : '#6b6156'}>
                {ageLine(m, thisYear)}
              </text>
              {/* Viền riêng của ô khi đang chọn, khớp kết quả tìm kiếm, hoặc là người đang ẩn */}
              {(sel || hit || !!m.is_hidden) && (
                <path d={cellPath(n, 1)} fill="none" stroke={sel || hit ? '#a81e24' : '#857a6d'} strokeWidth={sel ? 2.5 : 1.5}
                  strokeDasharray={m.is_hidden && !sel && !hit ? '5 4' : undefined} />
              )}
            </g>
          );
        })}
        {/* Viền thẻ và vạch ngăn giữa các ô, vẽ sau cùng để nằm trên nền ô */}
        <g aria-hidden="true" fill="none" stroke="#a89d8c" strokeWidth="1" pointerEvents="none">
          {units.map((u) => (
            <g key={u.key}>
              <rect x={u.x} y={u.y} width={u.w} height={u.h} rx="6" />
              {Array.from({ length: u.n - 1 }, (_, i) => <path key={i} stroke="#d8cfbf"
                d={right ? `M${u.x + 1},${u.y + (i + 1) * RH}H${u.x + u.w - 1}` : `M${u.x + (i + 1) * CW},${u.y + 1}V${u.y + u.h - 1}`} />)}
            </g>
          ))}
        </g>
        {/* Nút mở, thu gọn nhánh: vẽ sau viền thẻ để không bị viền đè lên */}
        {nodes.filter((n) => n.hasKids).map((n) => (
          <g key={`t${n.m.id}`} data-noexport className="cursor-pointer" transform={right ? `translate(${n.x + RW - 9},${n.y + RH / 2 - 9})` : `translate(${n.x + CW / 2 - 13},${n.y + CH - 9})`}
                  onClick={(e) => { e.stopPropagation(); onToggle(n.m.id); }} role="button"
                  aria-label={n.hiddenKids ? `Mở ${n.hiddenKids} người con` : 'Thu gọn nhánh'}>
                  <rect x="-10" y="-8" width="46" height="36" fill="transparent" />
                  <rect width="26" height="18" rx="4" fill={n.hiddenKids ? '#191919' : '#ffffff'} stroke="#5f5a52" />
                  <text x="13" y="13" textAnchor="middle" fontSize="11" fontWeight="600" fill={n.hiddenKids ? '#fff' : '#6b6a66'}>
                    {n.hiddenKids ? `+${n.hiddenKids}` : '−'}
                  </text>
                </g>
        ))}
      </g>
      {/* Cột đời cố định ở mép trái: chỉ trượt theo chiều dọc và co giãn theo mức zoom, nên kéo cây sang ngang vẫn biết đang ở đời nào. */}
      {rows.length > 0 && right && (
        <g aria-hidden="true" pointerEvents="none">
          {rows.map((r, i) => {
            const x = t.applyX(r.y - (COL_W - RW) / 2);
            const w = COL_W * t.k;
            return (
              <g key={r.y}>
                <rect x={x} y="0" width={w} height={GEN_H} fill={i % 2 ? '#ece5d8' : '#f6f1e8'} />
                {w >= 28 && <text x={x + w / 2} y={GEN_H / 2 + 4} textAnchor="middle" fontSize="12.5" fontWeight="600" fill="#4c443c">{w < 64 ? r.gen : `Đời ${r.gen}`}</text>}
              </g>
            );
          })}
          <line x1="-10" y1={GEN_H} x2="100000" y2={GEN_H} stroke="#d3cab9" />
        </g>
      )}
      {rows.length > 0 && !right && (
        <g aria-hidden="true" pointerEvents="none">
          {rows.map((r, i) => {
            const y = t.applyY(r.y - (ROW_H - CH) / 2);
            const h = ROW_H * t.k;
            return (
              <g key={r.y}>
                <rect x="0" y={y} width={GEN_W} height={h} fill={i % 2 ? '#ece5d8' : '#f6f1e8'} />
                {h >= 14 && (
                  <text x={GEN_W / 2} y={y + h / 2 + 4} textAnchor="middle" fontSize={h < 34 ? 11 : 12.5} fontWeight="600" fill="#4c443c">
                    {h < 34 ? r.gen : `Đời ${r.gen}`}
                  </text>
                )}
              </g>
            );
          })}
          <line x1={GEN_W} y1="-10" x2={GEN_W} y2="100000" stroke="#d3cab9" />
        </g>
      )}
    </svg>
  );
});

/** Cụm nút điều khiển đặt ở góc trên trái khung phả đồ: phóng to, thu nhỏ, vừa khung, toàn màn hình. */
export function TreeControls({ onZoom, onFit, fs, dir = 'down' }: { onZoom: (k: number) => void; onFit: () => void; fs: { on: boolean; toggle: () => void }; dir?: TreeDir }) {
  // Khung nhóm rộng 40px tính cả viền, bằng đúng nút toàn màn hình bên dưới
  const b = 'w-full h-10 inline-flex items-center justify-center text-ink cursor-pointer transition-colors hover:bg-accent-soft hover:text-accent';
  return (
    <div className={`absolute z-10 flex flex-col gap-2 no-print ${dir === 'right' ? 'left-3 top-[2.875rem]' : 'left-[4.25rem] top-3'}`} onClick={(e) => e.stopPropagation()}>
      <div className="w-10 flex flex-col rounded-lg border border-line-strong bg-surface shadow-sm overflow-hidden divide-y divide-line">
        <button type="button" className={b} aria-label="Phóng to" title="Phóng to" onClick={() => onZoom(1.3)}><Plus aria-hidden className="size-[18px]" /></button>
        <button type="button" className={b} aria-label="Thu nhỏ" title="Thu nhỏ" onClick={() => onZoom(1 / 1.3)}><Minus aria-hidden className="size-[18px]" /></button>
        <button type="button" className={b} aria-label="Vừa khung" title="Vừa khung" onClick={onFit}><Scan aria-hidden className="size-[18px]" /></button>
      </div>
      <FullscreenButton on={fs.on} onClick={fs.toggle} />
    </div>
  );
}
