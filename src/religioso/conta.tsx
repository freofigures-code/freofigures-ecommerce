import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowRight, ArrowUpRight, Box, CalendarDays, Check, ChevronRight, CircleHelp, Eye, EyeOff, Heart, LayoutDashboard, LockKeyhole, LogOut, Mail, MailOpen, Printer, Settings } from 'lucide-react';
import { celebracaoDaPeca, centavos, dataPorExtenso, digitos, etapaPedido, proximasCelebracoes, reais, retornoSeguro, situacaoPedido, tituloCurto, variacaoCurta } from './logic.mjs';
import { carregarCartoes, carregarPedido, carregarPedidos, carregarPerfil, db, guardarSacolaAnonima, salvarPerfil, type Perfil } from './api';
import { Assinatura, Botao, Carregando, Carta, Elo, Etiqueta, Foto, INICIO, Lembrete, Topo, Vazio, iniciais, navegar, nomeDe, useLoja, useTitulo } from './base';
import { CartaoPeca } from './vitrine';
import { numeroPedido } from './compra';

// ── 04 Login ──────────────────────────────────────────────────────────────

const RETORNO = 'https://freofigures.com.br/auth/callback.html';
const MENSAGENS: Record<string, string> = { 'Invalid login credentials': 'E-mail ou senha incorretos.', 'Email not confirmed': 'Confirme seu e-mail antes de entrar. Procure nossa mensagem na caixa de entrada.', 'User already registered': 'Este e-mail já tem conta. Entre com sua senha.' };
const traduzir = (e: any) => MENSAGENS[e?.message] || (/password/i.test(e?.message || '') ? 'A senha precisa ter pelo menos 6 caracteres.' : /rate|seconds/i.test(e?.message || '') ? 'Aguarde um minuto antes de pedir outro e-mail.' : 'Não foi possível concluir agora. Tente novamente.');

