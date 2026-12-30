import { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowLeft, ArrowRight, CalendarDays, ChevronRight, Church, CreditCard, Expand, MailOpen, Minus, Plus, ShoppingBag, SlidersHorizontal, Truck } from 'lucide-react';
import { CELEBRACOES, buscarPecas, celebracao, celebracaoDaPeca, centavos, dataPorExtenso, descontoReal, ehLembranca, gruposDeVariacao, menorPreco, nomeDoMes, ofertas, pecasDaCelebracao, precoBase, precoUnitario, previsaoEntrega, proximaData, proximasCelebracoes, reais, tituloComDestaque, tituloCurto } from './logic.mjs';
import { adicionarPeca, calcularFretes, buscarCep, carregarAvaliacoes, carregarProduto, imagens, type Frete } from './api';
import { Botao, Carregando, Carta, Elo, Estrela, Etiqueta, Favorito, Foto, INICIO, Janela, Rodape, Topo, Vazio, useLoja, useTitulo } from './base';

const colecao = (slug: string) => `/religioso/pecas?festa=${slug}`;
const preco = (p: any) => { const m = menorPreco(p); return `${m.varia ? 'a partir de ' : ''}${reais(centavos(m.valor))}`; };
const etiquetaPeca = (p: any) => { const c = celebracaoDaPeca(p.title); return c ? [c.etiqueta, c.nome].filter(Boolean).join(' · ') : 'Fé e devoção'; };
const estoque = (p: any) => Number(p.stock) > 0;

