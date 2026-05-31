# Somtum_Deedee 🥗

LINE bot ที่ใช้ AI Gemini ตอบคำถามลูกค้าของร้านส้มตำดีๆ โดยอ่าน FAQ จาก Google Sheet

- **Framework:** Next.js 14 (App Router) + TypeScript
- **Deploy:** Vercel
- **LINE:** `@line/bot-sdk` (รับ event + ส่ง reply)
- **AI:** `@google/genai` → `gemini-2.5-flash` (temperature 1.0 · maxOutputTokens 1024)
- **FAQ:** Google Sheet เผยแพร่เป็น CSV · cache ใน memory 60 วินาที

## โครงไฟล์

```
app/
  api/line-webhook/route.ts   webhook หลัก (verify sig · fetch FAQ · call Gemini · reply)
  layout.tsx · page.tsx       หน้า landing เล็ก ๆ
lib/
  sheet.ts                    fetch CSV จาก Google Sheet + cache 60 วิ
  gemini.ts                   call Gemini + log tokens + guard MAX_TOKENS
vercel.json                   ตั้ง framework = nextjs (กัน Vercel detect ผิด)
.env.example                  ตัวอย่าง env vars
```

## Environment variables

ตั้งใน `.env.local` (ตอน dev) และใน **Vercel Dashboard → Settings → Environment Variables** (ตอน deploy)

| ตัวแปร | ที่มา |
| --- | --- |
| `LINE_CHANNEL_ACCESS_TOKEN` | LINE Developers Console → Messaging API |
| `LINE_CHANNEL_SECRET` | LINE Developers Console → Basic settings |
| `GEMINI_API_KEY` | Google AI Studio → API key |
| `SHEET_CSV_URL` | Google Sheet → File → Share → Publish to web → CSV |

## Google Sheet FAQ schema

แผ่นงานมี 2 คอลัมน์ (แถวแรกเป็น header):

| question | answer |
| --- | --- |
| ร้านเปิดกี่โมง | ร้านเปิดทุกวัน 10:00–21:00 น. ค่ะ |
| มีที่จอดรถไหม | มีที่จอดรถฟรี 20 คัน ด้านหลังร้านค่ะ |
| เมนูแนะนำคืออะไร | ส้มตำไทย ส้มตำปู และลาบหมูค่ะ |

## รันในเครื่อง

```bash
npm install
cp .env.example .env.local   # แล้วเติมค่าจริง
npm run dev                  # http://localhost:3000
```

ทดสอบ webhook ทำงาน: เปิด `http://localhost:3000/api/line-webhook` (GET) ต้องเห็นข้อความ running

## Deploy บน Vercel

1. ตั้ง env vars 4 ตัวบน Vercel Dashboard
2. push โค้ดขึ้น GitHub — Vercel จะ auto-deploy
3. ตั้ง Webhook URL ที่ LINE Developers Console:
   `https://<your-app>.vercel.app/api/line-webhook`
4. ดู log ที่ Vercel Dashboard → Functions (จะเห็น `[gemini]` log ทุก request)
