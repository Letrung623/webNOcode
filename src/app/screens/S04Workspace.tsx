import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import type { BuiltinPartDto, CustomPartDto, EditOp, Feature, VersionDto } from '../../shared/contract';
import { api, isKeyError, saveBlob, type ApiError } from '../api/client';
import { canRetry, useConversation } from '../chat/useConversation';
import { ChatLog, RetryButton } from '../chat/ChatLog';
import { SitePreview, type PreviewHandlers } from '../preview/Preview';
import type { PreviewMode, SelectionInfo } from '../preview/protocol';
import { Header, Popup, useShell } from '../ui/shell';
import { projectPath, useProject } from '../useProject';
import { slugify } from '../slug';
import { t } from '../strings';

const T = t.banLamViec;
type PartRef = { source: 'builtin' | 'custom'; id: string };

const isTextTarget = (el: EventTarget | null) =>
  el instanceof HTMLElement && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName));

export function S04Workspace() {
  const navigate = useNavigate();
  const { toast, requireKey, openNoKey } = useShell();
  const { project, setProject } = useProject('ban-lam-viec', 'tao');
  const [features, setFeatures] = useState<Feature[]>([]);
  const [canUndo, setCanUndo] = useState(false);
  const [rev, setRev] = useState(0);
  const [mode, setMode] = useState<PreviewMode>('test');
  const [phone, setPhone] = useState(false);
  const [highlight, setHighlight] = useState<string | null>(null);
  const [selection, setSelection] = useState<SelectionInfo | null>(null);
  const [aiText, setAiText] = useState('');
  const [aiBusy, setAiBusy] = useState(false);
  const [chatOpen, setChatOpen] = useState(false);
  const [chatText, setChatText] = useState('');
  const [khoOpen, setKhoOpen] = useState(false);
  const [tab, setTab] = useState<'co-san' | 'cua-toi'>('co-san');
  const [builtin, setBuiltin] = useState<BuiltinPartDto[]>([]);
  const [custom, setCustom] = useState<CustomPartDto[]>([]);
  const [taoPhanOpen, setTaoPhanOpen] = useState(false);
  const [moTaPhan, setMoTaPhan] = useState('');
  const [partBusy, setPartBusy] = useState(false);
  const [deleting, setDeleting] = useState<Feature | null>(null);
  const [taiVeOpen, setTaiVeOpen] = useState(false);
  const dragged = useRef<PartRef | null>(null);
  const editLock = useRef(false);
  const khungXem = useRef<HTMLDivElement>(null);
  const id = project?.id ?? null;

  useEffect(() => {
    if (!project) return;
    setFeatures(project.features);
    setCanUndo(project.can_undo);
  }, [project]);

  const applyVersion = useCallback((v: VersionDto) => {
    setFeatures(v.features);
    setCanUndo(v.can_undo);
    setRev((r) => r + 1);
  }, []);

  const { view, send, retry, reload: reloadChat } = useConversation(id, 'create_ui', {
    onFeatures: setFeatures,
    onSite: () => setRev((r) => r + 1),
    onProject: setProject,
  });

  useEffect(() => { api.builtinParts().then(setBuiltin).catch(() => {}); }, []);
  useEffect(() => { if (id) api.parts(id).then(setCustom).catch(() => {}); }, [id]);

  const edit = useCallback(async (op: EditOp, done?: string) => {
    if (!id || editLock.current) return;
    editLock.current = true;
    try {
      applyVersion(await api.edit(id, op));
      if (done) toast(done);
    } catch (e) { toast((e as ApiError).message); }
    finally { editLock.current = false; }
  }, [id, applyVersion, toast]);

  const undo = useCallback(async () => {
    if (!id || editLock.current) return;
    editLock.current = true;
    try {
      applyVersion(await api.undo(id));
      toast(T.daHoanTac);
    } catch (e) {
      const err = e as ApiError;
      if (err.code === 'NOTHING_TO_UNDO') { setCanUndo(false); toast(T.khongConHoanTac); } else toast(err.message);
    } finally { editLock.current = false; }
  }, [id, applyVersion, toast]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'z' && !isTextTarget(e.target)) {
        e.preventDefault();
        if (canUndo) void undo();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [canUndo, undo]);

  const handlers: PreviewHandlers = {
    onSelection: (s) => setSelection(s.ids.length ? s : null),
    onEdit: (op) => void edit(op, op.op === 'duplicate' ? t.suaNho.daNhanDoi : op.op === 'delete' ? t.suaNho.daXoaPhan : op.op === 'set_color' ? t.suaNho.daDoiMau : undefined),
    onPartDrop: (parent_id, before_id) => {
      const part = dragged.current;
      dragged.current = null;
      if (part) void edit({ op: 'insert_part', target_ids: [], payload: { part, parent_id, before_id } }, T.daThemPhan);
    },
    onUndo: () => { if (canUndo) void undo(); },
    onToast: toast,
  };

  async function sendAiEdit() {
    if (!id || !selection || aiBusy) return;
    if (!aiText.trim()) { toast(T.chuaGoYeuCau); return; }
    if (!requireKey()) return;
    setAiBusy(true);
    toast(T.aiDangSua);
    try {
      applyVersion(await api.aiEdit(id, { target_ids: selection.ids, request: aiText.trim() }));
      setAiText('');
      toast(T.aiSuaXong);
    } catch (e) {
      if (isKeyError(e)) openNoKey(); else toast((e as ApiError).message);
    } finally { setAiBusy(false); }
  }

  async function createPart() {
    if (!id || partBusy) return;
    if (!moTaPhan.trim()) return;
    if (!requireKey()) return;
    setPartBusy(true);
    toast(T.aiDangTaoPhan);
    try {
      const part = await api.createPartAi(id, moTaPhan.trim());
      setCustom((c) => [...c, part]);
      setMoTaPhan('');
      setTaoPhanOpen(false);
      toast(T.daTaoPhan(part.name));
    } catch (e) {
      if (isKeyError(e)) openNoKey(); else toast((e as ApiError).message);
    } finally { setPartBusy(false); }
  }

  async function importPart(file: File | undefined) {
    if (!id || !file) return;
    if (!/\.zip$/i.test(file.name)) { toast(T.khongPhaiPhan); return; }
    if (!requireKey()) return;
    setPartBusy(true);
    try {
      const part = await api.importPart(id, file);
      setCustom((c) => [...c, part]);
      setTab('cua-toi');
      toast(T.daThemPhanFile(part.name));
    } catch (e) {
      const err = e as ApiError;
      if (isKeyError(err)) openNoKey(); else toast(err.code === 'NOT_A_PART' ? T.khongPhaiPhan : err.message);
    } finally { setPartBusy(false); }
  }

  async function downloadPart(part: CustomPartDto) {
    if (!id) return;
    const file = `${slugify(part.name, 'phan')}.zip`;
    toast(T.dangTaiPhan(file));
    try { saveBlob(await api.downloadPart(id, part.id), file); } catch (e) { toast((e as ApiError).message); }
  }

  async function confirmDeleteFeature() {
    if (!id || !deleting) return;
    const f = deleting;
    try {
      applyVersion(await api.deleteFeature(id, f.id));
      setDeleting(null);
      if (highlight === f.id) setHighlight(null);
      toast(T.daXoaChucNang(f.ten));
      void reloadChat(id);
    } catch (e) { toast((e as ApiError).message); }
  }

  async function sendChat() {
    const text = chatText.trim();
    if (!id || !text || view.running) return;
    if (!requireKey()) return;
    setChatText('');
    if ((await send(id, text)) === 'no-key') setChatText(text);
  }

  const slug = project?.slug ?? 'du-an';
  const xong = features.filter((f) => f.trang_thai === 'xong').sort((a, b) => a.thu_tu - b.thu_tu);

  async function downloadZip() {
    if (!id) return;
    const file = `giao-dien-${slug}.zip`;
    toast(T.dangTaiZip(file));
    try { saveBlob(await api.exportZip(id), file); } catch (e) { toast((e as ApiError).message); }
  }

  async function carryToSpec() {
    if (!id) return;
    try {
      await api.attachSite(id);
      navigate(projectPath(id, 'trien-khai'));
    } catch (e) { toast((e as ApiError).message); }
  }

  const boxW = khungXem.current?.clientWidth ?? 1000;
  const boxH = khungXem.current?.clientHeight ?? 600;
  const r = selection?.rect;
  const aiBoxStyle = r
    ? { position: 'absolute' as const, marginTop: 0, zIndex: 6, width: 'min(420px, calc(100% - 16px))',
        top: Math.max(8, Math.min(r.bottom + 8, boxH - 150)), left: Math.max(8, Math.min(r.left, boxW - 428)) }
    : undefined;

  return (
    <section data-page data-id="trang-ban-lam-viec" data-feature="danh-sach-chuc-nang che-do-thu che-do-sua tai-ve">
      <Header headerId="dau-trang-ban-lam-viec" logoId="logo-ban-lam-viec"
        back={{ id: 'nut-quay-lai-tao', feature: 'chung', onClick: () => navigate(id ? projectPath(id, 'tao-giao-dien') : '/du-an/moi/tao') }}
        left={<span className="chu-phu" data-id="ten-du-an" data-feature="chung">· {project?.name ?? ''}</span>}
        right={<button className="nut" type="button" data-id="nut-tai-ve" data-feature="tai-ve" disabled={!project?.has_site} onClick={() => setTaiVeOpen(true)}>{T.taiVe}</button>} />

      <div className="ban-lam-viec" data-id="ban-lam-viec" data-feature="danh-sach-chuc-nang che-do-thu che-do-sua">
        <aside className="muc-luc" data-id="muc-luc" data-feature="danh-sach-chuc-nang">
          <h4>{T.chucNang}</h4>
          {xong.map((f, i) => (
            <div className="dong-muc" key={f.id} data-id={`dong-muc-${f.id}`} data-feature="danh-sach-chuc-nang">
              <input type="radio" name="noi-bat" id={`nb-${f.id}`} checked={highlight === f.id} onChange={() => setHighlight(f.id)}
                data-id={`chon-nb-${f.id}`} data-feature="danh-sach-chuc-nang" />
              <label className="nut-muc" htmlFor={`nb-${f.id}`} data-id={`nut-muc-${f.id}`} data-feature="danh-sach-chuc-nang"
                onClick={(e) => { if (highlight === f.id) { e.preventDefault(); setHighlight(null); } }}>
                <span className="so">{i + 1}</span>{f.ten}</label>
              <button className="nut-xoa-muc" type="button" title={T.xoaChucNang} data-id={`nut-xoa-${f.id}`} data-feature="danh-sach-chuc-nang"
                onClick={() => setDeleting(f)}>✕</button>
            </div>
          ))}
          <input type="radio" name="noi-bat" id="nb-tat" checked={highlight === null} onChange={() => setHighlight(null)} data-id="chon-nb-tat" data-feature="danh-sach-chuc-nang" />
          <label className="nut-muc nut-bo" htmlFor="nb-tat" data-id="nut-bo-noi-bat" data-feature="danh-sach-chuc-nang"><span className="so">✕</span>{T.boNoiBat}</label>
          <p className="chu-phu" data-id="goi-y-muc-luc" data-feature="danh-sach-chuc-nang">{T.goiYMucLuc}</p>
        </aside>

        <main className="vung-xem" data-id="vung-xem" data-feature="che-do-thu che-do-sua">
          <div className="hang-gian thanh-xem" data-id="thanh-xem" data-feature="che-do-thu che-do-sua">
            <div className="hang">
              <div className="cong-tac" data-id="cong-tac-che-do" data-feature="che-do-thu che-do-sua">
                <input type="radio" name="che-do" id="che-do-thu" checked={mode === 'test'} onChange={() => { setMode('test'); setKhoOpen(false); }} data-id="chon-che-do-thu" data-feature="che-do-thu" />
                <label htmlFor="che-do-thu" data-id="nut-che-do-thu" data-feature="che-do-thu">{T.thu}</label>
                <input type="radio" name="che-do" id="che-do-sua" checked={mode === 'edit'} onChange={() => setMode('edit')} data-id="chon-che-do-sua" data-feature="che-do-sua" />
                <label htmlFor="che-do-sua" data-id="nut-che-do-sua" data-feature="che-do-sua">{T.sua}</label>
              </div>
              <div className="cong-tac" data-id="cong-tac-thiet-bi" data-feature="che-do-thu">
                <input type="radio" name="thiet-bi" id="xem-may-tinh" checked={!phone} onChange={() => setPhone(false)} data-id="chon-may-tinh" data-feature="che-do-thu" />
                <label htmlFor="xem-may-tinh" data-id="nut-may-tinh" data-feature="che-do-thu">💻</label>
                <input type="radio" name="thiet-bi" id="xem-dien-thoai" checked={phone} onChange={() => setPhone(true)} data-id="chon-dien-thoai" data-feature="che-do-thu" />
                <label htmlFor="xem-dien-thoai" data-id="nut-dien-thoai" data-feature="che-do-thu">📱</label>
              </div>
            </div>
            <div className="hang">
              <button className="nut-phu chi-khi-sua" type="button" disabled={!canUndo} data-id="nut-hoan-tac" data-feature="che-do-sua" onClick={() => void undo()}>{T.hoanTac}</button>
              <button className="nut chi-khi-sua" type="button" data-id="nut-them-phan" data-feature="che-do-sua" onClick={() => setKhoOpen(true)}>{T.themPhan}</button>
            </div>
          </div>

          <div className="khung-xem" data-id="khung-xem" data-feature="che-do-thu che-do-sua" ref={khungXem}>
            {project && (project.has_site
              ? <SitePreview base={`/projects/${project.id}/site/`} version={rev} mode={mode} highlight={highlight} handlers={handlers} />
              : <p className="chu-phu xem-trong">{T.chuaCoGiaoDien}</p>)}
            {selection && mode === 'edit' && (
              <div className="o-ai-canh chi-khi-sua khoi" style={aiBoxStyle} data-id="o-ai-canh" data-feature="che-do-sua">
                <b>{T.aiCanhTieuDe}</b>
                <div className="chu-phu" data-id="nhan-dang-chon" data-feature="che-do-sua">{T.dangChon(selection.label, selection.ids.length)}</div>
                <form className="hang" onSubmit={(e) => { e.preventDefault(); void sendAiEdit(); }}>
                  <input className="o-dien" placeholder={T.goiYAiCanh} value={aiText} onChange={(e) => setAiText(e.target.value)} data-id="o-nhap-ai-canh" data-feature="che-do-sua" />
                  <button className="nut" type="submit" disabled={aiBusy} data-id="nut-gui-ai-canh" data-feature="che-do-sua">{T.suaNut}</button>
                </form>
              </div>
            )}
          </div>
        </main>
      </div>

      {khoOpen && (
        <aside className="kho-phan" data-id="kho-phan" data-feature="che-do-sua">
          <div className="hang-gian">
            <h3>{T.khoPhan}</h3>
            <button className="nut-tron" type="button" data-id="nut-dong-kho-phan" data-feature="che-do-sua" onClick={() => setKhoOpen(false)}>{t.common.dong}</button>
          </div>
          <div className="cong-tac" data-id="tab-kho-phan" data-feature="che-do-sua">
            <input type="radio" name="tab-kho" id="tab-co-san" checked={tab === 'co-san'} onChange={() => setTab('co-san')} data-id="chon-tab-co-san" data-feature="che-do-sua" />
            <label htmlFor="tab-co-san" data-id="nut-tab-co-san" data-feature="che-do-sua">{T.coSan}</label>
            <input type="radio" name="tab-kho" id="tab-cua-toi" checked={tab === 'cua-toi'} onChange={() => setTab('cua-toi')} data-id="chon-tab-cua-toi" data-feature="che-do-sua" />
            <label htmlFor="tab-cua-toi" data-id="nut-tab-cua-toi" data-feature="che-do-sua">{T.cuaToi}</label>
          </div>
          <div className="tab-co-san" data-id="noi-dung-co-san" data-feature="che-do-sua">
            <p className="chu-phu">{T.keoPhan}</p><br />
            <div className="luoi-phan" data-id="luoi-phan-co-san" data-feature="che-do-sua">
              {builtin.map((p) => (
                <div key={p.id} className="manh-phan" draggable data-id={`manh-${p.id}`} data-feature="che-do-sua"
                  onDragStart={(e) => { dragged.current = { source: 'builtin', id: p.id }; e.dataTransfer.setData('text/plain', p.id); e.dataTransfer.effectAllowed = 'copy'; }}>
                  <span>{p.icon}</span>{p.name}</div>
              ))}
            </div>
          </div>
          <div className="tab-cua-toi" data-id="noi-dung-cua-toi" data-feature="che-do-sua">
            <button className="nut" type="button" style={{ width: '100%' }} data-id="nut-tao-phan-ai" data-feature="che-do-sua" onClick={() => setTaoPhanOpen((o) => !o)}>{T.taoPhanAi}</button>
            {taoPhanOpen && (
              <div className="the" style={{ marginTop: 10 }} data-id="o-tao-phan-ai" data-feature="che-do-sua">
                <b>{T.taPhan}</b>
                <textarea className="o-dien" rows={3} style={{ margin: '8px 0' }} placeholder={T.goiYTaPhan} value={moTaPhan}
                  onChange={(e) => setMoTaPhan(e.target.value)} data-id="o-mo-ta-phan" data-feature="che-do-sua" />
                <button className="nut" type="button" disabled={partBusy || !moTaPhan.trim()} data-id="nut-gui-tao-phan" data-feature="che-do-sua" onClick={() => void createPart()}>{T.tao}</button>
              </div>
            )}
            <br />
            <div className="luoi-phan" data-id="luoi-phan-cua-toi" data-feature="che-do-sua">
              {custom.map((p) => (
                <div key={p.id} className="manh-phan" draggable data-id={`manh-${p.id}`} data-feature="che-do-sua"
                  onDragStart={(e) => { dragged.current = { source: 'custom', id: p.id }; e.dataTransfer.setData('text/plain', p.id); e.dataTransfer.effectAllowed = 'copy'; }}>
                  <span>{p.icon || '🧩'}</span>{p.name}
                  <button className="nut-tai-phan" type="button" title={T.taiPhan} data-id={`nut-tai-phan-${p.id}`} data-feature="che-do-sua"
                    onClick={() => void downloadPart(p)}>⬇</button>
                </div>
              ))}
            </div>
            {custom.length === 0 && <p className="chu-phu">{T.chuaCoPhanCuaToi}</p>}
            <label className="nut-phu" style={{ marginTop: 10, width: '100%' }} data-id="nut-them-phan-tu-file" data-feature="che-do-sua">
              <input type="file" accept=".zip" hidden data-id="chon-file-phan" data-feature="che-do-sua"
                onChange={(e) => { void importPart(e.target.files?.[0]); e.target.value = ''; }} />
              {T.themPhanTuFile}
            </label>
          </div>
        </aside>
      )}

      {chatOpen && (
        <div className="the chat-noi" data-id="chat-noi" data-feature="danh-sach-chuc-nang chat-tao-giao-dien">
          <div className="hang-gian"><b>{T.troChuyen}</b>
            <button className="nut-tron" type="button" data-id="nut-dong-chat-noi" data-feature="chat-tao-giao-dien" onClick={() => setChatOpen(false)}>{t.common.dong}</button></div>
          <br />
          <ChatLog id="dong-chat-noi" feature="chat-tao-giao-dien" view={view}
            footer={!view.running && canRetry(view.messages) && id ? <RetryButton feature="chat-tao-giao-dien" onClick={() => void retry(id)} /> : null} />
          <form className="o-go" data-id="o-go-chat-noi" data-feature="chat-tao-giao-dien" onSubmit={(e) => { e.preventDefault(); void sendChat(); }}>
            <input className="o-dien" placeholder={T.goiYChatNoi} value={chatText} onChange={(e) => setChatText(e.target.value)} data-id="o-nhap-chat-noi" data-feature="chat-tao-giao-dien" />
            <button className="nut" type="submit" disabled={view.running} data-id="nut-gui-chat-noi" data-feature="chat-tao-giao-dien">{t.common.gui}</button>
          </form>
        </div>
      )}
      <button className="bong-chat" type="button" data-id="bong-chat" data-feature="danh-sach-chuc-nang chat-tao-giao-dien" onClick={() => setChatOpen((o) => !o)}>💬</button>

      {deleting && (
        <Popup id="o-xoa-chuc-nang" feature="danh-sach-chuc-nang" onClose={() => setDeleting(null)}>
          <h3>{T.xoaChucNangTieuDe}</h3>
          <p className="chu-phu" style={{ margin: '8px 0 18px' }}>{T.xoaChucNangMoTa1}<b data-id="ten-chuc-nang-xoa" data-feature="danh-sach-chuc-nang">{deleting.ten}</b>{T.xoaChucNangMoTa2}</p>
          <div className="hang">
            <button className="nut-phu" type="button" data-id="nut-huy-xoa" data-feature="danh-sach-chuc-nang" onClick={() => setDeleting(null)}>{t.common.thoiGiuLai}</button>
            <button className="nut nut-nguy-hiem" type="button" data-id="nut-xac-nhan-xoa" data-feature="danh-sach-chuc-nang" onClick={() => void confirmDeleteFeature()}>{T.xoaChucNang}</button>
          </div>
        </Popup>
      )}

      {taiVeOpen && (
        <Popup id="o-tai-ve" feature="tai-ve" onClose={() => setTaiVeOpen(false)}>
          <div className="hang-gian"><h3>{T.taiVeTieuDe}</h3>
            <button className="nut-tron" type="button" data-id="nut-dong-tai-ve" data-feature="tai-ve" onClick={() => setTaiVeOpen(false)}>{t.common.dong}</button></div>
          <p className="chu-phu" style={{ margin: '8px 0 18px' }} data-id="mo-ta-tai-ve" data-feature="tai-ve">{T.taiVeMoTa(slug, xong.length)}</p>
          <div className="hang" data-id="hang-nut-tai-ve" data-feature="tai-ve">
            <button className="nut-phu" type="button" data-id="nut-tai-zip" data-feature="tai-ve" onClick={() => void downloadZip()}>{T.taiZip}</button>
            <button className="nut" type="button" data-id="nut-mang-sang-trien-khai" data-feature="tai-ve trien-khai-y-tuong" onClick={() => void carryToSpec()}>{T.mangSang}</button>
          </div>
        </Popup>
      )}
    </section>
  );
}
