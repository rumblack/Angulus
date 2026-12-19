/**
 * Angulus V1.4.03｜商品價格表 A 欄自動編號
 * 與 PaymentStatusSync.gs 既有的 onEdit(e) 共用入口；切勿再建立第二個 onEdit。
 * 店主在 B「分類」、C「商品名稱」、D「參考售價 Gil」填妥後，
 * 會在 A 欄空白時自動建立 product-000001 類型的編號。
 * 不覆寫舊編號、不處理固定價裝備、不改寫原有訂單資料。
 * 多列貼上亦支援；僅對試算表介面手動編輯觸發。
 */
function angulusAutoProductIdOnEdit_(e) {
  if (!e || !e.range) return;
  const sheet = e.range.getSheet();
  if (sheet.getName() !== '商品價格表') return;
  const edited = e.range;
  // 只處理新增或調整 B~D（分類／商品名稱／售價）的操作。
  if (edited.getColumn() > 4 || edited.getLastColumn() < 2) return;
  const firstRow = Math.max(2, edited.getRow());
  const lastRow = edited.getLastRow();
  if (lastRow < firstRow) return;
  const lock = LockService.getDocumentLock() || LockService.getScriptLock();
  if (!lock.tryLock(10000)) {
    console.warn('Angulus 商品編號：有其他編輯正在處理，請重新編輯該商品列以再次觸發。');
    return;
  }
  try {
    const lastDataRow = Math.max(sheet.getLastRow(), lastRow);
    const ids = lastDataRow >= 2
      ? sheet.getRange(2, 1, lastDataRow - 1, 1).getValues().map(r => String(r[0] || '').trim())
      : [];
    const used = new Set(ids.filter(Boolean));
    const props = PropertiesService.getScriptProperties();
    const key = 'ANGULUS_PRODUCT_ID_COUNTER_V1';
    let sequence = Math.max(0, Number(props.getProperty(key)) || 0);
    // 相容既有人工輸入的 product-NNNNNN，並避免再次使用表內任何編號。
    for (const id of used) {
      const match = /^product-(\d+)$/.exec(id);
      if (match) sequence = Math.max(sequence, Number(match[1]) || 0);
    }
    const values = sheet.getRange(firstRow, 1, lastRow - firstRow + 1, 4).getValues();
    let created = 0;
    values.forEach((r, index) => {
      const id = String(r[0] || '').trim();
      const category = String(r[1] || '').trim();
      const name = String(r[2] || '').trim();
      const rawPrice = r[3];
      const price = typeof rawPrice === 'number' ? rawPrice : Number(String(rawPrice || '').replace(/,/g, '').trim());
      if (id || !['常駐商品', '少量購買'].includes(category) || !name || !Number.isSafeInteger(price) || price <= 0 || price > 1000000000) return;
      let candidate;
      do {
        sequence += 1;
        candidate = 'product-' + String(sequence).padStart(6, '0');
      } while (used.has(candidate));
      const row = firstRow + index;
      // 再次查核空白，避免覆蓋店主輸入的編號。
      if (String(sheet.getRange(row, 1).getValue() || '').trim()) return;
      sheet.getRange(row, 1).setValue(candidate);
      used.add(candidate);
      created += 1;
    });
    if (created) {
      props.setProperty(key, String(sequence));
      SpreadsheetApp.flush();
      console.log('Angulus：已自動建立 ' + created + ' 筆商品編號');
    }
  } finally {
    lock.releaseLock();
  }
}

/**
 * 選用：如果資料已填妥但 A 欄尚未產生編號，可在 Apps Script 手動執行一次補齊。
 * 只會處理一般商品（B/C/D 合法且 A 欄為空），不影響裝備固定價。
 */
function fillMissingAngulusProductIds() {
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName('商品價格表');
  if (!sheet || sheet.getLastRow() < 2) return;
  const range = sheet.getRange(2, 2, sheet.getLastRow() - 1, 3);
  angulusAutoProductIdOnEdit_({range: range});
}

/** V1.4.04：裝備訂製管理自動編號（一般商品編號流程不變）。 */
function angulusAutoEquipmentIdOnEdit_(e){
 if(!e||!e.range||e.range.getSheet().getName()!=='裝備訂製管理')return;
 const sh=e.range.getSheet(),rg=e.range;
 if(rg.getColumn()>6||rg.getLastColumn()<2)return;
 const start=Math.max(2,rg.getRow()),end=rg.getLastRow();if(end<start)return;
 const lock=LockService.getDocumentLock()||LockService.getScriptLock();if(!lock.tryLock(10000))return;
 try{
  const rows=sh.getLastRow(),existing=rows>=2?sh.getRange(2,1,rows-1,1).getValues().map(r=>String(r[0]||'').trim()):[];
  const used=new Set(existing.filter(Boolean));
  const props=PropertiesService.getScriptProperties(),key='ANGULUS_EQUIPMENT_ID_COUNTER_V1';
  let seq=Number(props.getProperty(key))||0;
  used.forEach(id=>{const m=/^equipment-custom-(\d+)$/.exec(id);if(m)seq=Math.max(seq,Number(m[1])||0);});
  sh.getRange(start,1,end-start+1,6).getValues().forEach((r,i)=>{
   const [id,type,name,mode,pricing,rawPrice]=r;
   const price=typeof rawPrice==='number'?rawPrice:Number(String(rawPrice||'').replace(/,/g,''));
   if(String(id||'').trim()||!['戰鬥裝備','製作採集'].includes(String(type).trim())||!String(name).trim()||!String(mode).trim()||!['固定售價','待報價'].includes(String(pricing).trim())||(pricing==='固定售價'&&(!Number.isSafeInteger(price)||price<=0)))return;
   let candidate;do{candidate='equipment-custom-'+String(++seq).padStart(6,'0');}while(used.has(candidate));
   sh.getRange(start+i,1).setValue(candidate);used.add(candidate);
  });
  props.setProperty(key,String(seq));
 }finally{lock.releaseLock();}
}
function fillMissingAngulusEquipmentIds(){
 const sh=SpreadsheetApp.getActiveSpreadsheet().getSheetByName('裝備訂製管理');if(!sh||sh.getLastRow()<2)return;
 angulusAutoEquipmentIdOnEdit_({range:sh.getRange(2,2,sh.getLastRow()-1,5)});
}
