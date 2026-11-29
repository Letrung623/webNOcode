// postMessage protocol between the app (parent) and the edit bridge inside the sandboxed preview iframe.
// The iframe has an opaque origin, so both sides post with targetOrigin "*" and the parent checks
// `event.source === iframe.contentWindow` before trusting a message.
import type { EditOp } from '../../shared/contract';

export type PreviewMode = 'test' | 'edit';

/** Baked into the srcdoc so a reloaded preview starts in the right state without a round-trip. */
export interface BridgeInit {
  mode: PreviewMode;
  highlight: string | null;
  /** data-ids to keep selected after a reload (dropped if they no longer exist). */
  selected: string[];
  /** data-id of the [data-page] that was showing, restored after a reload. */
  page: string | null;
  scrollY: number;
}

/** App → iframe. */
export type ToBridge =
  | { wn: 'highlight'; featureId: string | null }
  | { wn: 'mode'; mode: PreviewMode }
  | { wn: 'clear-selection' };

export interface SelectionInfo {
  ids: string[];
  /** First block's visible heading, or its data-id. */
  label: string;
  /** Bounding box of the whole selection in iframe viewport pixels. */
  rect: { top: number; left: number; bottom: number; right: number } | null;
}

/** Iframe → app. */
export type FromBridge =
  | { wn: 'ready' }
  | { wn: 'selection'; selection: SelectionInfo }
  /** A committed toolbar / text / drag edit, sent as the A-19 body. */
  | { wn: 'edit'; op: EditOp }
  /** A part was dropped at this place in the page structure (BR-20). */
  | { wn: 'part-drop'; parent_id: string; before_id: string | null }
  /** Ctrl+Z pressed inside the preview outside a text field. */
  | { wn: 'undo' }
  | { wn: 'toast'; text: string }
  /** Where the user is inside the site, so a reload after an edit lands in the same place. */
  | { wn: 'place'; page: string | null; scrollY: number };

const TYPES = new Set<FromBridge['wn']>(['ready', 'selection', 'edit', 'part-drop', 'undo', 'toast', 'place']);

/** Boundary guard for messages coming out of the sandbox. */
export function parseFromBridge(data: unknown): FromBridge | null {
  if (typeof data !== 'object' || data === null) return null;
  const wn = (data as { wn?: unknown }).wn;
  return typeof wn === 'string' && TYPES.has(wn as FromBridge['wn']) ? (data as FromBridge) : null;
}

/** Strings the bridge renders inside the iframe (toolbar, colour picker). */
export interface BridgeStrings {
  suaChu: string; doiMau: string; nhanDoi: string; xoa: string;
  mauChu: string; mauNen: string; mauKhac: string; bamVaoChu: string;
}
