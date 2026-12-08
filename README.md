# 糰子快答 MochiQuiz

給實體教室用的即時選擇題。老師用瀏覽器投影，學生掃 QR 或輸入 6 位數字房間碼，用手機作答。不需安裝、不需帳號。

## 本機執行

需要 Node.js 20 或以上。

```bash
npm install
npm start
```

瀏覽器打開 `http://localhost:3000`。

- 老師：按「載入示範題」，再按「開房」。同一個分頁就是投影畫面。
- 學生：在首頁輸入 6 位房間碼，或直接打開 `/j/房間碼`。

## 環境變數

| 變數 | 說明 |
| --- | --- |
| `PORT` | 預設 `3000` |
| `PUBLIC_URL` | 對外網址，不要尾端斜線。QR 會編成 `{PUBLIC_URL}/j/{房間碼}`。沒設時用這次請求的 Host |

部署到會轉發的平台時一定要設 `PUBLIC_URL=https://你的網域`，否則 QR 可能指到內網，手機用行動數據打不開。

## 測試

```bash
npm run test:unit
npm run test:load
npm run test:e2e
```

`test:e2e` 會用本機 Chrome，並把截圖寫到 `docs/screenshots/`。

## Docker

```bash
docker build -t mochi-quiz .
docker run --rm -p 3000:3000 -e PUBLIC_URL=https://你的網域 mochi-quiz
```

## 部署

維持**一個**程序。房間狀態在記憶體裡，多開或平台自動休眠會讓進行中的教室消失。

### Render

使用儲存庫裡的 `render.yaml`。環境變數加 `PUBLIC_URL`（例如 `https://mochi-quiz.onrender.com`）。建置 `npm install`，啟動 `npm start`。健康檢查路徑 `/api/health`。免費方案會休眠，不適合正在上課時使用。

### Fly.io

```bash
fly launch --no-deploy
fly secrets set PUBLIC_URL=https://你的應用.fly.dev
fly deploy
```

`fly.toml` 把機器維持在至少 1 台，避免答題中被關掉。

### Railway

用 Nixpacks 偵測 Node。啟動指令維持 `npm start`。設定 `PUBLIC_URL=https://你的應用.up.railway.app`。

## 技術

Node.js、Express、Socket.IO、three.js（本機檔案，頁面不連 CDN）。規格在 `docs/SPEC.md`，測試數字在 `docs/TEST_REPORT.md`。
