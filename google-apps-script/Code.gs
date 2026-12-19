/**
 * Angulus V1.4.04 — 客製委託單價 × 數量自動計算，排除固定售價及統一報價
 * 在 Google 試算表的「擴充功能 > Apps Script」建立繫結專案，貼上此檔。
 * 既有試算表請先備份並執行 upgradeAngulusProductCatalog()，不要執行 initializeAngulus()。
 * 網頁應用程式：執行身分「我」、誰可以存取「任何人」。
 * 請勿讓試算表本身公開。公開 /exec 是接單介面，不是管理介面。
 */
const SHEETS = {
  orders: '訂單總表', items: '商品明細', commissions: '客製委託', receipts: '回執紀錄', catalog: '商品價格表', equipment: '裝備訂製管理', dashboard: '營運總覽'
};
const SERVERS = ['伊弗利特','迦樓羅','利維坦','鳳凰','奧汀','巴哈姆特','泰坦'];
const STATUSES = ['待確認','已確認','待報價','待付款','製作中','待交付','已完成','已取消'];
/** V1.4.01：一般商品完全由「商品價格表」管理；固定價裝備繼續獨立驗證。 */
const EQUIPMENT_CATALOG_ = {
 '戰鬥裝備|典禮套裝（740）|整套': {id:'equipment-ceremonial-740-full',name:'典禮套裝（740）｜整套'},
 '製作採集|雀翎套裝＋金拇指工具組（750）|整套': {id:'equipment-feather-750-full',name:'雀翎套裝＋金拇指工具組（750）｜整套'},
 '製作採集|雀翎套裝＋金拇指工具組（750）|宇宙工具專用': {id:'equipment-feather-750-cosmic',name:'雀翎套裝＋金拇指工具組（750）｜宇宙工具專用'}
};
// V1.4.04：獨立管理表是新裝備訂製的唯一價格和上架來源。
const EQUIPMENT_HEADERS_=['方案編號','裝備大類','裝備名稱','訂製方式','計價方式','固定售價 Gil','方案說明','顯示排序','上架狀態','店主備註','適用範圍'];
const EQUIPMENT_SCOPES_=['單一職業','全製作採集','全巧匠','全大地'];
function angulusEquipmentScope_(value){const s=String(value||'').trim();return EQUIPMENT_SCOPES_.includes(s)?s:'單一職業';}
function angulusEquipmentScopeLabel_(scope){return {'全製作採集':'全 11 職','全巧匠':'巧匠 8 職','全大地':'大地 3 職'}[scope]||'';}
const EQUIPMENT_TYPES_=['戰鬥裝備','製作採集'];
const EQUIPMENT_PRICING_=['固定售價','待報價'];
function readManagedEquipment_(){
 const sh=spreadsheet_().getSheetByName(SHEETS.equipment);
 if(!sh){console.warn('Angulus：裝備訂製管理工作表不存在，僅接受一般商品與「其他」自由委託。');return {entries:[],byKey:{}};}
 const headers=sh.getRange(1,1,1,11).getDisplayValues()[0].map(x=>String(x).trim());
 if(EQUIPMENT_HEADERS_.slice(0,10).some((h,i)=>h!==headers[i])||(headers[10]&&headers[10]!=='適用範圍')){console.warn('Angulus：裝備訂製管理欄位異常，暫停已命名裝備方案；一般商品照常販售。');return {entries:[],byKey:{}};}
 const last=sh.getLastRow(),rows=last>1?sh.getRange(2,1,last-1,11).getValues():[];
 const entries=[],keys=new Set(),ids=new Set();
 rows.forEach((r,i)=>{
  if(!r.some(x=>x!==''&&x!==null))return;
  const [rawId,rawType,rawName,rawMode,rawPricing,rawPrice,rawDesc,rawSort,rawStatus]=r;
  const id=String(rawId||'').trim(),type=String(rawType||'').trim(),name=String(rawName||'').trim(),mode=String(rawMode||'').trim();
  const pricing=String(rawPricing||'').trim(),status=String(rawStatus||'').trim();
  const price=rawPrice===''||rawPrice===null?0:Number(rawPrice);
  const order=rawSort===''||rawSort===null?i+1:Number(rawSort);
  const scope=angulusEquipmentScope_(r[10]);
  const key=type+'|'+name+'|'+mode+'|'+scope;
  const valid=/^[a-z0-9][a-z0-9-]{1,79}$/.test(id)&&EQUIPMENT_TYPES_.includes(type)&&name.length>0&&name.length<=100&&mode.length>0&&mode.length<=50&&EQUIPMENT_PRICING_.includes(pricing)&&CATALOG_STATES_.includes(status)&&Number.isFinite(order)&&order>=0&&order<=1000000
    &&(pricing==='待報價'||(Number.isSafeInteger(price)&&price>0&&price<=1000000000))&&!ids.has(id)&&!keys.has(key);
  if(!valid){console.warn('Angulus 裝備訂製管理第 '+(i+2)+' 列資料異常，已跳過');return;}
  ids.add(id);keys.add(key);
  entries.push({id,type,name,mode,pricing,price:pricing==='固定售價'?price:0,description:String(rawDesc||'').trim().slice(0,200),sort:order,active:status==='上架',scope});
 });
 entries.sort((a,b)=>a.sort-b.sort||a.id.localeCompare(b.id));
 return {entries,byKey:Object.fromEntries(entries.map(e=>[e.type+'|'+e.name+'|'+e.mode+'|'+e.scope,e]))};
}
/** V1.5.0：僅升級裝備方案 K 欄，不改動價格與上架狀態；重複執行安全。 */
function upgradeAngulusEquipmentScopes(){
 const ss=spreadsheet_(),sh=ss.getSheetByName(SHEETS.equipment);
 if(!sh)throw Error('找不到「裝備訂製管理」');
 const head=sh.getRange(1,1,1,11).getDisplayValues()[0].map(x=>String(x).trim());
 if(EQUIPMENT_HEADERS_.slice(0,10).some((v,i)=>v!==head[i]))throw Error('原有裝備訂製管理 A:J 欄位不符，已停止升級');
 if(head[10]&&head[10]!=='適用範圍')throw Error('K 欄已有其他資料，請先人工確認');
 if(!head[10])sh.getRange('K1').setValue('適用範圍');
 const header=sh.getRange('K1');header.setBackground('#123d72').setFontColor('#ffffff').setFontWeight('bold');
 sh.setColumnWidth(11,150);
 const last=Math.max(sh.getLastRow(),2);
 const rule=SpreadsheetApp.newDataValidation().requireValueInList(EQUIPMENT_SCOPES_,true).setAllowInvalid(false).build();
 sh.getRange(2,11,sh.getMaxRows()-1,1).setDataValidation(rule);
 if(last>=2){
  const rows=sh.getRange(2,1,last-1,11).getValues();
  rows.forEach((r,i)=>{
   if(!String(r[0]||'').trim())return;
   const target=r[0]==='equipment-custom-000002'?'全製作採集':'單一職業';
   if(String(r[10]||'').trim()==='')sh.getRange(i+2,11).setValue(target);
  });
  const targetRow=rows.findIndex(r=>String(r[0])==='equipment-custom-000002');
  if(targetRow>=0){
   const row=targetRow+2;
   sh.getRange(row,4).setValue('大地＋巧匠大全套');
   sh.getRange(row,7).setValue('全 11 職工具（捕魚人僅釣竿，共 21 件）＋大地、巧匠裝備飾品各十件（共 20 件）');
  }
  const featherRow=rows.findIndex(r=>String(r[0])==='equipment-feather-750-full');
  if(featherRow>=0){const row=featherRow+2,desc=String(sh.getRange(row,7).getValue()||'');sh.getRange(row,7).setValue(desc.replace('主副手','主副工具'));}
 }
 return {updated:true,scopeColumn:11};
}
/** 無損建立獨立裝備主檔；僅首次建立時填入舊方案，不覆蓋後續店主修改。 */
function upgradeAngulusEquipmentCatalog(){
 const ss=spreadsheet_();let sh=ss.getSheetByName(SHEETS.equipment);
 if(sh){
  const headers=sh.getRange(1,1,1,10).getDisplayValues()[0].map(x=>String(x).trim());
  if(EQUIPMENT_HEADERS_.slice(0,10).some((h,i)=>h!==headers[i]))throw Error('同名工作表已有不同內容，請先備份並確認');
  ss.toast('裝備訂製管理已存在，不會覆蓋資料。','Angulus',6);return;
 }
 // 從舊價格表讀取原有三種固定價，避免重設曾修改過的售價。
 const catalog=spreadsheet_().getSheetByName(SHEETS.catalog);
 if(!catalog)throw Error('缺少商品價格表');
 const n=catalog.getLastRow(),rows=n>1?catalog.getRange(2,1,n-1,4).getValues():[];
 const legacyPrices={};rows.forEach(r=>{legacyPrices[String(r[0]||'').trim()]=Number(r[3]);});
 const seeds=[
 ['equipment-ceremonial-740-full','戰鬥裝備','典禮套裝（740）','整套','固定售價',legacyPrices['equipment-ceremonial-740-full'],'主副手＋裝備飾品十件',10,'上架','從舊價格表移入'],
 ['equipment-ceremonial-740-parts','戰鬥裝備','典禮套裝（740）','散件','待報價','','請註明所需部位',20,'上架',''],
 ['equipment-courtly-770-full','戰鬥裝備','宮廷愛人（770/7.4）','整套','待報價','','主副手＋裝備飾品十件',30,'上架',''],
 ['equipment-courtly-770-parts','戰鬥裝備','宮廷愛人（770/7.4）','散件','待報價','','請註明所需部位',40,'上架',''],
 ['equipment-feather-750-full','製作採集','雀翎套裝＋金拇指工具組（750）','整套','固定售價',legacyPrices['equipment-feather-750-full'],'主副手＋裝備飾品十件',50,'上架','從舊價格表移入'],
 ['equipment-feather-750-cosmic','製作採集','雀翎套裝＋金拇指工具組（750）','宇宙工具專用','固定售價',legacyPrices['equipment-feather-750-cosmic'],'金拇指副工具一個＋雀翎套裝備飾品十件',60,'上架','從舊價格表移入'],
 ['equipment-feather-750-parts','製作採集','雀翎套裝＋金拇指工具組（750）','散件','待報價','','請註明所需部位',70,'上架','']
 ];
 seeds.filter(r=>r[4]==='固定售價').forEach(r=>{if(!Number.isSafeInteger(r[5])||r[5]<=0)throw Error('原固定價裝備價格異常：'+r[0]);});
 sh=ss.insertSheet(SHEETS.equipment);
 sh.getRange(1,1,1,11).setValues([EQUIPMENT_HEADERS_]).setBackground('#123d72').setFontColor('#ffffff').setFontWeight('bold');
 sh.getRange(2,1,seeds.length,11).setValues(seeds.map(r=>[...r,'單一職業']));
 sh.setFrozenRows(1);sh.getRange('F2:F').setNumberFormat('#,##0');
 const nRows=Math.max(1,sh.getMaxRows()-1),rule=values=>SpreadsheetApp.newDataValidation().requireValueInList(values,true).setAllowInvalid(false).build();
 sh.getRange(2,2,nRows,1).setDataValidation(rule(EQUIPMENT_TYPES_));
 sh.getRange(2,5,nRows,1).setDataValidation(rule(EQUIPMENT_PRICING_));
 sh.getRange(2,9,nRows,1).setDataValidation(rule(CATALOG_STATES_));
 sh.getRange(2,11,nRows,1).setDataValidation(rule(EQUIPMENT_SCOPES_));
 readManagedEquipment_();ss.toast('裝備訂製管理已建立，原訂單及商品價格表未更動。','Angulus',8);
}
const EQUIPMENT_CATALOG_CATEGORY_ = '裝備訂製固定價';
const CATALOG_HEADERS_ = ['商品編號','分類','商品名稱','參考售價 Gil','備註','每組數量／規格','商品簡介','顯示排序','商品標籤','上架狀態'];
const CATALOG_CATEGORIES_ = ['常駐商品','少量購買'];
const CATALOG_STATES_ = ['上架','下架'];
const LEGACY_CATALOG_DEFAULTS_ = {
 'mountain-tea-999':['999 杯','前往舊薩雷安時，不妨多備一些——說不定當地的人們正需要這份暖心茶香。',10,'常駐'],
 'artificial-dark-matter-trio':['3 件','內含人造暗物質 α、β、γ 各一份。聽說幻境村的工匠們正需要這些材料，或許能為你的冒險派上用場。',20,''],
 'mate-cookies-99':['99 塊','香甜酥脆，是陪伴你踏上旅途、探索未知的最佳良伴。',30,'常駐'],
 'grade3-strength-potion-99':['99 瓶','蘊含強化力量的藥效，為奮戰在前線的冒險者增添一份助力。',40,'常駐'],
 'grade3-intelligence-potion-99':['99 瓶','能夠提升智力的寶藥，為施展法術與迎接挑戰做好準備。',50,'常駐'],
 'grade3-mind-potion-99':['99 瓶','能夠提升精神的寶藥，為守護同伴的旅途增添一份安心。',60,'常駐'],
 'grade3-dexterity-potion-99':['99 瓶','蘊含提升靈巧的藥效，讓每一次出手更加俐落，陪伴冒險者從容迎接挑戰。',70,'常駐'],
 'mountain-tea-99':['99 杯','前往舊薩雷安時，不妨備上一小份暖心茶香，說不定正好能派上用場。',80,'少量'],
 'mate-cookies-10':['10 塊','香甜酥脆，是陪伴你踏上旅途、探索未知的最佳良伴。',90,'少量'],
 'grade3-strength-potion-10':['10 瓶','蘊含強化力量的藥效，為奮戰在前線的冒險者增添一份助力。',100,'少量'],
 'grade3-intelligence-potion-10':['10 瓶','能夠提升智力的寶藥，為施展法術與迎接挑戰做好準備。',110,'少量'],
 'grade3-mind-potion-10':['10 瓶','能夠提升精神的寶藥，為守護同伴的旅途增添一份安心。',120,'少量'],
 'grade3-dexterity-potion-10':['10 瓶','蘊含提升靈巧的藥效，讓每一次出手更加俐落，陪伴冒險者從容迎接挑戰。',130,'少量']
};
/** 讀取全部商品主檔；不上架商品保留資料但不接受新訂單。 */
function readManagedCatalog_(){
 const sh=spreadsheet_().getSheetByName(SHEETS.catalog);
 if(!sh||sh.getLastRow()<2)throw Error('找不到有效的「商品價格表」');
 const header=sh.getRange(1,1,1,CATALOG_HEADERS_.length).getDisplayValues()[0].map(x=>String(x).trim());
 if(CATALOG_HEADERS_.some((h,i)=>h!==header[i]))throw Error('商品價格表欄位尚未升級：請先執行 upgradeAngulusProductCatalog');
 const rows=sh.getRange(2,1,sh.getLastRow()-1,CATALOG_HEADERS_.length).getValues();
 const products=[],prices={},byId={},equipment={};
 const equipmentById={};Object.keys(EQUIPMENT_CATALOG_).forEach(k=>{equipmentById[EQUIPMENT_CATALOG_[k].id]=EQUIPMENT_CATALOG_[k];});
 rows.forEach((r,i)=>{
  const rowNumber=i+2,id=String(r[0]||'').trim();
  const category=String(r[1]||'').trim(),name=String(r[2]||'').trim();
  // 舊「商品價格表」的裝備固定價列僅保留做歷史參考，不再影響新版裝備核價。
  if(category===EQUIPMENT_CATALOG_CATEGORY_)return;
  if(!id){if(r.slice(1).some(v=>v!==''&&v!==null))console.warn('Angulus 商品價格表第 '+rowNumber+' 列缺少商品編號，已隱藏');return;}
  const price=Number(r[3]),state=String(r[9]||'').trim();
  const order=r[7]===''||r[7]===null?i+1:Number(r[7]);
  const valid=/^[a-z0-9][a-z0-9-]{1,79}$/.test(id)
   && !Object.prototype.hasOwnProperty.call(prices,id)
   && !Object.prototype.hasOwnProperty.call(equipmentById,id)
   && CATALOG_CATEGORIES_.includes(category)
   && !!name&&name.length<=100
   && Number.isSafeInteger(price)&&price>0&&price<=1000000000
   && CATALOG_STATES_.includes(state)
   && Number.isFinite(order)&&order>=0&&order<=1000000;
  if(!valid){console.warn('Angulus 商品價格表第 '+rowNumber+' 列格式異常或商品編號重複，已隱藏：'+id);return;}
  prices[id]=price;
  const product={id,category,name,price,pack:String(r[5]||'').trim().slice(0,50),desc:String(r[6]||'').trim().slice(0,500),sort:order,badge:String(r[8]||'').trim().slice(0,20),active:state==='上架'};
  products.push(product);byId[id]=product;
 });
 // 舊固定價列保留作歷史參考；新方案價格由獨立管理表核對。
 products.sort((a,b)=>a.sort-b.sort||a.id.localeCompare(b.id));
 return {products,byId,prices,equipment};
}
/** 保留供舊程式呼叫的查價介面。 */
function readCatalogPrices_(){return readManagedCatalog_().prices;}
/** 只將公開商品資料與固定價裝備價格提供前台；不暴露訂單或客戶欄位。 */
function publicCatalog_(){
 const catalog=readManagedCatalog_();
 return {ok:true,version:'1.5.0',equipment:readManagedEquipment_().entries.filter(e=>e.active),products:catalog.products.filter(p=>p.active).map(p=>({id:p.id,category:p.category,name:p.name,price:p.price,pack:p.pack,desc:p.desc,sort:p.sort,badge:p.badge}))};
}
/** V1.4.01 一次性無損升級：保留 A:E、原價、訂單及其他頁籤。 */
function upgradeAngulusProductCatalog(){
 const ss=spreadsheet_(),sh=ss.getSheetByName(SHEETS.catalog);
 if(!sh)throw Error('找不到「商品價格表」，請先備份檢查');
 const oldHeaders=sh.getRange(1,1,1,5).getDisplayValues()[0].map(x=>String(x).trim());
 if(CATALOG_HEADERS_.slice(0,5).some((h,i)=>h!==oldHeaders[i]))throw Error('商品價格表 A:E 原欄位不同，升級已中止以保護資料');
 if(sh.getMaxColumns()<10)sh.insertColumnsAfter(sh.getMaxColumns(),10-sh.getMaxColumns());
 const right=sh.getRange(1,6,1,5).getDisplayValues()[0];
 right.forEach((h,i)=>{if(h&&h!==CATALOG_HEADERS_[i+5])throw Error('商品價格表 '+(i+6)+' 欄已有其他資料，請先備份整理');});
 sh.getRange(1,6,1,5).setValues([CATALOG_HEADERS_.slice(5)]).setBackground('#123d72').setFontColor('#fff').setFontWeight('bold');
 const n=sh.getLastRow()-1;
 if(n>0){
  const all=sh.getRange(2,1,n,10).getValues();
  const updates=all.map((r,i)=>{
   const id=String(r[0]||'').trim(),def=LEGACY_CATALOG_DEFAULTS_[id];
   if(!id||String(r[1]||'').trim()===EQUIPMENT_CATALOG_CATEGORY_)return r.slice(5,10);
   const v=r.slice(5,10);
   if(def){if(!v[0])v[0]=def[0];if(!v[1])v[1]=def[1];if(v[2]===''||v[2]===null)v[2]=def[2];if(!v[3])v[3]=def[3];}
   if(!String(v[4]||'').trim())v[4]='上架';
   return v;
  });
  sh.getRange(2,6,n,5).setValues(updates);
 }
 const categoryRule=SpreadsheetApp.newDataValidation().requireValueInList(CATALOG_CATEGORIES_.concat([EQUIPMENT_CATALOG_CATEGORY_]),true).setAllowInvalid(false).build();
 const stateRule=SpreadsheetApp.newDataValidation().requireValueInList(CATALOG_STATES_,true).setAllowInvalid(false).build();
 const nextRows=Math.max(1,sh.getMaxRows()-1);
 sh.getRange(2,2,nextRows,1).setDataValidation(categoryRule);
 sh.getRange(2,10,nextRows,1).setDataValidation(stateRule);
 sh.getRange(2,4,nextRows,1).setNumberFormat('#,##0');
 sh.setFrozenRows(1);
 readManagedCatalog_();
 ss.toast('商品管理欄位已升級完成；原 A:E、訂單及固定價裝備已保留。','Angulus',7);
}
const HEADERS = {
 '訂單總表': ['訂單編號','建立時間','角色名稱','所屬伺服器','聯絡方式','希望交貨日期','方便交易時段','備註','固定商品小計 Gil','是否需報價','訂單狀態','付款狀態','最後報價 Gil','交付時間','店主備註'],
 '商品明細': ['訂單編號','商品編號','分類','商品名稱','單價 Gil','數量','規格總數量','小計 Gil'],
 '客製委託': ['訂單編號','委託類型','項目名稱','委託內容','裝備大類','指定職業','數量','狀態','單價 Gil','小計 Gil'],
 '回執紀錄': ['請求識別碼','訂單編號','接收時間'],
 '商品價格表': CATALOG_HEADERS_,
 '裝備訂製管理': EQUIPMENT_HEADERS_,
 '營運總覽': ['指標','數值']
};
function spreadsheet_(){return SpreadsheetApp.getActiveSpreadsheet();}


