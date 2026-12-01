const $ = id => document.getElementById(id);
const results = [];
let busy = false;
const presets = [
  ['List products, auctions and services', 'GET', '/api/listings', 200],
  ['List forum topics', 'GET', '/api/topics', 200],
  ['Current account', 'GET', '/api/auth/me', 200],
  ['Order history', 'GET', '/api/orders', 200],
  ['Service bookings', 'GET', '/api/bookings', 200],
  ['Auction bids (replace ID)', 'GET', '/api/listings/1/bids', 200],
  ['Topic replies (replace ID)', 'GET', '/api/topics/1/replies', 200],
  ['Reject invalid registration', 'POST', '/api/auth/register', 400, {}],
  ['Create account (edit sample)', 'POST', '/api/auth/register', 200, {email:'test@example.com',password:'ChangeThis123!',name:'API Tester',username:'api_tester'}],
  ['Create forum reply (replace ID)', 'POST', '/api/topics/1/replies', 200, {body:'API test reply'}],
  ['Update username', 'PUT', '/api/profile', 200, {username:'api_tester'}],
  ['Admin overview (admin session)', 'GET', '/api/admin/overview', 200],
];
export function validatePath(path) {
  if (!/^\/api\/[A-Za-z0-9_/?=&%.:-]*$/.test(path) || path.includes('..')) throw Error('Enter a same-server path beginning /api/.');
  return path;
}
export async function request(method, path, body, fetcher = fetch) {
  validatePath(path);
  const headers = {Accept:'application/json'};
  if (method !== 'GET') {
    const csrf = await fetcher('/api/csrf', {credentials:'same-origin',signal:AbortSignal.timeout(15000)});
    if (!csrf.ok) throw Error(`CSRF request failed: HTTP ${csrf.status}`);
    const token = await csrf.json();
    if (!token.token) throw Error('CSRF response did not include a token.');
    headers['X-XSRF-TOKEN'] = token.token;
  }
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const start = performance.now();
  const res = await fetcher(path, {method, headers, credentials:'same-origin',signal:AbortSignal.timeout(15000), ...(body === undefined ? {} : {body:JSON.stringify(body)})});
  const raw = await res.text();
  let data = raw;
  try { data = raw ? JSON.parse(raw) : null; } catch { /* Display non-JSON errors too. */ }
  return {method,path,status:res.status,ms:Math.round(performance.now()-start),data,contentType:res.headers.get('content-type')};
}
function show(result) {
  $('detailTitle').textContent = `${result.name}: ${result.method} ${result.path} — ${result.status || 'Network error'} (${result.ms ?? '—'} ms)`;
  $('response').textContent = JSON.stringify(result,null,2);
}
async function run(name,method,path,expected,body,assertion) {
  let result;
  try {
    result = {...await request(method,path,body),name,expected};
    result.pass = result.status === expected && (!assertion || assertion(result.data));
    if (!result.pass) result.reason = result.status !== expected ? `Expected HTTP ${expected}, received ${result.status}` : 'Response shape did not match the test assertion';
  } catch(e) { result = {name,method,path,expected,pass:false,error:e.message}; }
  results.push(result); render(); show(result); return result;
}
function render() {
  $('results').replaceChildren();
  results.forEach(r => {
    const tr = document.createElement('tr');
    [r.name,r.expected,r.pass?'PASS':'FAIL',r.ms === undefined?'—':`${r.ms} ms`].forEach((v,i) => {const td=document.createElement('td');td.textContent=v;if(i===2)td.className=r.pass?'pass':'fail';tr.append(td);});
    const td=document.createElement('td'),b=document.createElement('button');b.textContent='View';b.onclick=()=>show(r);td.append(b);tr.append(td);$('results').append(tr);
  });
  $('summary').textContent = `${results.filter(r=>r.pass).length} passed / ${results.filter(r=>!r.pass).length} failed / ${results.length} total`;
}
async function guarded(action) {
  if(busy)return;busy=true;
  document.querySelectorAll('button').forEach(b=>b.disabled=true);
  try {await action();} catch(e) {$('detailTitle').textContent=e.message;}
  finally {busy=false;document.querySelectorAll('button').forEach(b=>b.disabled=false);}
}
async function session() {
  const r=await request('GET','/api/auth/me');
  if(r.status!==200 && r.status!==401)throw Error(`Cannot check session: HTTP ${r.status}`);
  $('session').textContent=r.status===200?`Signed in as ${r.data.username || r.data.email || 'account'}`:'Signed out.';
  return r.status===200;
}
presets.forEach((p,i)=>{const o=document.createElement('option');o.value=i;o.textContent=p[0];$('preset').append(o);});
$('preset').onchange=()=>{const [,method,path,expected,body]=presets[$('preset').value];$('method').value=method;$('path').value=path;$('expected').value=expected;$('body').value=body===undefined?'':JSON.stringify(body,null,2);};
$('login').onclick=()=>guarded(async()=>{const r=await run('Sign in','POST','/api/auth/login',200,{email:$('email').value,password:$('password').value});$('password').value='';if(r.pass)await session();else $('session').textContent='Sign in failed. See response details.';});
$('logout').onclick=()=>guarded(async()=>{await run('Sign out','POST','/api/auth/logout',200);await session();});
$('suite').onclick=()=>guarded(async()=>{
  results.length=0;render();
  const signedIn=await session();
  await run('CSRF token','GET','/api/csrf',200,undefined,d=>typeof d?.token==='string');
  await run('Marketplace list','GET','/api/listings',200,undefined,Array.isArray);
  await run('Forum list','GET','/api/topics',200,undefined,Array.isArray);
  for(const path of ['/api/auth/me','/api/orders','/api/bookings']) await run(path,'GET',path,signedIn?200:401,undefined,signedIn?(path.endsWith('/me')?d=>typeof d?.id==='number':Array.isArray):undefined);
  await run('Registration validation','POST','/api/auth/register',400,{},d=>typeof d?.message==='string');
});
$('send').onclick=()=>guarded(async()=>{
  const method=$('method').value,path=validatePath($('path').value.trim()),expected=Number($('expected').value);
  if(!Number.isInteger(expected)||expected<100||expected>599)throw Error('Expected status must be 100–599.');
  const body=method==='GET'||!$('body').value.trim()?undefined:JSON.parse($('body').value);
  await run('Custom request',method,path,expected,body);
});
$('export').onclick=()=>{const url=URL.createObjectURL(new Blob([JSON.stringify({generatedAt:new Date().toISOString(),results},null,2)],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download='byte-bazaar-api-results.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);};
session().catch(e=>{$('session').textContent=`Backend unavailable: ${e.message}`;});
