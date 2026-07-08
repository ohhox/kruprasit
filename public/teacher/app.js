import { api, setToken, getToken, clearToken, fmtDateTime } from '/shared/api.js?v=3';
import { toast, setBtnLoading, confirmDialog, promptDialog, esc, skeletonRows } from '/shared/ui.js?v=3';

const TOKEN_KEY = 'teacher_token';
const ROUTES = ['report', 'students', 'zones', 'news', 'leaves', 'logs', 'users'];
const $ = (id) => document.getElementById(id);
const todayStr = () => new Date().toISOString().slice(0, 10);

/* =================== view + router =================== */
function showLogin() { $('view-login').classList.remove('hidden'); $('view-app').classList.add('hidden'); }
function showApp() { $('view-login').classList.add('hidden'); $('view-app').classList.remove('hidden'); }

function pathRoute() {
  const seg = location.pathname.replace(/\/+$/, '').split('/').pop();
  return ROUTES.includes(seg) ? seg : 'report';
}

function navigate(name, push = true) {
  if (!ROUTES.includes(name)) name = 'report';
  for (const r of ROUTES) $(`panel-${r}`).classList.toggle('hidden', r !== name);
  document.querySelectorAll('[data-nav]').forEach((b) => b.classList.toggle('active', b.dataset.nav === name));
  if (push) history.pushState({ name }, '', `/teacher/${name}`);
  window.scrollTo({ top: 0 });
  loadRoute(name);
}

function loadRoute(name) {
  if (name === 'report') loadReport();
  else if (name === 'students') loadStudents();
  else if (name === 'zones') { initMap(); loadZones(); setTimeout(() => map && map.invalidateSize(), 60); }
  else if (name === 'news') loadNewsAdmin();
  else if (name === 'leaves') loadLeavesAdmin();
  else if (name === 'logs') loadLogs();
  else if (name === 'users') loadUsers();
}

window.addEventListener('popstate', () => { if (getToken(TOKEN_KEY)) navigate(pathRoute(), false); });
document.querySelectorAll('[data-nav]').forEach((b) => (b.onclick = () => { navigate(b.dataset.nav); closeNav(); }));

/* ----- hamburger (จอเล็ก): เปิด/ปิดเมนู dropdown ----- */
const navToggleEl = $('nav-toggle'), navMenuEl = $('nav-menu');
function closeNav() {
  if (!navMenuEl) return;
  navMenuEl.classList.remove('open');
  navToggleEl.setAttribute('aria-expanded', 'false');
}
function toggleNav() {
  const open = navMenuEl.classList.toggle('open');
  navToggleEl.setAttribute('aria-expanded', open ? 'true' : 'false');
}
if (navToggleEl) navToggleEl.onclick = (e) => { e.stopPropagation(); toggleNav(); };
document.addEventListener('click', (e) => {
  if (navMenuEl && navMenuEl.classList.contains('open') &&
      !navMenuEl.contains(e.target) && !navToggleEl.contains(e.target)) closeNav();
});

function handleAuthErr(err) {
  if (err && err.status === 401) { doLogout(false); toast('เซสชันหมดอายุ กรุณาเข้าสู่ระบบใหม่', 'bad'); return true; }
  return false;
}

function errState(container, msg, retry) {
  container.innerHTML =
    `<div class="banner bad"><span class="ic">⚠️</span><span class="grow">${esc(msg)}</span>
     <button class="btn secondary sm auto" data-retry>ลองใหม่</button></div>`;
  const b = container.querySelector('[data-retry]');
  if (b) b.onclick = retry;
}
const statSkel = (n = 4) =>
  Array.from({ length: n }, () => '<div class="stat"><div class="skel skel-line" style="width:45%"></div><div class="skel skel-line" style="width:80%"></div></div>').join('');

/* =================== auth =================== */
$('btn-login').onclick = login;
$('login-pass').addEventListener('keydown', (e) => { if (e.key === 'Enter') login(); });

async function login() {
  const btn = $('btn-login'), errEl = $('login-err');
  errEl.textContent = '';
  const username = $('login-user').value.trim();
  const password = $('login-pass').value;
  if (!username || !password) { errEl.textContent = 'กรุณากรอกชื่อผู้ใช้และรหัสผ่าน'; return; }
  setBtnLoading(btn, true);
  try {
    const res = await api('/auth/teacher/login', { method: 'POST', body: { username, password } });
    setToken(TOKEN_KEY, res.token);
    $('who-name').textContent = res.teacher.full_name || res.teacher.username;
    enterApp();
    toast('เข้าสู่ระบบสำเร็จ', 'ok');
  } catch (err) {
    errEl.textContent = err.message;
  } finally {
    setBtnLoading(btn, false);
  }
}

$('btn-logout').onclick = () => doLogout(true);
function doLogout(userInitiated) {
  clearToken(TOKEN_KEY);
  showLogin();
  history.pushState({}, '', '/teacher/login');
  if (userInitiated) toast('ออกจากระบบแล้ว', 'info');
}

function tokenSub() {
  try { return JSON.parse(atob(getToken(TOKEN_KEY).split('.')[0])).sub || ''; } catch { return ''; }
}

function enterApp() {
  showApp();
  $('report-date').value = todayStr();
  $('report-date').onchange = loadReport;
  navigate(pathRoute(), true);
  refreshBadge();
}

/* =================== badge =================== */
function updateBadge(n) {
  document.querySelectorAll('[data-badge]').forEach((b) => { b.textContent = n; b.classList.toggle('hidden', !n); });
}
async function refreshBadge() {
  try { const { summary } = await api('/manage/students?status=pending', { tokenKey: TOKEN_KEY }); updateBadge((summary.pending || 0) + (summary.pending_edits || 0)); } catch { /* ignore */ }
}

