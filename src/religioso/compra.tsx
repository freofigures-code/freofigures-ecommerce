import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, ArrowUpRight, CalendarDays, Check, CircleAlert, CircleCheck, Clock3, Copy, CreditCard, Gift, MailOpen, MapPin, Minus, Pencil, Plus, QrCode, Trash2, Truck } from 'lucide-react';
import { CARTAO_CENTAVOS, LIMITES, calcularTotais, celebracaoDaPeca, centavos, contar, cpfValido, dataPorExtenso, digitos, elegivel, errosDoCartao, normalizarCartao, previsaoEntrega, proximaData, reais, situacaoPedido, tituloCurto, variacaoCurta } from './logic.mjs';
import { ErroDepoisDoEnvio, buscarCep, calcularFretes, carregarEnderecos, carregarPedido, carregarPerfil, cartoesSalvos, evento, guardar, itensMedicao, mercadoPago, mudarQuantidade, pagar, recuperar, saldoCreditos, salvarCartaoCredito, salvarEndereco, salvarPerfil, validarCupom, type Cartao, type Endereco, type Frete, type ItemSacola, type Perfil } from './api';
import { Botao, Carregando, Carta, Elo, Etiqueta, Foto, INICIO, Lembrete, Topo, Vazio, navegar, useLoja, useTitulo } from './base';

type Destino = { cep: string; city: string; state: string; servico?: string };
const DESTINO = 'freo_religioso_entrega';
const mascaraCep = (v: string) => digitos(v).slice(0, 8).replace(/^(\d{5})(\d)/, '$1-$2');

