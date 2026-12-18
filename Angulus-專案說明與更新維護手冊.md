# Angulus｜更新維護手冊

只寫現在有效的做法。以前改過什麼、當時怎麼安裝，看《Angulus-歷史紀錄》；那裡的安裝步驟不要照著執行。

**目前版本：V1.5.4**　網站：https://rumblack.github.io/Angulus/

## 1. 更新網站（GitHub）

1. 改好檔案。有改到網站內容就升版本號，`index.html` 和 `orders.html` 各有三種位置要一起改：`angulus-version`、頁尾版本、所有 `?v=`。
2. 在《Angulus-歷史紀錄》的「各版本紀錄」最上面加一段，並更新本頁的目前版本。
3. 上傳到 GitHub 的 `main`。
4. 到 **Actions** 看結果：綠色勾勾代表已發布；紅色叉叉代表沒有發布，網站維持上一版。點進去看「失敗」開頭的那一行就是原因。

會改變外觀的修改，先看過預覽再上傳。

自動檢查包含：缺檔、語法、版本號、手機與電腦版面、商品載入與載入失敗、下單到成功、跨職業套組、委託查詢。全部用假資料，**不會檢查正式後端、Google 試算表和 Discord**。

刻意改掉某個功能或畫面文字時，檢查可能會擋下來，這時要一起更新 `tools/` 裡的檢查。

## 2. 更新後端（Apps Script）

後端檔案不在 GitHub，只在 Apps Script 和自己留存的封包裡。

1. 先備份試算表、Apps Script 程式、觸發器和指令碼屬性。
2. 只覆蓋這次有改的 `.gs`。
3. 接單、商品目錄或查詢有改時：**管理部署 → 編輯 → 新版本**，沿用原本的 `/exec` 網址。
4. 確認商品載入、委託查詢和 Discord 正常。要用正式環境建立測試訂單，先經店主同意。

### 不要執行

| 函式 | 原因 |
| --- | --- |
| `initializeAngulus`、`upgradeAngulusProductCatalog`、`upgradeAngulusEquipmentCatalog` | 舊版初始化用，可能影響現有商品資料 |
| `upgradeAngulusItemSpecificationTotals`、`upgradeAngulusEquipmentScopes` | 一次性升級 |
| `setupAngulusDiscordV1408` | 只在首次安裝時使用 |

### 可以使用

| 函式 | 用途 |
| --- | --- |
| `checkAngulusDiscordV1408` | 查看 Discord 通知狀態與缺漏 |
| `syncAngulusCompletedVisibility` | 重新整理已完成訂單的隱藏狀態，等同試算表選單「Angulus 訂單顯示」 |
| `resyncDiscordOrders` | 核對 Discord 訊息。可能一併處理其他到期通知，不是純查看 |

## 3. 不能破壞的規則

- 固定售價與上架狀態一律由後端核對。商品載入失敗就暫停接單，不可改用舊價格。
- 舊訂單不重新計價。
- 客人的聯絡方式和 Discord Webhook 不可放進 GitHub。Webhook 只存在指令碼屬性 `ANGULUS_DISCORD_WEBHOOK_URL`。
- 用詞維持「委託」「查詢碼」「你」；「訂購申請單」等既有名稱不變。
- 已否決、不要再加：商品卡小分類圖示、蠟封。

## 4. 試算表

| 工作表 | 重點 |
| --- | --- |
| 商品價格表 | 一般商品、規格、售價與上架狀態的來源 |
| 裝備訂製管理 | I 欄是上架／下架；K 欄是適用範圍：單一職業、全製作採集、全巧匠、全大地，空白視為單一職業 |
| 訂單總表 | 狀態改成「已完成」後，會自動隱藏四張表裡的同一筆訂單：訂單總表、商品明細、客製委託、回執紀錄 |
| 商品明細 | A～H：訂單編號、商品編號、分類、商品名稱、單價 Gil、數量、規格總數量、小計 Gil |
| 回執紀錄 | A 欄是請求識別碼，**B 欄才是訂單編號** |

由程式改的訂單狀態不會自動隱藏，要從選單「Angulus 訂單顯示 → 同步已完成訂單隱藏／恢復」執行。隱藏不等於刪除。

## 5. Discord 通知

| 狀態 | 意思 | 處理 |
| --- | --- | --- |
| `SENT` | 已送達 | 不用處理 |
| `RETRY_PENDING` | 發送太頻繁 | 系統會自動重試，含首次最多三次 |
| `FAILED` | 明確失敗 | 檢查 Webhook 後人工補發 |
| `UNCERTAIN`、`SENDING` | 可能已送達 | 先到 Discord 頻道找 |
| `LEGACY_UNKNOWN` | 舊訂單沒有紀錄 | 先到 Discord 頻道找 |

補發前，必須先在 Discord 確認真的沒有那筆訊息。在 Apps Script 建立暫時的函式，填入訂單編號後執行，用完刪除：

```javascript
function resendOnce() {
  angulusDiscordManualResendConfirmed('AG-實際訂單編號', '我已在 Discord 頻道確認沒有此訂單訊息');
}
```

## 6. 檔案

| 檔案 | 用途 |
| --- | --- |
| `index.html`、`script.js` | 首頁、商品、下單 |
| `orders.html`、`order-lookup.js` | 委託查詢 |
| `styles.css` | 全站樣式 |
| `config.js` | 店舖設定與後端網址 |
| `assets/` | 羽毛筆、四種寶藥、職業圖示 |
| `tools/`、`.github/workflows/` | 發布前的自動檢查與發布流程 |

後端（不在 GitHub）：`Code.gs` 接單與目錄、`DiscordNotificationV1408.gs` 通知、`CompletedOrderVisibility.gs` 完成訂單隱藏、`PaymentStatusSync.gs` 付款狀態、`CatalogAutoId.gs` 商品編號、`OrderGroupColors.gs` 與 `OrderStatusColors.gs` 顏色。
