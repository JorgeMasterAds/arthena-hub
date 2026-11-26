import { StrictMode, useEffect, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import './estilos.css';
import { App } from './App';
import { FaixaContas } from './componentes/FaixaContas';
import { Toaster } from './componentes/ui/sonner';
import { TooltipProvider } from './componentes/ui/tooltip';
import { ProvedorTema, aplicarTema, lerTema } from './lib/tema';
import { aplicarPlataformaDoTema, lerPlataformaDoTema } from './lib/tema-plataforma';
import { ehModoCompacto, fecharGaveta, useLayoutPainel } from './lib/layout-painel';
import { cn } from './lib/utils';
import { TelaMenuConta } from './componentes/TelaMenuConta';
import { TelaSobre } from './telas/Sobre';
import { BarraDeAbas } from '../insta/painel/componentes/BarraDeAbas';

const raiz = document.getElementById('root');
if (!raiz) {
  throw new Error('Elemento #root não encontrado no index.html do painel.');
}

// O tema é aplicado antes do primeiro desenho, para a tela não piscar na cor errada.
aplicarTema(lerTema());

/**
 * Envoltório do painel. No modo largo não ocupa espaço (display: contents). Nos modos vertical e celular o painel é uma
 * gaveta: a área da conta escurece por trás, um toque no escurecido fecha, e a tecla Esc também.
 */
function JanelaDoPainel({ children }: { children: ReactNode }) {
  const layout = useLayoutPainel();
  const compacto = ehModoCompacto(layout);
  const gavetaAberta = compacto && layout?.gavetaAberta === true;

  useEffect(() => {
    if (!gavetaAberta) return;
    function aoApertarTecla(evento: KeyboardEvent) {
      if (evento.key !== 'Escape' || evento.defaultPrevented) return;
      // Diálogos, menus e listas tratam o próprio Esc: a gaveta só fecha quando nada deles está aberto.
      if (document.querySelector('[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"]') !== null) return;
      fecharGaveta();
    }
    window.addEventListener('keydown', aoApertarTecla);
    return () => window.removeEventListener('keydown', aoApertarTecla);
  }, [gavetaAberta]);

  if (!compacto) {
    return <div className="contents">{children}</div>;
  }
  return (
    <div
      className={cn('fixed inset-0 z-50 flex bg-black/50', layout?.painelADireita ? 'justify-end' : 'justify-start')}
      onMouseDown={(evento) => {
        // Só o escurecido (a própria camada, não o painel nem um diálogo dele) fecha a gaveta.
        if (evento.target === evento.currentTarget) fecharGaveta();
      }}
    >
      {children}
    </div>
  );
}

// Modo do layout e gaveta vêm do processo principal (ver useLayoutPainel). A faixa de contas (?area=trilho) mostra só as
// contas; a barra de abas (?area=abas) fica acima da área da conta no topo quando uma conta Instagram está aberta; o
// menu de conta (?area=menu-conta&id=...) é a janela pequena do botão direito. O resto é o painel.
const parametros = new URLSearchParams(window.location.search);
const abrindoSobre = parametros.get('tela') === 'sobre';
const abrindoTrilho = parametros.get('area') === 'trilho';
const abrindoBarra = parametros.get('area') === 'abas';
const contaDoMenu = parametros.get('area') === 'menu-conta' ? parametros.get('id') : null;

// O tom da conta entra antes do primeiro desenho, como o tema. A barra de abas é sempre do Instagram.
aplicarPlataformaDoTema(abrindoBarra ? 'instagram' : lerPlataformaDoTema());

createRoot(raiz).render(
  <StrictMode>
    <ProvedorTema>
      <TooltipProvider>
        {abrindoSobre ? (
          <TelaSobre />
        ) : (
          <>
            {contaDoMenu !== null ? (
              <TelaMenuConta contaId={contaDoMenu} />
            ) : abrindoTrilho ? (
              <FaixaContas />
            ) : abrindoBarra ? (
              <BarraDeAbas />
            ) : (
              <JanelaDoPainel>
                <App />
              </JanelaDoPainel>
            )}
            <Toaster />
          </>
        )}
      </TooltipProvider>
    </ProvedorTema>
  </StrictMode>,
);