/** V1.4.30：從「每組數量／規格」擷取數量及單位；不猜測沒有明確數字的文字。 */
function angulusPackQuantity_(pack){
 const source=String(pack||'').trim().replace(/[０-９]/g,c=>String(c.charCodeAt(0)-65296));
 const match=source.match(/^([0-9][0-9,]*)\s*([^0-9\s,]*)/);
 if(!match)return null;
 const quantity=Number(match[1].replace(/,/g,''));
 if(!Number.isSafeInteger(quantity)||quantity<=0)return null;
 const unit=String(match[2]||'').slice(0,10);
 return {quantity,unit};
}
/** 商品明細 G 欄儲存真正的數字，使用每列格式顯示「杯／瓶／件」等規格單位。 */
function angulusPackTotal_(pack,orderedQuantity){
 const parsed=angulusPackQuantity_(pack),count=Number(orderedQuantity);
 if(!parsed||!Number.isSafeInteger(count)||count<=0)return {value:'',format:'#,##0'};
 const value=parsed.quantity*count;
 if(!Number.isSafeInteger(value))throw Error('invalid specification quantity');
 // 只允許單純的中文／英文字尾，避免將商品主檔文字當成格式指令。
 const unit=/^[\u4e00-\u9fffA-Za-z]{1,6}$/.test(parsed.unit)?parsed.unit:'';
 return {value,format:unit?'#,##0" '+unit+'"':'#,##0'};
}
/** 既有工作表無損升級：插入 G 欄，舊小計自動向右移至 H 欄。可安全重複執行。 */
function upgradeAngulusItemSpecificationTotals(){
 const ss=spreadsheet_(),sh=ss.getSheetByName(SHEETS.items);
 if(!sh)throw Error('找不到「商品明細」工作表');
 const before=sh.getRange(1,1,1,Math.min(sh.getLastColumn(),8)).getDisplayValues()[0].map(x=>String(x).trim());
 const legacy=['訂單編號','商品編號','分類','商品名稱','單價 Gil','數量','小計 Gil'];
 const current=HEADERS[SHEETS.items];
 const old=legacy.every((v,i)=>before[i]===v),already=current.every((v,i)=>before[i]===v);
 if(!old&&!already)throw Error('商品明細欄位與預期不同：未變更任何欄位，請先檢查表頭及備份。');
 if(old){sh.insertColumnBefore(7);sh.getRange(1,7).setValue('規格總數量');}
 sh.getRange(1,7).setBackground('#123d72').setFontColor('#ffffff').setFontWeight('bold');
 sh.setColumnWidth(7,140);
 const last=sh.getLastRow();let filled=0,skipped=0;
 if(last>1){
  const n=last-1,rows=sh.getRange(2,1,n,8).getValues();
  // 歷史列只補寫尚未填值的 G 欄；不改動訂購數量、單價或小計。
  const catalog=readManagedCatalog_().byId;
  const range=sh.getRange(2,7,n,1),values=range.getValues();
  const pending=[];
  rows.forEach((r,i)=>{
   if(!String(r[0]||'').trim()||String(values[i][0]||'').trim()!=='')return;
   const product=catalog[String(r[1]||'').trim()];
   const result=product?angulusPackTotal_(product.pack,r[5]):{value:'',format:'#,##0'};
   if(result.value===''){skipped++;return;}
   pending.push({row:i+2,value:result.value,format:result.format});filled++;
  });
  // 僅填補空白儲存格，不覆寫已存在的歷史值、公式或店主自訂格式。
  pending.forEach(x=>sh.getRange(x.row,7).setValue(x.value).setNumberFormat(x.format));
 }
 ss.toast('規格總數量欄位已建立，補入 '+filled+' 筆；無法解析 '+skipped+' 筆。','Angulus',8);
 return {created:old,filled,skipped};
}
/** 新增訂單前先核對表頭，避免舊欄位版本下訂單金額錯位。 */
function angulusRequireItemColumns_(sheet){
 const expected=HEADERS[SHEETS.items];
 const actual=sheet.getRange(1,1,1,expected.length).getDisplayValues()[0];
 if(expected.some((h,i)=>h!==String(actual[i]||'').trim()))
  throw Error('商品明細尚未升級，請先執行 upgradeAngulusItemSpecificationTotals');
}

