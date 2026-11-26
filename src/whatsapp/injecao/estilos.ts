/**
 * Estilos da injeção. O CSS da página não entra no Shadow DOM, e o estilo inline do anfitrião zera a herança
 * (all: initial). Tema escuro fixo, com as cores da marca só no monograma.
 */

import { LARGURA_FAIXA_FOTOS, TAMANHO_FOTO_FAIXA } from './faixa-fotos-regras';
import { LARGURA_COLUNA_NAVEGACAO } from './vertical-regras';

/** Estilo inline do anfitrião do cabeçalho: sem herança do CSS da página e alinhado na barra. */
export const ESTILO_ANFITRIAO_CABECALHO = 'all: initial; display: inline-flex; align-items: center;';

/** Estilo inline do botão de respostas, na barra de botões do rodapé: ocupa só o espaço do botão. */
export const ESTILO_ANFITRIAO_CAIXA = 'all: initial; display: inline-flex; align-items: center; flex: none; margin: 0 4px;';

/**
 * Estilo inline da camada de menus: fixa no canto da janela, sem tamanho próprio, acima do conteúdo da página.
 * O z-index fica perto do máximo: os painéis e modais do WhatsApp não cobrem o menu.
 */
export const ESTILO_ANFITRIAO_MENUS =
  'all: initial; display: block; position: fixed; top: 0; left: 0; width: 0; height: 0; z-index: 2147483000;';

/**
 * Modo app do WhatsApp na janela estreita (vertical ou celular): a lista de conversas ou a conversa aberta ocupam o espaço
 * ao lado da coluna de ícones do WhatsApp, que continua visível. Sem conversa aberta, só a lista. Nada aqui fixa largura
 * em pixels: a tela que aparece recebe o que sobra da linha (flex), e a outra some.
 * Ajustes do WhatsApp atual: a linha das colunas tem min-width de 748 px (zerada); o cabeçalho da conversa tem um bloco vazio
 * de 232 px (escondido); a gaveta do contato (marcada pelo vertical.ts) ocupa a área da conversa; as camadas vazias da
 * gaveta perdem a borda clara, que aparecia como linha branca.
 */
