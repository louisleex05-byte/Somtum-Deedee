import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Somtum_Deedee LINE Bot",
  description: "LINE bot ตอบลูกค้าด้วย AI Gemini สำหรับร้านส้มตำดีๆ",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="th">
      <body>{children}</body>
    </html>
  );
}
