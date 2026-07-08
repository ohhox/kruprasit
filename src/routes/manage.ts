import { Router } from 'express';
import { db } from '../db/index.js';
import { requireRole } from '../lib/middleware.js';
import { notifyStudent } from '../lib/notify.js';
import { randomInt } from 'node:crypto';
import { hashPassword } from '../lib/auth.js';
import { config } from '../config.js';
import type { Student, StudentStatus, Teacher } from '../types.js';

export const manageRouter = Router();

// ทุก endpoint เป็นของครูเท่านั้น
manageRouter.use(requireRole('teacher'));

/** รายชื่อนักเรียนทั้งหมด + สรุปจำนวนแต่ละสถานะ (?status=pending เพื่อกรอง) */
manageRouter.get('/students', (req, res) => {
  const filter = req.query.status;
  let rows: Student[];
  if (filter === 'edits') {
    rows = db
      .prepare('SELECT * FROM students WHERE pending_edit IS NOT NULL ORDER BY class_room, seat_no')
      .all() as Student[];
  } else if (filter === 'pending' || filter === 'approved' || filter === 'rejected') {
    rows = db
      .prepare('SELECT * FROM students WHERE status = ? ORDER BY class_room, seat_no')
      .all(filter) as Student[];
  } else {
    rows = db
      .prepare('SELECT * FROM students ORDER BY class_room, seat_no')
      .all() as Student[];
  }
  const counts = db
    .prepare('SELECT status, COUNT(*) AS n FROM students GROUP BY status')
    .all() as Array<{ status: StudentStatus; n: number }>;
  const summary = { pending: 0, approved: 0, rejected: 0, pending_edits: 0 };
  for (const c of counts) summary[c.status] = c.n;
  summary.pending_edits = (
    db.prepare('SELECT COUNT(*) AS n FROM students WHERE pending_edit IS NOT NULL').get() as { n: number }
  ).n;
  res.json({ students: rows, summary });
});

/** อนุมัติ / ปฏิเสธ นักเรียน */
manageRouter.post('/students/:id/status', (req, res) => {
  const id = Number(req.params.id);
  const { status, note } = req.body ?? {};
  if (status !== 'approved' && status !== 'rejected') {
    return res.status(400).json({ error: 'status ต้องเป็น approved หรือ rejected' });
  }
  const existing = db.prepare('SELECT * FROM students WHERE id = ?').get(id) as Student | undefined;
  if (!existing) return res.status(404).json({ error: 'ไม่พบนักเรียน' });

  const reason = status === 'rejected' ? String(note ?? '') : '';
  db.prepare('UPDATE students SET status = ?, review_note = ? WHERE id = ?').run(status, reason, id);
  const student = db.prepare('SELECT * FROM students WHERE id = ?').get(id) as Student;

  // แจ้งนักเรียนผลการตรวจสอบ (fire-and-forget)
  void notifyStudent(
    existing.line_user_id,
    status === 'approved'
      ? '✅ ข้อมูลของคุณได้รับการอนุมัติแล้ว สามารถเช็คอินได้เลย'
      : `❌ ข้อมูลของคุณยังไม่ถูกต้อง${reason ? ': ' + reason : ''} — กรุณาเปิดแอปเพื่อแก้ไขข้อมูลใหม่`,
  );

  res.json({ student });
});

/** อนุมัติ/ปฏิเสธ "คำขอแก้ไข" ของนักเรียนที่อนุมัติแล้ว (approve = ใช้ข้อมูลใหม่, reject = คงข้อมูลเดิม) */
manageRouter.post('/students/:id/review-edit', (req, res) => {
  const id = Number(req.params.id);
  const { action, note } = req.body ?? {};
  const student = db.prepare('SELECT * FROM students WHERE id = ?').get(id) as Student | undefined;
  if (!student) return res.status(404).json({ error: 'ไม่พบนักเรียน' });
  if (!student.pending_edit) return res.status(400).json({ error: 'ไม่มีคำขอแก้ไขที่รออนุมัติ' });

  if (action === 'approve') {
    let v: { seat_no?: number; full_name?: string; class_room?: string; phone?: string; guardian_phone?: string };
    try { v = JSON.parse(student.pending_edit); } catch { return res.status(400).json({ error: 'ข้อมูลคำขอแก้ไขเสียหาย' }); }
    db.prepare(
      `UPDATE students SET seat_no = ?, full_name = ?, class_room = ?, phone = ?, guardian_phone = ?, pending_edit = NULL
       WHERE id = ?`,
    ).run(Number(v.seat_no) || 0, String(v.full_name ?? ''), String(v.class_room ?? ''), String(v.phone ?? ''), String(v.guardian_phone ?? ''), id);
    void notifyStudent(student.line_user_id, '✅ การแก้ไขข้อมูลของคุณได้รับการอนุมัติแล้ว');
  } else if (action === 'reject') {
    db.prepare('UPDATE students SET pending_edit = NULL WHERE id = ?').run(id);
    void notifyStudent(student.line_user_id, `❌ การแก้ไขข้อมูลถูกปฏิเสธ${note ? ': ' + String(note) : ''} — ใช้ข้อมูลเดิมต่อไป`);
  } else {
    return res.status(400).json({ error: 'action ต้องเป็น approve หรือ reject' });
  }
  const updated = db.prepare('SELECT * FROM students WHERE id = ?').get(id);
  res.json({ student: updated });
});

