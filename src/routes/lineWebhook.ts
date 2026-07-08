import { Router } from 'express';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { db } from '../db/index.js';
import { config } from '../config.js';
import { replyLine } from '../lib/notify.js';
import type { Teacher } from '../types.js';

export const lineWebhookRouter = Router();

/** ตรวจลายเซ็น X-Line-Signature = base64(HMAC-SHA256(channelSecret, rawBody)) */
function validSignature(rawBody: Buffer, signature: string | undefined): boolean {
  if (!config.lineChannelSecret || !signature) return false;
  const expected = createHmac('sha256', config.lineChannelSecret).update(rawBody).digest('base64');
  const a = Buffer.from(signature);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

/**
 * รับ event จาก LINE Messaging (mount ด้วย express.raw ก่อน express.json)
 * - ครูส่ง "โค้ด" 6 หลักที่ได้จากหน้าเชื่อมต่อ → ผูก line_user_id ให้ครูคนนั้น
 * - follow/ข้อความอื่น → ตอบวิธีใช้
 */
lineWebhookRouter.post('/', (req, res) => {
  const rawBody: Buffer = Buffer.isBuffer(req.body) ? req.body : Buffer.from('');
  if (!validSignature(rawBody, req.header('x-line-signature'))) {
    return res.status(401).send('bad signature');
  }
  res.status(200).end(); // ตอบ LINE ทันที แล้วค่อยประมวลผล

  let payload: { events?: any[] };
  try { payload = JSON.parse(rawBody.toString('utf8')); } catch { return; }
  for (const ev of payload.events ?? []) {
    void handleEvent(ev);
  }
});

async function handleEvent(ev: any): Promise<void> {
  const userId: string | undefined = ev?.source?.userId;
  const replyToken: string | undefined = ev?.replyToken;

  if (ev?.type === 'follow') {
    await replyLine(replyToken!, 'สวัสดีค่ะ 🙌 พิมพ์ "โค้ด" 6 หลักที่ได้จากหน้า "เชื่อมต่อ LINE" ในระบบ เพื่อรับการแจ้งเตือน');
    return;
  }

  if (ev?.type === 'message' && ev?.message?.type === 'text' && userId) {
    const code = String(ev.message.text ?? '').trim();
    if (!/^\d{6}$/.test(code)) {
      await replyLine(replyToken!, 'กรุณาส่งเป็น "โค้ด" 6 หลักที่ได้จากหน้าเชื่อมต่อในระบบ');
      return;
    }
    const teacher = db
      .prepare('SELECT * FROM teachers WHERE line_connect_code = ?')
      .get(code) as Teacher | undefined;
    if (!teacher) {
      await replyLine(replyToken!, '❌ โค้ดไม่ถูกต้องหรือหมดอายุ — กรุณากด "สร้างโค้ดใหม่" ในระบบแล้วลองอีกครั้ง');
      return;
    }
    db.prepare('UPDATE teachers SET line_user_id = ?, line_connect_code = NULL WHERE id = ?')
      .run(userId, teacher.id);
    await replyLine(replyToken!, `✅ เชื่อมต่อสำเร็จ! คุณครู ${teacher.full_name || teacher.username} จะได้รับการแจ้งเตือนการเช็คอินของนักเรียนที่นี่`);
  }
}
