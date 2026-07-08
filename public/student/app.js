import { api, setToken, getToken, clearToken, fmtDateTime } from '/shared/api.js?v=3';
import { toast, setBtnLoading, esc } from '/shared/ui.js?v=3';

const TOKEN_KEY = 'student_token';
const views = ['loading', 'mocklogin', 'lineopen', 'register', 'status', 'checkin'];
function show(view) {
  for (const v of views) document.getElementById(`view-${v}`).classList.toggle('hidden', v !== view);
  document.getElementById('stu-nav').classList.toggle('hidden', view !== 'checkin');
}

/** โหมด LINE จริง แต่เริ่ม LIFF ไม่สำเร็จ — แสดงหน้า "เปิดผ่าน LINE" (ไม่ตกไป mock login เด็ดขาด) */
function showLineError(msg, liffId, detail) {
  document.getElementById('lineopen-msg').textContent = msg;
  const d = document.getElementById('lineopen-detail');
  d.textContent = detail ? `รายละเอียด: ${detail}` : '';
  d.classList.toggle('hidden', !detail);
  const btn = document.getElementById('lineopen-btn');
  btn.onclick = () => { if (liffId) location.href = `https://liff.line.me/${liffId}`; };
  btn.classList.toggle('hidden', !liffId);
  document.getElementById('lineopen-retry').onclick = () => location.reload();
  show('lineopen');
}

let lineProfile = null;

async function boot() {
  if (getToken(TOKEN_KEY)) {
    try {
      const me = await api('/students/me', { tokenKey: TOKEN_KEY });
      if (me.registered) return routeStudent(me.student);
      return enterRegister();
    } catch { clearToken(TOKEN_KEY); }
  }
  let cfg;
  try { cfg = await api('/auth/config'); }
  catch (err) { return showLineError('เชื่อมต่อเซิร์ฟเวอร์ไม่ได้ กรุณาลองใหม่อีกครั้ง', '', err?.message); }

  // โหมดทดสอบ: เฉพาะตอนที่เซิร์ฟเวอร์ยังไม่ได้ตั้งค่า LINE จริงเท่านั้น
  if (cfg.mockMode || !cfg.liffId) { setupMockLogin(); show('mocklogin'); return; }

  // โหมด LINE จริง — แยกทุกขั้นเพื่อบอกจุดที่พังได้ชัด (ไม่ตกไปหน้า mock)
  if (typeof liff === 'undefined') {
    return showLineError('โหลดตัวเชื่อม LINE (SDK) ไม่ได้ — เครือข่ายอาจบล็อก static.line-scdn.net', cfg.liffId);
  }
  try {
    await liff.init({ liffId: cfg.liffId });
  } catch (err) {
    return showLineError('เริ่มการเชื่อมต่อ LINE (LIFF) ไม่สำเร็จ — ตรวจ LIFF ID / Endpoint URL', cfg.liffId, err?.message);
  }
  if (!liff.isLoggedIn()) { liff.login(); return; }
  let res;
  try {
    // ใช้ access token (LIFF รีเฟรชอัตโนมัติ ไม่หมดอายุค้างเหมือน id_token)
    const accessToken = liff.getAccessToken();
    if (!accessToken) {
      return showLineError('ไม่ได้รับ access token จาก LINE — ลองปิดแล้วเปิดใหม่ในแอป LINE', cfg.liffId);
    }
    res = await api('/auth/line', { method: 'POST', body: { accessToken } });
  } catch (err) {
    return showLineError('LINE ยืนยันตัวตนไม่สำเร็จ', cfg.liffId, err?.message);
  }
  onAuthed(res);
}

function setupMockLogin() {
  document.getElementById('btn-mocklogin').onclick = async () => {
    const btn = document.getElementById('btn-mocklogin'), errEl = document.getElementById('mock-err');
    errEl.textContent = '';
    const userId = document.getElementById('mock-userid').value.trim();
    const name = document.getElementById('mock-name').value.trim();
    if (!userId) { errEl.textContent = 'กรุณากรอก LINE User ID'; return; }
    setBtnLoading(btn, true);
    try {
      const res = await api('/auth/line', { method: 'POST', body: { mockUserId: userId, mockName: name } });
      onAuthed(res);
    } catch (err) { errEl.textContent = err.message; }
    finally { setBtnLoading(btn, false); }
  };
}

