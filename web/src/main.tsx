import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
// 글꼴을 앱에 함께 묶어 배포한다 (시연장 네트워크가 막혀도 Pretendard가 나오도록)
import "pretendard/dist/web/variable/pretendardvariable-dynamic-subset.css";
import "./styles.css";

createRoot(document.getElementById("root")!).render(<StrictMode><App /></StrictMode>);
