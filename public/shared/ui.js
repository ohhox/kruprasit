// UI helpers ที่ใช้ร่วมกัน: toast, ปุ่ม loading, confirm dialog, escape
export function esc(v) {
  return String(v ?? '').replace(/[&<>"]/g, (c) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
}

function toastRoot() {
  let r = document.getElementById('toast-root');
  if (!r) { r = document.createElement('div'); r.id = 'toast-root'; document.body.appendChild(r); }
  return r;
}

/** แจ้งเตือนมุมล่าง — type: 'ok' | 'bad' | 'info' */
export function toast(message, type = 'info', ms = 3200) {
  const icon = type === 'ok' ? '✓' : type === 'bad' ? '✕' : 'ℹ';
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  el.innerHTML = `<span class="ic">${icon}</span><span>${esc(message)}</span>`;
  toastRoot().appendChild(el);
  setTimeout(() => {
    el.classList.add('out');
    setTimeout(() => el.remove(), 220);
  }, ms);
}

/** สลับปุ่มเป็นสถานะ loading (หมุน + disable) แล้วคืนสภาพเดิม */
export function setBtnLoading(btn, loading, loadingText) {
  if (!btn) return;
  if (loading) {
    if (btn.dataset.orig == null) btn.dataset.orig = btn.innerHTML;
    btn.classList.add('loading');
    btn.disabled = true;
    btn.innerHTML = `<span class="spin"></span>${loadingText ? ' ' + esc(loadingText) : ''}`;
  } else {
    btn.classList.remove('loading');
    btn.disabled = false;
    if (btn.dataset.orig != null) { btn.innerHTML = btn.dataset.orig; delete btn.dataset.orig; }
  }
}

/** confirm ที่สวยกว่า window.confirm — คืน Promise<boolean> */
export function confirmDialog({ title = 'ยืนยัน', message = '', confirmText = 'ยืนยัน', cancelText = 'ยกเลิก', danger = false } = {}) {
  return new Promise((resolve) => {
    const ov = document.createElement('div');
    ov.className = 'overlay';
    ov.innerHTML = `
      <div class="modal" style="max-width:400px">
        <h2>${esc(title)}</h2>
        <p class="muted" style="margin-bottom:18px">${esc(message)}</p>
        <div class="row" style="justify-content:flex-end">
          <button class="btn secondary auto" data-x>${esc(cancelText)}</button>
          <button class="btn auto ${danger ? 'danger' : ''}" data-ok>${esc(confirmText)}</button>
        </div>
      </div>`;
    const done = (v) => { ov.remove(); resolve(v); };
    ov.addEventListener('click', (e) => { if (e.target === ov) done(false); });
    ov.querySelector('[data-x]').onclick = () => done(false);
    ov.querySelector('[data-ok]').onclick = () => done(true);
    document.body.appendChild(ov);
    ov.querySelector('[data-ok]').focus();
  });
}

/** prompt แบบสวย (มีช่องกรอก) — คืน Promise<string|null> (null=ยกเลิก) */
export function promptDialog({ title = '', message = '', placeholder = '', value = '', confirmText = 'ตกลง', danger = false } = {}) {
  return new Promise((resolve) => {
    const ov = document.createElement('div');
    ov.className = 'overlay';
    ov.innerHTML = `
      <div class="modal" style="max-width:420px">
        <h2>${esc(title)}</h2>
        ${message ? `<p class="muted" style="margin-bottom:12px">${esc(message)}</p>` : ''}
        <textarea data-inp rows="3" placeholder="${esc(placeholder)}">${esc(value)}</textarea>
        <div class="row" style="justify-content:flex-end;margin-top:16px">
          <button class="btn secondary auto" data-x>ยกเลิก</button>
          <button class="btn auto ${danger ? 'danger' : ''}" data-ok>${esc(confirmText)}</button>
        </div>
      </div>`;
    const inp = ov.querySelector('[data-inp]');
    const done = (v) => { ov.remove(); resolve(v); };
    ov.addEventListener('click', (e) => { if (e.target === ov) done(null); });
    ov.querySelector('[data-x]').onclick = () => done(null);
    ov.querySelector('[data-ok]').onclick = () => done(inp.value.trim());
    document.body.appendChild(ov);
    inp.focus();
  });
}

/** สร้าง skeleton หลายแถว */
export function skeletonRows(n = 3) {
  return Array.from({ length: n }, () => '<div class="skel skel-row"></div>').join('');
}

/** empty state block */
export function emptyState(emoji, title, sub = '') {
  return `<div class="empty"><div class="big">${emoji}</div><div class="t">${esc(title)}</div>${sub ? `<div class="small">${esc(sub)}</div>` : ''}</div>`;
}
