// Ligação da linha religiosa com os serviços que a loja já usa. As regras de sacola,
// frete, cupom e pagamento seguem public/checkout.html e public/produto-apple.js.
import { aplicarPromocaoFrete, digitos, fraseFreteGratis, normalizarFretes, precoUnitario, textoVariacao } from './logic.mjs';

const janela = window as any;
export const db = janela.supabaseClient;
const N8N = 'https://n8nwebhook.solviaoficial.com/webhook';
const MP_PUBLIC_KEY = 'APP_USR-7eb3299c-7dd3-4e5e-aaf0-c2ca09b1f5ad';

export type Usuario = { id: string; email?: string | null; is_anonymous?: boolean; user_metadata?: any };
export type Cartao = { recipient: string; message: string; signature: string };
export type Frete = { company: string; service_id: string; service_name: string; service_code: string | null; days: string; price: number };
export type Endereco = { id?: number | string; zip_code: string; street: string; number: string; complement?: string; neighborhood?: string; city: string; state: string; is_main?: boolean };
export type Perfil = { name: string; email: string; phone: string; cpf: string };
export type ItemSacola = { id: any; product_id: string; product_name: string; quantity: number; price: number; image_url: string | null; variant: string | null; category?: string; stock: number; disponivel: boolean; preparo: number };

export const convidado = (u: Usuario | null) => !!u && (u.is_anonymous === true || u.user_metadata?.is_anonymous === true);
const ok = (r: any, mensagem: string) => { if (r.error) throw new Error(mensagem); return r.data; };

export function guardar(chave: string, valor: unknown) { try { localStorage.setItem(chave, JSON.stringify(valor)); } catch { /* sem armazenamento */ } }
export function recuperar<T>(chave: string): T | null { try { return JSON.parse(localStorage.getItem(chave) || 'null'); } catch { return null; } }

// ── Catálogo ──────────────────────────────────────────────────────────────

export const imagens = (p: any): string[] => (Array.isArray(p?.images) ? p.images : []).map((i: any) => typeof i === 'string' ? i : i?.url).filter((u: any) => /^(https?:\/\/|\/)/.test(u || ''));

let catalogo: Promise<any[]> | null = null;
export function carregarCatalogo(): Promise<any[]> {
  catalogo ||= (async () => {
    const r = await db.from('products').select('*').eq('category', 'religioso').eq('is_active', true).eq('b2b_category', 'loja').order('created_at', { ascending: false });
    return ok(r, 'Não foi possível carregar as peças.').filter((p: any) => !p.is_kit);
  })().catch(e => { catalogo = null; throw e; });
  return catalogo;
}
export async function carregarProduto(id: string) {
  const r = await db.from('products').select('*').eq('id', id).eq('is_active', true).eq('b2b_category', 'loja').maybeSingle();
  return ok(r, 'Não foi possível carregar esta peça.');
}
export async function carregarAvaliacoes(id: string) {
  const r = await db.from('product_reviews').select('id,reviewer_name,rating,comment,created_at').eq('product_id', String(id)).eq('is_artificial', false).order('created_at', { ascending: false });
  return r.error ? [] : r.data;
}

// ── Sessão ────────────────────────────────────────────────────────────────

