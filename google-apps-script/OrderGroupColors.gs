/**
 * Angulus V1.3.59 — 訂單分組交替上色
 *
 * 說明：
 * - 「商品明細」「客製委託」以 A 欄訂單編號識別。
 * - 「回執紀錄」以 B 欄訂單編號識別。
 * - 首次出現的不同訂單依序交替：淺藍 #D5E6F7、白色 #FFFFFF。
 * - 相同訂單編號出現多列，會維持相同背景顏色，即使不相鄰也相同。
 * - 僅處理上述三個工作表之條件式格式，不變動資料、訂單狀態或已有的「訂單總表」規則。
 *
 * 使用：將整份程式貼入同一個 Apps Script 專案內的新檔案 OrderGroupColors.gs，
 *       儲存並執行 setupOrderGroupColors() 一次即可。
 */
function setupOrderGroupColors() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  if (!ss) throw new Error('請由 Angulus 訂單管理試算表的「擴充功能 → Apps Script」開啟後執行。');

  const targets = [
    { sheetName: '商品明細', idCol: 1 },
    { sheetName: '客製委託', idCol: 1 },
    { sheetName: '回執紀錄', idCol: 2 }
  ];
  const lightBlue = '#D5E6F7';
  const white = '#FFFFFF';

  // 先完成所有欄位檢查；有任何不符合時不改動任何一張表。
  const validated = targets.map(target => {
    const sheet = ss.getSheetByName(target.sheetName);
    if (!sheet) throw new Error('找不到「' + target.sheetName + '」工作表。');
    const header = String(sheet.getRange(1, target.idCol).getDisplayValue()).trim();
    if (header !== '訂單編號') {
      throw new Error('「' + target.sheetName + '」的 ' +
        String.fromCharCode(64 + target.idCol) + '1 應為「訂單編號」，實際為「' + header + '」。未變更格式。');
    }
    return { sheet, idCol: target.idCol };
  });

  validated.forEach(({ sheet, idCol }) => {
    const idLetter = String.fromCharCode(64 + idCol);
    const formulaBlue = '=AND($' + idLetter + '2<>"",ISODD(MATCH($' + idLetter +
      '2,UNIQUE($' + idLetter + '$2:$' + idLetter + '),0)))';
    const formulaWhite = '=AND($' + idLetter + '2<>"",ISEVEN(MATCH($' + idLetter +
      '2,UNIQUE($' + idLetter + '$2:$' + idLetter + '),0)))';

    const lastCol = sheet.getLastColumn();
    const rows = Math.max(1, sheet.getMaxRows() - 1);
    const targetRange = sheet.getRange(2, 1, rows, lastCol);

    // 辨識由本函式安裝的條紋規則，確保重複執行不會一直堆疊。
    // 若其他自訂格式恰巧使用相同公式，也會被視為本功能的規則。
    const managedFormulas = [formulaBlue, formulaWhite];
    const others = sheet.getConditionalFormatRules().filter(rule => {
      const cond = rule.getBooleanCondition();
      if (!cond || cond.getCriteriaType() !== SpreadsheetApp.BooleanCriteria.CUSTOM_FORMULA) return true;
      const values = cond.getCriteriaValues();
      return !managedFormulas.includes(String(values && values[0] || ''));
    });

    const blueRule = SpreadsheetApp.newConditionalFormatRule()
      .whenFormulaSatisfied(formulaBlue)
      .setBackground(lightBlue)
      .setRanges([targetRange])
      .build();
    const whiteRule = SpreadsheetApp.newConditionalFormatRule()
      .whenFormulaSatisfied(formulaWhite)
      .setBackground(white)
      .setRanges([targetRange])
      .build();

    // 新規則置前，優先於其他背景色規則；不刪除其他格式設定。
    sheet.setConditionalFormatRules([blueRule, whiteRule].concat(others));
  });
  SpreadsheetApp.flush();
  ss.toast('商品明細、客製委託、回執紀錄已套用依訂單編號交替上色。', 'Angulus', 6);
}
