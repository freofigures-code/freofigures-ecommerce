import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ArrowRight, ArrowUpRight, Heart, Lock, Menu, Search, ShoppingBag, Truck, User, X } from 'lucide-react';
import { CHAVE_CARTAO, ajustarDono, elegivel, estadoInicial, lerEstado, reais, saudacao, trecho, CARTAO_CENTAVOS } from './logic.mjs';
import { carregarCatalogo, carregarFreteGratis, carregarSacola, db, guardar, recuperar, recuperarSacolaAnonima, convidado, type Cartao, type ItemSacola, type Usuario } from './api';

// ── Navegação ─────────────────────────────────────────────────────────────

export const INICIO = '/?categoria=religioso';
export function navegar(url: string, substituir = false) {
  history[substituir ? 'replaceState' : 'pushState'](null, '', url);
  dispatchEvent(new PopStateEvent('popstate'));
  if (!substituir) scrollTo(0, 0);
}
export function useLocal() {
  const [url, setUrl] = useState(() => new URL(location.href));
  useEffect(() => {
    const mudou = () => setUrl(new URL(location.href));
    addEventListener('popstate', mudou);
    return () => removeEventListener('popstate', mudou);
  }, []);
  return url;
}
const interno = (url: string) => /^\/(religioso(\/|\?|$)|produto\?|\?categoria=religioso)/.test(url);
export function Elo({ para, children, ...resto }: { para: string; children: ReactNode; [k: string]: any }) {
  return <a href={para} {...resto} onClick={e => {
    resto.onClick?.(e);
    if (e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || !interno(para)) return;
    e.preventDefault();
    navegar(para);
  }}>{children}</a>;
}

// ── Estado compartilhado ──────────────────────────────────────────────────

type Estado = ReturnType<typeof useEstado>;
const Contexto = createContext<Estado>(null as any);
export const useLoja = () => useContext(Contexto);