const ANGULUS_LEGACY_ORDER_HEADERS_ = ['訂單編號','建立時間','角色名稱','所屬伺服器','聯絡方式','希望交貨日期','方便交易時段','備註','固定商品小計 Gil','是否需報價','訂單狀態','付款狀態','最後報價 Gil','交付時間','店主備註'];
const ANGULUS_NEW_ORDER_HEADERS_ = ['訂單編號','角色名稱','是否需報價','訂單狀態','付款狀態','所屬伺服器','聯絡方式','希望交貨日期','方便交易時段','備註','固定商品小計 Gil','最後報價 Gil','訂單總額 Gil','交付時間','店主備註','建立時間'];
/**
 * V1.3.95: 新增資料列只根據 A 欄實際的訂單／請求識別碼判定。
 * 跨分頁 ARRAYFORMULA 在其他欄可將 getLastRow() 推到最底部；
 * 用 getLastRow()+1 會把新商品／委託／回執錯放在第 995/1001 列。
 */
function angulusNextDataRow_(sheet){
 const last=sheet.getLastRow();
 if(last<2)return 2;
 const values=sheet.getRange(2,1,last-1,1).getValues();
 let lastActual=1;
 for(let i=values.length-1;i>=0;i--){
  if(values[i][0]!==''&&values[i][0]!==null){lastActual=i+2;break;}
 }
 const next=lastActual+1;
 if(next>sheet.getMaxRows())sheet.insertRowsAfter(sheet.getMaxRows(),Math.max(10,next-sheet.getMaxRows()));
 return next;
}
function angulusOrderMap_(sh){
 const hs=sh.getRange(1,1,1,sh.getLastColumn()).getDisplayValues()[0];
 const idx={};hs.forEach((h,i)=>idx[String(h).trim()]=i+1);
 ANGULUS_LEGACY_ORDER_HEADERS_.forEach(h=>{if(!idx[h])throw Error('訂單總表缺少欄位：'+h)});
 return idx;
}
function angulusOrderLegacy_(sh,raw){
 const idx=angulusOrderMap_(sh);
 return ANGULUS_LEGACY_ORDER_HEADERS_.map(h=>raw[idx[h]-1]);
}
function angulusOrderRead_(sh,row){
 return angulusOrderLegacy_(sh,sh.getRange(row,1,1,sh.getLastColumn()).getValues()[0]);
}
/** V1.3.99: 신규資料列只複製上一筆已填資料的格式，不複製公式、值或備註。 */
function angulusInheritRowFormat_(sheet,startRow,rowCount,lastColumn){
 if(startRow<3||rowCount<1)return;
 const source=sheet.getRange(startRow-1,1,1,lastColumn);
 const target=sheet.getRange(startRow,1,rowCount,lastColumn);
 source.copyTo(target,SpreadsheetApp.CopyPasteType.PASTE_FORMAT,false);
}
function angulusOrderAppend_(sh,legacyValues){
 const idx=angulusOrderMap_(sh),actual=Array(sh.getLastColumn()).fill('');
 ANGULUS_LEGACY_ORDER_HEADERS_.forEach((name,i)=>actual[idx[name]-1]=legacyValues[i]);
 const target=angulusNextDataRow_(sh);
 angulusInheritRowFormat_(sh,target,1,actual.length);
 sh.getRange(target,1,1,actual.length).setValues([actual]);
 if(idx['訂單總額 Gil'])sh.getRange(target,idx['訂單總額 Gil']).setFormula(angulusOrderTotalFormula_(sh,target));
}
/** V1.3.98 訂單總額＝固定商品小計＋客製最後報價（尚未報價視為 0）。 */
function angulusOrderTotalFormula_(sh,row){
 const fixed=angulusOrderLetter_(sh,'固定商品小計 Gil');
 const quote=angulusOrderLetter_(sh,'最後報價 Gil');
 return '=IF($A'+row+'="","",N('+fixed+row+')+N('+quote+row+'))';
}
/** 如需重新補上舊訂單公式，僅在空白總額儲存格補齊，不覆蓋其他資料。 */
function angulusInstallOrderTotals_(){
 const sh=spreadsheet_().getSheetByName(SHEETS.orders),col=angulusOrderCol_(sh,'訂單總額 Gil');
 if(!col)throw Error('請先在 L 欄後新增「訂單總額 Gil」');
 const rows=sh.getLastRow()-1;if(rows<1)return 0;
 const data=sh.getRange(2,1,rows,1).getDisplayValues();
 const cells=sh.getRange(2,col,rows,1).getFormulas();
 let n=0;
 for(let i=0;i<rows;i++){if(data[i][0]&&!cells[i][0]){sh.getRange(i+2,col).setFormula(angulusOrderTotalFormula_(sh,i+2));n++;}}
 return n;
}

