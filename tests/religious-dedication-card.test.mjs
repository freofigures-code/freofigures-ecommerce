import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { criarBackend, popularCatalogo } from './support/freo-backend.mjs';

const TEXTO = 'ainda lembro da primeira vez que acendemos uma vela juntas. Hoje, acendo uma por você.';
const CARTAO = { recipient: 'Mãe,', message: TEXTO, signature: 'Com amor, Marina' };
const ENDERECO = JSON.stringify({ zip_code: '01001-000', street: 'Rua das Flores', number: '128', city: 'São Paulo', state: 'SP' });
const APARECIDA = { product_id: '1', product_name: 'Nossa Senhora Aparecida', quantity: 1, price: 149.9, variant: 'Altura da imagem: 20 cm', custom_product: false };

const b = await criarBackend();
await popularCatalogo(b);
const marina = await b.criarUsuario({ email: 'marina@example.com', nome: 'Marina Teste' });
const outra = await b.criarUsuario({ email: 'outra@example.com', nome: 'Outra Pessoa' });
const equipe = await b.criarUsuario({ email: 'equipe@example.com', nome: 'Equipe', admin: true });
const token = b.abrirSessao(marina);
test.after(() => b.fechar());

async function pedido({ itens = [APARECIDA], total = 167.9, quem = marina } = {}) {
  const r = await b.consultar(quem, { table: 'orders', method: 'insert', returning: true, single: true, columns: 'id', body: {
    user_id: quem.id, status: 'pendente', total, items: itens, frete_valor: 18, frete_service_id: '1', frete_service_name: 'PAC', shipping_address: ENDERECO } });
  assert.equal(r.error, null, r.error?.message);
  return r.data.id;
}
const checkout = (id, extra = {}, t = token) => b.invocar('freo-checkout', { order_id: id, credits: 0, ...extra }, t);
const ver = async id => (await b.consultar(b.servico, { table: 'orders', method: 'select', filters: [['id', 'eq', id]], single: true })).data;
const cartoes = async id => (await b.consultar(b.servico, { table: 'order_dedication_cards', method: 'select', filters: [['order_id', 'eq', id]] })).data;
async function pagar(id, valor) {
  const total = valor ?? (await ver(id)).total;
  const p = b.criarPagamento({ payment_method_id: 'pix', total_com_frete: total, user_id: marina.id });
  await b.consultar(marina, { table: 'orders', method: 'update', body: { payment_id: String(p.id) }, filters: [['id', 'eq', id]] });
  const [r] = await b.avisoDePagamento(p.id);
  return { ...r, paymentId: String(p.id) };
}

test('sem cartão o total continua R$ 167,90 e nenhum cartão é gravado', async () => {
  const id = await pedido();
  const r = await checkout(id);
  assert.deepEqual(r, { status: 200, body: { amount: 167.9, covered: false, dedication_amount: 0 } });
  assert.equal((await cartoes(id)).length, 0);
});

test('com cartão o servidor cobra R$ 174,90 uma única vez, mesmo repetindo e editando', async () => {
  const id = await pedido();
  const respostas = await Promise.all([checkout(id, { dedication: CARTAO }), checkout(id, { dedication: CARTAO })]);
  assert.ok(respostas.some(r => r.body.amount === 174.9), JSON.stringify(respostas));
  const editada = await checkout(id, { dedication: { ...CARTAO, message: 'Novo texto.' } });
  assert.equal(editada.body.amount, 174.9);
  assert.equal(editada.body.dedication_amount, 7);
  const [c, ...resto] = await cartoes(id);
  assert.equal(resto.length, 0);
  assert.equal(c.message, 'Novo texto.');
  assert.equal(c.unit_price_cents, 700);
  assert.equal(c.quantity, 1);
  assert.equal(c.template_version, 'manto-10x15-v1');
  assert.equal((await ver(id)).total, 174.9);
  const pago = await pagar(id);
  assert.equal(pago.confirmed, true);
  assert.equal((await ver(id)).freo_verified_paid_amount, 174.9);
  assert.deepEqual(await b.avisoDePagamento(pago.paymentId), [{ confirmed: true }], 'aviso repetido não muda nada');
  assert.equal((await ver(id)).total, 174.9);
  assert.equal((await checkout(id, { dedication: CARTAO })).status, 403, 'cartão pago é somente leitura');
});

