/** Tech Radar self-hosted: the /server-admin page (static HTML; data from /_selfhost/v1/ops/*). */
export const ADMIN_HTML = `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex">
<title>Tech Radar — Server administration</title>
<style>
:root{color-scheme:light dark;--bg:#f8fafc;--card:#fff;--fg:#0f172a;--mut:#64748b;--bd:#e2e8f0;--acc:#0369a1;--bad:#b91c1c;--ok:#15803d}
@media (prefers-color-scheme:dark){:root{--bg:#0f172a;--card:#1e293b;--fg:#e2e8f0;--mut:#94a3b8;--bd:#334155;--acc:#38bdf8;--bad:#f87171;--ok:#4ade80}}
body{font:15px/1.5 system-ui,sans-serif;background:var(--bg);color:var(--fg);margin:0}
header{padding:1rem 1.5rem;border-bottom:1px solid var(--bd);display:flex;gap:1rem;align-items:center;flex-wrap:wrap}
header h1{font-size:1.2rem;margin:0;flex:1}a{color:var(--acc)}
main{max-width:64rem;margin:0 auto;padding:1rem 1.5rem 3rem;display:grid;gap:1rem}
section{background:var(--card);border:1px solid var(--bd);border-radius:10px;padding:1rem 1.25rem}
h2{font-size:1.05rem;margin:.2rem 0 .8rem}table{width:100%;border-collapse:collapse;font-size:.9rem}
td,th{text-align:left;padding:.4rem .5rem;border-bottom:1px solid var(--bd);vertical-align:top}
button{font:inherit;padding:.45rem .9rem;border-radius:8px;border:1px solid var(--bd);background:var(--card);color:var(--fg);cursor:pointer;min-height:40px}
button.primary{background:var(--acc);color:#fff;border-color:var(--acc)}button.danger{color:var(--bad)}
input,select{font:inherit;padding:.45rem;border-radius:8px;border:1px solid var(--bd);background:var(--bg);color:var(--fg);min-height:40px;box-sizing:border-box}
label{display:grid;gap:.2rem;font-weight:600;font-size:.9rem}.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(14rem,1fr));gap:.7rem}
.warn{border-left:4px solid var(--bad);padding:.5rem .8rem;margin:.3rem 0}.mut{color:var(--mut)}.ok{color:var(--ok)}.bad{color:var(--bad)}
#app:not([hidden]){display:grid;gap:1rem}
.row{display:flex;gap:.5rem;flex-wrap:wrap;align-items:end;margin-top:.7rem}#msg{min-height:1.5rem}
</style></head><body>
<header><h1>Server administration</h1><a href="/">Back to Tech Radar</a></header>
<main>
<p id="msg" role="status" aria-live="polite"></p>
<section id="signin" hidden><h2>Sign in first</h2><p>Sign in to Tech Radar as an administrator, then open this page again.</p><a href="/auth?redirect=/server-admin">Sign in</a></section>
<div id="app" hidden>
<section><h2>Application health</h2><div id="health"></div><div id="warnings"></div></section>
<section id="addr"><h2>Site address and HTTPS</h2><p id="addrNow"></p>
<div class="row"><label>New address<input id="newAddr" placeholder="radar.example.com" autocomplete="off"></label>
<button id="moveAddr" class="primary">Move to this address</button><button id="renew">New SSL certificate</button></div>
<p class="mut">Create the DNS record first (an A or AAAA record pointing to this server). The certificate is issued on the first visit; the old address keeps redirecting.</p></section>
<section id="demo" hidden><h2>Demo data</h2><p id="demoNow"></p>
<p class="mut">This installation started with example technologies so the radar is not empty. Remove them when you are ready to enter your own; only these examples are deleted, and the look and quadrant names stay.</p>
<div class="row"><button id="demoRemove" class="danger">Remove demo data</button></div></section>
<section><h2>Backups</h2><p id="verifiedBackup" class="mut"></p><div class="row"><button id="backupNow" class="primary">Back up now</button>
<label>Upload a backup (.dump)<input id="upload" type="file" accept=".dump"></label></div>
<table><thead><tr><th>Backup</th><th>Size</th><th>Restore test</th><th>Off-server copy</th><th></th></tr></thead><tbody id="backups"></tbody></table>
<h3>Recent tasks</h3><table><tbody id="tasks"></tbody></table></section>
<section><h2>Off-server copies</h2><p id="offNow" class="mut"></p>
<div class="grid"><label>Destination<select id="offType"><option value="none">None</option><option value="s3">S3 / compatible</option><option value="sftp">SFTP</option><option value="webdav">WebDAV</option><option value="smb">SMB (Windows share)</option><option value="folder">Mounted folder (NFS / second disk)</option></select></label>
<label>Folder / prefix (SMB: share/folder)<input id="offPath" value="tech-radar-backups"></label>
<label>S3 endpoint (empty = AWS)<input id="offEndpoint"></label><label>S3 region<input id="offRegion"></label><label>S3 bucket<input id="offBucket"></label>
<label>S3 access key<input id="offAccess" autocomplete="off"></label><label>S3 secret key<input id="offSecret" type="password" autocomplete="new-password" placeholder="unchanged"></label>
<label>Host<input id="offHost"></label><label>Port<input id="offPort"></label><label>User<input id="offUser" autocomplete="off"></label>
<label>Password<input id="offPass" type="password" autocomplete="new-password" placeholder="unchanged"></label><label>WebDAV URL<input id="offUrl"></label>
<label>SFTP known_hosts line<input id="offKnown" placeholder="host ssh-ed25519 AAAA…"></label></div>
<div class="row"><button id="offSave" class="primary">Save</button><button id="offCopy">Copy now</button></div></section>
<section><h2>Mail (SMTP)</h2><p class="mut">Used for password recovery, invitations, reports and alerts. Values set in the server's .env file are locked here.</p>
<div class="grid"><label>Server<input id="SMTP_HOST"></label><label>Port<input id="SMTP_PORT" placeholder="587"></label><label>User<input id="SMTP_USER" autocomplete="off"></label>
<label>Password<input id="SMTP_PASSWORD" type="password" autocomplete="new-password" placeholder="unchanged"></label><label>From address<input id="SMTP_FROM" placeholder="radar@example.com"></label>
<label>TLS from the start<select id="SMTP_SECURE"><option value="">Automatic</option><option value="true">Yes (port 465)</option><option value="false">No (STARTTLS)</option></select></label></div>
<div class="row"><button id="mailSave" class="primary">Save</button><button id="mailTest">Send a test e-mail to me</button></div></section>
</div></main>
<script nonce="%NONCE%">
const $=(id)=>document.getElementById(id);
const msg=(t,bad)=>{$('msg').textContent=t;$('msg').className=bad?'bad':'ok'};
function token(){try{const s=JSON.parse(localStorage.getItem('sb-selfhost-auth-token')||'null');return s&&s.access_token}catch{return null}}
async function api(op,body,form){const t=token();const h={authorization:'Bearer '+t};if(!form)h['content-type']='application/json';
 const r=await fetch('/_selfhost/v1/ops/'+op,{method:'POST',headers:h,body:form||JSON.stringify(body||{})});const j=await r.json().catch(()=>({error:'Server error'}));
 if(!r.ok||j.error)throw new Error(j.error||('HTTP '+r.status));return j}
const size=(n)=>n==null?'':n>1e9?(n/1e9).toFixed(1)+' GB':n>1e6?(n/1e6).toFixed(1)+' MB':(n/1e3).toFixed(0)+' KB';
const when=(d)=>d?new Date(d).toLocaleString():'';
function cell(tr,text,cls){const td=document.createElement('td');td.textContent=text;if(cls)td.className=cls;tr.appendChild(td);return td}
function btn(td,label,fn,cls){const b=document.createElement('button');b.textContent=label;if(cls)b.className=cls;b.onclick=fn;td.appendChild(b)}
async function load(){
 if(!token()){$('signin').hidden=false;return}
 let s;try{s=await api('status')}catch(e){msg(e.message,true);if(/Administrators/.test(e.message))$('signin').hidden=false;return}
 $('app').hidden=false;
 $('health').textContent='Version '+s.version+' · platform '+s.platform+' · database '+s.database.version+' ('+size(s.database.size)+')'+(s.disk?' · disk free '+size(s.disk.free)+' of '+size(s.disk.total):'');
 const w=$('warnings');w.replaceChildren();for(const x of s.warnings){const p=document.createElement('p');p.className='warn';p.textContent=x;w.appendChild(p)}
 $('addrNow').textContent='Current address: '+s.address.current+(s.address.previous.length?' (old addresses redirect: '+s.address.previous.join(', ')+')':'');
 const dc=(s.demo&&s.demo.count)||0;$('demo').hidden=!dc;$('demoNow').textContent=dc+' demo '+(dc===1?'technology is':'technologies are')+' on the radar.';
 $('addr').hidden=s.platform!=='compose';$('backupNow').disabled=s.platform!=='compose';
 const verified=s.lastVerifiedBackup;
 $('verifiedBackup').textContent=verified?'Last verified backup: '+when(verified.created_at)+' · restore test passed '+when(verified.restore_tested_at):'No backup has passed a restore test yet.';
 const tb=$('backups');tb.replaceChildren();
 for(const b of s.backups){const tr=document.createElement('tr');cell(tr,when(b.created_at)+' · '+b.kind+(b.status!=='ok'?' · '+b.status:''));cell(tr,size(b.bytes));
  cell(tr,b.restore_test?b.restore_test+' '+when(b.restore_tested_at):'—',b.restore_test==='failed'?'bad':b.restore_test?'ok':'');cell(tr,b.offsite_status||'—',b.offsite_status==='failed'?'bad':'');
  const td=cell(tr,'');if(b.status==='ok'){btn(td,'Download',async()=>{try{const r=await api('download-link',{file:b.file});location.href=r.url}catch(e){msg(e.message,true)}});
  btn(td,'Restore test',()=>task('restore-test',b.file));btn(td,'Restore',()=>{const c=prompt('This replaces all current data with the backup from '+when(b.created_at)+'. A backup of the current data is taken first. Type RESTORE to continue.');if(c)task('restore',b.file,c)},'danger');
  btn(td,'Delete',()=>{if(confirm('Delete this backup?'))task('delete',b.file)},'danger')}tb.appendChild(tr)}
 const tt=$('tasks');tt.replaceChildren();for(const t of s.tasks){const tr=document.createElement('tr');cell(tr,when(t.created_at));cell(tr,t.kind+(t.arg?' '+t.arg:''));cell(tr,t.status,t.status==='failed'?'bad':'');cell(tr,t.detail||'');tt.appendChild(tr)}
 for(const k of ['SMTP_HOST','SMTP_PORT','SMTP_USER','SMTP_FROM']){const map={SMTP_HOST:'host',SMTP_PORT:'port',SMTP_USER:'user',SMTP_FROM:'from'};$(k).value=s.mail[map[k]]||'';$(k).disabled=s.mail.locked.includes(k)}
 $('SMTP_PASSWORD').disabled=s.mail.locked.includes('SMTP_PASSWORD');
 const o=s.offsite;$('offNow').textContent=o.configured?'Copies go to '+o.type+(o.host?' '+o.host:'')+(o.bucket?' '+o.bucket:'')+' / '+o.path+(o.encrypted?' (encrypted with the backup public key: FILE.tar.enc)':''):'No off-server copies are set up.';
 if(o.configured){$('offType').value=o.type;$('offPath').value=o.path||'';$('offEndpoint').value=o.endpoint||'';$('offRegion').value=o.region||'';$('offBucket').value=o.bucket||'';$('offAccess').value=o.accessKey||'';$('offHost').value=o.host||'';$('offPort').value=o.port||'';$('offUser').value=o.user||'';$('offUrl').value=o.url||'';$('offKnown').value=o.knownHosts||''}
}
async function task(kind,arg,confirmText){try{await api('task',{kind,arg,confirm:confirmText});msg('Requested: '+kind+'. The backup service starts it within a minute.');setTimeout(load,1500)}catch(e){msg(e.message,true)}}
$('backupNow').onclick=()=>task('backup');$('renew').onclick=()=>{if(confirm('Delete the stored certificate and get a new one?'))task('renew-certificate')};
$('moveAddr').onclick=async()=>{const a=$('newAddr').value.trim();if(!a)return;try{let r;try{r=await api('address',{address:a})}catch(e){if(/does not resolve/.test(e.message)&&confirm(e.message+' Move anyway?'))r=await api('address',{address:a,force:true});else throw e}
 msg('Moved. Opening the new address…');setTimeout(()=>location.href=r.current+'/server-admin',1500)}catch(e){msg(e.message,true)}};
$('upload').onchange=async(e)=>{const f=e.target.files[0];if(!f)return;const fd=new FormData();fd.set('file',f);try{await api('upload',null,fd);msg('Uploaded.');load()}catch(err){msg(err.message,true)}};
$('mailSave').onclick=async()=>{const b={};for(const k of ['SMTP_HOST','SMTP_PORT','SMTP_USER','SMTP_FROM','SMTP_SECURE'])b[k]=$(k).value;if($('SMTP_PASSWORD').value)b.SMTP_PASSWORD=$('SMTP_PASSWORD').value;try{await api('mail',b);msg('Mail settings saved.');load()}catch(e){msg(e.message,true)}};
$('mailTest').onclick=async()=>{try{await api('mail-test');msg('Test e-mail sent.')}catch(e){msg(e.message,true)}};
$('offSave').onclick=async()=>{const b={type:$('offType').value,path:$('offPath').value,endpoint:$('offEndpoint').value,region:$('offRegion').value,bucket:$('offBucket').value,accessKey:$('offAccess').value,secretKey:$('offSecret').value,host:$('offHost').value,port:$('offPort').value,user:$('offUser').value,password:$('offPass').value,url:$('offUrl').value,knownHosts:$('offKnown').value};
 try{const r=await api('offsite',b);if(r.error)throw new Error(r.error);msg('Saved.');load()}catch(e){msg(e.message,true)}};
$('offCopy').onclick=()=>task('offsite-copy');
$('demoRemove').onclick=async()=>{const c=prompt('This deletes the demo technologies from the radar, with their comments and assessments. Examples whose name, description or rationale you changed are kept as your own, and technologies you added are not touched. It can be undone only by restoring a backup. Type REMOVE to continue.');if(!c)return;
 try{const r=await api('demo-remove',{confirm:c});msg('Removed '+r.removed+' demo technologies'+(r.kept?'; kept '+r.kept+' you changed':'')+'.');load()}catch(e){msg(e.message,true)}};
load();setInterval(()=>{if(!$('app').hidden)load()},30000);
</script></body></html>`;
