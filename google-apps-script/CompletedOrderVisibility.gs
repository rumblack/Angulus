/**
 * Angulus V1.4.33｜已完成訂單跨表同步隱藏（含回執紀錄）
 *
 * 僅隱藏「訂單總表」「商品明細」「客製委託」「回執紀錄」同一訂單編號的整列。
 * 前三表訂單編號在 A 欄；「回執紀錄」的 A 欄為請求識別碼，訂單編號在 B 欄。
 * Discord 通知／稽核／漏單紀錄及其他工作表完全不處理。
 *
 * 部署：將本檔新增至原試算表綁定的 Apps Script，執行一次
 * setupAngulusCompletedVisibility() 授權安裝專用 onEdit 觸發器；
 * 再執行 syncAngulusCompletedVisibility() 整理既有訂單。
 * 不修改 PaymentStatusSync.gs 的簡易 onEdit 或 Discord／交付自動化觸發器。
 * 注意：Apps Script/API 自動修改狀態不會觸發 onEdit；此時請手動同步。
 */
const ANGULUS_VISIBILITY_SHEETS_ = ['訂單總表','商品明細','客製委託','回執紀錄'];
// 明確標示各工作表的訂單編號欄（1-based）；回執紀錄的 A 欄是請求識別碼。
const ANGULUS_VISIBILITY_ID_COLUMNS_ = {'訂單總表':1,'商品明細':1,'客製委託':1,'回執紀錄':2};
const ANGULUS_VISIBILITY_KEY_ = 'ANGULUS_V1432_HIDDEN_ID_';
const ANGULUS_VISIBILITY_EDIT_HANDLER_ = 'angulusCompletedVisibilityOnEdit_';

/** 試算表開啟時提供人工全量同步選單；不執行任何隱藏動作。 */
function onOpen(e) {
  SpreadsheetApp.getUi().createMenu('Angulus 訂單顯示')
    .addItem('同步已完成訂單隱藏／恢復', 'syncAngulusCompletedVisibility')
    .addToUi();
}

/** 初次部署執行一次，可重複執行；只管理本功能自己的 onEdit 觸發器。 */
function setupAngulusCompletedVisibility() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  if (!ss) throw Error('請由 Angulus 訂單管理試算表開啟 Apps Script 執行');
  angulusVisibilityValidate_(ss);
  if (!PropertiesService.getDocumentProperties()) throw Error('無法使用試算表的文件屬性，請確認此指令碼綁定該試算表');
  const previous = ScriptApp.getProjectTriggers().filter(t =>
    t.getHandlerFunction() === ANGULUS_VISIBILITY_EDIT_HANDLER_);
  previous.forEach(t => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger(ANGULUS_VISIBILITY_EDIT_HANDLER_).forSpreadsheet(ss).onEdit().create();
  ss.toast('跨表完成訂單隱藏已啟用；請另外執行一次歷史訂單同步。','Angulus',6);
}

/** 修改「訂單總表」訂單狀態時，僅同步本次編輯涉及的訂單編號。 */
function angulusCompletedVisibilityOnEdit_(e) {
  if (!e || !e.range) return;
  const range = e.range, sheet = range.getSheet();
  if (sheet.getName() !== '訂單總表' || range.getLastRow() < 2) return;
  const headings = sheet.getRange(1,1,1,sheet.getLastColumn()).getDisplayValues()[0];
  const statusCol = headings.indexOf('訂單狀態') + 1;
  if (statusCol < 1 || range.getColumn() > statusCol || range.getLastColumn() < statusCol) return;
  const first = Math.max(2,range.getRow()), length = range.getLastRow()-first+1;
  const ids = sheet.getRange(first,headings.indexOf('訂單編號')+1,length,1)
    .getDisplayValues().map(a => String(a[0]||'').trim()).filter(Boolean);
  if (!ids.length) return;
  angulusVisibilitySynchronize_(new Set(ids));
}

/** 一鍵同步歷史訂單：可以重複執行，不會刪除或改寫任何儲存格。 */
function syncAngulusCompletedVisibility() {
  const result = angulusVisibilitySynchronize_(null);
  SpreadsheetApp.getActiveSpreadsheet().toast(
    '已完成同步：隱藏 '+result.hidden+' 列、恢復 '+result.shown+' 列。', 'Angulus', 8);
  return result;
}

