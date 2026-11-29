import { useEffect, useState } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router';
import type { SettingsDto } from '../shared/contract';
import { api } from './api/client';
import { ShellProvider } from './ui/shell';
import { S01Start } from './screens/S01Start';
import { S02Direction } from './screens/S02Direction';
import { S03Create } from './screens/S03Create';
import { S04Workspace } from './screens/S04Workspace';
import { S05AddFrame } from './screens/S05AddFrame';
import { S06Spec } from './screens/S06Spec';
import { t } from './strings';

/** Shown while the in-page API boots (PGlite loads from IndexedDB, a few seconds on first visit). */
function Boot({ failed }: { failed: boolean }) {
  return (
    <div className="man-giua man-mo" data-id="man-dang-mo" data-feature="chung">
      <div className="logo-chu">web<b>NO</b>code</div>
      <p className="chu-phu">{failed ? t.common.khongMoDuoc : t.common.dangMo}</p>
      {!failed && <div className="vong-quay" aria-hidden="true" />}
    </div>
  );
}

export function App() {
  const [settings, setSettings] = useState<SettingsDto | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    api.settings().then(setSettings).catch((e) => { console.error(e); setFailed(true); });
  }, []);

  if (!settings) return <Boot failed={failed} />;
  return (
    <BrowserRouter basename={import.meta.env.BASE_URL.replace(/\/$/, '') || '/'}>
      <ShellProvider initial={settings}>
        <Routes>
          <Route path="/" element={<S01Start />} />
          <Route path="/bat-dau-tao" element={<S02Direction />} />
          <Route path="/du-an/:id/tao" element={<S03Create />} />
          <Route path="/du-an/:id/ban-lam-viec" element={<S04Workspace />} />
          <Route path="/du-an/:id/trien-khai" element={<S06Spec />} />
          <Route path="/khung/them" element={<S05AddFrame />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </ShellProvider>
    </BrowserRouter>
  );
}
