# 測試報告

日期：2026-12-07  
環境：Linux、Node.js 22.23.5、桌面 Chrome（Playwright，`--use-angle=swiftshader`）  
題組：`server/demo-questions.json`（`mochi-demo-zh-hant-001`）  
暱稱：小麻糬、紅豆圓、抹茶糰、黑糖球、花生心，以及模擬用的紅豆圓01–40、芝麻01–40。沒有使用真實學生姓名。

指令：`npm run test:unit`（11 通過）、`npm run test:load`、`npm run test:e2e`（2 通過）。

## 1. 40 人模擬（已做）

`scripts/loadtest.js` 對本機程序建立示範房間，1 位主持 + 40 位 socket 學生。`PUBLIC_URL=https://class.example.edu`。

| 項目 | 數字 |
| --- | --- |
| 加入成功 | 40 |
| slot 不重複 | 40 |
| 加入網址 | `https://class.example.edu/j/577760` |
| 第一題題型 | ox |
| 1 秒內同時送出耗時 | 46 ms |
| ack `accepted` | 40 |
| 主持已作答 n | 40 |
| 分母 N（在線 ∪ 已答） | 40 |
| 第二次送出 `duplicate` | 40 |
| 重複後已作答人數 | 仍為 40 |
| 公布前學生 payload 含 `correctOptionId` 或 `explanation` | 0 |
| 即時跑位時主持看得到的選項數 | 40 |
| 斷線後用原 token 回來 | 暱稱、slot、已選 O 都在 |
| 公布正解 | O |
| 已答者截止後再送 | `duplicate`（以第一次為準） |
| 公布中才加入再送答 | `late` |
| 學生呼叫 `host:start` | 拒絕 |

畫面以原生裝置像素繪製（最高 2 倍），開抗鋸齒、sRGB 與 ACES。1920×1080、DPR 2 的截圖是 3840×2160。放大到 100% 時，題目文字、糰糰的描邊與臉都清楚。糰糰是圓頭加短身，不是單顆圓球；答對會跳、答錯會壓扁，臉也換成開心或垂下。區域圓盤是看得見的淡色漸層（對是淺紅、錯是淺藍、四選一各一色、等候是淺灰），邊緣柔、沒有粗框。這台虛擬機只有 SwiftShader，幀率低於 30 時會把像素比往下調；上一輪圓球版本在 40 隻時平均約 **21 fps**。這一輪多了頭、描邊與臉的實例，軟體 WebGL 可能更低，但只有平均低於 30 才降像素比。使用者自己的顯示卡維持原生像素（實機疊層曾顯示約 107 fps）。

時間到才跑：單元測試確認作答中的 `stage:answered` 沒有 `optionId`，收題的 `round:closed.placements` 才有選項，1.5 秒後才 `reveal`。即時跑位時間到直接公布。

## 2. 桌面瀏覽器整場（已做，模擬）

Playwright 驅動桌面 Chrome 1440×900 當老師、390×844 當手機，走完 8 題示範題（含是非與四選一）。投影截圖另用 1920×1080。

- QR 解碼結果等於 `http://127.0.0.1:3099/j/{房間碼}`。
- 手機作答畫面沒有「已作答」人數，也沒有正解；公布後狀態列才出現「答對」。
- 學生在 `lobby`／`ready`／`answering`／`gathering` 收到的狀態都沒有 `correctOptionId`。
- 「下一題」後手機與投影題幹一致，直到「查看總結」。

## 3. 真機（未做）

| 裝置 | 狀態 |
| --- | --- |
| iPhone Safari | 待驗證。這個環境沒有實機，也沒有對外的 HTTPS 網址 |
| Android Chrome | 待驗證。同上 |

請在設好 `PUBLIC_URL=https://你的網域` 之後，用行動數據（不要只靠教室 Wi-Fi）掃描投影 QR，確認開啟的是 `/j/{6位數字}`，並各走一次是非與四選一。

## 4. 驗收編號

