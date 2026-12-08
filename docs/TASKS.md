# 糰子快答工作項目

狀態：`done` 完成、`pending` 未做（環境做不到）。

| ID | 角色 | 工作 | 相依 | 交付物 | 驗收方式 | 狀態 |
| --- | --- | --- | --- | --- | --- | --- |
| T1 | 產品與體驗 | 共用規格（含裁定 1–25） | 無 | `docs/SPEC.md` | 與實作的階段、路徑、計分一致 | done |
| T2 | 產品與體驗 | 工作板 | T1 | `docs/TASKS.md` | 欄位含角色、相依、交付、驗收、狀態 | done |
| T3 | 產品與體驗 | 決策紀錄 | T1 | `docs/ROLES.md` | 四個角色都有紀錄 | done |
| T4 | 前端與角色 | 糰糰分配與 3D／2D 舞台 | T1 | `public/mochi.js`、`public/js/stage3d.js`、`public/js/stage2d.js` | 40 slot 顏色+花紋不重複；截圖 06 | done |
| T5 | 前端與角色 | 首頁載入示範題並開房 | T1 | `public/index.html`、`public/js/home.js` | E2E；截圖 01 | done |
| T6 | 前端與角色 | 投影主控（QR、跑位、控制列） | T4、T8 | `public/host.html`、`public/js/host.js` | E2E 解 QR；截圖 02、04、05、06 | done |
| T7 | 前端與角色 | 手機只顯示題目與選項 | T8 | `public/play.html`、`public/js/play.js` | E2E 無已作答人數、公布前無正解；截圖 03 | done |
| T8 | 後端與部署 | 狀態機、計分、slot、主持憑證、跑位鎖定 | T1 | `server/store.js`、`server/views.js` | `npm run test:unit` | done |
| T9 | 後端與部署 | 依角色推送，學生公布前無正解 | T8 | `server/app.js` | 單元與負載測試掃描 payload | done |
| T10 | 後端與部署 | 學生 token 重連 | T9 | store + `play.js` | 負載測試恢復 slot 與答案 | done |
| T11 | 後端與部署 | `PUBLIC_URL` 與 QR | T1 | `server/public-url.js`、card API | 單元網址；E2E 解碼 | done |
| T12 | 後端與部署 | 示範題與匯入 | T1 | `server/demo-questions.json`、`server/questions.js` | 8 題、兩種題型、選項數與秒數 | done |
| T13 | 後端與部署 | 啟動與部署說明 | T9 | `README.md`、`Dockerfile`、`render.yaml`、`fly.toml` | `npm start` 後 `/api/health` 為 200 | done |
| T14 | 前端與角色 | 3D 舞台視覺（40 隻站位） | T6 | `docs/screenshots/06-projector-3d-zones.png` | 平均 ≥ 30 fps、最低 ≥ 20 fps | done |
| T15 | 測試 | 單元測試 | T8–T12 | `tests/unit/game.test.js` | 11 項通過 | done |
| T16 | 測試 | 40 人負載 | T9、T10 | `scripts/loadtest.js` | 接受 40、重複 40、爆量 45 ms、無洩漏 | done |
| T17 | 測試 | E2E 與截圖 | T5–T7 | `tests/e2e/game.spec.js`、`docs/screenshots/` | 2 項通過 | done |
| T18 | 測試 | 測試報告對照 AC-01–27 | T15–T17 | `docs/TEST_REPORT.md` | 模擬、真機、待驗證分開 | done |
| T19 | 測試 | 真機與公開 HTTPS | T13 | 部署後補測 | iPhone Safari、Android Chrome、行動數據 | pending |