export function CartaoPeca({ p }: { p: any }) {
  const { freteGratis } = useLoja();
  const para = `/produto?id=${p.id}`, desconto = descontoReal(p), tamanhos = gruposDeVariacao(p)[0]?.options.length || 0;
  return <article className="fr-peca">
    <div className="fr-arco"><Elo para={para} tabIndex={-1} aria-hidden="true"><Foto src={imagens(p)[0]} loading="lazy" /></Elo>{desconto > 0 && <span className="fr-desconto">{desconto}% off</span>}<Favorito produto={p} /></div>
    <p className="fr-etiqueta">{etiquetaPeca(p)}</p>
    <h3><Elo para={para} title={p.title}>{tituloCurto(p.title)}</Elo></h3>
    <p className="fr-preco">{desconto > 0 && !menorPreco(p).varia && <s>{reais(centavos(p.price))}</s>}<b>{preco(p)}</b></p>
    <p className="fr-extra">{[freteGratis && !freteGratis.includes('acima') && 'Frete grátis', tamanhos > 1 && `${tamanhos} opções`].filter(Boolean).join(' · ')}</p>
    {estoque(p) ? <Elo para={para} className="fr-botao fr-comprar-peca" aria-label={`Comprar ${tituloCurto(p.title)}`}>Comprar <ShoppingBag size={17} aria-hidden="true" /></Elo> : <span className="fr-botao fr-comprar-peca fr-sem-estoque">Esgotada</span>}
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

const CATEGORIAS = [['Nossa Senhora', 'nossa senhora'], ['Sagrada Família', 'sagrada familia'], ['Sagrado Coração', 'sagrado coracao'], ['São Miguel', 'sao miguel'], ['Água benta', 'agua benta'], ['Terços', 'terco']];

function Prateleira({ titulo, destaque, para, pecas, acao = 'Ver tudo' }: { titulo: string; destaque: string; para: string; pecas: any[]; acao?: string }) {
  if (!pecas.length) return null;
  return <section className="fr-prateleira fr-faixa"><div className="fr-linha"><h2 className="fr-titulo">{titulo} <em>{destaque}</em></h2><Elo className="fr-link" para={para}>{acao} <ArrowRight size={18} aria-hidden="true" /></Elo></div>
    <div className="fr-grade">{pecas.map(p => <CartaoPeca key={p.id} p={p} />)}</div></section>;
}

export function Inicio() {
  const { produtos, erroCatalogo, freteGratis } = useLoja();
  const [n, setN] = useState(0);
  useTitulo('Imagens e lembranças');
  const capa = CAPAS[n], mover = (d: number) => setN((n + d + CAPAS.length) % CAPAS.length);
  // Cada peça aparece uma vez: primeiro nas ofertas, depois nas lembranças e nas novidades.
  const vitrine = useMemo(() => {
    const lista = (produtos || []).filter(estoque), usados = new Set();
    const separar = (opcoes: any[], quantas: number) => { const r = opcoes.filter(p => !usados.has(p.id)).slice(0, quantas); r.forEach(p => usados.add(p.id)); return r; };
    const emOferta = separar(ofertas(lista), 8), lembrancas = separar(lista.filter(ehLembranca), 4), novas = separar(lista, 8);
    const fotos = new Set();
    const categorias = CATEGORIAS.flatMap(([nome, termo]) => {
      const achadas = buscarPecas(lista.map(p => ({ ...p, description: '' })), termo);
      const foto = achadas.map(p => imagens(p)[0]).find(f => f && !fotos.has(f));
      if (!foto) return [];
      fotos.add(foto);
      return [{ nome, termo, foto }];
    });
    return { emOferta, lembrancas, novas, categorias };
  }, [produtos]);
  const festas = proximasCelebracoes().slice(0, 3);
  return <><Topo ativo="Início" /><main id="conteudo">
    <section className={`fr-abertura fr-capa-${capa.festa}`} aria-label="Celebrações em destaque" aria-roledescription="carrossel">
      <img className="fr-fundo" src={capa.foto} alt="" fetchPriority="high" />
      <div className="fr-abertura-texto fr-faixa" aria-live="polite">
        <Etiqueta>{capa.tag[0]} &nbsp;/&nbsp; {capa.tag[1]}</Etiqueta>
        <h1 className="fr-titulo">{capa.titulo[0]} <em>{capa.titulo[1]}</em></h1>
        <p>{capa.texto}</p>
        <Botao claro para={colecao(capa.festa)}>{capa.acao}</Botao>
      </div>
      <div className="fr-passagem fr-faixa">
        <div className="fr-pontos">{CAPAS.map((c, i) => <button key={c.festa} type="button" aria-label={`Mostrar ${c.tag[1]}`} aria-current={i === n} onClick={() => setN(i)}>{i === n ? <Estrela /> : <i />}</button>)}</div>
        <div><button type="button" aria-label="Celebração anterior" onClick={() => mover(-1)}><ArrowLeft size={19} /></button><button type="button" aria-label="Próxima celebração" onClick={() => mover(1)}><ArrowRight size={19} /></button></div>
      </div>
    </section>
    <ul className="fr-vantagens fr-faixa" aria-label="Por que comprar aqui">
      {freteGratis && <li><Truck size={24} aria-hidden="true" /><span><b>Frete grátis</b>{freteGratis.replace('Frete grátis para', 'Para')}</span></li>}
      <li><CreditCard size={24} aria-hidden="true" /><span><b>Pix ou cartão</b>Pagamento pelo Mercado Pago</span></li>
      <li><Church size={24} aria-hidden="true" /><span><b>Peças de devoção</b>Santos, pias, terços e presépios</span></li>
      <li><MailOpen size={24} aria-hidden="true" /><span><b>Cartão com dedicatória</b>Opcional, no checkout</span></li>
    </ul>
    {erroCatalogo ? <FalhaCatalogo /> : !produtos ? <Carregando texto="Buscando as peças…" /> : <>
      <Prateleira titulo="Ofertas em" destaque="destaque" para="/religioso/pecas?tipo=ofertas" acao="Ver ofertas" pecas={vitrine.emOferta} />
      {vitrine.categorias.length > 2 && <section className="fr-categorias fr-faixa"><h2 className="fr-titulo">Compre por <em>devoção</em></h2><div>{vitrine.categorias.map(c => <Elo key={c.nome} para={`/religioso/pecas?busca=${encodeURIComponent(c.termo)}`}><Foto src={c.foto} loading="lazy" /><b>{c.nome}</b></Elo>)}</div></section>}
      <Prateleira titulo="Mais" destaque="imagens" para="/religioso/pecas" pecas={vitrine.novas} />
      <section className="fr-prateleira fr-festas-inicio fr-faixa"><div className="fr-linha"><h2 className="fr-titulo">Próximas <em>festas</em></h2><Elo className="fr-link" para="/religioso/festas">Ver calendário <ArrowRight size={18} aria-hidden="true" /></Elo></div>
        <div className="fr-eventos">{festas.map(c => <Evento key={c.slug} c={c} />)}</div></section>
      <Prateleira titulo="Lembranças para" destaque="presentear" para="/religioso/pecas?tipo=lembrancas" acao="Ver lembranças" pecas={vitrine.lembrancas} />
    </>}
    <section className="fr-convite fr-faixa">
      <div><Etiqueta>Opcional no checkout · R$ 7,00</Etiqueta><h2 className="fr-titulo">Vai dar de <em>presente?</em></h2><p>Inclua um cartão impresso com as suas palavras. Escolha as peças primeiro: na hora de pagar, no checkout, você marca a opção e escreve a dedicatória.</p><Botao claro para="/religioso/pecas">Escolher uma peça</Botao></div>
      <div className="fr-postal"><Carta cartao={EXEMPLO} /></div>
    </section>
  </main><Rodape /></>;
}

// ── 02 Festas ─────────────────────────────────────────────────────────────

const Evento = ({ c }: { c: any }) => <Elo para={colecao(c.slug)} className="fr-evento"><Foto src={c.foto} loading="lazy" /><div><p className="fr-etiqueta">{c.movel ? `Data móvel · ${dataPorExtenso(c.proxima)}` : dataPorExtenso(c.proxima)}</p><h3>{c.nome}</h3><p>{c.texto}</p><span className="fr-link">Ver coleção <ArrowRight size={17} aria-hidden="true" /></span></div></Elo>;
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
    <div className="fr-eventos" aria-live="polite">{lista.map(c => <Evento key={c.slug} c={c} />)}
      {!lista.length && !destaque && <p className="fr-nota">Ainda não temos uma celebração cadastrada neste mês.</p>}</div>
  </main><Rodape /></>;
}