| ID | 結果 | 依據 |
| --- | --- | --- |
| AC-01 | 通過（房間碼依裁定改為 6 位） | E2E 載入 8 題後開房，有 QR、網址、代碼 |
| AC-02 | QR 內容通過；行動數據 HTTPS **未通過** | 見下方接手步驟 |
| AC-03 | 通過（手機依裁定 20 不畫糰糰） | 加入後投影出現可分辨糰糰；手機顯示暱稱 |
| AC-04 | 通過 | 3 秒預備後才出現題幹；作答畫面沒有正解 |
| AC-05 | 通過 | 送出一次後再點無效；主持人數只加已接受的 |
| AC-06 | 通過 | 公布才出現正解；手機分答對／答錯／未作答；截止後拒絕 |
| AC-07 | 通過 | E2E 逐題比對兩邊題幹 |
| AC-08 | 通過 | 投影完整榜；手機狀態列有名次與總分；`ended` 拒絕新加入 |
| AC-09 | 通過 | E2E 不用改資料庫就走完 8 題 |
| AC-10 | 通過 | 單元：作答中可答、公布中記未計分、結束拒絕 |
| AC-11 | 通過（模擬斷線） | 負載測試重連恢復暱稱、slot、答案 |
| AC-12 | 通過 | 時間到未送出記未作答、0 分，不進任何選項 |
| AC-13 | 依裁定 14 改寫後通過 | 重名變成 `#2`、`#3`，不拒絕；原 token 重連不是第二人 |
| AC-14 | 通過 | 提前收題保留已送答案；再按一次不會重算 |
| AC-15 | 通過 | 截止後新答案 `late`，已答者維持第一次 |
| AC-16 | 依裁定 13 改寫後通過 | 上限 60。第 61 人得到「房間已滿」。第 41 人會成功 |
| AC-17 | 部分 | `host:end` 已實作；E2E 走的是「查看總結」，沒有另按「結束課堂」 |
| AC-18 | 通過 | 錯的 hostToken、學生呼叫主持動作都會被拒 |
| AC-19 | 通過 | 預備與作答的學生 payload 沒有 `correctOptionId`、`explanation` |
| AC-20 | 部分 | 非法代碼與不存在的房間有錯誤文案；E2E 沒有另走打錯房號 |
| AC-21 | 通過 | 40 人爆量：接受數 = 主持人數 = 40，無重複紀錄 |
| AC-22 | 通過（標明是模擬） | 40 socket + 1 主持，兩題流程中的第一題集中送答 |
| AC-23 | 通過 | 20 秒題在第 5 秒答對 = 875；答錯 0；同分比累計時間 |
| AC-24 | 部分 | 逾時以伺服器時鐘為準；沒有把手機時鐘故意撥快的實機測試 |
| AC-25 | 待驗證 | iPhone Safari |
| AC-26 | 待驗證 | Android Chrome |
| AC-27 | 通過（模擬桌面 Chrome） | 控制在底部；後排可讀性未在實體教室確認 |

## 5. AC-02 還沒完成的原因與接手步驟

這個環境沒有 GitHub 登入，也沒有 Render／Fly／Railway 的部署權限，所以 QR 只能指到測試用的 `http://127.0.0.1:3099`。只靠 localhost 不算行動數據可開。

1. 把這個目錄推到一個 Git 遠端（本機分支是 `cursor/mochi-quiz-1454`）。
2. 用 Node 20 部署單一服務，啟動指令 `npm start`。
3. 設定 `PUBLIC_URL=https://你的正式網址`（不要尾端斜線）。
4. 用手機的行動數據掃描大廳 QR，確認網址是 `https://…/j/六位數字`。
5. 把結果補進本檔的 AC-02、AC-25、AC-26。

## 6. 截圖（皆為模擬）

| 檔案 | 內容 |
| --- | --- |
| `docs/screenshots/01-teacher-home.png` | 首頁、6 格房間碼、已載入 8 題 |
| `docs/screenshots/02-projector-lobby.png` | 投影大廳、QR、等待區糰糰 |
| `docs/screenshots/03-phone-question.png` | 手機 390×844，只有題幹、倒數、O/X |
| `docs/screenshots/04-reveal.png` | 公布正解與前五名，正解區有糰糰 |
| `docs/screenshots/05-finish.png` | 結束排行榜 |
| `docs/screenshots/06-projector-3d-zones.png` | 1920×1080，約 40 隻站在 O/X 區，頭上都有暱稱 |
| `docs/screenshots/11-webgl-off.png` | 關閉 WebGL 後的平面舞台，題目已開始 |
| `docs/screenshots/12-leaderboard-40.png` | 40 人總榜，前五名固定，名單可捲到第 40 名 |
| `docs/screenshots/04-phone-reveal.png` | 手機公布：答對、正解、本題分數 |
| `docs/screenshots/05-phone-end.png` | 手機結束：謝謝參加、名次、答對題數 |
| `docs/screenshots/07-ox-answering.png` | 是非作答，對照 `design/ox-answering.png` |
| `docs/screenshots/09-abcd-answering.png` | 四選一作答，對照 `design/abcd-answering.png` |
| `docs/screenshots/10-abcd-reveal.png` | 四選一公布，對照 `design/abcd-reveal.png` |
| `docs/screenshots/compare-ox-answering.png` | 左：教室參考照。右：35 人、17／5／13 的是非作答，右側保持 3840×2160 |
| `docs/screenshots/compare-abcd-answering.png` | 左：設計原型。右：目前投影 |
| `docs/screenshots/compare-abcd-reveal.png` | 左：設計原型。右：目前投影 |

## 7. 已知限制

