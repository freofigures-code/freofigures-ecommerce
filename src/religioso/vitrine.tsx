import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, ArrowUpRight, CalendarDays, ChevronRight, Expand, Gift, MailOpen, Minus, Plus, ShoppingBag, SlidersHorizontal } from 'lucide-react';
import { CELEBRACOES, LIMITES, buscarPecas, celebracao, celebracaoDaPeca, centavos, contar, dataPorExtenso, ehLembranca, errosDoCartao, gruposDeVariacao, menorPreco, nomeDoMes, normalizarCartao, pecasDaCelebracao, precoBase, precoUnitario, previsaoEntrega, proximaData, reais, tituloComDestaque, tituloCurto } from './logic.mjs';
import { adicionarPeca, calcularFretes, buscarCep, carregarAvaliacoes, carregarProduto, imagens, type Cartao, type Frete } from './api';
import { Botao, Carregando, Carta, Elo, Estrela, Etiqueta, Favorito, Foto, INICIO, Janela, Rodape, Topo, Vazio, navegar, useLoja, useTitulo } from './base';

const colecao = (slug: string) => `/religioso/pecas?festa=${slug}`;
const preco = (p: any) => { const m = menorPreco(p); return `${m.varia ? 'a partir de ' : ''}${reais(centavos(m.valor))}`; };
const etiquetaPeca = (p: any) => { const c = celebracaoDaPeca(p.title); return c ? [c.etiqueta, c.nome].filter(Boolean).join(' · ') : 'Fé e devoção'; };
const estoque = (p: any) => Number(p.stock) > 0;

export function CartaoPeca({ p, nome }: { p: any; nome?: string }) {
  return <article className="fr-peca">
    <div className="fr-arco"><Elo para={`/produto?id=${p.id}`} tabIndex={-1} aria-hidden="true"><Foto src={imagens(p)[0]} loading="lazy" /></Elo><Favorito produto={p} /></div>
    <p className="fr-etiqueta">{etiquetaPeca(p)}</p>
    <h3><Elo para={`/produto?id=${p.id}`} title={p.title}>{nome || tituloCurto(p.title)}</Elo></h3>
    <p className="fr-preco"><b>{preco(p)}</b>{estoque(p) ? <ArrowUpRight size={19} aria-hidden="true" /> : <span>Esgotada</span>}</p>
  </article>;
}
function FalhaCatalogo() {
  const { abrirCatalogo } = useLoja();
  return <Vazio titulo="Não conseguimos abrir as peças." texto="Confira sua conexão e tente de novo."><Botao onClick={abrirCatalogo}>Tentar novamente</Botao></Vazio>;
}

// ── 01 Início ─────────────────────────────────────────────────────────────

const CAPAS = [
  { festa: 'padroeira', tag: ['12 de outubro', 'Festa da Padroeira'], titulo: ['Sob o manto', 'da Mãe.'], texto: 'Imagens e lembranças para celebrar Nossa Senhora Aparecida em família e em comunidade.', acao: 'Ver coleção da Padroeira', foto: '/religioso/capa-aparecida.webp' },
  { festa: 'arcanjos', tag: ['29 de setembro', 'Santos Arcanjos'], titulo: ['Sob a guarda', 'de São Miguel.'], texto: 'Imagens do Arcanjo para a entrada de casa e o cantinho de oração.', acao: 'Ver coleção dos Arcanjos', foto: '/religioso/sao-miguel.webp' },
  { festa: 'natal', tag: ['25 de dezembro', 'Natal'], titulo: ['Uma noite', 'em Belém.'], texto: 'Presépios e imagens da Sagrada Família para reunir quem você ama.', acao: 'Ver coleção de Natal', foto: '/religioso/presepio.webp' },
];
const EXEMPLO = { recipient: 'Mãe,', message: 'ainda lembro da primeira vez que acendemos uma vela juntas. Hoje, acendo uma por você.', signature: 'Com amor, Marina' };

