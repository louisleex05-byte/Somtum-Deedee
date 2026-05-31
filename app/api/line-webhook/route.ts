/**
 * app/api/line-webhook/route.ts
 * LINE Webhook หลัก (ส่วนที่ 4 + 5 ของบรีฟ)
 *
 * Flow:
 *   1. verify LINE signature (ผิด → 401 ทันที)
 *   2. รับ event · กรองเฉพาะ message.text
 *   3. fetch FAQ จาก Google Sheet (cache 60 วิ)
 *   4. inject FAQ + user message เข้า prompt
 *   5. call Gemini gemini-2.5-flash (temp 1.0 · maxOutputTokens 1024)
 *   6. log finishReason + thoughtsTokenCount + candidatesTokenCount
 *   7. finishReason === MAX_TOKENS → ตอบ default message
 *   8. LINE replyMessage() ภายใน 10 วิ
 *
 * Error handling:
 *   - Sheet ดึงไม่ได้ + ไม่มี cache → default message
 *   - Gemini timeout / error    → default message
 *   - LINE reply ล้มเหลว         → log + return 200 (กัน LINE retry)
 *   - signature ผิด             → 401
 */

import type { NextRequest } from "next/server";
import { validateSignature, messagingApi } from "@line/bot-sdk";
import { getFaqText } from "@/lib/sheet";
import { askGemini, DEFAULT_REPLY } from "@/lib/gemini";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const channelSecret = process.env.LINE_CHANNEL_SECRET ?? "";
const channelAccessToken = process.env.LINE_CHANNEL_ACCESS_TOKEN ?? "";
const sheetCsvUrl = process.env.SHEET_CSV_URL ?? "";

const lineClient = new messagingApi.MessagingApiClient({ channelAccessToken });

/** health check ง่าย ๆ (เปิดใน browser ได้) */
export async function GET() {
  return new Response("Somtum_Deedee webhook is running", { status: 200 });
}

export async function POST(req: NextRequest) {
  const signature = req.headers.get("x-line-signature") ?? "";
  const body = await req.text(); // ต้องใช้ raw body ในการ verify signature

  // 1. verify signature
  if (!channelSecret || !validateSignature(body, channelSecret, signature)) {
    return new Response("Invalid signature", { status: 401 });
  }

  // 2. parse events
  let events: WebhookEvent[] = [];
  try {
    events = (JSON.parse(body).events ?? []) as WebhookEvent[];
  } catch (err) {
    console.error("[webhook] invalid JSON body:", err);
    return new Response("Bad request", { status: 400 });
  }

  // ประมวลผลทุก event แบบขนาน (แต่ละ event แยก error ไม่ให้ล้มทั้งก้อน)
  await Promise.all(events.map((event) => handleEvent(event)));

  // ตอบ 200 ให้ LINE เสมอ (กัน retry)
  return new Response("OK", { status: 200 });
}

async function handleEvent(event: WebhookEvent): Promise<void> {
  // 2. กรองเฉพาะข้อความตัวอักษร
  if (event.type !== "message" || event.message?.type !== "text") return;

  const userMessage = event.message.text;
  const replyToken = event.replyToken;
  if (!replyToken) return;

  let replyText = DEFAULT_REPLY;

  try {
    // 3. ดึง FAQ (Sheet ดึงไม่ได้ + ไม่มี cache → default)
    let faqText: string;
    try {
      faqText = await getFaqText(sheetCsvUrl);
    } catch (err) {
      console.error("[webhook] sheet unavailable, replying default:", err);
      await safeReply(replyToken, DEFAULT_REPLY);
      return;
    }

    // 4–7. call Gemini · MAX_TOKENS หรือ error → default
    const result = await askGemini(faqText, userMessage);
    replyText = result.ok ? result.text : DEFAULT_REPLY;
  } catch (err) {
    console.error("[webhook] unexpected error, replying default:", err);
    replyText = DEFAULT_REPLY;
  }

  // 8. ตอบกลับ LINE
  await safeReply(replyToken, replyText);
}

async function safeReply(replyToken: string, text: string): Promise<void> {
  try {
    await lineClient.replyMessage({
      replyToken,
      messages: [{ type: "text", text }],
    });
  } catch (err) {
    // LINE reply ล้มเหลว → log แต่ไม่ throw (ปล่อยให้ route ตอบ 200)
    console.error("[webhook] LINE reply failed:", err);
  }
}

/** โครง event เท่าที่ใช้จริง (เลี่ยง type กว้างของ SDK) */
type WebhookEvent = {
  type: string;
  replyToken?: string;
  message?: {
    type: string;
    text: string;
  };
};