// ── Coleções ──────────────────────────────────────────────────────────────

export function Pecas({ busca }: { busca: URLSearchParams }) {
  const { produtos, erroCatalogo } = useLoja();
  const [ordem, setOrdem] = useState('');
  const festa = celebracao(busca.get('festa') || ''), tipo = busca.get('tipo'), termo = busca.get('busca')?.trim() || '';
  let lista = produtos || [];
  if (festa) lista = pecasDaCelebracao(lista, festa);
  if (tipo === 'imagens') lista = lista.filter(p => !ehLembranca(p));
  if (tipo === 'lembrancas') lista = lista.filter(ehLembranca);
  if (termo) lista = buscarPecas(lista, termo);
  if (tipo === 'ofertas') lista = ofertas(lista);
  const valor = (p: any) => menorPreco(p).valor;
  lista = [...lista].sort((a, b) => Number(estoque(b)) - Number(estoque(a)) || (ordem === 'menor' ? valor(a) - valor(b) : ordem === 'maior' ? valor(b) - valor(a) : 0));
  const titulo = termo ? 'Resultado da busca' : festa ? festa.nome : tipo === 'ofertas' ? 'Ofertas' : tipo === 'imagens' ? 'Imagens' : tipo === 'lembrancas' ? 'Lembranças' : 'Todas as peças';
  useTitulo(titulo);
  return <><Topo ativo={termo ? undefined : festa ? 'Festas' : tipo === 'ofertas' ? 'Ofertas' : tipo === 'imagens' ? 'Imagens' : tipo === 'lembrancas' ? 'Lembranças' : undefined} /><main id="conteudo" className="fr-lista fr-faixa">
    <Etiqueta>{festa ? dataPorExtenso(proximaData(festa)) : 'Freo Figures Religioso'}</Etiqueta>
    <div className="fr-linha"><h1 className="fr-titulo">{festa && festa.nome !== festa.destaque ? <>{festa.nome.replace(festa.destaque, '')}<em>{festa.destaque}</em></> : <em>{titulo}</em>}</h1>{produtos && <div className="fr-ordenar"><span className="fr-nota">{termo && `“${termo}” · `}{lista.length} {lista.length === 1 ? 'peça' : 'peças'}</span><select aria-label="Ordenar peças" value={ordem} onChange={e => setOrdem(e.target.value)}><option value="">Em destaque</option><option value="menor">Menor preço</option><option value="maior">Maior preço</option></select></div>}</div>
    {erroCatalogo ? <FalhaCatalogo /> : !produtos ? <Carregando texto="Buscando as peças…" /> : lista.length ? <div className="fr-grade">{lista.map(p => <CartaoPeca key={p.id} p={p} />)}</div>
      : <Vazio titulo="Nenhuma peça por aqui." texto={termo ? 'Tente o nome do santo ou da celebração.' : 'Esta coleção está sendo preparada.'}><Botao para="/religioso/pecas">Ver todas as peças</Botao></Vazio>}
  </main><Rodape /></>;
}

// ── 03 Produto ────────────────────────────────────────────────────────────

export function Produto({ id }: { id: string }) {
  const { abrirSacola, setAviso, freteGratis } = useLoja();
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
        <p className="fr-valor" aria-live="polite"><b>{!completo && menorPreco(p).varia && <small>a partir de </small>}{reais(centavos(valor))}</b>{!menorPreco(p).varia && valor === precoBase(p) && valor < Number(p.price) && <s>{reais(centavos(p.price))}</s>}<span>Pix ou cartão</span></p>
        {grupos.map((g, i) => <fieldset className="fr-opcoes" key={g.name}><legend>{g.name}</legend>{g.options.map(o => <button key={o.name} type="button" aria-pressed={escolhas[i] === o.name} onClick={() => setEscolhas(escolhas.map((e, j) => j === i ? o.name : e))}>{o.name}</button>)}</fieldset>)}
        {freteGratis && <p className="fr-notificacao"><Truck size={22} aria-hidden="true" /><b>{freteGratis}</b></p>}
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
