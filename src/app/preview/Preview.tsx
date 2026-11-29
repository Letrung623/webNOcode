import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { EditOp } from '../../shared/contract';
import { composeSite } from './compose';
import { bridgeScript } from './bridge';
import { parseFromBridge, type PreviewMode, type SelectionInfo, type ToBridge } from './protocol';
import { t } from '../strings';

const bridgeStrings = {
  suaChu: t.suaNho.suaChu, doiMau: t.suaNho.doiMau, nhanDoi: t.suaNho.nhanDoi, xoa: t.suaNho.xoa,
  mauChu: t.suaNho.mauChu, mauNen: t.suaNho.mauNen, mauKhac: t.suaNho.mauKhac, bamVaoChu: t.suaNho.bamVaoChu,
};

export interface PreviewHandlers {
  onSelection(s: SelectionInfo): void;
  onEdit(op: EditOp): void;
  onPartDrop(parent_id: string, before_id: string | null): void;
  onUndo(): void;
  onToast(text: string): void;
}

/** The project's site in a sandboxed iframe with the edit bridge. Recomposes whenever `version` changes. */
export function SitePreview({ base, version, mode, highlight, handlers }: {
  base: string; version: number; mode: PreviewMode; highlight: string | null; handlers: PreviewHandlers;
}) {
  const frame = useRef<HTMLIFrameElement>(null);
  const [srcdoc, setSrcdoc] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const live = useRef({ mode, highlight, selected: [] as string[], page: null as string | null, scrollY: 0 });
  live.current.mode = mode;
  live.current.highlight = highlight;
  const h = useRef(handlers);
  useLayoutEffect(() => { h.current = handlers; });

  useEffect(() => {
    let cancelled = false;
    const { mode: m, highlight: hl, selected, page, scrollY } = live.current;
    composeSite(base, bridgeScript({ mode: m, highlight: hl, selected, page, scrollY }, bridgeStrings))
      .then((doc) => { if (!cancelled) { setSrcdoc(doc); setFailed(false); } })
      .catch(() => { if (!cancelled) setFailed(true); });
    return () => { cancelled = true; };
  }, [base, version]);

  const postToBridge = (m: ToBridge) => frame.current?.contentWindow?.postMessage(m, '*');
  useEffect(() => { postToBridge({ wn: 'mode', mode }); }, [mode]);
  useEffect(() => { postToBridge({ wn: 'highlight', featureId: highlight }); }, [highlight]);

  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      if (!frame.current || e.source !== frame.current.contentWindow) return;
      const m = parseFromBridge(e.data);
      if (!m) return;
      switch (m.wn) {
        case 'selection': live.current.selected = m.selection.ids; h.current.onSelection(m.selection); break;
        case 'edit': h.current.onEdit(m.op); break;
        case 'part-drop': h.current.onPartDrop(m.parent_id, m.before_id); break;
        case 'undo': h.current.onUndo(); break;
        case 'toast': h.current.onToast(m.text); break;
        case 'place': live.current.page = m.page; live.current.scrollY = m.scrollY; break;
        case 'ready': break;
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, []);

  if (failed) return <p className="chu-phu xem-trong">{t.common.loiChung}</p>;
  if (srcdoc === null) return <p className="chu-phu xem-trong">{t.banLamViec.dangTai}</p>;
  return <iframe ref={frame} className="khung-site" data-id="khung-site" title="preview" sandbox="allow-scripts" srcDoc={srcdoc} />;
}

/** Live scaled render of a site folder for cards (frames A-08, projects A-18). No scripts, no interaction. */
export function SiteThumb({ base }: { base: string }) {
  const box = useRef<HTMLDivElement>(null);
  const [srcdoc, setSrcdoc] = useState<string | null>(null);
  const [scale, setScale] = useState(0.2);

  useEffect(() => {
    let cancelled = false;
    composeSite(base, null).then((d) => { if (!cancelled) setSrcdoc(d); }).catch(() => {});
    return () => { cancelled = true; };
  }, [base]);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setScale(el.clientWidth / 1000));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  return (
    <div className="anh-nho anh-song" ref={box}>
      {srcdoc && <iframe sandbox="" srcDoc={srcdoc} tabIndex={-1} aria-hidden="true" loading="lazy"
        style={{ transform: `scale(${scale})` }} />}
    </div>
  );
}
