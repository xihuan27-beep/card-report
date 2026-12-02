import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { viteStaticCopy } from "vite-plugin-static-copy";

// pdf.js가 한글(CID) 폰트를 읽으려면 cmap 파일이 필요하다 → /cmaps 로 함께 배포
export default defineConfig({
  plugins: [
    react(),
    viteStaticCopy({
      targets: [
        { src: "node_modules/pdfjs-dist/cmaps/*", dest: "cmaps" },
        // 시연용 가상 명세서 (저장소 루트 samples/ 를 그대로 배포)
        { src: "../samples/statement_*.pdf", dest: "samples" },
      ],
    }),
  ],
  test: { environment: "node" },
} as any);
