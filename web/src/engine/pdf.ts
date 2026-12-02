/**
 * 브라우저에서 PDF 텍스트를 줄 단위로 뽑는다 (pdf.js). 파일은 서버로 보내지 않는다.
 * 같은 높이(y)의 글자 조각을 한 줄로 묶고, 조각 사이가 떨어져 있으면 공백을 넣는다.
 */
import * as pdfjs from "pdfjs-dist";
import workerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

interface Piece { x: number; y: number; w: number; str: string }

export async function pdfToText(data: ArrayBuffer): Promise<string> {
  const doc = await pdfjs.getDocument({
    data,
    cMapUrl: `${import.meta.env.BASE_URL}cmaps/`,
    cMapPacked: true,
  }).promise;
  const pages: string[] = [];
  for (let p = 1; p <= doc.numPages; p++) {
    const page = await doc.getPage(p);
    const content = await page.getTextContent();
    const pieces: Piece[] = [];
    for (const it of content.items) {
      if (!("str" in it) || !it.str) continue;
      pieces.push({ x: it.transform[4], y: it.transform[5], w: it.width, str: it.str });
    }
    pages.push(toLines(pieces).join("\n"));
  }
  await doc.destroy();
  return pages.join("\n");
}

function toLines(pieces: Piece[]): string[] {
  const rows: Piece[][] = [];
  for (const pc of [...pieces].sort((a, b) => b.y - a.y || a.x - b.x)) {
    const row = rows.find((r) => Math.abs(r[0].y - pc.y) < 2.5);
    if (row) row.push(pc); else rows.push([pc]);
  }
  return rows.map((r) => {
    r.sort((a, b) => a.x - b.x);
    let line = "", end = -Infinity;
    for (const pc of r) {
      const gap = pc.x - end;
      line += line && gap > 1.5 && !line.endsWith(" ") && !pc.str.startsWith(" ") ? " " + pc.str : pc.str;
      end = pc.x + pc.w;
    }
    return line.replace(/\s+/g, " ").trim();
  }).filter(Boolean);
}
