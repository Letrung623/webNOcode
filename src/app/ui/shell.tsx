import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router';
import type { SettingsDto } from '../../shared/contract';
import { api } from '../api/client';
import { t } from '../strings';

interface Shell {
  settings: SettingsDto;
  setSettings(s: SettingsDto): void;
  refreshSettings(): Promise<void>;
  toast(text: string): void;
  /** Opens the shared popup #o-chua-co-key (BR-04). */
  openNoKey(): void;
  /** True when AI actions may run; otherwise opens the popup and returns false. */
  requireKey(): boolean;
}

const Ctx = createContext<Shell | null>(null);

export function useShell(): Shell {
  const s = useContext(Ctx);
  if (!s) throw new Error('useShell outside ShellProvider');
  return s;
}

export function ShellProvider({ initial, children }: { initial: SettingsDto; children: ReactNode }) {
  const [settings, setSettings] = useState(initial);
  const [toastText, setToastText] = useState<string | null>(null);
  const [toastShown, setToastShown] = useState(false);
  const [noKey, setNoKey] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const settingsRef = useRef(settings);
  settingsRef.current = settings;

  const toast = useCallback((text: string) => {
    setToastText(text);
    setToastShown(true);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setToastShown(false), 2600);
  }, []);

  const refreshSettings = useCallback(async () => {
    try { setSettings(await api.settings()); } catch { /* keep the last known status */ }
  }, []);

  const openNoKey = useCallback(() => {
    setNoKey(true);
    void refreshSettings();
  }, [refreshSettings]);

  const requireKey = useCallback(() => {
    if (settingsRef.current.api_key_status === 'valid') return true;
    setNoKey(true);
    return false;
  }, []);

  const value = useMemo<Shell>(
    () => ({ settings, setSettings, refreshSettings, toast, openNoKey, requireKey }),
    [settings, refreshSettings, toast, openNoKey, requireKey],
  );

  return (
    <Ctx.Provider value={value}>
      {children}
      {noKey && <NoKeyPopup onClose={() => setNoKey(false)} />}
      <div className={`thong-bao${toastShown ? ' hien' : ''}`} data-id="thong-bao-chung" data-feature="chung" role="status">
        {toastText}
      </div>
    </Ctx.Provider>
  );
}

function NoKeyPopup({ onClose }: { onClose(): void }) {
  const navigate = useNavigate();
  return (
    <div className="o-bat-len" data-id="o-chua-co-key" data-feature="nhap-key">
      <div className="the">
        <div className="hang-gian"><h3>{t.khongCoKey.tieuDe}</h3>
          <button className="nut-tron" type="button" data-id="nut-dong-chua-co-key" data-feature="nhap-key" onClick={onClose}>{t.common.dong}</button></div>
        <p className="chu-phu" style={{ margin: '8px 0 18px' }}>{t.khongCoKey.moTa}</p>
        <button className="nut" type="button" data-id="nut-ve-nhap-key" data-feature="nhap-key"
          onClick={() => { onClose(); navigate('/', { state: { focusKey: true } }); }}>{t.khongCoKey.veNhapKey}</button>
      </div>
    </div>
  );
}

/** Generic confirm / form popup in the mockup's `.o-bat-len` style. Closes on Escape. */
export function Popup({ id, feature, onClose, children }: { id: string; feature: string; onClose(): void; children: ReactNode }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="o-bat-len" data-id={id} data-feature={feature} onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="the">{children}</div>
    </div>
  );
}

export function Header({ headerId, logoId, back, left, right }: {
  headerId: string; logoId: string; back?: { id: string; feature: string; onClick(): void }; left?: ReactNode; right?: ReactNode;
}) {
  return (
    <header className="dau-trang" data-id={headerId} data-feature="chung">
      <div className="hang-gian">
        <div className="hang">
          {back && <button className="nut-phu" type="button" data-id={back.id} data-feature={back.feature} onClick={back.onClick}>{t.common.quayLai}</button>}
          <div className="logo-chu" data-id={logoId} data-feature="chung">web<b>NO</b>code</div>
          {left}
        </div>
        {right}
      </div>
    </header>
  );
}