- 房間在記憶體。程序重啟或部署平台把機器睡掉，進行中的教室會消失。請維持單一實例。
- 編輯頁沒有登入。`GET /api/demo` 不含正解；正解只在伺服器題組檔與開房後的記憶體。
- 幀率數字來自 headless Chrome 的軟體 WebGL，不是教室筆電的獨立顯卡。原始最慢幀可能掉到約 12 fps；報告裡的最低值去掉尖峰與最慢兩幀。
- 投影比對教室參考照（`compare-ox-answering.png`）。上排是人數長條，不是小籌碼。暱稱只在公布時出現。控制列仍保留「學生名單」與「結束課堂」。

## 8. 這次補上的缺陷

| 項目 | 結果 | 怎麼確認 |
| --- | --- | --- |
| BUG-001 沒有 WebGL 時投影空白、停在開始 | 已修 | Playwright 以 `--disable-webgl` 開啟主持頁，`data-mode=2d`，看得到平面糰與暱稱，按下開始後題幹出現、開始鈕隱藏。`host.html` 有 `/pack.js`。截圖 `11-webgl-off.png` |
| BUG-002 3D 頭上沒有暱稱 | 已修 | 5 人與 40 人測試都數得到同樣數量的 `.nick-tag` |
| BUG-003 40 人總榜只看得到前段且不能捲 | 已修 | 前五名固定在上方；名單 40 列，`scrollHeight` 大於可視高度，捲到底看得到最後一列。截圖 `12-leaderboard-40.png` |
| BUG-006 公布寫成「正解 O O」 | 已修 | 第一題橫幅斷言為「正解：O 對」 |
| BUG-004 手機公布沒有名次 | 已修 | 公布卡有「第 N 名 · 總分 …」，字級 14px。截圖 `04-phone-reveal.png` |
| BUG-005 等候畫面有一隻靜態糰糰 | 不是缺陷 | 依裁定 26 保留 |
| Q-36 暱稱空白要當成同一人 | 已修 | 單元測試：「小  明」與「小明」第二人變成 `小明#2` |
| TF-13 公布時跳起／垂下看不清楚 | 已修 | 答對的在原地小跳並換開心的臉；答錯的約壓 15%、略下沉，並換垂下的臉，仍看得出是糰糰。截圖 `10-abcd-reveal.png` |
| CR-1 結束後重進仍要看得到名次 | 仍在 | 單元測試：結束後用原 token 加入回傳 `resumed` 與同一位學生；新暱稱才是 `ROOM_ENDED` |

## 9. 上線前的造型

| 項目 | 結果 | 怎麼確認 |
| --- | --- | --- |
| 糰糰要有頭、短身、描邊、臉，公布時開心／垂下 | 已做 | `stage-core.js` 用實例化的身體、頭、背面描邊，以及面向鏡頭的臉貼圖（平常、開心、垂下）。答錯只壓約 15%。暱稱每幀跟頭的投影，被卡片擋住的不顯示。截圖 `10-abcd-reveal.png`、`08-ox-reveal.png` |
| 區域圓盤要看得清楚 | 已做 | 對是淺紅漸層、錯是淺藍、四選一各一色、等候是淺灰，外圈略深、邊緣淡出。截圖 `09-abcd-answering.png` |
| QR 用 PUBLIC_URL | 仍在 | `server/public-url.js` 先讀 `PUBLIC_URL`，否則用轉發標頭或這次請求的 Host。大廳截圖是 `https://class.example.edu/j/190123`，不是 127.0.0.1 |

## 10. 1080p、裝置像素比 1

投影內部像素比是 `clamp(devicePixelRatio × 2, 1.5, 2.5)`。DPR 1 先以 2 倍畫，再縮回螢幕大小。暗邊改在著色器裡逐像素計算，不再用背面外殼。低於 30 fps 時先關陰影，再減少球面分段並改用 Lambert，最後才把像素比降到 1.5，不再更低。臉貼圖有 mipmap，各向異性 16。暱稱是 DOM 文字，座標對齊裝置像素。

SwiftShader、1920×1080、DPR 1、60 隻，降完後內部像素比 1.5、緩衝 2880×1524，3 秒內 18 幀，平均約 **9.3 fps**。四張畫面截圖把像素比鎖在 2（緩衝 3840×2032），那是幀率還在 30 以上時教室投影會用的一檔。

## 11. 即時改答與頭上暱稱

預設是即時跑位。學生一點選項，投影上的糰糰就往那一區跑；截止前可以改，伺服器 120 毫秒內只收下最後一次。分數與速度加分用截止當下的最後一次。收題後再送是 `locked`。暱稱在大廳、作答、公布都跟著頭。超過 40 人時字再小一號，重疊的靠後標籤會淡出，不蓋住上方列、QR 與前五名。

同一台 SwiftShader、1920×1080、DPR 1、60 隻且頭上都有暱稱：降完後像素比 1.5、tier 2，4 秒 20 幀，平均約 **7.5 fps**（最低約 6）。畫面截圖把像素比鎖在 2。