function angulusOrderCol_(sh,name){return angulusOrderMap_(sh)[name];}
function angulusOrderLetter_(sh,name){return sh.getRange(1,angulusOrderCol_(sh,name)).getA1Notation().replace(/\d+$/,'');}
function angulusTouchesOrderFields_(range,sh,names){
 const m=angulusOrderMap_(sh);
 return names.some(n=>range.getColumn()<=m[n]&&range.getLastColumn()>=m[n]);
}

function initializeAngulus(){
 const ss=spreadsheet_();
 Object.keys(HEADERS).forEach(name=>{
  let sheet=ss.getSheetByName(name);if(!sheet)sheet=ss.insertSheet(name);
  const heads=HEADERS[name];
  if(sheet.getLastRow()===0)sheet.getRange(1,1,1,heads.length).setValues([heads]);
  else if(sheet.getRange(1,1,1,heads.length).getValues()[0].join('|')!==heads.join('|')&&
  !(name===SHEETS.orders&&sheet.getRange(1,1,1,ANGULUS_NEW_ORDER_HEADERS_.length).getDisplayValues()[0].join('|')===ANGULUS_NEW_ORDER_HEADERS_.join('|')))
  throw Error(name+' 第一列欄位與程式版本不符，請先備份並確認。');
  sheet.setFrozenRows(1);sheet.getRange(1,1,1,heads.length).setBackground('#123d72').setFontColor('#ffffff').setFontWeight('bold');
  sheet.setRowHeight(1,31);
 });
 const orders=ss.getSheetByName(SHEETS.orders), catalog=ss.getSheetByName(SHEETS.catalog),dash=ss.getSheetByName(SHEETS.dashboard);
 orders.getRange(2,angulusOrderCol_(orders,'訂單狀態'),orders.getMaxRows()-1,1).setDataValidation(SpreadsheetApp.newDataValidation().requireValueInList(STATUSES,true).build());
 orders.getRange(2,angulusOrderCol_(orders,'付款狀態'),orders.getMaxRows()-1,1).setDataValidation(SpreadsheetApp.newDataValidation().requireValueInList(['未付款','已付款','無需付款','退款'],true).build());
 orders.getRange(2,angulusOrderCol_(orders,'固定商品小計 Gil'),orders.getMaxRows()-1,1).setNumberFormat('#,##0');orders.getRange(2,angulusOrderCol_(orders,'最後報價 Gil'),orders.getMaxRows()-1,1).setNumberFormat('#,##0');
 if(angulusOrderMap_(orders)['訂單總額 Gil'])orders.getRange(2,angulusOrderCol_(orders,'訂單總額 Gil'),orders.getMaxRows()-1,1).setNumberFormat('#,##0');
 // 禁止在初始化時覆寫店主自行調整的價格；不再重建商品價格表。
 readCatalogPrices_();
 refreshAngulusDashboard();
 ss.toast('Angulus 訂單管理表格已建立，可以部署 Apps Script。');
}
/**
 * 更新既有試算表的訂單狀態下拉選單（不更動任何訂單資料）。
 * 操作：儲存程式後在 Apps Script 函式選單選擇 refreshOrderStatuses 並執行。
 */
function refreshOrderStatuses(){
 const ss=spreadsheet_();
 if(!ss)throw Error('找不到目前的 Google 試算表，請從試算表的 Apps Script 編輯器執行。');
 const orders=ss.getSheetByName(SHEETS.orders);
 if(!orders)throw Error('找不到「訂單總表」，請先確認工作表名稱。');
 const statusColumn=angulusOrderCol_(orders,'訂單狀態');
 if(statusColumn<1||String(orders.getRange(1,statusColumn).getValue()).trim()!=='訂單狀態'){
  throw Error('訂單狀態欄位與程式不一致，未進行任何修改。');
 }
 const lastRow=orders.getMaxRows();
 const rule=SpreadsheetApp.newDataValidation()
  .requireValueInList(STATUSES,true)
  .setAllowInvalid(false)
  .build();
 orders.getRange(2,statusColumn,lastRow-1,1).setDataValidation(rule);
 ss.toast('訂單狀態選單已加入「已確認」，原有訂單保留。','Angulus',5);
}

/** 安全升級：只擴充客製委託表 I、J 兩欄，不清除舊訂單。 */
function upgradeEquipmentPrices(){
 const sh=spreadsheet_().getSheetByName(SHEETS.commissions);
 if(!sh)throw Error('找不到「客製委託」工作表');
 const names=['單價 Gil','小計 Gil'];
 for(let i=0;i<2;i++){
  const col=9+i,cell=sh.getRange(1,col),existing=String(cell.getValue()||'').trim();
  if(existing&&existing!==names[i])throw Error('客製委託 '+col+' 欄有其他標題，請先備份確認');
  cell.setValue(names[i]);
 }
 sh.getRange(1,9,1,2).setBackground('#123d72').setFontColor('#ffffff').setFontWeight('bold');
 sh.getRange(2,9,Math.max(sh.getMaxRows()-1,1),2).setNumberFormat('#,##0');
 spreadsheet_().toast('裝備固定售價欄位已準備完成，既有訂單未修改。','Angulus',5);
}
/**
 * 核對商品價格表內容，不修改店主自行設定的價格。
 */
function syncNewProductCatalog(){
 readCatalogPrices_();
 spreadsheet_().toast('商品資料及固定價裝備已核對；未修改售價或既有訂單。','Angulus',5);
}

/** V1.3.92: 依訂單編號加總客製委託 J 欄的待報價項目小計。
 * 固定售價的裝備項目已計入訂單總表 I 欄，不能再計入 M 欄。
 * 未有任何正數報價時保留空白，避免未報價顯示為 0 Gil。
 * 多個客製項目共用統一報價時，把合計金額記於其中一筆 J 欄，
 * 其餘 J 欄留白，附註標明合併涵蓋項目；不要拆分或重複填入。
 */
function angulusFinalQuoteFormula_(row){
 if(!Number.isInteger(row)||row<2)throw Error('無效的訂單列號');
 const id='$A'+row;
 return '=IF(COUNTIFS(\'客製委託\'!A$2:A,'+id+',\'客製委託\'!H$2:H,"<>固定售價",\'客製委託\'!J$2:J,">0")=0,"",SUMIFS(\'客製委託\'!J$2:J,\'客製委託\'!A$2:A,'+id+',\'客製委託\'!H$2:H,"<>固定售價"))';
}
/** 手動補裝公式：僅對需要報價且 M 欄空白的舊委託生效；不覆蓋歷史報價。 */
function linkEmptyAngulusFinalQuotes(){
 const sh=spreadsheet_().getSheetByName(SHEETS.orders);
 if(!sh||sh.getLastRow()<2)return 0;
 const data=sh.getRange(2,1,sh.getLastRow()-1,sh.getLastColumn()).getValues().map(r=>angulusOrderLegacy_(sh,r));
 let count=0;
 data.forEach((r,i)=>{
  if(r[0]&&String(r[9])==='是'&&(r[12]===''||r[12]===null)){
   const row=i+2;sh.getRange(row,angulusOrderCol_(sh,'最後報價 Gil')).setFormula(angulusFinalQuoteFormula_(row));count++;
  }
 });
 spreadsheet_().toast('已補上 '+count+' 筆委託的報價連動公式；既有手動報價未被覆蓋。','Angulus',5);
 return count;
}

