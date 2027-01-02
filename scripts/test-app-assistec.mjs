// Teste navegável do App Assistec System (Fase A, somente leitura).
// Sobe a página owner-panel-page/index.html num Chromium headless com a
// API simulada (dados fictícios, nenhuma chamada real ao Supabase),
// faz login, clica em todas as abas/fluxos em 6 tamanhos e mede quebra
// de layout a cada passo — mesmo método que provou o protótipo.
// Uso: node scripts/test-app-assistec.mjs [pasta-de-capturas]
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const FILE = "file://" + path.join(ROOT, "owner-panel-page/index.html");
const SHOTDIR = process.argv[2] || null;
const CHROME =
  process.env.CHROME_BIN ||
  process.env.HOME + "/.cache/ms-playwright/chromium-1260/chrome-linux64/chrome";

// Dashboard fictício no formato exato da Edge Function owner-panel.
const STUB = `(() => {
  const day = (offset) => { const d = new Date(); d.setDate(d.getDate() + offset);
    return d.getFullYear() + "-" + String(d.getMonth()+1).padStart(2,"0") + "-" + String(d.getDate()).padStart(2,"0"); };
  const iso = (offset, h) => { const d = new Date(); d.setDate(d.getDate() + offset); d.setHours(h || 10, 15, 0, 0); return d.toISOString(); };
  const dashboard = { ok: true,
    shop: { name: "TechCell Assistência (fictícia)", phone: "(51) 99999-0000" },
    syncedAt: new Date().toISOString(),
    orders: [
      { id:"1", code:"OS-1042", status:"PRONTA", customerName:"Maria S.", deviceLabel:"iPhone 11", total:449, balance:0, forecastAt:iso(0,18), createdAt:iso(-1,9), updatedAt:iso(0,15) },
      { id:"2", code:"OS-1041", status:"EM_REPARO", customerName:"João P.", deviceLabel:"Galaxy A14", total:280, balance:90, forecastAt:iso(1,17), createdAt:iso(-2,11), updatedAt:iso(0,12) },
      { id:"3", code:"OS-1039", status:"AGUARDANDO_PECA", customerName:"Ana L.", deviceLabel:"Moto G84", total:390, balance:390, forecastAt:iso(3,17), createdAt:iso(-4,10), updatedAt:iso(-1,16) },
      { id:"4", code:"OS-1037", status:"TRIAGEM", customerName:"Carlos M.", deviceLabel:"Notebook Lenovo", total:0, balance:0, forecastAt:null, createdAt:iso(0,9), updatedAt:iso(0,9) },
      { id:"5", code:"OS-1035", status:"ENTREGUE", customerName:"Maria S.", deviceLabel:"Redmi Note 12", total:320, balance:0, forecastAt:iso(-3,18), createdAt:iso(-6,10), updatedAt:iso(-3,18) }
    ],
    cash: { open:true, openedAt:iso(0,8), todaySales:1240, todayReceived:2847,
      todayByMethod:{ PIX:1600, DINHEIRO:647, CREDITO:600 }, last7Sales:8420, last30Sales:31900,
      recentSales:[ {code:"V-221",total:89.8,method:"PIX",createdAt:iso(0,16)},
                    {code:"V-220",total:249,method:"CREDITO",createdAt:iso(0,14)} ],
      recentMovements:[ {type:"SANGRIA",method:"DINHEIRO",amount:300,notes:"Depósito",createdAt:iso(0,13)} ] },
    stock: { totalProducts:4, lowCount:1, items:[
      { id:"p1", name:"Tela Samsung A14", sku:"TEL-A14", stock:2, minStock:3, price:289 },
      { id:"p2", name:"Bateria iPhone 11", sku:"BAT-IP11", stock:8, minStock:2, price:249 },
      { id:"p3", name:"Fone Bluetooth", sku:"FON-BT", stock:23, minStock:5, price:129.9 },
      { id:"p4", name:"Capa iPhone 11", sku:"CAP-IP11", stock:0, minStock:4, price:49.9 } ] },
    reports: { periodDays:90, salesTruncated:false, receiptsTruncated:false,
      sales:[ {date:day(0),total:1240,method:"PIX",seller:"Robert",commissionPercent:5},
              {date:day(-1),total:980,method:"DINHEIRO",seller:"Jordan",commissionPercent:5},
              {date:day(-3),total:1500,method:"CREDITO",seller:"Robert",commissionPercent:5},
              {date:day(-10),total:2100,method:"PIX",seller:"Robert",commissionPercent:5} ],
      receipts:[ {date:day(0),total:1607,method:"PIX"}, {date:day(-1),total:700,method:"DINHEIRO"} ],
      os:{ byStatus:[{status:"PRONTA",count:1,total:449,balance:0},{status:"EM_REPARO",count:1,total:280,balance:90}],
           openCount:4, readyCount:1, lateCount:0, openedInPeriod:5, deliveredInPeriod:1,
           avgRepairHours:26.5, avgRepairCount:1,
           daily:[{date:day(-1),opened:1,delivered:0},{date:day(0),opened:1,delivered:0}] },
      stock:{ retailValue:5843.7, units:33, totalProducts:4, lowCount:1, outCount:1, soldQtyInPeriod:42,
              topSold:[{name:"Película 3D",qty:18,total:718.2},{name:"Capa iPhone 11",qty:11,total:548.9}] },
      finance:{ receivableOrders:480, receivableOpenSales:700, receivableTotal:1180,
                payableOpen:2115, payableOverdue:312, payableNext30:1803,
                upcomingPayables:[
                  {description:"Energia elétrica",supplier:"",amount:312,dueDate:iso(-1,9),overdue:true},
                  {description:"Aluguel da loja",supplier:"",amount:1500,dueDate:iso(5,9),overdue:false},
                  {description:"Fornecedor de peças",supplier:"Peças Sul",amount:640,dueDate:iso(9,9),overdue:false} ] } }
  };
  window.__apiCalls = [];
  window.fetch = (url, opts) => {
    const body = JSON.parse((opts && opts.body) || "{}");
    window.__apiCalls.push(body.action);
    let data = { ok:false, reason:"invalid_action" };
    if (body.action === "login_email" || body.action === "login")
      data = { ok:true, session:"sessao-ficticia", expiresAt:new Date(Date.now()+30*24*3600e3).toISOString(), shopName:dashboard.shop.name };
    else if (body.action === "dashboard") data = { ...dashboard,
      sessionExpiresAt:new Date(Date.now()+30*24*3600e3).toISOString() };
    else if (body.action === "logout") data = { ok:true };
    else if (body.action === "command_create") {
      window.__commands = window.__commands || [];
      const cmd = { id:"cmd-"+(window.__commands.length+1), clientId:body.command.clientId,
        type:body.command.type, status:"pending", reason:null, result:null,
        createdAt:new Date().toISOString(), appliedAt:null };
      window.__commands.push(cmd);
      data = { ok:true, command:cmd };
    }
    else if (body.action === "command_list")
      data = { ok:true, commands:(window.__commands || []).slice().reverse() };
    else if (body.action === "account_reset_with_key") data = { ok:true };
    return Promise.resolve({ status:200, json:() => Promise.resolve(data) });
  };
})();`;