function useEstado() {
  const [usuario, setUsuario] = useState<Usuario | null | undefined>(undefined);
  const [itens, setItens] = useState<ItemSacola[] | null>(null);
  const [erroSacola, setErroSacola] = useState('');
  const [produtos, setProdutos] = useState<any[] | null>(null);
  const [erroCatalogo, setErroCatalogo] = useState(false);
  const [freteGratis, setFreteGratis] = useState('');
  const [cartao, setCartao] = useState(() => lerEstado(localStorage.getItem(CHAVE_CARTAO)));
  const [favoritos, setFavoritos] = useState<string[]>(() => (recuperar<string[]>('freo_religioso_favoritos') || []).map(String));
  const [aviso, setAviso] = useState('');
  const atual = useRef<Usuario | null>(null);

  const mudarCartao = useCallback((f: (e: typeof cartao) => typeof cartao) => setCartao(e => {
    const novo = f(e);
    if (novo !== e) guardar(CHAVE_CARTAO, novo);
    return novo;
  }), []);
  const abrirCatalogo = useCallback(() => {
    setErroCatalogo(false);
    carregarCatalogo().then(setProdutos, () => setErroCatalogo(true));
  }, []);
  const abrirSacola = useCallback(async () => {
    const u = atual.current;
    if (!u) { setItens([]); return; }
    try {
      const { itens: lidos, precoMudou } = await carregarSacola(u);
      if (atual.current?.id !== u.id) return;
      setItens(lidos);
      setErroSacola('');
      if (precoMudou) setAviso('O preço de uma peça da sacola foi atualizado.');
    } catch (e: any) { setErroSacola(e.message); }
  }, []);

  useEffect(() => {
    if (!db) { setUsuario(null); setErroCatalogo(true); setItens([]); return; }
    abrirCatalogo();
    void carregarFreteGratis().then(setFreteGratis, () => { /* sem a regra, a faixa não aparece */ });
    const entrou = async (u: Usuario | null) => {
      const mudou = atual.current?.id !== u?.id || !!atual.current?.is_anonymous !== !!u?.is_anonymous;
      atual.current = u;
      mudarCartao(e => ajustarDono(e, u));
      if (u && mudou) await recuperarSacolaAnonima(u);
      if (atual.current?.id !== u?.id) return;
      setUsuario(u);
      await abrirSacola();
    };
    // O cliente do Supabase não aceita consultas dentro do próprio aviso de sessão.
    const { data } = db.auth.onAuthStateChange((tipo: string, sessao: any) => {
      if (tipo !== 'TOKEN_REFRESHED') setTimeout(() => void entrou(sessao?.user || null), 0);
    });
    // Outra aba mudou o cartão: a cobrança mostrada aqui acompanha.
    const outraAba = (e: StorageEvent) => { if (e.key === CHAVE_CARTAO) setCartao(lerEstado(e.newValue)); };
    addEventListener('storage', outraAba);
    return () => { data.subscription.unsubscribe(); removeEventListener('storage', outraAba); };
  }, [abrirCatalogo, abrirSacola, mudarCartao]);

  // Sem peça religiosa na sacola não existe cartão: o adicional sai e a pessoa é avisada.
  const temElegivel = !!itens?.some(elegivel);
  useEffect(() => {
    if (!itens || erroSacola || !cartao.card || temElegivel || usuario === undefined) return;
    mudarCartao(e => e.card ? { ...e, draft: e.card, card: null } : e);
    setAviso('O cartão saiu do pedido porque não há mais uma peça religiosa. O texto continua guardado como rascunho.');
  }, [itens, cartao.card, temElegivel, usuario, erroSacola, mudarCartao]);

  return useMemo(() => ({
    usuario, registrado: !!usuario && !convidado(usuario), itens, erroSacola, abrirSacola, temElegivel, quantidade: (itens || []).reduce((s, i) => s + i.quantity, 0),
    produtos, erroCatalogo, abrirCatalogo, freteGratis, aviso, setAviso, favoritos,
    alternarFavorito: (id: any) => setFavoritos(f => { const n = f.includes(String(id)) ? f.filter(x => x !== String(id)) : [...f, String(id)]; guardar('freo_religioso_favoritos', n); return n; }),
    rascunho: cartao.draft as Cartao, cartao: cartao.card as Cartao | null,
    guardarRascunho: (draft: Cartao) => mudarCartao(e => ({ ...e, draft })),
    confirmarCartao: (c: Cartao) => mudarCartao(e => ({ ...e, draft: c, card: c, owner: usuario?.id || e.owner, anon: !usuario || convidado(usuario) })),
    removerCartao: () => mudarCartao(e => ({ ...e, draft: e.card || e.draft, card: null })),
    concluirCartao: () => mudarCartao(e => ({ ...estadoInicial(), owner: e.owner, anon: e.anon })),
  }), [usuario, itens, erroSacola, abrirSacola, temElegivel, produtos, erroCatalogo, abrirCatalogo, freteGratis, aviso, favoritos, cartao, mudarCartao]);
}
export function Loja({ children }: { children: ReactNode }) {
  const estado = useEstado();
  const { aviso, setAviso } = estado;
  useEffect(() => { if (!aviso) return; const t = setTimeout(() => setAviso(''), 7000); return () => clearTimeout(t); }, [aviso, setAviso]);
  return <Contexto.Provider value={estado}>
    {children}
    <div className="fr-avisos" role="status" aria-live="polite">{aviso && <p>{aviso}<button type="button" aria-label="Fechar aviso" onClick={() => setAviso('')}><X size={18} /></button></p>}</div>
  </Contexto.Provider>;
}

// ── Marca ─────────────────────────────────────────────────────────────────

const RAIOS = 'M24 0 27 16 38 10 31 21 45 24 31 27 38 38 27 32 24 48 21 32 10 38 17 27 3 24 17 21 10 10 21 16Z';
export const Estrela = ({ className = '' }) => <svg className={`fr-estrela ${className}`} viewBox="0 0 48 48" aria-hidden="true"><path fill="currentColor" d={RAIOS} /><path className="fr-miolo" d="m24 16 2 6 5 2-5 2-2 6-2-6-5-2 5-2Z" /></svg>;
export const Etiqueta = ({ children, icone, className = '' }: { children: ReactNode; icone?: ReactNode; className?: string }) => <p className={`fr-etiqueta ${className}`}>{icone === undefined ? <Estrela /> : icone}<span>{children}</span></p>;
export const Assinatura = () => <Elo para={INICIO} className="fr-marca"><img src="/religioso/marca-fundo-vinho.svg" alt="Freo Figures Religioso, início" width="199" height="42" /></Elo>;

const MENU = [['Início', INICIO], ['Ofertas', '/religioso/pecas?tipo=ofertas'], ['Festas', '/religioso/festas'], ['Imagens', '/religioso/pecas?tipo=imagens'], ['Lembranças', '/religioso/pecas?tipo=lembrancas']];
export const iniciais = (nome: string) => { const p = nome.trim().split(/\s+/).filter(Boolean); return ((p[0]?.[0] || '') + (p.length > 1 ? p[p.length - 1][0] : '')).toUpperCase(); };
export function nomeDe(u: Usuario | null | undefined) { return String(u?.user_metadata?.full_name || u?.user_metadata?.name || u?.email?.split('@')[0] || ''); }

