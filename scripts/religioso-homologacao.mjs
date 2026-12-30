// Homologação local da linha religiosa: node scripts/religioso-homologacao.mjs
// Abre a loja com o banco em memória (migrações e funções reais do repositório) e com
// Mercado Pago, n8n, transportadora e CEP simulados. Não acessa produção e não cobra:
// os endereços externos são trocados e a CSP impede qualquer outra conexão.
import { createServer as http } from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer as vite } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { criarBackend, popularCatalogo, FRETES } from '../tests/support/freo-backend.mjs';
import { religiousDevMiddleware } from '../seo/server.mjs';

const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const porta = Number(process.env.PORT) || 4180;
const origem = `http://localhost:${porta}`;
// Contas que existem só na memória deste processo.
export const CONTAS = [
  { email: 'marina@example.com', senha: 'teste-local-1', nome: 'Marina Oliveira' },
  { email: 'outra@example.com', senha: 'teste-local-2', nome: 'Outra Pessoa' },
  { email: 'equipe@example.com', senha: 'teste-local-3', nome: 'Equipe Freo', admin: true },
];
const TROCAS = [
  ['https://rrmxqpvxrpcqqxsgccqw.supabase.co', origem], ['https://n8nwebhook.solviaoficial.com', origem], ['https://viacep.com.br', origem],
  ['https://sdk.mercadopago.com/js/v2', '/homologacao/mercadopago.js'], ['https://www.mercadopago.com/v2/security.js', '/homologacao/vazio.js'],
  ['https://freofigures.com.br/auth/callback.html', `${origem}/auth/callback.html`],
];
const trocar = texto => TROCAS.reduce((t, [de, para]) => t.replaceAll(de, para), texto);
const CSP = `default-src 'self'; script-src 'self' 'unsafe-inline' 'unsafe-eval' https://cdn.jsdelivr.net https://cdn.tailwindcss.com; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com data:; img-src 'self' data: blob:${process.env.CATALOGO ? ' https:' : ''}; connect-src 'self' ws://localhost:*; frame-src 'self'`;

const b = await criarBackend();
await popularCatalogo(b);
// CATALOGO=arquivo.json acrescenta peças reais (dados públicos) e o frete grátis nacional, só para avaliar o visual.
if (process.env.CATALOGO) {
  for (const { id, title, description, price, promotional_price, stock, images, variants, category, preparation_days } of JSON.parse(await readFile(process.env.CATALOGO, 'utf8'))) {
    const { error } = await b.consultar(b.servico, { table: 'products', method: 'insert', body: { id: 1000 + Number(id), title, description, price, promotional_price, stock, images, variants, category, preparation_days: preparation_days || 1 } });
    if (error) throw error;
  }
  await b.sql("delete from public.products where id < 1000");
  await b.sql("insert into public.shipping_promotions(min_order_value_free) values (1)");
}
for (const c of CONTAS) await b.criarUsuario(c);
const qr = (await readFile(path.join(raiz, 'tests/support/pix-de-teste.png'))).toString('base64');

const parte = o => Buffer.from(JSON.stringify(o)).toString('base64url');
const usuarioJson = u => ({ id: u.id, aud: 'authenticated', role: 'authenticated', email: u.email || '', is_anonymous: !!u.is_anonymous, user_metadata: u.metadata, app_metadata: {}, identities: [], created_at: '2026-01-01T00:00:00Z' });
function sessao(u) {
  const chave = b.abrirSessao(u), expira = Math.floor(Date.now() / 1000) + 86400;
  return { access_token: `${parte({ alg: 'HS256', typ: 'JWT' })}.${parte({ sub: u.id, exp: expira, role: 'authenticated', is_anonymous: !!u.is_anonymous, k: chave })}.local`, token_type: 'bearer', expires_in: 86400, expires_at: expira, refresh_token: chave, user: usuarioJson(u) };
}
const chaveDe = req => { try { return JSON.parse(Buffer.from(String(req.headers.authorization || '').split('.')[1], 'base64url')).k; } catch { return null; } };

