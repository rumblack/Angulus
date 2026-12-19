/**
 * Angulus V1.4.08 — Discord 新訂單通知持久化稽核、漏單檢測、有限重試
 * 重要：本檔與 Code.gs 同屬 Apps Script 專案。勿把 Webhook 記入任何工作表。
 * 對無法確認是否已送達的通知，不允許自動補發。
 */
const ANGULUS_NOTIFY_SHEET_='Discord通知稽核';
const ANGULUS_MISSING_SHEET_='Discord漏單檢測';
const ANGULUS_NOTIFY_HEADERS_=['訂單編號','發送狀態','嘗試次數','HTTP狀態','錯誤原因','最後嘗試時間','下次重試時間','Discord訊息ID','Embed資料JSON','備註'];
const ANGULUS_MISSING_HEADERS_=['訂單編號','建立時間','通知判定','Discord訊息ID','處理建議','檢測時間'];
const ANGULUS_MAX_SENDS_=3;
function angulusNotifySheet_(){
 const ss=spreadsheet_();let sh=ss.getSheetByName(ANGULUS_NOTIFY_SHEET_);
 if(!sh){sh=ss.insertSheet(ANGULUS_NOTIFY_SHEET_);sh.getRange(1,1,1,ANGULUS_NOTIFY_HEADERS_.length).setValues([ANGULUS_NOTIFY_HEADERS_]);}
 const h=sh.getRange(1,1,1,ANGULUS_NOTIFY_HEADERS_.length).getDisplayValues()[0];
 if(ANGULUS_NOTIFY_HEADERS_.some((x,i)=>x!==h[i]))throw Error('Discord通知稽核 欄位異常，已停止發送');
 sh.getRange('H:H').setNumberFormat('@');sh.setFrozenRows(1);
 return sh;
}
function angulusMissingSheet_(){
 const ss=spreadsheet_();let sh=ss.getSheetByName(ANGULUS_MISSING_SHEET_);
 if(!sh){sh=ss.insertSheet(ANGULUS_MISSING_SHEET_);sh.getRange(1,1,1,ANGULUS_MISSING_HEADERS_.length).setValues([ANGULUS_MISSING_HEADERS_]);}
 const h=sh.getRange(1,1,1,ANGULUS_MISSING_HEADERS_.length).getDisplayValues()[0];
 if(ANGULUS_MISSING_HEADERS_.some((x,i)=>x!==h[i]))throw Error('Discord漏單檢測 欄位異常');
 sh.getRange('D:D').setNumberFormat('@');sh.setFrozenRows(1);
 return sh;
}
function angulusNotificationRecords_(){
 const sh=angulusNotifySheet_(),rows=sh.getLastRow()>1?sh.getRange(2,1,sh.getLastRow()-1,10).getValues():[];
 const map={};rows.forEach((r,i)=>{if(r[0])map[String(r[0]).trim()]={row:i+2,values:r};});return {sh,map};
}
function angulusDiscordExistingMessage_(id){
 const sh=spreadsheet_().getSheetByName(DISCORD_LOG_SHEET_);
 if(!sh||sh.getLastRow()<2)return '';
 const vals=sh.getRange(2,1,sh.getLastRow()-1,2).getDisplayValues();
 for(let i=vals.length-1;i>=0;i--){if(String(vals[i][0]).trim()===id&&/^\d{16,22}$/.test(String(vals[i][1]).trim()))return String(vals[i][1]).trim();}
 return '';
}
function angulusNotifyWrite_(sh,row,data){
 if(row){sh.getRange(row,1,1,10).setValues([data]);return row;}
 const newRow=angulusNextDataRow_(sh);sh.getRange(newRow,8).setNumberFormat('@');
 sh.getRange(newRow,1,1,10).setValues([data]);return newRow;
}
function angulusDiscordSafeError_(s){
 return String(s||'').replace(/https?:\/\/[^\s"']+/gi,'[URL]').replace(/(?:[A-Za-z0-9_-]{24,})/g,'[REDACTED]').slice(0,240);
}
function angulusDiscordRetryAt_(response){
 let delay=60;
 try{
  const h=response.getAllHeaders(),raw=h['retry-after']||h['Retry-After'];
  if(raw&&Number.isFinite(Number(raw)))delay=Math.max(delay,Number(raw));
  else{const data=JSON.parse(response.getContentText());if(Number.isFinite(Number(data.retry_after)))delay=Math.max(delay,Number(data.retry_after));}
 }catch(e){}
 return new Date(Date.now()+Math.min(3600,Math.max(60,delay))*1000);
}
/**
 * Send transaction. Must be called with the existing acceptOrder_ lock, or the
 * reconcile job's script lock, to avoid concurrent sends for the same order.
 * Retry is allowed ONLY for explicit Discord HTTP 429, never for timeout/5xx.
 */
function angulusDiscordSendTracked_(id,embed,isRetry){
 id=String(id||'').trim();if(!id)throw Error('缺少訂單編號');
 const {sh,map}=angulusNotificationRecords_();let entry=map[id],v=entry?entry.values.slice():[id,'NEW',0,'','',null,null,'','',''];
 const existing=angulusDiscordExistingMessage_(id);
 if(existing||/^\d{16,22}$/.test(String(v[7]||''))){
  v[1]='SENT';v[7]=existing||String(v[7]);v[9]='已存在訊息 ID，取消補發';
  angulusNotifyWrite_(sh,entry&&entry.row,v);return false;
 }
 // Missing audit + old order must never be automatically sent by reconciliation.
 if(entry){
  if(v[1]==='SENDING'||v[1]==='UNCERTAIN'||v[1]==='SENT'||v[1]==='LEGACY_UNKNOWN')return false;
  if(isRetry&&v[1]!=='RETRY_PENDING')return false;
  if(!isRetry&&v[1]!=='NEW')return false;
 }else if(isRetry)return false;
 let attempts=Number(v[2])||0;
 if(attempts>=ANGULUS_MAX_SENDS_){v[1]='FAILED';v[4]='已達最大嘗試次數';angulusNotifyWrite_(sh,entry&&entry.row,v);return false;}
 const url=discordWebhookUrl_();
 if(!url){v[1]='FAILED';v[3]='';v[4]='Webhook 未設定或格式錯誤';v[6]='';v[8]=JSON.stringify(embed);angulusNotifyWrite_(sh,entry&&entry.row,v);return false;}
 // Write intent BEFORE external POST. A crash after POST must never trigger blind replay.
 v[1]='SENDING';v[2]=++attempts;v[3]='';v[4]='';v[5]=new Date();v[6]='';v[8]=JSON.stringify(embed);
 const row=angulusNotifyWrite_(sh,entry&&entry.row,v);
 try{
  const response=UrlFetchApp.fetch(url+'?wait=true',{
   method:'post',contentType:'application/json',payload:JSON.stringify({username:'Angulus 訂單通知',embeds:[embed],allowed_mentions:{parse:[]}}),muteHttpExceptions:true
  });
  const code=response.getResponseCode();v[3]=code;
  if(code===200){
   let posted;try{posted=JSON.parse(response.getContentText());}catch(e){}
   const messageId=String(posted&&posted.id||'');
   if(!/^\d{16,22}$/.test(messageId)){
    v[1]='UNCERTAIN';v[4]='HTTP 200 但未取得有效訊息 ID；須人工查 Discord';
   }else{
    // Persist ID in audit FIRST: a failure updating legacy log must not cause duplicate POST.
    v[1]='SENT';v[7]=messageId;v[4]='';angulusNotifyWrite_(sh,row,v);
    const log=discordLogSheet_(),old=angulusDiscordExistingMessage_(id);
    if(!old){const lr=angulusNextDataRow_(log);angulusInheritRowFormat_(log,lr,1,log.getLastColumn());log.getRange(lr,2).setNumberFormat('@');log.getRange(lr,1,1,5).setValues([[id,messageId,JSON.stringify(embed),new Date(),'已發送']]);}
    return true;
   }
  }else if(code===429){
   v[1]=attempts<ANGULUS_MAX_SENDS_?'RETRY_PENDING':'FAILED';
   v[6]=v[1]==='RETRY_PENDING'?angulusDiscordRetryAt_(response):'';
   v[4]='Discord 限流 HTTP 429'+(v[1]==='FAILED'?'，已達重試上限':'');
  }else if(code>=500||code===408){
   v[1]='UNCERTAIN';v[4]='HTTP '+code+'，可能已被 Discord 接收；禁止自動重發';
  }else{
   v[1]='FAILED';v[4]='HTTP '+code+' '+angulusDiscordSafeError_(response.getContentText());
  }
 }catch(err){v[1]='UNCERTAIN';v[4]='網路／執行例外：'+angulusDiscordSafeError_(err.message||err)+'；不可自動補發';}
 angulusNotifyWrite_(sh,row,v);return false;
}
function angulusDiscordBuildEmbedFromOrder_(id){
 const ss=spreadsheet_(),orders=ss.getSheetByName(SHEETS.orders);
 if(!orders||orders.getLastRow()<2)throw Error('訂單總表不存在');
 const vals=orders.getRange(2,1,orders.getLastRow()-1,1).getDisplayValues();
 const pos=vals.findIndex(r=>String(r[0]).trim()===id);if(pos<0)throw Error('訂單不存在：'+id);
 const r=angulusOrderRead_(orders,pos+2),details=ss.getSheetByName(SHEETS.items),custom=ss.getSheetByName(SHEETS.commissions);
 const products=[],commissions=[];
 if(details&&details.getLastRow()>1){angulusRequireItemColumns_(details);details.getRange(2,1,details.getLastRow()-1,8).getValues().forEach(v=>{if(String(v[0]).trim()===id)products.push([v[1],v[2],v[3],v[4],v[5],v[7]]);});}
 if(custom&&custom.getLastRow()>1)custom.getRange(2,1,custom.getLastRow()-1,10).getValues().forEach(v=>{if(String(v[0]).trim()===id)commissions.push(v.slice(1));});
 const embed=discordReceiptEmbed_(id,r[2],r[3],r[8],String(r[9])==='是',products,commissions,r[1]);
 // Reconstructed receipts display current status/quote; do not modify price calculations.
 embed.fields=embed.fields.filter(f=>!DISCORD_STATUS_NAMES_.includes(f.name));
 embed.fields.push({name:'📌 訂單狀態',value:discordSafe_(r[10]||'未設定'),inline:true});
 embed.fields.push({name:'💰 付款狀態',value:discordSafe_(r[11]||'未設定'),inline:true});
 if(r[12]!==''&&r[12]!==null&&Number.isFinite(Number(r[12])))embed.fields.push({name:'💵 最後報價',value:'**'+angulusGil_(Number(r[12]))+'**',inline:false});
 return embed;
}
/** Restore an acknowledged Discord message mapping from persistent audit after a log-write failure. */
function angulusDiscordRestoreLog_(){
 const {map}=angulusNotificationRecords_(),log=discordLogSheet_();
 let restored=0;
 for(const id of Object.keys(map)){
  const v=map[id].values,mid=String(v[7]||'').trim();
  if(!/^\d{16,22}$/.test(mid)||angulusDiscordExistingMessage_(id))continue;
  let embed;try{embed=JSON.parse(String(v[8]||''));}catch(e){continue;}
  const row=angulusNextDataRow_(log);angulusInheritRowFormat_(log,row,1,log.getLastColumn());
  log.getRange(row,2).setNumberFormat('@');
  log.getRange(row,1,1,5).setValues([[id,mid,JSON.stringify(embed),new Date(),'由 V1.4.08 稽核紀錄恢復']]);
  restored++;
 }
 return restored;
}
/** Reconcile once per 5 minutes, up to 10 confirmed 429 failures per run. */
function angulusDiscordRetryDue_(){
 const {sh,map}=angulusNotificationRecords_();let count=0;
 for(const id of Object.keys(map)){
  if(count>=10)break;
  const v=map[id].values;
  if(v[1]!=='RETRY_PENDING'||Number(v[2])>=ANGULUS_MAX_SENDS_)continue;
  const due=v[6] instanceof Date?v[6].getTime():new Date(v[6]).getTime();
  if(!Number.isFinite(due)||due>Date.now())continue;
  if(angulusDiscordExistingMessage_(id))continue;
  let embed;try{embed=JSON.parse(String(v[8]||''));}catch(e){
   v[1]='UNCERTAIN';v[4]='重試快照損壞，須人工確認';angulusNotifyWrite_(sh,map[id].row,v);continue;
  }
  count++;angulusDiscordSendTracked_(id,embed,true);
 }
}
/** Missing-ID detection; does NOT trigger sending. */
function angulusDiscordAuditOrders_(){
 const ss=spreadsheet_(),orders=ss.getSheetByName(SHEETS.orders),out=angulusMissingSheet_();
 const {map}=angulusNotificationRecords_(),messages={};
 const old=ss.getSheetByName(DISCORD_LOG_SHEET_);
 if(old&&old.getLastRow()>1)old.getRange(2,1,old.getLastRow()-1,2).getDisplayValues().forEach(r=>{if(r[0]&&/^\d{16,22}$/.test(String(r[1]).trim()))messages[String(r[0]).trim()]=String(r[1]).trim();});
 const rows=[];
 if(orders&&orders.getLastRow()>1){
  const n=orders.getLastRow()-1,cols=Math.max(2,angulusOrderCol_(orders,'建立時間'));
  orders.getRange(2,1,n,cols).getValues().forEach(r=>{
   const id=String(r[0]||'').trim();if(!id)return;
   const rec=map[id]&&map[id].values,msg=messages[id]||String(rec&&rec[7]||'').trim();
   if(/^\d{16,22}$/.test(msg))return;
   const status=rec?String(rec[1]):'LEGACY_UNKNOWN';
   let advice='請到 Discord 頻道人工核對，確認未送達後再處理';
   if(status==='RETRY_PENDING')advice='HTTP 429 已確認失敗，排程有限次重試';
   if(status==='FAILED')advice='檢查 HTTP 狀態及錯誤原因；禁止自動補發';
   if(status==='SENDING'||status==='UNCERTAIN')advice='可能已發出：請人工確認，絕不可直接補發';
   rows.push([id,r[1]||'',status,'',advice,new Date()]);
  });
 }
 const last=out.getLastRow();if(last>1)out.getRange(2,1,last-1,6).clearContent();
 if(rows.length){if(out.getMaxRows()<rows.length+1)out.insertRowsAfter(out.getMaxRows(),rows.length+1-out.getMaxRows());out.getRange(2,1,rows.length,6).setValues(rows);}
 return rows.length;
}
/** Manual confirmation only. Never call based solely on absence of a message ID.
 * Confirm the order is not in the Discord channel before using this operation.
 * Only HTTP 429 retry-pending is eligible for automatic replay.
 */
function angulusDiscordManualResendConfirmed(orderId,confirmation){
 if(confirmation!=='我已在 Discord 頻道確認沒有此訂單訊息')throw Error('需填入精確確認文字，禁止盲目補發');
 const lock=LockService.getScriptLock();if(!lock.tryLock(25000))throw Error('有其他通知作業正在執行');
 try{
  const id=String(orderId||'').trim();if(!/^AG-[A-Za-z0-9-]+$/.test(id))throw Error('訂單編號格式錯誤');
  const {sh,map}=angulusNotificationRecords_();const r=map[id];
  if(angulusDiscordExistingMessage_(id)||(r&&/^\d{16,22}$/.test(String(r.values[7]||''))))throw Error('已存在訊息 ID，停止補發');
  if(r&&Number(r.values[2])>=ANGULUS_MAX_SENDS_)throw Error('已達重試上限，停止補發');
  const embed=angulusDiscordBuildEmbedFromOrder_(id);
  let v=r?r.values.slice():[id,'NEW',0,'','',null,null,'','',''];
  v[1]='NEW';v[8]=JSON.stringify(embed);v[9]='人工確認未送達，核准一次重試';
  angulusNotifyWrite_(sh,r&&r.row,v);
  return angulusDiscordSendTracked_(id,embed,false);
 }finally{lock.releaseLock();}
}
function setupAngulusDiscordV1408(){
 angulusNotifySheet_();angulusMissingSheet_();discordLogSheet_();
 setupDiscordStatusSync();
 const missing=angulusDiscordAuditOrders_();
 console.log('Angulus V1.4.08 通知系統啟用；待人工核對筆數：'+missing);
}
function checkAngulusDiscordV1408(){
 const n=angulusDiscordAuditOrders_(),m=angulusNotificationRecords_(),states={};
 Object.keys(m.map).forEach(id=>{const s=String(m.map[id].values[1]);states[s]=(states[s]||0)+1;});
 console.log(JSON.stringify({version:'1.4.08',missingIdOrders:n,states,maxAttempts:ANGULUS_MAX_SENDS_}));
}