const chrome = spawn(CHROME, [
  "--headless=new", "--disable-gpu", "--no-sandbox",
  "--remote-debugging-port=9334", "--user-data-dir=/tmp/cdp-app-assistec",
  "about:blank",
], { stdio: "ignore" });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let ws, msgId = 0;
const pending = new Map();
async function connect() {
  for (let i = 0; i < 60; i++) {
    try {
      const tabs = await (await fetch("http://127.0.0.1:9334/json")).json();
      const page = tabs.find((t) => t.type === "page");
      if (page) { ws = new WebSocket(page.webSocketDebuggerUrl); break; }
    } catch {}
    await sleep(200);
  }
  if (!ws) throw new Error("Chromium não subiu");
  await new Promise((r) => (ws.onopen = r));
  ws.onmessage = (ev) => {
    const m = JSON.parse(ev.data);
    if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
  };
}
function send(method, params = {}) {
  return new Promise((res) => {
    const id = ++msgId;
    pending.set(id, res);
    ws.send(JSON.stringify({ id, method, params }));
  });
}
async function evl(expr) {
  const r = await send("Runtime.evaluate", { expression: expr, returnByValue: true, awaitPromise: true });
  if (r.result?.exceptionDetails)
    throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 600));
  return r.result?.result?.value;
}
async function click(sel) {
  const pt = await evl(`(()=>{const el=document.querySelector(${JSON.stringify(sel)});
    if(!el)return null; el.scrollIntoView({block:'center'});
    const r=el.getBoundingClientRect();
    return {x:r.x+r.width/2,y:r.y+r.height/2,w:r.width,h:r.height};})()`);
  if (!pt || !pt.w) throw new Error("não achei para clicar: " + sel);
  await sleep(120);
  await send("Input.dispatchMouseEvent", { type: "mousePressed", x: pt.x, y: pt.y, button: "left", clickCount: 1 });
  await send("Input.dispatchMouseEvent", { type: "mouseReleased", x: pt.x, y: pt.y, button: "left", clickCount: 1 });
  await sleep(380);
}

