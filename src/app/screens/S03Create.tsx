import { Fragment, useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import type { FrameDto, GroupSlug, ProjectCardDto, ProjectDto } from '../../shared/contract';
import { api, type ApiError } from '../api/client';
import { approvalPending, canRetry, useConversation } from '../chat/useConversation';
import { ChatLog, RetryButton } from '../chat/ChatLog';
import { folderOf } from '../preview/compose';
import { SiteThumb } from '../preview/Preview';
import { Header, Popup, useShell } from '../ui/shell';
import { codeSlug, projectPath, relativeTime, useProject } from '../useProject';
import { t } from '../strings';

const T = t.tao;
const LOGO_TYPES = /\.(png|jpe?g|webp|svg)$/i;
const LOGO_MAX = 5 * 1024 * 1024;

function FrameChip({ project }: { project: ProjectDto | null }) {
  const code = project?.frame_code ?? null;
  if (!code) {
    if (project?.has_site) return <span className="nhan chip-khung hien" data-id="chip-ai-tu-dung" data-feature="kho-khung">{T.aiTuDung}</span>;
    return <span className="nhan nhan-cho chip-chua-chon" data-id="chip-chua-chon" data-feature="kho-khung">{T.chuaChon}</span>;
  }
  const text = project?.frame_id ? T.dangDung(code) : T.aiDaChon(code);
  return <span className="nhan chip-khung hien" data-chip={code} data-id={`chip-${codeSlug(code)}`} data-feature="kho-khung">{text}</span>;
}

function ProjectCard({ card, onOpen, onRename, onDelete }: {
  card: ProjectCardDto; onOpen(): void; onRename(): void; onDelete(): void;
}) {
  return (
    <div className="o-du-an" data-id={`o-du-an-${card.id}`} data-feature="du-an-cu">
      <button className="the-du-an" type="button" data-id={`the-du-an-${card.id}`} data-feature="du-an-cu" onClick={onOpen}>
        {card.thumb_url
          ? <SiteThumb base={folderOf(card.thumb_url)} />
          : <div className="anh-nho"><div className="vach-dam"></div><div className="vach"></div><div className="hang"><div className="vach" style={{ flex: 1, height: 30 }}></div><div className="vach" style={{ flex: 1, height: 30 }}></div></div></div>}
        <div className="than"><b>{card.name}</b>
          <div className="chu-phu">{T.theDuAn(card.frame_code, card.feature_count, relativeTime(card.updated_at))}</div></div>
      </button>
      <div className="thanh-du-an" data-id={`thanh-du-an-${card.id}`} data-feature="du-an-cu">
        <button type="button" title={T.doiTen} data-id="nut-doi-ten-du-an" data-feature="du-an-cu" onClick={onRename}>✎</button>
        <button type="button" title={T.xoaDuAn} data-id="nut-xoa-du-an" data-feature="du-an-cu" onClick={onDelete}>🗑</button>
      </div>
    </div>
  );
}

export function S03Create() {
  const navigate = useNavigate();
  const { toast, requireKey } = useShell();
  const { project, setProject, ensure } = useProject('tao-giao-dien', 'tao');
  const [group, setGroup] = useState<GroupSlug>('ban-hang');
  const [frames, setFrames] = useState<FrameDto[] | null>(null);
  const [cards, setCards] = useState<ProjectCardDto[]>([]);
  const [logoSrc, setLogoSrc] = useState<string | null>(null);
  const [text, setText] = useState('');
  const [renaming, setRenaming] = useState<{ card: ProjectCardDto; name: string } | null>(null);
  const [deleting, setDeleting] = useState<ProjectCardDto | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const drew = useRef(false);

  const { view, send, retry } = useConversation(project?.id ?? null, 'create_ui', {
    onSite: (e) => { if (e.drawn) drew.current = true; },
    onProject: setProject,
  });

  const loadCards = useCallback(() => { api.projects().then(setCards).catch(() => {}); }, []);
  useEffect(loadCards, [loadCards]);

  useEffect(() => {
    let cancelled = false;
    setFrames(null);
    api.frames(group).then((f) => { if (!cancelled) setFrames(f); }).catch((e: ApiError) => { if (!cancelled) { setFrames([]); toast(e.message); } });
    return () => { cancelled = true; };
  }, [group, toast]);

  const logoUrl = project?.logo_url ?? null;
  useEffect(() => {
    if (!logoUrl) { setLogoSrc(null); return; }
    let url: string | null = null;
    let cancelled = false;
    api.blob(logoUrl).then((b) => { if (!cancelled) { url = URL.createObjectURL(b); setLogoSrc(url); } }).catch(() => {});
    return () => { cancelled = true; if (url) URL.revokeObjectURL(url); };
  }, [logoUrl, project?.updated_at]);

  const locked = !!project?.has_site;

  async function toggleFrame(f: FrameDto) {
    if (locked) { toast(T.khungBiKhoa); return; }
    try {
      const p = await ensure();
      setProject(await api.patchProject(p.id, { frame_id: p.frame_id === f.id ? null : f.id }));
      loadCards();
    } catch (e) {
      const err = e as ApiError;
      toast(err.message);
      if (err.code === 'FRAME_LOCKED' && project) setProject(await api.project(project.id));
    }
  }

  async function uploadLogo(file: File | undefined) {
    if (!file) return;
    if (!LOGO_TYPES.test(file.name) || file.size > LOGO_MAX) { toast(T.logoSai); return; }
    try {
      const p = await ensure();
      await api.uploadLogo(p.id, file);
      setProject(await api.project(p.id));
      toast(T.logoXong);
      loadCards();
    } catch (e) {
      toast((e as ApiError).message);
    }
  }

  async function sendText(message: string, fromButton = false) {
    if (!message.trim() || view.running) return;
    if (!requireKey()) return; // AC-06: nothing created, text stays in the input
    let p: ProjectDto;
    try { p = await ensure(); } catch (e) { toast((e as ApiError).message); return; }
    const drawing = approvalPending(view.messages) && (fromButton || /triển khai/i.test(message));
    if (!fromButton) setText('');
    drew.current = false;
    const r = await send(p.id, message.trim(), drawing);
    if (r === 'no-key' && !fromButton) setText(message);
    loadCards();
    if (drew.current) navigate(projectPath(p.id, 'ban-lam-viec'), { state: { fromDraw: true } });
  }

  async function doRetry() {
    if (!project) return;
    drew.current = false;
    await retry(project.id, approvalPending(view.messages.slice(0, -1)));
    loadCards();
    if (drew.current) navigate(projectPath(project.id, 'ban-lam-viec'), { state: { fromDraw: true } });
  }

  async function saveName() {
    if (!renaming) return;
    const name = renaming.name.trim();
    if (name.length < 1 || name.length > 80) { toast(T.tenSai); return; }
    try {
      const p = await api.patchProject(renaming.card.id, { name });
      if (project?.id === p.id) setProject(p);
      setRenaming(null);
      toast(T.daDoiTen);
      loadCards();
    } catch (e) { toast((e as ApiError).message); }
  }

  async function confirmDelete() {
    if (!deleting) return;
    const id = deleting.id;
    try {
      await api.deleteProject(id);
      setDeleting(null);
      toast(T.daXoa);
      loadCards();
      if (project?.id === id) navigate('/du-an/moi/tao', { replace: true });
    } catch (e) { toast((e as ApiError).message); }
  }

  const showApproval = !view.running && approvalPending(view.messages);
  const showRetry = !view.running && canRetry(view.messages);

  return (
    <section data-page data-id="trang-tao-giao-dien" data-feature="kho-khung chat-tao-giao-dien">
      <Header headerId="dau-trang-tao-giao-dien" logoId="logo-tao-giao-dien"
        back={{ id: 'nut-quay-lai-chon-huong', feature: 'kho-khung', onClick: () => navigate('/bat-dau-tao') }}
        right={<span className="chu-phu" data-id="duong-dan-tao-giao-dien" data-feature="kho-khung">{T.duongDan}</span>} />

      <div className="khu-tao" data-id="khu-tao" data-feature="kho-khung chat-tao-giao-dien">
        <div className="khu-tao-tren" data-id="kho-khung" data-feature="kho-khung">
          <div className="hang-gian">
            <div>
              <h2 data-id="tieu-de-kho-khung" data-feature="kho-khung">{T.tieuDe}</h2>
              <p className="chu-phu" data-id="mo-ta-kho-khung" data-feature="kho-khung">{T.moTa}</p>
            </div>
            <button className="nut-phu" type="button" data-id="nut-mo-them-khung" data-feature="them-khung" onClick={() => navigate('/khung/them')}>{T.themKhung}</button>
          </div>

          <div className="hang-nhom" data-id="hang-nhom" data-feature="kho-khung">
            {t.groups.map((g) => (
              <Fragment key={g.slug}>
                <input type="radio" name="nhom" id={`nhom-${g.slug}`} checked={group === g.slug} onChange={() => setGroup(g.slug)}
                  data-id={`chon-nhom-${g.slug}`} data-feature="kho-khung" />
                <label className="nut-nhom" htmlFor={`nhom-${g.slug}`} data-id={`nut-nhom-${g.slug}`} data-feature="kho-khung">{g.icon} {g.name}</label>
              </Fragment>
            ))}
          </div>

          <div className="luoi" data-id="luoi-khung" data-feature="kho-khung">
            {frames?.map((f) => {
              const s = codeSlug(f.code);
              return (
                <label key={f.id} className={`the-khung${locked ? ' bi-khoa' : ''}`} data-nhom={f.group} data-id={`the-khung-${s}`} data-feature="kho-khung"
                  onClick={(e) => { e.preventDefault(); void toggleFrame(f); }}>
                  <input className="chon-an" type="radio" name="khung" id={`chon-khung-${s}`} data-id={`chon-khung-${s}`} data-feature="kho-khung"
                    checked={project?.frame_id === f.id} disabled={locked} readOnly />
                  <SiteThumb base={folderOf(f.thumb_url)} />
                  <div className="than"><div className="ma">{f.code}</div><b>{f.name}</b><div className="chu-phu">{f.description}</div></div>
                </label>
              );
            })}
          </div>
          {frames?.length === 0 && <p className="chu-phu khung-trong" data-id="khung-trong" data-feature="kho-khung">{T.nhomTrong}</p>}

          {cards.length > 0 && (
            <div className="lam-tiep" data-id="khu-lam-tiep" data-feature="du-an-cu">
              <h3 data-id="tieu-de-lam-tiep" data-feature="du-an-cu">{T.lamTiep}</h3>
              <div className="luoi" data-id="luoi-du-an" data-feature="du-an-cu">
                {cards.map((c) => (
                  <ProjectCard key={c.id} card={c} onOpen={() => navigate(projectPath(c.id, c.last_screen))}
                    onRename={() => setRenaming({ card: c, name: c.name })} onDelete={() => setDeleting(c)} />
                ))}
              </div>
            </div>
          )}
        </div>

        <div className="khu-chat-duoi" data-id="khu-chat-duoi" data-feature="chat-tao-giao-dien">
          <label className={`o-logo${logoSrc ? ' co-logo' : ''}`} data-id="o-logo" data-feature="chat-tao-giao-dien"
            onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); void uploadLogo(e.dataTransfer.files[0]); }}>
            <input type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml,.svg" data-id="chon-file-logo" data-feature="chat-tao-giao-dien"
              onChange={(e) => { void uploadLogo(e.target.files?.[0]); e.target.value = ''; }} />
            {logoSrc
              ? <><img className="anh-logo" src={logoSrc} alt="" data-id="anh-logo" data-feature="chat-tao-giao-dien" /><span className="chu-phu">{T.logoDoi}</span></>
              : <><span className="bieu-tuong">⬆️</span><span className="chu-logo">{T.logo}</span><span className="chu-phu">{T.logoMoTa}</span></>}
          </label>
          <div data-id="khung-chat-tao" data-feature="chat-tao-giao-dien">
            <div className="hang" data-id="dong-khung-dang-dung" data-feature="chat-tao-giao-dien kho-khung">
              <FrameChip project={project} />
            </div>
            <ChatLog id="dong-chat-tao" feature="chat-tao-giao-dien" view={view} greeting={T.chaoMung}
              footer={<>
                {showApproval && (
                  <div className="goi-y" data-id="goi-y-tao" data-feature="chat-tao-giao-dien">
                    <button className="nut" type="button" data-id="nut-dong-y-tao" data-feature="chat-tao-giao-dien" onClick={() => void sendText(T.tuDuyet, true)}>{T.dongY}</button>
                    <button className="nut-phu" type="button" data-id="nut-chua-tao" data-feature="chat-tao-giao-dien"
                      onClick={() => { input.current?.focus(); toast(T.keThem); }}>{T.khoan}</button>
                  </div>
                )}
                {showRetry && <RetryButton feature="chat-tao-giao-dien" onClick={() => void doRetry()} />}
              </>} />
            <form className="o-go" data-id="o-go-chat-tao" data-feature="chat-tao-giao-dien" onSubmit={(e) => { e.preventDefault(); void sendText(text); }}>
              <input ref={input} className="o-dien" placeholder={T.goiYChat} data-id="o-nhap-chat-tao" data-feature="chat-tao-giao-dien"
                value={text} onChange={(e) => setText(e.target.value)} />
              <button className="nut" type="submit" disabled={view.running} data-id="nut-gui-chat-tao" data-feature="chat-tao-giao-dien">{t.common.gui}</button>
            </form>
          </div>
        </div>
      </div>

      {renaming && (
        <Popup id="o-doi-ten-du-an" feature="du-an-cu" onClose={() => setRenaming(null)}>
          <div className="hang-gian"><h3>{T.doiTenTieuDe}</h3>
            <button className="nut-tron" type="button" data-id="nut-dong-doi-ten" data-feature="du-an-cu" onClick={() => setRenaming(null)}>{t.common.dong}</button></div>
          <form onSubmit={(e) => { e.preventDefault(); void saveName(); }}>
            <input className="o-dien" style={{ width: '100%', margin: '14px 0' }} autoFocus maxLength={120} value={renaming.name}
              onChange={(e) => setRenaming({ ...renaming, name: e.target.value })} data-id="o-nhap-ten-du-an" data-feature="du-an-cu" />
            <button className="nut" type="submit" data-id="nut-luu-ten-du-an" data-feature="du-an-cu">{T.luuTen}</button>
          </form>
        </Popup>
      )}
      {deleting && (
        <Popup id="o-xoa-du-an" feature="du-an-cu" onClose={() => setDeleting(null)}>
          <h3>{T.xoaTieuDe(deleting.name)}</h3>
          <p className="chu-phu" style={{ margin: '8px 0 18px' }}>{T.xoaMoTa}</p>
          <div className="hang">
            <button className="nut-phu" type="button" data-id="nut-huy-xoa-du-an" data-feature="du-an-cu" onClick={() => setDeleting(null)}>{t.common.thoiGiuLai}</button>
            <button className="nut nut-nguy-hiem" type="button" data-id="nut-xac-nhan-xoa-du-an" data-feature="du-an-cu" onClick={() => void confirmDelete()}>{T.xoaDuAn}</button>
          </div>
        </Popup>
      )}
    </section>
  );
}
