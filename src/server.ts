import express from 'express';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { config, MOCK_MODE } from './config.js';
import './db/index.js'; // init schema
import { ensureSeed } from './db/seed.js';
import { authRouter } from './routes/auth.js';
import { studentsRouter } from './routes/students.js';
import { checkinRouter } from './routes/checkin.js';
import { zonesRouter } from './routes/zones.js';
import { reportsRouter } from './routes/reports.js';
import { manageRouter } from './routes/manage.js';
import { newsRouter } from './routes/news.js';
import { leavesRouter } from './routes/leaves.js';
import { lineWebhookRouter } from './routes/lineWebhook.js';

const __dirname = dirname(fileURLToPath(import.meta.url));

ensureSeed();

const app = express();

// LINE webhook ต้องอ่าน raw body เพื่อตรวจลายเซ็น — mount ก่อน express.json
app.use('/api/line/webhook', express.raw({ type: '*/*' }), lineWebhookRouter);

app.use(express.json({ limit: '8mb' })); // รองรับรูปข่าวแบบ base64 data URL

app.use('/api/auth', authRouter);
app.use('/api/students', studentsRouter);
app.use('/api/checkin', checkinRouter);
app.use('/api/zones', zonesRouter);
app.use('/api/reports', reportsRouter);
app.use('/api/manage', manageRouter);
app.use('/api/news', newsRouter);
app.use('/api/leaves', leavesRouter);

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, mockMode: MOCK_MODE });
});

// เสิร์ฟ frontend
const publicDir = join(__dirname, '..', 'public');
// no-cache สำหรับ html/js/css — กัน browser/Cloudflare เสิร์ฟไฟล์เก่าค้างหลังอัปเดต
// (ใช้ ETag revalidate เสมอ; ไฟล์ vendor เช่น leaflet ให้ cache ยาวได้)
app.use(express.static(publicDir, {
  setHeaders(res, filePath) {
    if (/\.(html|js|css)$/.test(filePath) && !filePath.includes('/vendor/')) {
      res.setHeader('Cache-Control', 'no-cache');
    }
  },
}));
app.get('/', (_req, res) => res.redirect('/student/'));

// SPA fallback: รองรับ URL แยกต่อหน้า (History API) เช่น /teacher/students, /teacher/zones
// static ด้านบนเสิร์ฟไฟล์จริงก่อน ที่เหลือ (path ที่ไม่มีไฟล์) คืน index.html ให้ router ฝั่ง client จัดการ
function sendApp(dir: string, res: import('express').Response) {
  res.setHeader('Cache-Control', 'no-cache');
  res.sendFile(join(publicDir, dir, 'index.html'));
}
app.get(['/teacher', '/teacher/*'], (_req, res) => sendApp('teacher', res));
app.get(['/student', '/student/*'], (_req, res) => sendApp('student', res));

app.listen(config.port, () => {
  console.log(`\n🚀 Student Check-in ทำงานที่ http://localhost:${config.port}`);
  console.log(`   • นักเรียน (LIFF):  http://localhost:${config.port}/student/`);
  console.log(`   • ครู (Dashboard):  http://localhost:${config.port}/teacher/`);
  console.log(`   • โหมด: ${MOCK_MODE ? 'MOCK (ยังไม่ต่อ LINE จริง)' : 'LINE จริง'}`);
  console.log('');
});