export function Inicio() {
  const { produtos, erroCatalogo } = useLoja();
  const [n, setN] = useState(0);
  useTitulo('Imagens e lembranças');
  const capa = CAPAS[n], mover = (d: number) => setN((n + d + CAPAS.length) % CAPAS.length);
  const vitrine = useMemo(() => {
    const usados = new Set();
    return ['padroeira', 'arcanjos', 'natal', 'pentecostes'].flatMap(slug => {
      const c = celebracao(slug)!;
      const opcoes = pecasDaCelebracao(produtos || [], c).filter(p => !usados.has(p.id));
      const p = opcoes.find(estoque) || opcoes[0];
      if (!p) return [];
      usados.add(p.id);
      return [p];
    });
  }, [produtos]);
  return <><Topo ativo="Início" /><main id="conteudo">
    <section className={`fr-abertura fr-capa-${capa.festa}`} aria-label="Celebrações em destaque" aria-roledescription="carrossel">
      <img className="fr-fundo" src={capa.foto} alt="" fetchPriority="high" />
      <div className="fr-abertura-texto fr-faixa" aria-live="polite">
        <Etiqueta>{capa.tag[0]} &nbsp;/&nbsp; {capa.tag[1]}</Etiqueta>
        <h1 className="fr-titulo">{capa.titulo[0]}<br /><em>{capa.titulo[1]}</em></h1>
        <p>{capa.texto}</p>
        <Botao claro para={colecao(capa.festa)}>{capa.acao}</Botao>
      </div>
      <div className="fr-passagem fr-faixa">
        <div className="fr-pontos">{CAPAS.map((c, i) => <button key={c.festa} type="button" aria-label={`Mostrar ${c.tag[1]}`} aria-current={i === n} onClick={() => setN(i)}>{i === n ? <Estrela /> : <i />}</button>)}</div>
        <div><button type="button" aria-label="Celebração anterior" onClick={() => mover(-1)}><ArrowLeft size={19} /></button><button type="button" aria-label="Próxima celebração" onClick={() => mover(1)}><ArrowRight size={19} /></button></div>
      </div>
    </section>
    <section className="fr-colecao fr-faixa">
      <span className="fr-joia" aria-hidden="true"><Estrela /></span>
      <div className="fr-linha"><h2 className="fr-titulo">Peças para cada <em>celebração</em></h2><Elo className="fr-link" para="/religioso/pecas">Ver tudo <ArrowRight size={18} aria-hidden="true" /></Elo></div>
      {erroCatalogo ? <FalhaCatalogo /> : !produtos ? <Carregando texto="Buscando as peças…" /> : vitrine.length ? <div className="fr-grade">{vitrine.map(p => <CartaoPeca key={p.id} p={p} />)}</div> : <Vazio titulo="Novas peças em breve." />}
    </section>
    <section className="fr-convite fr-faixa">
      <div><Etiqueta>Cartão com dedicatória · R$ 7,00</Etiqueta><h2 className="fr-titulo">O que você diria <em>se estivesse lá?</em></h2><p>Escreva uma lembrança. Ela vai junto com a imagem, em um cartão impresso para quem você ama.</p><Botao claro para="/religioso/dedicatoria">Escrever minha mensagem</Botao></div>
      <div className="fr-postal"><Carta cartao={EXEMPLO} /></div>
    </section>
  </main><Rodape /></>;
}

// ── 02 Festas ─────────────────────────────────────────────────────────────