/** ครูแก้ไขข้อมูลนักเรียน (ไม่เปลี่ยนสถานะการอนุมัติ) */
manageRouter.put('/students/:id', (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM students WHERE id = ?').get(id) as Student | undefined;
  if (!existing) return res.status(404).json({ error: 'ไม่พบนักเรียน' });

  const { seat_no, full_name, class_room, phone, guardian_phone } = req.body ?? {};
  if (!full_name || seat_no === undefined || seat_no === null || String(seat_no).trim() === '') {
    return res.status(400).json({ error: 'ต้องกรอกเลขที่และชื่อ-สกุล' });
  }
  db.prepare(
    `UPDATE students SET seat_no = ?, full_name = ?, class_room = ?, phone = ?, guardian_phone = ?, pending_edit = NULL
     WHERE id = ?`,
  ).run(
    Number(seat_no) || 0,
    String(full_name),
    String(class_room ?? ''),
    String(phone ?? ''),
    String(guardian_phone ?? ''),
    id,
  );
  const student = db.prepare('SELECT * FROM students WHERE id = ?').get(id);
  res.json({ student });
});

/** ลบนักเรียน (พร้อมประวัติเช็คอิน — cascade) */
manageRouter.delete('/students/:id', (req, res) => {
  const id = Number(req.params.id);
  db.prepare('DELETE FROM students WHERE id = ?').run(id);
  res.json({ ok: true });
});

/** กล่องแจ้งเตือน (log การแจ้งเตือนล่าสุด) สำหรับครูดูในเว็บ */
manageRouter.get('/notifications', (_req, res) => {
  const notifications = db
    .prepare('SELECT * FROM notifications ORDER BY id DESC LIMIT 50')
    .all();
  res.json({ notifications });
});

// ===== จัดการบัญชีผู้ใช้ (ครู) — เผื่อครูหลายคนเข้ามาใช้ =====

/** รายชื่อบัญชีครูทั้งหมด (ไม่ส่ง password_hash) */
manageRouter.get('/teachers', (req, res) => {
  const teachers = db
    .prepare('SELECT id, username, full_name, line_user_id FROM teachers ORDER BY id')
    .all() as Array<{ id: number; username: string; full_name: string; line_user_id: string | null }>;
  const rows = teachers.map((t) => ({
    id: t.id,
    username: t.username,
    full_name: t.full_name,
    is_self: t.id === req.auth!.id,
    is_primary: t.username === config.teacher.username, // บัญชีหลักจาก .env — ลบไม่ได้
    line_connected: !!t.line_user_id,
  }));
  res.json({ teachers: rows });
});

/** สถานะการเชื่อม LINE ของครูที่ล็อกอินอยู่ */
manageRouter.get('/line/status', (req, res) => {
  const t = db
    .prepare('SELECT line_user_id, line_connect_code FROM teachers WHERE id = ?')
    .get(req.auth!.id) as { line_user_id: string | null; line_connect_code: string | null } | undefined;
  if (!t) return res.status(404).json({ error: 'ไม่พบบัญชี' });
  res.json({
    connected: !!t.line_user_id,
    code: t.line_connect_code,
    hasMessaging: !!config.lineMessagingToken,
    oaBasicId: config.lineOaBasicId,
  });
});