function onAuthed(res) {
  setToken(TOKEN_KEY, res.token);
  lineProfile = res.lineProfile;
  if (res.registered) routeStudent(res.student);
  else enterRegister();
}

function routeStudent(student) {
  if (student.status === 'approved') enterCheckin(student);
  else enterStatus(student);
}

function enterStatus(student) {
  stopWatch();
  const rejected = student.status === 'rejected';
  const emo = document.getElementById('status-emoji');
  emo.textContent = rejected ? '❌' : '⏳';
  emo.style.background = rejected ? 'linear-gradient(140deg,#ef8f8f,#d64545)' : 'linear-gradient(140deg,#f5c451,#e0932a)';
  document.getElementById('status-title').textContent = rejected ? 'ข้อมูลไม่ถูกต้อง' : 'รอครูตรวจสอบ';
  const box = document.getElementById('status-box');
  box.className = 'banner ' + (rejected ? 'bad' : 'info');
  box.innerHTML = `<span>${rejected
    ? (student.review_note ? `ครูแจ้งว่า: ${esc(student.review_note)} — กรุณาแก้ไขข้อมูล` : 'ข้อมูลไม่ถูกต้อง — กรุณาแก้ไขข้อมูล')
    : 'ข้อมูลถูกส่งให้ครูตรวจสอบแล้ว เมื่อครูอนุมัติจึงจะเช็คอินได้'}</span>`;
  document.getElementById('status-data').innerHTML = `
    <div class="small muted">ข้อมูลที่ลงทะเบียนไว้</div>
    <div style="font-weight:700;margin-top:2px">${esc(student.full_name)}</div>
    <div class="muted">${esc(student.class_room) || '-'} · เลขที่ ${esc(student.seat_no)}</div>`;
  document.getElementById('btn-status-edit').onclick = () => enterRegister(student);
  show('status');
}

function enterRegister(prefill) {
  stopWatch();
  document.getElementById('register-hello').textContent = lineProfile
    ? `สวัสดี ${lineProfile.displayName} — กรอกข้อมูลเพื่อเริ่มใช้งาน`
    : 'กรอกข้อมูลของนักเรียนเพื่อเริ่มใช้งาน';
  if (prefill) {
    let pe = null;
    if (prefill.pending_edit) { try { pe = JSON.parse(prefill.pending_edit); } catch { pe = null; } }
    const src = pe || prefill;
    document.getElementById('reg-seat').value = src.seat_no ?? '';
    document.getElementById('reg-name').value = src.full_name || '';
    document.getElementById('reg-class').value = src.class_room || '';
    document.getElementById('reg-phone').value = src.phone || '';
    document.getElementById('reg-guardian').value = src.guardian_phone || '';
  }
  document.getElementById('btn-register').onclick = submitRegister;
  show('register');
}

async function submitRegister() {
  const btn = document.getElementById('btn-register'), errEl = document.getElementById('reg-err');
  errEl.textContent = '';
  const body = {
    seat_no: document.getElementById('reg-seat').value.trim(),
    full_name: document.getElementById('reg-name').value.trim(),
    class_room: document.getElementById('reg-class').value.trim(),
    phone: document.getElementById('reg-phone').value.trim(),
    guardian_phone: document.getElementById('reg-guardian').value.trim(),
    line_name: lineProfile?.displayName || '',
    line_picture: lineProfile?.pictureUrl || '',
  };
  if (!body.seat_no || !body.full_name) { errEl.textContent = 'กรุณากรอกเลขที่และชื่อ-สกุล'; return; }
  setBtnLoading(btn, true);
  try {
    const res = await api('/students/register', { method: 'POST', body, tokenKey: TOKEN_KEY });
    setToken(TOKEN_KEY, res.token);
    toast(res.student.pending_edit ? 'ส่งคำขอแก้ไขแล้ว รอครูอนุมัติ' : 'บันทึกข้อมูลแล้ว', res.student.pending_edit ? 'info' : 'ok');
    routeStudent(res.student);
  } catch (err) { errEl.textContent = err.message; }
  finally { setBtnLoading(btn, false); }
}