/* =================== Report =================== */
async function loadReport() {
  const date = $('report-date').value || todayStr();
  const tbody = document.querySelector('#report-table tbody');
  $('report-stats').innerHTML = statSkel(5);
  tbody.innerHTML = `<tr><td colspan="7" class="center muted">กำลังโหลด <span class="spin"></span></td></tr>`;
  try {
    const { summary, rows } = await api(`/reports/daily?date=${date}`, { tokenKey: TOKEN_KEY });
    $('report-stats').innerHTML = `
      <div class="stat"><div class="n">${summary.total_students}</div><div class="l">นักเรียนทั้งหมด</div></div>
      <div class="stat good"><div class="n">${summary.checked_in}</div><div class="l">เช็คอินผ่าน</div></div>
      <div class="stat bad"><div class="n">${summary.out_of_range}</div><div class="l">นอกพื้นที่</div></div>
      <div class="stat mute"><div class="n">${summary.not_checked_in}</div><div class="l">ยังไม่เช็คอิน</div></div>
      <div class="stat"><div class="n" style="color:var(--primary-ink)">${summary.total_checkins ?? 0}</div><div class="l">จำนวนการกดทั้งหมด</div></div>`;
    drawCheckinMap(rows);
    if (!rows.length) { tbody.innerHTML = `<tr><td colspan="7" class="center muted">ยังไม่มีนักเรียนที่อนุมัติ</td></tr>`; return; }
    tbody.innerHTML = rows.map((r) => {
      let pill = '<span class="pill gray"><span class="dot"></span>ยังไม่เช็คอิน</span>';
      if (r.status === 'in_range') pill = '<span class="pill green"><span class="dot"></span>ผ่าน</span>';
      else if (r.status === 'out_of_range') pill = '<span class="pill red"><span class="dot"></span>นอกพื้นที่</span>';
      const dist = r.distance_m != null ? `${r.distance_m} ม.` : '-';
      // 1 คน 1 แถว — โชว์จำนวนครั้งที่กดเป็นป้าย เมื่อกดมากกว่า 1 ครั้ง
      const cnt = r.checkin_count > 1 ? ` <span class="pill gray">${r.checkin_count} ครั้ง</span>` : '';
      const clickable = r.checkin_count >= 1; // แตะดูตำแหน่งแต่ละครั้งได้ถ้ามีการเช็คอิน
      return `<tr class="${r.status == null ? 'row-danger' : ''}${clickable ? ' row-click' : ''}"${clickable ? ` data-student="${r.student_id}" data-name="${esc(r.full_name)}"` : ''}>
        <td><span class="seat">${esc(r.seat_no)}</span></td>
        <td>${esc(r.full_name)}${cnt}</td><td>${esc(r.class_room) || '-'}</td>
        <td>${pill}</td><td class="nowrap">${fmtDateTime(r.checked_at)}</td>
        <td>${dist}</td><td>${esc(r.guardian_phone) || '-'}</td></tr>`;
    }).join('');
    tbody.querySelectorAll('tr.row-click').forEach((tr) =>
      (tr.onclick = () => openDetail(Number(tr.dataset.student), tr.dataset.name)));
  } catch (err) {
    if (handleAuthErr(err)) return;
    tbody.innerHTML = `<tr><td colspan="7" class="center"><button class="btn secondary sm auto" id="rp-retry">โหลดไม่สำเร็จ · ลองใหม่</button></td></tr>`;
    const rb = $('rp-retry'); if (rb) rb.onclick = loadReport;
  }
}

/* =================== Students =================== */
let studentFilter = 'all';
const STATUS_PILL = {
  pending: '<span class="pill amber"><span class="dot"></span>รอตรวจสอบ</span>',
  approved: '<span class="pill green"><span class="dot"></span>อนุมัติแล้ว</span>',
  rejected: '<span class="pill red"><span class="dot"></span>ปฏิเสธ</span>',
};

document.querySelectorAll('#students-filters [data-filter]').forEach((b) => {
  b.onclick = () => { studentFilter = b.dataset.filter; syncFilterButtons(); loadStudents(); };
});
function syncFilterButtons() {
  document.querySelectorAll('#students-filters [data-filter]').forEach((b) =>
    b.classList.toggle('secondary', b.dataset.filter !== studentFilter));
}
syncFilterButtons();

async function loadStudents() {
  const list = $('students-list');
  $('students-summary').innerHTML = statSkel(3);
  list.innerHTML = skeletonRows(3);
  const q = studentFilter === 'all' ? '' : `?status=${studentFilter}`;
  let data;
  try {
    data = await api(`/manage/students${q}`, { tokenKey: TOKEN_KEY });
  } catch (err) {
    if (handleAuthErr(err)) return;
    return errState(list, 'โหลดรายชื่อไม่สำเร็จ', loadStudents);
  }
  const { students, summary } = data;
  $('students-summary').innerHTML = `
    <div class="stat warn"><div class="n">${summary.pending}</div><div class="l">รอตรวจสอบ</div></div>
    <div class="stat"><div class="n" style="color:var(--amber)">${summary.pending_edits || 0}</div><div class="l">คำขอแก้ไข</div></div>
    <div class="stat good"><div class="n">${summary.approved}</div><div class="l">อนุมัติแล้ว</div></div>
    <div class="stat bad"><div class="n">${summary.rejected}</div><div class="l">ปฏิเสธ</div></div>`;
  updateBadge((summary.pending || 0) + (summary.pending_edits || 0));

  if (!students.length) { list.innerHTML = `<div class="empty"><div class="big">🗒️</div><div class="t">ไม่มีนักเรียนในหมวดนี้</div></div>`; return; }
  list.innerHTML = students.map((s) => {
    const note = s.status === 'rejected' && s.review_note
      ? `<div class="small" style="color:var(--red)">เหตุผล: ${esc(s.review_note)}</div>` : '';
    let editPill = '', editBlock = '';
    if (s.pending_edit) {
      let pe = null; try { pe = JSON.parse(s.pending_edit); } catch { pe = null; }
      if (pe) {
        editPill = '<span class="pill amber"><span class="dot"></span>คำขอแก้ไข</span>';
        const F = [['seat_no', 'เลขที่'], ['full_name', 'ชื่อ-สกุล'], ['class_room', 'ชั้น'], ['phone', 'เบอร์'], ['guardian_phone', 'ผู้ปกครอง']];
        const diffs = F.filter(([k]) => String(s[k] ?? '') !== String(pe[k] ?? ''))
          .map(([k, label]) => `<div class="small"><b>${label}:</b> <span style="text-decoration:line-through;color:var(--muted)">${esc(s[k]) || '-'}</span> → <b style="color:var(--primary-ink)">${esc(pe[k]) || '-'}</b></div>`);
        editBlock = `<div style="margin-top:8px;padding:10px 12px;border-radius:10px;background:var(--amber-soft)">
          <div class="small" style="font-weight:700;color:var(--amber);margin-bottom:4px">✏️ ขอแก้ไขข้อมูล (รออนุมัติ)</div>
          ${diffs.join('') || '<div class="small muted">ไม่มีการเปลี่ยนแปลง</div>'}
          <div class="row tight" style="margin-top:8px">
            <button class="btn success sm auto" data-approve-edit="${s.id}">อนุมัติการแก้ไข</button>
            <button class="btn danger sm auto" data-reject-edit="${s.id}">ปฏิเสธการแก้ไข</button>
          </div></div>`;
      }
    }
    const approve = s.status !== 'approved' ? `<button class="btn success sm auto" data-approve="${s.id}">อนุมัติ</button>` : '';
    const reject = s.status !== 'rejected' ? `<button class="btn danger sm auto" data-reject="${s.id}">ปฏิเสธ</button>` : '';
    return `<div class="list-item">
      <div class="li-main">
        <div class="avatar">${s.line_picture ? `<img src="${esc(s.line_picture)}" alt="" referrerpolicy="no-referrer" />` : esc(s.seat_no)}</div>
        <div class="info">
          <div class="nm">${esc(s.full_name)} ${STATUS_PILL[s.status]} ${editPill}</div>
          <div class="sub">เลขที่ ${esc(s.seat_no)} · LINE: ${esc(s.line_name) || '-'}</div>
          <div class="sub">${esc(s.class_room) || '-'} · โทร ${esc(s.phone) || '-'} · ผู้ปกครอง ${esc(s.guardian_phone) || '-'}</div>
          ${note}${editBlock}
        </div>
      </div>
      <div class="actions">
        ${approve}${reject}
        <button class="btn secondary sm auto" data-edit="${s.id}">แก้ไข</button>
        <button class="btn secondary sm auto" data-del="${s.id}">ลบ</button>
      </div></div>`;
  }).join('');

  list.querySelectorAll('[data-approve]').forEach((b) => (b.onclick = () => setStatus(Number(b.dataset.approve), 'approved', '', b)));
  list.querySelectorAll('[data-reject]').forEach((b) => (b.onclick = () => rejectStudent(Number(b.dataset.reject), b)));
  list.querySelectorAll('[data-edit]').forEach((b) => (b.onclick = () => openStudentModal(students.find((s) => s.id === Number(b.dataset.edit)))));
  list.querySelectorAll('[data-del]').forEach((b) => (b.onclick = () => delStudent(Number(b.dataset.del))));
  list.querySelectorAll('[data-approve-edit]').forEach((b) => (b.onclick = () => reviewEdit(Number(b.dataset.approveEdit), 'approve', '', b)));
  list.querySelectorAll('[data-reject-edit]').forEach((b) => (b.onclick = () => rejectEdit(Number(b.dataset.rejectEdit), b)));
}

