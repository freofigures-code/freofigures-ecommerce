import test from 'node:test';
import assert from 'node:assert/strict';
import * as r from '../src/religioso/logic.mjs';

const item = (price, quantity = 1, category = 'religioso') => ({ price, quantity, category });
const cartao = { recipient: 'Mãe', message: 'Com carinho', signature: 'Ana' };

test('um cartão por pedido, somado uma vez, qualquer que seja a quantidade', () => {
  const total = (itens, c) => r.calcularTotais({ itens, frete: 1800, cartao: c }).total;
  assert.equal(total([item(149.9)], null), 16790);
  assert.equal(total([item(149.9)], cartao), 17490);
  assert.equal(total([item(149.9, 3)], cartao), 44970 + 1800 + 700);
});
test('limites contam caracteres compostos e recusam mensagem em branco', () => {
  assert.equal(r.contar('a\u0301'), 1);
  assert.deepEqual(Object.keys(r.errosDoCartao({ ...cartao, message: 'ç'.repeat(140) })), []);
  assert.ok(r.errosDoCartao({ ...cartao, message: 'ç'.repeat(141) }).message);
  assert.ok(r.errosDoCartao({ ...cartao, message: ' \n ' }).message);
});
test('outra conta não herda a dedicatória; a sessão anônima leva a dela ao entrar', () => {
  const estado = { ...r.estadoInicial(), owner: 'a', anon: false, card: cartao, draft: cartao };
  assert.equal(r.ajustarDono(estado, { id: 'a' }).card, cartao);
  const outra = r.ajustarDono(estado, { id: 'b' });
  assert.equal(outra.card, null); assert.equal(outra.draft.message, '');
  assert.ok(r.ajustarDono({ ...estado, anon: true }, { id: 'b' }).card);
});
test('estado guardado inválido volta ao inicial, sem cartão', () => {
  for (const v of [null, '', '{', '[]', '{"v":9,"card":{}}']) assert.equal(r.lerEstado(v).card, null);
});
test('datas das festas', () => {
  assert.deepEqual([r.pentecostes(2027).getMonth(), r.pentecostes(2027).getDate()], [4, 16]);
  const c = r.celebracao('padroeira');
  assert.equal(r.proximaData(c, new Date(2026, 9, 12, 20)).getFullYear(), 2026);
  assert.equal(r.proximaData(c, new Date(2026, 9, 13)).getFullYear(), 2027);
});
test('o destaque do título fica no nome próprio', () => {
  assert.deepEqual(r.tituloComDestaque('Nossa Senhora Aparecida'), ['Nossa Senhora ', 'Aparecida', '']);
});
test('CPF e retorno após o login', () => {
  assert.ok(r.cpfValido('529.982.247-25')); assert.ok(!r.cpfValido('11111111111')); assert.ok(!r.cpfValido('52998224724'));
  assert.equal(r.retornoSeguro('/religioso/pagamento', 'https://x.test'), '/religioso/pagamento');
  for (const v of ['https://mau.test/', '//mau.test', 'javascript:alert(1)', '/\\mau.test']) assert.ok(!r.retornoSeguro(v, 'https://x.test'), v);
});

test('o desconto anunciado vale para todos os tamanhos', () => {
  const tamanhos = (...precos) => [{ name: 'Tamanho', per_option_price: true, options: precos.map((price, i) => ({ name: `${i}`, price })) }];
  assert.equal(r.descontoReal({ price: 89, promotional_price: 64.3, variants: [] }), 27);
  assert.equal(r.descontoReal({ price: 170, promotional_price: 29.9, variants: tamanhos(29.9, 107.79) }), 36);
  assert.equal(r.descontoReal({ price: 99, promotional_price: 49.79, variants: tamanhos(49.79, 147.89) }), 0);
  assert.equal(r.descontoReal({ price: 29, promotional_price: null, variants: [] }), 0);
  assert.equal(r.descontoReal({ price: 100, promotional_price: 80, variants: [] }), 20);
});
test('frete grátis nacional só é anunciado quando a regra cobre todos os estados', () => {
  const todos = 'AC AL AP AM BA CE DF ES GO MA MT MS MG PA PB PR PE PI RJ RN RS RO RR SC SP SE TO'.split(' ');
  assert.equal(r.fraseFreteGratis([{ uf_list: todos, min_order_value_free: 1 }]), 'Frete grátis para todo o Brasil');
  assert.equal(r.fraseFreteGratis([{ uf_list: [], min_order_value_free: 100 }]), 'Frete grátis para todo o Brasil acima de R$ 100,00');
  assert.equal(r.fraseFreteGratis([{ uf_list: todos.slice(1), min_order_value_free: 1 }]), '');
  assert.equal(r.fraseFreteGratis([{ uf_list: todos, min_order_value_free: null }]), '');
  assert.equal(r.fraseFreteGratis([]), '');
});