/**
 * V1.3.93 客製委託 J 欄小計：僅非固定售價項目使用公式。
 * 統一報價是整筆合計，已人工註記的既有 J 欄不得覆蓋。
 * 請勿預先往整欄填公式，避免干擾新委託 append 位置與合併儲存格。
 */
function angulusCommissionSubtotalFormula_(row){
 if(!Number.isInteger(row)||row<2)throw Error('無效的客製委託列號');
 return '=IF(OR(H'+row+'="固定售價",I'+row+'="",G'+row+'=""),"",I'+row+'*G'+row+')';
}
/**
 * 舊資料安全補裝：只補非固定售價、且 J 欄完全空白、沒有人工附註的項目。
 * 保留已有人工總報價、歷史小計及所有固定售價的既有數字。
 */
function installAngulusCommissionSubtotals(){
 const sh=spreadsheet_().getSheetByName(SHEETS.commissions);
 if(!sh||sh.getLastRow()<2)return 0;
 const n=sh.getLastRow()-1;
 const rows=sh.getRange(2,1,n,10).getValues();
 const notes=sh.getRange(2,10,n,1).getNotes();
 let count=0;
 rows.forEach((r,i)=>{
  const row=i+2;
  if(!String(r[0]||'').trim()||String(r[7]||'').trim()==='固定售價')return;
  if(r[9]!==''&&r[9]!==null)return;
  if(String(notes[i][0]||'').trim())return; // 含統一報價的註記
  // 不預先生成空白列公式；只有已存在的委託才補上
  sh.getRange(row,10).setFormula(angulusCommissionSubtotalFormula_(row));
  count++;
 });
 spreadsheet_().toast('已安全補上 '+count+' 筆客製小計公式；固定價與統一報價均保留。','Angulus',5);
 return count;
}

/** 新版總覽：M 欄「最後報價 Gil」只包含待報價項目，不含 I 欄固定商品。 */
function refreshAngulusDashboard(){
 const ss=spreadsheet_(),sh=ss.getSheetByName(SHEETS.dashboard),orders=ss.getSheetByName(SHEETS.orders);
 if(!sh||!orders)throw Error('找不到營運總覽或訂單總表');
 const col=(name)=>angulusOrderLetter_(orders,name);
 const ref=(name)=>"'訂單總表'!"+col(name)+'2:'+col(name);
 const status=ref('訂單狀態'),pay=ref('付款狀態'),date=ref('建立時間');
 const states=['待確認','待報價','已確認','待付款','製作中','待交付','已完成','已取消'];
 const formulas=[['全部委託',"=COUNTA('訂單總表'!A2:A)"]];
 states.forEach(st=>formulas.push([st,'=COUNTIF('+status+',"'+st+'")']));
 const amountParts=(payment)=>['固定商品小計 Gil','最後報價 Gil'].map(name=>
   'SUMIFS('+ref(name)+','+pay+',"'+payment+'",'+status+',"<>已取消")');
 formulas.push(['總營收 Gil','='+amountParts('已付款').join('+')]);
 formulas.push(['待收款 Gil','='+amountParts('未付款').join('+')]);
 const monthStart='EOMONTH(TODAY(),-1)+1',nextMonth='EOMONTH(TODAY(),0)+1';
 formulas.push(['本月委託數','=COUNTIFS('+date+',">="&'+monthStart+','+date+',"<"&'+nextMonth+')']);
 const monthly=['固定商品小計 Gil','最後報價 Gil'].map(name=>
  'SUMIFS('+ref(name)+','+date+',">="&'+monthStart+','+date+',"<"&'+nextMonth+','+pay+',"已付款",'+status+',"<>已取消")');
 formulas.push(['本月營收 Gil','='+monthly.join('+')]);
 formulas.push(['已付款固定商品 Gil','='+amountParts('已付款')[0]]);
 formulas.push(['已付款最終報價 Gil','='+amountParts('已付款')[1]]);
 sh.getRange(2,1,formulas.length,2).setValues(formulas);
 sh.getRange(2,2,formulas.length,1).setNumberFormat('#,##0');
 sh.getRange('B1').setNote('總營收＝固定商品小計＋最後報價，僅計已付款且未取消；本月依委託建立月份，不是付款月份。');
 return formulas.length;
}

