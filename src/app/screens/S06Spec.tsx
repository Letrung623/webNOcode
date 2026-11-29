import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { zipSync } from 'fflate';
import type { BusinessFileDto, BusinessFileKind } from '../../shared/contract';
import { api, saveBlob, type ApiError } from '../api/client';
import { canRetry, useConversation } from '../chat/useConversation';
import { ChatLog, RetryButton } from '../chat/ChatLog';
import { Header, useShell } from '../ui/shell';
import { useProject } from '../useProject';
import { t } from '../strings';

const T = t.trienKhai;
const BUSINESS_EXT = /\.(xlsx|xls|csv|docx|pdf|png|jpe?g|webp|txt|md)$/i;
const MAX_FILE = 25 * 1024 * 1024;

function iconOf(name: string): string {
  if (/\.zip$/i.test(name)) return '🗜️';
  if (/\.(xlsx|xls|csv)$/i.test(name)) return '📊';
  if (/\.docx$/i.test(name)) return '📝';
  if (/\.pdf$/i.test(name)) return '📕';
  if (/\.(png|jpe?g|webp)$/i.test(name)) return '🖼️';
  return '📄';
}

async function zipFolder(list: FileList): Promise<File> {
  const entries: Record<string, Uint8Array> = {};
  for (const f of Array.from(list)) entries[f.webkitRelativePath || f.name] = new Uint8Array(await f.arrayBuffer());
  const top = (list[0]?.webkitRelativePath ?? '').split('/')[0] || 'giao-dien';
  return new File([zipSync(entries) as Uint8Array<ArrayBuffer>], `${top}.zip`, { type: 'application/zip' });
}

function FileRow({ f, onRemove }: { f: BusinessFileDto; onRemove(): void }) {
  return (
    <div className="dong-file" data-id={`file-${f.id}`} data-feature="trien-khai-y-tuong">
      <span>{iconOf(f.file_name)}</span><span className="ten" title={f.file_name}>{f.file_name}</span>
      <button type="button" data-id={`nut-bo-file-${f.id}`} data-feature="trien-khai-y-tuong" onClick={onRemove}>✕</button>
    </div>
  );
}

