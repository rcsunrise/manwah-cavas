import React from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft, AlertCircle, CloudCheck, Loader2, Monitor } from 'lucide-react';
import { SaveStatus } from '../../types/creativeCanvas';
import { setMobileViewOverride } from '../../hooks/useIsMobileView';

interface MobileChatHeaderProps {
  workspaceName: string;
  saveStatus?: SaveStatus;
  isOpenInOtherTab?: boolean;
  onSaveDraftNow?: () => void;
}

/** 手机端顶栏：只留返回、画布名、保存状态和“电脑版”切换，画布在后台照常保存 */
export const MobileChatHeader: React.FC<MobileChatHeaderProps> = ({
  workspaceName,
  saveStatus = 'saved',
  isOpenInOtherTab = false,
  onSaveDraftNow
}) => {
  const navigate = useNavigate();
  const failed = saveStatus === 'error' || saveStatus === 'save_failed' || saveStatus === 'restore_failed';
  const busy = saveStatus === 'saving' || saveStatus === 'cloud_loading';
  const pending = saveStatus === 'unsynced' || saveStatus === 'memory_only';

  return (
    <header className="shrink-0 z-50 bg-white/95 backdrop-blur-md border-b border-[#E5E0D8] pt-[env(safe-area-inset-top)] select-none">
      <div className="h-12 px-2 flex items-center gap-2">
        <button
          type="button"
          onClick={() => navigate('/manwah')}
          className="shrink-0 w-9 h-9 rounded-xl text-stone-700 active:bg-[#F9F5EF] flex items-center justify-center"
          aria-label="返回"
        >
          <ArrowLeft className="w-5 h-5" />
        </button>
        <div className="min-w-0 flex-1">
          <p className="text-[13px] font-serif font-bold text-[#2C2A29] truncate">视觉企划画布</p>
          <p className="text-[10px] text-stone-400 truncate">{workspaceName}</p>
        </div>
        <button
          type="button"
          onClick={onSaveDraftNow}
          disabled={!onSaveDraftNow || busy}
          className={`shrink-0 flex items-center gap-1 px-2 py-1 rounded-full border text-[11px] ${
            failed
              ? 'text-red-700 bg-red-50 border-red-200'
              : pending
              ? 'text-amber-800 bg-amber-50 border-amber-200'
              : 'text-emerald-700 bg-emerald-50 border-emerald-200'
          }`}
          aria-label="立即保存"
        >
          {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : failed || pending ? <AlertCircle className="w-3.5 h-3.5" /> : <CloudCheck className="w-3.5 h-3.5" />}
          {busy ? '保存中' : failed ? '保存失败' : pending ? '未保存' : '已保存'}
        </button>
        <button
          type="button"
          onClick={() => setMobileViewOverride('desktop')}
          className="shrink-0 w-9 h-9 rounded-xl text-stone-500 active:bg-[#F9F5EF] flex items-center justify-center"
          aria-label="切换到电脑版画布"
          title="切换到电脑版画布"
        >
          <Monitor className="w-4 h-4" />
        </button>
      </div>
      {isOpenInOtherTab && (
        <div className="px-3 py-1.5 text-[11px] text-amber-800 bg-amber-50 border-t border-amber-200 flex items-center gap-1.5">
          <AlertCircle className="w-3.5 h-3.5 shrink-0" />
          这张画布在另一个窗口也开着，两边会互相覆盖，建议只留一个
        </div>
      )}
    </header>
  );
};