async function reviewEdit(id, action, note, btn) {
  setBtnLoading(btn, true);
  try {
    await api(`/manage/students/${id}/review-edit`, { method: 'POST', body: { action, note }, tokenKey: TOKEN_KEY });
    toast(action === 'approve' ? 'อนุมัติการแก้ไขแล้ว' : 'ปฏิเสธการแก้ไขแล้ว', 'ok');
    loadStudents();
  } catch (err) { if (!handleAuthErr(err)) { toast(err.message, 'bad'); setBtnLoading(btn, false); } }
}
async function rejectEdit(id, btn) {
  const note = await promptDialog({ title: 'ปฏิเสธการแก้ไข', message: 'เหตุผล (นักเรียนจะเห็น และใช้ข้อมูลเดิมต่อไป)', placeholder: 'เช่น ข้อมูลใหม่ไม่ถูกต้อง', confirmText: 'ปฏิเสธ', danger: true });
  if (note === null) return;
  reviewEdit(id, 'reject', note, btn);
}

async function setStatus(id, status, note, btn) {
  setBtnLoading(btn, true);
  try {
    await api(`/manage/students/${id}/status`, { method: 'POST', body: { status, note }, tokenKey: TOKEN_KEY });
    toast(status === 'approved' ? 'อนุมัตินักเรียนแล้ว' : 'ปฏิเสธแล้ว', 'ok');
    loadStudents();
  } catch (err) {
    if (!handleAuthErr(err)) { toast(err.message, 'bad'); setBtnLoading(btn, false); }
  }
}

async function rejectStudent(id, btn) {
  const note = await promptDialog({
    title: 'ปฏิเสธนักเรียน', message: 'ระบุเหตุผล (นักเรียนจะเห็นข้อความนี้และแก้ไขข้อมูลใหม่)',
    placeholder: 'เช่น เลขที่ไม่ถูกต้อง', value: 'ข้อมูลไม่ถูกต้อง', confirmText: 'ปฏิเสธ', danger: true,
  });
  if (note === null) return;
  setStatus(id, 'rejected', note, btn);
}

async function delStudent(id) {
  const ok = await confirmDialog({ title: 'ลบนักเรียน', message: 'ลบนักเรียนคนนี้และประวัติเช็คอินทั้งหมด?', confirmText: 'ลบ', danger: true });
  if (!ok) return;
  try {
    await api(`/manage/students/${id}`, { method: 'DELETE', tokenKey: TOKEN_KEY });
    toast('ลบแล้ว', 'ok'); loadStudents();
  } catch (err) { if (!handleAuthErr(err)) toast(err.message, 'bad'); }
}

/* ----- edit modal ----- */
let editingStudentId = null;
function openStudentModal(s) {
  editingStudentId = s.id;
  $('s-seat').value = s.seat_no; $('s-name').value = s.full_name; $('s-class').value = s.class_room;
  $('s-phone').value = s.phone; $('s-guardian').value = s.guardian_phone; $('s-err').textContent = '';
  $('student-modal').classList.remove('hidden');
}
$('s-cancel').onclick = () => $('student-modal').classList.add('hidden');
$('student-modal').addEventListener('click', (e) => { if (e.target === $('student-modal')) $('student-modal').classList.add('hidden'); });
$('s-save').onclick = async () => {
  const btn = $('s-save'), errEl = $('s-err');
  errEl.textContent = '';
  const body = {
    seat_no: $('s-seat').value.trim(), full_name: $('s-name').value.trim(),
    class_room: $('s-class').value.trim(), phone: $('s-phone').value.trim(), guardian_phone: $('s-guardian').value.trim(),
  };
  if (!body.seat_no || !body.full_name) { errEl.textContent = 'ต้องกรอกเลขที่และชื่อ-สกุล'; return; }
  setBtnLoading(btn, true);
  try {
    await api(`/manage/students/${editingStudentId}`, { method: 'PUT', body, tokenKey: TOKEN_KEY });
    $('student-modal').classList.add('hidden'); toast('บันทึกแล้ว', 'ok'); loadStudents();
  } catch (err) { if (!handleAuthErr(err)) errEl.textContent = err.message; }
  finally { setBtnLoading(btn, false); }
};