export function Festas() {
  useTitulo('Festas religiosas');
  const [mes, setMes] = useState('');
  const comDatas = CELEBRACOES.map(c => ({ ...c, proxima: proximaData(c) }));
  const noMes = (c: any) => mes === '' || c.proxima.getMonth() === Number(mes);
  const [padroeira, ...outras] = comDatas;
  const lista = outras.filter(noMes), destaque = noMes(padroeira);
  return <><Topo ativo="Festas" /><main id="conteudo" className="fr-festas fr-faixa">
    <Etiqueta icone={<CalendarDays size={18} aria-hidden="true" />}>Calendário de celebrações</Etiqueta>
    <div className="fr-linha"><h1 className="fr-titulo">Festas <em>religiosas</em></h1><Elo className="fr-link" para="/religioso/pecas">Ver todas as peças <ArrowRight size={18} aria-hidden="true" /></Elo></div>
    {destaque && <section className="fr-painel-festa"><img className="fr-fundo" src="/religioso/capa-aparecida.webp" alt="" /><div><Etiqueta>12 de outubro</Etiqueta><h2 className="fr-titulo">Festa da <em>Padroeira</em></h2><p>Para a novena, a procissão e o altar de casa.</p><Botao claro para={colecao('padroeira')}>Escolher uma lembrança</Botao></div></section>}
    <div className="fr-linha fr-outras"><h2 className="fr-titulo">{mes === '' ? 'Outras celebrações' : `Celebrações de ${nomeDoMes(Number(mes))}`}</h2>
      <label className="fr-link fr-filtro"><span>{mes === '' ? 'Filtrar por mês' : nomeDoMes(Number(mes))}</span><SlidersHorizontal size={18} aria-hidden="true" /><select aria-label="Filtrar por mês" value={mes} onChange={e => setMes(e.target.value)}><option value="">Todos os meses</option>{Array.from({ length: 12 }, (_, i) => <option key={i} value={i}>{nomeDoMes(i)}</option>)}</select></label></div>
    <div className="fr-eventos" aria-live="polite">{lista.map(c => <Elo key={c.slug} para={colecao(c.slug)} className="fr-evento"><Foto src={c.foto} /><div><p className="fr-etiqueta">{c.movel ? `Data móvel · ${dataPorExtenso(c.proxima)}` : dataPorExtenso(c.proxima)}</p><h3>{c.nome}</h3><p>{c.texto}</p><span className="fr-link">Ver coleção <ArrowRight size={17} aria-hidden="true" /></span></div></Elo>)}
      {!lista.length && !destaque && <p className="fr-nota">Ainda não temos uma celebração cadastrada neste mês.</p>}</div>
    <section className="fr-faixa-cartao"><Estrela /><b>Cartão com dedicatória por R$ 7,00</b><Elo className="fr-link" para="/religioso/dedicatoria">Escrever uma dedicatória <ArrowRight size={17} aria-hidden="true" /></Elo></section>
  </main><Rodape /></>;
}

// ── Coleções ──────────────────────────────────────────────────────────────

export function Pecas({ busca }: { busca: URLSearchParams }) {
  const { produtos, erroCatalogo } = useLoja();
  const festa = celebracao(busca.get('festa') || ''), tipo = busca.get('tipo'), termo = busca.get('busca')?.trim() || '';
  let lista = produtos || [];
  if (festa) lista = pecasDaCelebracao(lista, festa);
  if (tipo === 'imagens') lista = lista.filter(p => !ehLembranca(p));
  if (tipo === 'lembrancas') lista = lista.filter(ehLembranca);
  if (termo) lista = buscarPecas(lista, termo);
  lista = [...lista].sort((a, b) => Number(estoque(b)) - Number(estoque(a)));
  const titulo = termo ? 'Resultado da busca' : festa ? festa.nome : tipo === 'imagens' ? 'Imagens' : tipo === 'lembrancas' ? 'Lembranças' : 'Todas as peças';
  useTitulo(titulo);
  return <><Topo ativo={termo ? undefined : festa ? 'Festas' : tipo === 'imagens' ? 'Imagens' : tipo === 'lembrancas' ? 'Lembranças' : undefined} /><main id="conteudo" className="fr-lista fr-faixa">
    <Etiqueta>{festa ? dataPorExtenso(proximaData(festa)) : 'Freo Figures Religioso'}</Etiqueta>
    <div className="fr-linha"><h1 className="fr-titulo">{festa && festa.nome !== festa.destaque ? <>{festa.nome.replace(festa.destaque, '')}<em>{festa.destaque}</em></> : <em>{titulo}</em>}</h1>{produtos && <span className="fr-nota">{termo && `“${termo}” · `}{lista.length} {lista.length === 1 ? 'peça' : 'peças'}</span>}</div>
    {erroCatalogo ? <FalhaCatalogo /> : !produtos ? <Carregando texto="Buscando as peças…" /> : lista.length ? <div className="fr-grade">{lista.map(p => <CartaoPeca key={p.id} p={p} />)}</div>
      : <Vazio titulo="Nenhuma peça por aqui." texto={termo ? 'Tente o nome do santo ou da celebração.' : 'Esta coleção está sendo preparada.'}><Botao para="/religioso/pecas">Ver todas as peças</Botao></Vazio>}
  </main><Rodape /></>;
}

