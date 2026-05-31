/**
 * lib/sheet.ts
 * ดึง FAQ จาก Google Sheet (CSV public URL) แล้ว cache ไว้ใน memory 60 วินาที
 *
 * พฤติกรรมตามบรีฟ:
 *  - cache ยังไม่หมดอายุ (< 60 วิ) → คืน cache ทันที ไม่ยิง fetch
 *  - ดึงใหม่สำเร็จ → อัปเดต cache
 *  - ดึงไม่ได้ แต่มี cache เก่า → ใช้ cache เก่า (stale-while-error)
 *  - ดึงไม่ได้ และไม่มี cache เลย → throw ให้ฝั่ง webhook ตอบ default message
 */

const CACHE_TTL_MS = 60_000;

export type FaqEntry = { question: string; answer: string };

type FaqCache = {
  faqText: string;
  entries: FaqEntry[];
  fetchedAt: number;
};

let cache: FaqCache | null = null;

/**
 * Parser CSV แบบรองรับ field ที่มี comma / ขึ้นบรรทัดใหม่ ภายใน double-quote
 * (คำตอบ FAQ มักมี comma เช่น "ส้มตำไทย, ส้มตำปู")
 */
function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const c = text[i];

    if (inQuotes) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          field += '"'; // escaped quote ("")
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += c;
      }
      continue;
    }

    if (c === '"') {
      inQuotes = true;
    } else if (c === ",") {
      row.push(field);
      field = "";
    } else if (c === "\n") {
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else if (c === "\r") {
      // ข้าม \r (รองรับ CRLF จาก Google Sheets)
    } else {
      field += c;
    }
  }

  // เก็บ field/row สุดท้ายที่ค้างอยู่ (ไฟล์ที่ไม่ลงท้ายด้วย newline)
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }

  return rows;
}

function csvToEntries(text: string): FaqEntry[] {
  const rows = parseCsv(text).filter((r) => r.some((cell) => cell.trim() !== ""));
  if (rows.length === 0) return [];

  // ข้าม header แถวแรก (question, answer)
  return rows
    .slice(1)
    .map(([question = "", answer = ""]) => ({
      question: question.trim(),
      answer: answer.trim(),
    }))
    .filter((e) => e.question !== "" && e.answer !== "");
}

function formatFaq(entries: FaqEntry[]): string {
  if (entries.length === 0) return "(ยังไม่มีข้อมูล FAQ)";
  return entries
    .map((e) => `ถาม: ${e.question}\nตอบ: ${e.answer}`)
    .join("\n\n");
}

/**
 * คืนค่า FAQ ในรูปแบบข้อความพร้อม inject เข้า <faq> ของ system prompt
 */
export async function getFaqText(csvUrl: string): Promise<string> {
  if (!csvUrl) {
    throw new Error("SHEET_CSV_URL is not set");
  }

  const now = Date.now();

  // 1. cache ยังสด → ใช้เลย
  if (cache && now - cache.fetchedAt < CACHE_TTL_MS) {
    return cache.faqText;
  }

  // 2. ดึงใหม่
  try {
    const res = await fetch(csvUrl, { cache: "no-store" });
    if (!res.ok) {
      throw new Error(`Sheet fetch failed: HTTP ${res.status}`);
    }
    const text = await res.text();
    const entries = csvToEntries(text);
    const faqText = formatFaq(entries);

    cache = { faqText, entries, fetchedAt: now };
    return faqText;
  } catch (err) {
    // 3. ดึงไม่ได้ → ใช้ cache เก่า ถ้ามี
    if (cache) {
      console.error("[sheet] fetch failed, falling back to stale cache:", err);
      return cache.faqText;
    }
    // 4. ไม่มี cache เลย → โยน error ให้ webhook ตอบ default
    throw err;
  }
}
