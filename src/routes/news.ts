import { Router } from 'express';
import { db } from '../db/index.js';
import { requireRole, requireAuth } from '../lib/middleware.js';

export const newsRouter = Router();

/** รายการข่าว — นักเรียนและครูดูได้ (ล่าสุดก่อน) */
newsRouter.get('/', requireAuth, (_req, res) => {
  const news = db
    .prepare('SELECT id, title, body, image, created_at FROM news ORDER BY id DESC LIMIT 50')
    .all();
  res.json({ news });
});

/** ครูโพสต์ข่าว (แนบรูปเป็น data URL ได้) */
newsRouter.post('/', requireRole('teacher'), (req, res) => {
  const { title, body, image } = req.body ?? {};
  const t = String(title ?? '').trim();
  const b = String(body ?? '').trim();
  let img: string | null = null;
  if (image != null && image !== '') {
    const s = String(image);
    if (!/^data:image\/(png|jpe?g|gif|webp);base64,/.test(s)) {
      return res.status(400).json({ error: 'ไฟล์รูปไม่ถูกต้อง' });
    }
    if (s.length > 6_000_000) {
      return res.status(413).json({ error: 'รูปใหญ่เกินไป — กรุณาลดขนาดก่อนอัปโหลด' });
    }
    img = s;
  }
  if (!t && !b && !img) {
    return res.status(400).json({ error: 'กรุณากรอกหัวข้อ เนื้อหา หรือแนบรูป' });
  }
  const info = db.prepare('INSERT INTO news (title, body, image) VALUES (?, ?, ?)').run(t, b, img);
  const created = db
    .prepare('SELECT id, title, body, image, created_at FROM news WHERE id = ?')
    .get(info.lastInsertRowid);
  res.json({ news: created });
});

/** ครูลบข่าว */
newsRouter.delete('/:id', requireRole('teacher'), (req, res) => {
  db.prepare('DELETE FROM news WHERE id = ?').run(Number(req.params.id));
  res.json({ ok: true });
});
