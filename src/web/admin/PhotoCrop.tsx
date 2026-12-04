import { useEffect, useRef, useState } from 'react';
import { ImageUp, Minus, Pencil, Plus } from 'lucide-react';
import { api, fileUrl, shrinkImage } from '../lib/api.ts';
import { Button, Modal, Spinner, cx, useToast } from '../components/ui.tsx';
import { PHOTO_RATIO } from '../../shared/site.ts';

// Ảnh chân dung của thành viên: tải lên, cắt theo đúng khung vuông mà phả đồ và trang chi tiết dùng, rồi mới lưu.
// Ảnh gốc được giữ riêng (photo_original_file_id) để lần sau cắt lại từ ảnh đầy đủ, không phải từ bản đã cắt.

const VIEW_W = 280;
const VIEW_H = Math.round(VIEW_W / PHOTO_RATIO);
/** Bản cắt xuất ra: đủ nét cho trang chi tiết và khi in phả đồ */
const OUT_W = 760;
const MAX_ZOOM = 4;

type Crop = { zoom: number; x: number; y: number };

/** Hộp thoại cắt ảnh: kéo để di chuyển, cuộn hoặc thanh trượt để phóng to. Khung cắt cố định, ảnh luôn phủ kín khung. */
function Cropper({ src, onCancel, onDone }: { src: string; onCancel: () => void; onDone: (blob: Blob) => Promise<void> }) {
  const [img, setImg] = useState<HTMLImageElement | null>(null);
  const [failed, setFailed] = useState(false);
  const [c, setC] = useState<Crop>({ zoom: 1, x: 0, y: 0 });
  const [saving, setSaving] = useState(false);
  const drag = useRef<{ px: number; py: number; x: number; y: number } | null>(null);
  const frame = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = new Image();
    el.onload = () => { setImg(el); setC({ zoom: 1, x: 0, y: 0 }); };
    el.onerror = () => setFailed(true);
    el.src = src;
  }, [src]);

  // Tỉ lệ nhỏ nhất để ảnh phủ kín khung; zoom là số lần so với mức đó
  const base = img ? Math.max(VIEW_W / img.naturalWidth, VIEW_H / img.naturalHeight) : 1;
  const size = (zoom: number) => ({ w: (img?.naturalWidth ?? 0) * base * zoom, h: (img?.naturalHeight ?? 0) * base * zoom });
  /** x, y là độ lệch của tâm ảnh so với tâm khung. Giữ trong giới hạn để không lộ nền trống. */
  const clamp = (n: Crop): Crop => {
    const zoom = Math.min(MAX_ZOOM, Math.max(1, n.zoom));
    const { w, h } = size(zoom);
    const mx = Math.max(0, (w - VIEW_W) / 2);
    const my = Math.max(0, (h - VIEW_H) / 2);
    return { zoom, x: Math.min(mx, Math.max(-mx, n.x)), y: Math.min(my, Math.max(-my, n.y)) };
  };
  const zoomTo = (zoom: number) => setC((p) => { const k = Math.min(MAX_ZOOM, Math.max(1, zoom)) / p.zoom; return clamp({ zoom: p.zoom * k, x: p.x * k, y: p.y * k }); });

  // Cuộn chuột để phóng to. Gắn bằng addEventListener vì cần passive: false để chặn trang cuộn theo.
  useEffect(() => {
    const el = frame.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => { e.preventDefault(); setC((p) => { const z = Math.min(MAX_ZOOM, Math.max(1, p.zoom * (e.deltaY < 0 ? 1.08 : 1 / 1.08))); const k = z / p.zoom; return clamp({ zoom: z, x: p.x * k, y: p.y * k }); }); };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [img]); // eslint-disable-line react-hooks/exhaustive-deps

  const onKey = (e: React.KeyboardEvent) => {
    const step = e.shiftKey ? 20 : 6;
    const move: Record<string, [number, number]> = { ArrowLeft: [step, 0], ArrowRight: [-step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] };
    if (move[e.key]) { e.preventDefault(); setC((p) => clamp({ ...p, x: p.x + move[e.key][0], y: p.y + move[e.key][1] })); }
    else if (e.key === '+' || e.key === '=') { e.preventDefault(); zoomTo(c.zoom * 1.1); }
    else if (e.key === '-') { e.preventDefault(); zoomTo(c.zoom / 1.1); }
  };

  const confirm = async () => {
    if (!img) return;
    setSaving(true);
    try {
      const { w, h } = size(c.zoom);
      const k = img.naturalWidth / w; // điểm ảnh gốc trên mỗi điểm hiển thị
      const sw = VIEW_W * k;
      const sh = VIEW_H * k;
      const sx = (w / 2 - c.x - VIEW_W / 2) * k;
      const sy = (h / 2 - c.y - VIEW_H / 2) * k;
      // Không phóng lớn hơn phần ảnh gốc đang có
      const ow = Math.round(Math.min(OUT_W, sw));
      const canvas = document.createElement('canvas');
      canvas.width = ow;
      canvas.height = Math.round(ow / PHOTO_RATIO);
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Trình duyệt không cắt được ảnh.');
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(img, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, 'image/jpeg', 0.9));
      if (!blob) throw new Error('Trình duyệt không cắt được ảnh.');
      await onDone(blob);
    } finally {
      setSaving(false);
    }
  };

  const { w, h } = size(c.zoom);
  return (
    <Modal open onClose={saving ? () => {} : onCancel} title="Cắt ảnh chân dung" width="max-w-md"
      footer={<>
        <Button type="button" variant="ghost" onClick={onCancel} disabled={saving}>Hủy</Button>
        <Button type="button" variant="primary" onClick={confirm} loading={saving} disabled={!img}>Dùng ảnh này</Button>
      </>}>
      <p className="text-sm text-ink-2">Kéo ảnh để đặt khuôn mặt vào giữa khung. Khung này là đúng phần sẽ hiện trên phả đồ và trang chi tiết.</p>
      <div ref={frame} tabIndex={0} role="group" aria-label="Khung cắt ảnh. Dùng phím mũi tên để di chuyển, phím cộng trừ để phóng to thu nhỏ." onKeyDown={onKey}
        className="relative mx-auto mt-4 touch-none select-none overflow-hidden rounded-lg bg-sunken ring-1 ring-line-strong cursor-grab active:cursor-grabbing focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
        style={{ width: VIEW_W, height: VIEW_H }}
        onPointerDown={(e) => { (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); drag.current = { px: e.clientX, py: e.clientY, x: c.x, y: c.y }; }}
        onPointerMove={(e) => { const d = drag.current; if (d) setC((p) => clamp({ ...p, x: d.x + e.clientX - d.px, y: d.y + e.clientY - d.py })); }}
        onPointerUp={() => { drag.current = null; }} onPointerCancel={() => { drag.current = null; }}>
        {failed ? <p className="absolute inset-0 flex items-center justify-center p-4 text-center text-sm text-danger">Không mở được ảnh này. Hãy tải ảnh khác.</p>
          : !img ? <span className="absolute inset-0 flex items-center justify-center"><Spinner /></span>
          : <img src={img.src} alt="" draggable={false} className="pointer-events-none absolute max-w-none"
              style={{ width: w, height: h, left: VIEW_W / 2 - w / 2 + c.x, top: VIEW_H / 2 - h / 2 + c.y }} />}
        {/* Lưới một phần ba, giúp canh mắt vào đường trên */}
        {img && <span aria-hidden className="pointer-events-none absolute inset-0 bg-[linear-gradient(to_right,transparent_33.2%,rgb(255_255_255/0.45)_33.2%,rgb(255_255_255/0.45)_33.5%,transparent_33.5%,transparent_66.5%,rgb(255_255_255/0.45)_66.5%,rgb(255_255_255/0.45)_66.8%,transparent_66.8%),linear-gradient(to_bottom,transparent_33.2%,rgb(255_255_255/0.45)_33.2%,rgb(255_255_255/0.45)_33.5%,transparent_33.5%,transparent_66.5%,rgb(255_255_255/0.45)_66.5%,rgb(255_255_255/0.45)_66.8%,transparent_66.8%)]" />}
      </div>
      <div className="mx-auto mt-4 flex items-center gap-2" style={{ maxWidth: VIEW_W + 96 }}>
        <Button type="button" size="sm" variant="ghost" aria-label="Thu nhỏ" disabled={!img || c.zoom <= 1} onClick={() => zoomTo(c.zoom / 1.15)} icon={<Minus aria-hidden />} />
        <input type="range" min={1} max={MAX_ZOOM} step={0.01} value={c.zoom} disabled={!img} aria-label="Mức phóng to"
          onChange={(e) => zoomTo(Number(e.target.value))} className="h-11 min-w-0 flex-1 accent-[var(--color-accent)]" />
        <Button type="button" size="sm" variant="ghost" aria-label="Phóng to" disabled={!img || c.zoom >= MAX_ZOOM} onClick={() => zoomTo(c.zoom * 1.15)} icon={<Plus aria-hidden />} />
      </div>
    </Modal>
  );
}