function clean_(s,max){return String(s==null?'':s).trim().slice(0,max).replace(/^[=+@\t\r]/,'\u200b$&');}
function optional_(s,max){return clean_(s,max);}
function receipt_(requestId){
 const sh=spreadsheet_().getSheetByName(SHEETS.receipts);if(!sh||sh.getLastRow()<2)return null;
 const finder=sh.getRange(2,1,sh.getLastRow()-1,1).createTextFinder(requestId).matchEntireCell(true).findNext();
 return finder?String(sh.getRange(finder.getRow(),2).getValue()):null;
}
function doGet(e){
 const p=e&&e.parameter||{};
 if(p.action==='catalog'){
  const cb=String(p.callback||'');
  if(!/^angulusCatalog_[a-z0-9]+_\d+$/.test(cb))return ContentService.createTextOutput('');
  try{return ContentService.createTextOutput(cb+'('+JSON.stringify(publicCatalog_())+');').setMimeType(ContentService.MimeType.JAVASCRIPT);}
  catch(err){console.error(err);return ContentService.createTextOutput(cb+'('+JSON.stringify({ok:false,message:'店主暫時無法核對商品帳簿，請稍後重新整理頁面。'})+');').setMimeType(ContentService.MimeType.JAVASCRIPT);}
 }
 if(p.action==='lookup'){
  const cb=String(p.callback||'');
  if(!/^angulusLookup_[a-zA-Z0-9_]{1,70}$/.test(cb))return ContentService.createTextOutput('Invalid callback');
  const result=lookupOrder_(String(p.character||''),String(p.queryCode||''));
  return ContentService.createTextOutput(cb+'('+JSON.stringify(result)+');').setMimeType(ContentService.MimeType.JAVASCRIPT);
 }
 if(p.action!=='receipt')return ContentService.createTextOutput('Angulus 工坊委託接收服務運作中');
 const callback=String(p.callback||'');
 if(!/^angulusReceipt_[a-zA-Z0-9_]{1,70}$/.test(callback))return ContentService.createTextOutput('Invalid callback');
 const id=String(p.requestId||'');const found=/^[a-f0-9]{40}$/.test(id)?receipt_(id):null;
 // This response deliberately contains no customer name, contact or order details.
 return ContentService.createTextOutput(callback+'('+JSON.stringify({found:Boolean(found),orderId:found||null})+');').setMimeType(ContentService.MimeType.JAVASCRIPT);
}
function doPost(e){
 try{
  const p=e&&e.parameter||{};
  if(p.trap)throw Error('invalid submission');
  const id=String(p.requestId||'');if(!/^[a-f0-9]{40}$/.test(id))throw Error('invalid request id');
  const raw=String(p.payload||'');if(raw.length>22000)throw Error('payload too large');
  const data=JSON.parse(raw);const result=acceptOrder_(id,data);
  return HtmlService.createHtmlOutput('<!doctype html><html><meta charset="utf-8"><body><p>Angulus 已將你的委託登記入冊：'+result.orderId+'</p><p>請返回原網站查看確認訊息。</p></body></html>');
 }catch(err){console.error(err);return HtmlService.createHtmlOutput('<!doctype html><html><meta charset="utf-8"><body>這份委託尚未成功登記，請返回工坊頁面核對，或直接聯絡店主。</body></html>');}
}
function acceptOrder_(requestId,data){
 const lock=LockService.getScriptLock();if(!lock.tryLock(25000))throw Error('busy');
 try{
  const previous=receipt_(requestId);if(previous)return {orderId:previous};
  if(!data||typeof data!=='object')throw Error('invalid data');
  const character=clean_(data.character,60),contact=clean_(data.contact,120),server=String(data.server||'');
  if(character.length<1||contact.length<2||SERVERS.indexOf(server)<0)throw Error('missing customer details');
  const items=Array.isArray(data.items)?data.items:[],comm=Array.isArray(data.custom)?data.custom:[];
  if(items.length>30||comm.length>15||items.length+comm.length===0)throw Error('invalid order size');
  const liveCatalog=readManagedCatalog_(),liveEquipment=readManagedEquipment_(),priceMap=liveCatalog.prices;
  let total=0;const verified=[];const seenItemIds={};
  items.forEach(row=>{
   const id=String(row.id||''),record=liveCatalog.byId[id],q=Number(row.qty);
   if(seenItemIds[id])throw Error('duplicate product id');seenItemIds[id]=true;
   if(!record||!record.active||!Number.isInteger(q)||q<1||q>99)throw Error('invalid or unpublished item');
   const unitPrice=priceMap[id];const sub=unitPrice*q;if(!Number.isSafeInteger(sub))throw Error('invalid subtotal');
   total+=sub;verified.push([id,record.category,record.name,unitPrice,q,sub]);
  });
  let requiresQuote=false;
  const custom=comm.map(row=>{
   const name=clean_(row.name,100),detail=clean_(row.detail,1900);
   if(!name||detail.length<5)throw Error('invalid commission');
   const type=String(row.type||'')==='裝備訂製'?'裝備訂製':'客製化委託';
   const equipType=type==='裝備訂製'?clean_(row.equipmentType,30):'';
   const job=type==='裝備訂製'?clean_(row.equipmentJob,40):'';
   const scope=type==='裝備訂製'?angulusEquipmentScope_(row.equipmentScope):'單一職業';
   const qty=type==='裝備訂製'?Number(row.quantity):1;
   if(type==='裝備訂製'&&(!['戰鬥裝備','製作採集'].includes(equipType)||!job||!Number.isInteger(qty)||qty<1||qty>99))throw Error('invalid equipment');
   // Fixed prices are checked against exact equipment + set combinations, never frontend amounts.
   const equipmentName=String(row.equipmentName||''),equipmentSet=String(row.equipmentSet||'');
   const key=equipType+'|'+equipmentName+'|'+equipmentSet+'|'+scope;
   const option=type==='裝備訂製'&&equipmentName!=='其他'?liveEquipment.byKey[key]:null;
   if(type==='裝備訂製'&&equipmentName!=='其他'&&(!option||!option.active))throw Error('unknown or unpublished equipment');
   if(type==='裝備訂製'&&scope!=='單一職業'&&job!==angulusEquipmentScopeLabel_(scope))throw Error('invalid bundle scope');
   if(type==='裝備訂製'&&equipmentName==='其他'&&(equipmentSet!=='其他'||scope!=='單一職業'))throw Error('invalid custom equipment mode');
   const unitPrice=option&&option.pricing==='固定售價'?option.price:null;
   const fixed=unitPrice!==null,subtotal=fixed?unitPrice*qty:null;
   if(fixed){if(!Number.isSafeInteger(subtotal))throw Error('invalid equipment subtotal');total+=subtotal;if(!Number.isSafeInteger(total))throw Error('invalid equipment subtotal');}
   else requiresQuote=true;
   return [type,name,detail,equipType,scope==='單一職業'?job:angulusEquipmentScopeLabel_(scope),qty,fixed?'固定售價':'待報價',unitPrice===null?'':unitPrice,subtotal===null?'':subtotal];
  });
  const ss=spreadsheet_(),orders=ss.getSheetByName(SHEETS.orders),details=ss.getSheetByName(SHEETS.items),customSheet=ss.getSheetByName(SHEETS.commissions),receipts=ss.getSheetByName(SHEETS.receipts);
  if(!orders||!details||!customSheet||!receipts)throw Error('not initialized');
  angulusRequireItemColumns_(details);
  const now=new Date();const tz=ss.getSpreadsheetTimeZone()||'Asia/Taipei';
  // 選用的同角色限時防護；預設關閉，以避免誤擋正常回購客人。
  const guardSeconds=Math.max(0,Math.min(600,Number(PropertiesService.getScriptProperties().getProperty('ANGULUS_DUPLICATE_WINDOW_SECONDS')||0)));
  if(guardSeconds>0&&orders.getLastRow()>1){
   const readRows=Math.min(orders.getLastRow()-1,100);
   const recent=orders.getRange(orders.getLastRow()-readRows+1,1,readRows,orders.getLastColumn()).getValues().map(r=>{const v=angulusOrderLegacy_(orders,r);return [v[1],v[2]];});
   const repeated=recent.some(r=>r[0] instanceof Date&&now.getTime()-r[0].getTime()>=0&&now.getTime()-r[0].getTime()<guardSeconds*1000&&String(r[1]).trim().toLocaleLowerCase()===character.toLocaleLowerCase());
   if(repeated)throw Error('duplicate character submission in time window');
  }
  const orderId='AG-'+Utilities.formatDate(now,tz,'yyyyMMdd-HHmmss')+'-'+Utilities.getUuid().slice(0,6).toUpperCase();
  angulusOrderAppend_(orders,[orderId,now,character,server,contact,optional_(data.deliveryDate,20),optional_(data.deliveryTime,100),optional_(data.notes,1200),total,requiresQuote?'是':'否',requiresQuote?'待報價':'待確認','未付款','', '', '']);
  if(verified.length){
   const firstItemRow=angulusNextDataRow_(details);
   angulusInheritRowFormat_(details,firstItemRow,verified.length,details.getLastColumn());
   const itemOutputs=verified.map(v=>{
    const result=angulusPackTotal_(liveCatalog.byId[v[0]].pack,v[4]);
    return {cells:[orderId,v[0],v[1],v[2],v[3],v[4],result.value,v[5]],format:result.format};
   });
   details.getRange(firstItemRow,1,verified.length,8).setValues(itemOutputs.map(x=>x.cells));
   details.getRange(firstItemRow,7,verified.length,1).setNumberFormats(itemOutputs.map(x=>[x.format]));
  }
  if(custom.length){
   const firstCustomRow=angulusNextDataRow_(customSheet);
   angulusInheritRowFormat_(customSheet,firstCustomRow,custom.length,customSheet.getLastColumn());
   // C 欄「項目名稱」按全形斜線「／」分行；只改顯示用文字，保留分隔符本身。
   const customOutput=custom.map(v=>{const record=v.slice();record[1]=clean_(String(record[1]).replace(/^【裝備訂製】\s*/,'').replace(/／\s*/g,'／\n'),110);return [orderId,...record];});
   customSheet.getRange(firstCustomRow,1,custom.length,10).setValues(customOutput);
   customSheet.getRange(firstCustomRow,3,custom.length,1).setWrapStrategy(SpreadsheetApp.WrapStrategy.WRAP).setHorizontalAlignment('left').setVerticalAlignment('middle');
   customSheet.setColumnWidth(3,365);
   customSheet.autoResizeRows(firstCustomRow,custom.length);
   // 僅待報價項目預先建立 J 欄公式；固定售價的既有小計保持數值。
   custom.forEach((v,i)=>{
    if(String(v[6])==='固定售價')return; // v[6] 為狀態
    customSheet.getRange(firstCustomRow+i,10).setFormula(angulusCommissionSubtotalFormula_(firstCustomRow+i));
   });
  }
  // 每筆新報價委託立即建立 M 欄公式，避免 ARRAYFORMULA 佔滿空白列而干擾 appendRow。
  if(requiresQuote){const row=angulusNextDataRow_(orders)-1;orders.getRange(row,angulusOrderCol_(orders,'最後報價 Gil')).setFormula(angulusFinalQuoteFormula_(row));}
  const receiptRow=angulusNextDataRow_(receipts);
  angulusInheritRowFormat_(receipts,receiptRow,1,receipts.getLastColumn());
  receipts.getRange(receiptRow,1,1,3).setValues([[requestId,orderId,now]]);
  // 通知失敗不會撤銷已成功寫入試算表的訂單。
  notifyDiscordNewOrder_(orderId,character,server,total,requiresQuote,verified,custom,now);
  return {orderId};
 }finally{lock.releaseLock();}
}


/** V1.3.44: read-only customer receipt lookup.
 *  The requestId is a 160-bit random per-order capability. A character name alone
 *  must NEVER return order details. No contact, notes or delivery fields exposed.
 *  Public JSONP has limitations; do not add sensitive personal data to this response.
 */
function lookupOrder_(character, queryCode){
 const unavailable={found:false,message:'翻遍了委託卷宗，仍找不到這筆紀錄。請確認角色名稱與查詢碼是否正確。'};
 if(!/^[a-f0-9]{40}$/.test(queryCode)||character.length<1||character.length>60)return unavailable;
 try{
  const id=receipt_(queryCode);
  if(!id)return unavailable;
  const ss=spreadsheet_(),orders=ss.getSheetByName(SHEETS.orders);
  if(!orders||orders.getLastRow()<2)return unavailable;
  const orderMatch=orders.getRange(2,1,orders.getLastRow()-1,1).createTextFinder(id).matchEntireCell(true).findNext();
  if(!orderMatch)return unavailable;
  const row=angulusOrderRead_(orders,orderMatch.getRow());
  // Compare exact user-entered character name; do not reveal whether it or the code was wrong.
  if(String(row[2]).trim()!==character.trim())return unavailable;
  const items=ss.getSheetByName(SHEETS.items),comm=ss.getSheetByName(SHEETS.commissions);
  const lines=[];const commissions=[];
  if(items&&items.getLastRow()>1){
   angulusRequireItemColumns_(items);
   const records=items.getRange(2,1,items.getLastRow()-1,8).getValues();
   records.forEach(r=>{if(String(r[0])===id&&lines.length<30)lines.push({name:String(r[3]),category:String(r[2]),qty:Number(r[5]),unitPrice:Number(r[4]),subtotal:Number(r[7])});});
  }
  if(comm&&comm.getLastRow()>1){
   const records=comm.getRange(2,1,comm.getLastRow()-1,10).getValues();
   records.forEach(r=>{if(String(r[0])===id&&commissions.length<15)commissions.push({type:String(r[1]),name:String(r[2]),equipmentType:String(r[4]),job:String(r[5]),qty:Number(r[6]),status:String(r[7]),unitPrice:r[8]===''?null:Number(r[8]),subtotal:r[9]===''?null:Number(r[9])});});
  }
  const date=row[1] instanceof Date?Utilities.formatDate(row[1],ss.getSpreadsheetTimeZone()||'Asia/Taipei','yyyy-MM-dd HH:mm'):String(row[1]);
  const orderMap=angulusOrderMap_(orders);
  const totalFromSheet=orderMap['訂單總額 Gil']?orders.getRange(orderMatch.getRow(),orderMap['訂單總額 Gil']).getValue():null;
  const orderTotal=totalFromSheet!==null&&totalFromSheet!==''&&Number.isFinite(Number(totalFromSheet))?Number(totalFromSheet):Number(row[8]||0)+Number(row[12]||0);
  return {found:true,receipt:{orderId:String(row[0]),createdAt:date,character:String(row[2]),server:String(row[3]),fixedSubtotal:Number(row[8])||0,requiresQuote:String(row[9])==='是',status:String(row[10]),paymentStatus:String(row[11]),finalQuote:row[12]===''?null:Number(row[12]),orderTotal,items:lines,commissions:commissions}};
 }catch(err){console.error('order lookup failed',err);return {found:false,message:'工坊暫時無法翻閱委託卷宗，請稍候片刻再試，或聯絡店主協助查詢。'};}
}