/** Opções de entrega para o destino guardado. A mesma conta vale na sacola e no pagamento. */
function useEntrega(itens: ItemSacola[] | null) {
  const { usuario } = useLoja();
  const [destino, setDestino] = useState<Destino | null>(() => recuperar<Destino>(DESTINO));
  const [opcoes, setOpcoes] = useState<Frete[]>([]);
  const [erro, setErro] = useState('');
  const [calculando, setCalculando] = useState(false);
  const mudar = useCallback((d: Destino) => { guardar(DESTINO, d); setDestino(d); }, []);
  useEffect(() => {
    if (destino || !usuario) return;
    void carregarEnderecos(usuario).then(([e]) => { if (e?.zip_code && e.state) setDestino(d => d || { cep: e.zip_code, city: e.city, state: e.state }); });
  }, [usuario, destino]);
  const chave = itens && destino ? JSON.stringify([destino.cep, destino.state, itens.map(i => [i.product_id, i.quantity, i.price])]) : '';
  const [vez, setVez] = useState(0);
  useEffect(() => {
    if (!chave || !itens!.length) { setOpcoes([]); return; }
    let vivo = true;
    setCalculando(true); setErro(''); setOpcoes([]);
    calcularFretes(destino!.cep, destino!.state, itens!).then(o => vivo && setOpcoes(o), e => vivo && setErro(e.message)).finally(() => vivo && setCalculando(false));
    return () => { vivo = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chave, vez]);
  const id = (f: Frete) => `${f.company}|${f.service_id}`;
  const escolhido = opcoes.find(o => id(o) === destino?.servico) || opcoes[0] || null;
  return { destino, mudar, opcoes, escolhido, erro, calculando, repetir: () => setVez(v => v + 1), escolher: (f: Frete) => mudar({ ...destino!, servico: id(f) }), id };
}
type Entrega = ReturnType<typeof useEntrega>;
const maiorPreparo = (itens: ItemSacola[]) => Math.max(1, ...itens.map(i => i.preparo));

const Passos = ({ n }: { n: number }) => <ol className="fr-passos" aria-label="Etapas da compra">{['Sacola', 'Entrega', 'Pagamento'].map((t, i) => <li key={t} className={i <= n ? 'fr-feito' : ''} aria-current={i === n ? 'step' : undefined}><i>{i < n ? <Check size={15} aria-label="Concluída" /> : i + 1}</i>{t}</li>)}</ol>;
function OpcoesEntrega({ entrega, itens }: { entrega: Entrega; itens: ItemSacola[] }) {
  const { opcoes, escolhido, erro, calculando } = entrega;
  if (calculando) return <p className="fr-nota" role="status">Calculando a entrega…</p>;
  if (erro) return <p className="fr-erro" role="alert">{erro} <button type="button" className="fr-link" onClick={entrega.repetir}>Tentar de novo</button></p>;
  if (opcoes.length < 2) return null;
  return <fieldset className="fr-fretes"><legend className="fr-oculto">Forma de entrega</legend>{opcoes.map(o => { const ate = previsaoEntrega(maiorPreparo(itens), o.days); return <label key={entrega.id(o)}><input type="radio" name="frete" checked={o === escolhido} onChange={() => entrega.escolher(o)} /><span>{o.company} {o.service_name}{ate && <small>até {dataPorExtenso(ate)}</small>}</span><b>{o.price ? reais(centavos(o.price)) : 'Grátis'}</b></label>; })}</fieldset>;
}
function Cupom({ cupom, setCupom }: { cupom: any; setCupom: (c: any) => void }) {
  const [erro, setErro] = useState('');
  if (cupom) return <p className="fr-cupom"><span>Cupom <b>{cupom.code}</b></span><button type="button" className="fr-link" onClick={() => { localStorage.removeItem('freo_active_coupon'); setCupom(null); }}>Remover</button></p>;
  return <details className="fr-cupom"><summary className="fr-link">Tenho um cupom</summary><form onSubmit={async e => { e.preventDefault(); const c = String(new FormData(e.currentTarget).get('cupom') || ''); setErro(''); try { setCupom(await validarCupom(c)); } catch (x: any) { setErro(x.message); } }}><input name="cupom" aria-label="Código do cupom" required autoComplete="off" /><button className="fr-link" type="submit">Aplicar</button></form>{erro && <p className="fr-erro" role="alert">{erro}</p>}</details>;
}
type Totais = ReturnType<typeof calcularTotais>;
function Linhas({ t }: { t: Totais }) {
  return <><dl className="fr-contas"><div><dt>Subtotal</dt><dd>{reais(t.subtotal)}</dd></div>{t.desconto > 0 && <div><dt>Desconto</dt><dd>− {reais(t.desconto)}</dd></div>}<div><dt>Entrega</dt><dd>{t.frete === null ? 'A calcular' : t.frete ? reais(t.frete) : 'Grátis'}</dd></div>{t.cartao > 0 && <div><dt>Cartão com dedicatória</dt><dd>{reais(t.cartao)}</dd></div>}{t.creditos > 0 && <div><dt>Créditos Freo</dt><dd>− {reais(t.creditos * 10)}</dd></div>}</dl>
    <p className="fr-total"><span>Total</span><b>{reais(t.total)}</b></p><p className="fr-oculto" role="status" aria-live="polite">Total do pedido: {reais(t.total)}{t.cartao ? ', com cartão com dedicatória' : ''}</p></>;
}
const Miniatura = ({ item }: { item: ItemSacola }) => <Foto className="fr-mini" src={item.image_url} />;
const nomeItem = (i: ItemSacola) => i.category === 'religioso' ? tituloCurto(i.product_name) : i.product_name;

// ── 06 Sacola ─────────────────────────────────────────────────────────────

export function Sacola() {
  const { itens, erroSacola, abrirSacola, usuario, cartao, registrado, setAviso } = useLoja();
  useTitulo('Minha sacola');
  const entrega = useEntrega(itens);
  const [editando, setEditando] = useState(false);
  const [trocarCep, setTrocarCep] = useState(false);
  const [erroCep, setErroCep] = useState('');
  const [cupom, setCupom] = useState<any>(() => recuperar('freo_active_coupon'));
  const [ocupado, setOcupado] = useState(false);
  const topo = <Topo seguro />;
  if (erroSacola) return <>{topo}<main id="conteudo"><Vazio titulo="Não conseguimos abrir sua sacola." texto={erroSacola}><Botao onClick={abrirSacola}>Tentar novamente</Botao></Vazio></main></>;
  if (!itens || usuario === undefined) return <>{topo}<main id="conteudo"><Carregando texto="Abrindo sua sacola…" /></main></>;
  if (!itens.length) return <>{topo}<main id="conteudo"><Vazio titulo="Sua sacola está vazia." texto="Escolha uma imagem para a próxima celebração."><Botao para="/religioso/pecas">Ver as peças</Botao></Vazio></main></>;
  const t = calcularTotais({ itens, frete: entrega.escolhido ? centavos(entrega.escolhido.price) : null, cartao, cupom });
  const indisponivel = itens.some(i => !i.disponivel);
  const previsao = entrega.escolhido && previsaoEntrega(maiorPreparo(itens), entrega.escolhido.days);
  const quantidade = async (i: ItemSacola, n: number) => { setOcupado(true); try { await mudarQuantidade(usuario!, i, n); await abrirSacola(); } catch (e: any) { setAviso(e.message); } finally { setOcupado(false); } };
  const usarCep = async (e: any) => {
    e.preventDefault(); setErroCep('');
    const cep = String(new FormData(e.currentTarget).get('cep'));
    const lugar = await buscarCep(cep);
    if (!lugar) { setErroCep('CEP não encontrado. Confira os 8 números.'); return; }
    entrega.mudar({ cep: lugar.zip_code!, city: lugar.city!, state: lugar.state! }); setTrocarCep(false);
  };
  const seguir = () => {
    if (indisponivel) { setAviso('Uma peça está indisponível. Ajuste a sacola para continuar.'); return; }
    if (!registrado) { navegar(`/religioso/entrar?volta=${encodeURIComponent('/religioso/pagamento')}`); return; }
    navegar('/religioso/pagamento');
  };
  return <>{topo}<main id="conteudo" className="fr-compra fr-faixa">
    <div className="fr-linha"><h1 className="fr-titulo">Minha <em>sacola</em></h1><Passos n={0} /></div>
    <div className="fr-compra-grade"><div>
      <section className="fr-painel">
        <div className="fr-linha"><h2 className="fr-titulo">Suas peças</h2><button type="button" className="fr-link" aria-expanded={editando} onClick={() => setEditando(!editando)}>{editando ? 'Concluir' : 'Editar'} <Pencil size={18} aria-hidden="true" /></button></div>
        {itens.map(i => <div className="fr-item" key={i.id}><Miniatura item={i} /><div><b><a href={`/produto?id=${i.product_id}`}>{nomeItem(i)}</a></b><span>{[variacaoCurta(i.variant), i.quantity > 1 && `${i.quantity} peças`].filter(Boolean).join(' · ')}</span>{!i.disponivel && <span className="fr-erro">{i.stock ? `Só ${i.stock} em estoque` : 'Indisponível no momento'}</span>}
          {(editando || !i.disponivel) && <span className="fr-editar"><button type="button" aria-label={`Diminuir ${nomeItem(i)}`} disabled={ocupado || i.quantity <= 1} onClick={() => quantidade(i, i.quantity - 1)}><Minus size={16} /></button><output>{i.quantity}</output><button type="button" aria-label={`Aumentar ${nomeItem(i)}`} disabled={ocupado || i.quantity >= i.stock} onClick={() => quantidade(i, i.quantity + 1)}><Plus size={16} /></button><button type="button" className="fr-link" disabled={ocupado} onClick={() => quantidade(i, 0)}><Trash2 size={16} aria-hidden="true" /> Remover</button></span>}</div><strong>{reais(centavos(i.price) * i.quantity)}</strong></div>)}
        <div className="fr-linha fr-destino"><b><Truck size={21} aria-hidden="true" /> {entrega.destino ? `Entrega em ${entrega.destino.city}, ${entrega.destino.state}` : 'Informe o CEP para ver a entrega'}</b>{entrega.destino && !trocarCep && <button type="button" className="fr-link" onClick={() => setTrocarCep(true)}>Alterar CEP <MapPin size={18} aria-hidden="true" /></button>}</div>
        {(!entrega.destino || trocarCep) && <form className="fr-cep" onSubmit={usarCep}><label htmlFor="cep-sacola">CEP</label><input id="cep-sacola" name="cep" inputMode="numeric" autoComplete="postal-code" required placeholder="00000-000" onInput={e => { e.currentTarget.value = mascaraCep(e.currentTarget.value); }} /><button type="submit" className="fr-link">Calcular</button></form>}
        {erroCep && <p className="fr-erro" role="alert">{erroCep}</p>}
        {entrega.destino && <OpcoesEntrega entrega={entrega} itens={itens} />}
      </section>
      <Elo className="fr-link fr-voltar" para={INICIO}>Continuar explorando <ArrowLeft size={18} aria-hidden="true" /></Elo>
    </div><aside className="fr-painel fr-resumo"><h2 className="fr-titulo">Resumo</h2><Linhas t={t} />{t.cartao > 0 && <p className="fr-nota">Você edita ou remove o cartão no pagamento.</p>}<Cupom cupom={cupom} setCupom={setCupom} />
      <Botao onClick={seguir}>Ir para pagamento</Botao>{previsao && <p className="fr-nota">Entrega prevista até {dataPorExtenso(previsao)}</p>}</aside></div>
  </main></>;
}

// ── 08 Pagamento ──────────────────────────────────────────────────────────

type Dados = Perfil & Endereco;
const mascaraFone = (v: string) => { const n = digitos(v).slice(0, 11); return n.length > 2 ? `(${n.slice(0, 2)}) ${n.slice(2)}` : n; };
const mascaraCpf = (v: string) => digitos(v).slice(0, 11).replace(/^(\d{3})(\d)/, '$1.$2').replace(/^(\d{3}\.\d{3})(\d)/, '$1.$2').replace(/^(\d{3}\.\d{3}\.\d{3})(\d)/, '$1-$2');
function faltando(d: Partial<Dados> | null) {
  const e: Record<string, string> = {};
  if (!d?.name || d.name.trim().split(/\s+/).length < 2) e.name = 'Informe nome e sobrenome.';
  if (!/^\S+@\S+\.\S+$/.test(d?.email || '')) e.email = 'Informe um e-mail válido.';
  if (!cpfValido(d?.cpf || '')) e.cpf = 'Confira os 11 números do CPF.';
  if (![10, 11].includes(digitos(d?.phone).length)) e.phone = 'Informe o telefone com DDD.';
  if (digitos(d?.zip_code).length !== 8) e.zip_code = 'Informe os 8 números do CEP.';
  if (!d?.street) e.street = 'Informe a rua.';
  if (!d?.number) e.number = 'Informe o número.';
  if (!d?.city) e.city = 'Informe a cidade.';
  if (!/^[A-Za-z]{2}$/.test(d?.state || '')) e.state = 'Use a sigla, como SP.';
  return e;
}
function FormularioEntrega({ inicial, enderecos, emailFixo, salvar }: { inicial: Partial<Dados>; enderecos: Endereco[]; emailFixo: boolean; salvar: (d: Dados, guardarEndereco: boolean) => Promise<void> }) {
  const [d, setD] = useState<any>({ ...inicial, phone: mascaraFone(inicial.phone || ''), cpf: mascaraCpf(inicial.cpf || '') });
  const [erros, setErros] = useState<Record<string, string>>({});
  const [guardarE, setGuardarE] = useState(true);
  const [ocupado, setOcupado] = useState(false);
  const campo = (nome: string, rotulo: string, auto: string, { mascara, ...extra }: any = {}) => <div className={`fr-campo fr-${nome}`}><label htmlFor={`e-${nome}`}>{rotulo}</label><input id={`e-${nome}`} value={d[nome] || ''} autoComplete={auto} aria-invalid={!!erros[nome]} aria-describedby={erros[nome] ? `erro-${nome}` : undefined} {...extra}
    onChange={async ev => { const v = mascara ? mascara(ev.target.value) : ev.target.value; setD((x: any) => ({ ...x, [nome]: v })); if (nome === 'zip_code' && digitos(v).length === 8) { const l = await buscarCep(v); if (l) setD((x: any) => ({ ...x, city: l.city, state: l.state, street: l.street || x.street, neighborhood: l.neighborhood || x.neighborhood })); } }} />{erros[nome] && <p className="fr-erro" id={`erro-${nome}`}>{erros[nome]}</p>}</div>;
  return <form className="fr-formulario" noValidate onSubmit={async e => {
    e.preventDefault();
    const limpo = { ...d, name: String(d.name || '').trim(), phone: digitos(d.phone), cpf: digitos(d.cpf), state: String(d.state || '').toUpperCase() };
    const f = faltando(limpo); setErros(f);
    if (Object.keys(f).length) { document.getElementById(`e-${Object.keys(f)[0]}`)?.focus(); return; }
    setOcupado(true);
    try { await salvar(limpo, guardarE); } catch (x: any) { setErros({ geral: x.message }); setOcupado(false); }
  }}>
    {enderecos.length > 0 && <div className="fr-campo"><label htmlFor="e-salvo">Endereço salvo</label><select id="e-salvo" value={d.id ?? ''} onChange={e => { const s = enderecos.find(x => String(x.id) === e.target.value); setD((x: any) => s ? { ...x, ...s } : { ...x, id: undefined, zip_code: '', street: '', number: '', complement: '', neighborhood: '', city: '', state: '' }); }}>{enderecos.map(e => <option key={e.id} value={String(e.id)}>{e.street}, {e.number} · {e.city}</option>)}<option value="">Outro endereço</option></select></div>}
    {campo('name', 'Nome e sobrenome', 'name')}{campo('email', 'E-mail', 'email', { type: 'email', readOnly: emailFixo })}{campo('cpf', 'CPF, para a nota fiscal', 'off', { inputMode: 'numeric', mascara: mascaraCpf })}{campo('phone', 'Telefone', 'tel-national', { inputMode: 'tel', mascara: mascaraFone })}
    {campo('zip_code', 'CEP', 'postal-code', { inputMode: 'numeric', mascara: mascaraCep })}{campo('street', 'Rua', 'address-line1')}{campo('number', 'Número', 'off')}{campo('complement', 'Complemento', 'address-line2')}{campo('neighborhood', 'Bairro', 'address-level3')}{campo('city', 'Cidade', 'address-level2')}{campo('state', 'UF', 'address-level1', { maxLength: 2 })}
    {!d.id && <label className="fr-incluir"><input type="checkbox" checked={guardarE} onChange={e => setGuardarE(e.target.checked)} /><span>Guardar este endereço</span></label>}
    {erros.geral && <p className="fr-erro" role="alert">{erros.geral}</p>}
    <Botao type="submit" disabled={ocupado}>{ocupado ? 'Salvando…' : 'Usar estes dados'}</Botao>
  </form>;
}

/** A dedicatória é escrita aqui, no pagamento. Só entra no total depois de salva. */
function EditorCartao({ fechar }: { fechar: () => void }) {
  const { cartao, rascunho, guardarRascunho, confirmarCartao, setAviso } = useLoja();
  const [texto, setTexto] = useState<Cartao>(cartao || rascunho);
  const [tentou, setTentou] = useState(false);
  const [cabe, setCabe] = useState(true);
  const erros: any = errosDoCartao(texto);
  if (!erros.message && !cabe) erros.message = 'O texto tem quebras de linha demais para o cartão. Junte algumas linhas para continuar.';
  useEffect(() => { document.getElementById('carta-recipient')?.focus(); }, []);
  const enviar = (e: any) => {
    e.preventDefault();
    setTentou(true);
    if (Object.keys(erros).length) { document.getElementById(`carta-${Object.keys(erros)[0]}`)?.focus(); return; }
    confirmarCartao(normalizarCartao(texto));
    setAviso(cartao ? 'Dedicatória atualizada. O valor do cartão continua R$ 7,00.' : 'Cartão incluído: R$ 7,00 no total do pedido.');
    fechar();
  };
  const campo = (c: keyof Cartao, rotulo: string, exemplo: string) => {
    const n = contar(texto[c]), limite = LIMITES[c], erro = (tentou || n > limite || (c === 'message' && !cabe)) && erros[c];
    const props = { id: `carta-${c}`, value: texto[c], placeholder: exemplo, 'aria-invalid': !!erro, 'aria-describedby': `ajuda-${c}`, onChange: (e: any) => { const novo = { ...texto, [c]: e.target.value }; setTexto(novo); if (!cartao) guardarRascunho(novo); } };
    return <div className="fr-campo"><div><label htmlFor={`carta-${c}`}>{rotulo}</label>{(c === 'message' || n > limite - 6) && <span className={n > limite ? 'fr-excesso' : ''} aria-hidden="true">{n} / {limite}</span>}</div>
      {c === 'message' ? <textarea rows={4} required {...props} /> : <input type="text" autoComplete="off" {...props} />}
      <p id={`ajuda-${c}`} className={erro ? 'fr-erro' : 'fr-oculto'} role={erro ? 'alert' : undefined}>{erro || `${c === 'message' ? 'Obrigatória' : 'Opcional'}. Até ${limite} caracteres.`}</p></div>;
  };
  return <div className="fr-editor"><form onSubmit={enviar} noValidate>
      {campo('recipient', 'Para quem é o presente?', 'Mãe')}{campo('message', 'Sua dedicatória', 'Hoje acendo uma vela por você.')}{campo('signature', 'Como você quer assinar?', 'Com amor, …')}
      <Botao type="submit">{cartao ? 'Salvar alterações' : 'Adicionar cartão por R$ 7,00'}</Botao>
      <p className="fr-nota">{cartao && 'Editar não gera outra cobrança. '}<button type="button" className="fr-link" onClick={fechar}>Cancelar</button></p>
    </form>
    <div className="fr-atelie" role="group" aria-label="Prévia do cartão"><Carta cartao={texto} aoAjustar={setCabe} /><p className="fr-papel"><MailOpen size={17} aria-hidden="true" /> Papel marfim · 10 × 15 cm</p></div>
  </div>;
}

export function Pagamento() {
  const { usuario, registrado, itens, erroSacola, abrirSacola, cartao, removerCartao, temElegivel, concluirCartao, setAviso } = useLoja();
  useTitulo('Finalizar compra');
  const entrega = useEntrega(itens);
  const [dados, setDados] = useState<Partial<Dados> | null>(null);
  const [enderecos, setEnderecos] = useState<Endereco[]>([]);
  const [editar, setEditar] = useState(false);
  const [escrevendo, setEscrevendo] = useState(false);
  const [forma, setForma] = useState<'pix' | 'cartao'>('pix');
  const [saldo, setSaldo] = useState(0);
  const [creditos, setCreditos] = useState(0);
  const [salvos, setSalvos] = useState<any[]>([]);
  const [cupom, setCupom] = useState<any>(() => recuperar('freo_active_coupon'));
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<any>('');
  const trava = useRef(false);
  const { mudar, destino } = entrega;
  useEffect(() => {
    if (usuario === null) { navegar('/religioso/sacola', true); return; }
    if (!usuario) return;
    void mercadoPago().catch(() => { /* só é necessário para o cartão de crédito */ });
    void Promise.all([carregarPerfil(usuario), carregarEnderecos(usuario), saldoCreditos(usuario), cartoesSalvos(usuario)]).then(([perfil, lista, s, c]) => {
      const cep = digitos(recuperar<Destino>(DESTINO)?.cep);
      const doCep = lista.find(e => digitos(e.zip_code) === cep);
      const usado = recuperar<any>('freo_religioso_endereco');
      const escolhido = (usado?.dono === usuario.id && digitos(usado.zip_code) === cep ? usado : null) || doCep || (cep ? null : lista[0]);
      const lugar = recuperar<Destino>(DESTINO);
      const juntos = { ...perfil, ...(escolhido || (lugar ? { zip_code: lugar.cep, city: lugar.city, state: lugar.state } : {})) } as Partial<Dados>;
      setDados(juntos); setEnderecos(lista); setSaldo(s); setSalvos(c);
      setEditar(Object.keys(faltando(juntos)).length > 0);
    }).catch(() => setErro('Não foi possível carregar seus dados. Recarregue a página.'));
  }, [usuario]);
  // O frete segue o endereço confirmado, e não só o CEP digitado na sacola.
  useEffect(() => {
    if (!dados || editar || !dados.zip_code || !dados.state) return;
    if (digitos(destino?.cep) !== digitos(dados.zip_code) || destino?.state !== dados.state) mudar({ cep: dados.zip_code, city: dados.city!, state: dados.state });
  }, [dados, editar, destino, mudar]);
  const iniciado = useRef(false);
  useEffect(() => { if (itens?.length && !iniciado.current) iniciado.current = evento('begin_checkout', { currency: 'BRL', value: itens.reduce((s, i) => s + i.price * i.quantity, 0), items: itensMedicao(itens) }); }, [itens]);

  const topo = <Topo seguro />;
  if (erroSacola) return <>{topo}<main id="conteudo"><Vazio titulo="Não conseguimos abrir sua sacola." texto={erroSacola}><Botao onClick={abrirSacola}>Tentar novamente</Botao></Vazio></main></>;
  if (!itens || !dados) return <>{topo}<main id="conteudo">{erro ? <Vazio titulo="Algo não carregou." texto={erro} /> : <Carregando texto="Preparando o pagamento…" />}</main></>;
  if (!itens.length && !ocupado) return <>{topo}<main id="conteudo"><Vazio titulo="Sua sacola está vazia." texto="Se você acabou de comprar, seu pedido está na sua conta."><Botao para={registrado ? '/religioso/conta?aba=pedidos' : '/religioso/pecas'}>{registrado ? 'Ver meus pedidos' : 'Ver as peças'}</Botao></Vazio></main></>;

  const { escolhido } = entrega;
  const t = calcularTotais({ itens, frete: escolhido ? centavos(escolhido.price) : null, cartao, cupom, creditos });
  const previsao = escolhido && previsaoEntrega(maiorPreparo(itens), escolhido.days);
  const festa = celebracaoDaPeca(itens.find(elegivel)?.product_name || '');
  const dia = festa && proximaData(festa);
  const chegaAntes = previsao && dia && previsao < dia && dia.getTime() - previsao.getTime() < 120 * 864e5;
  // Uma dedicatória aberta e não salva não pode ficar de fora sem a pessoa perceber.
  const pronto = !editar && !escrevendo && !!escolhido && !entrega.calculando && itens.every(i => i.disponivel) && !Object.keys(faltando(dados)).length;
  const comprar = async (dadosForma: any) => {
    if (trava.current) throw new Error('Pagamento em processamento.');
    if (!pronto) { const m = escrevendo ? 'Salve ou cancele a dedicatória para continuar.' : 'Confirme os dados de entrega para continuar.'; setErro(m); throw new Error(m); }
    trava.current = true; setOcupado(true); setErro('');
    try {
      const r = await pagar({ usuario: usuario!, perfil: dados as Perfil, endereco: dados as Endereco, itens, frete: escolhido!, cartao: temElegivel ? cartao : null, cupom, creditos: t.creditos, base: t.base, total: t.total }, dadosForma);
      // Recusado: a sacola e a dedicatória ficam como estavam, para uma nova tentativa.
      if (r.status === 'rejected') throw new Error('Pagamento não aprovado. Nada foi cobrado. Confira os dados ou escolha outra forma de pagamento.');
      concluirCartao();
      navegar(`/religioso/pedido?id=${r.id}`);
      void abrirSacola();
    } catch (e: any) { setErro(e instanceof ErroDepoisDoEnvio ? e : e.message); trava.current = false; setOcupado(false); throw e; }
  };
  const avisoErro = erro && <p className="fr-erro" role="alert">{erro.message || erro}{erro.pedido && <> <Elo className="fr-link" para={`/religioso/pedido?id=${erro.pedido}`}>Ver o pedido</Elo></>}</p>;
  return <>{topo}<main id="conteudo" className="fr-compra fr-faixa">
    <div className="fr-linha"><h1 className="fr-titulo">Finalizar <em>compra</em></h1><Passos n={editar ? 1 : 2} /></div>
    <div className="fr-compra-grade"><div>
      <section className="fr-painel"><div className="fr-linha"><h2 className="fr-titulo">Entrega do presente</h2>{!editar && <button type="button" className="fr-link" disabled={ocupado} onClick={() => setEditar(true)}>Editar <Pencil size={18} aria-hidden="true" /></button>}</div>
        {editar ? <FormularioEntrega inicial={dados} enderecos={enderecos} emailFixo={registrado} salvar={async (d, guardarE) => {
          await salvarPerfil(usuario!, { name: d.name, email: d.email, phone: d.phone, cpf: d.cpf });
          if (guardarE && !d.id) { await salvarEndereco(usuario!, d, !enderecos.length); setEnderecos(await carregarEnderecos(usuario!)); }
          guardar('freo_religioso_endereco', { dono: usuario!.id, id: d.id, zip_code: d.zip_code, street: d.street, number: d.number, complement: d.complement, neighborhood: d.neighborhood, city: d.city, state: d.state });
          setDados(d); setEditar(false); setErro('');
        }} /> : <><p className="fr-endereco"><MapPin size={21} aria-hidden="true" /><span><b>{dados.name}</b>{dados.street}, {dados.number}{dados.complement && ` · ${dados.complement}`} · {dados.city}, {dados.state}</span></p><OpcoesEntrega entrega={entrega} itens={itens} />
          {chegaAntes && <p className="fr-notificacao"><Gift size={21} aria-hidden="true" /><span>Chegada prevista antes {festa!.nome.startsWith('Festa') ? 'da ' : 'de '}{festa!.nome}, em {dataPorExtenso(dia!)}.</span></p>}</>}
      </section>
      {temElegivel && <section className="fr-painel"><div className="fr-linha"><h2 className="fr-titulo">Cartão com dedicatória</h2>{cartao && !escrevendo && <button type="button" className="fr-link" disabled={ocupado} onClick={() => setEscrevendo(true)}>Editar dedicatória <Pencil size={18} aria-hidden="true" /></button>}</div>
        {!cartao && !escrevendo && <p className="fr-nota">Opcional. Um cartão impresso, com as suas palavras, acompanha o pedido.</p>}
        <label className="fr-incluir"><input type="checkbox" checked={!!cartao || escrevendo} disabled={ocupado} onChange={() => { if (cartao) { removerCartao(); setAviso('Cartão removido: R$ 7,00 a menos no total.'); } setEscrevendo(!cartao && !escrevendo); }} /><span>Incluir cartão com dedicatória (+ R$ 7,00)</span></label>
        {escrevendo ? <EditorCartao fechar={() => setEscrevendo(false)} /> : cartao && <Lembrete cartao={cartao} />}
      </section>}
      <section className="fr-painel"><h2 className="fr-titulo">Forma de pagamento</h2>
        <div className="fr-formas" role="radiogroup" aria-label="Forma de pagamento">
          <label className={forma === 'pix' ? 'fr-marcada' : ''}><input type="radio" name="forma" checked={forma === 'pix'} disabled={ocupado} onChange={() => setForma('pix')} /><QrCode size={21} aria-hidden="true" /><span><b>Pix</b>O QR Code aparece na próxima etapa.</span></label>
          <label className={forma === 'cartao' ? 'fr-marcada' : ''}><input type="radio" name="forma" checked={forma === 'cartao'} disabled={ocupado} onChange={() => setForma('cartao')} /><CreditCard size={21} aria-hidden="true" /><span><b>Cartão de crédito</b></span></label>
        </div>
        {forma === 'cartao' && (pronto && t.total > 0 ? <PagarComCartao key={t.total} total={t.total} dados={dados as Dados} salvos={salvos} convidado={!registrado} comprar={comprar} /> : <p className="fr-nota">{escrevendo ? 'Salve ou cancele a dedicatória para abrir os dados do cartão.' : 'Confirme a entrega para abrir os dados do cartão.'}</p>)}
        {saldo > 0 && <div className="fr-creditos"><label htmlFor="creditos">Usar Créditos Freo <small>{saldo} disponíveis · 10 créditos valem R$ 1,00</small></label><input id="creditos" type="number" inputMode="numeric" min={0} max={Math.min(saldo, t.maxCreditos)} value={creditos || ''} placeholder="0" disabled={ocupado} onChange={e => setCreditos(Math.max(0, Math.min(saldo, Math.floor(Number(e.target.value) || 0))))} /></div>}
      </section>
      <Elo className="fr-link fr-voltar" para="/religioso/sacola">Voltar à sacola <ArrowLeft size={18} aria-hidden="true" /></Elo>
    </div><aside className="fr-painel fr-resumo"><h2 className="fr-titulo">Seu presente</h2>
      {itens.map(i => <div className="fr-item" key={i.id}><Miniatura item={i} /><div><b>{nomeItem(i)}</b><span>{[variacaoCurta(i.variant), i.quantity > 1 && `${i.quantity} peças`].filter(Boolean).join(' · ')}</span></div><strong>{reais(centavos(i.price) * i.quantity)}</strong></div>)}
      <Linhas t={t} />{!ocupado && <Cupom cupom={cupom} setCupom={setCupom} />}
      {forma === 'pix' || t.total === 0 ? <Botao disabled={!pronto || ocupado} icone={<QrCode size={19} aria-hidden="true" />} onClick={() => comprar({ payment_method_id: 'pix' }).catch(() => { /* o erro aparece abaixo */ })}>{ocupado ? 'Preparando seu pedido…' : t.total === 0 ? 'Finalizar com créditos' : `Gerar Pix de ${reais(t.total)}`}</Botao> : <p className="fr-nota">Confirme o pagamento de {reais(t.total)} nos dados do cartão.</p>}
      {escrevendo && <p className="fr-nota">Salve ou cancele a dedicatória para pagar.</p>}{avisoErro}{previsao && <p className="fr-nota">Entrega prevista até {dataPorExtenso(previsao)}</p>}</aside></div>
  </main></>;
}
function PagarComCartao({ total, dados, salvos, convidado, comprar }: { total: number; dados: Dados; salvos: any[]; convidado: boolean; comprar: (f: any) => Promise<void> }) {
  const [salvo, setSalvo] = useState<any>(salvos[0] || null);
  const [erro, setErro] = useState('');
  const [aberto, setAberto] = useState(false);
  const acao = useRef(comprar);
  acao.current = comprar;
  useEffect(() => {
    if (salvo) return;
    let controle: any, vivo = true;
    setAberto(false); setErro('');
    void mercadoPago().then(async mp => {
      if (!vivo) return;
      const [nome, ...resto] = dados.name.split(/\s+/);
      controle = await mp.bricks().create('payment', 'fr-brick', {
        initialization: { amount: total / 100, payer: { firstName: nome, lastName: resto.join(' '), email: dados.email, identification: { type: 'CPF', number: '' }, address: { zipCode: digitos(dados.zip_code), streetName: dados.street, streetNumber: dados.number, neighborhood: dados.neighborhood || '', city: dados.city, federalUnit: dados.state } } },
        customization: { paymentMethods: { creditCard: 'all', debitCard: 'all', maxInstallments: 12 }, visual: { hideFormTitle: true, style: { theme: 'default', customVariables: { baseColor: '#692231', baseColorFirstVariant: '#501525', baseColorSecondVariant: '#501525', textPrimaryColor: '#321d1b', textSecondaryColor: '#726059', formBackgroundColor: '#fffdf9', outlinePrimaryColor: '#692231' } } } },
        callbacks: {
          onReady: () => vivo && setAberto(true),
          onSubmit: async ({ formData }: any) => { if (!convidado) await salvarCartaoCredito(formData.token || null); await acao.current(formData); },
          onError: () => vivo && setErro('Confira os dados do cartão.'),
        },
      });
      if (!vivo) controle?.unmount?.();
    }).catch(e => vivo && setErro(e.message));
    return () => { vivo = false; controle?.unmount?.(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [salvo, total]);
  if (salvo) return <form className="fr-cartao-salvo" onSubmit={async e => {
    e.preventDefault(); setErro('');
    const cvv = digitos(new FormData(e.currentTarget).get('cvv'));
    if (cvv.length < 3) { setErro('Informe o código de segurança.'); return; }
    try {
      const token = await (await mercadoPago()).createCardToken({ cardId: salvo.mp_card_id, securityCode: cvv });
      if (!token?.id) throw new Error('Código inválido ou cartão recusado.');
      await comprar({ token: token.id, payment_method_id: salvo.payment_method, installments: 1, payer: { type: 'customer', id: salvo.mp_customer_id } });
    } catch (x: any) { setErro(x.message || 'Não foi possível usar este cartão.'); }
  }}>
    <label>Cartão<select value={String(salvo.id)} onChange={e => setSalvo(salvos.find(c => String(c.id) === e.target.value) || null)}>{salvos.map(c => <option key={c.id} value={String(c.id)}>{String(c.payment_method || 'Cartão').toUpperCase()} final {c.last_four || c.last4 || '••••'}</option>)}<option value="">Usar outro cartão</option></select></label>
    <label>Código de segurança<input name="cvv" inputMode="numeric" autoComplete="cc-csc" maxLength={4} required /></label><Botao type="submit">Pagar {reais(total)}</Botao>{erro && <p className="fr-erro" role="alert">{erro}</p>}</form>;
  return <div className="fr-brick">{!aberto && !erro && <p className="fr-nota" role="status">Abrindo os dados do cartão…</p>}{erro && <p className="fr-erro" role="alert">{erro}</p>}<div id="fr-brick" />{salvos.length > 0 && <button type="button" className="fr-link" onClick={() => setSalvo(salvos[0])}>Usar cartão salvo</button>}</div>;
}

// ── 09 Confirmação ────────────────────────────────────────────────────────

const lerEndereco = (p: any) => { try { return typeof p.shipping_address === 'string' ? JSON.parse(p.shipping_address) : p.shipping_address; } catch { return null; } };
export const numeroPedido = (id: any) => String(id).slice(-6).toUpperCase();
export function resumoPedido(p: any, produtos: any[] | null) {
  const itens: any[] = Array.isArray(p.items) ? p.items : [];
  const preparo = Math.max(1, ...itens.map(i => Number(produtos?.find(x => String(x.id) === String(i.product_id))?.preparation_days) || 1));
  return { itens, endereco: lerEndereco(p), previsao: previsaoEntrega(preparo, p.frete_prazo, new Date(p.created_at)), festa: celebracaoDaPeca(itens.map(i => i.product_name).join(' ')) };
}
export function Pedido({ id }: { id: string }) {
  const { usuario, registrado, produtos, setAviso } = useLoja();
  const [p, setP] = useState<any>(undefined);
  const [erro, setErro] = useState('');
  const situacao = p ? situacaoPedido(p) : '';
  useTitulo(situacao === 'confirmado' ? 'Pagamento confirmado' : 'Meu pedido');
  const abrir = useCallback(async () => { try { setP(await carregarPedido(id)); setErro(''); } catch (e: any) { setErro(e.message); } }, [id]);
  useEffect(() => { if (usuario === undefined) return; setP(undefined); void abrir(); }, [abrir, usuario]);
  useEffect(() => {
    if (situacao !== 'pendente') return;
    let vezes = 0;
    const t = setInterval(() => { if (++vezes > 180) clearInterval(t); else if (!document.hidden) void abrir(); }, 5000);
    return () => clearInterval(t);
  }, [situacao, abrir]);
  useEffect(() => {
    if (!p || situacao !== 'confirmado') return;
    const chave = `freo_religioso_medido_${p.id}`;
    const medir = () => { if (!localStorage.getItem(chave) && evento('purchase', { transaction_id: String(p.id), value: Number(p.total) || 0, currency: 'BRL', items: itensMedicao(p.items) })) guardar(chave, 1); };
    // Só a compra recém-paga é medida; abrir um pedido antigo não conta outra venda.
    if (Date.now() - new Date(p.created_at).getTime() < 864e5) medir();
    addEventListener('ff_consent_update', medir);
    return () => removeEventListener('ff_consent_update', medir);
  }, [p, situacao]);
  const topo = <Topo seguro />;
  if (erro && !p) return <>{topo}<main id="conteudo"><Vazio titulo="Não conseguimos abrir o pedido." texto={erro}><Botao onClick={abrir}>Tentar novamente</Botao></Vazio></main></>;
  if (p === undefined || usuario === undefined) return <>{topo}<main id="conteudo"><Carregando texto="Conferindo o pagamento…" /></main></>;
  if (!p) return <>{topo}<main id="conteudo"><Vazio titulo="Pedido não encontrado." texto={registrado ? 'Ele pode pertencer a outra conta.' : 'Entre na conta usada na compra.'}><Botao para={registrado ? '/religioso/conta?aba=pedidos' : `/religioso/entrar?volta=${encodeURIComponent(`/religioso/pedido?id=${id}`)}`}>{registrado ? 'Ver meus pedidos' : 'Entrar na minha conta'}</Botao></Vazio></main></>;
  const { itens, endereco, previsao, festa } = resumoPedido(p, produtos);
  const nome = String(p.customer_name || '').split(' ')[0];
  const pecas = itens.length === 1 ? `a peça ${tituloCurto(itens[0].product_name)}` : `as ${itens.length} peças do seu pedido`;
  const subtotal = itens.reduce((s, i) => s + centavos(i.price) * (Number(i.quantity) || 1), 0), frete = centavos(p.frete_valor);
  const valorCartao = p.cartao ? p.cartao.unit_price_cents * p.cartao.quantity : 0;
  const abatido = subtotal + frete + valorCartao - centavos(p.total);
  const copiar = async () => { try { await navigator.clipboard.writeText(p.pix_qr_code); setAviso('Código Pix copiado.'); } catch { setAviso('Selecione o código e copie manualmente.'); } };
  return <>{topo}<main id="conteudo" className="fr-confirmacao fr-faixa">
    <figure><img src="/religioso/capa-aparecida.webp" alt="Imagem de Nossa Senhora Aparecida à luz de velas" /><figcaption><Etiqueta>{festa ? <>{dataPorExtenso(proximaData(festa))} &nbsp;/&nbsp; {festa.nome}</> : 'Freo Figures Religioso'}</Etiqueta></figcaption></figure>
    <div className="fr-obrigado" aria-live="polite">
      {situacao === 'confirmado' && <><Etiqueta icone={<CircleCheck size={19} aria-hidden="true" />}>Pagamento confirmado</Etiqueta><h1 className="fr-titulo">Vamos preparar <em>seu presente.</em></h1><p>{nome ? `${nome}, vamos` : 'Vamos'} preparar {pecas}{p.cartao ? ' e incluir o cartão com a sua dedicatória' : ''}.</p></>}
      {situacao === 'pendente' && <><Etiqueta icone={<Clock3 size={19} aria-hidden="true" />}>Aguardando pagamento</Etiqueta><h1 className="fr-titulo">Falta só <em>o pagamento.</em></h1>{p.pix_qr_code ? <><p>Abra o aplicativo do seu banco e pague com o QR Code ou com o código. Esta página avisa quando o pagamento for confirmado.</p>
        <div className="fr-pix">{p.pix_qr_code_base64 && <img src={`data:image/png;base64,${p.pix_qr_code_base64}`} alt="QR Code do Pix" width="176" height="176" />}<div><label htmlFor="pix">Pix copia e cola</label><textarea id="pix" readOnly rows={3} value={p.pix_qr_code} onFocus={e => e.target.select()} /><Botao onClick={copiar} icone={<Copy size={18} aria-hidden="true" />}>Copiar código</Botao></div></div></> : <p>Estamos aguardando a resposta do pagamento. Esta página se atualiza sozinha.</p>}</>}
      {situacao === 'recusado' && <><Etiqueta icone={<CircleAlert size={19} aria-hidden="true" />}>Pagamento não aprovado</Etiqueta><h1 className="fr-titulo">Este pagamento <em>não foi concluído.</em></h1><p>Nada foi preparado para este pedido. Você pode voltar à sacola e tentar outra forma de pagamento.</p></>}
      {p.cartao && <Lembrete cartao={p.cartao} preco={p.cartao.unit_price_cents} />}
      <details className="fr-composicao"><summary><span>Total do pedido {numeroPedido(p.id)}</span><b>{reais(centavos(p.total))}</b></summary><dl className="fr-contas">{itens.map((i, n) => <div key={n}><dt>{i.quantity > 1 && `${i.quantity} × `}{tituloCurto(i.product_name)}</dt><dd>{reais(centavos(i.price) * (Number(i.quantity) || 1))}</dd></div>)}<div><dt>Entrega</dt><dd>{frete ? reais(frete) : 'Grátis'}</dd></div>{p.cartao && <div><dt>Cartão com dedicatória</dt><dd>{reais(valorCartao)}</dd></div>}{abatido > 0 && <div><dt>Descontos e créditos</dt><dd>− {reais(abatido)}</dd></div>}</dl></details>
      {situacao !== 'recusado' && (previsao || endereco) && <p className="fr-notificacao fr-previsao"><CalendarDays size={21} aria-hidden="true" /><span>{[previsao && situacao === 'confirmado' ? `Entrega prevista até ${dataPorExtenso(previsao)}` : 'Entrega', endereco?.city && `${endereco.city}, ${endereco.state}`].filter(Boolean).join(' · ')}</span></p>}
      {p.tracking_url && /^https?:\/\//.test(p.tracking_url) && <p><a className="fr-link" href={p.tracking_url} target="_blank" rel="noreferrer">Rastrear entrega <ArrowUpRight size={17} aria-hidden="true" /></a></p>}
      {situacao === 'recusado' ? <Botao para="/religioso/sacola">Voltar à sacola</Botao> : registrado ? <Botao para="/religioso/conta">Acompanhar meu presente</Botao> : situacao === 'confirmado' && <p className="fr-nota">Guarde o número {numeroPedido(p.id)}. Os avisos vão para {p.customer_email}.</p>}
    </div>
  </main></>;
}
