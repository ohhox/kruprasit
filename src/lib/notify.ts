import { db } from '../db/index.js';
import { config } from '../config.js';

/**
 * ส่ง push message ผ่าน LINE Messaging API
 * คืน true ถ้าส่งสำเร็จจริง, false ถ้าอยู่โหมด mock / ไม่มี token / error
 */
export async function pushLine(to: string, text: string): Promise<boolean> {
  // mock user (mock:xxx) หรือยังไม่ตั้ง token → ไม่ push จริง
  if (!config.lineMessagingToken || !to || to.startsWith('mock:')) return false;
  try {
    const res = await fetch('https://api.line.me/v2/bot/message/push', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${config.lineMessagingToken}`,
      },
      body: JSON.stringify({ to, messages: [{ type: 'text', text }] }),
    });
    if (!res.ok) console.error('LINE push failed', res.status, await res.text());
    return res.ok;
  } catch (err) {
    console.error('LINE push error', err);
    return false;
  }
}

/** ตอบกลับข้อความใน webhook (ใช้ replyToken) */
export async function replyLine(replyToken: string, text: string): Promise<void> {
  if (!config.lineMessagingToken || !replyToken) return;
  try {
    const res = await fetch('https://api.line.me/v2/bot/message/reply', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${config.lineMessagingToken}`,
      },
      body: JSON.stringify({ replyToken, messages: [{ type: 'text', text }] }),
    });
    if (!res.ok) console.error('LINE reply failed', res.status, await res.text());
  } catch (err) {
    console.error('LINE reply error', err);
  }
}

function record(targetType: 'student' | 'admin', target: string, text: string, delivered: boolean) {
  db.prepare(
    'INSERT INTO notifications (target_type, target, text, delivered) VALUES (?, ?, ?, ?)',
  ).run(targetType, target, text, delivered ? 1 : 0);
  const tag = delivered ? 'LINE✓' : 'log';
  console.log(`🔔 [${tag}] → ${targetType}${target ? ' ' + target : ''}: ${text}`);
}

/** แจ้งเตือนนักเรียน (ไม่ throw — บันทึก log เสมอ ถึงจะ push ไม่สำเร็จ) */
export async function notifyStudent(lineUserId: string, text: string): Promise<void> {
  const delivered = await pushLine(lineUserId, text);
  record('student', lineUserId, text, delivered);
}

/**
 * แจ้งเตือนครู — push หา "ครูทุกคนที่เชื่อม LINE ไว้" (รายคน)
 * + ปลายทางสำรอง ADMIN_LINE_TARGET ถ้าตั้งไว้ (เช่น กลุ่มครู)
 * บันทึก log 1 รายการเสมอ (delivered = true ถ้ามีอย่างน้อย 1 ปลายทางที่ส่งสำเร็จ)
 */
export async function notifyAdmin(text: string): Promise<void> {
  const rows = db
    .prepare("SELECT line_user_id FROM teachers WHERE line_user_id IS NOT NULL AND line_user_id <> ''")
    .all() as Array<{ line_user_id: string }>;
  const targets = new Set(rows.map((r) => r.line_user_id));
  if (config.adminLineTarget) targets.add(config.adminLineTarget);

  let deliveredAny = false;
  for (const to of targets) {
    const ok = await pushLine(to, text);
    deliveredAny = deliveredAny || ok;
  }
  record('admin', `${targets.size} ครู`, text, deliveredAny);
}
