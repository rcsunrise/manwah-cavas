import React, { useEffect, useRef, useState } from 'react';
import { CheckCircle2, ChevronUp, Image as ImageIcon, Loader2, Maximize2, Minus, Plus, RotateCw, Sparkles, Upload, X } from 'lucide-react';
import {
  ProductImageNodeData,
  COFFEE_TABLE_SERIES_OPTIONS,
  SCENE_PREFERENCE_OPTIONS,
  LIVING_TIER_OPTIONS,
  DETAIL_SLOTS_MIN,
  DETAIL_SLOTS_MAX
} from '../../types/creativeCanvas';
import { toThumbnailUrl } from '../../utils/thumbnailUrl';
import { POSTER_COPY_LIMITS, detailSlotsOf } from '../../utils/posterCopy';

export interface MobileProduct {
  id: string;
  isMain: boolean;
  data: ProductImageNodeData;
}

interface MobileProductBarProps {
  products: MobileProduct[];
  /** 选了图：没有主产品图时做主产品（提取 DNA），已有就加为新产品 */
  onAddProduct: (file: File) => void;
  /** 可见区域太矮（键盘弹出）时只藏起顶部产品条，弹层照常 */
  hideBar?: boolean;
}

const thumb = (url?: string) => (url && url.startsWith('http') ? toThumbnailUrl(url) : url || '');

const statusLabel = (d: ProductImageNodeData): string | null => {
  if (d.status === 'uploading') return '上传中';
  if (d.status === 'analyzing' || d.dnaStatus === 'analyzing') return 'DNA 分析中';
  if (d.status === 'error' || d.dnaStatus === 'error') return '分析失败';
  if (d.templatePosterRunning) return '海报生成中';
  if (d.fabricPosterRunning) return '氛围海报生成中';
  return null;
};

/**
 * 手机端“当前产品”条：画布上的产品节点在手机上看不到，这里列出来，
 * 点开底部弹层做节点上的那些操作（搭配茶几、细节图、海报文案、出海报），回调全部复用节点自己的。
 */
