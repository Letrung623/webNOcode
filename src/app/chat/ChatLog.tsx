import { Fragment, useEffect, useRef, type ReactNode } from 'react';
import type { MessageDto } from '../../shared/contract';
import type { ChatView } from './useConversation';
import { t } from '../strings';

/** Renders "**bold**" spans; everything else stays plain text (white-space: pre-wrap). */
function Rich({ text }: { text: string }) {
  const parts = text.split(/\*\*(.+?)\*\*/g);
  return <>{parts.map((p, i) => (i % 2 ? <b key={i}>{p}</b> : <Fragment key={i}>{p}</Fragment>))}</>;
}

function Bubble({ m, onSpec }: { m: MessageDto; onSpec?(specId: string, fileName: string): void }) {
  if (m.role === 'system_event') return <div className="tin tin-he-thong">{m.content.text}</div>;
  if (m.role === 'user') {
    return (
      <div className="tin tin-toi">
        <Rich text={m.content.text} />
        {m.content.attachments?.map((a) => <div key={a.name} className="dinh-kem">📎 {a.name}</div>)}
      </div>
    );
  }
  const spec = m.content.spec;
  return (
    <>
      {(m.content.text || m.content.interrupted) && (
        <div className="tin tin-ai">
          <Rich text={m.content.text} />
          {m.content.interrupted && <span className="bi-ngat"> {t.common.biNgat}</span>}
        </div>
      )}
      {spec && (
        <button className="tin tin-ai the-dac-ta" type="button" data-id={`the-tai-dac-ta-${spec.id}`} data-feature="trien-khai-y-tuong"
          onClick={() => onSpec?.(spec.id, spec.file_name)}>{t.trienKhai.taiDacTa(spec.file_name)}</button>
      )}
    </>
  );
}

/** The `.dong-chat` list: history, the running turn, then `footer` (approval / retry buttons). */
export function ChatLog({ id, feature, view, greeting, footer, onSpec }: {
  id: string; feature: string; view: ChatView; greeting?: string; footer?: ReactNode; onSpec?(specId: string, fileName: string): void;
}) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = box.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [view, footer]);

  const empty = view.messages.length === 0 && !view.pending;
  return (
    <div className="dong-chat" data-id={id} data-feature={feature} ref={box}>
      {empty && greeting && <div className="tin tin-ai">{greeting}</div>}
      {view.messages.map((m) => <Bubble key={m.id} m={m} onSpec={onSpec} />)}
      {view.pending && <div className="tin tin-toi"><Rich text={view.pending} /></div>}
      {view.live.map((m) => <Bubble key={m.id} m={m} />)}
      {view.running && view.drawing && <div className="tin tin-he-thong" data-id="chip-dang-ve" data-feature="chat-tao-giao-dien">{t.tao.dangVe}</div>}
      {view.running && (view.streamText
        ? <div className="tin tin-ai"><Rich text={view.streamText} /></div>
        : !view.drawing && <div className="tin tin-ai dang-go" aria-label={t.tao.dangTraLoi}><span>•</span><span>•</span><span>•</span></div>)}
      {footer}
    </div>
  );
}

/** "Thử lại" after a busy chip or a cut-off answer. */
export function RetryButton({ feature, onClick }: { feature: string; onClick(): void }) {
  return (
    <div className="goi-y">
      <button className="nut-phu" type="button" data-id="nut-thu-lai" data-feature={feature} onClick={onClick}>{t.common.thuLai}</button>
    </div>
  );
}