test('várias peças levam um cartão só', async () => {
  const id = await pedido({ itens: [{ ...APARECIDA, quantity: 3 }], total: 467.7 });
  assert.equal((await checkout(id, { dedication: CARTAO })).body.amount, 474.7);
});

test('preço ou total enviado pelo navegador não vale', async () => {
  const id = await pedido();
  const r = await checkout(id, { dedication: { ...CARTAO, price: 1, unit_price_cents: 1 }, amount: 1, total: 1 });
  assert.equal(r.body.amount, 174.9);
  const adulterado = await pedido({ total: 100 });
  assert.equal((await checkout(adulterado, { dedication: CARTAO })).status, 400);
  assert.equal((await cartoes(adulterado)).length, 0);
  const jaSomado = await pedido({ total: 174.9 });
  assert.equal((await checkout(jaSomado, { dedication: CARTAO })).status, 400, 'o navegador não soma o cartão');
});

test('mensagem vazia e textos longos são recusados sem cortar', async () => {
  const id = await pedido();
  for (const [dedication, erro] of [
    [{ message: '  \n ' }, /Escreva a dedicatória/], [{ message: 'á'.repeat(141) }, /até 140/],
    [{ message: 'ok', recipient: 'x'.repeat(29) }, /até 28/], [{ message: 'ok', signature: 'x'.repeat(37) }, /até 36/], [{ message: { a: 1 } }, /inválido/],
  ]) {
    const r = await checkout(id, { dedication });
    assert.equal(r.status, 400);
    assert.match(r.body.error, erro);
  }
  assert.equal((await ver(id)).total, 167.9);
  const cheia = { recipient: 'ã'.repeat(28), message: 'Ação\n' + 'é'.repeat(135), signature: 'ç'.repeat(36) };
  assert.equal([...cheia.message].length, 140);
  assert.equal((await checkout(id, { dedication: { ...cheia, message: cheia.message.normalize('NFD') } })).body.amount, 174.9);
  assert.equal((await cartoes(id))[0].message, cheia.message);
});

test('o cartão só acompanha peças religiosas', async () => {
  const id = await pedido({ itens: [{ product_id: '6', product_name: 'Suporte', quantity: 1, price: 60 }], total: 78 });
  const r = await checkout(id, { dedication: CARTAO });
  assert.equal(r.status, 400);
  assert.match(r.body.error, /linha religiosa/);
  assert.equal((await ver(id)).total, 78);
});

test('Pix de outro valor não confirma o pedido com cartão', async () => {
  const id = await pedido();
  await checkout(id, { dedication: CARTAO });
  assert.equal((await pagar(id, 167.9)).confirmed, false);
  assert.equal((await ver(id)).freo_verified_paid_amount, null);
});

test('cupom desconta as peças e não o cartão; créditos entram depois', async () => {
  await b.sql("insert into public.coupons(code,type,discount_value) values('FESTA10','percent',10)");
  const id = await pedido({ total: 152.91 });
  assert.equal((await checkout(id, { dedication: CARTAO, coupon_code: 'FESTA10' })).body.amount, 159.91);
  const comCreditos = await pedido();
  const r = await checkout(comCreditos, { dedication: CARTAO, credits: 30 });
  assert.equal(r.body.amount, 171.9);
  assert.equal((await checkout(comCreditos, { dedication: CARTAO, credits: 30 })).body.amount, 171.9);
});