const MEASURE = `(() => {
  const phone = document.querySelector('.phone').getBoundingClientRect();
  const nav = document.getElementById('nav'); const nr = nav.getBoundingClientRect();
  const main = document.getElementById('main'); const mr = main.getBoundingClientRect();
  const on = document.querySelector('.screen.on');
  const issues = [];
  if (!on) issues.push('nenhuma tela ativa');
  if (document.documentElement.scrollWidth > innerWidth + 1)
    issues.push('body h-overflow ' + document.documentElement.scrollWidth + '>' + innerWidth);
  if (document.documentElement.scrollHeight > innerHeight + 1)
    issues.push('body v-overflow ' + document.documentElement.scrollHeight + '>' + innerHeight);
  if (main.scrollWidth > main.clientWidth + 1)
    issues.push('main h-overflow ' + main.scrollWidth + '>' + main.clientWidth);
  if (on) on.querySelectorAll('*').forEach((el) => {
    if (el.closest('.chips') && !el.classList.contains('chips')) return;
    const r = el.getBoundingClientRect(); if (!r.width) return;
    if (r.right > phone.right + 1 || r.left < phone.left - 1)
      issues.push('escapa do aparelho: ' + el.tagName + '.' + el.className + ' "' +
        (el.textContent || '').trim().slice(0, 30) + '"');
  });
  const navVisible = nav.style.display !== 'none' && nr.height > 0;
  if (navVisible) {
    if (Math.abs(nr.top - mr.bottom) > 1)
      issues.push('emenda nav/main: ' + Math.round(nr.top) + ' vs ' + Math.round(mr.bottom));
    if (Math.abs(nr.bottom - phone.bottom) > 1)
      issues.push('nav fora da base: ' + Math.round(nr.bottom) + ' vs ' + Math.round(phone.bottom));
  }
  if (innerWidth <= 820) {
    if (Math.abs(phone.bottom - innerHeight) > 1) issues.push('base do aparelho != viewport');
    if (Math.abs(phone.width - innerWidth) > 1) issues.push('largura do aparelho != viewport');
  }
  return { screen: on ? on.id : '?', phoneW: Math.round(phone.width),
           navH: Math.round(nr.height), issues: [...new Set(issues)] };
})()`;

async function shot(name) {
  if (!SHOTDIR) return;
  const r = await send("Page.captureScreenshot", { format: "png" });
  fs.mkdirSync(SHOTDIR, { recursive: true });
  fs.writeFileSync(path.join(SHOTDIR, name), Buffer.from(r.result.data, "base64"));
}