export async function garantirSessao(): Promise<Usuario> {
  const atual = await db.auth.getSession();
  if (atual.data?.session) return atual.data.session.user;
  const novo = await db.auth.signInAnonymously();
  if (novo.error || !novo.data?.session) throw new Error('Não foi possível iniciar sua sacola. Tente novamente.');
  try { localStorage.setItem('freo_anon_user_id', novo.data.session.user.id); } catch { /* sem armazenamento */ }
  return novo.data.session.user;
}
const SACOLA_ANONIMA = 'freo_religioso_sacola';
/** As regras do banco só deixam cada conta ver a própria sacola; por isso ela é copiada antes do login. */
export async function guardarSacolaAnonima() {
  const { data } = await db.auth.getSession();
  const usuario = data?.session?.user;
  if (!convidado(usuario)) return;
  const r = await db.from('cart_items').select('product_id,product_name,quantity,price,image_url,variant').eq('user_id', usuario.id);
  if (!r.error && r.data.length) guardar(SACOLA_ANONIMA, { dono: usuario.id, itens: r.data });
}
export async function recuperarSacolaAnonima(usuario: Usuario) {
  const guardada = recuperar<{ dono: string; itens: any[] }>(SACOLA_ANONIMA);
  if (!guardada || convidado(usuario) || guardada.dono === usuario.id) return;
  const atuais = await db.from('cart_items').select('id,product_id,quantity,variant').eq('user_id', usuario.id);
  if (atuais.error) return;
  localStorage.removeItem(SACOLA_ANONIMA);
  for (const item of guardada.itens) {
    const igual = atuais.data.find((a: any) => String(a.product_id) === String(item.product_id) && (a.variant || null) === (item.variant || null));
    // A maior quantidade vale: refazer o login não multiplica as peças.
    const quantity = Math.max(Number(item.quantity) || 1, Number(igual?.quantity) || 0);
    const linha = { ...item, user_id: usuario.id, quantity, total_price: Math.round(Number(item.price) * quantity * 100) / 100 };
    const r = igual ? await db.from('cart_items').update(linha).eq('id', igual.id).eq('user_id', usuario.id) : await db.from('cart_items').insert(linha);
    if (r.error) guardar(SACOLA_ANONIMA, guardada);
  }
  localStorage.removeItem('freo_anon_user_id');
}

// ── Sacola ────────────────────────────────────────────────────────────────

/** Lê a sacola e confere preço e disponibilidade no catálogo atual. */
export async function carregarSacola(usuario: Usuario): Promise<{ itens: ItemSacola[]; precoMudou: boolean }> {
  const linhas = ok(await db.from('cart_items').select('*').eq('user_id', usuario.id), 'Não foi possível abrir sua sacola.');
  if (!linhas.length) return { itens: [], precoMudou: false };
  const ids = [...new Set(linhas.map((l: any) => String(l.product_id)))];
  const produtos = ok(await db.from('products').select('*').in('id', ids), 'Não foi possível conferir as peças da sacola.');
  let precoMudou = false;
  const itens: ItemSacola[] = [];
  for (const l of [...linhas].sort((a: any, b: any) => String(a.created_at).localeCompare(String(b.created_at)))) {
    const p = produtos.find((x: any) => String(x.id) === String(l.product_id));
    const grupos = Array.isArray(p?.variants) ? p.variants : [];
    const escolhas = grupos.map((g: any) => String(l.variant || '').split(' | ').find(v => v.startsWith(`${g.name}: `))?.slice(String(g.name).length + 2));
    const quantity = Number(l.quantity) || 1;
    let price = Number(l.price);
    const conhecida = p && !p.is_kit && (!grupos.length || textoVariacao(p, escolhas) === l.variant);
    if (conhecida) {
      const atual = precoUnitario(p, escolhas);
      if (Math.abs(atual - price) > .009) {
        price = atual; precoMudou = true;
        await db.from('cart_items').update({ price, total_price: Math.round(price * quantity * 100) / 100 }).eq('id', l.id).eq('user_id', usuario.id);
      }
    }
    itens.push({ id: l.id, product_id: String(l.product_id), product_name: l.product_name, quantity, price, image_url: l.image_url, variant: l.variant || null,
      category: p?.category, stock: Number(p?.stock) || 0, disponivel: !!p && p.is_active !== false && Number(p.stock) >= quantity, preparo: Number(p?.preparation_days) || 1 });
  }
  return { itens, precoMudou };
}
export async function adicionarPeca(produto: any, escolhas: string[], qtd: number) {
  const atual = await carregarProduto(produto.id);
  if (!atual) throw new Error('Esta peça saiu do catálogo.');
  const variant = textoVariacao(atual, escolhas);
  const grupos = Array.isArray(atual.variants) ? atual.variants : [];
  if (JSON.stringify(grupos) !== JSON.stringify(produto.variants || [])) throw new Error('As opções desta peça mudaram. Recarregue a página e escolha de novo.');
  const price = precoUnitario(atual, escolhas);
  if (Math.abs(price - precoUnitario(produto, escolhas)) > .009) throw new Error('O preço foi atualizado. Recarregue a página para conferir o novo valor.');
  const estoque = Number(atual.stock) || 0;
  const usuario = await garantirSessao();
  const linhas = ok(await db.from('cart_items').select('id,quantity,variant').eq('user_id', usuario.id).eq('product_id', String(atual.id)), 'Não foi possível consultar sua sacola. Tente novamente.');
  const naSacola = linhas.reduce((s: number, l: any) => s + (Number(l.quantity) || 0), 0);
  if (naSacola + qtd > estoque) throw new Error(!estoque ? 'Esta peça acabou de esgotar.' : naSacola ? `Você já tem ${naSacola} desta peça na sacola e o estoque é de ${estoque}.` : `Temos ${estoque} desta peça em estoque.`);
  const igual = linhas.find((l: any) => (l.variant || null) === variant);
  const quantity = qtd + (Number(igual?.quantity) || 0);
  const linha = { user_id: usuario.id, product_id: String(atual.id), product_name: atual.title, quantity, price, total_price: Math.round(price * quantity * 100) / 100, image_url: imagens(atual)[0] || null, variant };
  ok(igual ? await db.from('cart_items').update(linha).eq('id', igual.id).eq('user_id', usuario.id) : await db.from('cart_items').insert(linha), 'Não conseguimos salvar sua peça. Tente novamente.');
  evento('add_to_cart', { currency: 'BRL', value: price * qtd, items: [{ item_id: String(atual.id), item_name: atual.title, price, quantity: qtd, item_category: atual.category }] });
}
export async function mudarQuantidade(usuario: Usuario, item: ItemSacola, quantity: number) {
  const alvo = quantity < 1 ? db.from('cart_items').delete() : db.from('cart_items').update({ quantity, total_price: Math.round(item.price * quantity * 100) / 100 });
  ok(await alvo.eq('id', item.id).eq('user_id', usuario.id), 'Não foi possível atualizar a sacola.');
}