export const ESTILO_PAGINA_VERTICAL = `
html[data-arthena-modo="vertical"] {
  overflow-x: hidden !important;
}
html[data-arthena-modo="vertical"] *:has(> [data-arthena-vertical]) {
  min-width: 0 !important;
  width: 100% !important;
  max-width: 100% !important;
}
html[data-arthena-modo="vertical"] *:has(> [data-testid="wa-web-main-screen"]) {
  overflow-x: hidden !important;
}
html[data-arthena-modo="vertical"] [data-arthena-vertical="navegacao"] {
  flex: 0 0 ${LARGURA_COLUNA_NAVEGACAO}px !important;
  width: ${LARGURA_COLUNA_NAVEGACAO}px !important;
  min-width: ${LARGURA_COLUNA_NAVEGACAO}px !important;
  max-width: ${LARGURA_COLUNA_NAVEGACAO}px !important;
  box-sizing: border-box;
}
html[data-arthena-modo="vertical"] [data-arthena-vertical="navegacao"] [data-testid^="navbar-"] svg {
  width: 20px !important;
  height: 20px !important;
}
html[data-arthena-modo="vertical"] [data-arthena-vertical="lista"],
html[data-arthena-modo="vertical"] [data-arthena-vertical="conversa"] {
  flex: 1 1 0% !important;
  min-width: 0 !important;
  max-width: 100% !important;
}
html[data-arthena-modo="vertical"] [data-arthena-vertical] #pane-side,
html[data-arthena-modo="vertical"] [data-arthena-vertical] #main {
  min-width: 0 !important;
  max-width: 100% !important;
  width: 100% !important;
}
html[data-arthena-modo="vertical"][data-arthena-tela="lista"] [data-arthena-vertical="conversa"],
html[data-arthena-modo="vertical"][data-arthena-tela="conversa"] [data-arthena-vertical="lista"] {
  display: none !important;
}
html[data-arthena-modo="vertical"] #main header > div:empty {
  display: none !important;
}
html[data-arthena-modo="vertical"][data-arthena-gaveta="aberta"] [data-testid="drawer-right"] {
  left: calc(${LARGURA_COLUNA_NAVEGACAO}px + var(--arthena-faixa-largura, 0px)) !important;
  right: 0 !important;
  width: auto !important;
  max-width: none !important;
  min-width: 0 !important;
}
html[data-arthena-modo="vertical"] [data-testid="drawer-left"],
html[data-arthena-modo="vertical"] [data-testid="drawer-middle"] {
  border: 0 !important;
}
[data-arthena-voltar] {
  display: none;
}
html[data-arthena-modo="vertical"][data-arthena-tela="conversa"] [data-arthena-voltar] {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: 0 0 auto;
  width: 36px;
  height: 36px;
  margin: 0 4px;
  padding: 0;
  border: 0;
  border-radius: 50%;
  background: transparent;
  color: inherit;
  cursor: pointer;
}
html[data-arthena-modo="vertical"][data-arthena-faixa="sim"] {
  --arthena-faixa-largura: ${LARGURA_FAIXA_FOTOS}px;
}
/* A faixa só aparece no modo estreito (regra abaixo). Fora dele fica escondida, mesmo que o elemento esteja na página. */
[data-arthena-faixa-fotos] {
  display: none !important;
}
html[data-arthena-modo="vertical"] [data-arthena-faixa-fotos] {
  flex: 0 0 ${LARGURA_FAIXA_FOTOS}px !important;
  box-sizing: border-box;
  width: ${LARGURA_FAIXA_FOTOS}px !important;
  min-width: 0 !important;
  max-width: ${LARGURA_FAIXA_FOTOS}px !important;
  display: flex !important;
  flex-direction: column;
  flex-wrap: nowrap;
  align-items: center;
  gap: 6px;
  padding: 6px 0 0;
  overflow: hidden;
  background: #1d1f1f;
}
html[data-arthena-modo="vertical"] [data-arthena-botao-arquivadas] {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: 0 0 auto;
  box-sizing: border-box;
  width: 34px;
  height: 34px;
  margin: 0;
  padding: 0;
  border: 0;
  border-radius: 50%;
  background: #2a3942;
  color: #aebac1;
  cursor: pointer;
}
html[data-arthena-modo="vertical"] [data-arthena-botao-arquivadas] svg {
  display: block;
  width: 20px;
  height: 20px;
}
html[data-arthena-modo="vertical"] [data-arthena-botao-arquivadas]:hover {
  background: #3b4a54;
}
html[data-arthena-modo="vertical"] [data-arthena-botao-arquivadas]:focus-visible {
  outline: 2px solid #e9edef;
  outline-offset: 2px;
}
html[data-arthena-modo="vertical"][data-arthena-visao-arquivadas="sim"] [data-arthena-botao-arquivadas] {
  background: #25d366;
  color: #111b21;
}
html[data-arthena-modo="vertical"] [data-arthena-faixa-lista] {
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  align-items: center;
  gap: 6px;
  box-sizing: border-box;
  width: 100%;
  min-height: 0;
  padding: 0 0 6px;
  overflow-x: hidden;
  overflow-y: auto;
  /* Roda e arrasto de toque rolam só a faixa, sem passar a rolagem para o WhatsApp atrás dela. */
  overscroll-behavior: contain;
  touch-action: pan-y;
}
/*
 * Visão de arquivadas: a gaveta do WhatsApp fica invisível e sem ponteiro (continua com layout, então a lista dela ainda rola).
 * Sem o ponteiro de cada parte, o cabeçalho da gaveta cobria o botão da faixa e engolia o clique.
 */
html[data-arthena-modo="vertical"][data-arthena-visao-arquivadas="sim"] [data-testid="drawer-left"] {
  opacity: 0 !important;
}
html[data-arthena-modo="vertical"][data-arthena-visao-arquivadas="sim"] [data-testid="drawer-left"] * {
  pointer-events: none !important;
}
/* Sonda da lista escondida: a lista principal ganha layout, mas não aparece nem recebe ponteiro. Usada pela varredura. */
html[data-arthena-sonda][data-arthena-modo="vertical"][data-arthena-tela="conversa"] [data-arthena-vertical="lista"] {
  display: flex !important;
  position: fixed !important;
  inset: 0 !important;
  visibility: visible !important;
  opacity: 0 !important;
  pointer-events: none !important;
  z-index: -1 !important;
}
html[data-arthena-modo="vertical"] [data-arthena-foto] {
  position: relative;
  display: flex;
  flex: 0 0 auto;
  align-items: center;
  justify-content: center;
  box-sizing: border-box;
  width: ${TAMANHO_FOTO_FAIXA}px;
  height: ${TAMANHO_FOTO_FAIXA}px;
  margin: 0;
  padding: 0;
  border: 0;
  border-radius: 50%;
  overflow: visible;
  background: #2a3942;
  color: #aebac1;
  cursor: pointer;
}
html[data-arthena-modo="vertical"] [data-arthena-foto] img {
  display: block;
  width: ${TAMANHO_FOTO_FAIXA}px;
  height: ${TAMANHO_FOTO_FAIXA}px;
  border-radius: 50%;
  object-fit: cover;
}
html[data-arthena-modo="vertical"] [data-arthena-foto] svg {
  display: block;
  width: 20px;
  height: 20px;
}
html[data-arthena-modo="vertical"] [data-arthena-foto-texto] {
  color: #e9edef;
  font: 600 12px/1 "Segoe UI", Arial, sans-serif;
}
html[data-arthena-modo="vertical"] [data-arthena-foto][aria-current="true"] {
  box-shadow: 0 0 0 2px #1d1f1f, 0 0 0 3px #25d366;
}
/* Foto sem contorno de foco: o clique deixa o botão focado, e o contorno azul ou verde se confundia com a conversa aberta.
   O anel verde (aria-current) é só da conversa aberta. */
html[data-arthena-modo="vertical"] [data-arthena-foto],
html[data-arthena-modo="vertical"] [data-arthena-foto]:focus,
html[data-arthena-modo="vertical"] [data-arthena-foto]:focus-visible {
  outline: none;
}
html[data-arthena-modo="vertical"] [data-arthena-bolinha] {
  position: absolute;
  top: -2px;
  right: -2px;
  box-sizing: border-box;
  min-width: 15px;
  height: 15px;
  padding: 0 4px;
  border-radius: 999px;
  background: #25d366;
  color: #111b21;
  font: 700 9px/15px "Segoe UI", Arial, sans-serif;
  text-align: center;
}
html:has(#arthena-privacidade) [data-arthena-foto-texto] {
  filter: blur(6px);
  transition: filter 0.15s;
}
html:has(#arthena-privacidade) [data-arthena-foto]:hover [data-arthena-foto-texto] {
  filter: none;
}
`;

