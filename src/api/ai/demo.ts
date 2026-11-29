// Scripted AiProvider for end-to-end runs (VITE_FAKE_AI=1). It plays a short create_ui interview that draws the
// mockup's "Gió Biển" site, edits blocks locally by echoing them, and writes a stub spec. Never used in production.
import { demoSiteHtml } from '../../generated/assets';
import type { AiBlock, AiProvider, AiRequest, AiStreamEvent } from '../ports';

let n = 0;
const toolUse = (name: string, input: unknown): AiBlock => ({ type: 'tool_use', id: `toolu_demo_${++n}`, name, input });

const FEATURES = [
  { id: 'menu', ten: 'Xem menu', thu_tu: 1, trang_thai: 'xong' },
  { id: 'dat-mon', ten: 'Đặt món', thu_tu: 2, trang_thai: 'xong' },
  { id: 'lien-he', ten: 'Liên hệ', thu_tu: 3, trang_thai: 'xong' },
];

function lastUserText(req: AiRequest): string {
  for (let i = req.messages.length - 1; i >= 0; i--) {
    const m = req.messages[i];
    if (m.role !== 'user') continue;
    const t = m.content.filter((b) => b.type === 'text').map((b) => (b as { text: string }).text).join('\n');
    if (t) return t;
  }
  return '';
}

/** Tool results already returned inside this turn (the turn's tail after the last plain user text). */
function turnToolNames(req: AiRequest): string[] {
  const names: string[] = [];
  for (const m of req.messages) for (const b of m.content) if (b.type === 'tool_use') names.push(b.name);
  return names;
}

function step(req: AiRequest): { blocks: AiBlock[]; stop: 'end_turn' | 'tool_use' } {
  const toolNames = req.tools.map((t) => t.name);
  const done = turnToolNames(req);
  const user = lastUserText(req);

  if (toolNames.includes('write_spec')) {
    if (done.includes('write_spec')) return { blocks: [{ type: 'text', text: 'Mình đã viết xong bản đặc tả, bạn tải về nhé.' }], stop: 'end_turn' };
    return {
      blocks: [
        { type: 'text', text: 'Mình đã đọc giao diện và file của bạn. ' },
        toolUse('write_spec', { content: '# Cà phê Gió Biển\n\n## 1. Summary\nWeb đặt món mang về cho quán.\n' }),
      ],
      stop: 'tool_use',
    };
  }

  if (toolNames.includes('submit_result') || toolNames.includes('submit_part')) {
    const name = toolNames.includes('submit_part') ? 'submit_part' : 'submit_result';
    const prompt = req.messages.map((m) => m.content.map((b) => (b.type === 'text' ? b.text : '')).join('')).join('\n');
    if (name === 'submit_part') {
      return { blocks: [toolUse(name, { name: 'Thẻ demo', icon: '🧩', html: '<div class="the" data-id="phan-demo"><b>Phần demo</b></div>', css: '' })], stop: 'tool_use' };
    }
    const blocks = [...prompt.matchAll(/data-id="([^"]+)"/g)].slice(0, 1).map((m) => m[1]);
    return { blocks: [toolUse(name, { blocks: blocks.map((id) => ({ id, html: `<div data-id="${id}"><b>Đã sửa bằng AI</b></div>` })), css: '' })], stop: 'tool_use' };
  }

  if (/triển khai/i.test(user)) {
    if (done.includes('check_site')) return { blocks: [{ type: 'text', text: 'Giao diện đã xong! Bạn bấm thử các nút nhé.' }], stop: 'end_turn' };
    return {
      blocks: [
        { type: 'text', text: 'Mình vẽ luôn nhé. ' },
        toolUse('write_file', { path: 'index.html', content: demoSiteHtml }),
        toolUse('check_site', {}),
      ],
      stop: 'tool_use',
    };
  }

  if (done.includes('request_draw_approval')) {
    return { blocks: [{ type: 'text', text: 'Nếu bạn thấy ổn rồi thì nhắn *Triển khai* để mình vẽ web nha.' }], stop: 'end_turn' };
  }
  return {
    blocks: [
      { type: 'text', text: 'Mình thấy ý tưởng của bạn giống mô hình bán hàng, mình dùng khung đó nhé. ' },
      toolUse('set_project_name', { name: 'Cà phê Gió Biển' }),
      toolUse('write_file', { path: 'features.json', content: JSON.stringify(FEATURES, null, 2) }),
      ...FEATURES.map((f) => toolUse('write_file', { path: `features/${f.id}.md`, content: `# ${f.ten}\n\nAi dùng: khách.\n` })),
      toolUse('request_draw_approval', {}),
    ],
    stop: 'tool_use',
  };
}

export class DemoProvider implements AiProvider {
  async validateKey(): Promise<'valid'> { return 'valid'; }
  async *stream(req: AiRequest): AsyncIterable<AiStreamEvent> {
    const { blocks, stop } = step(req);
    for (const b of blocks) if (b.type === 'text') yield { type: 'text_delta', text: b.text };
    yield { type: 'message', content: blocks, stopReason: stop };
  }
}