export function Topo({ ativo, seguro }: { ativo?: string; seguro?: boolean }) {
  const { quantidade, registrado, usuario, freteGratis } = useLoja();
  const [menu, setMenu] = useState(false);
  const [busca, setBusca] = useState(false);
  const campo = useRef<HTMLInputElement>(null);
  const url = useLocal();
  useEffect(() => { setMenu(false); setBusca(false); }, [url]);
  useEffect(() => { if (busca) campo.current?.focus(); }, [busca]);
  if (seguro) return <header className="fr-topo fr-faixa"><Assinatura /><span className="fr-segura"><Lock size={19} aria-hidden="true" /> Compra segura</span></header>;
  const buscar = <form role="search" className="fr-busca" onSubmit={e => { e.preventDefault(); const q = String(new FormData(e.currentTarget).get('busca') || '').trim(); if (q) navegar(`/religioso/pecas?busca=${encodeURIComponent(q)}`); }}>
    <input ref={busca ? campo : undefined} name="busca" type="search" aria-label="Buscar peças religiosas" placeholder="Buscar por santo ou peça" /><button type="submit" aria-label="Buscar"><Search size={20} /></button>
  </form>;
  const conta = ativo === 'conta' && registrado;
  return <>{freteGratis && <p className="fr-tarja"><Truck size={17} aria-hidden="true" /> {freteGratis}</p>}<header className="fr-topo fr-faixa" onKeyDown={e => { if (e.key === 'Escape') { setMenu(false); setBusca(false); } }}>
    <a className="fr-pular" href="#conteudo">Ir para o conteúdo</a>
    <Assinatura />
    <nav className="fr-nav" aria-label="Linha religiosa">{MENU.map(([nome, para]) => <Elo key={nome} para={para} aria-current={ativo === nome ? 'page' : undefined}>{nome}{ativo === nome && <Estrela />}</Elo>)}</nav>
    <div className="fr-acoes">
      <button type="button" className="fr-so-desktop" aria-label="Buscar" aria-expanded={busca} onClick={() => setBusca(!busca)}><Search size={21} /></button>
      <Elo para={registrado ? '/religioso/conta' : '/religioso/entrar'} aria-label={registrado ? 'Minha conta' : 'Entrar na minha conta'}>{conta ? <span className="fr-avatar">{iniciais(nomeDe(usuario))}</span> : <User size={21} />}</Elo>
      <Elo para="/religioso/sacola" aria-label={`Sacola, ${quantidade} ${quantidade === 1 ? 'peça' : 'peças'}`} className="fr-bolsa"><ShoppingBag size={21} />{quantidade > 0 && <b>{quantidade}</b>}</Elo>
      <button type="button" className="fr-so-celular" aria-label="Menu" aria-expanded={menu} onClick={() => setMenu(!menu)}>{menu ? <X size={22} /> : <Menu size={22} />}</button>
    </div>
    {busca && <div className="fr-gaveta">{buscar}</div>}
    {menu && <div className="fr-gaveta">{buscar}<nav aria-label="Menu">{MENU.map(([nome, para]) => <Elo key={nome} para={para} aria-current={ativo === nome ? 'page' : undefined}>{nome}</Elo>)}</nav></div>}
  </header></>;
}
export const Rodape = () => <footer className="fr-rodape fr-faixa"><nav aria-label="Loja"><a href="/?categorias=1">Toda a loja Freo Figures</a><a href="/faq.html">Dúvidas</a><a href="/politicas.html">Trocas, envio e privacidade</a><a href="mailto:contato@freofigures.com.br">contato@freofigures.com.br</a></nav></footer>;

// ── Cartão com dedicatória ────────────────────────────────────────────────