// ── Entrega ───────────────────────────────────────────────────────────────

export async function buscarCep(cep: string): Promise<Partial<Endereco> | null> {
  const n = digitos(cep);
  if (n.length !== 8) return null;
  const fontes: [string, (d: any) => Partial<Endereco> | null][] = [
    [`https://viacep.com.br/ws/${n}/json/`, d => d.erro ? null : { street: d.logradouro, neighborhood: d.bairro, city: d.localidade, state: d.uf }],
    [`https://cdn.apicep.com/file/apicep/${n.slice(0, 5)}-${n.slice(5)}.json`, d => d.ok ? { street: d.address, neighborhood: d.district, city: d.city, state: d.state } : null],
    [`https://brasilapi.com.br/api/cep/v1/${n}`, d => ({ street: d.street, neighborhood: d.neighborhood, city: d.city, state: d.state })],
  ];
  for (const [url, ler] of fontes) {
    try {
      const r = await fetch(url);
      const achado = r.ok ? ler(await r.json()) : null;
      if (achado?.city && achado.state) return { ...achado, zip_code: `${n.slice(0, 5)}-${n.slice(5)}` };
    } catch { /* tenta a próxima fonte */ }
  }
  return null;
}
let regrasFrete: any[] | null = null;
async function lerRegrasFrete(): Promise<any[]> {
  if (!regrasFrete) regrasFrete = (await db.from('shipping_promotions').select('*').eq('is_active', true)).data;
  return regrasFrete || [];
}
export const carregarFreteGratis = async (): Promise<string> => fraseFreteGratis(await lerRegrasFrete());
export async function calcularFretes(cep: string, uf: string, itens: ItemSacola[]): Promise<Frete[]> {
  const qtd = itens.reduce((s, i) => s + i.quantity, 0);
  const subtotal = Math.round(itens.reduce((s, i) => s + i.price * i.quantity, 0) * 100);
  const r = await fetch(`${N8N}/calcular-frete`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({
    cep_origem: '09691000', cep_destino: digitos(cep),
    produtos: [{ altura: 8, largura: 15, comprimento: 20, peso: Math.max(.1, .5 * qtd), quantidade: qtd, valor_declarado: subtotal / 100 }],
  }) });
  if (!r.ok) throw new Error('Não foi possível calcular a entrega agora.');
  const opcoes = normalizarFretes(await r.json());
  if (!opcoes.length) throw new Error('Não encontramos entrega para este CEP.');
  return aplicarPromocaoFrete(opcoes, subtotal, uf, await lerRegrasFrete()).sort((a: Frete, b: Frete) => a.price - b.price);
}