export function S06Spec() {
  const navigate = useNavigate();
  const { toast, requireKey } = useShell();
  const { project, setProject, ensure } = useProject('trien-khai', 'trien-khai');
  const [files, setFiles] = useState<BusinessFileDto[]>([]);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const id = project?.id ?? null;
  const { view, send, retry } = useConversation(id, 'spec', { onProject: setProject });

  const loadFiles = useCallback((pid: string) => { api.files(pid).then(setFiles).catch(() => {}); }, []);
  useEffect(() => { if (id) loadFiles(id); else setFiles([]); }, [id, loadFiles]);

  async function upload(kind: BusinessFileKind, list: File[], name?: string) {
    if (!list.length) return;
    setBusy(true);
    try {
      const p = await ensure(name);
      await api.uploadFiles(p.id, kind, list);
      loadFiles(p.id);
      toast(T.daThemFile(list.length));
    } catch (e) { toast((e as ApiError).message); }
    finally { setBusy(false); }
  }

  function addZip(f: File | undefined) {
    if (!f) return;
    if (!/\.zip$/i.test(f.name)) { toast(T.zipSai(f.name)); return; }
    void upload('ui_zip', [f], f.name.replace(/\.zip$/i, ''));
  }

  async function addFolder(list: FileList | null) {
    if (!list?.length) return;
    toast(T.dangNen);
    const zip = await zipFolder(list);
    void upload('ui_folder', [zip], zip.name.replace(/\.zip$/i, ''));
  }

  function addBusiness(list: FileList | null) {
    const ok: File[] = [];
    const bad: string[] = [];
    for (const f of Array.from(list ?? [])) {
      if (!BUSINESS_EXT.test(f.name)) bad.push(T.loaiSai(f.name));
      else if (f.size > MAX_FILE) bad.push(T.quaLon(f.name));
      else ok.push(f);
    }
    if (bad.length) toast(bad.join(' · '));
    void upload('business', ok);
  }

  async function remove(f: BusinessFileDto) {
    if (!id) return;
    try {
      await api.removeFile(id, f.id);
      loadFiles(id);
      toast(T.daBoFile(f.file_name));
    } catch (e) { toast((e as ApiError).message); }
  }

  async function sendText() {
    const msg = text.trim();
    if (!msg || view.running) return;
    if (!requireKey()) return;
    let pid: string;
    try { pid = (await ensure()).id; } catch (e) { toast((e as ApiError).message); return; }
    setText('');
    if ((await send(pid, msg)) === 'no-key') setText(msg);
    loadFiles(pid);
  }

  async function downloadSpec(specId: string, fileName: string) {
    if (!id) return;
    try { saveBlob(await api.downloadSpec(id, specId), fileName); } catch (e) { toast((e as ApiError).message); }
  }

  const ui = files.filter((f) => f.kind !== 'business');
  const business = files.filter((f) => f.kind === 'business');
  const read = files.filter((f) => f.sent_to_ai).length;
  const drop = (on: (l: FileList) => void) => ({
    onDragOver: (e: React.DragEvent) => e.preventDefault(),
    onDrop: (e: React.DragEvent) => { e.preventDefault(); on(e.dataTransfer.files); },
  });

  return (
    <section data-page data-id="trang-trien-khai" data-feature="trien-khai-y-tuong">
      <Header headerId="dau-trang-trien-khai" logoId="logo-trien-khai"
        back={{ id: 'nut-quay-lai-trien-khai', feature: 'trien-khai-y-tuong', onClick: () => navigate('/bat-dau-tao') }}
        right={<span className="chu-phu" data-id="duong-dan-trien-khai" data-feature="trien-khai-y-tuong">{T.duongDan}</span>} />
      <div className="khu-trien-khai" data-id="khu-trien-khai" data-feature="trien-khai-y-tuong">
        <div className="cot-file" data-id="cot-file" data-feature="trien-khai-y-tuong">
          <div data-id="khoi-giao-dien" data-feature="trien-khai-y-tuong">
            <label className="o-tha" data-id="o-tha-giao-dien" data-feature="trien-khai-y-tuong" {...drop((l) => addZip(l[0]))}>
              <input type="file" accept=".zip" disabled={busy} data-id="chon-file-zip" data-feature="trien-khai-y-tuong"
                onChange={(e) => { addZip(e.target.files?.[0]); e.target.value = ''; }} />
              <div className="bieu-tuong">📁</div>
              <b>{T.giaoDien}</b>
              <div className="chu-phu">{T.goiYZip}</div>
            </label>
            <label className="nut-phu" style={{ marginTop: 8, width: '100%' }} data-id="nut-chon-folder" data-feature="trien-khai-y-tuong">
              <input type="file" hidden disabled={busy} data-id="chon-folder-giao-dien" data-feature="trien-khai-y-tuong"
                {...{ webkitdirectory: '' }} onChange={(e) => { void addFolder(e.target.files); e.target.value = ''; }} />
              {T.chonFolder}
            </label>
            <div className="ds-file" data-id="ds-file-giao-dien" data-feature="trien-khai-y-tuong">
              {ui.map((f) => <FileRow key={f.id} f={f} onRemove={() => void remove(f)} />)}
            </div>
          </div>
          <div data-id="khoi-nghiep-vu" data-feature="trien-khai-y-tuong">
            <label className="o-tha" data-id="o-tha-nghiep-vu" data-feature="trien-khai-y-tuong" {...drop(addBusiness)}>
              <input type="file" multiple disabled={busy} data-id="chon-file-nghiep-vu" data-feature="trien-khai-y-tuong"
                onChange={(e) => { addBusiness(e.target.files); e.target.value = ''; }} />
              <div className="bieu-tuong">📄</div>
              <b>{T.nghiepVu}</b>
              <div className="chu-phu">{T.goiYNghiepVu}</div>
            </label>
            <div className="ds-file" data-id="ds-file-nghiep-vu" data-feature="trien-khai-y-tuong">
              {business.map((f) => <FileRow key={f.id} f={f} onRemove={() => void remove(f)} />)}
            </div>
          </div>
        </div>

        <div className="the chat-lon" data-id="chat-trien-khai" data-feature="trien-khai-y-tuong">
          <div className="hang-gian"><b>{T.troChuyen}</b><span className="nhan" data-id="nhan-da-doc" data-feature="trien-khai-y-tuong">{T.daDoc(read)}</span></div>
          <br />
          <ChatLog id="dong-chat-trien-khai" feature="trien-khai-y-tuong" view={view} greeting={T.chaoMung} onSpec={(s, n) => void downloadSpec(s, n)}
            footer={!view.running && id && canRetry(view.messages) ? <RetryButton feature="trien-khai-y-tuong" onClick={() => void retry(id).then(() => loadFiles(id))} /> : null} />
          <form className="o-go" data-id="o-go-trien-khai" data-feature="trien-khai-y-tuong" onSubmit={(e) => { e.preventDefault(); void sendText(); }}>
            <input ref={input} className="o-dien" placeholder={T.goiYChat} value={text} onChange={(e) => setText(e.target.value)} data-id="o-nhap-trien-khai" data-feature="trien-khai-y-tuong" />
            <button className="nut" type="submit" disabled={view.running} data-id="nut-gui-trien-khai" data-feature="trien-khai-y-tuong">{t.common.gui}</button>
          </form>
        </div>
      </div>
    </section>
  );
}