/**
 * Barras de rolagem da página do WhatsApp: somem em todas as telas e modos. A rolagem continua pela roda e pelo toque;
 * só a barra deixa de aparecer. Folha separada, sempre na página.
 */
export const ESTILO_SEM_BARRAS_DE_ROLAGEM = `
html * {
  scrollbar-width: none !important;
}
html *::-webkit-scrollbar {
  display: none !important;
  width: 0 !important;
  height: 0 !important;
}
`;

/** Folha de estilo dentro do Shadow DOM. Cores fixas (tema escuro); nenhuma regra usa !important. */
export const ESTILO_COMPONENTES = `
*, *::before, *::after { box-sizing: border-box; }

.barra-cabecalho {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  margin: 0 8px;
  font: 500 13px/1.3 "Segoe UI", Arial, sans-serif;
  color: #e9edef;
}

.botao-marca,
.botao-caixa,
.botao-lembrar {
  display: inline-grid;
  place-items: center;
  padding: 0;
  border: 0;
  border-radius: 50%;
  background: none;
  cursor: pointer;
}

.botao-marca { width: 34px; height: 34px; }
.botao-caixa { width: 36px; height: 36px; }
.botao-lembrar { width: 34px; height: 34px; color: #aebac1; }
.botao-marca svg,
.botao-caixa svg { width: 100%; height: 100%; display: block; }
.botao-lembrar svg { width: 20px; height: 20px; display: block; }

.botao-marca:hover,
.botao-caixa:hover,
.botao-lembrar:hover,
.chip-nota:hover { filter: brightness(1.08); }

.botao-marca:focus-visible,
.botao-caixa:focus-visible,
.botao-lembrar:focus-visible,
.chip-nota:focus-visible,
.item:focus-visible,
.busca:focus-visible,
.tentar:focus-visible {
  outline: 2px solid #25d366;
  outline-offset: 2px;
}

.chip,
.chip-falta,
.chip-nota {
  max-width: 160px;
  padding: 3px 10px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  border-radius: 999px;
  background: #1d3a2d;
  border: 1px solid #2c6b4c;
  color: #8fe3b1;
  font: 500 12px/1.4 "Segoe UI", Arial, sans-serif;
}

.chip-falta {
  background: #3a2a12;
  border-color: #7a5418;
  color: #ffc46b;
}

/* Neutro: a nota não é nem etapa (verde) nem alerta (âmbar). Cinzas do próprio WhatsApp, para aparecer no cabeçalho. */
.chip-nota {
  background: #2a3942;
  border-color: #54656f;
  color: #e9edef;
  text-align: left;
  cursor: pointer;
}

/* Contador da caixa de texto: só leitura e sem clique. Âmbar quando passa do limite, como o chip de falta. */
.contador-texto {
  position: fixed;
  z-index: 40;
  max-width: 260px;
  padding: 2px 9px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  border-radius: 999px;
  background: #233138;
  border: 1px solid #2f3e46;
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.35);
  color: #aebac1;
  font: 400 11.5px/1.4 "Segoe UI", Arial, sans-serif;
  pointer-events: none;
}

.contador-texto-aviso {
  background: #3a2a12;
  border-color: #7a5418;
  color: #ffc46b;
}

.menu {
  position: fixed;
  top: 0;
  left: 0;
  z-index: 50;
  display: flex;
  flex-direction: column;
  gap: 2px;
  width: 300px;
  max-width: calc(100vw - 16px);
  max-height: min(420px, calc(100vh - 16px));
  padding: 6px;
  background: #233138;
  color: #e9edef;
  border: 1px solid #2f3e46;
  border-radius: 12px;
  box-shadow: 0 12px 32px rgba(0, 0, 0, 0.45);
  font: 400 14px/1.35 "Segoe UI", Arial, sans-serif;
}

.item {
  display: flex;
  flex-direction: column;
  gap: 4px;
  width: 100%;
  padding: 9px 10px;
  border: 0;
  border-radius: 8px;
  background: transparent;
  color: inherit;
  font: inherit;
  text-align: left;
  cursor: pointer;
}

.item:hover { background: #2a3942; }

.linha-topo {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.titulo-item {
  min-width: 0;
  font-weight: 600;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.tag {
  flex: none;
  padding: 1px 7px;
  border-radius: 999px;
  background: #1d3a2d;
  color: #8fe3b1;
  font-size: 11px;
}

.previa {
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
  color: #8696a0;
  font-size: 12.5px;
}

.titulo {
  padding: 4px 6px 6px;
  font-weight: 600;
}

.busca {
  width: 100%;
  padding: 8px 10px;
  border: 1px solid #2f3e46;
  border-radius: 8px;
  background: #111b21;
  color: #e9edef;
  font: inherit;
}

.busca::placeholder { color: #8696a0; }

.lista {
  display: flex;
  flex-direction: column;
  gap: 2px;
  max-height: 300px;
  margin-top: 4px;
  overflow-y: auto;
}

.estado {
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 14px 10px;
  color: #8696a0;
  text-align: center;
}

.aviso {
  padding: 4px 6px 0;
  color: #f7a7a0;
  font-size: 12.5px;
}

.tentar {
  align-self: center;
  margin-top: 6px;
  padding: 6px 12px;
  border: 1px solid #2f3e46;
  border-radius: 8px;
  background: #111b21;
  color: #e9edef;
  font: inherit;
  cursor: pointer;
}

.girando {
  display: inline-block;
  width: 14px;
  height: 14px;
  margin-right: 8px;
  border: 2px solid #2f3e46;
  border-top-color: #25d366;
  border-radius: 50%;
  animation: girar 0.8s linear infinite;
}

.toast {
  position: fixed;
  right: 16px;
  bottom: 16px;
  z-index: 60;
  max-width: 340px;
  padding: 10px 14px;
  border-radius: 10px;
  background: #233138;
  border: 1px solid #2f3e46;
  color: #e9edef;
  box-shadow: 0 12px 32px rgba(0, 0, 0, 0.45);
  font: 400 13.5px/1.35 "Segoe UI", Arial, sans-serif;
}

.toast.erro { border-color: #8a3b36; color: #f7a7a0; }

@keyframes girar { to { transform: rotate(360deg); } }

@media (prefers-reduced-motion: reduce) {
  .girando { animation: none; }
}
`;
