// Regras da linha Freo Figures Religioso, sem dependência de navegador.
// Os valores são sempre em centavos. O servidor (freo-checkout) é quem decide a
// cobrança; aqui ficam a exibição e as validações que evitam uma ida inútil.

export const CARTAO_CENTAVOS = 700;
export const LIMITES = Object.freeze({ recipient: 28, message: 140, signature: 36 });
export const MODELO_IMPRESSAO = 'manto-10x15-v1';

export const centavos = valor => Math.round((Number(valor) || 0) * 100);
export const reais = valor => (valor / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }).replace(/\u00a0/g, ' ');

const semAcento = texto => String(texto ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

// ── Dedicatória ───────────────────────────────────────────────────────────

export const cartaoVazio = () => ({ recipient: '', message: '', signature: '' });
const limpar = texto => String(texto ?? '').replace(/\r\n?/g, '\n').trim().normalize('NFC');
/** Conta como o servidor: caracteres já compostos, sem espaços nas pontas. */
export const contar = texto => [...limpar(texto)].length;
export function normalizarCartao(cartao) {
  return { recipient: limpar(cartao?.recipient), message: limpar(cartao?.message), signature: limpar(cartao?.signature) };
}
export function errosDoCartao(cartao) {
  const erros = {};
  const excesso = campo => contar(cartao?.[campo]) - LIMITES[campo];
  const passou = n => `Passou ${n} ${n === 1 ? 'caractere' : 'caracteres'} do limite. Encurte o texto para continuar.`;
  if (!contar(cartao?.message)) erros.message = 'Escreva a dedicatória para incluir o cartão.';
  for (const campo of ['recipient', 'message', 'signature']) if (excesso(campo) > 0) erros[campo] = passou(excesso(campo));
  return erros;
}
/** Vírgula depois do nome, como em uma carta, quando a pessoa não pontuou. */
export function saudacao(nome) {
  const texto = limpar(nome);
  return texto && !/[.,!?:…]$/.test(texto) ? `${texto},` : texto;
}
export function trecho(cartao, limite = 72) {
  const texto = [saudacao(cartao.recipient), cartao.message].filter(Boolean).join(' ').replace(/\s+/g, ' ').trim();
  const frase = texto.match(/^.{12,}?[.!?…](?=\s|$)/)?.[0] || texto;
  const letras = [...frase];
  if (letras.length <= limite) return frase;
  return letras.slice(0, limite).join('').replace(/\s+\S*$/, '') + '…';
}

// ── Guarda local do cartão (rascunho gratuito e cartão confirmado) ────────

export const CHAVE_CARTAO = 'freo_religioso_cartao';
export const estadoInicial = () => ({ v: 1, owner: null, anon: true, draft: cartaoVazio(), card: null });
export function lerEstado(bruto) {
  try {
    const dado = JSON.parse(bruto);
    if (!dado || dado.v !== 1) return estadoInicial();
    const texto = c => ({ recipient: String(c?.recipient ?? ''), message: String(c?.message ?? ''), signature: String(c?.signature ?? '') });
    const card = dado.card && !Object.keys(errosDoCartao(dado.card)).length ? normalizarCartao(dado.card) : null;
    return { v: 1, owner: dado.owner || null, anon: dado.anon !== false, draft: texto(dado.draft), card };
  } catch { return estadoInicial(); }
}
/**
 * O texto escrito antes do login acompanha a pessoa até a conta. Depois disso,
 * sair da conta ou entrar em outra apaga o conteúdo deste navegador.
 * @param {{id:string, is_anonymous?:boolean}|null} usuario
 */
export function ajustarDono(estado, usuario) {
  const registrado = !!usuario && !usuario.is_anonymous;
  if (!estado.anon && (!usuario || usuario.id !== estado.owner)) {
    return { ...estadoInicial(), owner: usuario?.id || null, anon: !registrado };
  }
  if (!usuario || (estado.owner === usuario.id && estado.anon === !registrado)) return estado;
  return { ...estado, owner: usuario.id, anon: !registrado };
}

// ── Sacola e totais ───────────────────────────────────────────────────────

export const elegivel = item => item.category === 'religioso' && item.custom_product !== true;
/** Desconto em reais, com as mesmas contas (e arredondamentos) da função freo-checkout. */
function descontoCupom(cupom, subtotal) {
  if (!cupom) return 0;
  let desconto = 0;
  if (cupom.type === 'free_product') desconto = subtotal;
  else if (cupom.type === 'percent') desconto = subtotal * Number(cupom.discount_value) / 100;
  else if (cupom.type === 'fixed') desconto = Number(cupom.discount_value);
  desconto = Math.min(subtotal, desconto);
  if (cupom.max_discount_value !== null && cupom.max_discount_value !== undefined && cupom.max_discount_value !== '') desconto = Math.min(desconto, Number(cupom.max_discount_value));
  return desconto;
}
/** O cupom vale para as peças; o cartão nunca é multiplicado pela quantidade. */
export function calcularTotais({ itens, frete = null, cartao = null, cupom = null, creditos = 0 }) {
  const subtotal = itens.reduce((soma, item) => soma + centavos(item.price) * Number(item.quantity || 1), 0);
  const valorCartao = cartao && itens.some(elegivel) ? CARTAO_CENTAVOS : 0;
  const emReais = subtotal / 100;
  const base = centavos(Math.max(0, emReais - descontoCupom(cupom, emReais)) + (frete ?? 0) / 100);
  const maxCreditos = Math.floor((base + valorCartao) / 10);
  const usados = Math.max(0, Math.min(maxCreditos, Math.floor(Number(creditos) || 0)));
  return { subtotal, desconto: subtotal + (frete ?? 0) - base, frete, cartao: valorCartao, base, creditos: usados, maxCreditos, total: base + valorCartao - usados * 10 };
}

// ── Frete: mesmas regras de public/checkout.html e da função freo-checkout ─

export function normalizarFretes(resposta) {
  const lista = Array.isArray(resposta) ? resposta : (resposta?.opcoes || resposta?.fretes || resposta?.services || []);
  const nome = valor => valor && typeof valor === 'object' ? (valor.name || valor.company_name || valor.title || '') : String(valor || '');
  return lista.filter(o => o && Number(o.price) > 0).map(o => ({
    company: nome(o.company) || String(o.company_name || '') || nome(o.carrier) || String(o.transportadora || o.provider || '') || 'Transportadora',
    service_id: String(o.id || o.service_id || o.service || o.service_code || ''),
    service_name: String(o.name || o.service_name || o.servico || o.delivery_method || o.service_title || 'Entrega'),
    service_code: o.service_code ? String(o.service_code) : null,
    days: String(o.delivery_time || o.prazo || o.days || o.delivery_days || ''),
    price: Number(o.price),
  }));
}
export function aplicarPromocaoFrete(opcoes, subtotalCentavos, uf, regras) {
  const estado = String(uf || '').trim().toUpperCase();
  const regra = (regras || []).find(r => r.uf_list?.length && r.uf_list.includes(estado)) || (regras || []).find(r => !r.uf_list?.length);
  if (!estado || !regra) return opcoes;
  const atinge = minimo => minimo !== null && minimo !== undefined && subtotalCentavos >= centavos(minimo);
  return opcoes.map(o => {
    let preco = o.price;
    if (atinge(regra.min_order_value_free)) preco = 0;
    else if (regra.subsidy_type && regra.subsidy_type !== 'none' && atinge(regra.min_order_value_subsidy)) {
      if (regra.subsidy_type === 'fixed') preco = Math.max(0, Math.round((preco - Number(regra.subsidy_value || 0)) * 100) / 100);
      if (regra.subsidy_type === 'percent') preco = Math.max(0, Math.round(preco * (1 - Number(regra.subsidy_value || 0) / 100) * 100) / 100);
    }
    return { ...o, price: preco };
  });
}

const ESTADOS = ['AC', 'AL', 'AP', 'AM', 'BA', 'CE', 'DF', 'ES', 'GO', 'MA', 'MT', 'MS', 'MG', 'PA', 'PB', 'PR', 'PE', 'PI', 'RJ', 'RN', 'RS', 'RO', 'RR', 'SC', 'SP', 'SE', 'TO'];
/** A frase só aparece quando as regras ativas dão frete grátis em todos os estados. */
export function fraseFreteGratis(regras) {
  const minimos = ESTADOS.map(uf => ((regras || []).find(r => r.uf_list?.length && r.uf_list.includes(uf)) || (regras || []).find(r => !r.uf_list?.length))?.min_order_value_free);
  if (minimos.some(m => m === null || m === undefined || m === '')) return '';
  const minimo = Math.max(...minimos.map(centavos));
  return `Frete grátis para todo o Brasil${minimo > 100 ? ` acima de ${reais(minimo)}` : ''}`;
}

// ── Peças ─────────────────────────────────────────────────────────────────

export const gruposDeVariacao = produto => (Array.isArray(produto?.variants) ? produto.variants : [])
  .filter(g => g?.name && Array.isArray(g.options) && g.options.length)
  .map(g => ({ name: String(g.name), porOpcao: g.per_option_price === true, options: g.options.map(o => typeof o === 'object' ? { name: String(o.name), price: o.price === null || o.price === undefined || o.price === '' ? null : Number(o.price) } : { name: String(o), price: null }) }));
export function precoBase(produto) {
  const cheio = Number(produto.price);
  const promo = produto.promotional_price === null || produto.promotional_price === undefined ? NaN : Number(produto.promotional_price);
  return Number.isFinite(promo) && promo >= 0 && promo < cheio ? promo : cheio;
}
/** Mesmo cálculo de itemPrice() na função freo-checkout. */
export function precoUnitario(produto, escolhas = []) {
  const grupos = gruposDeVariacao(produto);
  for (let i = 0; i < grupos.length; i++) {
    const opcao = grupos[i].options.find(o => o.name === escolhas[i]);
    if (grupos[i].porOpcao && opcao && opcao.price !== null && Number.isFinite(opcao.price)) return opcao.price;
  }
  return precoBase(produto);
}
export function menorPreco(produto) {
  const grupo = gruposDeVariacao(produto).find(g => g.porOpcao && g.options.some(o => o.price !== null));
  if (!grupo) return { valor: precoBase(produto), varia: false };
  const precos = grupo.options.map(o => o.price ?? precoBase(produto));
  return { valor: Math.min(...precos), varia: new Set(precos).size > 1 };
}
/**
 * Desconto, em %, que vale para todos os tamanhos. O preço cheio do catálogo é um
 * só: compará-lo com o menor tamanho anunciaria um desconto que não existe.
 */
export function descontoReal(produto) {
  const cheio = Number(produto.price), grupo = gruposDeVariacao(produto).find(g => g.porOpcao && g.options.some(o => o.price !== null));
  const maior = grupo ? Math.max(...grupo.options.map(o => o.price ?? precoBase(produto))) : precoBase(produto);
  const pct = cheio > 0 ? Math.floor((1 - maior / cheio) * 100 + 1e-9) : 0;
  return pct >= 5 ? pct : 0;
}
export const ofertas = produtos => produtos.filter(p => descontoReal(p)).sort((a, b) => descontoReal(b) - descontoReal(a));
export const textoVariacao = (produto, escolhas) => gruposDeVariacao(produto).map((g, i) => `${g.name}: ${escolhas[i]}`).join(' | ') || null;
/** "Tamanho: 20 cm | Cor: Azul" → "20 cm · Azul" */
export const variacaoCurta = variante => String(variante || '').split(' | ').filter(Boolean).map(v => v.includes(': ') && !v.startsWith('Kit: ') ? v.slice(v.indexOf(': ') + 2) : v).join(' · ');

// Os títulos do catálogo trazem termos de busca no fim; a vitrine usa o nome.
export function tituloCurto(titulo) {
  const texto = String(titulo || '').replace(/\s+/g, ' ').trim();
  const corte = texto.search(/\s(?:[|–—-]\s|\(?\d|(?:Decora|Religios|Cat[oó]lic|Escultura|Imagem|Enfeite|Luxo|Premium|Imponente|Exclusivo|Suporte|Altar)[a-zà-ú]*)/i);
  const nome = (corte > 9 ? texto.slice(0, corte) : texto).replace(/[\s,|–—-]+(?:de|da|do|para|com|e|em)?$/i, '');
  return nome || texto;
}
const NOMES = /(Aparecida|Arcanjo|Esp[ií]rito Santo|de Bel[ée]m|de Natal|Fam[ií]lia|de Jesus|Menino Jesus|S[ãa]o Jos[ée]|S[ãa]o Jorge|de F[áa]tima|das Gra[çc]as|Galv[ãa]o|dos Pobres|Santa Rita|Paulina|Querubim|Ceia|Trindade|Virgem Maria)/i;
export function tituloComDestaque(titulo) {
  const nome = tituloCurto(titulo);
  const achado = nome.match(NOMES) || nome.match(/Nossa Senhora/i);
  if (!achado) return [nome, '', ''];
  return [nome.slice(0, achado.index), achado[0], nome.slice(achado.index + achado[0].length)];
}
export const ehLembranca = produto => /chaveiro|porta[\s-]*ter[cç]o|enfeite|lembran[cç]/i.test(produto.title || '');

// ── Celebrações ───────────────────────────────────────────────────────────

/** Domingo de Páscoa no calendário gregoriano (Meeus/Jones/Butcher). */
export function pascoa(ano) {
  const a = ano % 19, b = Math.floor(ano / 100), c = ano % 100, d = Math.floor(b / 4), e = b % 4;
  const f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const mes = Math.floor((h + l - 7 * m + 114) / 31), dia = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(ano, mes - 1, dia);
}
/** 50º dia da Páscoa: 49 dias depois do domingo. */
export function pentecostes(ano) {
  const data = pascoa(ano);
  return new Date(data.getFullYear(), data.getMonth(), data.getDate() + 49);
}
const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
export const nomeDoMes = indice => MESES[indice];
export const dataPorExtenso = data => `${data.getDate()} de ${MESES[data.getMonth()]}`;
const fixa = (mes, dia) => ano => new Date(ano, mes - 1, dia);
export const CELEBRACOES = [
  { slug: 'padroeira', nome: 'Festa da Padroeira', destaque: 'Padroeira', peca: 'Nossa Senhora Aparecida', texto: 'Para a novena, a procissão e o altar de casa.', foto: '/religioso/aparecida-conceito.webp', etiqueta: '12 out', movel: false, data: fixa(10, 12), busca: /aparecida/ },
  { slug: 'pentecostes', nome: 'Pentecostes', destaque: 'Pentecostes', peca: 'Divino Espírito Santo', texto: 'Imagens do Divino Espírito Santo', foto: '/religioso/divino.webp', etiqueta: '', movel: true, data: pentecostes, busca: /divino|espirito santo|santissima trindade/ },
  { slug: 'arcanjos', nome: 'Santos Arcanjos', destaque: 'Arcanjos', peca: 'São Miguel Arcanjo', texto: 'Imagens de São Miguel Arcanjo', foto: '/religioso/sao-miguel.webp', etiqueta: '29 set', movel: false, data: fixa(9, 29), busca: /sao miguel|arcanjo/ },
  { slug: 'natal', nome: 'Natal', destaque: 'Natal', peca: 'Presépio', texto: 'Presépios e imagens da Sagrada Família', foto: '/religioso/presepio.webp', etiqueta: '25 dez', movel: false, data: fixa(12, 25), busca: /presepio|natal\b|natividade|sagrada familia|menino jesus/ },
];
export const celebracao = slug => CELEBRACOES.find(c => c.slug === slug) || null;
export const pecasDaCelebracao = (produtos, c) => produtos.filter(p => c.busca.test(semAcento(p.title)));
export const celebracaoDaPeca = titulo => CELEBRACOES.find(c => c.busca.test(semAcento(titulo))) || null;
export function proximaData(c, hoje = new Date()) {
  const inicio = new Date(hoje.getFullYear(), hoje.getMonth(), hoje.getDate());
  const neste = c.data(hoje.getFullYear());
  return neste >= inicio ? neste : c.data(hoje.getFullYear() + 1);
}
export const proximasCelebracoes = (hoje = new Date()) => CELEBRACOES.map(c => ({ ...c, proxima: proximaData(c, hoje) })).sort((a, b) => a.proxima - b.proxima);
export const buscarPecas = (produtos, termo) => {
  const palavras = semAcento(termo).split(/\s+/).filter(Boolean);
  return produtos.filter(p => { const alvo = semAcento(`${p.title} ${p.description || ''}`); return palavras.every(w => alvo.includes(w)); });
};

// ── Prazo e pedido ────────────────────────────────────────────────────────

export function somarDiasUteis(data, dias) {
  const resultado = new Date(data.getFullYear(), data.getMonth(), data.getDate());
  for (let faltam = Math.max(0, Math.floor(dias)); faltam > 0;) {
    resultado.setDate(resultado.getDate() + 1);
    if (resultado.getDay() !== 0 && resultado.getDay() !== 6) faltam--;
  }
  return resultado;
}
/** Preparo + transporte em dias úteis. Sem prazo da transportadora, não promete data. */
export function previsaoEntrega(preparo, diasFrete, inicio = new Date()) {
  const dias = Number.parseInt(String(diasFrete ?? ''), 10);
  if (!Number.isFinite(dias) || dias <= 0) return null;
  return somarDiasUteis(inicio, Math.max(1, Math.floor(Number(preparo) || 1)) + dias);
}
const PAGOS = ['pago', 'aprovado', 'producao', 'processando', 'enviado', 'entregue'];
export function situacaoPedido(pedido) {
  const status = String(pedido?.status || '').trim().toLowerCase();
  if (PAGOS.includes(status)) return 'confirmado';
  if (['cancelado', 'recusado', 'rejeitado'].includes(status)) return 'recusado';
  return 'pendente';
}
export function etapaPedido(pedido) {
  const status = String(pedido?.status || '').trim().toLowerCase();
  if (status === 'entregue') return 3;
  if (status === 'enviado') return 2;
  if (status === 'producao' || status === 'processando') return 1;
  return situacaoPedido(pedido) === 'confirmado' ? 0 : -1;
}

// ── Documentos ────────────────────────────────────────────────────────────

export const digitos = texto => String(texto ?? '').replace(/\D/g, '');
export function cpfValido(cpf) {
  const n = digitos(cpf);
  if (n.length !== 11 || /^(\d)\1+$/.test(n)) return false;
  const verificador = tamanho => {
    let soma = 0;
    for (let i = 0; i < tamanho; i++) soma += Number(n[i]) * (tamanho + 1 - i);
    return (soma * 10) % 11 % 10;
  };
  return verificador(9) === Number(n[9]) && verificador(10) === Number(n[10]);
}
/** Só aceita caminhos internos; impede que o retorno do login leve a outro site. */
export function retornoSeguro(valor, origem) {
  if (typeof valor !== 'string' || !valor.startsWith('/') || valor.startsWith('//')) return null;
  try {
    const url = new URL(valor, origem);
    if (url.origin !== new URL(origem).origin || /^\/(login\.html|religioso\/entrar)/.test(url.pathname)) return null;
    return url.pathname + url.search + url.hash;
  } catch { return null; }
}
