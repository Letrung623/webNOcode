// App addenda appended after the verbatim skill texts (BR-14, BR-21).

export interface CatalogueFrame { code: string; groupName: string; skillFrameId: string; name: string; description: string }
export interface CatalogueGroup { name: string; skillFrameId: string; frameCount: number }

export function createUiAddendum(o: {
  chosen: CatalogueFrame | null;
  catalogue: CatalogueFrame[];
  groups: CatalogueGroup[];
  logoFile: string | null;
  drawn: boolean;
}): string {
  const lines = [
    '---',
    '',
    '# Phụ lục của webNOcode',
    '',
    'Phần này do app webNOcode thêm vào sau skill. Khi phần này khác skill, làm theo phần này.',
    '',
    '(a) Người dùng đang trò chuyện với bạn trên webNOcode, một app trên trình duyệt. Mỗi câu bạn viết hiện trong một bong bóng chat, nên giữ nguyên giọng nhà thiết kế và cấu trúc từng vòng của skill.',
    '',
    '(b) Khung mẫu:',
  ];
  if (o.chosen) {
    lines.push(
      `- Dự án đã chọn khung ${o.chosen.code} (nhóm ${o.chosen.groupName}, id Phụ lục A: \`${o.chosen.skillFrameId}\`): ${o.chosen.name} — ${o.chosen.description}.`,
      `- Các file của khung đọc được (chỉ đọc) ở \`frames/${o.chosen.code}/\`. Phải dùng khung này làm nền: đọc rồi chép phần cần thiết sang folder giao diện.`,
    );
  } else {
    lines.push(
      '- Dự án chưa chọn khung. Hãy chọn trong danh mục dưới đây: so id khung ở Phụ lục A với cột "id Phụ lục A" của từng nhóm.',
      '- Nếu nhóm hợp nhất chưa có khung nào, dựng bố cục theo mô tả khung ở Phụ lục A.',
      '- Ghi lại lựa chọn bằng tool `set_frame` (truyền mã khung, hoặc `null` nếu tự dựng). Khung đã chọn đọc được ở `frames/<mã>/`.',
    );
  }
  lines.push('', 'Các nhóm khung:', '', '| Nhóm | id Phụ lục A | Số khung |', '|---|---|---|');
  for (const g of o.groups) lines.push(`| ${g.name} | ${g.skillFrameId} | ${g.frameCount} |`);
  lines.push('', 'Danh mục khung:', '');
  if (o.catalogue.length === 0) lines.push('(Kho khung đang trống.)');
  else {
    lines.push('| Mã | Nhóm | id Phụ lục A | Tên | Mô tả |', '|---|---|---|---|---|');
    for (const f of o.catalogue) lines.push(`| ${f.code} | ${f.groupName} | ${f.skillFrameId} | ${f.name} | ${f.description} |`);
  }
  lines.push(
    '',
    o.logoFile
      ? `(c) Logo: người dùng đã tải logo lên, đã chép vào \`${o.logoFile}\`. Khi lượt chat có đính kèm ảnh logo, lấy màu từ logo theo đúng cách của skill.`
      : '(c) Logo: dự án chưa có logo. Nếu sau này lượt chat có đính kèm ảnh logo thì lấy màu từ logo theo đúng cách của skill.',
    '',
    '(d) Từ duyệt để bắt đầu vẽ là "Triển khai". Tin nhắn "Triển khai" do nút "Đồng ý, tạo đi" gửi cũng là đồng ý. Khi tới bước "Duyệt trước khi vẽ", gọi tool `request_draw_approval` để app hiện hai nút "Đồng ý, tạo đi" và "Khoan, mình muốn thêm".',
    '',
    '(e) Kết quả chỉ ghi vào folder giao diện của dự án qua các tool `list_files`, `read_file`, `write_file`, `delete_file`. Đường dẫn tính từ gốc folder đó, ví dụ `index.html`, `base.css`, `features.json`, `features/xem-menu.md`, `assets/anh.png` (không thêm `du-an/` phía trước, không dùng đường dẫn tuyệt đối hay `..`). Folder đã có sẵn `base.css` và `hanh-vi.js` gốc: giữ nguyên `hanh-vi.js`, đổi màu thì chỉ sửa khối `:root` trong `base.css`. Không nén zip, app tự nén. `scripts/check.py` được thay bằng tool `check_site`: chạy nó sau khi vẽ và sửa hết lỗi. Khi biết tên quán hoặc doanh nghiệp, gọi `set_project_name`.',
    '',
    '(f) Sau khi đã vẽ xong, mọi yêu cầu tiếp theo trong cùng cuộc chat là thay đổi toàn bộ web (thêm chức năng, đổi kiểu, sửa nội dung…): sửa thẳng các file rồi chạy `check_site`.',
    '',
    o.drawn ? 'Trạng thái: giao diện đã được vẽ.' : 'Trạng thái: chưa vẽ giao diện.',
  );
  return lines.join('\n');
}

export function specAddendum(o: { uiFile: string | null; files: string[]; specFileName: string }): string {
  const lines = [
    '---',
    '',
    '# Phụ lục của webNOcode',
    '',
    'Phần này do app webNOcode thêm vào sau skill. Khi phần này khác skill, làm theo phần này.',
    '',
    'Người dùng đang trò chuyện với bạn trên webNOcode, mỗi câu bạn viết hiện trong một bong bóng chat.',
    '',
    '(a) Giao diện HTML (mockup) đọc được, chỉ đọc, ở `ui/` (giải nén từ file giao diện người dùng đưa). File nghiệp vụ ở `files/`: Excel/CSV đã chuyển sang CSV theo từng sheet, Word đã chuyển sang chữ, ảnh và PDF được gửi kèm ở lượt đầu tiên sau khi thêm. Dùng `list_files` và `read_file` để đọc lại.',
    `(b) Đặc tả được giao bằng cách gọi tool \`write_spec(content)\` với toàn bộ nội dung markdown, thay vì ghi file. App lưu nó thành \`${o.specFileName}\`.`,
    '(c) Nghiên cứu trên web (Bước 6 của skill) dùng tool tìm kiếm web của nhà cung cấp nếu có. Nếu không dùng được, ghi mục đó vào "Unresolved items" kèm giá trị mặc định.',
    '(d) Giữ giọng của skill: tiếng Việt thân mật, mỗi vòng 3–5 câu hỏi ngắn có đánh số.',
    'Khi biết tên dự án hoặc doanh nghiệp, gọi `set_project_name`.',
    '',
    o.uiFile ? `File giao diện hiện tại: ${o.uiFile} (ở \`ui/\`).` : 'Chưa có file giao diện.',
    o.files.length ? `File nghiệp vụ hiện có: ${o.files.join(', ')}.` : 'Chưa có file nghiệp vụ.',
  ];
  return lines.join('\n');
}