// ── Conta ─────────────────────────────────────────────────────────────────

export async function carregarPerfil(u: Usuario): Promise<Perfil> {
  const r = await db.from('profiles').select('id,name,email,phone,cpf').eq('id', u.id).maybeSingle();
  const m = u.user_metadata || {}, p = r.data || {};
  return { name: p.name || m.full_name || m.name || '', email: p.email || u.email || m.guest_email || '', phone: digitos(p.phone || m.phone), cpf: digitos(p.cpf) };
}
export async function salvarPerfil(u: Usuario, p: Perfil) {
  const anonimo = convidado(u);
  const meta = { ...(u.user_metadata || {}), full_name: p.name, name: p.name, phone: p.phone, ...(anonimo ? { guest_email: p.email } : {}) };
  ok(await db.auth.updateUser({ data: meta }), 'Não foi possível salvar seus dados.');
  ok(await db.from('profiles').upsert({ id: u.id, email: anonimo ? p.email : u.email, name: p.name, phone: p.phone, cpf: p.cpf }), 'Não foi possível salvar seus dados.');
  if (anonimo) sessionStorage.setItem('freo_guest_data', JSON.stringify(p));
}
export async function carregarEnderecos(u: Usuario): Promise<Endereco[]> {
  const r = await db.from('addresses').select('*').eq('user_id', u.id);
  return (r.data || []).sort((a: any, b: any) => Number(!!b.is_main) - Number(!!a.is_main));
}
export async function salvarEndereco(u: Usuario, e: Endereco, principal: boolean) {
  const { zip_code, street, number, complement = '', neighborhood = '', city, state } = e;
  await db.from('addresses').insert({ zip_code, street, number, complement, neighborhood, city, state, user_id: u.id, is_main: principal });
}
export async function carregarPedidos(u: Usuario) {
  const r = ok(await db.from('orders').select('*').eq('user_id', u.id).order('created_at', { ascending: false }), 'Não foi possível carregar seus pedidos.');
  // Tentativas abandonadas antes do pagamento não são pedidos para quem comprou.
  const lista = r.filter((p: any) => !p.is_b2b && !p.is_digital && (p.payment_id || String(p.status).toLowerCase() !== 'pendente'));
  return [...await Promise.all(lista.slice(0, 5).map(conferirRecusa)), ...lista.slice(5)];
}
/** A loja mantém "pendente" após uma recusa no cartão. O servidor consulta o provedor e informa. */
async function conferirRecusa(p: any) {
  if (String(p.status).toLowerCase() !== 'pendente' || !p.payment_id || p.pix_qr_code) return p;
  const r = await db.functions.invoke('freo-payment-sync', { body: { order_id: p.id } }).catch(() => null);
  return r?.data?.rejected ? { ...p, status: 'recusado' } : p;
}
export async function carregarCartoes(ids: any[]) {
  if (!ids.length) return [];
  const r = await db.from('order_dedication_cards').select('*').in('order_id', ids);
  return r.error ? [] : r.data;
}
export async function carregarPedido(id: string) {
  if (!/^\d+$/.test(id)) return null;
  const r = await db.from('orders').select('*').eq('id', id).maybeSingle();
  const pedido = ok(r, 'Não foi possível carregar o pedido.');
  return pedido && { ...await conferirRecusa(pedido), cartao: (await carregarCartoes([pedido.id]))[0] || null };
}
export async function saldoCreditos(u: Usuario) {
  if (convidado(u)) return 0;
  const r = await db.from('freo_wallets').select('balance').eq('user_id', u.id).maybeSingle();
  return Number(r.data?.balance) || 0;
}
export async function cartoesSalvos(u: Usuario) {
  if (convidado(u)) return [];
  const r = await db.from('user_cards').select('*').eq('user_id', u.id).order('created_at', { ascending: false });
  return (r.data || []).filter((c: any) => c.mp_card_id && c.mp_customer_id);
}
export async function validarCupom(codigo: string) {
  const r = await db.from('coupons').select('*').eq('code', codigo.trim().toUpperCase()).eq('is_active', true).maybeSingle();
  const c = r.data;
  if (r.error || !c) throw new Error('Cupom inválido ou expirado.');
  if (c.used_count >= c.max_uses) throw new Error('Este cupom já atingiu o limite de usos.');
  if (c.expires_at && new Date(c.expires_at) < new Date()) throw new Error('Este cupom expirou.');
  const cupom = { code: c.code, type: c.type, discount_value: c.discount_value, max_discount_value: c.max_discount_value, description: c.description, theme: c.theme, id: c.id, used_count: c.used_count, max_uses: c.max_uses };
  guardar('freo_active_coupon', cupom);
  return cupom;
}