export function Entrar({ busca }: { busca: URLSearchParams }) {
  const { registrado, usuario } = useLoja();
  const modo = busca.get('modo') || 'entrar';
  const volta = retornoSeguro(busca.get('volta'), location.origin) || '/religioso/conta';
  const [ver, setVer] = useState(false);
  const [msg, setMsg] = useState<{ erro?: string; ok?: string }>({});
  const [ocupado, setOcupado] = useState(false);
  const email = useRef<HTMLInputElement>(null);
  const troca = (m: string) => `/religioso/entrar?${new URLSearchParams({ ...(m !== 'entrar' ? { modo: m } : {}), ...(busca.get('volta') ? { volta } : {}) })}`;
  useTitulo(modo === 'criar' ? 'Criar conta' : 'Entrar');
  useEffect(() => { if (registrado && modo !== 'nova-senha') navegar(volta, true); }, [registrado, modo, volta]);
  useEffect(() => { setMsg({}); }, [modo]);
  const tentar = async (f: () => Promise<{ error?: any; ok?: string }>) => {
    setOcupado(true); setMsg({});
    try { await guardarSacolaAnonima(); const r = await f(); setMsg(r.error ? { erro: traduzir(r.error) } : { ok: r.ok }); } catch (e) { setMsg({ erro: traduzir(e) }); }
    setOcupado(false);
  };
  // O retorno passa pela página de confirmação da loja, que já conhece freo_auth_return.
  const porEmail = (destino: string) => localStorage.setItem('freo_auth_return', destino);
  const enviar = (e: any) => {
    e.preventDefault();
    const d = new FormData(e.currentTarget), mail = String(d.get('email') || '').trim(), senha = String(d.get('senha') || '');
    void tentar(async () => {
      if (modo === 'criar') {
        const nome = String(d.get('nome') || '').trim(), phone = digitos(d.get('telefone'));
        porEmail(volta);
        const r = await db.auth.signUp({ email: mail, password: senha, options: { emailRedirectTo: RETORNO, data: { full_name: nome, name: nome, phone, account_type: 'pf' } } });
        return r.error ? r : { ok: r.data?.session ? 'Conta criada.' : 'Conta criada. Confirme pelo link que enviamos ao seu e-mail e volte para continuar. Sua sacola e sua dedicatória ficam guardadas neste navegador.' };
      }
      if (modo === 'recuperar') { porEmail('/religioso/entrar?modo=nova-senha'); const r = await db.auth.resetPasswordForEmail(mail, { redirectTo: RETORNO }); return r.error ? r : { ok: 'Se houver uma conta com este e-mail, o link para criar uma nova senha chegará em instantes.' }; }
      if (modo === 'nova-senha') { const r = await db.auth.updateUser({ password: senha }); if (!r.error) navegar('/religioso/conta', true); return r; }
      return db.auth.signInWithPassword({ email: mail, password: senha });
    });
  };
  const link = () => { const mail = email.current; if (!mail?.reportValidity()) return; void tentar(async () => { porEmail(volta); const r = await db.auth.signInWithOtp({ email: mail.value.trim(), options: { emailRedirectTo: RETORNO, shouldCreateUser: false } }); return r.error ? r : { ok: 'Enviamos um link de acesso. Abra o e-mail neste mesmo aparelho para manter sua sacola.' }; }); };
  const google = () => void tentar(async () => { porEmail(volta); return db.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: RETORNO, queryParams: { prompt: 'select_account' } } }); });
  const [titulo, apoio, acao] = ({ criar: ['Criar conta', 'Guarde suas peças, acompanhe pedidos e reencontre suas dedicatórias.', 'Criar minha conta'], recuperar: ['Nova senha', 'Informe seu e-mail. Enviaremos um link para você criar outra senha.', 'Enviar link'], 'nova-senha': ['Nova senha', 'Escolha uma senha com pelo menos 6 caracteres.', 'Salvar nova senha'] } as Record<string, string[]>)[modo] || ['Boas-vindas', 'Acompanhe seus presentes e guarde as peças que quer levar para a próxima celebração.', 'Entrar na minha conta'];
  const senha = <div className="fr-campo"><div><label htmlFor="senha">Senha</label>{modo === 'entrar' && <Elo className="fr-link" para={troca('recuperar')}>Esqueci a senha <CircleHelp size={17} aria-hidden="true" /></Elo>}</div><div className="fr-com-icone"><LockKeyhole size={20} aria-hidden="true" /><input id="senha" name="senha" type={ver ? 'text' : 'password'} required minLength={modo === 'entrar' ? 1 : 6} autoComplete={modo === 'entrar' ? 'current-password' : 'new-password'} /><button type="button" aria-label={ver ? 'Ocultar senha' : 'Mostrar senha'} aria-pressed={ver} onClick={() => setVer(!ver)}>{ver ? <EyeOff size={20} /> : <Eye size={20} />}</button></div></div>;
  return <main id="conteudo" className="fr-login">
    <section className="fr-arte"><img className="fr-fundo" src="/religioso/capa-aparecida.webp" alt="" /><Assinatura /><div><Etiqueta>Celebrações</Etiqueta><p className="fr-titulo">Lembro de você <em>sempre que rezo.</em></p></div></section>
    <section className="fr-entrada"><form key={modo} onSubmit={enviar}>
      <Etiqueta icone={<Heart size={18} aria-hidden="true" />}>Minha conta</Etiqueta><h1 className="fr-titulo">{titulo}<em>.</em></h1><p className="fr-apoio">{apoio}</p>
      {modo === 'criar' && <><div className="fr-campo"><label htmlFor="nome">Nome e sobrenome</label><input id="nome" name="nome" required autoComplete="name" /></div><div className="fr-campo"><label htmlFor="telefone">Telefone</label><input id="telefone" name="telefone" type="tel" autoComplete="tel-national" required minLength={10} /></div></>}
      {modo !== 'nova-senha' && <div className="fr-campo"><label htmlFor="email">E-mail</label><div className="fr-com-icone"><Mail size={20} aria-hidden="true" /><input ref={email} id="email" name="email" type="email" required autoComplete="email" placeholder="voce@exemplo.com" /></div></div>}
      {modo !== 'recuperar' && senha}
      <div role="status" aria-live="polite">{msg.erro && <p className="fr-erro">{msg.erro}</p>}{msg.ok && <p className="fr-notificacao">{msg.ok}</p>}</div>
      <Botao type="submit" disabled={ocupado || usuario === undefined}>{ocupado ? 'Aguarde…' : acao}</Botao>
      {modo === 'entrar' && <><p className="fr-ou"><span>ou</span></p><Botao className="fr-contorno" disabled={ocupado} onClick={link} icone={<Mail size={19} aria-hidden="true" />}>Receber link por e-mail</Botao></>}
      <p className="fr-primeiro">{modo === 'entrar' ? <>Primeiro acesso? <Elo className="fr-link" para={troca('criar')}>Criar conta <ArrowUpRight size={17} aria-hidden="true" /></Elo></> : modo !== 'nova-senha' && <>Já tem conta? <Elo className="fr-link" para={troca('entrar')}>Entrar <ArrowUpRight size={17} aria-hidden="true" /></Elo></>}</p>
      {modo === 'entrar' && <p className="fr-primeiro"><button type="button" className="fr-link" disabled={ocupado} onClick={google}>Entrar com Google</button>{volta === '/religioso/pagamento' && usuario && <Elo className="fr-link" para="/religioso/pagamento">Continuar sem conta</Elo>}</p>}
    </form></section>
  </main>;
}

