import { useEffect } from 'react';
import { useNavigate } from 'react-router';
import { Header, useShell } from '../ui/shell';
import { t } from '../strings';

const T = t.chonHuong;

export function S02Direction() {
  const navigate = useNavigate();
  const { requireKey } = useShell();
  // UC-02: the screen is always reachable; without a usable key the shared popup opens on top.
  useEffect(() => { requireKey(); }, [requireKey]);

  return (
    <section data-page data-id="trang-chon-huong" data-feature="chon-huong">
      <Header headerId="dau-trang-chon-huong" logoId="logo-chon-huong"
        back={{ id: 'nut-quay-lai-bat-dau', feature: 'chon-huong', onClick: () => navigate('/') }}
        right={<span className="chu-phu" data-id="duong-dan-chon-huong" data-feature="chon-huong">{T.duongDan}</span>} />
      <div className="man-giua" data-id="vung-chon-huong" data-feature="chon-huong">
        <h1 data-id="tieu-de-chon-huong" data-feature="chon-huong">{T.tieuDe}</h1>
        <p className="chu-phu" data-id="mo-ta-chon-huong" data-feature="chon-huong">{T.moTa}</p>
        <div className="cap-the" data-id="cap-the-chon-huong" data-feature="chon-huong">
          <button className="the-lon" type="button" data-id="the-tao-giao-dien" data-feature="chon-huong" onClick={() => navigate('/du-an/moi/tao')}>
            <span className="hang-gian"><span className="bieu-tuong">🎨</span><span className="nhan">{T.buoc1}</span></span>
            <h3>{T.taoTieuDe}</h3>
            <span className="chu-phu">{T.taoMoTa}</span>
          </button>
          <button className="the-lon" type="button" data-id="the-trien-khai-y-tuong" data-feature="chon-huong" onClick={() => navigate('/du-an/moi/trien-khai')}>
            <span className="hang-gian"><span className="bieu-tuong">🚀</span><span className="nhan">{T.buoc2}</span></span>
            <h3>{T.trienKhaiTieuDe}</h3>
            <span className="chu-phu">{T.trienKhaiMoTa}</span>
          </button>
        </div>
      </div>
    </section>
  );
}