// ── Pagamento ─────────────────────────────────────────────────────────────

let sdk: Promise<any> | null = null;
export function mercadoPago(): Promise<any> {
  sdk ||= new Promise((resolve, reject) => {
    const seguranca = document.createElement('script');
    seguranca.src = 'https://www.mercadopago.com/v2/security.js';
    seguranca.setAttribute('view', 'checkout');
    document.head.appendChild(seguranca);
    const s = document.createElement('script');
    s.src = 'https://sdk.mercadopago.com/js/v2';
    s.onload = () => resolve(new janela.MercadoPago(MP_PUBLIC_KEY, { locale: 'pt-BR' }));
    s.onerror = () => { sdk = null; reject(new Error('Não foi possível abrir o pagamento com cartão. Tente novamente ou use o Pix.')); };
    document.head.appendChild(s);
  });
  return sdk;
}
export type Compra = { usuario: Usuario; perfil: Perfil; endereco: Endereco; itens: ItemSacola[]; frete: Frete; cartao: Cartao | null; cupom: any; creditos: number; base: number; total: number };
export class ErroDepoisDoEnvio extends Error { constructor(public pedido: any) { super('Não recebemos a resposta do pagamento. Antes de tentar de novo, confira a situação do pedido.'); } }

const itensPedido = (itens: ItemSacola[]) => itens.map(i => ({ product_id: i.product_id, product_name: i.product_name, quantity: i.quantity, price: i.price, image_url: i.image_url, variant: i.variant, generation_id: null, custom_product: false }));
let rascunho: { chave: string; id: any } | null = null;

/**
 * Cria o pedido e pede ao servidor o valor final. O navegador grava só peças, desconto
 * e frete; a função freo-checkout confere tudo e acrescenta o cartão com dedicatória.
 */