/* ===== แผนที่ + geofence ===== */
let stuMap = null, stuMarker = null, stuAcc = null, stuZoneLayers = [], stuCentered = false;
let activeZones = [], watchId = null, lastFix = null, currentStudent = null;

const avatarHTML = (pic) => (pic ? `<img src="${esc(pic)}" alt="" referrerpolicy="no-referrer" />` : '🙂');

// bottom nav ฝั่งนักเรียน: เช็คอิน / ข่าว / แจ้งลา / บัญชี
function snav(name) {
  for (const n of ['checkin', 'news', 'leave', 'account'])
    document.getElementById('sv-' + n).classList.toggle('hidden', n !== name);
  document.querySelectorAll('[data-snav]').forEach((b) => b.classList.toggle('active', b.dataset.snav === name));
  if (name === 'checkin') setTimeout(() => stuMap && stuMap.invalidateSize(), 60);
  if (name === 'news') loadNews();
  if (name === 'leave') loadLeaves();
  if (name === 'account' && currentStudent) { fillProfile(currentStudent); loadHistory(); }
}
document.querySelectorAll('[data-snav]').forEach((b) => (b.onclick = () => snav(b.dataset.snav)));

function fillProfile(student) {
  document.getElementById('stu-avatar-lg').innerHTML = avatarHTML(student.line_picture);
  document.getElementById('profile-name').textContent = student.full_name;
  document.getElementById('profile-line').textContent = student.line_name ? 'LINE: ' + student.line_name : 'ไม่มีชื่อ LINE';
  document.getElementById('profile-data').innerHTML = `
    <div class="between"><span class="muted">เลขที่</span><b>${esc(student.seat_no)}</b></div>
    <div class="between"><span class="muted">ชั้น / ห้อง</span><b>${esc(student.class_room) || '-'}</b></div>
    <div class="between"><span class="muted">เบอร์นักเรียน</span><b>${esc(student.phone) || '-'}</b></div>
    <div class="between"><span class="muted">เบอร์ผู้ปกครอง</span><b>${esc(student.guardian_phone) || '-'}</b></div>`;
  document.getElementById('profile-pending').innerHTML = student.pending_edit
    ? '<div class="banner warn" style="margin-top:12px"><span class="ic">✏️</span><span>มีคำขอแก้ไขรอครูอนุมัติ — ตอนนี้ยังใช้ข้อมูลเดิม</span></div>' : '';
}

function enterCheckin(student) {
  currentStudent = student;
  document.getElementById('stu-avatar').innerHTML = avatarHTML(student.line_picture);
  document.getElementById('checkin-hello').textContent =
    `${student.line_name ? student.line_name + ' · ' : ''}${student.full_name} · เลขที่ ${student.seat_no}`;
  if (student.pending_edit) toast('การแก้ไขข้อมูลของคุณรอครูอนุมัติ — ยังใช้ข้อมูลเดิมได้', 'info', 4500);
  document.getElementById('btn-editprofile').onclick = () => enterRegister(student);
  document.getElementById('checkin-result').innerHTML = '';
  document.getElementById('btn-checkin').onclick = doCheckin;
  // แจ้งลา: ตั้งวันที่เริ่มต้นเป็นวันนี้ + ผูกปุ่มส่งใบลา
  const today = new Date().toISOString().slice(0, 10);
  const lvFrom = document.getElementById('lv-from'), lvTo = document.getElementById('lv-to');
  if (!lvFrom.value) lvFrom.value = today;
  if (!lvTo.value) lvTo.value = today;
  document.getElementById('btn-leave').onclick = submitLeave;
  fillProfile(student);
  show('checkin');
  snav('checkin');
  setupCheckinMap();
  loadHistory();
}

/* ===== ข่าวประชาสัมพันธ์ ===== */
async function loadNews() {
  const el = document.getElementById('news-list');
  el.innerHTML = '<p class="muted">กำลังโหลด… <span class="spin"></span></p>';
  try {
    const { news } = await api('/news', { tokenKey: TOKEN_KEY });
    if (!news.length) { el.innerHTML = '<div class="empty"><div class="big">📰</div><div class="t">ยังไม่มีข่าว</div></div>'; return; }
    el.innerHTML = news.map((n) => `
      <div style="padding:14px 0;border-bottom:1px solid var(--border)">
        ${n.title ? `<div style="font-weight:800;font-size:1.05rem;margin-bottom:2px">${esc(n.title)}</div>` : ''}
        <div class="small faint" style="margin-bottom:8px">${fmtDateTime(n.created_at)}</div>
        ${n.image ? `<img src="${esc(n.image)}" alt="" style="width:100%;border-radius:12px;margin-bottom:8px" />` : ''}
        ${n.body ? `<div style="white-space:pre-wrap;line-height:1.55">${esc(n.body)}</div>` : ''}
      </div>`).join('');
  } catch { el.innerHTML = '<p class="muted">โหลดข่าวไม่สำเร็จ</p>'; }
}

