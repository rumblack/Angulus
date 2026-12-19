/**
 * Angulus V1.4.04｜訂單完成同步付款＋一般商品／裝備訂製自動編號
 * 安裝：在「Angulus 訂單管理」試算表的 Apps Script 中新增 PaymentStatusSync.gs，貼上本檔。
 * 不需要手動執行，也不需要建立額外觸發器：onEdit 是 Google 試算表簡易觸發器。
 * 注意：只對人在試算表介面進行的編輯生效；程式/API 修改儲存格不觸發 onEdit。
 * 若原專案已有 onEdit 函式，請將本檔的 onEdit 改名，並從既有 onEdit 呼叫 syncCompletedOrderPayment_(e)。
 */
function onEdit(e) {
  syncCompletedOrderPayment_(e);
  angulusAutoProductIdOnEdit_(e);
  angulusAutoEquipmentIdOnEdit_(e);
}

function syncCompletedOrderPayment_(e) {
  if (!e || !e.range) return;
  const range = e.range;
  const sheet = range.getSheet();
  if (sheet.getName() !== '訂單總表') return;

  const headers=sheet.getRange(1,1,1,sheet.getLastColumn()).getDisplayValues()[0];
  const STATUS_COLUMN=headers.indexOf('訂單狀態')+1;
  const PAYMENT_COLUMN=headers.indexOf('付款狀態')+1;
  if(STATUS_COLUMN<1||PAYMENT_COLUMN<1)return;
  const firstColumn = range.getColumn();
  const lastColumn = range.getLastColumn();
  if (firstColumn > STATUS_COLUMN || lastColumn < STATUS_COLUMN) return;

  const firstRow = Math.max(2, range.getRow()); // 跳過標題列
  const lastRow = range.getLastRow();
  if (lastRow < firstRow) return;

  const count = lastRow - firstRow + 1;
  const statuses = sheet.getRange(firstRow, STATUS_COLUMN, count, 1).getValues();
  const payments = sheet.getRange(firstRow, PAYMENT_COLUMN, count, 1).getValues();
  for (let i = 0; i < count; i++) {
    if (String(statuses[i][0]).trim() === '已完成' && payments[i][0] !== '已付款') {
      sheet.getRange(firstRow + i, PAYMENT_COLUMN).setValue('已付款');
    }
  }
}