async function prepararPedido(c: Compra) {
  const { usuario, perfil, endereco: e, frete } = c;
  const { zip_code, street, number, complement = '', neighborhood = '', city, state } = e;
  const pedido = {
    user_id: usuario.id, status: 'pendente', total: c.base / 100, items: itensPedido(c.itens),
    frete_valor: frete.price, frete_nome: `${frete.company} - ${frete.service_name}`, frete_prazo: frete.days, frete_company: frete.company,
    frete_service_id: frete.service_id, frete_service_name: frete.service_name, frete_service_code: frete.service_code,
    shipping_address: JSON.stringify({ zip_code, street, number, complement, neighborhood, city, state }),
    customer_name: perfil.name, customer_email: perfil.email, customer_phone: perfil.phone, customer_cpf: perfil.cpf,
  };
  // Se a conferência falhar e a pessoa tentar de novo sem mudar nada, o mesmo pedido é usado.
  const chave = JSON.stringify([pedido, !!c.cartao, c.cupom?.code, c.creditos]);
  if (rascunho?.chave !== chave) {
    const r = await db.from('orders').insert(pedido).select('id').single();
    rascunho = { chave, id: ok(r, 'Não foi possível criar o pedido. Tente novamente.').id };
  }
  const id = rascunho.id;
  const r = await db.functions.invoke('freo-checkout', { body: {
    order_id: id, credits: c.creditos, coupon_code: c.cupom?.code || null,
    affiliate_visitor_token: janela.FreoAffiliate?.getToken?.() || null, ...(c.cartao ? { dedication: c.cartao } : {}),
  } });
  let motivo = r.data?.error;
  if (r.error && !motivo) try { motivo = (await r.error.context.json()).error; } catch { /* sem detalhe */ }
  if (r.error || typeof r.data?.amount !== 'number') throw new Error(motivo || 'Não foi possível conferir o valor do pedido. Tente novamente.');
  if (Math.round(r.data.amount * 100) !== c.total) throw new Error('O valor foi atualizado. Volte à sacola para conferir o total.');
  return { id, valor: r.data.amount as number, coberto: !!r.data.covered };
}
async function concluirCompra(c: Compra, id: any) {
  rascunho = null;
  await db.from('cart_items').delete().eq('user_id', c.usuario.id);
  if (c.cupom) {
    await db.from('coupons').update({ used_count: (c.cupom.used_count || 0) + 1 }).eq('id', c.cupom.id).lt('used_count', c.cupom.max_uses);
    await db.from('coupon_redemptions').insert({ coupon_id: c.cupom.id, user_id: c.usuario.id, order_id: id, session_info: { code: c.cupom.code } });
    localStorage.removeItem('freo_active_coupon');
  }
  for (const i of c.itens) if (/^\d+$/.test(i.product_id)) await db.rpc('decrementar_estoque', { p_product_id: Number(i.product_id), p_quantidade: i.quantity });
}
/** A dedicatória nunca entra nos dados enviados ao provedor de pagamento. */
export async function pagar(c: Compra, forma: any): Promise<{ id: any; status: string }> {
  const pedido = await prepararPedido(c);
  if (pedido.coberto) { await concluirCompra(c, pedido.id); return { id: pedido.id, status: 'approved' }; }
  const [nome, ...resto] = c.perfil.name.trim().split(/\s+/);
  const retorno = `${location.origin}/religioso/pedido?id=${pedido.id}`;
  const e = c.endereco;
  const { payer: pagador, ...dados } = forma;
  const corpo = {
    ...dados, transaction_amount: pedido.valor, action: 'process_payment', user_id: c.usuario.id, frete: c.frete, total_com_frete: pedido.valor,
    backUrls: { success: retorno, failure: retorno, pending: retorno }, device_id: janela.MP_DEVICE_SESSION_ID || '', binary_mode: true, three_d_secure_mode: 'optional',
    payer: {
      ...(pagador?.type === 'customer' ? { type: 'customer', id: pagador.id } : {}),
      first_name: nome || '', last_name: resto.join(' '), email: c.perfil.email,
      identification: { type: 'CPF', number: c.perfil.cpf }, phone: { area_code: c.perfil.phone.slice(0, 2), number: c.perfil.phone.slice(2) },
      address: { zip_code: digitos(e.zip_code), street_name: e.street, street_number: e.number, neighborhood: e.neighborhood || '', city: e.city, federal_unit: e.state },
    },
    items: itensPedido(c.itens),
  };
  rascunho = null; // A partir daqui pode existir cobrança: uma nova tentativa é outro pedido.
  let resposta: any;
  try {
    const r = await fetch(`${N8N}/criar-pagamento`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corpo) });
    const lido = await r.json();
    resposta = Array.isArray(lido) ? lido[0] : lido;
  } catch { throw new ErroDepoisDoEnvio(pedido.id); }
  if (!resposta?.id) throw new Error('O pagamento não foi iniciado. Confira os dados e tente novamente.');
  const pix = resposta.point_of_interaction?.transaction_data;
  const atualizacao: any = { payment_id: String(resposta.id) };
  if (resposta.preference_id) atualizacao.preference_id = String(resposta.preference_id);
  if (pix) Object.assign(atualizacao, { pix_qr_code: pix.qr_code || null, pix_qr_code_base64: pix.qr_code_base64 || null, pix_ticket_url: pix.ticket_url || null });
  const gravado = await db.from('orders').update(atualizacao).eq('id', pedido.id).eq('user_id', c.usuario.id);
  if (gravado.error) throw new ErroDepoisDoEnvio(pedido.id);
  if (resposta.status === 'approved' || resposta.status === 'rejected') await db.functions.invoke('freo-payment-sync', { body: { order_id: pedido.id } });
  if (resposta.status !== 'rejected') await concluirCompra(c, pedido.id);
  return { id: pedido.id, status: resposta.status };
}
export async function salvarCartaoCredito(token: string | null) {
  if (token) try { await db.functions.invoke('save-card', { body: { card_token: token } }); } catch { /* guardar o cartão é opcional */ }
}

// ── Medição: só nomes e valores de peças, nunca a dedicatória ─────────────

export function evento(nome: string, dados: any): boolean { return !!janela.FreoAnalytics?.event(nome, dados); }
export const itensMedicao = (itens: any[]) => janela.FreoAnalytics?.items(itens) || [];