/** สร้างโค้ดเชื่อม LINE (6 หลัก) ให้ครูที่ล็อกอินอยู่ */
manageRouter.post('/line/connect-code', (req, res) => {
  let code = '';
  for (let i = 0; i < 20; i++) {
    const c = String(randomInt(0, 1_000_000)).padStart(6, '0');
    if (!db.prepare('SELECT id FROM teachers WHERE line_connect_code = ?').get(c)) { code = c; break; }
  }
  if (!code) return res.status(500).json({ error: 'สร้างโค้ดไม่สำเร็จ กรุณาลองใหม่' });
  db.prepare('UPDATE teachers SET line_connect_code = ? WHERE id = ?').run(code, req.auth!.id);
  res.json({ code });
});

/** ยกเลิกการเชื่อม LINE ของครูที่ล็อกอินอยู่ */
manageRouter.post('/line/disconnect', (req, res) => {
  db.prepare('UPDATE teachers SET line_user_id = NULL, line_connect_code = NULL WHERE id = ?').run(req.auth!.id);
  res.json({ ok: true });
});

/** เพิ่มบัญชีครูใหม่ */
manageRouter.post('/teachers', (req, res) => {
  const username = String(req.body?.username ?? '').trim();
  const password = String(req.body?.password ?? '');
  const full_name = String(req.body?.full_name ?? '').trim();
  if (!username || !password) return res.status(400).json({ error: 'ต้องกรอกชื่อผู้ใช้และรหัสผ่าน' });
  if (!/^[a-zA-Z0-9_.]{3,32}$/.test(username)) {
    return res.status(400).json({ error: 'ชื่อผู้ใช้ 3-32 ตัว ใช้ได้เฉพาะ a-z A-Z 0-9 _ .' });
  }
  if (password.length < 6) return res.status(400).json({ error: 'รหัสผ่านอย่างน้อย 6 ตัวอักษร' });
  const exists = db.prepare('SELECT id FROM teachers WHERE username = ?').get(username);
  if (exists) return res.status(409).json({ error: 'มีชื่อผู้ใช้นี้อยู่แล้ว' });
  const info = db
    .prepare('INSERT INTO teachers (username, password_hash, full_name) VALUES (?, ?, ?)')
    .run(username, hashPassword(password), full_name);
  res.json({ teacher: { id: info.lastInsertRowid, username, full_name } });
});

/** แก้ไขบัญชีครู: ชื่อ-สกุล และ/หรือ เปลี่ยนรหัสผ่าน (username เปลี่ยนไม่ได้) */
manageRouter.put('/teachers/:id', (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM teachers WHERE id = ?').get(id) as Teacher | undefined;
  if (!existing) return res.status(404).json({ error: 'ไม่พบบัญชีผู้ใช้' });
  const { full_name, password } = req.body ?? {};
  if (full_name !== undefined) {
    db.prepare('UPDATE teachers SET full_name = ? WHERE id = ?').run(String(full_name).trim(), id);
  }
  if (password !== undefined && password !== '') {
    if (String(password).length < 6) return res.status(400).json({ error: 'รหัสผ่านอย่างน้อย 6 ตัวอักษร' });
    db.prepare('UPDATE teachers SET password_hash = ? WHERE id = ?').run(hashPassword(String(password)), id);
  }
  const t = db.prepare('SELECT id, username, full_name FROM teachers WHERE id = ?').get(id);
  res.json({ teacher: t });
});

/** ลบบัญชีครู (ลบตัวเอง/บัญชีหลัก/บัญชีสุดท้ายไม่ได้ — กันล็อกตัวเองออกจากระบบ) */
manageRouter.delete('/teachers/:id', (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM teachers WHERE id = ?').get(id) as Teacher | undefined;
  if (!existing) return res.status(404).json({ error: 'ไม่พบบัญชีผู้ใช้' });
  if (id === req.auth!.id) return res.status(400).json({ error: 'ลบบัญชีของตัวเองไม่ได้' });
  if (existing.username === config.teacher.username) return res.status(400).json({ error: 'ลบบัญชีหลักของระบบไม่ได้' });
  const count = (db.prepare('SELECT COUNT(*) AS n FROM teachers').get() as { n: number }).n;
  if (count <= 1) return res.status(400).json({ error: 'ต้องมีบัญชีครูอย่างน้อย 1 บัญชี' });
  db.prepare('DELETE FROM teachers WHERE id = ?').run(id);
  res.json({ ok: true });
});
