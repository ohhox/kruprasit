import { Router } from 'express';
import { db } from '../db/index.js';
import { requireRole } from '../lib/middleware.js';
import { notifyAdmin } from '../lib/notify.js';
import type { Student } from '../types.js';

export const leavesRouter = Router();

const LEAVE_LABEL: Record<string, string> = { sick: 'ลาป่วย', personal: 'ลากิจ' };
const isDate = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s);

/** นักเรียนแจ้งลา (แจ้งอย่างเดียว ไม่ต้องรออนุมัติ) */
leavesRouter.post('/', requireRole('student'), (req, res) => {
  const student = db
    .prepare('SELECT * FROM students WHERE line_user_id = ?')
    .get(req.auth!.sub) as Student | undefined;
  if (!student) return res.status(403).json({ error: 'ยังไม่ได้ลงทะเบียน' });

  const leave_type = req.body?.leave_type === 'personal' ? 'personal' : 'sick';
  const from_date = String(req.body?.from_date ?? '').trim();
  let to_date = String(req.body?.to_date ?? '').trim();
  const reason = String(req.body?.reason ?? '').trim();

  if (!isDate(from_date)) return res.status(400).json({ error: 'กรุณาเลือกวันที่ลา' });
  if (!isDate(to_date)) to_date = from_date;
  if (to_date < from_date) return res.status(400).json({ error: 'วันที่สิ้นสุดต้องไม่ก่อนวันเริ่มลา' });
  if (!reason) return res.status(400).json({ error: 'กรุณาระบุเหตุผลการลา' });

  const info = db
    .prepare('INSERT INTO leaves (student_id, leave_type, from_date, to_date, reason) VALUES (?, ?, ?, ?, ?)')
    .run(student.id, leave_type, from_date, to_date, reason);

  const range = from_date === to_date ? from_date : `${from_date} ถึง ${to_date}`;
  void notifyAdmin(
    `📝 ${student.full_name} (เลขที่ ${student.seat_no}) แจ้ง${LEAVE_LABEL[leave_type]} ${range} — ${reason}`,
  );

  const leave = db.prepare('SELECT * FROM leaves WHERE id = ?').get(info.lastInsertRowid);
  res.json({ leave });
});

/** ประวัติการลาของตัวเอง */
leavesRouter.get('/mine', requireRole('student'), (req, res) => {
  const student = db
    .prepare('SELECT * FROM students WHERE line_user_id = ?')
    .get(req.auth!.sub) as Student | undefined;
  if (!student) return res.json({ leaves: [] });
  const leaves = db
    .prepare('SELECT * FROM leaves WHERE student_id = ? ORDER BY id DESC LIMIT 50')
    .all(student.id);
  res.json({ leaves });
});

/** ครูดูรายการแจ้งลาทั้งหมด (พร้อมข้อมูลนักเรียน) */
leavesRouter.get('/', requireRole('teacher'), (_req, res) => {
  const leaves = db
    .prepare(
      `SELECT l.*, s.full_name, s.seat_no, s.class_room
       FROM leaves l JOIN students s ON s.id = l.student_id
       ORDER BY l.id DESC LIMIT 200`,
    )
    .all();
  res.json({ leaves });
});
