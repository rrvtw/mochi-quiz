# 糰子快答 MochiQuiz 規格

版本：1.1（含裁定 1–25）  
介面語言：繁體中文（zh-TW）  
同時在線目標：1 位老師 + 40 位學生（房間上限 60）

單一 Node.js 程序。老師用瀏覽器投影，學生用手機瀏覽器加入，不安裝、不註冊。

若本檔與較早的畫面稿衝突，以裁定 20–25 為準：手機極簡、投影是 3D 主舞台、跑位時機可切、人數分母用聯集。

## 畫面

| 路徑 | 誰 | 內容 |
| --- | --- | --- |
| `/` | 兩者 | 6 格房間碼，滿 6 碼前往 `/j/{代碼}`。老師可載入示範題或匯入 JSON 後開房 |
| `/host/{代碼}` | 老師 | 主控即投影。底部控制列。沒有第二個投影網址 |
| `/j/{代碼}` | 學生 | 輸入暱稱後，只顯示題目、選項與一行狀態 |

房間碼是 6 位數字（可含前導 0）。QR 內容是 `PUBLIC_URL + /j/ + 房間碼`。`PUBLIC_URL` 去掉尾端斜線；沒設時用 `X-Forwarded-Proto` 與 `X-Forwarded-Host`，否則用這次請求的協定與 Host。部署時必須把 `PUBLIC_URL` 設成對外的 `https://` 網址，手機才走得了行動數據。

開房回 `hostToken`，只放在老師瀏覽器的 `localStorage`。主持動作一律由伺服器核對這個憑證。沒有老師帳號。開房後題目凍結。v1 內建示範題；JSON 匯入可選，沒有匯出。

## 狀態機

```mermaid
stateDiagram-v2
  [*] --> lobby
  lobby --> ready: host:start
  ready --> answering: 3 秒預備結束
  answering --> reveal: 即時跑位且收題或時間到
  answering --> gathering: 時間到才跑且收題或時間到
  gathering --> reveal: 約 1.5 秒後
  reveal --> ready: host:next 還有下一題
  reveal --> ended: host:next 最後一題（查看總結）
  ended --> [*]
```

`host:end` 可在中途結束整場。若該題是「時間到才跑」且仍在作答，先進入聚集再結算。

預備 3 秒不送題幹與選項。作答計時從預備結束才開始。倒數歸零時，已選但沒按第二次送出的答案不會自動送出。

## 跑位

每題開考前可選，一進入 `ready` 就鎖定到該題結束公布：

| 值 | 按鈕 | 行為 |
| --- | --- | --- |
| `live`（預設） | 即時跑位 | 送出後主持立刻看得到選項，糰糰跑向該區 |
| `deferred` | 時間到才跑 | 作答中只送 `stage:answered`（沒有 optionId）與 `stage:progress`。收題送 `round:closed.placements`，約 1.5 秒後才 `reveal`。即時跑位則時間到立刻公布，不等動畫 |

學生快照永遠沒有別人的選項，公布前也沒有 `correctOptionId` 與 `explanation`。提前收題在「時間到才跑」裡一樣先跑再公布。

## 投影舞台

高角度 3D（three.js，由本機 `/vendor/three.module.js` 提供，不靠 CDN）。舞台直接沿用設計原型的 `stage-core.js`／`mascot3d.js`：淺紫背景、厚色圓區、圓區上的 O 對／X 錯或 A–D 文字、圓臉糰糰（花紋貼圖、芽、腳、光圈）。沒有 WebGL 時改畫同一套站位。

糰糰用 `Mochi.assign(房間碼字串, slot)` 的顏色、花紋、身分表情。伺服器在加入時給房內最小未用 slot，重連沿用。站上選項區後腳下亮該區顏色的光圈。公布時正解區維持原色並發光，其他區變淡；答對的跳、答錯的垂下。40 隻在 SwiftShader 上把腳、芽、影子、光圈收成 InstancedMesh，內部緩衝寬度上限 720，目標平均至少 30 fps、最低至少 20 fps。

上方是房間碼、題號、圓形倒數，以及各選項人數籌碼（只有主持看得到選項時；時間到才跑則改成已作答條）。題目在左上。QR 在右下。底部深色控制列有即時跑位／時間到才跑，以及提前結束本題。