/* =================== Logs =================== */
async function loadLogs() {
  const el = $('notif-list');
  el.innerHTML = skeletonRows(4);
  let data;
  try { data = await api('/manage/notifications', { tokenKey: TOKEN_KEY }); }
  catch (err) { if (handleAuthErr(err)) return; return errState(el, 'โหลดการแจ้งเตือนไม่สำเร็จ', loadLogs); }
  const items = data.notifications || [];
  if (!items.length) { el.innerHTML = `<div class="empty"><div class="big">🔔</div><div class="t">ยังไม่มีการแจ้งเตือน</div></div>`; return; }
  el.innerHTML = items.map((n) => {
    const who = n.target_type === 'admin' ? '<span class="pill gray">ถึงครู</span>' : '<span class="pill info">ถึงนักเรียน</span>';
    const via = n.delivered ? '<span class="pill green">ส่ง LINE แล้ว</span>' : '<span class="pill gray">บันทึก log</span>';
    return `<div class="list-item" style="align-items:flex-start">
      <div class="li-main" style="align-items:flex-start">
        <div class="info">
          <div class="row tight" style="gap:6px;margin-bottom:2px">${who}${via}<span class="small faint">${fmtDateTime(n.created_at)}</span></div>
          <div>${esc(n.text)}</div>
        </div>
      </div></div>`;
  }).join('');
}
$('btn-refresh-logs').onclick = loadLogs;

/* =================== Zones + map =================== */
let map, marker, circle, polyLayer, editingId = null, mapTried = false, zoneMode = 'circle', polygonPts = [];

function initMap() {
  if (map || mapTried) return;
  mapTried = true;
  if (typeof L === 'undefined') { $('map').innerHTML = '<div class="empty"><div class="t">แผนที่โหลดไม่ได้ (เน็ตมีปัญหา) — กรอกพิกัดด้านล่างได้</div></div>'; return; }
  map = L.map('map').setView([18.846467, 98.733613], 15);
  L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { attribution: '© OpenStreetMap', maxZoom: 19 }).addTo(map);
  map.on('click', (e) => { if (zoneMode === 'polygon') addVertex(e.latlng.lat, e.latlng.lng); else setPoint(e.latlng.lat, e.latlng.lng); });
}

$('zone-type').addEventListener('change', (e) => setZoneMode(e.target.value));
$('zone-radius').addEventListener('input', drawCircle);
$('zone-lat').addEventListener('change', syncFromInputs);
$('zone-lng').addEventListener('change', syncFromInputs);
$('polygon-points').addEventListener('input', () => { polygonPts = parsePolygonText(); redrawPolygon(); });
$('btn-clear-polygon').onclick = () => { polygonPts = []; $('polygon-points').value = ''; redrawPolygon(); };

function setZoneMode(mode) {
  zoneMode = mode; $('zone-type').value = mode;
  $('circle-fields').classList.toggle('hidden', mode !== 'circle');
  $('polygon-fields').classList.toggle('hidden', mode !== 'polygon');
  $('zone-hint').textContent = mode === 'polygon' ? 'คลิกบนแผนที่เพื่อเพิ่มจุดมุมทีละจุด (อย่างน้อย 3 จุด)' : 'คลิกบนแผนที่เพื่อวางจุดศูนย์กลาง แล้วปรับรัศมี';
  if (!map) return;
  if (mode === 'polygon') { if (marker) { map.removeLayer(marker); marker = null; } if (circle) { map.removeLayer(circle); circle = null; } }
  else if (polyLayer) { map.removeLayer(polyLayer); polyLayer = null; }
}

function setPoint(lat, lng) {
  $('zone-lat').value = lat.toFixed(6); $('zone-lng').value = lng.toFixed(6);
  if (!map) return;
  if (marker) marker.setLatLng([lat, lng]); else marker = L.marker([lat, lng]).addTo(map);
  drawCircle();
}
function syncFromInputs() {
  const lat = parseFloat($('zone-lat').value), lng = parseFloat($('zone-lng').value);
  if (Number.isFinite(lat) && Number.isFinite(lng)) { setPoint(lat, lng); if (map) map.setView([lat, lng]); }
}
function drawCircle() {
  if (!map) return;
  const lat = parseFloat($('zone-lat').value), lng = parseFloat($('zone-lng').value), radius = parseFloat($('zone-radius').value) || 0;
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;
  if (circle) circle.setLatLng([lat, lng]).setRadius(radius); else circle = L.circle([lat, lng], { radius, color: '#1aa198' }).addTo(map);
}
function addVertex(lat, lng) { polygonPts.push([lat, lng]); syncPolygonText(); redrawPolygon(); }
function parsePolygonText() {
  const pts = [];
  for (const line of $('polygon-points').value.split('\n')) {
    const m = line.trim().split(','); if (m.length !== 2) continue;
    const lat = parseFloat(m[0]), lng = parseFloat(m[1]); if (Number.isFinite(lat) && Number.isFinite(lng)) pts.push([lat, lng]);
  }
  return pts;
}
function syncPolygonText() { $('polygon-points').value = polygonPts.map((p) => `${p[0].toFixed(6)},${p[1].toFixed(6)}`).join('\n'); updatePolygonCount(); }
function updatePolygonCount() { $('polygon-count').textContent = `${polygonPts.length} จุด`; }
function redrawPolygon() {
  updatePolygonCount(); if (!map) return;
  if (polyLayer) { map.removeLayer(polyLayer); polyLayer = null; }
  if (polygonPts.length >= 2) polyLayer = L.polygon(polygonPts, { color: '#1aa198' }).addTo(map);
}

$('btn-mylocation').onclick = () => {
  if (!navigator.geolocation) return toast('อุปกรณ์ไม่รองรับ GPS', 'bad');
  navigator.geolocation.getCurrentPosition((pos) => {
    const { latitude: lat, longitude: lng } = pos.coords;
    if (zoneMode === 'polygon') addVertex(lat, lng); else setPoint(lat, lng);
    if (map) map.setView([lat, lng], 16);
  }, () => toast('ระบุตำแหน่งไม่สำเร็จ', 'bad'));
};

$('btn-savezone').onclick = saveZone;
$('btn-cancelzone').onclick = resetZoneForm;

async function saveZone() {
  const btn = $('btn-savezone'), errEl = $('zone-err');
  errEl.textContent = '';
  const name = $('zone-name').value.trim();
  if (!name) { errEl.textContent = 'กรุณาตั้งชื่อพื้นที่'; return; }
  let body;
  if (zoneMode === 'polygon') {
    const pts = polygonPts.length ? polygonPts : parsePolygonText();
    if (pts.length < 3) { errEl.textContent = 'รูปหลายเหลี่ยมต้องมีอย่างน้อย 3 จุด'; return; }
    body = { name, type: 'polygon', polygon: pts };
  } else {
    const lat = parseFloat($('zone-lat').value), lng = parseFloat($('zone-lng').value), radius = parseFloat($('zone-radius').value);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) { errEl.textContent = 'กรุณาเลือกจุดบนแผนที่ หรือกรอกพิกัด'; return; }
    body = { name, type: 'circle', center_lat: lat, center_lng: lng, radius_m: radius };
  }
  setBtnLoading(btn, true);
  try {
    if (editingId) await api(`/zones/${editingId}`, { method: 'PUT', body, tokenKey: TOKEN_KEY });
    else await api('/zones', { method: 'POST', body, tokenKey: TOKEN_KEY });
    toast(editingId ? 'แก้ไขพื้นที่แล้ว' : 'เพิ่มพื้นที่แล้ว', 'ok');
    resetZoneForm(); loadZones();
  } catch (err) { if (!handleAuthErr(err)) errEl.textContent = err.message; }
  finally { setBtnLoading(btn, false); }
}

