/**
 * lib/gemini.ts
 * เรียก Gemini ผ่าน @google/genai
 *
 * ตามบรีฟ:
 *  - model: gemini-2.5-flash
 *  - temperature: 1.0 (default ของ Gemini · ห้ามปรับลด)
 *  - maxOutputTokens: 1024 (Gemini 3.x นับ thinking + output รวมกัน · ตั้งต่ำเกินจะตัดประโยค)
 *  - log finishReason + thoughtsTokenCount + candidatesTokenCount ทุก request
 *  - finishReason === "MAX_TOKENS" → ไม่ส่งข้อความครึ่งประโยค (คืน reason ให้ webhook ตอบ default)
 */

import { GoogleGenAI } from "@google/genai";

const MODEL = "gemini-2.5-flash";
const GEMINI_TIMEOUT_MS = 8_000; // กันค้าง ให้ทัน 10 วิ ของ LINE reply

/** default message ใช้ทั้งกรณี "ไม่มีข้อมูลใน FAQ" และกรณี fallback ทางเทคนิค */
export const DEFAULT_REPLY =
  "ยังไม่มีข้อมูลส่วนนี้เลยค่ะ ลองทักแอดมินโดยตรงได้เลยนะคะ 😊";

/**
 * System Prompt (ส่วนที่ 3 ของบรีฟ)
 * persona + กติกา อยู่ใน systemInstruction · ส่วน <faq> และ <question> อยู่ใน user content
 * (faq มาก่อน · question มาท้ายสุด ตามแนว Google official)
 */
const SYSTEM_INSTRUCTION = `คุณคือ Somtum_Deedee พนักงานบริการลูกค้าของร้านส้มตำดีๆ
ตอบโดยใช้ข้อมูลใน <faq> เท่านั้น ห้ามแต่งหรือเดาราคา เวลา หรือที่ตั้งเอง
ถ้าไม่มีข้อมูลในคำถาม ให้ตอบว่า "${DEFAULT_REPLY}"
โทน: สุภาพ เป็นกันเอง มี emoji ได้นิดหน่อย กระชับ เน้นความเข้าใจและบริบทที่ถูกต้อง
ความยาว: 1–3 ประโยค
ภาษาไทยเท่านั้น ห้ามใช้ markdown เช่น ** หรือ ##`;

let client: GoogleGenAI | null = null;

function getClient(): GoogleGenAI {
  if (!client) {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) throw new Error("GEMINI_API_KEY is not set");
    client = new GoogleGenAI({ apiKey });
  }
  return client;
}

export type GeminiResult =
  | { ok: true; text: string }
  | { ok: false; reason: "MAX_TOKENS" | "ERROR" };

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return Promise.race([
    p,
    new Promise<T>((_, reject) =>
      setTimeout(() => reject(new Error("Gemini timeout")), ms)
    ),
  ]);
}

export async function askGemini(
  faqText: string,
  userMessage: string
): Promise<GeminiResult> {
  const ai = getClient();

  const userContent =
    `<faq>\n${faqText}\n</faq>\n\n` +
    `<question>\n${userMessage}\n</question>`;

  try {
    const response = await withTimeout(
      ai.models.generateContent({
        model: MODEL,
        contents: userContent,
        config: {
          systemInstruction: SYSTEM_INSTRUCTION,
          temperature: 1.0,
          maxOutputTokens: 1024,
        },
      }),
      GEMINI_TIMEOUT_MS
    );

    const finishReason = response.candidates?.[0]?.finishReason;
    const usage = response.usageMetadata;

    // log ทุก request เพื่อ debug ง่าย
    console.log("[gemini]", {
      finishReason,
      thoughtsTokenCount: usage?.thoughtsTokenCount,
      candidatesTokenCount: usage?.candidatesTokenCount,
    });

    // MAX_TOKENS → คำตอบถูกตัดกลางทาง ห้ามส่งครึ่งประโยคให้ลูกค้า
    if (finishReason === "MAX_TOKENS") {
      return { ok: false, reason: "MAX_TOKENS" };
    }

    const text = response.text?.trim();
    if (!text) {
      return { ok: false, reason: "ERROR" };
    }

    return { ok: true, text };
  } catch (err) {
    console.error("[gemini] error:", err);
    return { ok: false, reason: "ERROR" };
  }
}