/* ===== แจ้งลา ===== */
async function submitLeave() {
  const btn = document.getElementById('btn-leave'), errEl = document.getElementById('lv-err');
  errEl.textContent = '';
  const body = {
    leave_type: document.getElementById('lv-type').value,
    from_date: document.getElementById('lv-from').value,
    to_date: document.getElementById('lv-to').value,
    reason: document.getElementById('lv-reason').value.trim(),
  };
  if (!body.from_date) { errEl.textContent = 'กรุณาเลือกวันที่ลา'; return; }
  if (!body.reason) { errEl.textContent = 'กรุณาระบุเหตุผลการลา'; return; }
  setBtnLoading(btn, true);
  try {
    await api('/leaves', { method: 'POST', body, tokenKey: TOKEN_KEY });
    toast('ส่งใบลาแล้ว ครูจะได้รับแจ้ง', 'ok');
    document.getElementById('lv-reason').value = '';
    loadLeaves();
  } catch (err) { errEl.textContent = err.message; }
  finally { setBtnLoading(btn, false); }
}

async function loadLeaves() {
  const el = document.getElementById('leave-list');
  try {
    const { leaves } = await api('/leaves/mine', { tokenKey: TOKEN_KEY });
    if (!leaves.length) { el.innerHTML = '<p class="muted">ยังไม่มีประวัติการลา</p>'; return; }
    el.innerHTML = leaves.map((l) => {
      const label = l.leave_type === 'personal' ? '<span class="pill amber">ลากิจ</span>' : '<span class="pill info">ลาป่วย</span>';
      const range = l.from_date === l.to_date ? l.from_date : `${l.from_date} → ${l.to_date}`;
      return `<div style="padding:10px 0;border-bottom:1px solid var(--border)">
        <div class="between"><span>${label} <b>${esc(range)}</b></span><span class="small faint">${fmtDateTime(l.created_at)}</span></div>
        <div class="small muted" style="margin-top:2px">${esc(l.reason)}</div></div>`;
    }).join('');
  } catch { el.innerHTML = '<p class="muted">โหลดไม่สำเร็จ</p>'; }
}

function setStatus(kind, icon, text) {
  const el = document.getElementById('geo-status');
  el.className = 'banner ' + (kind === 'ok' ? 'ok' : kind === 'bad' ? 'bad' : 'info');
  el.innerHTML = `<span class="ic">${icon}</span><span>${text}</span>`;
}

async function setupCheckinMap() {
  document.getElementById('btn-checkin').disabled = true;
  stuCentered = false;
  setStatus('info', '📡', 'กำลังโหลดพื้นที่และตำแหน่ง…');
  try { const { zones } = await api('/checkin/zones', { tokenKey: TOKEN_KEY }); activeZones = zones || []; }
  catch { activeZones = []; }

  const mapEl = document.getElementById('stu-map');
  if (typeof L === 'undefined') {
    mapEl.innerHTML = '<div class="empty"><div class="t">แผนที่โหลดไม่ได้ (เน็ตมีปัญหา)</div></div>';
  } else {
    if (!stuMap) {
      stuMap = L.map('stu-map').setView([18.846467, 98.733613], 15);
      L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { attribution: '© OpenStreetMap', maxZoom: 19 }).addTo(stuMap);
    }
    stuZoneLayers.forEach((l) => stuMap.removeLayer(l)); stuZoneLayers = [];
    const bounds = [];
    for (const z of activeZones) {
      const style = { color: '#1aa198', weight: 2, fillOpacity: 0.1 };
      let layer;
      if (z.type === 'polygon' && z.polygon) { const poly = JSON.parse(z.polygon); layer = L.polygon(poly, style); poly.forEach((pt) => bounds.push(pt)); }
      else { layer = L.circle([z.center_lat, z.center_lng], { radius: z.radius_m, ...style }); bounds.push([z.center_lat, z.center_lng]); }
      layer.addTo(stuMap); stuZoneLayers.push(layer);
    }
    if (bounds.length) stuMap.fitBounds(bounds, { padding: [40, 40], maxZoom: 17 });
    setTimeout(() => stuMap && stuMap.invalidateSize(), 60);
  }

  if (activeZones.length === 0) { setStatus('bad', '⚠️', 'ครูยังไม่ได้กำหนดพื้นที่เช็คอิน — ยังเช็คอินไม่ได้'); return; }
  startWatch();
}