function resetZoneForm() {
  editingId = null;
  $('zone-form-title').textContent = '➕ เพิ่มพื้นที่เช็คอินใหม่';
  $('zone-name').value = ''; $('zone-radius').value = '200'; $('zone-lat').value = ''; $('zone-lng').value = '';
  $('polygon-points').value = ''; polygonPts = [];
  $('btn-cancelzone').classList.add('hidden');
  if (map) { for (const l of [marker, circle, polyLayer]) if (l) map.removeLayer(l); marker = circle = polyLayer = null; }
  setZoneMode('circle');
}

async function loadZones() {
  const el = $('zone-list');
  el.innerHTML = skeletonRows(2);
  let zones;
  try { ({ zones } = await api('/zones', { tokenKey: TOKEN_KEY })); }
  catch (err) { if (handleAuthErr(err)) return; return errState(el, 'โหลดพื้นที่ไม่สำเร็จ', loadZones); }
  if (!zones.length) { el.innerHTML = `<div class="empty"><div class="big">📍</div><div class="t">ยังไม่มีพื้นที่</div><div class="small">เพิ่มพื้นที่ด้านบน</div></div>`; return; }
  el.innerHTML = zones.map((z) => {
    const badge = z.active ? '<span class="pill green">ใช้งาน</span>' : '<span class="pill gray">ปิด</span>';
    const shape = z.type === 'polygon'
      ? `รูปหลายเหลี่ยม · ${JSON.parse(z.polygon || '[]').length} จุด`
      : `วงกลม · รัศมี ${z.radius_m} ม. · ${z.center_lat.toFixed(5)}, ${z.center_lng.toFixed(5)}`;
    return `<div class="list-item">
      <div class="li-main"><div class="avatar">📍</div><div class="info"><div class="nm">${esc(z.name)} ${badge}</div><div class="sub">${shape}</div></div></div>
      <div class="actions">
        <button class="btn secondary sm auto" data-edit="${z.id}">แก้ไข</button>
        <button class="btn secondary sm auto" data-toggle="${z.id}">${z.active ? 'ปิด' : 'เปิด'}</button>
        <button class="btn secondary sm auto" data-del="${z.id}">ลบ</button>
      </div></div>`;
  }).join('');
  el.querySelectorAll('[data-edit]').forEach((b) => (b.onclick = () => editZone(zones.find((z) => z.id === Number(b.dataset.edit)))));
  el.querySelectorAll('[data-toggle]').forEach((b) => (b.onclick = async () => {
    const z = zones.find((x) => x.id === Number(b.dataset.toggle));
    setBtnLoading(b, true);
    try { await api(`/zones/${z.id}`, { method: 'PUT', body: { active: !z.active }, tokenKey: TOKEN_KEY }); toast(z.active ? 'ปิดพื้นที่แล้ว' : 'เปิดพื้นที่แล้ว', 'ok'); loadZones(); }
    catch (err) { if (!handleAuthErr(err)) toast(err.message, 'bad'); setBtnLoading(b, false); }
  }));
  el.querySelectorAll('[data-del]').forEach((b) => (b.onclick = async () => {
    const ok = await confirmDialog({ title: 'ลบพื้นที่', message: 'ลบพื้นที่เช็คอินนี้?', confirmText: 'ลบ', danger: true });
    if (!ok) return;
    try { await api(`/zones/${b.dataset.del}`, { method: 'DELETE', tokenKey: TOKEN_KEY }); toast('ลบพื้นที่แล้ว', 'ok'); loadZones(); }
    catch (err) { if (!handleAuthErr(err)) toast(err.message, 'bad'); }
  }));
}

function editZone(z) {
  editingId = z.id;
  $('zone-form-title').textContent = `✏️ แก้ไข: ${z.name}`;
  $('zone-name').value = z.name;
  $('btn-cancelzone').classList.remove('hidden');
  if (z.type === 'polygon') {
    setZoneMode('polygon'); polygonPts = JSON.parse(z.polygon || '[]'); syncPolygonText(); redrawPolygon();
    if (map && polyLayer) map.fitBounds(polyLayer.getBounds(), { padding: [30, 30] });
  } else {
    setZoneMode('circle'); $('zone-radius').value = z.radius_m; setPoint(z.center_lat, z.center_lng);
    if (map) map.setView([z.center_lat, z.center_lng], 16);
  }
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

/* ---- checkin map (in report) ---- */
let cmap, cmapTried = false, cmapLayers = [];
function initCheckinMap() {
  if (cmap || cmapTried) return;
  cmapTried = true;
  if (typeof L === 'undefined') { $('checkin-map').innerHTML = '<div class="empty"><div class="t">แผนที่โหลดไม่ได้</div></div>'; return; }
  cmap = L.map('checkin-map').setView([18.846467, 98.733613], 15);
  L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { attribution: '© OpenStreetMap', maxZoom: 19 }).addTo(cmap);
}
async function drawCheckinMap(rows) {
  initCheckinMap();
  if (!cmap) return;
  cmapLayers.forEach((l) => cmap.removeLayer(l)); cmapLayers = [];
  try {
    const { zones } = await api('/zones', { tokenKey: TOKEN_KEY });
    zones.filter((z) => z.active).forEach((z) => {
      const style = { color: '#1aa198', weight: 2, fillOpacity: 0.08 };
      const layer = z.type === 'polygon' && z.polygon ? L.polygon(JSON.parse(z.polygon), style) : L.circle([z.center_lat, z.center_lng], { radius: z.radius_m, ...style });
      layer.addTo(cmap); cmapLayers.push(layer);
    });
  } catch { /* ignore */ }
  const pts = [];
  rows.filter((r) => r.lat != null && r.status).forEach((r) => {
    const inRange = r.status === 'in_range';
    const m = L.circleMarker([r.lat, r.lng], { radius: 8, color: '#fff', weight: 2, fillColor: inRange ? '#15926a' : '#d64545', fillOpacity: 1 });
    m.bindPopup(`<b>${esc(r.full_name)}</b><br>${inRange ? '🟢 อยู่ในพื้นที่' : '🔴 นอกพื้นที่'} · ${r.distance_m} ม.`);
    m.addTo(cmap); cmapLayers.push(m); pts.push([r.lat, r.lng]);
  });
  if (pts.length) cmap.fitBounds(pts, { padding: [40, 40], maxZoom: 17 });
  setTimeout(() => cmap.invalidateSize(), 60);
}

