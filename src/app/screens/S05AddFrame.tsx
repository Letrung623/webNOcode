import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import type { FrameDto, GroupSlug } from '../../shared/contract';
import { api, type ApiError } from '../api/client';
import { Header, useShell } from '../ui/shell';
import { codeSlug } from '../useProject';
import { t } from '../strings';

const T = t.themKhung;
const MAX_ZIP = 20 * 1024 * 1024;
type Field = 'ten' | 'moTa' | 'file';

export function S05AddFrame() {
  const navigate = useNavigate();
  const { toast } = useShell();
  const [group, setGroup] = useState<GroupSlug>('ban-hang');
  const [name, setName] = useState('');
  const [desc, setDesc] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [errors, setErrors] = useState<Partial<Record<Field, string>>>({});
  const [nextCode, setNextCode] = useState<string | null>(null);
  const [frames, setFrames] = useState<FrameDto[]>([]);
  const [saving, setSaving] = useState(false);

  const loadFrames = useCallback(() => {
    api.frames().then((f) => setFrames([...f].sort((a, b) => a.code.localeCompare(b.code)))).catch(() => {});
  }, []);
  useEffect(loadFrames, [loadFrames]);

  const loadCode = useCallback(() => {
    api.nextFrameCode(group).then((r) => setNextCode(r.code)).catch(() => setNextCode(null));
  }, [group]);
  useEffect(loadCode, [loadCode]);

  function pick(f: File | undefined) {
    if (!f) return;
    setFile(f);
    setErrors((e) => ({ ...e, file: !/\.zip$/i.test(f.name) ? T.loiZip : f.size > MAX_ZIP ? T.loiQuaLon : undefined }));
  }

  async function save() {
    const errs: Partial<Record<Field, string>> = {};
    if (!name.trim() || name.trim().length > 60) errs.ten = T.loiTen;
    if (!desc.trim() || desc.trim().length > 160) errs.moTa = T.loiMoTa;
    if (!file) errs.file = T.loiFile;
    else if (!/\.zip$/i.test(file.name)) errs.file = T.loiZip;
    else if (file.size > MAX_ZIP) errs.file = T.loiQuaLon;
    setErrors(errs);
    if (Object.keys(errs).length || !file) return;
    const form = new FormData();
    form.append('group', group);
    form.append('name', name.trim());
    form.append('description', desc.trim());
    form.append('file', file, file.name);
    setSaving(true);
    try {
      const frame = await api.createFrame(form);
      toast(T.daThem(frame.code));
      setName(''); setDesc(''); setFile(null); setErrors({});
      loadFrames();
      loadCode();
    } catch (e) {
      const err = e as ApiError;
      setErrors({ file: err.message });
      toast(err.message);
    } finally { setSaving(false); }
  }

  async function remove(f: FrameDto) {
    try {
      await api.deleteFrame(f.id);
      toast(T.daXoa(f.code));
      loadFrames();
      loadCode();
    } catch (e) { toast((e as ApiError).message); }
  }

  const icon = (g: GroupSlug) => t.groups.find((x) => x.slug === g)?.icon ?? '🗂️';
  const err = (f: Field, id: string) => errors[f] && <span className="loi-o" role="alert" data-id={id} data-feature="them-khung">{errors[f]}</span>;

  return (
    <section data-page data-id="trang-them-khung" data-feature="them-khung">
      <Header headerId="dau-trang-them-khung" logoId="logo-them-khung"
        back={{ id: 'nut-quay-lai-kho-khung', feature: 'them-khung', onClick: () => ((window.history.state as { idx?: number } | null)?.idx ? navigate(-1) : navigate('/du-an/moi/tao')) }}
        right={<span className="chu-phu" data-id="duong-dan-them-khung" data-feature="them-khung">{T.duongDan}</span>} />
      <div className="khu-them-khung khung-trang" data-id="khu-them-khung" data-feature="them-khung">
        <form className="the" data-id="form-them-khung" data-feature="them-khung" noValidate onSubmit={(e) => { e.preventDefault(); void save(); }}>
          <h2>{T.tieuDe}</h2>
          <p className="chu-phu" style={{ margin: '4px 0 16px' }}>{T.moTa}</p>
          <label className="nhan-o">{T.nhom}
            <select className="o-dien" data-id="chon-nhom-khung" data-feature="them-khung" value={group} onChange={(e) => setGroup(e.target.value as GroupSlug)}>
              {t.groups.map((g) => <option key={g.slug} value={g.slug}>{g.icon} {g.name}</option>)}
            </select></label>
          <label className="nhan-o">{T.ten}
            <input className="o-dien" placeholder={T.goiYTen} data-id="o-ten-khung" data-feature="them-khung" value={name} maxLength={80}
              onChange={(e) => { setName(e.target.value); setErrors((x) => ({ ...x, ten: undefined })); }} />
            {err('ten', 'loi-ten-khung')}</label>
          <label className="nhan-o">{T.moTaNgan}
            <input className="o-dien" placeholder={T.goiYMoTa} data-id="o-mo-ta-khung" data-feature="them-khung" value={desc} maxLength={200}
              onChange={(e) => { setDesc(e.target.value); setErrors((x) => ({ ...x, moTa: undefined })); }} />
            {err('moTa', 'loi-mo-ta-khung')}</label>
          <label className="o-tha" data-id="o-tha-khung" data-feature="them-khung"
            onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); pick(e.dataTransfer.files[0]); }}>
            <input type="file" accept=".zip" data-id="chon-file-khung" data-feature="them-khung" onChange={(e) => { pick(e.target.files?.[0]); e.target.value = ''; }} />
            <div className="bieu-tuong">🗂️</div><b>{T.file}</b>
            <div className="chu-phu" data-id="ten-file-khung" data-feature="them-khung">{file ? file.name : T.goiYFile}</div>
          </label>
          {err('file', 'loi-file-khung')}
          <div className="hang" style={{ marginTop: 14 }}>
            <span className="nhan" data-id="ma-khung-moi" data-feature="them-khung">{nextCode ? T.maSeLa(nextCode) : '…'}</span>
            <button className="nut" type="submit" disabled={saving} data-id="nut-luu-khung" data-feature="them-khung">{saving ? T.dangThem : T.themVaoKho}</button>
          </div>
        </form>
        <div className="the ds-khung" data-id="ds-khung-co-san" data-feature="them-khung">
          <h3>{T.khungDaCo}</h3>
          {frames.length === 0 && <p className="chu-phu">{T.chuaCoKhung}</p>}
          {frames.map((f) => (
            <div className="dong-file" key={f.id} data-id={`dong-khung-${codeSlug(f.code)}`} data-feature="them-khung">
              <span>{icon(f.group)}</span><span className="ten">{f.code} · {f.name}</span>
              <button type="button" title={T.xoaKhung} data-id={`nut-xoa-khung-${codeSlug(f.code)}`} data-feature="them-khung" onClick={() => void remove(f)}>✕</button>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
