import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './religioso.css';
import { Botao, INICIO, Loja, Topo, Vazio, useLocal } from './base';
import { Dedicatoria, Festas, Inicio, Pecas, Produto } from './vitrine';
import { Pagamento, Pedido, Sacola } from './compra';
import { Conta, Entrar, Impressao } from './conta';

function Rotas() {
  const url = useLocal(), busca = url.searchParams, rota = url.pathname.replace(/\/$/, '');
  if (rota === '/produto') return <Produto key={busca.get('id')} id={busca.get('id') || ''} />;
  switch (rota.replace(/^\/religioso/, '')) {
    case '': return <Inicio />;
    case '/festas': return <Festas />;
    case '/pecas': return <Pecas busca={busca} />;
    case '/dedicatoria': return <Dedicatoria />;
    case '/entrar': return <Entrar busca={busca} />;
    case '/conta': return <Conta busca={busca} />;
    case '/sacola': return <Sacola />;
    case '/pagamento': return <Pagamento />;
    case '/pedido': return <Pedido key={busca.get('id')} id={busca.get('id') || ''} />;
    case '/impressao': return <Impressao id={busca.get('pedido') || ''} />;
    default: return <><Topo /><main id="conteudo"><Vazio titulo="Página não encontrada."><Botao para={INICIO}>Ir para o início</Botao></Vazio></main></>;
  }
}
createRoot(document.getElementById('root')!).render(<StrictMode><Loja><Rotas /></Loja></StrictMode>);
