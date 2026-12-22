import { ipcRenderer } from 'electron';
import { CANAIS_PAGINA } from './canais-locais';

/**
 * Modo privacidade no Direct do Instagram: desfoca a lista de conversas, as mensagens e as fotos até o mouse passar
 * por cima. Vale só nas páginas /direct. O valor é a mesma preferência do WhatsApp, guardada pelo processo principal;
 * o atalho Ctrl+Shift+X pede a troca, e o painel e todas as contas mudam juntos.
 */

/** Seletores do desfoque. Se o Instagram mudar a página, ajuste só aqui. */
const SELETORES = {
  desfocados: ['[role="listitem"]', '[role="row"]', '[role="gridcell"]', 'img', 'video'],
  conteineres: ['[role="listitem"]', '[role="row"]', '[role="gridcell"]'],
};

/** Classe no <html> enquanto o desfoque vale (modo ligado e página /direct). */
const CLASSE_ATIVA = 'arth-privacidade-direct';
const ID_ESTILO = 'arthena-privacidade-direct';
/** Intervalo de conferência da rota: o Instagram troca de página sem recarregar. */
const INTERVALO_ROTA_MS = 1000;

const escopo = (seletor: string): string => `html.${CLASSE_ATIVA} ${seletor}`;
const CSS_PRIVACIDADE = [
  `${SELETORES.desfocados.map(escopo).join(', ')} { filter: blur(6px); transition: filter 0.15s; }`,
  `${SELETORES.desfocados.map((s) => `${escopo(s)}:hover`).join(', ')} { filter: none; }`,
  ...SELETORES.conteineres.map((s) => `${escopo(s)}:hover img, ${escopo(s)}:hover video { filter: none; }`),
].join('\n');

let ativo = false;

function garantirEstilo(): void {
  if (document.getElementById(ID_ESTILO) !== null) return;
  const raiz = document.head ?? document.documentElement;
  if (raiz === null) return;
  const estilo = document.createElement('style');
  estilo.id = ID_ESTILO;
  estilo.textContent = CSS_PRIVACIDADE;
  raiz.appendChild(estilo);
  // O Instagram bloqueia <style> em algumas páginas (CSP): o estilo não entra e o desfoque não aparece. Nesse caso a
  // mesma regra entra por construção (adoptedStyleSheets), que a CSP não barra. Onde o <style> entra, nada muda.
  if (estilo.sheet === null) {
    try {
      const folha = new CSSStyleSheet();
      folha.replaceSync(CSS_PRIVACIDADE);
      document.adoptedStyleSheets = [...document.adoptedStyleSheets, folha];
    } catch {
      // Sem a folha, o modo segue ligado, só sem o desfoque nesta página.
    }
  }
}

/** Liga a classe só com o modo ligado e na página do Direct. */
function atualizar(): void {
  const valer = ativo && window.location.pathname.startsWith('/direct');
  if (valer) garantirEstilo();
  document.documentElement.classList.toggle(CLASSE_ATIVA, valer);
}

/** Liga o modo privacidade do Direct. O preload chama uma vez. */
export function iniciarPrivacidadeDoDirect(): void {
  ipcRenderer.on(CANAIS_PAGINA.modoPrivacidade, (_evento, dados: unknown) => {
    ativo = typeof dados === 'object' && dados !== null && (dados as { ativo?: unknown }).ativo === true;
    atualizar();
  });
  window.addEventListener(
    'keydown',
    (evento: KeyboardEvent) => {
      // Ctrl+Shift+X. A tecla segurada (repeat) não pede outra troca. AltGr (Ctrl+Alt) não conta.
      if (evento.repeat || !evento.ctrlKey || !evento.shiftKey || evento.altKey || evento.key.toLowerCase() !== 'x') return;
      ipcRenderer.send(CANAIS_PAGINA.alternarModoPrivacidade);
    },
    true
  );
  window.setInterval(atualizar, INTERVALO_ROTA_MS);
  window.addEventListener('popstate', atualizar);
}