// ── 05 Conta ──────────────────────────────────────────────────────────────

const ABAS = [['', 'Visão geral', LayoutDashboard], ['pedidos', 'Meus pedidos', Box], ['favoritos', 'Favoritos', Heart], ['celebracoes', 'Celebrações', CalendarDays], ['dedicatorias', 'Dedicatórias', MailOpen]] as const;
const SITUACAO: Record<string, string> = { pendente: 'Aguardando pagamento', recusado: 'Pagamento não aprovado' };
const ETAPAS = ['Recebido', 'Preparação', 'Envio', 'Entrega'];
const rotulo = (p: any) => SITUACAO[situacaoPedido(p)] || ['Pedido recebido', 'Presente em produção', 'Presente a caminho', 'Presente entregue'][Math.max(0, etapaPedido(p))];

function CartaoPedido({ p }: { p: any }) {
  const itens: any[] = Array.isArray(p.items) ? p.items : [], i = itens[0], etapa = etapaPedido(p);
  return <section className="fr-painel fr-pedido"><div className="fr-linha"><h2 className="fr-titulo">{rotulo(p)}</h2><span className="fr-nota">Pedido nº {numeroPedido(p.id)}</span></div>
    <div className="fr-item"><Foto className="fr-mini" src={i?.image_url} /><div><b>{tituloCurto(i?.product_name || 'Pedido')}</b><span>{[variacaoCurta(i?.variant), itens.length > 1 && `e mais ${itens.length - 1}`, reais(centavos(p.total))].filter(Boolean).join(' · ')}</span></div><Elo className="fr-link" para={`/religioso/pedido?id=${p.id}`}>Detalhes <ChevronRight size={17} aria-hidden="true" /></Elo></div>
    {etapa >= 0 && <ol className="fr-trilho" aria-label="Andamento do pedido">{ETAPAS.map((t, n) => <li key={t} className={n <= etapa ? 'fr-feito' : ''} aria-current={n === etapa ? 'step' : undefined}><i>{n < etapa || (n === etapa && n === 3) ? <Check size={13} aria-hidden="true" /> : n === etapa ? '✦' : ''}</i>{t}</li>)}</ol>}
  </section>;
}
export function Conta({ busca }: { busca: URLSearchParams }) {
  const { usuario, registrado, favoritos, produtos, rascunho, cartao, temElegivel } = useLoja();
  const aba = busca.get('aba') || '';
  const [pedidos, setPedidos] = useState<any[] | null>(null);
  const [erro, setErro] = useState('');
  const [perfil, setPerfil] = useState<Perfil | null>(null);
  useTitulo('Minha conta');
  const abrir = useCallback(async () => {
    if (!usuario || !registrado) return;
    setErro('');
    try {
      const [lista, dados] = await Promise.all([carregarPedidos(usuario), carregarPerfil(usuario)]);
      const cartoes = await carregarCartoes(lista.map((p: any) => p.id));
      setPerfil(dados); setPedidos(lista.map((p: any) => ({ ...p, cartao: cartoes.find((c: any) => String(c.order_id) === String(p.id)) || null })));
    } catch (e: any) { setErro(e.message); }
  }, [usuario, registrado]);
  useEffect(() => { void abrir(); }, [abrir]);
  useEffect(() => { if (usuario !== undefined && !registrado) navegar(`/religioso/entrar?volta=${encodeURIComponent(location.pathname + location.search)}`, true); }, [usuario, registrado]);
  if (!registrado) return <><Topo ativo="conta" /><main id="conteudo"><Carregando /></main></>;
  const nome = perfil?.name || nomeDe(usuario), primeiro = nome.split(' ')[0];
  const ativo = pedidos?.find(p => situacaoPedido(p) === 'confirmado' && etapaPedido(p) < 3) || pedidos?.find(p => situacaoPedido(p) === 'pendente');
  const proximas = proximasCelebracoes(), festaPedido = ativo && celebracaoDaPeca((ativo.items || []).map((i: any) => i.product_name).join(' '));
  const festa = proximas.find(c => c.slug === festaPedido?.slug) || proximas[0], outras = proximas.filter(c => c.slug !== festa.slug);
  const lista = (cs: typeof proximas) => <div className="fr-proximas">{cs.map(c => <Elo key={c.slug} para={`/religioso/pecas?festa=${c.slug}`}><Foto className="fr-mini" src={c.foto} /><span>{dataPorExtenso(c.proxima)}<b>{c.nome}</b></span><ArrowUpRight size={20} aria-hidden="true" /></Elo>)}</div>;
  const espera = erro ? <Vazio titulo="Não conseguimos carregar seus pedidos." texto={erro}><Botao onClick={abrir}>Tentar novamente</Botao></Vazio> : !pedidos ? <Carregando texto="Buscando seus pedidos…" /> : null;
  const semPedidos = <section className="fr-painel"><h2 className="fr-titulo">Você ainda não tem pedidos</h2><p className="fr-nota">Quando você comprar um presente, o andamento aparece aqui.</p><Botao para="/religioso/pecas">Escolher uma peça</Botao></section>;
  const guardados = (produtos || []).filter(p => favoritos.includes(String(p.id)));
  const comCartao = (pedidos || []).filter(p => p.cartao);
  const cabeca = (a: string, b?: string) => <div className="fr-linha"><h1 className="fr-titulo">{a}{b && <em>{b}</em>}</h1><Elo className="fr-link" para={INICIO}>Voltar à loja <ArrowUpRight size={18} aria-hidden="true" /></Elo></div>;
  const conteudo = () => {
    if (aba === 'pedidos') return <>{cabeca('Meus ', 'pedidos')}{espera || (pedidos!.length ? pedidos!.map(p => <div key={p.id} className="fr-grupo"><CartaoPedido p={p} />{p.cartao && <Lembrete cartao={p.cartao} preco={p.cartao.unit_price_cents} />}</div>) : semPedidos)}</>;
    if (aba === 'favoritos') return <>{cabeca('Meus ', 'favoritos')}{!produtos ? <Carregando /> : guardados.length ? <div className="fr-grade fr-grade-3">{guardados.map(p => <CartaoPeca key={p.id} p={p} />)}</div> : <section className="fr-painel"><h2 className="fr-titulo">Nenhuma peça guardada</h2><p className="fr-nota">Toque no coração de uma peça para encontrá-la aqui, neste aparelho.</p><Botao para="/religioso/pecas">Ver as peças</Botao></section>}</>;
    if (aba === 'celebracoes') return <>{cabeca('Próximas ', 'celebrações')}{lista(proximas)}</>;
    if (aba === 'dedicatorias') return <>{cabeca('Minhas ', 'dedicatórias')}{(cartao || rascunho.message.trim()) && <section className="fr-painel"><h2 className="fr-titulo">{cartao ? 'No seu pedido atual' : 'Rascunho'}</h2><p className="fr-trecho">“{(cartao || rascunho).message}”</p>{temElegivel ? <Elo className="fr-link" para="/religioso/pagamento">Abrir no pagamento <ArrowRight size={17} aria-hidden="true" /></Elo> : <p className="fr-nota">O texto volta no pagamento da próxima compra.</p>}</section>}{espera || comCartao.map(p => <div key={p.id} className="fr-grupo"><p className="fr-nota">Pedido nº {numeroPedido(p.id)} · {rotulo(p)}</p><Lembrete cartao={p.cartao} preco={p.cartao.unit_price_cents} /></div>)}{!espera && !comCartao.length && !cartao && !rascunho.message.trim() && <section className="fr-painel"><h2 className="fr-titulo">Suas palavras ficam aqui</h2><p className="fr-nota">O cartão com dedicatória é opcional e custa R$ 7,00. Você escolhe e escreve no pagamento.</p><Botao para="/religioso/pecas">Escolher uma peça</Botao></section>}</>;
    if (aba === 'configuracoes') return <>{cabeca('Meus ', 'dados')}{perfil ? <Configuracoes perfil={perfil} aoSalvar={setPerfil} /> : espera}</>;
    return <>{cabeca('Olá, ', primeiro ? `${primeiro}.` : 'boas-vindas.')}
      <section className={`fr-painel-festa fr-menor fr-capa-${festa.slug}`}><img className="fr-fundo" src={festa.slug === 'padroeira' ? '/religioso/capa-aparecida.webp' : festa.foto} alt="" /><div><Etiqueta>{festa.nome}</Etiqueta><h2 className="fr-titulo">{dataPorExtenso(festa.proxima)}</h2><p>{ativo ? (situacaoPedido(ativo) === 'pendente' ? 'Seu pedido aguarda o pagamento.' : etapaPedido(ativo) === 2 ? 'Seu presente está a caminho.' : 'Seu presente está em preparação.') : 'Escolha um presente para esta celebração.'}</p><Botao claro para={ativo ? `/religioso/pedido?id=${ativo.id}` : `/religioso/pecas?festa=${festa.slug}`}>{ativo ? 'Ver meu pedido' : 'Ver coleção'}</Botao></div></section>
      {espera || (ativo ? <><CartaoPedido p={ativo} />{ativo.cartao && <Lembrete cartao={ativo.cartao} preco={ativo.cartao.unit_price_cents} />}</> : pedidos!.length ? <CartaoPedido p={pedidos![0]} /> : semPedidos)}
      <div className="fr-linha"><h2 className="fr-titulo">Próximas celebrações</h2><Elo className="fr-link" para="/religioso/festas">Ver todas <ArrowRight size={18} aria-hidden="true" /></Elo></div>{lista(outras.slice(0, 2))}</>;
  };
  const elo = (id: string, texto: string, Icone: any) => <Elo key={id} para={`/religioso/conta${id && `?aba=${id}`}`} aria-current={aba === id ? 'page' : undefined}><Icone size={21} aria-hidden="true" />{texto}</Elo>;
  return <><Topo ativo="conta" /><main id="conteudo" className="fr-conta fr-faixa">
    <aside><p className="fr-quem-sou"><span className="fr-avatar">{iniciais(nome)}</span><span><b>{nome}</b>Minha conta</span></p><nav aria-label="Minha conta">{ABAS.map(([id, t, I]) => elo(id, t, I))}<hr />{elo('configuracoes', 'Configurações', Settings)}<button type="button" onClick={async () => { await db.auth.signOut(); navegar(INICIO); }}><LogOut size={21} aria-hidden="true" />Sair</button></nav></aside>
    <div className="fr-area">{conteudo()}</div>
  </main></>;
}
function Configuracoes({ perfil, aoSalvar }: { perfil: Perfil; aoSalvar: (p: Perfil) => void }) {
  const { usuario, setAviso } = useLoja();
  return <section className="fr-painel"><form className="fr-formulario" onSubmit={async e => {
    e.preventDefault();
    const d = new FormData(e.currentTarget), novo = { ...perfil, name: String(d.get('nome')).trim(), phone: digitos(d.get('telefone')) };
    try { await salvarPerfil(usuario!, novo); aoSalvar(novo); setAviso('Dados atualizados.'); } catch (x: any) { setAviso(x.message); }
  }}><div className="fr-campo"><label htmlFor="c-nome">Nome e sobrenome</label><input id="c-nome" name="nome" defaultValue={perfil.name} required autoComplete="name" /></div><div className="fr-campo"><label htmlFor="c-tel">Telefone</label><input id="c-tel" name="telefone" type="tel" defaultValue={perfil.phone} autoComplete="tel-national" /></div><Botao type="submit" icone={null}>Salvar</Botao></form><p><a className="fr-link" href="/dashboard.html">Endereços e demais dados na conta da loja <ArrowUpRight size={17} aria-hidden="true" /></a></p></section>;
}