/* =================== News (ข่าว) =================== */
let newsImageData = null;

// ย่อรูปฝั่ง client แล้วแปลงเป็น data URL (กันไฟล์ใหญ่เกิน)
function fileToResizedDataURL(file, maxDim = 1280, quality = 0.82) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      URL.revokeObjectURL(url);
      let w = img.width, h = img.height;
      if (w > maxDim || h > maxDim) { const s = Math.min(maxDim / w, maxDim / h); w = Math.round(w * s); h = Math.round(h * s); }
      const c = document.createElement('canvas'); c.width = w; c.height = h;
      c.getContext('2d').drawImage(img, 0, 0, w, h);
      resolve(c.toDataURL('image/jpeg', quality));
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('อ่านรูปไม่สำเร็จ')); };
    img.src = url;
  });
}

$('news-image').addEventListener('change', async (e) => {
  const f = e.target.files[0];
  if (!f) { newsImageData = null; $('news-preview').innerHTML = ''; return; }
  try {
    newsImageData = await fileToResizedDataURL(f);
    $('news-preview').innerHTML = `<img src="${newsImageData}" alt="" style="width:100%;border-radius:12px;margin:2px 0 8px" />`;
  } catch { toast('อ่านรูปไม่สำเร็จ', 'bad'); newsImageData = null; $('news-preview').innerHTML = ''; }
});

$('btn-postnews').onclick = async () => {
  const btn = $('btn-postnews'), errEl = $('news-err');
  errEl.textContent = '';
  const title = $('news-title').value.trim(), body = $('news-body').value.trim();
  if (!title && !body && !newsImageData) { errEl.textContent = 'กรุณากรอกหัวข้อ เนื้อหา หรือแนบรูป'; return; }
  setBtnLoading(btn, true);
  try {
    await api('/news', { method: 'POST', body: { title, body, image: newsImageData }, tokenKey: TOKEN_KEY });
    toast('โพสต์ข่าวแล้ว', 'ok');
    $('news-title').value = ''; $('news-body').value = ''; $('news-image').value = '';
    newsImageData = null; $('news-preview').innerHTML = '';
    loadNewsAdmin();
  } catch (err) { if (!handleAuthErr(err)) errEl.textContent = err.message; }
  finally { setBtnLoading(btn, false); }
};

async function loadNewsAdmin() {
  const el = $('news-admin-list');
  el.innerHTML = skeletonRows(2);
  let data;
  try { data = await api('/news', { tokenKey: TOKEN_KEY }); }
  catch (err) { if (handleAuthErr(err)) return; return errState(el, 'โหลดข่าวไม่สำเร็จ', loadNewsAdmin); }
  const news = data.news || [];
  if (!news.length) { el.innerHTML = `<div class="empty"><div class="big">📰</div><div class="t">ยังไม่มีข่าว</div></div>`; return; }
  el.innerHTML = news.map((n) => `
    <div class="list-item" style="align-items:flex-start">
      <div class="li-main" style="align-items:flex-start;gap:10px">
        ${n.image ? `<img src="${esc(n.image)}" alt="" style="width:56px;height:56px;object-fit:cover;border-radius:10px;flex:0 0 auto" />` : '<div class="avatar">📰</div>'}
        <div class="info">
          <div class="nm">${esc(n.title) || '(ไม่มีหัวข้อ)'}</div>
          <div class="sub" style="white-space:pre-wrap">${esc(n.body)}</div>
          <div class="small faint">${fmtDateTime(n.created_at)}</div>
        </div>
      </div>
      <div class="actions"><button class="btn secondary sm auto" data-delnews="${n.id}">ลบ</button></div>
    </div>`).join('');
  el.querySelectorAll('[data-delnews]').forEach((b) => (b.onclick = async () => {
    const ok = await confirmDialog({ title: 'ลบข่าว', message: 'ลบข่าวนี้?', confirmText: 'ลบ', danger: true });
    if (!ok) return;
    try { await api(`/news/${b.dataset.delnews}`, { method: 'DELETE', tokenKey: TOKEN_KEY }); toast('ลบข่าวแล้ว', 'ok'); loadNewsAdmin(); }
    catch (err) { if (!handleAuthErr(err)) toast(err.message, 'bad'); }
  }));
}

/* =================== Leaves (แจ้งลา) =================== */
async function loadLeavesAdmin() {
  const el = $('leaves-admin-list');
  el.innerHTML = skeletonRows(3);
  let data;
  try { data = await api('/leaves', { tokenKey: TOKEN_KEY }); }
  catch (err) { if (handleAuthErr(err)) return; return errState(el, 'โหลดการแจ้งลาไม่สำเร็จ', loadLeavesAdmin); }
  const leaves = data.leaves || [];
  if (!leaves.length) { el.innerHTML = `<div class="empty"><div class="big">📝</div><div class="t">ยังไม่มีการแจ้งลา</div></div>`; return; }
  el.innerHTML = leaves.map((l) => {
    const label = l.leave_type === 'personal' ? '<span class="pill amber">ลากิจ</span>' : '<span class="pill info">ลาป่วย</span>';
    const range = l.from_date === l.to_date ? l.from_date : `${l.from_date} → ${l.to_date}`;
    return `<div class="list-item" style="align-items:flex-start">
      <div class="li-main" style="align-items:flex-start"><div class="avatar">📝</div>
        <div class="info">
          <div class="nm">${esc(l.full_name)} ${label}</div>
          <div class="sub">เลขที่ ${esc(l.seat_no)} · ${esc(l.class_room) || '-'} · <b>${esc(range)}</b></div>
          <div class="sub">${esc(l.reason)}</div>
          <div class="small faint">แจ้งเมื่อ ${fmtDateTime(l.created_at)}</div>
        </div>
      </div></div>`;
  }).join('');
}
$('btn-refresh-leaves').onclick = loadLeavesAdmin;

