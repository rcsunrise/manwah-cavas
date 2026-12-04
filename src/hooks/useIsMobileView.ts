import { useEffect, useState } from 'react';

/**
 * 手机端视图判断：窄屏（< 768px）或触屏手机（粗指针 + 短边 < 600px）。
 * 可用 ?view=chat / ?view=desktop 强制指定，记在 sessionStorage 里，本标签页内一直有效。
 */
const OVERRIDE_KEY = 'creative-canvas:view-override';
const QUERY = '(max-width: 767px), (pointer: coarse) and (max-device-width: 600px)';

type ViewOverride = 'chat' | 'desktop' | null;

const readOverride = (): ViewOverride => {
  if (typeof window === 'undefined') return null;
  try {
    const q = new URLSearchParams(window.location.search).get('view');
    if (q === 'chat' || q === 'desktop') {
      sessionStorage.setItem(OVERRIDE_KEY, q);
      return q;
    }
    if (q === 'auto') {
      sessionStorage.removeItem(OVERRIDE_KEY);
      return null;
    }
    const saved = sessionStorage.getItem(OVERRIDE_KEY);
    return saved === 'chat' || saved === 'desktop' ? saved : null;
  } catch {
    return null;
  }
};

const matchesMobile = () =>
  typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia(QUERY).matches;

export const setMobileViewOverride = (v: ViewOverride) => {
  try {
    if (v) sessionStorage.setItem(OVERRIDE_KEY, v);
    else sessionStorage.removeItem(OVERRIDE_KEY);
  } catch {}
  window.dispatchEvent(new Event('creative-canvas:view-override'));
};

export function useIsMobileView(): boolean {
  const [override, setOverride] = useState<ViewOverride>(readOverride);
  const [isMobile, setIsMobile] = useState<boolean>(matchesMobile);

  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return;
    const mql = window.matchMedia(QUERY);
    const onChange = () => setIsMobile(mql.matches);
    onChange();
    mql.addEventListener?.('change', onChange);
    const onOverride = () => setOverride(readOverride());
    window.addEventListener('creative-canvas:view-override', onOverride);
    return () => {
      mql.removeEventListener?.('change', onChange);
      window.removeEventListener('creative-canvas:view-override', onOverride);
    };
  }, []);

  if (override === 'chat') return true;
  if (override === 'desktop') return false;
  return isMobile;
}

/** 非 Hook 版本：当前是否按手机端处理（含 ?view / 本标签页记下的切换） */
export const isMobileViewNow = (): boolean => {
  const o = readOverride();
  if (o === 'chat') return true;
  if (o === 'desktop') return false;
  return matchesMobile();
};