const MAIOR = 9.2, MENOR = 4; // Corpo do texto em % da largura útil. O menor equivale a 8,5 pt no papel.
/** A mesma arte serve à prévia e à impressão. As medidas são proporcionais à largura do papel. */
export function Carta({ cartao, aoAjustar }: { cartao: Cartao; aoAjustar?: (cabe: boolean) => void }) {
  const copia = useRef<HTMLDivElement>(null);
  const { recipient, message, signature } = cartao;
  const de = signature.trim(), para = saudacao(recipient), texto = message.trim();
  useLayoutEffect(() => {
    const caixa = copia.current;
    if (!caixa) return;
    let vivo = true;
    const ajustar = () => {
      if (!vivo || !caixa.clientHeight) return;
      let corpo = MAIOR;
      const cabe = () => { caixa.style.setProperty('--corpo', String(corpo)); return caixa.scrollHeight <= caixa.clientHeight + 1 && (caixa.firstElementChild as HTMLElement).offsetHeight <= caixa.clientHeight; };
      while (!cabe() && corpo > MENOR) corpo = Math.max(MENOR, corpo - .1);
      aoAjustar?.(cabe());
    };
    ajustar();
    void document.fonts?.ready.then(ajustar);
    const o = new ResizeObserver(ajustar);
    o.observe(caixa);
    return () => { vivo = false; o.disconnect(); };
  }, [para, texto, de, aoAjustar]);
  return <article className="fr-carta" aria-label="Cartão com dedicatória">
    <img className="fr-manto" src="/religioso/manto.svg" alt="" />
    <div className="fr-copia" ref={copia}><div>{para && <p className="fr-quem">{para}</p>}<p className="fr-texto">{texto}</p>{de && <p className="fr-de">{de}</p>}</div></div>
    <img className="fr-selo" src="/religioso/marca-fundo-marfim.svg" alt="Freo Figures Religioso" />
  </article>;
}
export function Janela({ aberta, fechar, titulo, children, className = '' }: { aberta: boolean; fechar: () => void; titulo: string; children: ReactNode; className?: string }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { const d = ref.current; if (!d) return; if (aberta && !d.open) d.showModal(); if (!aberta && d.open) d.close(); }, [aberta]);
  return <dialog ref={ref} className={`fr-janela ${className}`} aria-label={titulo} onClose={fechar} onClick={e => { if (e.target === ref.current) fechar(); }}>
    {aberta && <><button type="button" className="fr-fechar" aria-label="Fechar" onClick={fechar}><X size={22} /></button>{children}</>}
  </dialog>;
}
/** Faixa que lembra o cartão, da sacola ao histórico. */
export function Lembrete({ cartao, preco = CARTAO_CENTAVOS }: { cartao: Cartao; preco?: number }) {
  const [ver, setVer] = useState(false);
  return <section className="fr-lembrete" aria-label="Cartão com dedicatória">
    <img src="/religioso/manto.svg" alt="" />
    <div><p className="fr-etiqueta">Cartão com dedicatória · {reais(preco)}</p><p className="fr-trecho">“{trecho(cartao)}”</p></div>
    <button type="button" className="fr-link" onClick={() => setVer(true)}>Ver cartão <ArrowUpRight size={17} aria-hidden="true" /></button>
    <Janela aberta={ver} fechar={() => setVer(false)} titulo="Prévia do cartão" className="fr-ver-carta"><Carta cartao={cartao} /></Janela>
  </section>;
}

// ── Peças pequenas ────────────────────────────────────────────────────────

export const Botao = ({ children, icone = <ArrowRight size={19} aria-hidden="true" />, claro, para, className = '', ...resto }: any) => {
  const classe = `fr-botao ${claro ? 'fr-claro' : ''} ${className}`;
  return para ? <Elo para={para} className={classe} {...resto}>{children}{icone}</Elo> : <button type="button" className={classe} {...resto}>{children}{icone}</button>;
};
export function Favorito({ produto, solto }: { produto: any; solto?: boolean }) {
  const { favoritos, alternarFavorito } = useLoja();
  const sim = favoritos.includes(String(produto.id));
  return <button type="button" className={solto ? 'fr-coracao-solto' : 'fr-coracao'} aria-pressed={sim} aria-label={`${sim ? 'Tirar dos' : 'Guardar nos'} favoritos: ${produto.title}`} onClick={() => alternarFavorito(produto.id)}><Heart size={19} fill={sim ? 'currentColor' : 'none'} /></button>;
}
export function Foto({ src, alt = '', className = '', ...resto }: any) {
  const [falhou, setFalhou] = useState(false);
  useEffect(() => setFalhou(false), [src]);
  return src && !falhou ? <img src={src} alt={alt} className={className} onError={() => setFalhou(true)} {...resto} /> : <span className={`fr-sem-foto ${className}`} role={alt ? 'img' : undefined} aria-label={alt || undefined}><Estrela /></span>;
}
export const Carregando = ({ texto = 'Carregando…' }) => <div className="fr-estado" role="status"><Estrela className="fr-girando" /><p>{texto}</p></div>;
export const Vazio = ({ titulo, texto, children }: { titulo: string; texto?: string; children?: ReactNode }) => <div className="fr-estado"><Estrela /><h2 className="fr-titulo">{titulo}</h2>{texto && <p>{texto}</p>}{children}</div>;
const primeira = location.href;
/** Na página que veio pronta do servidor, o título de busca é mantido. */
export function useTitulo(titulo: string) {
  useEffect(() => { if (location.href !== primeira || !document.querySelector('link[rel=canonical]')) document.title = `${titulo} | Freo Figures Religioso`; }, [titulo]);
}
