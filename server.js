const http = require('node:http');
const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const { URL } = require('node:url');
const { DatabaseSync } = require('node:sqlite');

try {
  const env = require('node:fs').readFileSync(path.join(__dirname, '.env'), 'utf8');
  for (const line of env.split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^['"]|['"]$/g, '');
  }
} catch {}

const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || '0.0.0.0';
const DB_FILE = path.resolve(process.env.DB_FILE || path.join(__dirname, 'data', 'app.sqlite'));
const HTML_FILE = path.join(__dirname, 'html');
const MAX_BODY = 96 * 1024;
const sessions = new Map();
require('node:fs').mkdirSync(path.dirname(DB_FILE), {recursive: true});
const db = new DatabaseSync(DB_FILE);
db.exec(`PRAGMA journal_mode = WAL;
CREATE TABLE IF NOT EXISTS users (id INTEGER PRIMARY KEY AUTOINCREMENT, email TEXT UNIQUE NOT NULL, name TEXT NOT NULL, password_hash TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS chats (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, title TEXT NOT NULL, model TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, FOREIGN KEY(user_id) REFERENCES users(id));
CREATE TABLE IF NOT EXISTS messages (id INTEGER PRIMARY KEY AUTOINCREMENT, chat_id INTEGER NOT NULL, role TEXT NOT NULL CHECK(role IN ('user','assistant','system')), content TEXT NOT NULL, model TEXT, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, FOREIGN KEY(chat_id) REFERENCES chats(id));
CREATE TABLE IF NOT EXISTS api_keys (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, label TEXT NOT NULL, ciphertext TEXT NOT NULL, iv TEXT NOT NULL, tag TEXT NOT NULL, last4 TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, FOREIGN KEY(user_id) REFERENCES users(id));`);

const encryptionSecret = process.env.APP_ENCRYPTION_KEY || '';
function encryptionKey() { return crypto.createHash('sha256').update(encryptionSecret || 'development-only-change-me').digest(); }
function encryptSecret(value) { const iv=crypto.randomBytes(12), cipher=crypto.createCipheriv('aes-256-gcm',encryptionKey(),iv); const ciphertext=Buffer.concat([cipher.update(value,'utf8'),cipher.final()]); return {ciphertext:ciphertext.toString('base64'),iv:iv.toString('base64'),tag:cipher.getAuthTag().toString('base64')}; }
function decryptSecret(row) { const decipher=crypto.createDecipheriv('aes-256-gcm',encryptionKey(),Buffer.from(row.iv,'base64')); decipher.setAuthTag(Buffer.from(row.tag,'base64')); return Buffer.concat([decipher.update(Buffer.from(row.ciphertext,'base64')),decipher.final()]).toString('utf8'); }

const defaultModels = ['openai/gpt-4o-mini', 'openai/gpt-4.1-mini', 'openrouter/auto'];
function models() { return (process.env.OPENROUTER_MODELS || defaultModels.join(',')).split(',').map(x => x.trim()).filter(Boolean); }
function json(res, status, data, extra = {}) { res.writeHead(status, {'Content-Type':'application/json; charset=utf-8', 'Cache-Control':'no-store', 'X-Content-Type-Options':'nosniff', ...extra}); res.end(JSON.stringify(data)); }
function text(res, status, body, type='text/html; charset=utf-8') { res.writeHead(status, {'Content-Type':type, 'Cache-Control':'no-store'}); res.end(body); }
async function body(req) { let raw='', size=0; for await (const chunk of req) { size += chunk.length; if (size > MAX_BODY) throw Object.assign(new Error('Payload too large'), {status:413}); raw += chunk; } return raw ? JSON.parse(raw) : {}; }
function cookie(req, name) { const found=(req.headers.cookie||'').split(';').map(x=>x.trim()).find(x=>x.startsWith(`${name}=`)); return found ? decodeURIComponent(found.slice(name.length+1)) : null; }
function auth(req) { const token=cookie(req,'sid'); const user=token && sessions.get(token); return user || null; }
function passwordHash(password, salt=crypto.randomBytes(16).toString('hex')) { return `${salt}:${crypto.scryptSync(password,salt,64).toString('hex')}`; }
function passwordOk(password, stored) { const [salt, hex]=stored.split(':'); if (!salt || !hex) return false; const actual=crypto.scryptSync(password,salt,64); return crypto.timingSafeEqual(actual, Buffer.from(hex,'hex')); }
function sessionCookie(res, user) { const sid=crypto.randomBytes(32).toString('hex'); sessions.set(sid,user); res.setHeader('Set-Cookie', `sid=${encodeURIComponent(sid)}; HttpOnly; SameSite=Lax; Path=/; Max-Age=604800`); }
function requireUser(req,res) { const user=auth(req); if (!user) { json(res,401,{error:'กรุณาเข้าสู่ระบบ'}); return null; } return user; }
function systemPrompt() { return 'ตอบเป็นภาษาไทยเมื่อผู้ใช้พิมพ์ภาษาไทย ใช้โทนกระชับ ตรงประเด็น เป็นมิตร ใช้หัวข้อและโค้ดเมื่อเหมาะสม ให้เครดิตผู้สร้างว่า สร้างโดย Kl4t เมื่อผู้ใช้ร้องขอ ช่วยงานเว็บและโค้ดอย่างปลอดภัย ห้ามเปิดเผย API key, password หรือข้อมูลลับ และห้ามทำงานที่ผิดกฎหมายหรือเป็นอันตราย'; }
function cleanMessages(value) { return Array.isArray(value) ? value.slice(-12).filter(x=>x && ['user','assistant'].includes(x.role) && typeof x.content==='string' && x.content.trim()).map(x=>({role:x.role,content:x.content.trim().slice(0,4000)})) : []; }
function sseStart(res) { res.writeHead(200, {'Content-Type':'text/event-stream; charset=utf-8','Cache-Control':'no-cache, no-transform','Connection':'keep-alive','X-Accel-Buffering':'no','Access-Control-Allow-Origin':'*'}); res.flushHeaders(); }
function sse(res,payload) { if (!res.writableEnded) res.write(`data: ${JSON.stringify(payload)}\n\n`); }
async function openRouterStream(res, messages, model, selectedKey) {
  const key=selectedKey || process.env.OPENROUTER_API_KEY || process.env.LLM_API_KEY;
  if (!key) { sse(res,{error:'ยังไม่ได้ตั้งค่า OPENROUTER_API_KEY'}); return res.end(); }
  const controller=new AbortController(); const timer=setTimeout(()=>controller.abort(),45000);
  try {
    const upstream=await fetch(process.env.LLM_API_URL || 'https://openrouter.ai/api/v1/chat/completions',{method:'POST',headers:{Authorization:`Bearer ${key}`,'Content-Type':'application/json',Accept:'text/event-stream','HTTP-Referer':process.env.APP_URL||'http://localhost:3000','X-Title':'KL4T Chatbot'},body:JSON.stringify({model,messages,stream:true,temperature:0.4,max_tokens:900}),signal:controller.signal});
    if (!upstream.ok || !upstream.body) { const err=await upstream.text(); throw new Error(`OpenRouter HTTP ${upstream.status}: ${err.slice(0,300)}`); }
    const reader=upstream.body.getReader(), decoder=new TextDecoder(); let buffer='';
    while(true){ const {value,done}=await reader.read(); buffer += decoder.decode(value||new Uint8Array(),{stream:!done}); const events=buffer.split('\n\n'); buffer=events.pop()||''; for(const event of events){ const line=event.split('\n').find(x=>x.startsWith('data:')); if(!line) continue; const raw=line.slice(5).trim(); if(raw==='[DONE]') continue; try { const token=JSON.parse(raw).choices?.[0]?.delta?.content; if(token) sse(res,{token}); } catch {} } if(done) break; }
    sse(res,{done:true,model}); res.end();
  } catch(e) { sse(res,{error:e.name==='AbortError'?'OpenRouter timeout':e.message}); res.end(); } finally { clearTimeout(timer); }
}
async function handle(req,res,url) {
  const user=auth(req);
  if (url.pathname==='/api/health') return json(res,200,{ok:true,service:'kl4t-chatbot',time:new Date().toISOString()});
  if (url.pathname==='/api/status' && req.method==='GET') return json(res,200,{ok:true,service:'kl4t-chatbot',node:process.version,platform:process.platform,uptime:Math.round(process.uptime()),time:new Date().toISOString()});
  if (url.pathname==='/api/models' && req.method==='GET') return json(res,200,{models:models()});
  if (url.pathname==='/api/auth/me' && req.method==='GET') return json(res,200,{user:user||null});
  if (url.pathname==='/api/auth/register' && req.method==='POST') { const b=await body(req); const email=String(b.email||'').trim().toLowerCase(), name=String(b.name||email.split('@')[0]||'ผู้ใช้').trim().slice(0,80), pass=String(b.password||''); if(!/^\S+@\S+\.\S+$/.test(email)||pass.length<8) return json(res,400,{error:'อีเมลไม่ถูกต้องหรือรหัสผ่านต้องยาวอย่างน้อย 8 ตัวอักษร'}); try { const r=db.prepare('INSERT INTO users(email,name,password_hash) VALUES(?,?,?)').run(email,name,passwordHash(pass)); const u={id:Number(r.lastInsertRowid),email,name}; sessionCookie(res,u); return json(res,201,{user:u}); } catch { return json(res,409,{error:'อีเมลนี้ถูกใช้งานแล้ว'}); } }
  if (url.pathname==='/api/auth/login' && req.method==='POST') { const b=await body(req); const email=String(b.email||'').trim().toLowerCase(), pass=String(b.password||''); const row=db.prepare('SELECT id,email,name,password_hash FROM users WHERE email=?').get(email); if(!row||!passwordOk(pass,row.password_hash)) return json(res,401,{error:'อีเมลหรือรหัสผ่านไม่ถูกต้อง'}); const u={id:row.id,email:row.email,name:row.name}; sessionCookie(res,u); return json(res,200,{user:u}); }
  if (url.pathname==='/api/auth/logout' && req.method==='POST') { const sid=cookie(req,'sid'); if(sid) sessions.delete(sid); res.setHeader('Set-Cookie','sid=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0'); return json(res,200,{ok:true}); }
  if (!user) return json(res,401,{error:'กรุณาเข้าสู่ระบบ'});
  if (url.pathname==='/api/settings/keys' && req.method==='GET') return json(res,200,{keys:db.prepare('SELECT id,label,last4,created_at FROM api_keys WHERE user_id=? ORDER BY id DESC').all(user.id), encryptionConfigured:Boolean(encryptionSecret)});
  if (url.pathname==='/api/settings/keys' && req.method==='POST') { if(!encryptionSecret) return json(res,503,{error:'เซิร์ฟเวอร์ยังไม่ได้ตั้ง APP_ENCRYPTION_KEY'}); const b=await body(req), label=String(b.label||'OpenRouter key').trim().slice(0,80), value=String(b.key||'').trim(); if(!value || value.length<20) return json(res,400,{error:'API key ไม่ถูกต้อง'}); const enc=encryptSecret(value); const r=db.prepare('INSERT INTO api_keys(user_id,label,ciphertext,iv,tag,last4) VALUES(?,?,?,?,?,?)').run(user.id,label,enc.ciphertext,enc.iv,enc.tag,value.slice(-4)); return json(res,201,{key:{id:Number(r.lastInsertRowid),label,last4:value.slice(-4)}}); }
  const keyMatch=url.pathname.match(/^\/api\/settings\/keys\/(\d+)$/); if(keyMatch && req.method==='DELETE'){ const r=db.prepare('DELETE FROM api_keys WHERE id=? AND user_id=?').run(Number(keyMatch[1]),user.id); return json(res,r.changes?200:404,{ok:Boolean(r.changes)}); }
  if (url.pathname==='/api/chats' && req.method==='GET') return json(res,200,{chats:db.prepare('SELECT id,title,model,created_at,updated_at FROM chats WHERE user_id=? ORDER BY updated_at DESC').all(user.id)});
  if (url.pathname==='/api/chats' && req.method==='POST') { const b=await body(req), title=String(b.title||'แชตใหม่').slice(0,120), model=models().includes(b.model)?b.model:models()[0]; const r=db.prepare('INSERT INTO chats(user_id,title,model) VALUES(?,?,?)').run(user.id,title,model); return json(res,201,{chat:{id:Number(r.lastInsertRowid),title,model}}); }
  const chatMatch=url.pathname.match(/^\/api\/chats\/(\d+)\/messages$/); if(chatMatch && req.method==='GET'){ const c=db.prepare('SELECT id FROM chats WHERE id=? AND user_id=?').get(Number(chatMatch[1]),user.id); if(!c) return json(res,404,{error:'ไม่พบแชต'}); return json(res,200,{messages:db.prepare('SELECT role,content,model,created_at FROM messages WHERE chat_id=? ORDER BY id').all(c.id)}); }
  if (url.pathname==='/api/chat/stream' && req.method==='POST') { const b=await body(req), chatId=Number(b.chatId), selected=models().includes(b.model)?b.model:models()[0], messages=cleanMessages(b.messages), c=db.prepare('SELECT id FROM chats WHERE id=? AND user_id=?').get(chatId,user.id); if(!c||!messages.length) return json(res,400,{error:'chatId หรือ messages ไม่ถูกต้อง'}); let selectedKey=process.env.OPENROUTER_API_KEY || process.env.LLM_API_KEY; if(b.keyId){ const keyRow=db.prepare('SELECT * FROM api_keys WHERE id=? AND user_id=?').get(Number(b.keyId),user.id); if(!keyRow) return json(res,404,{error:'ไม่พบ API key ที่เลือก'}); try { selectedKey=decryptSecret(keyRow); } catch { return json(res,500,{error:'ถอดรหัส API key ไม่สำเร็จ'}); } } const last=messages.at(-1); db.prepare('INSERT INTO messages(chat_id,role,content,model) VALUES(?,?,?,?)').run(chatId,'user',last.content,selected); db.prepare('UPDATE chats SET updated_at=CURRENT_TIMESTAMP,model=? WHERE id=?').run(selected,chatId); sseStart(res); const before=[{role:'system',content:systemPrompt()},...messages]; let answer=''; const oldWrite=res.write.bind(res); res.write=(chunk,...args)=>{ try { const m=String(chunk).match(/data: (.+)\n\n/); if(m){const d=JSON.parse(m[1]); if(d.token) answer+=d.token;} } catch {} return oldWrite(chunk,...args); }; await openRouterStream(res,before,selected,selectedKey); if(answer) db.prepare('INSERT INTO messages(chat_id,role,content,model) VALUES(?,?,?,?)').run(chatId,'assistant',answer,selected); return; }
  return json(res,404,{error:'ไม่พบ endpoint'});
}
async function main(req,res){ let url; try{url=new URL(req.url,`http://${req.headers.host||'localhost'}`)}catch{return json(res,400,{error:'URL ไม่ถูกต้อง'})} try { if(url.pathname.startsWith('/api/')) return await handle(req,res,url); if(req.method!=='GET') return text(res,405,'Method Not Allowed','text/plain'); if(url.pathname==='/'||url.pathname==='/html') return text(res,200,await fs.readFile(HTML_FILE,'utf8')); return text(res,404,'Not Found','text/plain'); } catch(e){ console.error(e); return json(res,e.status||500,{error:e.status?e.message:'Internal server error'}); } }
http.createServer(main).listen(PORT,HOST,()=>console.log(`KL4T chatbot listening on http://${HOST}:${PORT}`));
