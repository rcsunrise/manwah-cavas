import { useEffect, useState } from 'react';

/**
 * 手机上真正看得见的区域（visualViewport）：弹出键盘、浏览器底部工具栏都会让它变小。
 * 100vh / 100dvh 在 iOS 上不随键盘缩，底部输入框会被键盘或工具栏盖住，所以手机布局按它定高。
 */
export function useVisualViewport(enabled: boolean): { height: number; top: number } | null {
  const read = () => {
    const vv = typeof window !== 'undefined' ? window.visualViewport : null;
    return vv ? { height: Math.round(vv.height), top: Math.round(vv.offsetTop) } : null;
  };
  const [box, setBox] = useState(read);

  useEffect(() => {
    const vv = window.visualViewport;
    if (!enabled || !vv) return;
    let raf = 0;
    const update = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        const next = read();
        setBox(prev => (prev && next && prev.height === next.height && prev.top === next.top ? prev : next));
      });
    };
    update();
    vv.addEventListener('resize', update);
    vv.addEventListener('scroll', update);
    return () => {
      cancelAnimationFrame(raf);
      vv.removeEventListener('resize', update);
      vv.removeEventListener('scroll', update);
    };
  }, [enabled]);

  return enabled ? box : null;
}