/** 共用核心；targets=null 表示全量，Set 表示僅處理本次編輯涉及的訂單。 */
function angulusVisibilitySynchronize_(targets) {
  const lock = LockService.getDocumentLock();
  if (!lock || !lock.tryLock(20000)) throw Error('訂單顯示同步正由其他作業執行，請稍後重試');
  try {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const sheets = angulusVisibilityValidate_(ss);
    const props = PropertiesService.getDocumentProperties();
    if (!props) throw Error('無法讀取文件屬性');
    const saved = props.getProperties();
    const managed = new Set(Object.keys(saved).filter(k => k.startsWith(ANGULUS_VISIBILITY_KEY_))
      .map(k => k.slice(ANGULUS_VISIBILITY_KEY_.length)));
    const master = sheets[0];
    const last = master.getLastRow();
    const headings = master.getRange(1,1,1,master.getLastColumn()).getDisplayValues()[0];
    const idCol = headings.indexOf('訂單編號'), statusCol = headings.indexOf('訂單狀態');
    const masterValues = last>1 ? master.getRange(2,1,last-1,master.getLastColumn()).getDisplayValues() : [];
    const states = new Map();
    masterValues.forEach(row => {
      const id = String(row[idCol]||'').trim();
      if (!id) return;
      const state = String(row[statusCol]||'').trim();
      // 多筆相同訂單編號且狀態矛盾時，優先顯示，不誤隱藏。
      const prior = states.get(id);
      states.set(id,prior===undefined?state:(prior===state?state:'__CONFLICT__'));
    });
    const todo = targets === null ? new Set([...states.keys(),...managed]) :
      new Set([...targets].filter(id => states.has(id) || managed.has(id)));
    const shouldHide = new Set(), shouldShow = new Set();
    todo.forEach(id => {
      if (states.get(id)==='__CONFLICT__') {
        console.warn('訂單編號重複且狀態不一致，已略過隱藏：'+id);
      } else if (states.get(id)==='已完成') shouldHide.add(id);
      else if (managed.has(id)) shouldShow.add(id);
    });
    // 檢查全部工作表資料後才進行第一筆顯示操作。
    const work = sheets.map(sheet => {
      const rows = sheet.getLastRow();
      const idColumn = ANGULUS_VISIBILITY_ID_COLUMNS_[sheet.getName()];
      const ids = rows>1 ? sheet.getRange(2,idColumn,rows-1,1).getDisplayValues() : [];
      const hideRows=[], showRows=[];
      ids.forEach((a,i)=>{
        const id=String(a[0]||'').trim();
        if (shouldHide.has(id)) hideRows.push(i+2);
        else if (shouldShow.has(id)) showRows.push(i+2);
      });
      return {sheet,hideRows,showRows};
    });
    let hidden=0,shown=0;
    // 同訂單多列會一起處理，連續列合併呼叫，避免每列單獨操作。
    work.forEach(w => {
      angulusVisibilityRuns_(w.showRows).forEach(pair=>{w.sheet.showRows(pair[0],pair[1]);shown+=pair[1];});
      angulusVisibilityRuns_(w.hideRows).forEach(pair=>{w.sheet.hideRows(pair[0],pair[1]);hidden+=pair[1];});
    });
    // 只有全部工作表的顯示變更成功，才更新恢復顯示追蹤紀錄。
    shouldHide.forEach(id => props.setProperty(ANGULUS_VISIBILITY_KEY_+id,'1'));
    shouldShow.forEach(id => props.deleteProperty(ANGULUS_VISIBILITY_KEY_+id));
    console.log('已完成訂單顯示同步：隱藏 '+hidden+'、恢復 '+shown+' 列；追蹤 '+shouldHide.size+' 筆已完成訂單');
    return {hidden,shown,completedOrders:shouldHide.size,restoredOrders:shouldShow.size};
  } finally { lock.releaseLock(); }
}

/** 避免工作表改名或欄位搬動時隱藏錯誤資料。 */
function angulusVisibilityValidate_(ss) {
  if (!ss) throw Error('找不到目前的試算表');
  return ANGULUS_VISIBILITY_SHEETS_.map((name,index) => {
    const sh = ss.getSheetByName(name);
    if (!sh) throw Error('找不到「'+name+'」工作表，未進行同步');
    const headers = sh.getRange(1,1,1,sh.getLastColumn()).getDisplayValues()[0];
    const idColumn = ANGULUS_VISIBILITY_ID_COLUMNS_[name];
    if (!idColumn || String(headers[idColumn-1]||'').trim()!=='訂單編號')
      throw Error('「'+name+'」'+idColumn+' 欄不是訂單編號，未進行同步');
    if (index===0 && !headers.includes('訂單狀態')) throw Error('訂單總表找不到訂單狀態欄，未進行同步');
    return sh;
  });
}

function angulusVisibilityRuns_(rowNumbers) {
  if (!rowNumbers.length) return [];
  const sorted = [...new Set(rowNumbers)].sort((a,b)=>a-b), groups=[];
  let first=sorted[0],last=first;
  for(let i=1;i<sorted.length;i++) {
    if(sorted[i]===last+1) {last=sorted[i];continue;}
    groups.push([first,last-first+1]);first=last=sorted[i];
  }
  groups.push([first,last-first+1]);
  return groups;
}