function startWatch() {
  if (!navigator.geolocation) { setStatus('bad', '⚠️', 'อุปกรณ์ไม่รองรับการระบุตำแหน่ง (GPS)'); return; }
  if (watchId != null) navigator.geolocation.clearWatch(watchId);
  setStatus('info', '📡', 'กำลังหาตำแหน่งของคุณ…');
  watchId = navigator.geolocation.watchPosition(onFix, onGeoErr, { enableHighAccuracy: true, maximumAge: 0, timeout: 20000 });
}
function stopWatch() {
  if (watchId != null && navigator.geolocation) navigator.geolocation.clearWatch(watchId);
  watchId = null;
}

function onFix(pos) {
  const lat = pos.coords.latitude, lng = pos.coords.longitude, acc = pos.coords.accuracy;
  lastFix = { lat, lng };
  if (stuMap && typeof L !== 'undefined') {
    if (stuMarker) stuMarker.setLatLng([lat, lng]);
    else stuMarker = L.circleMarker([lat, lng], { radius: 8, color: '#fff', weight: 2, fillColor: '#2563eb', fillOpacity: 1 }).addTo(stuMap);
    if (stuAcc) stuAcc.setLatLng([lat, lng]).setRadius(acc);
    else stuAcc = L.circle([lat, lng], { radius: acc, color: '#2563eb', weight: 1, fillOpacity: 0.08 }).addTo(stuMap);
    // center แผนที่ที่ตำแหน่งนักเรียนเอง (ครั้งแรกที่จับ GPS ได้ — จากนั้นให้ผู้ใช้เลื่อนเองได้)
    if (!stuCentered) { stuMap.setView([lat, lng], 17); stuCentered = true; }
  }
  const ev = evalZones(lat, lng);
  const btn = document.getElementById('btn-checkin');
  if (ev && ev.inside) {
    setStatus('ok', '✅', `คุณอยู่ในพื้นที่ “${esc(ev.zone.name)}” — กดเช็คอินได้เลย`);
    btn.disabled = false;
  } else {
    const d = ev ? Math.round(ev.distance) : '-';
    setStatus('bad', '🚫', `อยู่นอกพื้นที่${ev ? ` “${esc(ev.zone.name)}” (ห่าง ${d} ม.)` : ''} — เช็คอินได้ แต่จะถูกบันทึกว่า "นอกพื้นที่"`);
    btn.disabled = false; // อนุญาตให้เช็คอินนอกพื้นที่ได้ (สถานะจะเป็น "นอกพื้นที่")
  }
}

function onGeoErr(err) {
  document.getElementById('btn-checkin').disabled = true;
  setStatus('bad', '⚠️', err && err.code === err.PERMISSION_DENIED
    ? 'กรุณาอนุญาตให้เข้าถึงตำแหน่ง (GPS) แล้วเปิดหน้านี้ใหม่'
    : 'ระบุตำแหน่งไม่สำเร็จ ลองไปที่โล่ง/เปิด GPS แล้วรอสักครู่');
}

