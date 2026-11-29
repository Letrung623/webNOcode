(function () {
  function tim(id) {
    return document.querySelector('[data-id="' + id + '"]');
  }

  var hopThongBao = null;
  var hen = null;

  function thongBao(noiDung) {
    if (!hopThongBao) {
      hopThongBao = document.createElement('div');
      hopThongBao.className = 'thong-bao';
      hopThongBao.setAttribute('data-id', 'thong-bao-chung');
      hopThongBao.setAttribute('data-feature', 'chung');
      document.body.appendChild(hopThongBao);
    }
    hopThongBao.textContent = noiDung || 'Đã xong';
    hopThongBao.classList.add('hien');
    clearTimeout(hen);
    hen = setTimeout(function () {
      hopThongBao.classList.remove('hien');
    }, 2200);
  }

  document.addEventListener('click', function (e) {
    var nut = e.target.closest('[data-action]');
    if (!nut) return;
    var hanhVi = nut.getAttribute('data-action');
    var dich = nut.getAttribute('data-target');
    var khoi = dich ? tim(dich) : null;

    if (nut.tagName === 'A' || nut.type === 'submit') e.preventDefault();

    if (hanhVi === 'mo' && khoi) khoi.hidden = false;
    else if (hanhVi === 'dong' && khoi) khoi.hidden = true;
    else if (hanhVi === 'bat-tat' && khoi) khoi.hidden = !khoi.hidden;
    else if (hanhVi === 'chuyen-trang' && khoi) {
      document.querySelectorAll('[data-page]').forEach(function (t) { t.hidden = true; });
      document.querySelectorAll('.o-bat-len').forEach(function (o) { o.hidden = true; });
      khoi.hidden = false;
      window.scrollTo(0, 0);
    } else if (hanhVi === 'thong-bao') thongBao(nut.getAttribute('data-message'));
  });
})();