// ── 03 Produto ────────────────────────────────────────────────────────────

export function Produto({ id }: { id: string }) {
  const { abrirSacola, setAviso, temElegivel, cartao } = useLoja();
  const [p, setP] = useState<any>(undefined);
  const [erro, setErro] = useState('');
  const [foto, setFoto] = useState(0);
  const [ampliar, setAmpliar] = useState(false);
  const [escolhas, setEscolhas] = useState<string[]>([]);
  const [qtd, setQtd] = useState(1);
  const [salvando, setSalvando] = useState(false);
  const [adicionada, setAdicionada] = useState(false);
  const [avaliacoes, setAvaliacoes] = useState<any[]>([]);
  const abrir = useCallback(async () => {
    setP(undefined); setErro(''); setFoto(0); setQtd(1); setAdicionada(false); setAvaliacoes([]);
    try {
      const achado = await carregarProduto(id);
      if (achado && achado.category !== 'religioso') { location.replace(`/produto?id=${encodeURIComponent(id)}&classico=1`); return; }
      setP(achado);
      if (!achado) return;
      // Um grupo com uma única opção não é uma decisão; os demais a pessoa escolhe.
      setEscolhas(gruposDeVariacao(achado).map(g => g.options.length === 1 ? g.options[0].name : ''));
      void (window as any).FreoAffiliate?.capture?.(Number(achado.id));
      void carregarAvaliacoes(id).then(setAvaliacoes);
    } catch (e: any) { setErro(e.message); }
  }, [id]);
  useEffect(() => { void abrir(); }, [abrir]);
  useTitulo(p ? tituloCurto(p.title) : 'Peça');
  const topo = <Topo ativo="Festas" />;
  if (erro) return <>{topo}<main id="conteudo"><Vazio titulo="Não conseguimos abrir esta peça." texto={erro}><Botao onClick={abrir}>Tentar novamente</Botao></Vazio></main></>;
  if (p === undefined) return <>{topo}<main id="conteudo"><Carregando texto="Abrindo a peça…" /></main></>;
  if (!p) return <>{topo}<main id="conteudo"><Vazio titulo="Esta peça não está disponível." texto="Ela pode ter saído do catálogo. Veja outras imagens da coleção."><Botao para="/religioso/pecas">Ver todas as peças</Botao></Vazio></main><Rodape /></>;

  const fotos = imagens(p), grupos = gruposDeVariacao(p), festa = celebracaoDaPeca(p.title), nome = tituloCurto(p.title);
  const [antes, destaque, depois] = tituloComDestaque(p.title);
  const completo = grupos.every((_, i) => escolhas[i]);
  const valor = completo ? precoUnitario(p, escolhas) : menorPreco(p).valor;
  const disponivel = Number(p.stock) || 0;
  const paragrafos = String(p.description || '').replace(/<[^>]+>/g, ' ').split(/\n+/).map(t => t.trim()).filter(Boolean);
  const media = avaliacoes.length ? avaliacoes.reduce((s, a) => s + Number(a.rating || 0), 0) / avaliacoes.length : 0;
  const adicionar = async () => {
    if (salvando) return;
    if (!completo) { setAviso(`Escolha ${grupos.find((_, i) => !escolhas[i])!.name.toLowerCase()} para continuar.`); document.querySelector<HTMLElement>('.fr-opcoes [aria-pressed]')?.focus(); return; }
    setSalvando(true);
    try { await adicionarPeca(p, escolhas, qtd); await abrirSacola(); setAdicionada(true); setAviso(`${nome} está na sua sacola.`); }
    catch (e: any) { setAviso(e.message); }
    finally { setSalvando(false); }
  };
  return <>{topo}<main id="conteudo" className="fr-produto fr-faixa">
    <nav className="fr-trilha" aria-label="Você está em"><Elo para={INICIO}>Início</Elo><ChevronRight size={15} aria-hidden="true" />{festa && <><Elo para={colecao(festa.slug)}>{festa.nome}</Elo><ChevronRight size={15} aria-hidden="true" /></>}<b aria-current="page">{nome}</b></nav>
    <div className="fr-produto-grade">
      <div className="fr-galeria">
        <div className="fr-principal"><Foto src={fotos[foto]} alt={p.title} />{fotos.length > 0 && <button type="button" aria-label="Ampliar foto" onClick={() => setAmpliar(true)}><Expand size={20} /></button>}</div>
        {fotos.length > 1 && <div className="fr-miniaturas">{fotos.map((f, i) => <button key={f + i} type="button" aria-label={`Foto ${i + 1} de ${fotos.length}`} aria-current={i === foto} onClick={() => setFoto(i)}><Foto src={f} /></button>)}</div>}
        <Janela aberta={ampliar} fechar={() => setAmpliar(false)} titulo={`Foto de ${nome}`} className="fr-ampliada"><img src={fotos[foto]} alt={p.title} /></Janela>
      </div>
      <div className="fr-detalhes">
        <Etiqueta>{festa ? <>{dataPorExtenso(proximaData(festa))} &nbsp;/&nbsp; {festa.nome}</> : 'Fé e devoção'}</Etiqueta>
        <h1 className="fr-titulo">{antes}{destaque && <em>{destaque}</em>}{depois}</h1>
        {paragrafos[0] && <p className="fr-descricao">{paragrafos[0]}</p>}
        <p className="fr-valor" aria-live="polite"><b>{!completo && menorPreco(p).varia && <small>a partir de </small>}{reais(centavos(valor))}</b>{valor === precoBase(p) && valor < Number(p.price) && <s>{reais(centavos(p.price))}</s>}<span>Pix ou cartão</span></p>
        {grupos.map((g, i) => <fieldset className="fr-opcoes" key={g.name}><legend>{g.name}</legend>{g.options.map(o => <button key={o.name} type="button" aria-pressed={escolhas[i] === o.name} onClick={() => setEscolhas(escolhas.map((e, j) => j === i ? o.name : e))}>{o.name}</button>)}</fieldset>)}
        <div className="fr-notificacao"><Gift size={22} aria-hidden="true" /><p><b>Cartão com dedicatória · + R$ 7,00</b><span>{cartao && temElegivel ? 'Seu cartão já está na sacola. Um cartão acompanha o pedido.' : 'Opcional. Escreva a mensagem na sacola.'}</span></p></div>
        {disponivel > 0 ? <div className="fr-comprar">
          <div className="fr-quantidade" role="group" aria-label="Quantidade"><button type="button" aria-label="Diminuir quantidade" disabled={qtd <= 1} onClick={() => setQtd(qtd - 1)}><Minus size={17} /></button><output aria-live="polite">{qtd}</output><button type="button" aria-label="Aumentar quantidade" disabled={qtd >= disponivel} onClick={() => setQtd(qtd + 1)}><Plus size={17} /></button></div>
          <Botao onClick={adicionar} aria-disabled={salvando} icone={<ShoppingBag size={20} aria-hidden="true" />}>{salvando ? 'Adicionando…' : 'Adicionar à sacola'}</Botao><Favorito produto={p} solto />
        </div> : <p className="fr-notificacao fr-esgotada" role="status">Esta peça está esgotada no momento. <Elo className="fr-link" para={festa ? colecao(festa.slug) : '/religioso/pecas'}>Ver peças parecidas</Elo></p>}
        {adicionada && <Botao className="fr-contorno" para="/religioso/sacola">Ver minha sacola</Botao>}
        <details><summary>Acabamento e cuidados<Plus size={20} aria-hidden="true" /></summary>{paragrafos.slice(1).map((t, i) => <p key={i}>{t}</p>)}<p>Peça produzida em impressão 3D. Limpe com um pano macio e seco e evite sol direto e calor.</p>{/^https:\/\//.test(p.video_url || '') && <p><a className="fr-link" href={p.video_url} target="_blank" rel="noreferrer">Ver vídeo da peça</a></p>}</details>
        <details><summary>Prazo e entrega<Plus size={20} aria-hidden="true" /></summary><PrazoPeca p={p} qtd={qtd} valor={valor} /></details>
        <details><summary>Avaliações{avaliacoes.length > 0 && ` · ${media.toFixed(1).replace('.', ',')} de 5 (${avaliacoes.length})`}<Plus size={20} aria-hidden="true" /></summary>{avaliacoes.filter(a => String(a.comment || '').trim()).slice(0, 8).map(a => <p key={a.id}><b>{a.reviewer_name || 'Cliente'} · {a.rating} de 5</b><br />{a.comment}</p>)}{!avaliacoes.length && <p>Esta peça ainda não tem avaliações.</p>}<p><a className="fr-link" href={`/produto?id=${p.id}&classico=1#reviews-section`}>Recebeu esta peça? Avalie</a></p></details>
      </div>
    </div>
  </main><Rodape /></>;
}
function PrazoPeca({ p, qtd, valor }: { p: any; qtd: number; valor: number }) {
  const [opcoes, setOpcoes] = useState<Frete[]>([]);
  const [msg, setMsg] = useState('');
  const preparo = Number(p.preparation_days) || 1;
  const calcular = async (e: any) => {
    e.preventDefault();
    const cep = String(new FormData(e.currentTarget).get('cep') || '');
    setMsg('Calculando…'); setOpcoes([]);
    try {
      const lugar = await buscarCep(cep);
      if (!lugar?.state) throw new Error('CEP não encontrado. Confira os 8 números.');
      setOpcoes(await calcularFretes(cep, lugar.state, [{ price: valor, quantity: qtd } as any]));
      setMsg(`Entrega em ${lugar.city}, ${lugar.state}`);
    } catch (x: any) { setMsg(x.message); }
  };
  return <><p>Preparamos sua peça em até {preparo} {preparo === 1 ? 'dia útil' : 'dias úteis'}. O prazo do transporte depende do CEP.</p>
    <form className="fr-cep" onSubmit={calcular}><label htmlFor="cep-peca">CEP</label><input id="cep-peca" name="cep" inputMode="numeric" autoComplete="postal-code" placeholder="00000-000" required /><button type="submit" className="fr-link">Calcular</button></form>
    <div role="status">{msg && <p>{msg}</p>}{opcoes.map(o => { const ate = previsaoEntrega(preparo, o.days); return <p key={o.company + o.service_id}><b>{o.price ? reais(centavos(o.price)) : 'Grátis'}</b> · {o.company} {o.service_name}{ate && `, até ${dataPorExtenso(ate)}`}</p>; })}</div></>;
}

// ── 07 Dedicatória ────────────────────────────────────────────────────────

export function Dedicatoria() {
  const { cartao, rascunho, guardarRascunho, confirmarCartao, temElegivel, itens, setAviso } = useLoja();
  useTitulo('Dedicatória');
  const [texto, setTexto] = useState<Cartao>(cartao || rascunho);
  const [tentou, setTentou] = useState(false);
  const [cabe, setCabe] = useState(true);
  const tocado = useRef(false);
  // O rascunho pode chegar depois, quando a sessão termina de abrir.
  useEffect(() => { if (!tocado.current) setTexto(cartao || rascunho); }, [cartao, rascunho]);
  const erros: any = errosDoCartao(texto);
  if (!erros.message && !cabe) erros.message = 'O texto tem quebras de linha demais para o cartão. Junte algumas linhas para continuar.';
  const mudar = (campo: keyof Cartao) => (e: any) => {
    const novo = { ...texto, [campo]: e.target.value };
    tocado.current = true;
    setTexto(novo);
    if (!cartao) guardarRascunho(novo); // Editar um cartão confirmado só vale ao salvar.
  };
  const enviar = (e: any) => {
    e.preventDefault();
    setTentou(true);
    if (Object.keys(erros).length) { document.getElementById(`carta-${Object.keys(erros)[0]}`)?.focus(); return; }
    const pronto = normalizarCartao(texto);
    if (!temElegivel) { guardarRascunho(pronto); setAviso('Dedicatória guardada, sem custo. Escolha uma peça e inclua o cartão na sacola.'); navegar('/religioso/pecas'); return; }
    confirmarCartao(pronto);
    setAviso(cartao ? 'Dedicatória atualizada. O valor do cartão continua R$ 7,00.' : 'Cartão incluído: R$ 7,00 no total do pedido.');
    navegar('/religioso/sacola');
  };
  const mostrar = (c: keyof Cartao) => (tentou || contar(texto[c]) > LIMITES[c] || (c === 'message' && !cabe)) && erros[c];
  const campo = (c: keyof Cartao, rotulo: string, exemplo: string) => {
    const n = contar(texto[c]), limite = LIMITES[c], erro = mostrar(c);
    const props = { id: `carta-${c}`, value: texto[c], onChange: mudar(c), placeholder: exemplo, 'aria-invalid': !!erro, 'aria-describedby': `ajuda-${c}` };
    return <div className="fr-campo"><div><label htmlFor={`carta-${c}`}>{rotulo}</label>{(c === 'message' || n > limite - 6) && <span className={n > limite ? 'fr-excesso' : ''} aria-hidden="true">{n} / {limite}</span>}</div>
      {c === 'message' ? <textarea rows={4} required {...props} /> : <input type="text" autoComplete="off" {...props} />}
      <p id={`ajuda-${c}`} className={erro ? 'fr-erro' : 'fr-oculto'} role={erro ? 'alert' : undefined}>{erro || `${c === 'message' ? 'Obrigatória' : 'Opcional'}. Até ${limite} caracteres.`}</p></div>;
  };
  return <><Topo ativo="Dedicatórias" /><main id="conteudo" className="fr-dedicatoria fr-faixa">
    <form onSubmit={enviar} noValidate>
      <Etiqueta>Cartão para presente</Etiqueta><h1 className="fr-titulo">Nas suas <em>palavras.</em></h1><p className="fr-apoio">Escreva o que você diria ao entregar a imagem.</p>
      {campo('recipient', 'Para quem é o presente?', 'Mãe')}{campo('message', 'Sua dedicatória', 'Hoje acendo uma vela por você.')}{campo('signature', 'Como você quer assinar?', 'Com amor, …')}
      <Botao type="submit">{cartao ? 'Salvar alterações' : temElegivel ? 'Adicionar cartão por R$ 7,00' : 'Guardar minha dedicatória'}</Botao>
      <p className="fr-nota">{cartao ? <>Editar não gera outra cobrança. <Elo className="fr-link" para="/religioso/sacola">Cancelar edição</Elo></> : temElegivel ? 'Opcional. Você pode remover o cartão na sacola.' : itens ? 'O cartão custa R$ 7,00 e acompanha uma peça. Escrever é gratuito.' : ' '}</p>
    </form>
    <section className="fr-atelie" aria-label="Prévia do cartão"><p className="fr-etiqueta">Prévia do cartão</p><Carta cartao={texto} aoAjustar={setCabe} /><p className="fr-papel"><MailOpen size={19} aria-hidden="true" /> Papel marfim &nbsp;·&nbsp; 10 × 15 cm</p></section>
  </main></>;
}