// ── Impressão, só para a equipe ───────────────────────────────────────────

export function Impressao({ id }: { id: string }) {
  const { usuario, registrado } = useLoja();
  const [cartao, setCartao] = useState<any>(undefined);
  const [msg, setMsg] = useState('');
  useTitulo(`Cartão do pedido ${numeroPedido(id)}`);
  useEffect(() => {
    if (usuario === undefined) return;
    if (!registrado) { navegar(`/religioso/entrar?volta=${encodeURIComponent(location.pathname + location.search)}`, true); return; }
    void (async () => {
      const equipe = await db.rpc('is_publication_admin');
      const p = equipe.data === true ? await carregarPedido(id).catch(() => null) : null;
      setCartao(p?.cartao && p.freo_verified_paid_amount !== null && situacaoPedido(p) === 'confirmado' ? p.cartao : null);
    })();
  }, [usuario, registrado, id]);
  if (cartao === undefined) return <Carregando />;
  if (!cartao) return <Vazio titulo="Impressão indisponível." texto="Ela é liberada para a equipe quando o pedido tem cartão e o pagamento foi confirmado." />;
  const marcar = async (etapa: string) => { const r = await db.rpc('mark_dedication_card', { p_order_id: Number(id), p_step: etapa }); if (r.error) setMsg(r.error.message); else { setCartao(await carregarCartoes([id]).then(c => c[0])); setMsg(etapa === 'printed' ? 'Impressão registrada.' : 'Cartão conferido na embalagem.'); } };
  return <main id="conteudo" className="fr-impressao"><Carta cartao={cartao} /><div className="fr-controles">
    <h1 className="fr-titulo">Pedido {numeroPedido(id)}</h1><p>Papel marfim, 10 × 15 cm, sem margens e em tamanho real (100%).</p>
    <Botao icone={<Printer size={19} aria-hidden="true" />} onClick={() => document.fonts.ready.then(() => window.print())}>Imprimir cartão</Botao>
    <Botao className="fr-contorno" icone={<Check size={19} aria-hidden="true" />} onClick={() => marcar('printed')}>{cartao.printed_at ? 'Registrar reimpressão' : 'Marcar como impresso'}</Botao>
    <Botao className="fr-contorno" icone={<Box size={19} aria-hidden="true" />} disabled={!cartao.printed_at || !!cartao.packed_at} onClick={() => marcar('packed')}>{cartao.packed_at ? 'Conferido na embalagem' : 'Conferir na embalagem'}</Botao>
    <p role="status">{msg || (cartao.printed_at ? `Impresso ${cartao.print_count} ${cartao.print_count === 1 ? 'vez' : 'vezes'}. Reimprimir não gera cobrança.` : 'Ainda não impresso.')}</p>
  </div></main>;
}
