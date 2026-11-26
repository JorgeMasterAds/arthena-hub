import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './estilos.css';
import { App } from './App';
import { BarraDeAbas } from './componentes/BarraDeAbas';
import { FaixaContas } from './componentes/FaixaContas';
import { Toaster } from '../../painel/componentes/ui/sonner';
import { TooltipProvider } from '../../painel/componentes/ui/tooltip';
import { ProvedorTema, aplicarTema, lerTema } from '../../painel/lib/tema';

const raiz = document.getElementById('root');
if (!raiz) {
  throw new Error('Elemento #root não encontrado no index.html do painel.');
}

// O tema é aplicado antes do primeiro desenho, para a tela não piscar na cor errada.
aplicarTema(lerTema());

// Todas as vistas do painel usam esta página. A faixa de contas (?area=trilho) mostra só as contas; a barra de abas
// (?area=abas) fica acima da área da conta; o resto é o painel.
const parametroArea = new URLSearchParams(window.location.search).get('area');
const abrindoTrilho = parametroArea === 'trilho';
const abrindoBarra = parametroArea === 'abas';

createRoot(raiz).render(
  <StrictMode>
    <ProvedorTema>
      <TooltipProvider>
        {abrindoTrilho ? <FaixaContas /> : abrindoBarra ? <BarraDeAbas /> : <App />}
        <Toaster />
      </TooltipProvider>
    </ProvedorTema>
  </StrictMode>,
);