test('pedido com peça da comunidade e cartão é confirmado e a recompensa ignora o cartão', async () => {
  const pub = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', ger = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
  await b.sql('insert into public.generation_jobs values($1,$2)', [ger, outra.id]);
  await b.sql("insert into public.generation_publications values($1,$2,$3,'approved','50')", [pub, ger, outra.id]);
  await b.sql("insert into public.products(id,title,price,stock,category,publication_id) values(50,'Peça da comunidade',50,5,'feito_por_voces',$1)", [pub]);
  const id = await pedido({ itens: [APARECIDA, { product_id: '50', product_name: 'Peça da comunidade', quantity: 1, price: 50 }], total: 217.9 });
  assert.equal((await checkout(id, { dedication: CARTAO })).body.amount, 224.9);
  assert.equal((await checkout(id, { dedication: CARTAO })).body.amount, 224.9);
  assert.equal((await pagar(id)).confirmed, true);
  const venda = (await b.sql('select paid_product_amount::float v from public.community_sales where order_id=$1', [id])).rows[0];
  assert.equal(venda.v, 50);
});

test('somente quem comprou e a equipe leem a dedicatória; ninguém escreve pelo navegador', async () => {
  const id = await pedido();
  await checkout(id, { dedication: CARTAO });
  const ler = quem => b.consultar(quem, { table: 'order_dedication_cards', method: 'select', filters: [['order_id', 'eq', id]] });
  assert.equal((await ler(marina)).data[0].message, TEXTO);
  assert.equal((await ler(equipe)).data.length, 1);
  assert.equal((await ler(outra)).data.length, 0);
  assert.match((await ler(b.visitante)).error.message, /permission denied/);
  assert.equal((await checkout(id, { dedication: CARTAO }, b.abrirSessao(outra))).status, 403);
  for (const op of [{ method: 'update', body: { message: 'x' } }, { method: 'delete' }, { method: 'insert', body: { order_id: id, unit_price_cents: 1, message: 'x' } }]) {
    assert.match((await b.consultar(marina, { table: 'order_dedication_cards', filters: [['order_id', 'eq', id]], ...op })).error.message, /permission denied/);
  }
  assert.match((await b.rpc(marina, 'attach_order_dedication', { p_order_id: id, p_user_id: marina.id, p_recipient: '', p_message: 'x', p_signature: '' })).error.message, /permission denied/);
});

test('impressão liberada só para a equipe e só depois do pagamento verificado', async () => {
  const id = await pedido();
  await checkout(id, { dedication: CARTAO });
  const marcar = (quem, etapa) => b.rpc(quem, 'mark_dedication_card', { p_order_id: id, p_step: etapa });
  assert.match((await marcar(equipe, 'printed')).error.message, /ainda não foi confirmado/);
  await pagar(id);
  assert.match((await marcar(marina, 'printed')).error.message, /restrito/);
  assert.match((await marcar(equipe, 'packed')).error.message, /Imprima/);
  assert.equal((await marcar(equipe, 'printed')).data.print_count, 1);
  const segunda = (await marcar(equipe, 'printed')).data;
  assert.equal(segunda.print_count, 2);
  assert.ok((await marcar(equipe, 'packed')).data.packed_at);
  assert.equal((await ver(id)).total, 174.9, 'reimprimir não cobra');
});

test('a mensagem não vai para o pagamento nem para os logs', async () => {
  assert.ok(b.enviosAoGateway.length > 0);
  const saidas = JSON.stringify(b.enviosAoGateway) + b.logs.join('\n');
  assert.ok(b.logs.length > 0);
  for (const trecho of [TEXTO.slice(0, 20), 'Com amor', 'Novo texto']) assert.ok(!saidas.includes(trecho), trecho);
});

test('o diagnóstico pós-migração confirma as permissões', async () => {
  const sql = await readFile(new URL('../supabase/diagnostics/religious_dedication_card_postflight.sql', import.meta.url), 'utf8');
  const r = (await b.sql(sql)).rows[0].verificacao_cartao_dedicatoria;
  assert.ok(Object.values(r).every(Boolean), JSON.stringify(r));
});