/** Ô ảnh chân dung trong form thành viên. value: bản đã cắt; original: ảnh gốc để cắt lại. */
export function MemberPhoto({ value, original, onChange }: {
  value: number | null; original: number | null;
  onChange: (v: { photo: number | null; original: number | null }) => void;
}) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [drag, setDrag] = useState(false);
  // file: ảnh vừa chọn, chưa tải lên. Không có file: đang cắt lại ảnh gốc đã lưu.
  const [crop, setCrop] = useState<{ src: string; file?: File } | null>(null);

  const pick = async (file?: File) => {
    if (!file) return;
    if (!file.type.startsWith('image/')) { toast('Chỉ nhận file ảnh.', 'error'); return; }
    setBusy(true);
    try {
      const small = await shrinkImage(file);
      setCrop({ src: URL.createObjectURL(small), file: small });
    } catch (e: any) {
      toast(e.message, 'error');
    } finally {
      setBusy(false);
    }
  };
  const close = () => { if (crop?.file) URL.revokeObjectURL(crop.src); setCrop(null); };
  const done = async (blob: Blob) => {
    try {
      // Ảnh mới: lưu cả ảnh gốc. Cắt lại: chỉ thay bản cắt, ảnh gốc giữ nguyên.
      const orig = crop?.file ? (await api.upload(crop.file)).id : original ?? value;
      const cut = await api.upload(blob, 'chan-dung.jpg');
      onChange({ photo: cut.id, original: orig });
      close();
    } catch (e: any) {
      toast(e.message, 'error');
    }
  };

  return (
    <div className={cx('flex items-center gap-4 rounded-xl p-2 -m-2 transition-colors', drag && 'bg-accent-soft ring-2 ring-accent/40')}
      onDragOver={(e) => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)}
      onDrop={(e) => { e.preventDefault(); setDrag(false); pick(e.dataTransfer.files?.[0]); }}>
      <div className="relative shrink-0">
        <div className="flex w-24 items-center justify-center overflow-hidden rounded-lg border border-line bg-sunken" style={{ aspectRatio: PHOTO_RATIO }}>
          {busy ? <Spinner /> : value ? <img src={fileUrl(value)} alt="" className="h-full w-full object-cover" /> : <span className="px-1 text-center text-xs text-ink-3">Kéo ảnh vào</span>}
        </div>
        {value && !busy && (
          <button type="button" aria-label="Cắt lại ảnh" title="Cắt lại ảnh" onClick={() => setCrop({ src: fileUrl(original ?? value) })}
            className="absolute -bottom-2 -right-2 inline-flex size-9 items-center justify-center rounded-lg border border-line-strong bg-surface text-ink shadow-sm transition-colors hover:bg-sunken focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent pointer-coarse:size-11">
            <Pencil aria-hidden className="size-4" />
          </button>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <label title="Bấm để chọn hoặc kéo thả ảnh vào đây" className="inline-flex h-9 cursor-pointer items-center gap-2 rounded-lg border border-line-strong bg-surface px-3 text-sm font-medium text-ink transition-colors hover:bg-sunken focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-accent pointer-coarse:h-11">
          <ImageUp aria-hidden className="size-4" />
          {value ? 'Đổi ảnh' : 'Tải ảnh'}
          <input type="file" accept="image/*" className="sr-only" onChange={(e) => { pick(e.target.files?.[0]); e.target.value = ''; }} />
        </label>
        {value && <Button type="button" size="sm" variant="ghost" onClick={() => onChange({ photo: null, original: null })}>Gỡ</Button>}
        <p className="basis-full text-sm text-ink-3">Sau khi chọn ảnh, bạn cắt khung rồi mới lưu.</p>
      </div>
      {crop && <Cropper src={crop.src} onCancel={close} onDone={done} />}
    </div>
  );
}