/* =================== Users (จัดการบัญชีครู) =================== */
async function loadUsers() {
  loadLineConnect();
  const el = $('users-list');
  el.innerHTML = skeletonRows(2);
  let data;
  try { data = await api('/manage/teachers', { tokenKey: TOKEN_KEY }); }
  catch (err) { if (handleAuthErr(err)) return; return errState(el, 'โหลดรายชื่อผู้ใช้ไม่สำเร็จ', loadUsers); }
  const teachers = data.teachers || [];
  el.innerHTML = teachers.map((t) => {
    const lineTag = t.line_connected ? '<span class="pill green">LINE ✓</span>' : '<span class="pill gray">ยังไม่เชื่อม LINE</span>';
    const tags = `${t.is_primary ? '<span class="pill info">บัญชีหลัก</span>' : ''} ${t.is_self ? '<span class="pill green">คุณ</span>' : ''} ${lineTag}`;
    const del = (t.is_self || t.is_primary) ? '' : `<button class="btn danger sm auto" data-deluser="${t.id}">ลบ</button>`;
    return `<div class="list-item">
      <div class="li-main"><div class="avatar">👤</div>
        <div class="info">
          <div class="nm">${esc(t.full_name) || esc(t.username)} ${tags}</div>
          <div class="sub">ชื่อผู้ใช้: ${esc(t.username)}</div>
        </div>
      </div>
      <div class="actions">
        <button class="btn secondary sm auto" data-pwuser="${t.id}">เปลี่ยนรหัสผ่าน</button>
        ${del}
      </div></div>`;
  }).join('');
  el.querySelectorAll('[data-pwuser]').forEach((b) => (b.onclick = () =>
    changePw(Number(b.dataset.pwuser), teachers.find((t) => t.id === Number(b.dataset.pwuser)), b)));
  el.querySelectorAll('[data-deluser]').forEach((b) => (b.onclick = () => delUser(Number(b.dataset.deluser))));
}

$('btn-adduser').onclick = async () => {
  const btn = $('btn-adduser'), errEl = $('u-err');
  errEl.textContent = '';
  const username = $('u-username').value.trim(), password = $('u-password').value, full_name = $('u-fullname').value.trim();
  if (!username || !password) { errEl.textContent = 'กรุณากรอกชื่อผู้ใช้และรหัสผ่าน'; return; }
  if (password.length < 6) { errEl.textContent = 'รหัสผ่านอย่างน้อย 6 ตัวอักษร'; return; }
  setBtnLoading(btn, true);
  try {
    await api('/manage/teachers', { method: 'POST', body: { username, password, full_name }, tokenKey: TOKEN_KEY });
    toast('เพิ่มผู้ใช้แล้ว', 'ok');
    $('u-username').value = ''; $('u-password').value = ''; $('u-fullname').value = '';
    loadUsers();
  } catch (err) { if (!handleAuthErr(err)) errEl.textContent = err.message; }
  finally { setBtnLoading(btn, false); }
};

async function changePw(id, t, btn) {
  const pw = await promptDialog({
    title: 'เปลี่ยนรหัสผ่าน', message: `ตั้งรหัสผ่านใหม่ของ "${t.username}" (อย่างน้อย 6 ตัว)`,
    placeholder: 'รหัสผ่านใหม่', confirmText: 'บันทึก',
  });
  if (pw === null) return;
  if (pw.length < 6) { toast('รหัสผ่านอย่างน้อย 6 ตัวอักษร', 'bad'); return; }
  setBtnLoading(btn, true);
  try {
    await api(`/manage/teachers/${id}`, { method: 'PUT', body: { password: pw }, tokenKey: TOKEN_KEY });
    toast('เปลี่ยนรหัสผ่านแล้ว', 'ok');
  } catch (err) { if (!handleAuthErr(err)) toast(err.message, 'bad'); }
  finally { setBtnLoading(btn, false); }
}

async function delUser(id) {
  const ok = await confirmDialog({ title: 'ลบผู้ใช้', message: 'ลบบัญชีผู้ใช้นี้ออกจากระบบ?', confirmText: 'ลบ', danger: true });
  if (!ok) return;
  try {
    await api(`/manage/teachers/${id}`, { method: 'DELETE', tokenKey: TOKEN_KEY });
    toast('ลบผู้ใช้แล้ว', 'ok'); loadUsers();
  } catch (err) { if (!handleAuthErr(err)) toast(err.message, 'bad'); }
}

/* =================== เชื่อมต่อ LINE ของครู (รับ push แจ้งเตือน) =================== */
let oaBasicId = '';
async function loadLineConnect() {
  const box = $('line-connect-body');
  box.innerHTML = '<p class="muted">กำลังโหลด… <span class="spin"></span></p>';
  let s;
  try { s = await api('/manage/line/status', { tokenKey: TOKEN_KEY }); }
  catch (err) { if (handleAuthErr(err)) return; box.innerHTML = '<p class="muted">โหลดสถานะไม่สำเร็จ</p>'; return; }
  oaBasicId = s.oaBasicId || '';

  if (!s.hasMessaging) {
    box.innerHTML = '<div class="banner warn"><span class="ic">⚠️</span><span>ระบบยังไม่ได้ตั้งค่า LINE Messaging (ผู้ดูแลต้องใส่ Channel access token ก่อน) — เมื่อพร้อมจึงจะเชื่อมได้</span></div>';
    return;
  }
  if (s.connected) {
    box.innerHTML = `<div class="banner ok"><span class="ic">✅</span><span>เชื่อมต่อ LINE แล้ว — คุณจะได้รับแจ้งเตือนเมื่อนักเรียนเช็คอิน</span></div>
      <button class="btn secondary block" id="btn-line-disconnect" style="margin-top:10px">ยกเลิกการเชื่อมต่อ</button>`;
    $('btn-line-disconnect').onclick = async () => {
      const ok = await confirmDialog({ title: 'ยกเลิกการเชื่อมต่อ LINE', message: 'จะไม่ได้รับแจ้งเตือนทาง LINE อีก', confirmText: 'ยกเลิก', danger: true });
      if (!ok) return;
      try { await api('/manage/line/disconnect', { method: 'POST', tokenKey: TOKEN_KEY }); toast('ยกเลิกการเชื่อมต่อแล้ว', 'ok'); loadLineConnect(); }
      catch (err) { if (!handleAuthErr(err)) toast(err.message, 'bad'); }
    };
    return;
  }
  if (s.code) { renderConnectSteps(s.code); return; }
  box.innerHTML = `<p class="muted small">เชื่อม LINE เพื่อรับแจ้งเตือนเมื่อมีนักเรียนเช็คอิน</p>
    <button class="btn block" id="btn-line-start" style="margin-top:8px">เริ่มเชื่อมต่อ LINE</button>`;
  $('btn-line-start').onclick = async () => {
    const btn = $('btn-line-start'); setBtnLoading(btn, true);
    try { const r = await api('/manage/line/connect-code', { method: 'POST', tokenKey: TOKEN_KEY }); renderConnectSteps(r.code); }
    catch (err) { if (!handleAuthErr(err)) { toast(err.message, 'bad'); setBtnLoading(btn, false); } }
  };
}