export const MobileProductBar: React.FC<MobileProductBarProps> = ({ products, onAddProduct, hideBar = false }) => {
  const addInputRef = useRef<HTMLInputElement>(null);
  const detailInputRef = useRef<HTMLInputElement>(null);
  const pickSlotRef = useRef(0);
  const secondInputRef = useRef<HTMLInputElement>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [copyOpen, setCopyOpen] = useState(false);
  // AI 反推文案：正在反推哪一格（main / d0…）、出错信息
  const [aiBusy, setAiBusy] = useState<string | null>(null);
  const [aiError, setAiError] = useState<{ key: string; msg: string } | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const replaceInputRef = useRef<HTMLInputElement>(null);
  // 选图后压缩 + 上传要好几秒，节点出来之前先显示一个“上传中”占位
  const [pendingAdds, setPendingAdds] = useState(0);

  const visible = products.filter(p => p.data.imageUrl || p.data.status === 'uploading');
  const open = visible.find(p => p.id === openId) || null;

  const productKey = visible.map(p => p.id).join('|');
  useEffect(() => {
    setPendingAdds(0);
  }, [productKey]);
  useEffect(() => {
    if (!pendingAdds) return;
    const t = setTimeout(() => setPendingAdds(0), 60000);
    return () => clearTimeout(t);
  }, [pendingAdds]);

  // 弹层打开的产品被删了就关掉
  useEffect(() => {
    if (openId && !open) setOpenId(null);
  }, [openId, open]);

  const addInput = (
    <input
      ref={addInputRef}
      type="file"
      accept="image/*"
      className="hidden"
      onChange={e => {
        const f = e.target.files?.[0];
        if (f) {
          setPendingAdds(n => n + 1);
          onAddProduct(f);
        }
        e.target.value = '';
      }}
    />
  );

  if (visible.length === 0 && pendingAdds === 0) {
    // 和画布上空的“产品主图”节点一个样子：标题 + 待上传 + 虚线上传区
    return (
      <div className={`${hideBar ? 'hidden' : ''} shrink-0 px-3 py-2 bg-[#FDFBF7] border-b border-[#E5E0D8]`}>
        {addInput}
        <div className="rounded-2xl bg-white border border-[#E5E0D8] p-3">
          <div className="flex items-center justify-between mb-2">
            <div className="flex items-center gap-2">
              <div className="w-7 h-7 rounded-lg bg-[#F9F5EF] text-[#B28C5A] flex items-center justify-center border border-[#E5E0D8]/50">
                <ImageIcon className="w-4 h-4" />
              </div>
              <div>
                <p className="font-serif font-bold text-xs text-[#2C2A29]">产品主图</p>
                <p className="text-[10px] text-stone-400">未上传</p>
              </div>
            </div>
            <span className="text-[10px] text-stone-400 bg-stone-100 px-2 py-0.5 rounded-md border border-stone-200 font-medium">待上传</span>
          </div>
          <button
            type="button"
            onClick={() => addInputRef.current?.click()}
            className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl border-2 border-dashed border-[#E5E0D8] bg-[#FAF8F5] active:border-[#B28C5A] active:bg-[#F9F5EF] text-left"
          >
            <span className="shrink-0 w-9 h-9 rounded-full bg-white shadow-sm border border-[#E5E0D8] text-[#B28C5A] flex items-center justify-center">
              <Upload className="w-4 h-4" />
            </span>
            <span className="min-w-0">
              <span className="block text-xs font-bold text-[#2C2A29]">拍照或从相册上传产品主图</span>
              <span className="mt-0.5 inline-flex items-center gap-1 text-[10px] text-[#B28C5A] font-medium">
                <Sparkles className="w-3 h-3" />
                上传后自动提取立体 DNA
              </span>
            </span>
          </button>
        </div>
      </div>
    );
  }

  const d = open?.data;
  const detailSlots = detailSlotsOf(d?.detailImages);
  const copy = d?.posterCopy || {};
  const copyFilledCount =
    (copy.title?.trim() ? 1 : 0) +
    (copy.body?.trim() ? 1 : 0) +
    (copy.details || []).filter(x => x && (x.title?.trim() || x.desc?.trim())).length;
  const setDetailCopy = (i: number, key: 'title' | 'desc', value: string) => {
    const list = Array.isArray(copy.details) ? [...copy.details] : [];
    while (list.length <= i) list.push(null);
    list[i] = { ...(list[i] || {}), [key]: value };
    d?.onPosterCopyChange?.({ details: list });
  };
  const runAiCopy = async (key: string, target: { kind: 'main' } | { kind: 'detail'; index: number }) => {
    if (aiBusy || !d?.onPosterCopyFromImage) return;
    setAiBusy(key);
    setAiError(null);
    const err = await d.onPosterCopyFromImage(target);
    setAiBusy(null);
    if (err) setAiError({ key, msg: err });
  };
  const aiButton = (key: string, target: { kind: 'main' } | { kind: 'detail'; index: number }, compact: boolean) => (
    <button
      type="button"
      disabled={Boolean(aiBusy)}
      onClick={() => runAiCopy(key, target)}
      className="absolute right-1 top-1/2 -translate-y-1/2 flex items-center gap-1 rounded-md px-1.5 py-1 text-[11px] font-bold text-[#8C6F43] bg-[#F9F5EF] disabled:opacity-60"
    >
      {aiBusy === key ? <Loader2 className="w-3 h-3 animate-spin" /> : <Sparkles className="w-3 h-3" />}
      {!compact && (aiBusy === key ? '反推中' : 'AI 反推')}
    </button>
  );
  const aiOn = Boolean(d?.onPosterCopyFromImage);
  const field =
    'w-full rounded-lg border border-[#E5E0D8] bg-white px-2.5 py-2 text-[16px] text-[#2C2A29] placeholder:text-stone-300 focus:outline-none focus:border-[#B28C5A] resize-none';
  const smallField =
    'w-full rounded-md border border-[#E5E0D8] bg-white px-1.5 py-1 text-[16px] leading-tight text-[#2C2A29] placeholder:text-stone-300 focus:outline-none focus:border-[#B28C5A] resize-none';
  const dims = d?.dimensions?.width && d?.dimensions?.height ? `${d.dimensions.width}×${d.dimensions.height}` : null;
  const statusPill = (x: ProductImageNodeData) => {
    if (x.status === 'uploading')
      return <span className="flex items-center gap-1 text-[11px] text-amber-700 bg-amber-50 px-2 py-0.5 rounded-md font-medium border border-amber-200"><Loader2 className="w-3 h-3 animate-spin" /> 上传中</span>;
    if (x.status === 'error')
      return <span className="text-[11px] text-rose-600 bg-rose-50 px-2 py-0.5 rounded-md border border-rose-200 font-medium">上传失败</span>;
    if (x.status === 'analyzing' || x.dnaStatus === 'analyzing')
      return <span className="flex items-center gap-1 text-[11px] text-amber-700 bg-amber-50 px-2 py-0.5 rounded-md font-medium border border-amber-200"><Loader2 className="w-3 h-3 animate-spin" /> DNA分析中</span>;
    return <span className="flex items-center gap-1 text-[11px] text-emerald-600 bg-emerald-50 px-2 py-0.5 rounded-md font-medium border border-emerald-200"><CheckCircle2 className="w-3 h-3 text-emerald-500" /> 已就绪</span>;
  };

  return (
    <>
      <div className={`${hideBar ? 'hidden' : 'flex'} shrink-0 px-3 py-2 bg-[#FDFBF7] border-b border-[#E5E0D8] items-center gap-2 overflow-x-auto`}>
        {addInput}
        <span className="text-[11px] font-bold text-stone-500 shrink-0">产品</span>
        {visible.map(p => {
          const s = statusLabel(p.data);
          return (
            <button
              key={p.id}
              type="button"
              onClick={() => { setOpenId(p.id); setCopyOpen(false); }}
              className="relative shrink-0 flex items-center gap-1.5 pl-1 pr-2 py-1 rounded-xl border border-[#E5E0D8] bg-white active:bg-[#F9F5EF]"
            >
              <span className="relative w-9 h-9 rounded-lg overflow-hidden bg-[#FAF8F5]">
                {p.data.imageUrl && <img src={thumb(p.data.imageUrl)} alt="" className="w-full h-full object-cover" />}
                {s && (
                  <span className="absolute inset-0 bg-white/60 flex items-center justify-center">
                    <Loader2 className="w-4 h-4 text-[#B28C5A] animate-spin" />
                  </span>
                )}
              </span>
              <span className="text-left">
                <span className="block text-[11px] font-bold text-[#2C2A29] whitespace-nowrap">{p.isMain ? '主产品' : '产品'}</span>
                <span className="block text-[10px] text-stone-400 whitespace-nowrap">{s || '点开设置'}</span>
              </span>
              <ChevronUp className="w-3.5 h-3.5 text-stone-400" />
            </button>
          );
        })}
        {Array.from({ length: pendingAdds }).map((_, i) => (
          <span key={`pending-${i}`} className="shrink-0 flex items-center gap-1.5 px-2.5 py-2 rounded-xl border border-dashed border-[#B28C5A]/50 bg-white text-[11px] text-stone-500">
            <Loader2 className="w-4 h-4 text-[#B28C5A] animate-spin" />
            上传中
          </span>
        ))}
        <button
          type="button"
          onClick={() => addInputRef.current?.click()}
          className="shrink-0 w-11 h-11 rounded-xl border border-dashed border-[#B28C5A]/60 text-[#B28C5A] flex items-center justify-center active:bg-[#F9F5EF]"
          aria-label="添加产品图"
          title="添加产品图"
        >
          <Plus className="w-5 h-5" />
        </button>
      </div>

      {open && d && (
        <div className="fixed inset-0 z-[60] flex flex-col justify-end" role="dialog" aria-label="产品设置">
          <div className="absolute inset-0 bg-black/40" onClick={() => setOpenId(null)} />
          <div className="relative max-h-[88dvh] overflow-y-auto rounded-t-2xl bg-white pb-[calc(env(safe-area-inset-bottom)+12px)] shadow-2xl">
            {/* 头部：和画布节点一样的图标 + 标题 + 文件名 + 状态 */}
            <div className="sticky top-0 z-10 bg-white px-4 pt-2 pb-2.5 border-b border-[#E5E0D8]/60">
              <div className="mx-auto w-10 h-1 rounded-full bg-stone-300 mb-2" />
              <div className="flex items-center gap-2">
                <div className="shrink-0 w-8 h-8 rounded-lg bg-[#F9F5EF] text-[#B28C5A] flex items-center justify-center border border-[#E5E0D8]/50">
                  <ImageIcon className="w-4 h-4" />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="font-serif font-bold text-sm text-[#2C2A29]">{open.isMain ? '产品主图' : '产品图'}</p>
                  <p className="text-[11px] text-stone-400 truncate">{d.fileName || 'product_photo.jpg'}</p>
                </div>
                {statusPill(d)}
                <button type="button" onClick={() => setOpenId(null)} className="shrink-0 w-9 h-9 rounded-xl flex items-center justify-center text-stone-500 active:bg-[#F4EFE6]" aria-label="关闭">
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            <div className="px-4 pt-3 space-y-3">
              {/* 大图预览：尺寸 / 大小角标，点图看原图 */}
              {d.imageUrl && (
                <div className="relative w-full h-52 bg-stone-900/5 rounded-xl overflow-hidden border border-[#E5E0D8]/80 flex items-center justify-center">
                  <button type="button" onClick={() => setPreviewUrl(d.imageUrl || null)} className="w-full h-full" aria-label="放大查看">
                    <img src={thumb(d.imageUrl)} onError={e => { if (e.currentTarget.src !== d.imageUrl) e.currentTarget.src = d.imageUrl!; }} alt="" className="w-full h-full object-contain p-2" />
                  </button>
                  {dims && <span className="absolute bottom-2 left-2 px-1.5 py-0.5 rounded-md bg-black/60 text-white text-[10px] font-mono">{dims}</span>}
                  {d.fileSize && <span className="absolute bottom-2 right-2 px-1.5 py-0.5 rounded-md bg-black/60 text-white text-[10px] font-mono">{d.fileSize}</span>}
                  <div className="absolute top-2 right-2 flex gap-1.5">
                    <button type="button" onClick={() => setPreviewUrl(d.imageUrl || null)} className="px-2 py-1 rounded-lg bg-white/90 text-stone-800 text-[11px] font-medium flex items-center gap-1 shadow">
                      <Maximize2 className="w-3.5 h-3.5 text-[#B28C5A]" /> 放大
                    </button>
                    {open.isMain && d.onUpload && (
                      <button type="button" onClick={() => replaceInputRef.current?.click()} className="px-2 py-1 rounded-lg bg-[#B28C5A] text-white text-[11px] font-medium flex items-center gap-1 shadow">
                        <Upload className="w-3.5 h-3.5" /> 更换
                      </button>
                    )}
                  </div>
                  <input
                    ref={replaceInputRef}
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={e => {
                      const f = e.target.files?.[0];
                      if (f) d.onUpload?.(f);
                      e.target.value = '';
                    }}
                  />
                </div>
              )}

              {/* 这张产品图自己的 DNA / 是否企划对象 */}
              {(d.dnaStatus || d.isPlanTarget) && d.imageUrl && (
                <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-[#F9F5EF] border border-[#E5E0D8]/70 text-[11px]">
                  <span className="min-w-0 truncate text-stone-600">
                    {d.dnaStatus === 'analyzing' ? (
                      <span className="text-amber-700">DNA 提取中…</span>
                    ) : d.dnaStatus === 'error' ? (
                      <span className="text-rose-600">DNA 提取失败，点“重新分析”重试</span>
                    ) : d.dna ? (
                      <>
                        <span className="font-bold text-[#8C6F43]">DNA</span>{' '}
                        {[d.dna.primaryColor, d.dna.subcategory || d.dna.category].filter(Boolean).join(' · ')}
                      </>
                    ) : (
                      <span className="text-stone-400">{d.isMainProduct ? '主产品 · DNA 已提取' : '生成企划时自动提取 DNA'}</span>
                    )}
                  </span>
                  {d.isPlanTarget && <span className="shrink-0 px-1.5 py-0.5 rounded bg-[#B28C5A] text-white font-bold">企划对象</span>}
                </div>
              )}

              {d.onCoffeeTableSeriesChange && (
                <div className="flex items-center gap-2">
                  <span className="text-xs font-bold text-[#2C2A29] shrink-0">搭配茶几</span>
                  <div className="flex flex-1 rounded-xl border border-[#E5E0D8] overflow-hidden">
                    {COFFEE_TABLE_SERIES_OPTIONS.map(opt => {
                      const active = (d.coffeeTableSeries || '') === opt.id;
                      return (
                        <button
                          key={opt.id || 'random'}
                          type="button"
                          onClick={() => d.onCoffeeTableSeriesChange?.(opt.id)}
                          className={`flex-1 py-2 text-[13px] font-bold ${active ? 'bg-[#B28C5A] text-white' : 'bg-white text-stone-500'}`}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {d.onScenePreferenceChange && (
                <div className="flex items-center gap-2">
                  <span className="text-xs font-bold text-[#2C2A29] shrink-0">背景偏向</span>
                  <div className="flex flex-1 flex-col gap-1.5">
                    {[SCENE_PREFERENCE_OPTIONS, LIVING_TIER_OPTIONS].map((group, gi) => (
                      <div key={gi} className="flex rounded-xl border border-[#E5E0D8] overflow-hidden">
                        {group.map(opt => {
                          const active = (d.scenePreference || '') === opt.id;
                          return (
                            <button
                              key={opt.id || 'any'}
                              type="button"
                              aria-pressed={active}
                              onClick={() => d.onScenePreferenceChange?.(opt.id)}
                              className={`flex-1 py-2 text-[13px] font-bold ${active ? 'bg-[#B28C5A] text-white' : 'bg-white text-stone-500'}`}
                            >
                              {opt.label}
                            </button>
                          );
                        })}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* 海报文案：标题 + 正文，和节点上“填写文案”展开的内容一致 */}
              {d.onPosterCopyChange && copyOpen && (
                <div className="space-y-1.5">
                  <p className="text-xs font-bold text-[#2C2A29]">海报文案 <span className="font-normal text-stone-400">选填，空着由 AI 写</span></p>
                  <div className="relative">
                    <input
                      className={`${field} ${aiOn ? 'pr-20' : ''}`}
                      value={copy.title || ''}
                      maxLength={aiOn ? 40 : POSTER_COPY_LIMITS.title}
                      placeholder={aiOn ? `标题（≤${POSTER_COPY_LIMITS.title} 字）或写特点再反推` : `标题（≤${POSTER_COPY_LIMITS.title} 字，如“曜境”）`}
                      onChange={e => d.onPosterCopyChange?.({ title: e.target.value })}
                    />
                    {aiOn && aiButton('main', { kind: 'main' }, false)}
                  </div>
                  {Array.from((copy.title || '').trim()).length > POSTER_COPY_LIMITS.title && (
                    <p className="text-[11px] text-amber-600">标题超过 {POSTER_COPY_LIMITS.title} 字：点「AI 反推」按这些特点写文案；不反推只用前 {POSTER_COPY_LIMITS.title} 个字</p>
                  )}
                  {aiError?.key === 'main' && <p className="text-[11px] text-red-500">{aiError.msg}</p>}
                  <textarea
                    className={field}
                    rows={2}
                    value={copy.body || ''}
                    placeholder={`正文：第一行副标题（≤${POSTER_COPY_LIMITS.subtitle} 字），第二行灵感小字（≤${POSTER_COPY_LIMITS.inspiration} 字）`}
                    onChange={e => d.onPosterCopyChange?.({ body: e.target.value })}
                  />
                </div>
              )}

              {d.onDetailImageUpload && (
                <section>
                  <input
                    ref={detailInputRef}
                    type="file"
                    accept="image/*"
                    multiple
                    className="hidden"
                    onChange={e => {
                      const files = Array.from(e.target.files || []).filter(f => f.type.startsWith('image/'));
                      let slot = pickSlotRef.current;
                      const total = Math.min(DETAIL_SLOTS_MAX, Math.max(detailSlots.length, slot + files.length));
                      if (total > detailSlots.length) d.onDetailSlotsChange?.(total);
                      for (const f of files) {
                        if (slot >= DETAIL_SLOTS_MAX) break;
                        d.onDetailImageUpload?.(slot, f);
                        slot += 1;
                      }
                      e.target.value = '';
                    }}
                  />
                  <div className="flex items-center justify-between mb-1.5">
                    <p className="text-xs font-bold text-[#2C2A29]">
                      细节图 <span className="font-normal text-stone-400">{detailSlots.filter(Boolean).length}/{detailSlots.length} · 海报底部 {detailSlots.length} 格</span>
                    </p>
                    <div className="flex items-center gap-1">
                      {d.onPosterCopyChange && (
                        <button
                          type="button"
                          onClick={() => setCopyOpen(v => !v)}
                          className={`h-8 px-2 rounded-lg border text-[12px] font-bold whitespace-nowrap ${copyOpen ? 'border-[#B28C5A] text-[#8C6F43] bg-[#F9F5EF]' : 'border-[#E5E0D8] text-stone-600 bg-white'}`}
                        >
                          {copyOpen ? '收起文案' : copyFilledCount ? `文案 ${copyFilledCount}` : '填写文案'}
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={detailSlots.length <= DETAIL_SLOTS_MIN}
                        onClick={() => d.onDetailSlotsChange?.(detailSlots.length - 1)}
                        className="w-8 h-8 rounded-lg border border-[#E5E0D8] bg-white text-stone-600 flex items-center justify-center disabled:opacity-30"
                        aria-label="减少一格"
                      >
                        <Minus className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        disabled={detailSlots.length >= DETAIL_SLOTS_MAX}
                        onClick={() => d.onDetailSlotsChange?.(detailSlots.length + 1)}
                        className="w-8 h-8 rounded-lg border border-[#E5E0D8] bg-white text-stone-600 flex items-center justify-center disabled:opacity-30"
                        aria-label="增加一格"
                      >
                        <Plus className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    {detailSlots.map((url, i) => (
                      <div key={i} className="flex flex-col gap-1">
                        <div className="relative aspect-square">
                          <button
                            type="button"
                            onClick={() => { pickSlotRef.current = i; detailInputRef.current?.click(); }}
                            className={`w-full h-full rounded-xl overflow-hidden border ${url ? 'border-[#E5E0D8]' : 'border-dashed border-[#E5E0D8] bg-[#FAF8F5]'}`}
                            aria-label={url ? `更换细节 ${i + 1}` : `添加细节 ${i + 1}`}
                          >
                            {url ? (
                              <img src={thumb(url)} onError={e => { if (e.currentTarget.src !== url) e.currentTarget.src = url; }} alt="" className="w-full h-full object-cover" />
                            ) : (
                              <span className="w-full h-full flex flex-col items-center justify-center text-stone-400">
                                <Plus className="w-5 h-5" />
                                <span className="text-[11px]">细节 {i + 1}</span>
                              </span>
                            )}
                            {url?.startsWith('blob:') && (
                              <span className="absolute inset-0 bg-white/50 flex items-center justify-center">
                                <Loader2 className="w-5 h-5 text-[#B28C5A] animate-spin" />
                              </span>
                            )}
                          </button>
                          {url && (
                            <button
                              type="button"
                              onClick={() => d.onDetailImageRemove?.(i)}
                              className="absolute top-1 right-1 w-6 h-6 rounded-full bg-black/60 text-white flex items-center justify-center"
                              aria-label={`移除细节 ${i + 1}`}
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                        {copyOpen && d.onPosterCopyChange && (
                          <>
                            <div className="relative">
                              <input
                                className={`${smallField} ${aiOn ? 'pr-7' : ''}`}
                                value={copy.details?.[i]?.title || ''}
                                maxLength={aiOn ? 30 : POSTER_COPY_LIMITS.detailTitle}
                                placeholder={aiOn ? '标题或特点' : '标题'}
                                onChange={e => setDetailCopy(i, 'title', e.target.value)}
                              />
                              {aiOn && aiButton(`d${i}`, { kind: 'detail', index: i }, true)}
                            </div>
                            {aiError?.key === `d${i}` && <p className="text-[10px] text-red-500 leading-tight">{aiError.msg}</p>}
                            <textarea
                              className={smallField}
                              rows={2}
                              value={copy.details?.[i]?.desc || ''}
                              maxLength={POSTER_COPY_LIMITS.detailDesc}
                              placeholder="正文"
                              onChange={e => setDetailCopy(i, 'desc', e.target.value)}
                            />
                          </>
                        )}
                      </div>
                    ))}
                  </div>
                  <p className="mt-1 text-[11px] text-stone-400">空着的格子由 AI 从主图里裁细节</p>
                </section>
              )}

              {/* 单椅功能海报：第二张整图（同款另一种状态）+ 启动按钮，固定走双场景版式 */}
              {d.onSecondImageUpload && d.imageUrl && (
                <section>
                  <input
                    ref={secondInputRef}
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={e => {
                      const f = Array.from(e.target.files || []).find(x => x.type.startsWith('image/'));
                      if (f) d.onSecondImageUpload?.(f);
                      e.target.value = '';
                    }}
                  />
                  <p className="text-xs font-bold text-[#2C2A29] mb-1.5">
                    单椅功能海报 <span className="font-normal text-stone-400">左右双场景 · 出 2 张图约 ￥1</span>
                  </p>
                  <div className="flex items-stretch gap-2">
                    <div className="relative w-24 shrink-0 aspect-square">
                      <button
                        type="button"
                        onClick={() => secondInputRef.current?.click()}
                        className={`w-full h-full rounded-xl overflow-hidden border ${d.secondImage ? 'border-[#E5E0D8]' : 'border-dashed border-[#E5E0D8] bg-[#FAF8F5]'}`}
                        aria-label={d.secondImage ? '更换第二张整图' : '添加第二张整图'}
                      >
                        {d.secondImage ? (
                          <img src={thumb(d.secondImage)} onError={e => { if (d.secondImage && e.currentTarget.src !== d.secondImage) e.currentTarget.src = d.secondImage; }} alt="" className="w-full h-full object-cover" />
                        ) : (
                          <span className="w-full h-full flex flex-col items-center justify-center text-stone-400">
                            <Plus className="w-5 h-5" />
                            <span className="text-[11px]">第二张整图</span>
                          </span>
                        )}
                        {d.secondImage?.startsWith('blob:') && (
                          <span className="absolute inset-0 bg-white/50 flex items-center justify-center">
                            <Loader2 className="w-5 h-5 text-[#B28C5A] animate-spin" />
                          </span>
                        )}
                      </button>
                      {d.secondImage && (
                        <button
                          type="button"
                          onClick={() => d.onSecondImageRemove?.()}
                          className="absolute top-1 right-1 w-6 h-6 rounded-full bg-black/60 text-white flex items-center justify-center"
                          aria-label="移除第二张整图"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                    <div className="flex-1 min-w-0 flex flex-col justify-between gap-2">
                      <p className="text-[11px] leading-snug text-stone-400">同款另一种状态的整图（功能位打开 / 有人坐着），做右侧第二张画面</p>
                      <button
                        type="button"
                        disabled={d.templatePosterRunning || !d.secondImage || d.secondImage.startsWith('blob:')}
                        onClick={() => { d.onSingleChairPoster?.(); setOpenId(null); }}
                        className="flex items-center justify-center gap-1.5 py-2.5 rounded-xl bg-[#8C6F43] text-white text-[13px] font-bold active:bg-[#7A5F38] disabled:opacity-50"
                      >
                        {d.templatePosterRunning ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
                        {d.templatePosterRunning ? '海报生成中' : '单椅功能海报'}
                      </button>
                    </div>
                  </div>
                </section>
              )}

              {/* 底部：上传时间 + 出图操作，和节点底栏同一组按钮 */}
              <div className="pt-2.5 border-t border-[#E5E0D8]/40">
                <p className="text-[11px] text-stone-400 mb-2">{d.uploadedAt ? `上传时间：${d.uploadedAt}` : ''}</p>
                <div className="grid grid-cols-2 gap-2">
                  {d.onTemplatePoster && (
                    <button
                      type="button"
                      disabled={d.templatePosterRunning || !d.imageUrl}
                      onClick={() => { d.onTemplatePoster?.(); setOpenId(null); }}
                      className="col-span-2 flex items-center justify-center gap-2 py-3 rounded-xl bg-[#B28C5A] text-white text-sm font-bold active:bg-[#8C6F43] disabled:opacity-60"
                    >
                      {d.templatePosterRunning ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
                      {d.templatePosterRunning ? '海报生成中' : '4/3 产品海报'}
                    </button>
                  )}
                  {d.onFabricPoster && (
                    <button
                      type="button"
                      disabled={d.fabricPosterRunning || !d.imageUrl}
                      onClick={() => { d.onFabricPoster?.(); setOpenId(null); }}
                      className="flex items-center justify-center gap-1.5 py-2.5 rounded-xl border border-[#B28C5A]/50 text-[#8C6F43] text-[13px] font-bold active:bg-[#FAF6EF] disabled:opacity-60"
                    >
                      {d.fabricPosterRunning ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
                      {d.fabricPosterRunning ? '氛围海报生成中' : '氛围海报'}
                    </button>
                  )}
                  {d.onReanalyze && (
                    <button
                      type="button"
                      onClick={() => d.onReanalyze?.()}
                      className="flex items-center justify-center gap-1.5 py-2.5 rounded-xl bg-[#F9F5EF] text-[#B28C5A] text-[13px] font-bold active:bg-[#F2EBDC]"
                    >
                      <RotateCw className="w-4 h-4" />
                      重新分析
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {previewUrl && (
        <div className="fixed inset-0 z-[70] bg-black/90 flex flex-col" role="dialog" aria-label="产品图大图">
          <div className="flex justify-end p-3 pt-[calc(env(safe-area-inset-top)+12px)]">
            <button type="button" onClick={() => setPreviewUrl(null)} className="w-10 h-10 rounded-full bg-white/10 text-white flex items-center justify-center" aria-label="关闭大图">
              <X className="w-5 h-5" />
            </button>
          </div>
          <div className="flex-1 min-h-0 flex items-center justify-center p-3" onClick={() => setPreviewUrl(null)}>
            <img src={previewUrl} alt="" className="max-w-full max-h-full object-contain" />
          </div>
        </div>
      )}
    </>
  );
};