const viewports = [
  { name: "celular 390x844", w: 390, h: 844, mobile: true },
  { name: "celular 360x740", w: 360, h: 740, mobile: true },
  { name: "celular 430x920", w: 430, h: 920, mobile: true },
  { name: "desktop 1280x800", w: 1280, h: 800, mobile: false },
  { name: "desktop baixo 1280x600", w: 1280, h: 600, mobile: false },
  { name: "tablet 820x1000", w: 820, h: 1000, mobile: false },
];
const SHOT_NAMES = {
  login: "01-login.png", inicio: "02-inicio.png", os: "03-os.png",
  osdetalhe: "04-osdetalhe.png", novaos: "05-novaos.png", caixa: "06-caixa.png",
  clientes: "07-clientes.png", estoque: "08-estoque.png",
  financeiro: "09-financeiro.png", relatorios: "10-relatorios.png", mais: "11-mais.png",
};

await connect();
await send("Page.enable");
await send("Runtime.enable");
await send("Page.addScriptToEvaluateOnNewDocument", { source: STUB });

let totalIssues = 0;
const seenScreens = new Set();
for (const vp of viewports) {
  await send("Emulation.setDeviceMetricsOverride", {
    width: vp.w, height: vp.h, deviceScaleFactor: 2, mobile: vp.mobile,
  });
  await send("Page.navigate", { url: FILE });
  await sleep(700);
  await evl("sessionStorage.clear(); localStorage.clear(); location.reload();");
  await sleep(900);
  console.log("\n=== " + vp.name + " ===");
  const steps = [
    ["login (inicial)", null],
    ["preencher e entrar", async () => {
      await evl(`document.getElementById('login-email').value='dono@ficticia.com.br';
                 document.getElementById('login-password').value='senha-ficticia-123';`);
      await click("#btn-login-email");
    }],
    ["aba OS", () => click("nav button[data-t='os']")],
    ["OS detalhe (item)", () => click("#os .item")],
    ["voltar OS", () => click("#osdetalhe .iconbtn")],
    ["nova OS (+)", () => click("#os .iconbtn")],
    ["salvar nova OS (fila)", async () => {
      await evl(`(() => { const set=(sel,v)=>{const e=document.querySelector(sel); if(e){e.value=v; e.dispatchEvent(new Event('input',{bubbles:true}));}};
        set('#novaos [name=customerName]','Cliente Teste'); set('#novaos [name=customerPhone]','(51) 98888-7777');
        set('#novaos [name=brand]','Samsung'); set('#novaos [name=model]','Galaxy A55');
        set('#novaos [name=reportedIssue]','Tela trincada'); })()`);
      await click("#novaos [data-action='save-os']");
    }],
    ["voltar da nova OS", async () => {
      const on = await evl(`document.querySelector('.screen.on').id`);
      if (on === 'novaos') await click("#novaos .iconbtn");
    }],
    ["aba Vender/caixa", () => click("nav button[data-t='caixa']")],
    ["buscar e adicionar produto", async () => {
      await evl(`(() => { const e=document.querySelector("[name=saleSearch]");
        e.value='fone'; e.dispatchEvent(new Event('input',{bubbles:true})); })()`);
      await sleep(300);
      await click("#sale-results .item");
    }],
    ["finalizar venda (fila)", () => click("#caixa [data-action='finish-sale']")],
    ["aba Estoque", () => click("nav button[data-t='estoque']")],
    ["aba Mais", () => click("nav button[data-t='mais']")],
    ["mais>clientes", () => click("#mais [data-go='clientes']")],
    ["aba Mais 2", () => click("nav button[data-t='mais']")],
    ["mais>financeiro", () => click("#mais [data-go='financeiro']")],
    ["aba Mais 3", () => click("nav button[data-t='mais']")],
    ["mais>relatorios", () => click("#mais [data-go='relatorios']")],
    ["período 7 dias", () => click("#relatorios [data-period='7']")],
    ["aba Início", () => click("nav button[data-t='inicio']")],
    ["ocultar valores", () => click("#inicio .iconbtn")],
    ["mostrar valores", () => click("#inicio .iconbtn")],
    ["aba Mais 4", () => click("nav button[data-t='mais']")],
    ["sair -> login", () => click("#mais [data-action='logout']")],
  ];
  for (const [label, fn] of steps) {
    if (fn) await fn();
    const m = await evl(MEASURE);
    seenScreens.add(m.screen);
    if (m.issues.length) totalIssues += m.issues.length;
    console.log(
      label.padEnd(24) + " tela=" + m.screen.padEnd(11) +
      " aparelho=" + m.phoneW + " navH=" + m.navH +
      (m.issues.length ? "  ⚠ " + m.issues.join(" | ") : "")
    );
    if (vp.w === 430 && SHOTDIR && SHOT_NAMES[m.screen]) {
      const dest = path.join(SHOTDIR, SHOT_NAMES[m.screen]);
      if (!fs.existsSync(dest)) await shot(SHOT_NAMES[m.screen]);
    }
  }
  // Conteúdo real (fictício) e regras da Fase A na tela.
  const checks = await evl(`(() => {
    const txt = document.body.innerText;
    return {
      calls: window.__apiCalls.slice(),
      temLoja: txt.includes('TechCell'),
      somenteLeitura: /Somente leitura/.test(txt),
      semLucroInventado: !/Lucro do dia|Qual meu lucro\\?[^]*R\\$/.test(txt),
      salvouPelaFila: window.__apiCalls.includes('command_create'),
      seloAguardando: /aguardando o PC da loja/i.test(txt),
    };
  })()`);
  console.log("checagens:", JSON.stringify(checks));
  if (!checks.salvouPelaFila || !checks.seloAguardando) totalIssues++;
}
// Sessão persistente: logar, "fechar" (sessionStorage morre, como ao
// fechar o app) e reabrir já logado; Sair volta pro login e apaga o
// token. Senha nunca pode estar no storage.
console.log("\n=== sessão persistente (fechar e reabrir) ===");
await send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
await send("Page.navigate", { url: FILE });
await sleep(700);
await evl("sessionStorage.clear(); localStorage.clear(); location.reload();");
await sleep(900);
await evl(`document.getElementById('login-email').value='dono@ficticia.com.br';
           document.getElementById('login-password').value='senha-ficticia-123';`);
