import { Router } from 'express';
import { db } from '../db/index.js';
import { requireRole } from '../lib/middleware.js';
import { signToken } from '../lib/auth.js';
import { notifyAdmin } from '../lib/notify.js';
import type { Student } from '../types.js';

export const studentsRouter = Router();

/** ข้อมูลตัวเองของนักเรียน (ต้อง login) */
studentsRouter.get('/me', requireRole('student'), (req, res) => {
  const student = db
    .prepare('SELECT * FROM students WHERE line_user_id = ?')
    .get(req.auth!.sub) as Student | undefined;
  res.json({ registered: Boolean(student), student: student ?? null });
});

/**
 * ลงทะเบียนครั้งแรก — ผูก LINE user id กับข้อมูลนักเรียน
 * ถ้าเคยลงทะเบียนแล้ว = อัปเดตข้อมูล (upsert)
 */
studentsRouter.post('/register', requireRole('student'), (req, res) => {
  const lineUserId = req.auth!.sub;
  const { seat_no, full_name, class_room, phone, guardian_phone, line_name, line_picture } = req.body ?? {};

  if (!full_name || seat_no === undefined || seat_no === null || String(seat_no).trim() === '') {
    return res.status(400).json({ error: 'ต้องกรอกเลขที่และชื่อ-สกุล' });
  }

  const existing = db
    .prepare('SELECT * FROM students WHERE line_user_id = ?')
    .get(lineUserId) as Student | undefined;

  const vals = {
    seat_no: Number(seat_no) || 0,
    full_name: String(full_name),
    class_room: String(class_room ?? ''),
    phone: String(phone ?? ''),
    guardian_phone: String(guardian_phone ?? ''),
  };

  if (existing && existing.status === 'approved') {
    // อนุมัติแล้วแก้ไข → เก็บเป็น "คำขอแก้ไข" ไม่แตะข้อมูลเดิม
    // (ยังเช็คอินด้วยข้อมูลเดิมได้ จนกว่าครูจะอนุมัติคำขอ)
    db.prepare('UPDATE students SET pending_edit = ? WHERE line_user_id = ?')
      .run(JSON.stringify(vals), lineUserId);
    void notifyAdmin(`✏️ ${existing.full_name} (เลขที่ ${existing.seat_no}) ขอแก้ไขข้อมูล — รอครูอนุมัติ`);
  } else if (existing) {
    // ยังไม่อนุมัติ (pending/rejected) → แก้ไขตรง ๆ แล้วกลับไปสถานะรอตรวจสอบ
    db.prepare(
      `UPDATE students SET seat_no = ?, full_name = ?, class_room = ?, phone = ?, guardian_phone = ?,
              status = 'pending', review_note = '', pending_edit = NULL
       WHERE line_user_id = ?`,
    ).run(vals.seat_no, vals.full_name, vals.class_room, vals.phone, vals.guardian_phone, lineUserId);
    void notifyAdmin(`📝 นักเรียนแก้ไขข้อมูลและรอตรวจสอบใหม่: ${vals.full_name}`);
  } else {
    db.prepare(
      `INSERT INTO students (line_user_id, seat_no, full_name, class_room, phone, guardian_phone, line_name, line_picture)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(lineUserId, vals.seat_no, vals.full_name, vals.class_room, vals.phone, vals.guardian_phone, String(line_name ?? ''), String(line_picture ?? ''));
    void notifyAdmin(`🆕 มีนักเรียนใหม่รออนุมัติ: ${vals.full_name} เลขที่ ${vals.seat_no}`);
  }

  const student = db
    .prepare('SELECT * FROM students WHERE line_user_id = ?')
    .get(lineUserId) as Student;

  // ออก token ใหม่ที่มี student id แนบมาด้วย
  const token = signToken({ role: 'student', sub: lineUserId, id: student.id });
  res.json({ student, token });
});