function evalZones(lat, lng) {
  let best = null;
  for (const z of activeZones) {
    const r = evalOneZone(lat, lng, z);
    if (best === null || (r.inside && !best.inside) || (r.inside === best.inside && r.distance < best.distance))
      best = { zone: z, inside: r.inside, distance: r.distance };
  }
  return best;
}
function evalOneZone(lat, lng, z) {
  if (z.type === 'polygon' && z.polygon) {
    let poly; try { poly = JSON.parse(z.polygon); } catch { return { inside: false, distance: Infinity }; }
    const inside = geoPointInPolygon(lat, lng, poly);
    return { inside, distance: inside ? 0 : geoDistToPoly(lat, lng, poly) };
  }
  const d = geoHaversine(lat, lng, z.center_lat, z.center_lng);
  return { inside: d <= z.radius_m, distance: d };
}
function geoHaversine(la1, lo1, la2, lo2) {
  const R = 6371000, tr = (d) => (d * Math.PI) / 180;
  const dLa = tr(la2 - la1), dLo = tr(lo2 - lo1);
  const a = Math.sin(dLa / 2) ** 2 + Math.cos(tr(la1)) * Math.cos(tr(la2)) * Math.sin(dLo / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}
function geoPointInPolygon(lat, lng, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const yi = poly[i][0], xi = poly[i][1], yj = poly[j][0], xj = poly[j][1];
    if ((yi > lat) !== (yj > lat) && lng < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
function geoDistToPoly(lat, lng, poly) {
  let min = Infinity;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++)
    min = Math.min(min, geoSegDist(lat, lng, poly[j][0], poly[j][1], poly[i][0], poly[i][1]));
  return min;
}
function geoSegDist(plat, plng, alat, alng, blat, blng) {
  const mLat = 111320, mLng = 111320 * Math.cos((plat * Math.PI) / 180);
  const ax = (alng - plng) * mLng, ay = (alat - plat) * mLat, bx = (blng - plng) * mLng, by = (blat - plat) * mLat;
  const dx = bx - ax, dy = by - ay, len2 = dx * dx + dy * dy;
  let t = len2 ? ((-ax) * dx + (-ay) * dy) / len2 : 0; t = Math.max(0, Math.min(1, t));
  const cx = ax + t * dx, cy = ay + t * dy;
  return Math.hypot(cx, cy);
}

function doCheckin() {
  const btn = document.getElementById('btn-checkin'), errEl = document.getElementById('checkin-err');
  errEl.textContent = '';
  document.getElementById('checkin-result').innerHTML = '';
  if (!lastFix) { errEl.textContent = 'ยังไม่ได้ตำแหน่ง กรุณารอสักครู่แล้วลองใหม่'; return; }
  // เช็คอินได้ทั้งในและนอกพื้นที่ — เซิร์ฟเวอร์เป็นผู้ตัดสินสถานะ (in_range / out_of_range)
  setBtnLoading(btn, true, 'กำลังเช็คอิน…');
  api('/checkin', { method: 'POST', body: { lat: lastFix.lat, lng: lastFix.lng }, tokenKey: TOKEN_KEY })
    .then((res) => {
      renderResult(res); loadHistory();
      if (res.ok) toast('เช็คอินสำเร็จ 🎉 กดซ้ำได้ทุกครั้งที่ครูแจ้ง', 'ok');
      else toast('เช็คอินแล้ว — บันทึกสถานะ "นอกพื้นที่"', 'bad');
    })
    .catch((err) => { errEl.textContent = err.message; })
    .finally(() => { setBtnLoading(btn, false); });
}

function renderResult(res) {
  const el = document.getElementById('checkin-result');
  el.innerHTML = res.ok
    ? `<div class="banner ok"><span class="ic">✅</span><span>${esc(res.message)} · ห่าง ${res.distance_m} ม.</span></div>`
    : `<div class="banner bad"><span class="ic">🚫</span><span>${esc(res.message)}</span></div>`;
}

async function loadHistory() {
  try {
    const { checkins } = await api('/checkin/mine', { tokenKey: TOKEN_KEY });
    const el = document.getElementById('history');
    if (!checkins.length) { el.innerHTML = '<p class="muted">ยังไม่มีประวัติ</p>'; return; }
    el.innerHTML = checkins.map((c) => {
      const pill = c.status === 'in_range' ? '<span class="pill green">ผ่าน</span>' : '<span class="pill red">นอกพื้นที่</span>';
      return `<div class="between" style="padding:9px 0;border-bottom:1px solid var(--border)">
        <span class="small">${fmtDateTime(c.checked_at)}</span>
        <span>${pill} <span class="muted small">${c.distance_m} ม.</span></span></div>`;
    }).join('');
  } catch { /* ignore */ }
}

boot();