題目文字在左上。底部控制列才有開始、提前結束本題、下一題／查看總結、結束課堂、跑位開關。0 人開始、收題、結束整場都要再確認。學生名單在抽屜裡，預設收合，只顯示暱稱，不能踢人。結束畫面是 2D 排行榜，不是 3D 領獎台。

主持頻道（只給老師）：`stage:question`、`stage:placed`（僅即時，含 optionId）、`stage:answered`（僅時間到才跑，**不含** optionId）、`stage:progress`、`round:closed`（時間到才跑才帶 placements）、`reveal`、`stage:next`、`stage:snapshot`。學生收不到這些事件。

已作答顯示 `n / N`：`n` 是本題 accepted 人數，`N` 是「目前在線」與「本題已經作答」的聯集，所以 `n` 不會大於 `N`。

## 手機

加入前：暱稱 1–12 字。同房重名自動加 `#2`、`#3`（含只差空白或大小寫）。沒有學生憑證就不能認回舊身分。

等候：`等待老師開始` 與自己的暱稱。  
作答：只有題幹、倒數、選項按鈕。先點一次選定，再點同一次送出。沒有糰糰、沒有排行榜、沒有已作答人數。  
公布後一行字：答對／答錯／未作答／這題沒有計分，加上本題得分、總分與名次。  
每題只能成功送出一次。

選項形狀是 ★ ♥ ⬢ 水滴，O 是圓、X 是叉。不是三角、菱形、圓、方那一套。

## 計分與名次

答對：`floor(1000 * (0.5 + 0.5 * 剩餘時間 / 總時間))`，最快 1000、壓線 500。答錯、未答、來不及參加的題是 0。以伺服器收到的時間對伺服器 `closesAt` 計算。

名次：總分高的在前；同分則累計作答時間是每題 `answeredAt − startsAt` 的加總；沒答的題算整題秒數。較短的排前面。分數與時間都相同則比加入順序。分數與累計時間都相同才並列。公布時投影列前五名與本題得分；結束時投影列完整榜。手機只在狀態列看到自己的名次與總分。

## Socket

客戶端 → 伺服器：`host:join`、`student:join`、`host:start`、`host:close`、`host:next`、`host:end`、`host:movement`、`student:answer`。

`student:answer` 的 ack 一定有 `status`：`accepted`（含改答；短時間內連點只收下最後一次）、`locked`（收題後不能再改）、`late`、`invalid`。預設是即時跑位。分數與速度加分都以截止當下的最後一次選擇為準。主持端已作答人數等於目前有答案的人數。

伺服器 → 客戶端：`room:state`。每次都帶 `serverNow`。作答中另有 `closesAt`，預備中另有 `readyEndsAt`。客戶端用 `skew = serverNow - Date.now()` 對齊倒數。

學生憑證在 `localStorage`（`mochi-quiz:student:{代碼}`）。重整後用同一憑證回來，暱稱、slot、已送答案都還在。老師憑證是 `mochi-quiz:host:{代碼}`。老師斷線後房間再留 2 小時，同一憑證可以接回。程序重啟後記憶體房間消失。

## HTTP

| 方法 | 路徑 | 說明 |
| --- | --- | --- |
| GET | `/api/health` | `{ ok: true }` |
| GET | `/api/demo` | 示範題預覽，不含正解與解析 |
| POST | `/api/rooms` | `{ source: "demo" }` 或 `{ source: "import", pack }` → `roomCode`、`hostToken`、`joinUrl`、`hostUrl` |
| GET | `/api/rooms/:code/card` | 加入網址與 QR，不含題目 |

示範題是 `server/demo-questions.json`（`mochi-demo-zh-hant-001`，8 題，是非與四選一各四題，12–25 秒）。O/X 剛好 2 個選項，ABCD 剛好 4 個。每題秒數 5–60。

## 驗收對照

自動化結果與未測項目見 `docs/TEST_REPORT.md`，編號對齊 AC-01–AC-27。裁定改過的項目：房間碼 6 位（不是 4 位）、上限 60（不是 40 人就滿）、重名加後綴（不是拒絕）、手機不顯示糰糰與排行榜。