async function auth(req, rota, corpo, busca) {
  const erro = (msg, status = 400) => [status, { code: status, error_code: 'erro', msg }];
  const u = b.sessaoDoToken(chaveDe(req));
  if (rota === 'signup') {
    if (!corpo.email) return [200, sessao(await b.criarUsuario({ anonimo: true }))];
    try { const novo = await b.criarUsuario({ email: corpo.email, senha: corpo.password, nome: corpo.data?.full_name }); novo.metadata = corpo.data || {}; return [200, sessao(novo)]; } catch (e) { return erro(e.message, 422); }
  }
  if (rota === 'token' && busca.get('grant_type') === 'password') { const x = [...b.usuarios.values()].find(v => v.email === corpo.email && v.senha === corpo.password); return x ? [200, sessao(x)] : erro('Invalid login credentials'); }
  if (rota === 'token') { const x = b.sessaoDoToken(corpo.refresh_token); return x ? [200, sessao(x)] : erro('Invalid Refresh Token'); }
  if (rota === 'user') { if (!u) return erro('Sessão ausente', 401); if (req.method === 'PUT') { if (corpo.data) u.metadata = { ...u.metadata, ...corpo.data }; if (corpo.password) u.senha = corpo.password; } return [200, usuarioJson(u)]; }
  return [200, {}];
}
function operacao(req, tabela, corpo, busca) {
  const prefer = String(req.headers.prefer || ''), op = { table: tabela, filters: [], columns: busca.get('select') || '*' };
  op.method = { GET: 'select', HEAD: 'select', POST: 'insert', PATCH: 'update', DELETE: 'delete' }[req.method];
  op.body = corpo; op.upsert = prefer.includes('merge-duplicates'); op.returning = prefer.includes('return=representation'); op.single = String(req.headers.accept).includes('pgrst.object');
  for (const [k, v] of busca) {
    if (['select', 'columns', 'on_conflict'].includes(k)) continue;
    if (k === 'limit' || k === 'offset') op[k] = v;
    else if (k === 'order') op.order = v.split(',').map(x => [x.split('.')[0], !x.includes('.desc')]);
    else { const [, o, r] = v.match(/^(\w+)\.([\s\S]*)$/) || []; op.filters.push([k, o, o === 'in' ? [...r.slice(1, -1).matchAll(/"((?:[^"\\]|\\.)*)"|([^,]+)/g)].map(m => m[1] ?? m[2]) : r]); }
  }
  return op;
}
const BRICK = `window.MercadoPago=function(){return{createCardToken:async()=>({id:'teste-aprovado'}),bricks:()=>({create:async(_t,id,s)=>{const c=document.getElementById(id);c.innerHTML='<p>Cartão simulado da homologação: R$ '+s.initialization.amount.toFixed(2).replace('.',',')+'</p>';for(const [t,k] of [['Aprovar pagamento de teste','teste-aprovado'],['Recusar pagamento de teste','teste-recusado']]){const b=document.createElement('button');b.type='button';b.className='fr-link';b.style.marginRight='20px';b.textContent=t;b.onclick=()=>s.callbacks.onSubmit({formData:{token:k,payment_method_id:'visa',installments:1,transaction_amount:s.initialization.amount}}).catch(()=>{});c.append(b)}s.callbacks.onReady();return{unmount(){c.innerHTML=''}}}})}};`;
const html = t => String(t ?? '').replace(/[&<>"]/g, c => `&#${c.charCodeAt(0)};`);
async function painel() {
  const { rows } = await b.sql('select o.id,o.status,o.total::float,o.freo_verified_paid_amount::float pago,o.payment_id,c.unit_price_cents cartao from public.orders o left join public.order_dedication_cards c on c.order_id=o.id order by o.id desc');
  return `<!doctype html><html lang="pt-BR"><meta charset="utf-8"><title>Homologação local</title><body style="font:16px/1.6 sans-serif;max-width:900px;margin:40px auto;padding:0 20px"><h1>Homologação local</h1><p>Banco em memória. Nenhum pagamento é real.</p><p><a href="/?categoria=religioso">Linha religiosa</a> · <a href="/admin/pedidos.html">Painel de pedidos</a></p><h2>Contas de teste</h2><ul>${CONTAS.map(c => `<li>${c.email} / ${c.senha}${c.admin ? ' (equipe)' : ''}</li>`).join('')}</ul><h2>Pedidos</h2><table cellpadding="8" border="1" style="border-collapse:collapse"><tr><th>Pedido<th>Situação<th>Total<th>Cartão<th>Pago e conferido<th></tr>${rows.map(r => `<tr><td>${r.id}<td>${html(r.status)}<td>${r.total.toFixed(2)}<td>${r.cartao ? (r.cartao / 100).toFixed(2) : 'não'}<td>${r.pago ?? 'não'}<td>${r.payment_id && r.status === 'pendente' ? `<form method="post" action="/homologacao/pagar?id=${html(r.payment_id)}"><button>Confirmar Pix de teste</button></form>` : ''}</tr>`).join('')}</table></body></html>`;
}

const servidor = http();
const app = await vite({ root: raiz, configFile: false, appType: 'mpa', cacheDir: 'node_modules/.vite-homologacao', resolve: { alias: { '@': raiz } }, define: { 'process.env.GEMINI_API_KEY': '""' },
  server: { middlewareMode: true, hmr: { server: servidor }, watch: { ignored: ['**/dist/**'] } },
  plugins: [react(), tailwindcss(), { name: 'homologacao', enforce: 'pre', transform: (codigo, id) => id.includes('/src/') ? trocar(codigo) : null, transformIndexHtml: { order: 'pre', handler: trocar } }] });
const pagina = religiousDevMiddleware(async () => (await b.sql('select * from public.products where is_active')).rows);

servidor.on('request', async (req, res) => {
  const url = new URL(req.url, origem);
  const json = (status, dados) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(status === 204 ? undefined : JSON.stringify(dados)); };
  res.setHeader('Content-Security-Policy', CSP);
  try {
    const partes = []; if (!['GET', 'HEAD'].includes(req.method)) for await (const p of req) partes.push(p);
    const cru = Buffer.concat(partes).toString(), corpo = cru && /json/.test(req.headers['content-type'] || '') ? JSON.parse(cru) : {};
    const eu = b.sessaoDoToken(chaveDe(req)) || b.visitante;
    let m;
    if ((m = url.pathname.match(/^\/auth\/v1\/(\w+)$/))) return json(...await auth(req, m[1], corpo, url.searchParams));
    if ((m = url.pathname.match(/^\/rest\/v1\/rpc\/(\w+)$/))) { const r = await b.rpc(eu, m[1], corpo); return r.error ? json(400, { message: r.error.message, code: r.error.code }) : json(200, r.data); }
    if ((m = url.pathname.match(/^\/rest\/v1\/(\w+)$/))) { const r = await b.consultar(eu, operacao(req, m[1], corpo, url.searchParams)); return r.error ? json(r.error.code === 'PGRST116' ? 406 : r.error.code === '42501' ? 403 : 400, { message: r.error.message, code: r.error.code }) : json(r.data === null ? 204 : 200, r.data); }
    if ((m = url.pathname.match(/^\/functions\/v1\/([\w-]+)$/))) { if (!['freo-checkout', 'freo-payment-sync'].includes(m[1])) return json(200, {}); const r = await b.invocar(m[1], corpo, chaveDe(req)); return json(r.status, r.body); }
    if (url.pathname === '/webhook/calcular-frete') return json(200, FRETES);
    if (url.pathname === '/webhook/criar-pagamento') return json(200, b.criarPagamento({ ...corpo, qr_teste: qr }));
    if ((m = url.pathname.match(/^\/ws\/(\d{8})\/json\/$/))) return json(200, m[1] === '99999999' ? { erro: true } : { logradouro: 'Rua das Flores', bairro: 'Centro', localidade: 'São Paulo', uf: 'SP' });
    if (url.pathname === '/homologacao/mercadopago.js') { res.setHeader('Content-Type', 'text/javascript'); return res.end(BRICK); }
    if (url.pathname === '/homologacao/vazio.js') { res.setHeader('Content-Type', 'text/javascript'); return res.end(''); }
    if (url.pathname === '/homologacao/envios') return json(200, { gateway: b.enviosAoGateway.map(e => ({ ...e, qr_teste: undefined })), logs: b.logs });
    if (url.pathname === '/homologacao/pagar' && req.method === 'POST') { await b.avisoDePagamento(url.searchParams.get('id')); res.writeHead(303, { Location: '/homologacao' }); return res.end(); }
    if (url.pathname === '/homologacao') { res.setHeader('Content-Type', 'text/html; charset=utf-8'); return res.end(await painel()); }
    await pagina(req, res, () => {});
    // As páginas antigas ficam em public/ e não passam pelo Vite: a troca de endereços é feita aqui.
    const arquivo = path.resolve(raiz, 'public', `.${decodeURIComponent(new URL(req.url, origem).pathname)}`);
    if (arquivo.startsWith(path.join(raiz, 'public') + path.sep) && (/\.(html|js)$/.test(arquivo) || path.basename(arquivo) === 'produto')) {
      const texto = await readFile(arquivo, 'utf8').catch(() => null);
      if (texto !== null) { res.setHeader('Content-Type', arquivo.endsWith('.js') ? 'text/javascript; charset=utf-8' : 'text/html; charset=utf-8'); return res.end(trocar(texto)); }
    }
    app.middlewares(req, res, () => { res.statusCode = 404; res.end('Não encontrado'); });
  } catch (e) { console.error(e); if (!res.headersSent) json(500, { message: e.message }); }
});
servidor.listen(porta, 'localhost', () => console.log(`Homologação em ${origem}/homologacao`));
