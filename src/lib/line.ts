import { config, MOCK_MODE } from '../config.js';
import type { LineProfile } from '../types.js';

/**
 * ระบุตัวตนผู้ใช้จาก LIFF ฝั่ง server
 *
 * - MOCK MODE (ยังไม่ตั้งค่า LINE): รับ mockUserId/mockName ตรง ๆ
 * - โหมดจริง (แนะนำ): ใช้ **access token** — LIFF รีเฟรชให้อัตโนมัติ ไม่หมดอายุค้างเหมือน id_token
 *   1) verify ว่า access token ออกให้ channel ของเราจริง (กัน token ข้ามแอป)
 *   2) ดึงโปรไฟล์ (userId/displayName/pictureUrl) จาก /v2/profile
 * - fallback: id_token (verify endpoint) เผื่อ client รุ่นเก่าที่ยังส่ง idToken มา
 */
export async function resolveLineProfile(input: {
  idToken?: string;
  accessToken?: string;
  mockUserId?: string;
  mockName?: string;
}): Promise<LineProfile> {
  if (MOCK_MODE) {
    const userId = (input.mockUserId ?? '').trim();
    if (!userId) {
      throw new AuthError('MOCK MODE: ต้องส่ง mockUserId มาด้วย');
    }
    return {
      userId: `mock:${userId}`,
      displayName: input.mockName?.trim() || `ผู้ใช้ ${userId}`,
    };
  }

  if (input.accessToken) return resolveByAccessToken(input.accessToken);
  if (input.idToken) return resolveByIdToken(input.idToken);
  throw new AuthError('ต้องส่ง accessToken หรือ idToken จาก LIFF มาด้วย');
}

/** วิธีหลัก: access token → verify channel → /v2/profile */
async function resolveByAccessToken(accessToken: string): Promise<LineProfile> {
  // 1) ตรวจว่า token นี้ออกให้ channel ของเราจริง + ยังไม่หมดอายุ
  const vr = await fetch(
    `https://api.line.me/oauth2/v2.1/verify?access_token=${encodeURIComponent(accessToken)}`,
  );
  if (!vr.ok) {
    const detail = await readErr(vr);
    console.error(`LINE access_token verify failed: status=${vr.status} detail=${detail}`);
    throw new AuthError(`ตรวจ LINE access token ไม่สำเร็จ (${vr.status}${detail ? ': ' + detail : ''})`);
  }
  const v = (await vr.json()) as { client_id?: string; expires_in?: number };
  if (v.client_id && v.client_id !== config.lineLoginChannelId) {
    console.error(`LINE token client_id mismatch: token=${v.client_id} expected=${config.lineLoginChannelId}`);
    throw new AuthError('access token ไม่ตรงกับ Channel ของระบบ');
  }

  // 2) ดึงโปรไฟล์ (ต้องมี scope "profile")
  const pr = await fetch('https://api.line.me/v2/profile', {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!pr.ok) {
    const detail = await readErr(pr);
    console.error(`LINE profile fetch failed: status=${pr.status} detail=${detail}`);
    throw new AuthError(`ดึงโปรไฟล์ LINE ไม่สำเร็จ (${pr.status}${detail ? ': ' + detail : ''})`);
  }
  const p = (await pr.json()) as { userId?: string; displayName?: string; pictureUrl?: string };
  if (!p.userId) throw new AuthError('LINE profile ไม่มี userId');
  return { userId: p.userId, displayName: p.displayName ?? 'นักเรียน', pictureUrl: p.pictureUrl };
}

/** fallback: id_token verify (มีปัญหา token หมดอายุค้างได้) */
async function resolveByIdToken(idToken: string): Promise<LineProfile> {
  const res = await fetch('https://api.line.me/oauth2/v2.1/verify', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ id_token: idToken, client_id: config.lineLoginChannelId }),
  });
  if (!res.ok) {
    const detail = await readErr(res);
    console.error(`LINE id_token verify failed: status=${res.status} client_id=${config.lineLoginChannelId} detail=${detail}`);
    throw new AuthError(`ยืนยัน LINE id_token ไม่สำเร็จ (${res.status}${detail ? ': ' + detail : ''})`);
  }
  const data = (await res.json()) as { sub?: string; name?: string; picture?: string };
  if (!data.sub) throw new AuthError('LINE id_token ไม่มี user id');
  return { userId: data.sub, displayName: data.name ?? 'นักเรียน', pictureUrl: data.picture };
}

/** อ่าน error message จาก response ของ LINE (json ก่อน, ไม่ได้ค่อย text) */
async function readErr(res: Response): Promise<string> {
  try {
    const e = (await res.json()) as { error?: string; error_description?: string; message?: string };
    return e.error_description || e.error || e.message || '';
  } catch {
    return (await res.text().catch(() => '')).slice(0, 200);
  }
}

export class AuthError extends Error {}