function renderConnectSteps(code) {
  const box = $('line-connect-body');
  const addBtn = oaBasicId
    ? `<a class="btn secondary block" style="margin:6px 0 4px" href="https://line.me/R/ti/p/${encodeURIComponent(oaBasicId)}" target="_blank" rel="noopener">➕ แอด LINE OA (${esc(oaBasicId)})</a>`
    : '';
  box.innerHTML = `
    <ol class="stack sm" style="padding-left:18px;margin:0 0 10px">
      <li>แอดเพื่อน LINE Official Account ของโรงเรียน${oaBasicId ? ` — ${esc(oaBasicId)}` : ' (สแกน QR / ค้นหา ID ของ OA)'}</li>
      <li>ส่งข้อความ "โค้ด" นี้ไปหา OA ในแชต:</li>
    </ol>
    ${addBtn}
    <div class="center" style="font-size:2rem;font-weight:800;letter-spacing:.28em;background:var(--surface-2);border:1px dashed var(--border);border-radius:14px;padding:14px 8px;margin-bottom:10px">${esc(code)}</div>
    <div class="row tight">
      <button class="btn grow" id="btn-line-check">ส่งโค้ดแล้ว · ตรวจสอบ</button>
      <button class="btn secondary auto" id="btn-line-newcode">โค้ดใหม่</button>
    </div>
    <p class="small faint" style="margin-top:8px">โค้ดใช้ครั้งเดียว · หมดอายุเมื่อกดสร้างใหม่</p>`;
  $('btn-line-check').onclick = async () => {
    const btn = $('btn-line-check'); setBtnLoading(btn, true, 'กำลังตรวจ…');
    try {
      const s = await api('/manage/line/status', { tokenKey: TOKEN_KEY });
      if (s.connected) { toast('เชื่อมต่อ LINE สำเร็จ 🎉', 'ok'); loadLineConnect(); loadUsers(); }
      else { toast('ยังไม่พบการเชื่อมต่อ — ส่งโค้ดไปหา OA ก่อนแล้วลองใหม่', 'info'); setBtnLoading(btn, false); }
    } catch (err) { if (!handleAuthErr(err)) { toast(err.message, 'bad'); setBtnLoading(btn, false); } }
  };
  $('btn-line-newcode').onclick = async () => {
    try { const r = await api('/manage/line/connect-code', { method: 'POST', tokenKey: TOKEN_KEY }); renderConnectSteps(r.code); toast('สร้างโค้ดใหม่แล้ว', 'ok'); }
    catch (err) { if (!handleAuthErr(err)) toast(err.message, 'bad'); }
  };
}

/* =================== รายละเอียดการเช็คอินแต่ละครั้ง (popup + แผนที่ตำแหน่ง) =================== */
let detailMap = null, detailLayers = [];
function openDetail(studentId, name) {
  const date = $('report-date').value || todayStr();
  $('detail-title').textContent = `เช็คอิน: ${name}`;
  $('detail-list').innerHTML = skeletonRows(2);
  $('detail-modal').classList.remove('hidden');
  setTimeout(() => {
    if (typeof L !== 'undefined') {
      if (!detailMap) {
        detailMap = L.map('detail-map').setView([18.846467, 98.733613], 15);
        L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { attribution: '© OpenStreetMap', maxZoom: 19 }).addTo(detailMap);
      }
      detailMap.invalidateSize();
    }
  }, 80);
  loadDetail(studentId, date);
}

async function loadDetail(id, date) {
  let data;
  try { data = await api(`/reports/student/${id}?date=${date}`, { tokenKey: TOKEN_KEY }); }
  catch (err) { if (handleAuthErr(err)) return; $('detail-list').innerHTML = '<p class="muted">โหลดไม่สำเร็จ</p>'; return; }
  const cs = data.checkins || [];

  if (detailMap && typeof L !== 'undefined') {
    detailLayers.forEach((l) => detailMap.removeLayer(l)); detailLayers = [];
    try {
      const { zones } = await api('/zones', { tokenKey: TOKEN_KEY });
      zones.filter((z) => z.active).forEach((z) => {
        const style = { color: '#1aa198', weight: 2, fillOpacity: 0.08 };
        const layer = z.type === 'polygon' && z.polygon
          ? L.polygon(JSON.parse(z.polygon), style)
          : L.circle([z.center_lat, z.center_lng], { radius: z.radius_m, ...style });
        layer.addTo(detailMap); detailLayers.push(layer);
      });
    } catch { /* ignore */ }
    const pts = [];
    cs.forEach((c, i) => {
      if (c.lat == null) return;
      const inR = c.status === 'in_range';
      const m = L.circleMarker([c.lat, c.lng], { radius: 10, color: '#fff', weight: 2, fillColor: inR ? '#15926a' : '#d64545', fillOpacity: 1 });
      m.bindPopup(`<b>ครั้งที่ ${i + 1}</b> · ${inR ? '🟢 ในพื้นที่' : '🔴 นอกพื้นที่'}<br>${fmtDateTime(c.checked_at)} · ห่าง ${c.distance_m} ม.`);
      m.addTo(detailMap); detailLayers.push(m); pts.push([c.lat, c.lng]);
    });
    if (pts.length) detailMap.fitBounds(pts, { padding: [40, 40], maxZoom: 17 });
  }

  if (!cs.length) { $('detail-list').innerHTML = '<p class="muted">ไม่มีการเช็คอินในวันนี้</p>'; return; }
  $('detail-list').innerHTML = cs.map((c, i) => {
    const pill = c.status === 'in_range' ? '<span class="pill green">ผ่าน</span>' : '<span class="pill red">นอกพื้นที่</span>';
    const gmap = c.lat != null
      ? `<a href="https://www.google.com/maps?q=${c.lat},${c.lng}" target="_blank" rel="noopener">📍 แผนที่</a>`
      : '<span class="faint">ไม่มีพิกัด</span>';
    return `<div class="between" style="padding:10px 0;border-bottom:1px solid var(--border)">
      <span><b>ครั้งที่ ${i + 1}</b> ${pill} <span class="muted small">ห่าง ${c.distance_m} ม.</span></span>
      <span class="small faint">${fmtDateTime(c.checked_at)} · ${gmap}</span></div>`;
  }).join('');
}
$('detail-close').onclick = () => $('detail-modal').classList.add('hidden');
$('detail-modal').addEventListener('click', (e) => { if (e.target === $('detail-modal')) $('detail-modal').classList.add('hidden'); });

/* =================== boot =================== */
if (getToken(TOKEN_KEY)) { $('who-name').textContent = tokenSub(); enterApp(); }
else { showLogin(); }
