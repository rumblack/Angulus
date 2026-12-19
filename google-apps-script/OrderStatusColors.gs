/**
 * Angulus V1.3.58 — 訂單總表整列狀態上色
 * 只安裝條件式格式設定；不更動表格值、既有訂單或狀態下拉選單。
 * 第一次安裝後，修改「訂單總表」的訂單狀態便會自動換色。
 * 可重複執行：會先移除本函式所建立的舊規則，再寫入新的 8 條。
 */
function setupOrderStatusColors(){
  const ss=SpreadsheetApp.getActiveSpreadsheet();
  if(!ss)throw Error('請從 Angulus 訂單管理試算表內的 Apps Script 執行。');
  const sheet=ss.getSheetByName('訂單總表');
  if(!sheet)throw Error('找不到「訂單總表」工作表。');
  const headers=sheet.getRange(1,1,1,sheet.getLastColumn()).getDisplayValues()[0];
  const statusCol=headers.indexOf('訂單狀態')+1;
  if(statusCol<1)throw Error('找不到「訂單狀態」，請先確認欄位。');
  const endCol=headers.indexOf('店主備註')+1;
  if(endCol<1)throw Error('找不到「店主備註」欄位，未修改任何格式。');
  const statusColors=[
    ['待確認','#F3E2B5'],
    ['已確認','#DCE9F8'],
    ['待報價','#EBDCF5'],
    ['待付款','#F9E0CB'],
    ['製作中','#D8EBE1'],
    ['待交付','#D6EAF0'],
    ['已完成','#CBE5D0'],
    ['已取消','#E8E8E8']
  ];
  const target=sheet.getRange(2,1,Math.max(sheet.getMaxRows()-1,1),headers.length);
  // 標記格式：=AND($A2<>"",$K2="待確認")；只移除同格式的本功能規則。
  const managedNames=statusColors.map(item=>item[0]);
  const statusLetter=sheet.getRange(1,statusCol).getA1Notation().replace(/\d+$/,'');
  const isManaged=(rule)=>{
    const cond=rule.getBooleanCondition();
    if(!cond||cond.getCriteriaType()!==SpreadsheetApp.BooleanCriteria.CUSTOM_FORMULA)return false;
    const values=cond.getCriteriaValues();
    const formula=String(values&&values[0]||'');
    return managedNames.some(name=>formula==='=AND($A2<>"",$'+statusLetter+'2="'+name+'")');
  };
  const preserved=sheet.getConditionalFormatRules().filter(rule=>!isManaged(rule));
  const added=statusColors.map(([name,bg])=>
    SpreadsheetApp.newConditionalFormatRule()
      .whenFormulaSatisfied('=AND($A2<>"",$'+statusLetter+'2="'+name+'")')
      .setBackground(bg)
      .setRanges([target])
      .build()
  );
  sheet.setConditionalFormatRules(preserved.concat(added));
  ss.toast('已套用 8 種訂單狀態的整列顏色，既有委託資料均保留。','Angulus',6);
}
