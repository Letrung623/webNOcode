import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { api, ApiError } from '../api/client';
import { Header, useShell } from '../ui/shell';
import { t } from '../strings';

const T = t.batDau;

export function S01Start() {
  const { settings, setSettings, toast } = useShell();
  const navigate = useNavigate();
  const location = useLocation();
  const input = useRef<HTMLInputElement>(null);
  const [key, setKey] = useState('');
  const [empty, setEmpty] = useState(false);
  const [saving, setSaving] = useState(false);
  /** The last attempt was rejected: show it even if an older valid key is still stored (AC-02). */
  const [rejected, setRejected] = useState(false);

  useEffect(() => {
    if ((location.state as { focusKey?: boolean } | null)?.focusKey) input.current?.focus();
  }, [location.state]);

  async function save() {
    if (!key.trim()) { setEmpty(true); input.current?.focus(); return; }
    setEmpty(false);
    setSaving(true);
    try {
      setSettings(await api.saveKey(key.trim()));
      setRejected(false);
      setKey('');
      toast(T.daLuuKey);
    } catch (e) {
      const err = e as ApiError;
      if (err.code === 'KEY_REJECTED') setRejected(true);
      else if (err.code === 'PROVIDER_UNREACHABLE' || err.code === 'NETWORK') toast(T.khongKiemTraDuoc);
      else toast(err.message);
    } finally {
      setSaving(false);
    }
  }

  const status = rejected ? 'invalid' : settings.api_key_status;
  const chip = status === 'valid' && settings.last4 ? T.daCoKey(settings.last4) : status === 'invalid' ? T.keyHong : T.chuaCoKey;

  return (
    <section data-page data-id="trang-bat-dau" data-feature="bat-dau">
      <Header headerId="dau-trang-bat-dau" logoId="logo-bat-dau"
        right={<span className="chu-phu" data-id="loi-chao-bat-dau" data-feature="chung">{T.loiChao}</span>} />
      <div className="man-giua" data-id="vung-bat-dau" data-feature="bat-dau">
        <span className="nhan" data-id="nhan-khong-code" data-feature="bat-dau">{T.nhan}</span>
        <h1 data-id="tieu-de-bat-dau" data-feature="bat-dau">{T.tieuDe}</h1>
        <p className="chu-phu" data-id="mo-ta-bat-dau" data-feature="bat-dau">{T.moTa}</p>
        <div className="the o-key" data-id="o-key-ai" data-feature="nhap-key">
          <div className="hang-gian">
            <b data-id="tieu-de-key" data-feature="nhap-key">{T.tieuDeKey}</b>
            <span className={`nhan${status === 'valid' ? '' : ' nhan-cho'}${status === 'invalid' ? ' nhan-loi' : ''}`}
              data-id="trang-thai-key" data-feature="nhap-key" data-status={status}>{chip}</span>
          </div>
          <p className="chu-phu" data-id="mo-ta-key" data-feature="nhap-key">{T.moTaKey}</p>
          <form className="hang" onSubmit={(e) => { e.preventDefault(); void save(); }}>
            <input ref={input} className="o-dien" type="password" autoComplete="off" placeholder={T.goiYKey}
              data-id="o-nhap-key" data-feature="nhap-key" value={key}
              onChange={(e) => { setKey(e.target.value); if (e.target.value) setEmpty(false); }} />
            <button className="nut" type="submit" disabled={saving} data-id="nut-luu-key" data-feature="nhap-key">
              {saving ? T.dangKiemTra : T.luu}</button>
          </form>
          {empty && <p className="loi-o" data-id="loi-nhap-key" data-feature="nhap-key" role="alert">{T.chuaDanKey}</p>}
        </div>
        <div className="cap-the" data-id="cap-the-bat-dau" data-feature="bat-dau">
          <button className="the-lon" type="button" data-id="nut-create-website" data-feature="bat-dau" onClick={() => navigate('/bat-dau-tao')}>
            <span className="bieu-tuong">✨</span>
            <h3>{T.createTieuDe}</h3>
            <span className="chu-phu">{T.createMoTa}</span>
          </button>
          <button className="the-lon bi-khoa" type="button" disabled data-id="nut-update-website" data-feature="bat-dau">
            <span className="hang-gian"><span className="bieu-tuong">🛠️</span><span className="nhan nhan-cho">{T.sapRaMat}</span></span>
            <h3>{T.updateTieuDe}</h3>
            <span className="chu-phu">{T.updateMoTa}</span>
          </button>
        </div>
      </div>
    </section>
  );
}