await click("#btn-login-email");
let persist = await evl(`(() => { const raw = localStorage.getItem('assistec-owner-panel-session') || '';
  return { tela: document.querySelector('.screen.on').id, tokenSalvo: raw.includes('sessao-ficticia'),
           senhaSalva: raw.includes('senha-ficticia') }; })()`);
console.log("após login:", JSON.stringify(persist));
if (persist.tela !== "inicio" || !persist.tokenSalvo || persist.senhaSalva) totalIssues++;
await evl("sessionStorage.clear(); location.reload();"); // fechar e reabrir o app
await sleep(1200);
persist = await evl(`({ tela: document.querySelector('.screen.on').id,
  tokenSalvo: (localStorage.getItem('assistec-owner-panel-session') || '').includes('sessao-ficticia') })`);
console.log("reabriu:", JSON.stringify(persist));
if (persist.tela === "login" || !persist.tokenSalvo) totalIssues++;
await click("nav button[data-t='mais']");
await click("#btn-logout");
persist = await evl(`({ tela: document.querySelector('.screen.on').id,
  tokenSalvo: !!localStorage.getItem('assistec-owner-panel-session') })`);
console.log("após Sair:", JSON.stringify(persist));
if (persist.tela !== "login" || persist.tokenSalvo) totalIssues++;
await evl("location.reload();");
await sleep(900);
persist = await evl(`({ tela: document.querySelector('.screen.on').id })`);
console.log("reabriu depois de sair:", JSON.stringify(persist));
if (persist.tela !== "login") totalIssues++;

console.log("\ntelas vistas:", [...seenScreens].sort().join(", "));
console.log("TOTAL de quebras:", totalIssues);
chrome.kill();
process.exit(totalIssues ? 1 : 0);
