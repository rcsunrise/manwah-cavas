import React, { useEffect, useRef, useState } from 'react';
import { Camera, ChevronUp, Loader2, Plus, RotateCw, Sparkles, X } from 'lucide-react';
import {
  ProductImageNodeData,
  COFFEE_TABLE_SERIES_OPTIONS,
  DETAIL_SLOTS_MIN,
  DETAIL_SLOTS_MAX
} from '../../types/creativeCanvas';
import { toThumbnailUrl } from '../../utils/thumbnailUrl';
import { POSTER_COPY_LIMITS } from '../../utils/posterCopy';

export interface MobileProduct {
  id: string;
  isMain: boolean;
  data: ProductImageNodeData;
}

interface MobileProductBarProps {
  products: MobileProduct[];
  /** 选了图：没有主产品图时做主产品（提取 DNA），已有就加为新产品 */
  onAddProduct: (file: File) => void;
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
export const MobileProductBar: React.FC<MobileProductBarProps> = ({ products, onAddProduct }) => {
  const addInputRef = useRef<HTMLInputElement>(null);
  const detailInputRef = useRef<HTMLInputElement>(null);
  const pickSlotRef = useRef(0);
  const [openId, setOpenId] = useState<string | null>(null);
  const [copyOpen, setCopyOpen] = useState(false);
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
    return (
      <div className="shrink-0 px-3 py-2 bg-[#FDFBF7] border-b border-[#E5E0D8]">
        {addInput}
        <button
          type="button"
          onClick={() => addInputRef.current?.click()}
          className="w-full flex items-center justify-center gap-2 py-2.5 rounded-xl bg-[#B28C5A] text-white text-sm font-bold active:bg-[#8C6F43]"
        >
          <Camera className="w-4 h-4" />
          拍照或从相册上传产品主图
        </button>
      </div>
    );
  }

  const d = open?.data;
  const detailSlots: Array<string | null> = (() => {
    const list = Array.isArray(d?.detailImages) ? d!.detailImages!.slice(0, DETAIL_SLOTS_MAX) : [];
    while (list.length < DETAIL_SLOTS_MIN) list.push(null);
    return list;
  })();
  const copy = d?.posterCopy || {};
  const field =
    'w-full rounded-lg border border-[#E5E0D8] bg-white px-2.5 py-2 text-[16px] text-[#2C2A29] placeholder:text-stone-300 focus:outline-none focus:border-[#B28C5A] resize-none';

  return (
    <>
      <div className="shrink-0 px-3 py-2 bg-[#FDFBF7] border-b border-[#E5E0D8] flex items-center gap-2 overflow-x-auto">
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
          <div className="relative max-h-[85dvh] overflow-y-auto rounded-t-2xl bg-[#FDFBF7] pb-[calc(env(safe-area-inset-bottom)+12px)] shadow-2xl">
            <div className="sticky top-0 z-10 bg-[#FDFBF7] px-4 pt-2 pb-3 border-b border-[#E5E0D8]">
              <div className="mx-auto w-10 h-1 rounded-full bg-stone-300 mb-2" />
              <div className="flex items-center gap-3">
                <img src={thumb(d.imageUrl)} alt="" className="w-14 h-14 rounded-xl object-cover border border-[#E5E0D8] bg-white" />
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-bold text-[#2C2A29]">{open.isMain ? '主产品' : '产品'}</p>
                  <p className="text-[11px] text-stone-400 truncate">{statusLabel(d) || d.fileName || '已就绪'}</p>
                </div>
                <button type="button" onClick={() => setOpenId(null)} className="w-9 h-9 rounded-xl flex items-center justify-center text-stone-500 active:bg-[#F4EFE6]" aria-label="关闭">
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            <div className="px-4 pt-3 space-y-4">
              {d.onCoffeeTableSeriesChange && (
                <section>
                  <p className="text-xs font-bold text-[#2C2A29] mb-1.5">
                    搭配茶几 <span className="font-normal text-stone-400">选系列就从该系列真实茶几里匹配</span>
                  </p>
                  <div className="flex rounded-xl border border-[#E5E0D8] overflow-hidden">
                    {COFFEE_TABLE_SERIES_OPTIONS.map(opt => {
                      const active = (d.coffeeTableSeries || '') === opt.id;
                      return (
                        <button
                          key={opt.id || 'random'}
                          type="button"
                          onClick={() => d.onCoffeeTableSeriesChange?.(opt.id)}
                          className={`flex-1 py-2.5 text-[13px] font-bold ${active ? 'bg-[#B28C5A] text-white' : 'bg-white text-stone-500'}`}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                </section>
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
                      <button
                        type="button"
                        disabled={detailSlots.length <= DETAIL_SLOTS_MIN}
                        onClick={() => d.onDetailSlotsChange?.(detailSlots.length - 1)}
                        className="w-8 h-8 rounded-lg border border-[#E5E0D8] bg-white text-stone-600 disabled:opacity-30"
                        aria-label="减少一格"
                      >−</button>
                      <button
                        type="button"
                        disabled={detailSlots.length >= DETAIL_SLOTS_MAX}
                        onClick={() => d.onDetailSlotsChange?.(detailSlots.length + 1)}
                        className="w-8 h-8 rounded-lg border border-[#E5E0D8] bg-white text-stone-600 disabled:opacity-30"
                        aria-label="增加一格"
                      >+</button>
                    </div>
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    {detailSlots.map((url, i) => (
                      <div key={i} className="relative aspect-square">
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
                    ))}
                  </div>
                  <p className="mt-1 text-[11px] text-stone-400">空着的格子由 AI 从主图里裁细节</p>
                </section>
              )}

              {d.onPosterCopyChange && (
                <section>
                  <button type="button" onClick={() => setCopyOpen(v => !v)} className="text-xs font-bold text-[#8C6F43]">
                    {copyOpen ? '收起海报文案' : '填写海报文案（选填，空着由 AI 写）'}
                  </button>
                  {copyOpen && (
                    <div className="mt-2 space-y-2">
                      <input
                        className={field}
                        value={copy.title || ''}
                        maxLength={POSTER_COPY_LIMITS.title}
                        placeholder={`标题（≤${POSTER_COPY_LIMITS.title} 字）`}
                        onChange={e => d.onPosterCopyChange?.({ title: e.target.value })}
                      />
                      <textarea
                        className={field}
                        rows={3}
                        value={copy.body || ''}
                        placeholder={`第一行副标题（≤${POSTER_COPY_LIMITS.subtitle} 字），第二行灵感小字（≤${POSTER_COPY_LIMITS.inspiration} 字）`}
                        onChange={e => d.onPosterCopyChange?.({ body: e.target.value })}
                      />
                    </div>
                  )}
                </section>
              )}

              <section className="grid grid-cols-2 gap-2 pt-1">
                {d.onTemplatePoster && (
                  <button
                    type="button"
                    disabled={d.templatePosterRunning || !d.imageUrl}
                    onClick={() => { d.onTemplatePoster?.(); setOpenId(null); }}
                    className="col-span-2 flex items-center justify-center gap-2 py-3 rounded-xl bg-[#B28C5A] text-white text-sm font-bold active:bg-[#8C6F43] disabled:opacity-60"
                  >
                    {d.templatePosterRunning ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
                    {d.templatePosterRunning ? '海报生成中' : '生成 4/3 产品海报'}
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
                    氛围海报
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
              </section>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