/** V1.3.78 — Discord 收據通知 + 原訊息同步。
 * 成功發送後，使用 ?wait=true 取得 Discord 訊息 ID，保存於「Discord通知紀錄」。
 * 請執行一次 setupDiscordStatusSync() 安裝可授權的試算表編輯觸發器。
 * 舊版已發送、沒有保存 ID 的通知無法回填或修改；新訂單起生效。
 */
const DISCORD_LOG_SHEET_='Discord通知紀錄';
const DISCORD_LOG_HEADERS_=['訂單編號','Discord訊息ID','Embed資料JSON','最後同步時間','同步結果'];
function discordWebhookUrl_(){
 const url=String(PropertiesService.getScriptProperties().getProperty('ANGULUS_DISCORD_WEBHOOK_URL')||'').trim();
 // Webhook token 僅在 Apps Script 指令碼屬性中使用，不寫入試算表或記錄。
 if(!/^https:\/\/(?:discord\.com|discordapp\.com)\/api\/webhooks\/\d+\/[A-Za-z0-9_-]+(?:\?.*)?$/.test(url))return '';
 return url.split('?')[0];
}
function discordLogSheet_(){
 const ss=spreadsheet_();let sh=ss.getSheetByName(DISCORD_LOG_SHEET_);
 if(!sh){sh=ss.insertSheet(DISCORD_LOG_SHEET_);sh.appendRow(DISCORD_LOG_HEADERS_);sh.setFrozenRows(1);sh.getRange(1,1,1,5).setBackground('#123d72').setFontColor('#ffffff').setFontWeight('bold');}
 return sh;
}
function discordSafe_(value){
 return String(value===null||value===undefined?'':value).replace(/[\\`*_~|>]/g,'\\$&').replace(/@/g,'＠').slice(0,250);
}
function angulusGil_(n){return Number(n||0).toLocaleString('en-US')+' Gil';}
/** V1.3.80 — 寬版 Discord Embed 收據。
 * Discord API 不支援指定 Embed 像素寬度；使用一致的分隔線、欄位順序與
 * 非 inline 明細區塊，讓桌面版較為穩定，同時可在窄螢幕自然換行。
 */
const DISCORD_RECEIPT_RULE_='━━━━━━━━━━━━━━━━━━━━━━━━━━';
const DISCORD_STATUS_NAMES_=['📌 訂單狀態','💰 付款狀態','💵 最後報價'];
function discordReceiptEmbed_(orderId,character,server,total,needsQuote,verified,custom,createdAt){
 const safe=discordSafe_,gil=angulusGil_;
 const productLines=(verified||[]).map(row=>'• '+safe(row[2])+' × '+row[4]+'  ｜  '+gil(row[5]));
 const commissionLines=(custom||[]).map(row=>{
  const [type,name,_detail,equipType,job,qty,status,_unitPrice,subtotal]=row;
  const context=[equipType,job].filter(Boolean).map(safe).join('／');
  return '• '+safe(name)+' × '+qty+(context?'（'+context+'）':'')+'  ｜  '+(status==='固定售價'?gil(subtotal):'待報價');
 });
 const fields=[
  {name:'🧾 訂單編號',value:'`'+safe(orderId)+'`',inline:false},
  {name:'👤 角色名稱',value:safe(character)||'未提供',inline:true},
  {name:'🌐 所屬伺服器',value:safe(server)||'未提供',inline:true}
 ];
 function addSection(title,lines,empty){
  const shown=lines.length?lines.slice(0,20).map(x=>String(x).slice(0,450)):[empty];
  if(lines.length>20)shown.push('…另有 '+(lines.length-20)+' 筆，請查看試算表');
  let part='',index=0;
  shown.forEach(line=>{
   if(part&&part.length+line.length+1>1000){
    fields.push({name:title+(index?'（續）':''),value:part,inline:false});part='';index++;
   }
   part+=(part?'\n':'')+line.slice(0,1000);
  });
  if(part)fields.push({name:title+(index?'（續）':''),value:part,inline:false});
 }
 addSection('📦 固定商品',productLines,'無固定商品');
 if(commissionLines.length)addSection('🛠️ 裝備訂製／客製化委託',commissionLines,'無');
 fields.push({name:'💎 固定金額小計',value:'**'+gil(total)+'**',inline:false});
 if(needsQuote)fields.push({name:'📝 報價說明',value:'包含待報價項目，最終金額須待店主確認。',inline:false});
 fields.push(
  {name:'📌 訂單狀態',value:needsQuote?'待報價':'待確認',inline:true},
  {name:'💰 付款狀態',value:'未付款',inline:true}
 );
 const ss=spreadsheet_(),tz=ss.getSpreadsheetTimeZone()||'Asia/Taipei';
 const shownDate=createdAt instanceof Date?Utilities.formatDate(createdAt,tz,'yyyy-MM-dd HH:mm'):'新訂單';
 return {
  title:'💎 Angulus｜新訂購申請單',
  description:'**建立時間：** '+shownDate+'\n'+DISCORD_RECEIPT_RULE_+'\n冒險者的訂購申請已送達工坊。',
  color:0xC4A16A,
  fields:fields.slice(0,25),
  footer:{text:'Angulus｜伊弗利特・薰衣草苗圃 11區48號'}
 };
}
/** V1.4.08: 新訂單通知改由有持久化狀態的安全發送器執行。 */
function notifyDiscordNewOrder_(orderId,character,server,total,needsQuote,verified,custom,createdAt){
 try{
  return angulusDiscordSendTracked_(orderId,discordReceiptEmbed_(orderId,character,server,total,needsQuote,verified,custom,createdAt),false);
 }catch(err){console.error('V1.4.08 通知保護層：'+String(err.message||err));return false;}
}
/** V1.3.79 — 修復「只更新一次」及漏觸發：即時同步＋每五分鐘狀態比對補同步。
 * 僅對 Discord 收據與 Google K/L/M 欄實際不一致的訂單呼叫 Webhook。
 * 第一次安裝或更新此版後，請手動執行一次 setupDiscordStatusSync()。
 */
function setupDiscordStatusSync(){
 const ss=spreadsheet_();if(!ss)throw Error('請從原本的訂單試算表開啟 Apps Script 執行');
 if(!discordWebhookUrl_())throw Error('請先在指令碼屬性設定 ANGULUS_DISCORD_WEBHOOK_URL');
 discordLogSheet_();
 // 刪除本專案舊的同名觸發器，不影響 PaymentStatusSync.gs 的 onEdit。
 const handlers=['angulusDiscordOrderEdit_','angulusDiscordReconcile_'];
 ScriptApp.getProjectTriggers().filter(t=>handlers.includes(t.getHandlerFunction())).forEach(t=>ScriptApp.deleteTrigger(t));
 ScriptApp.newTrigger('angulusDiscordOrderEdit_').forSpreadsheet(ss).onEdit().create();
 ScriptApp.newTrigger('angulusDiscordReconcile_').timeBased().everyMinutes(5).create();
 ss.toast('Discord 即時同步與每五分鐘漏單補同步均已啟用。','Angulus',6);
}
/** 使用者直接更改「訂單總表」K/L/M 欄，立即同步 Discord 原收據。 */
function angulusDiscordOrderEdit_(e){
 if(!e||!e.range)return;
 const range=e.range,sh=range.getSheet();
 if(sh.getName()!==SHEETS.orders||range.getLastRow()<2||!angulusTouchesOrderFields_(range,sh,['訂單狀態','付款狀態','最後報價 Gil']))return;
 // 避免和獨立的 PaymentStatusSync.gs 編輯處理順序產生競態。
 if(typeof syncCompletedOrderPayment_==='function')syncCompletedOrderPayment_(e);
 SpreadsheetApp.flush();
 const first=Math.max(2,range.getRow()),last=range.getLastRow();
 for(let row=first;row<=last;row++){
  try{syncDiscordOrderRow_(sh,row);}catch(err){console.error('Discord 即時同步例外：列 '+row+' '+err.message);}
 }
}
/** 五分鐘後備核對：包含在試算表內更新、以及 Apps Script/API 所做但不觸發 onEdit 的修改。 */
function angulusDiscordReconcile_(){
 const lock=LockService.getScriptLock();
 if(!lock.tryLock(1000)){console.log('Discord 核對跳過：已有同步作業執行');return;}
 try{
  const ss=spreadsheet_(),orders=ss.getSheetByName(SHEETS.orders),log=ss.getSheetByName(DISCORD_LOG_SHEET_);
  if(!orders||orders.getLastRow()<2)return;
  // 過去無訊息 ID 的訂單只標記待確認，絕不自行補發。
  angulusDiscordAuditOrders_();
  angulusDiscordRetryDue_();
  angulusDiscordRestoreLog_();
  if(!log||log.getLastRow()<2)return;
  const ids=orders.getRange(2,1,orders.getLastRow()-1,1).getDisplayValues();
  const recordIds=new Set(log.getRange(2,1,log.getLastRow()-1,1).getDisplayValues()
   .filter(r=>r[0]).map(r=>String(r[0])));
  let changed=0;
  for(let i=0;i<ids.length;i++){
   if(!recordIds.has(String(ids[i][0])))continue;
   try{if(syncDiscordOrderRow_(orders,i+2))changed++;}catch(err){console.error('Discord 定期同步例外：列 '+(i+2)+' '+err.message);}
  }
  if(changed)console.log('Discord 定期補同步：已更新 '+changed+' 筆');
 }finally{lock.releaseLock();}
}
/** 把同一筆 Google 訂單狀態更新至已存在的 Discord Embed。
 * 回傳 true 表示成功 PATCH；false 表示沒有變更或更新失敗。
 */
function syncDiscordOrderRow_(orders,row){
 const url=discordWebhookUrl_();if(!url){console.warn('Discord 同步略過：Webhook 未設定');return false;}
 const values=angulusOrderRead_(orders,row);
 const orderId=String(values[0]||'').trim();if(!orderId)return false;
 const log=spreadsheet_().getSheetByName(DISCORD_LOG_SHEET_);
 if(!log||log.getLastRow()<2)return false;
 const orderIds=log.getRange(2,1,log.getLastRow()-1,1).getValues();
 let index=-1;for(let i=orderIds.length-1;i>=0;i--){if(String(orderIds[i][0])===orderId){index=i+2;break;}}
 if(index<0)return false;
 const [_,rawId,embedJson]=log.getRange(index,1,1,3).getValues()[0];
 const messageId=String(rawId||'').trim();
 if(!/^\d{16,22}$/.test(messageId)){
  log.getRange(index,5).setValue('失敗：Discord 訊息 ID 不是完整文字；請確認 B 欄');return false;
 }
 let embed;
 try{embed=JSON.parse(String(embedJson));}catch(err){
  log.getRange(index,5).setValue('失敗：Embed JSON 無法讀取');return false;
 }
 if(!Array.isArray(embed.fields))embed.fields=[];
 const status=String(values[10]||'未設定').trim()||'未設定';
 const payment=String(values[11]||'未設定').trim()||'未設定';
 const quoteCell=values[12],finalQuote=quoteCell===''||quoteCell===null?null:Number(quoteCell);
 const desired=[
  {name:'📌 訂單狀態',value:discordSafe_(status),inline:true},
  {name:'💰 付款狀態',value:discordSafe_(payment),inline:true}
 ];
 if(finalQuote!==null&&Number.isFinite(finalQuote)&&finalQuote>=0)
  desired.push({name:'💵 最後報價',value:'**'+angulusGil_(finalQuote)+'**',inline:false});
 const current=embed.fields.filter(f=>['📌 訂單狀態','💰 付款狀態','💵 最後報價'].includes(f.name));
 // 真正狀態相同時不發 PATCH，避免每 5 分鐘重送並觸發 Discord 限流。
 const same=desired.length===current.length&&desired.every(d=>current.some(f=>f.name===d.name&&f.value===d.value));
 if(same)return false;
 // 保留寬版收據的欄位排列；舊版 Embed 亦可在下次狀態變更時整理順序。
 embed.fields=embed.fields.filter(f=>!DISCORD_STATUS_NAMES_.includes(f.name));
 embed.fields=[...embed.fields,...desired].slice(0,25);
 let response;
 try{
  response=UrlFetchApp.fetch(url+'/messages/'+messageId,{
   method:'patch',contentType:'application/json',
   payload:JSON.stringify({embeds:[embed],allowed_mentions:{parse:[]}}),muteHttpExceptions:true
  });
 }catch(err){
  log.getRange(index,4,1,2).setValues([[new Date(),'失敗：網路／授權 '+String(err.message).slice(0,100)]]);
  console.error('Discord 同步連線失敗（'+orderId+'）：'+err.message);return false;
 }
 const code=response.getResponseCode();
 if(code>=200&&code<300){
  // 只有 Discord 確實接受修改後才更新快照，後續才能正確比對。
  log.getRange(index,3,1,3).setValues([[JSON.stringify(embed),new Date(),'已同步：'+status+'／'+payment]]);
  return true;
 }
 const detail=String(response.getContentText()||'').slice(0,160).replace(/https:\/\/[^\s"]+/g,'[URL]');
 log.getRange(index,4,1,2).setValues([[new Date(),'同步失敗 HTTP '+code+' '+detail.slice(0,90)]]);
 console.warn('Discord 同步失敗：HTTP '+code+'（'+orderId+'） '+detail);
 return false;
}
/** 手動補同步：只更新尚未同步的訂單，適合在修復觸發器後執行。 */
function resyncDiscordOrders(){angulusDiscordReconcile_();}
/** 查看安裝狀態（執行紀錄），不發送任何 Discord 訊息。 */
function checkDiscordSyncHealth(){
 const names=ScriptApp.getProjectTriggers().map(t=>t.getHandlerFunction());
 const log=spreadsheet_().getSheetByName(DISCORD_LOG_SHEET_);
 console.log(JSON.stringify({editTrigger:names.includes('angulusDiscordOrderEdit_'),periodicTrigger:names.includes('angulusDiscordReconcile_'),loggedOrders:log?Math.max(0,log.getLastRow()-1):0}));
}

/** V1.3.91｜客製狀態與交付時間：不改報價金額、不覆蓋手填狀態。 */
function syncCommissionAndDeliveryRow_(orderSheet,row,stampCompletion){
 if(row<2)return false;
 const a=angulusOrderRead_(orderSheet,row);
 const orderId=String(a[0]||'').trim();if(!orderId)return false;
 const status=String(a[10]||'').trim(),finalQuote=a[12];
 const hasQuote=finalQuote!==''&&finalQuote!==null&&Number.isFinite(Number(finalQuote))&&Number(finalQuote)>=0;
 let changed=false;
 // 已完成僅第一次填入時間；保留店主自行輸入的交付時間。
 if(stampCompletion===true&&status==='已完成'&&!a[13]){orderSheet.getRange(row,angulusOrderCol_(orderSheet,'交付時間')).setValue(new Date()).setNumberFormat('yyyy-mm-dd hh:mm');changed=true;}
 if(!(hasQuote||status==='已完成'))return changed;
 const sh=spreadsheet_().getSheetByName(SHEETS.commissions);
 if(!sh||sh.getLastRow()<2)return changed;
 const data=sh.getRange(2,1,sh.getLastRow()-1,8).getValues();
 // 僅將「待報價」改為「已報價」；固定售價／其他人工狀態完全保留。
 const matches=[];
 for(let i=0;i<data.length;i++)if(String(data[i][0]).trim()===orderId&&String(data[i][7]).trim()==='待報價')matches.push(i+2);
 matches.forEach(r=>sh.getRange(r,8).setValue('已報價'));
 return changed||matches.length>0;
}
/** 請在 Apps Script 儲存此版後執行一次，安裝可授權編輯觸發器與定時補同步。
 * 可與 Discord 同步觸發器、PaymentStatusSync.gs 同時使用。
 * 注意：歷史已完成委託的交付日期不會在第一次定時掃描時被誤填為今日。
 */
function setupAngulusOrderAutomation(){
 const ss=spreadsheet_();if(!ss)throw Error('請從原本 Google 試算表執行');
 const handlers=['angulusOrderAutomationEdit_','angulusOrderAutomationReconcile_'];
 ScriptApp.getProjectTriggers().filter(t=>handlers.includes(t.getHandlerFunction())).forEach(t=>ScriptApp.deleteTrigger(t));
 ScriptApp.newTrigger('angulusOrderAutomationEdit_').forSpreadsheet(ss).onEdit().create();
 ScriptApp.newTrigger('angulusOrderAutomationReconcile_').timeBased().everyMinutes(5).create();
 ss.toast('客製項目與交付時間自動同步已啟用。','Angulus',5);
}
function angulusOrderAutomationEdit_(e){
 if(!e||!e.range)return;
 const sh=e.range.getSheet(),r=e.range;
 if(sh.getName()!==SHEETS.orders||r.getLastRow()<2||!angulusTouchesOrderFields_(r,sh,['訂單狀態','付款狀態','最後報價 Gil']))return;
 for(let i=Math.max(2,r.getRow());i<=r.getLastRow();i++){
  try{syncCommissionAndDeliveryRow_(sh,i,angulusTouchesOrderFields_(r,sh,['訂單狀態']));}catch(err){console.error('後台同步錯誤：列 '+i+' '+err.message);}
 }
}
function angulusOrderAutomationReconcile_(){
 const sh=spreadsheet_().getSheetByName(SHEETS.orders);if(!sh)return;
 const lock=LockService.getScriptLock();if(!lock.tryLock(1000))return;
 try{
  for(let i=2;i<=sh.getLastRow();i++)syncCommissionAndDeliveryRow_(sh,i,false);
 }finally{lock.releaseLock();}
}
