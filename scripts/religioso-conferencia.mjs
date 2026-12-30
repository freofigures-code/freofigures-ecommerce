// Conferência no navegador: node scripts/religioso-conferencia.mjs
// Abre uma homologação própria (banco novo, em memória), percorre a compra no Chrome
// instalado e grava as capturas em docs/religioso/capturas. CHROME indica outro navegador.
import { spawn } from 'node:child_process';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const AQUI = path.dirname(fileURLToPath(import.meta.url));
const PORTA = Number(process.env.PORT) || 4181;
const BASE = `http://localhost:${PORTA}`;
const servidor = spawn(process.execPath, [path.join(AQUI, 'religioso-homologacao.mjs')], { env: { ...process.env, PORT: String(PORTA) }, stdio: ['ignore', 'pipe', 'inherit'] });
await new Promise((ok, no) => { servidor.stdout.on('data', d => String(d).includes('Homologação em') && ok()); servidor.on('exit', () => no(new Error('A homologação não abriu.'))); });
const PASTA = path.resolve(AQUI, '../docs/religioso/capturas');
const CHROME = process.env.CHROME || ['C:/Program Files/Google/Chrome/Application/chrome.exe', '/usr/bin/google-chrome', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'].find(existsSync);
// As telas aprovadas mostram a semana anterior à Festa da Padroeira. Só o relógio do navegador muda.
const RELOGIO = `(()=>{const R=Date,d=new R(2026,8,21,10).getTime()-R.now();const F=class extends R{constructor(...a){a.length?super(...a):super(R.now()+d)}static now(){return R.now()+d}};window.Date=F})();try{localStorage.setItem('ff_cookies',JSON.stringify({essential:true,analytics:false,marketing:false,at:'2026-09-21T10:00:00.000Z'}))}catch{}`; // opcionais recusados, para o aviso não cobrir as capturas
await mkdir(PASTA, { recursive: true });
const perfil = await mkdtemp(path.join(os.tmpdir(), 'freo-chrome-'));
const chrome = spawn(CHROME, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${perfil}`, '--hide-scrollbars', '--no-first-run', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows', 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
const wsUrl = await new Promise((ok, no) => { let t = ''; chrome.stderr.on('data', d => { t += d; const m = t.match(/ws:\/\/\S+/); if (m) ok(m[0]); }); chrome.on('exit', () => no(new Error('O Chrome fechou.'))); });
const ws = new WebSocket(wsUrl);
await new Promise(ok => { ws.onopen = ok; });
let n = 0; const espera = new Map(), ouvintes = [];
ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id) { const p = espera.get(m.id); espera.delete(m.id); m.error ? p.no(new Error(m.error.message)) : p.ok(m.result); } else ouvintes.forEach(f => f(m)); };
const cdp = (method, params = {}, sessionId) => new Promise((ok, no) => { espera.set(++n, { ok, no }); ws.send(JSON.stringify({ id: n, method, params, sessionId })); });

const falhas = [], avisos = new Set();
let feitas = 0;
const conferir = (nome, ok, detalhe = '') => { feitas++; if (!ok) falhas.push(nome); console.log(`${ok ? 'ok    ' : 'FALHOU'} ${nome}${ok ? '' : ` ${detalhe}`}`); };
async function aba(largura = 1440, altura = 940) {
  const { browserContextId } = await cdp('Target.createBrowserContext');
  const { targetId } = await cdp('Target.createTarget', { url: 'about:blank', browserContextId });
  const { sessionId } = await cdp('Target.attachToTarget', { targetId, flatten: true });
  const c = (m, p) => cdp(m, p, sessionId);
  await Promise.all([c('Page.enable'), c('Runtime.enable'), c('Network.enable'), c('Page.addScriptToEvaluateOnNewDocument', { source: RELOGIO })]);
  ouvintes.push(m => {
    if (m.sessionId !== sessionId) return;
    if (m.method === 'Runtime.exceptionThrown') avisos.add('exceção: ' + (m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text).slice(0, 300));
    if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') avisos.add('console: ' + m.params.args.map(a => a.value || a.description).join(' ').slice(0, 300));
  });
  const js = async expr => { const r = await c('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || expr); return r.result.value; };
  const ate = async (expr, ms = 15000) => { const fim = performance.now() + ms; for (;;) { const v = await js(expr).catch(() => null); if (v) return v; if (performance.now() > fim) { await c('Page.captureScreenshot', { format: 'png' }).then(r => writeFile(path.join(os.tmpdir(), 'freo-falha.png'), Buffer.from(r.data, 'base64'))); throw new Error(`Não aconteceu: ${expr}\n${await js('location.href+"\\n"+document.body.innerText.slice(0,900)')}`); } await new Promise(r => setTimeout(r, 60)); } };
  const a = {
    js, ate, c,
    tamanho: (w, h = 932) => c('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: w < 700 }),
    ir: async url => { await c('Page.navigate', { url: BASE + url }); await ate(`document.readyState==='complete' && !!document.querySelector('#root > *')`, 40000); await a.pronto(); },
    pronto: () => ate(`!document.querySelector('.fr-girando') && document.fonts.status==='loaded' && [...document.images].every(i=>i.complete||i.loading==='lazy')`),
    texto: t => ate(`document.body.innerText.toLowerCase().includes(${JSON.stringify(t.toLowerCase())})`),
    clicar: async (t, sel = 'a,button,summary,label') => { await ate(`(()=>{const e=[...document.querySelectorAll(${JSON.stringify(sel)})].find(x=>((x.innerText||'')+' '+(x.getAttribute('aria-label')||'')).toLowerCase().includes(${JSON.stringify(t.toLowerCase())})&&!x.disabled&&x.getClientRects().length);if(!e)return false;e.click();return true})()`); },
    preencher: (sel, v) => ate(`(()=>{const e=document.querySelector(${JSON.stringify(sel)});if(!e)return false;const p=e.tagName==='TEXTAREA'?HTMLTextAreaElement:HTMLInputElement;Object.getOwnPropertyDescriptor(p.prototype,'value').set.call(e,${JSON.stringify(v)});e.dispatchEvent(new Event('input',{bubbles:true}));return true})()`),
    total: async v => { try { await ate(`document.querySelector('.fr-total b')?.innerText.replace(/\\u00a0/g,' ')===${JSON.stringify(v)}`, 6000); return true; } catch { return false; } },
    foto: async nome => {
      await a.pronto();
      await js(`(async()=>{document.querySelectorAll('.fr-avisos button').forEach(b=>b.click());document.activeElement?.blur();for(const i of document.images){i.loading='eager';if(!i.complete)await new Promise(r=>{i.onload=i.onerror=r})}document.querySelectorAll('body > :not(#root):not(script)').forEach(e=>{e.style.visibility='hidden'});scrollTo(0,0);await new Promise(r=>setTimeout(r,120))})()`);
      const { cssContentSize: s } = await c('Page.getLayoutMetrics');
      const r = await c('Page.captureScreenshot', { format: 'jpeg', quality: 86, captureBeyondViewport: true, clip: { x: 0, y: 0, width: s.width, height: s.height, scale: 1 } });
      await writeFile(path.join(PASTA, `${nome}.jpg`), Buffer.from(r.data, 'base64'));
    },
    larguras: async nome => {
      for (const [sufixo, w, h] of [['desktop', 1440, 940], ['celular', 430, 932], ['360', 360, 780]]) {
        await a.tamanho(w, h); await a.foto(`${nome}-${sufixo}`);
        const sobra = await js(`(()=>{const w=document.documentElement.clientWidth;return document.documentElement.scrollWidth>w?[...document.querySelectorAll('body *')].filter(e=>e.getBoundingClientRect().right>w+1&&!e.closest('.fr-conta nav')).slice(0,4).map(e=>e.className||e.tagName).join(' | ')||'rolagem':''})()`);
        conferir(`${nome}: sem rolagem lateral em ${w}px`, !sobra, sobra);
      }
      await a.tamanho(1440, 940);
    },
    // Problemas de acessibilidade que dá para medir: nome, rótulo, alt e título.
    acesso: async nome => { const r = await js(`(()=>{const p=[];for(const e of document.querySelectorAll('a,button'))if(e.getClientRects().length&&!(e.textContent||'').trim()&&!e.getAttribute('aria-label')&&!e.querySelector('img[alt]:not([alt=""])')&&!e.hasAttribute('aria-hidden'))p.push('sem nome '+e.outerHTML.slice(0,80));for(const e of document.querySelectorAll('input,select,textarea'))if(!e.labels?.length&&!e.getAttribute('aria-label')&&e.type!=='hidden')p.push('sem rótulo '+e.outerHTML.slice(0,80));for(const e of document.images)if(!e.hasAttribute('alt'))p.push('sem alt '+e.src);if(document.querySelectorAll('h1').length!==1)p.push('h1: '+document.querySelectorAll('h1').length);return p})()`); conferir(`${nome}: nomes, rótulos, alt e título`, !r.length, r.join('; ')); },
  };
  await a.tamanho(largura, altura);
  return a;
}
const entrar = async (a, email, senha) => { await a.preencher('#email', email); await a.preencher('#senha', senha); await a.clicar('Entrar na minha conta', 'button'); };
const CARTAO = { recipient: 'Mãe', message: 'ainda lembro da primeira vez que acendemos uma vela juntas. Hoje, acendo uma por você.', signature: 'Com amor, Marina' };
const escrever = async (a, c) => { for (const k of ['recipient', 'message', 'signature']) await a.preencher(`#carta-${k}`, c[k]); };

const preencherEntrega = async (a, email) => {
  for (const [k, v] of Object.entries({ name: 'Marina Oliveira', ...(email ? { email } : {}), cpf: '52998224725', phone: '11999990000', zip_code: '01001000', number: '128' })) await a.preencher(`#e-${k}`, v);
  await a.ate(`document.querySelector('#e-city').value==='São Paulo'`);
};
async function vitrine() {
  const a = await aba();
  await a.ir('/?categoria=religioso'); await a.ate(`document.querySelectorAll('.fr-peca').length>=4`);
  await a.larguras('01-inicio'); await a.acesso('Início');
  conferir('Início: a dedicatória é só explicada, com preço e lugar', await a.js(`(()=>{const t=document.body.innerText.toUpperCase();return t.includes('OPCIONAL NO CHECKOUT · R$ 7,00')&&!document.querySelector('a[href*="dedicatoria"]')&&!document.querySelector('.fr-incluir')})()`));
  conferir('Início: oferta real com preço cheio e desconto', await a.js(`(()=>{const p=[...document.querySelectorAll('.fr-peca')].find(x=>x.innerText.includes('São Miguel'));return p.querySelector('.fr-desconto').innerText==='23% off'&&p.querySelector('s').innerText.includes('120,00')&&p.querySelector('.fr-preco b').innerText.includes('91,49')})()`));
  conferir('Início: sem regra ativa, não anuncia frete grátis', await a.js(`!/frete gr[áa]tis/i.test(document.body.innerText)`));
  await a.ir('/religioso/pecas?tipo=ofertas'); conferir('Ofertas lista só peças com desconto', await a.js(`document.querySelectorAll('.fr-peca').length===document.querySelectorAll('.fr-desconto').length&&!!document.querySelector('.fr-desconto')`));
  await a.ir('/religioso/festas'); await a.larguras('02-festas'); await a.acesso('Festas');
  await a.ir('/religioso/pecas?festa=padroeira'); await a.larguras('10-colecao'); await a.acesso('Coleção');
}
async function compra() {
  const a = await aba();
  // 149,90 + 18,00
  await a.ir('/produto?id=1'); await a.clicar('20 cm', 'button'); await a.larguras('03-produto'); await a.acesso('Produto');
  await a.clicar('Adicionar à sacola', 'button'); await a.texto('está na sua sacola');
  await a.clicar('Ver minha sacola', 'a'); await a.preencher('#cep-sacola', '01001-000'); await a.clicar('Calcular', 'button');
  conferir('Sem cartão: 149,90 + 18,00 = 167,90', await a.total('R$ 167,90'));
  conferir('Sacola não oferece a dedicatória', await a.js(`!document.querySelector('.fr-incluir')`));
  await a.foto('06-sacola-sem-cartao-desktop');
  await a.clicar('Ir para pagamento', 'button'); await a.texto('Boas-vindas'); await a.larguras('04-login'); await a.acesso('Login');
  await entrar(a, 'marina@example.com', 'teste-local-1'); await a.texto('Finalizar compra');
  await preencherEntrega(a); await a.foto('08-pagamento-dados-desktop'); await a.clicar('Usar estes dados', 'button');
  await a.ate(`!document.querySelector('#e-name')&&!!document.querySelector('.fr-incluir')`);
  conferir('Entrar na conta mantém 167,90', await a.total('R$ 167,90'));
  const marcar = () => a.js(`document.querySelector('.fr-incluir input').click()`), pagar = `[...document.querySelectorAll('.fr-resumo button')].find(b=>b.innerText.startsWith('Gerar Pix'))`;
  conferir('Cartão começa desmarcado, com o preço', await a.js(`document.querySelector('.fr-incluir input').checked===false&&document.querySelector('.fr-incluir').innerText.includes('R$ 7,00')`));
  await marcar(); await a.ate(`!!document.querySelector('#carta-message')`);
  conferir('Dedicatória aberta não cobra e segura o pagamento', await a.total('R$ 167,90') && await a.js(`${pagar}.disabled`));
  await a.clicar('Cancelar', '.fr-editor button');
  conferir('Cancelar o editor não cobra e libera o pagamento', await a.total('R$ 167,90') && await a.ate(`!document.querySelector('.fr-incluir input').checked&&!${pagar}.disabled`));
  await marcar(); await a.preencher('#carta-message', '   '); await a.clicar('Adicionar cartão por R$ 7,00', 'button');
  conferir('Mensagem em branco é recusada', await a.ate(`!!document.querySelector('#ajuda-message.fr-erro')`) && await a.total('R$ 167,90'));
  await a.preencher('#carta-message', 'á'.repeat(141));
  conferir('O 141º caractere é indicado', await a.js(`new Promise(r=>setTimeout(()=>r(document.querySelector('.fr-excesso')?.innerText==='141 / 140' && !!document.querySelector('#ajuda-message.fr-erro')),150))`));
  const cento = 'Mãe, que a bênção de Nossa Senhora Aparecida ilumine o coração da família, a refeição, a oração e cada amanhã. Você é luz, é união e proteção!!';
  await a.preencher('#carta-message', [...cento].slice(0, 140).join('')); await a.preencher('#carta-recipient', 'Dona Conceição Magalhães Lim'); await a.preencher('#carta-signature', 'Com amor, João, Antônia e Conceiçãoo');
  const cabe = `new Promise(r=>setTimeout(()=>{const c=document.querySelector('.fr-atelie .fr-copia'),d=c.firstElementChild,w=c.getBoundingClientRect(),i=d.getBoundingClientRect();r(!document.querySelector('.fr-editor .fr-erro')&&i.height<=w.height+1&&d.scrollWidth<=c.clientWidth+1)},250))`;
  conferir('140 caracteres com acentos cabem no cartão', await a.js(cabe), await a.js(`document.querySelector('.fr-atelie .fr-copia').style.cssText+' '+document.querySelector('.fr-erro')?.innerText`));
  await a.foto('07-dedicatoria-limite-desktop'); await a.tamanho(360, 780); conferir('140 caracteres cabem em 360px', await a.js(cabe)); await a.tamanho(1440, 940);
  await escrever(a, CARTAO); await a.larguras('07-dedicatoria'); await a.acesso('Dedicatória no pagamento');
  await a.js(`(()=>{const b=document.querySelector('.fr-editor button[type=submit]');b.click();b.click()})()`);
  conferir('Com cartão (duplo clique): 174,90', await a.total('R$ 174,90'));
  await a.clicar('Editar dedicatória', 'button'); await a.preencher('#carta-signature', 'Com amor, Marina.'); await a.clicar('Salvar alterações', 'button');
  conferir('Editar não cobra de novo', await a.total('R$ 174,90'));
  await a.ir('/religioso/sacola'); conferir('Recarregar mantém uma cobrança', await a.total('R$ 174,90'));
  await a.larguras('06-sacola'); await a.acesso('Sacola');
  await a.ir('/religioso/dedicatoria'); await a.texto('Finalizar compra'); conferir('Endereço antigo do editor leva ao pagamento', await a.js(`location.pathname==='/religioso/pagamento'`));
  await a.ate(`!!document.querySelector('.fr-incluir input')`); await marcar(); conferir('Remover devolve 167,90', await a.total('R$ 167,90'));
  await marcar(); conferir('O texto removido volta como rascunho', await a.ate(`document.querySelector('#carta-message')?.value===${JSON.stringify(CARTAO.message)}`));
  await a.clicar('Adicionar cartão por R$ 7,00', 'button'); conferir('Incluir de novo soma uma vez: 174,90', await a.total('R$ 174,90'));
  if (await a.js(`!!document.querySelector('#e-name')`)) { await preencherEntrega(a); await a.clicar('Usar estes dados', 'button'); }
  await a.ate(`${pagar}&&!${pagar}.disabled`);
  await a.larguras('08-pagamento'); await a.acesso('Pagamento');
  const envios = async () => { const e = await a.js(`fetch('/homologacao/envios').then(r=>r.json())`); return { ...e, gateway: e.gateway.filter(g => g.payment_method_id === 'pix') }; };
  const antes = (await envios()).gateway.length;
  await a.js(`(()=>{const b=[...document.querySelectorAll('.fr-resumo button')].find(b=>b.innerText.startsWith('Gerar Pix'));b.click();b.click()})()`); await a.texto('Falta só');
  const depois = await envios(), envio = depois.gateway.at(-1);
  conferir('Duplo clique em pagar cria um pagamento', depois.gateway.length === antes + 1, String(depois.gateway.length - antes));
  conferir('Cobrança de teste enviada: 174,90', JSON.stringify(envio).includes('174.9'), JSON.stringify(envio).slice(0, 300));
  const tudo = JSON.stringify(depois);
  conferir('Mensagem fora do provedor e dos logs', !tudo.includes('uma vela juntas') && !tudo.includes('Com amor, Marina'));
  await a.larguras('09-aguardando-pix');
  const pedido = await a.js(`new URL(location).searchParams.get('id')`);
  conferir('Pendente não aparece como confirmado', !(await a.js(`document.body.innerText.includes('PAGAMENTO CONFIRMADO')`)));
  const pagarPix = await a.js(`fetch('/homologacao').then(r=>r.text()).then(t=>{const d=new DOMParser().parseFromString(t,'text/html');return d.querySelector('form').getAttribute('action')})`);
  await a.js(`fetch(${JSON.stringify(pagarPix)},{method:'POST'})`); await a.texto('Vamos preparar');
  await a.larguras('09-confirmado'); await a.acesso('Confirmação');
  conferir('Confirmação soma 174,90 com o cartão', await a.js(`(()=>{document.querySelector('.fr-composicao').open=true;const t=document.querySelector('.fr-composicao').innerText;return t.includes('174,90')&&t.includes('7,00')&&t.includes('149,90')&&t.includes('18,00')})()`));
  conferir('Endereços e métricas sem a mensagem', await a.js(`!location.href.includes('manto') && !JSON.stringify(window.dataLayer||[]).includes('uma vela juntas')`));
  await a.clicar('Acompanhar meu presente', 'a'); await a.texto('Olá,'); await a.larguras('05-conta'); await a.acesso('Conta');
  for (const aba of ['pedidos', 'favoritos', 'celebracoes', 'dedicatorias', 'configuracoes']) { await a.ir(`/religioso/conta?aba=${aba}`); await a.acesso(`Conta, ${aba}`); if (aba === 'pedidos') await a.foto('05-conta-pedidos-desktop'); }
  await a.ir('/religioso/sacola'); await a.texto('Sua sacola está vazia'); await a.larguras('11-sacola-vazia');

  await a.c('Page.navigate', { url: BASE + '/religioso/dedicatoria' }); await a.texto('Vai dar de');
  conferir('Depois da compra o rascunho é apagado e o endereço antigo leva ao início', await a.js(`(()=>{const e=JSON.parse(localStorage.getItem('freo_religioso_cartao')||'{}');return !e.card&&!e.draft?.message})()`));
  await Promise.all([outraConta(pedido), equipe(pedido), historico(a, pedido)]);
}
// Compra sem conta: cartão recusado conserva a sacola e a dedicatória, e a nova tentativa cobra uma vez.
async function visitante() {
  const a = await aba();
  await a.ir('/produto?id=2'); await a.clicar('Adicionar à sacola', 'button'); await a.texto('está na sua sacola');
  await a.ir('/religioso/sacola'); await a.preencher('#cep-sacola', '01001-000'); await a.clicar('Calcular', 'button');
  conferir('Visitante sem cartão: 109,49', await a.total('R$ 109,49'));
  await a.clicar('Ir para pagamento', 'button'); await a.clicar('Continuar sem conta', 'a'); await a.texto('Finalizar compra');
  await a.ate(`!!document.querySelector('#e-name')`); await preencherEntrega(a, 'visitante@example.com'); await a.clicar('Usar estes dados', 'button'); await a.ate(`!document.querySelector('#e-name')&&!!document.querySelector('.fr-incluir')`);
  await a.js(`document.querySelector('.fr-incluir input').click()`); await a.ate(`!!document.querySelector('#carta-message')`); await escrever(a, { ...CARTAO, message: 'Primeira linha\nsegunda linha <b>texto</b>' });
  await a.clicar('Adicionar cartão por R$ 7,00', 'button'); conferir('Visitante com cartão: 116,49', await a.total('R$ 116,49'));
  await a.c('Page.navigate', { url: BASE + '/checkout.html' }); await a.ate(`location.pathname==='/religioso/sacola'`); conferir('Checkout da loja encaminha a dedicatória confirmada', await a.total('R$ 116,49'));
  await a.clicar('Ir para pagamento', 'button'); await a.ate(`location.pathname!=='/religioso/sacola'`); if (await a.js(`location.pathname==='/religioso/entrar'`)) await a.clicar('Continuar sem conta', 'a');
  await a.texto('Finalizar compra'); await a.ate(`!!document.querySelector('.fr-endereco,#e-name')`);
  if (await a.js(`!!document.querySelector('#e-name')`)) { await preencherEntrega(a, 'visitante@example.com'); await a.clicar('Usar estes dados', 'button'); }
  await a.total('R$ 116,49');
  await a.js(`document.querySelectorAll('input[name=forma]')[1].click()`); await a.texto('Cartão simulado'); await a.foto('08-pagamento-cartao-desktop');
  await a.clicar('Recusar pagamento de teste', 'button'); await a.texto('Pagamento não aprovado'); await a.foto('08-pagamento-recusado-desktop');
  conferir('Recusado: sacola e cartão continuam', await a.total('R$ 116,49'));
  await a.clicar('Aprovar pagamento de teste', 'button'); await a.texto('Vamos preparar');
  conferir('Nova tentativa aprovada: 116,49', await a.js(`document.querySelector('.fr-composicao').innerText.includes('116,49')`));
  await a.clicar('Ver cartão', 'button');
  conferir('Texto do cliente aparece como texto, com as linhas', await a.ate(`(()=>{const t=document.querySelector('.fr-ver-carta .fr-texto');return !!t&&t.textContent==='Primeira linha\\nsegunda linha <b>texto</b>'&&!t.querySelector('b')&&getComputedStyle(t).whiteSpace.startsWith('pre-wrap')})()`));
  const recusado = await a.js(`Number(new URL(location).searchParams.get('id'))-0`);
  await a.ir('/religioso/sacola'); await a.texto('Sua sacola está vazia'); conferir('Depois de pago, a sacola esvazia', true);
  return recusado;
}
async function outraConta(pedido) {
  const b = await aba(); await b.ir(`/religioso/entrar?volta=${encodeURIComponent('/religioso/pedido?id=' + pedido)}`); await entrar(b, 'outra@example.com', 'teste-local-2'); await b.texto('Pedido não encontrado');
  conferir('Outra conta não abre o pedido nem a mensagem', !(await b.js(`document.body.innerText.includes('acendo uma por')`)));
  await b.ir('/religioso/conta'); await b.texto('ainda não tem pedidos'); await b.larguras('12-conta-sem-pedidos');
  await b.ir('/produto?id=5'); await b.texto('esgotada'); await b.foto('13-produto-esgotado-desktop');
}
// Equipe: impressão igual à prévia
async function equipe(pedido) {
  const e = await aba(); await e.ir(`/religioso/entrar?volta=${encodeURIComponent('/religioso/impressao?pedido=' + pedido)}`); await entrar(e, 'equipe@example.com', 'teste-local-3'); await e.texto('Imprimir cartão'); await e.pronto(); await e.foto('14-impressao-desktop');
  const medir = `(()=>{const c=document.querySelector('.fr-carta'),w=c.getBoundingClientRect().width;return [...c.querySelectorAll('.fr-copia p')].map(p=>{const r=document.createRange();r.selectNodeContents(p);return [new Set([...r.getClientRects()].map(x=>Math.round(x.top))).size,+(parseFloat(getComputedStyle(p).fontSize)/w).toFixed(4)]})})()`;
  const prev = await e.js(medir);
  await e.c('Emulation.setEmulatedMedia', { media: 'print' }); await new Promise(r => setTimeout(r, 300));
  const imp = await e.js(medir);
  conferir('Impressão com as mesmas linhas e proporções da prévia', JSON.stringify(prev) === JSON.stringify(imp), JSON.stringify([prev, imp]));
  await e.js(`document.querySelectorAll('body > *').forEach(x=>{x.style.visibility=''})`);
  conferir('Só o cartão sai na impressão', await e.js(`[...document.querySelectorAll('body > *')].filter(x=>x.getClientRects().length).every(x=>x.id==='root')`));
  const { data } = await e.c('Page.printToPDF', { preferCSSPageSize: true, printBackground: true });
  const pdf = Buffer.from(data, 'base64'), caixa = pdf.toString('latin1').match(/\/MediaBox\s*\[([^\]]+)\]/)[1].trim().split(/\s+/).map(Number), folhas = (pdf.toString('latin1').match(/\/Type\s*\/Page\b/g) || []).length;
  conferir('PDF de 10 × 15 cm em uma folha', folhas === 1 && Math.abs(caixa[2] - 283.46) < 1.5 && Math.abs(caixa[3] - 425.2) < 1.5, JSON.stringify([folhas, caixa]));
  await writeFile(path.join(PASTA, '../cartao-de-teste-10x15.pdf'), pdf);
  await e.c('Emulation.setEmulatedMedia', { media: '' });
  const painel = await aba(); await painel.ir('/religioso/entrar'); await entrar(painel, 'equipe@example.com', 'teste-local-3'); await painel.ate(`location.pathname==='/religioso/conta'`);
  await painel.c('Page.navigate', { url: BASE + '/admin/pedidos.html' });
  conferir('Painel: a lista mostra o pedido com atalho para imprimir', await painel.ate(`[...document.querySelectorAll('#orders-table-body a')].some(x=>x.innerText.trim()==='Imprimir cartão'&&x.getAttribute('href')==='/religioso/impressao?pedido=${pedido}')`));
  await painel.c('Page.captureScreenshot', { format: 'jpeg', quality: 86 }).then(r => writeFile(path.join(PASTA, '15-painel-lista-desktop.jpg'), Buffer.from(r.data, 'base64')));
  await e.clicar('Marcar como impresso', 'button'); await e.texto('Impressão registrada'); await e.clicar('Conferir na embalagem', 'button'); await e.texto('Cartão conferido na embalagem');
  conferir('Impresso e conferido registrados', true);
  await e.c('Page.navigate', { url: BASE + '/admin/pedidos.html' }); await e.ate(`typeof openOrderModal==='function' && document.body.innerText.includes('Marina')`); await e.js(`openOrderModal(${JSON.stringify(pedido)})`).catch(() => {});
  await e.ate(`document.querySelectorAll('[data-dedication]').length===2`);
  conferir('Painel: cartão discriminado, texto e conferência', await e.js(`(()=>{const t=[...document.querySelectorAll('[data-dedication]')].map(x=>x.innerText).join(' ');return t.includes('7,00')&&t.includes('acendo uma por')&&t.includes('Impresso em')&&document.getElementById('modal-subtotal').innerText.includes('149,90')})()`));
  await new Promise(r => setTimeout(r, 400)); await e.c('Page.captureScreenshot', { format: 'jpeg', quality: 86 }).then(r => writeFile(path.join(PASTA, '15-painel-desktop.jpg'), Buffer.from(r.data, 'base64')));
}
async function historico(a, pedido) {
  await a.c('Page.navigate', { url: BASE + '/meus-pedidos.html' }); await a.ate(`typeof openModal==='function' && document.body.innerText.includes('174,90')`); await a.js(`openModal(${JSON.stringify(pedido)})`); await a.ate(`document.querySelectorAll('[data-dedication]').length===1`);
  conferir('Histórico da loja discrimina o cartão', await a.js(`document.querySelector('[data-dedication]').innerText.includes('7,00') && document.getElementById('modal-subtotal').innerText.includes('149,90')`));
}

try {
  for (const r of await Promise.allSettled([vitrine(), compra(), visitante()])) if (r.status === 'rejected') { console.error(r.reason.message); falhas.push('interrompido'); }
} finally { ws.close(); servidor.removeAllListeners('exit'); servidor.kill(); chrome.kill(); await new Promise(r => chrome.on('exit', r)); await rm(perfil, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }).catch(() => {}); }
console.log(`\n${feitas} conferências, ${falhas.length} falhas.`);
if (avisos.size) console.log('Mensagens do navegador:\n' + [...avisos].join('\n'));
process.exit(falhas.length ? 1 : 0);
