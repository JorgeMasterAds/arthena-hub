/**
 * Reposiciona a janela/dock flutuante de mensagens do Instagram Web
 * do canto inferior direito para o canto inferior esquerdo (ao lado da barra de navegação).
 *
 * Roda no preload em modo sandbox.
 */

let iniciado = false;

function obterPosicaoEsquerda(): number {
  const nav = document.querySelector('nav, [role="navigation"]');
  if (nav) {
    const rect = nav.getBoundingClientRect();
    if (rect.right > 0 && rect.right < window.innerWidth / 2) {
      return Math.max(80, Math.round(rect.right + 12));
    }
  }
  return 80;
}

function aplicarEstilosCss(): void {
  const id = 'arthena-estilos-dock-mensagens';
  if (document.getElementById(id)) return;

  const style = document.createElement('style');
  style.id = id;
  style.textContent = `
    .arthena-dock-mensagens-esquerda {
      left: var(--arthena-dock-left, 80px) !important;
      right: auto !important;
    }
  `;
  document.head?.appendChild(style);
}

function ehElementoDoDock(el: Element): boolean {
  if (!(el instanceof HTMLElement)) return false;
  // Não mexe nos nossos próprios componentes (player, HUD, botão de áudio)
  if (el.dataset.arthenaPlayer || el.dataset.testid === 'velocidade-audio' || el.id?.startsWith('arthena')) {
    return false;
  }

  const estilo = window.getComputedStyle(el);
  if (estilo.position !== 'fixed') return false;

  const rect = el.getBoundingClientRect();
  // Deve estar encostado ou próximo do rodapé (bottom >= window.innerHeight - 100)
  if (rect.bottom < window.innerHeight - 100) return false;

  // Conteúdo textual ou ícone indicativo de mensagens
  const texto = (el.textContent || '').trim().toLowerCase();
  const temTextoMensagens = texto.includes('mensagens') || texto.includes('messages') || texto.startsWith('bate-papo');
  const temIconeDirect = Boolean(
    el.querySelector('svg[aria-label*="Direct" i], svg[aria-label*="Mensagen" i], [aria-label*="Direct" i], [aria-label*="Mensagen" i]')
  );

  return temTextoMensagens || temIconeDirect;
}

let observador: MutationObserver | null = null;
let agendado = false;

/** Liga a observação do body (inserção de nós e mudança de style/class). */
function observar(): void {
  if (observador && document.body) {
    observador.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['style', 'class'] });
  }
}

function reposicionarDocks(): void {
  // No layout de celular (identificador de iPhone do modo celular) a barra inferior do Instagram já traz o Direct, e
  // ela fica fixa embaixo da tela: não é o dock de mensagens e não pode ser mudada de lugar.
  if (/iPhone/.test(navigator.userAgent)) return;
  const leftPx = obterPosicaoEsquerda();
  const valorLeft = `${leftPx}px`;
  if (document.documentElement.style.getPropertyValue('--arthena-dock-left') !== valorLeft) {
    document.documentElement.style.setProperty('--arthena-dock-left', valorLeft);
  }

  // A observação sai enquanto escrevemos: senão as próprias mudanças de style/class disparam outra rodada, sem fim.
  observador?.disconnect();
  try {
    // Procura elementos com position: fixed no final do DOM
    const elementos = document.querySelectorAll('div[style*="position: fixed"], div[style*="bottom:"], body > div');
    for (const el of Array.from(elementos)) {
      if (ehElementoDoDock(el)) {
        const htmlEl = el as HTMLElement;
        if (!htmlEl.classList.contains('arthena-dock-mensagens-esquerda')) {
          htmlEl.classList.add('arthena-dock-mensagens-esquerda');
        }
        if (htmlEl.style.getPropertyValue('left') !== valorLeft) {
          htmlEl.style.setProperty('left', valorLeft, 'important');
        }
        if (htmlEl.style.getPropertyValue('right') !== 'auto') {
          htmlEl.style.setProperty('right', 'auto', 'important');
        }
      }
    }
  } finally {
    observar();
  }
}

/** Muitas mudanças seguidas no DOM viram uma rodada só, no próximo quadro. */
function agendarReposicao(): void {
  if (agendado) return;
  agendado = true;
  requestAnimationFrame(() => {
    agendado = false;
    reposicionarDocks();
  });
}

export function iniciarDockMensagens(): void {
  if (iniciado) return;
  iniciado = true;

  aplicarEstilosCss();
  observador = new MutationObserver(agendarReposicao);

  if (document.body) {
    reposicionarDocks();
  } else {
    document.addEventListener('DOMContentLoaded', reposicionarDocks);
  }

  window.addEventListener('resize', agendarReposicao, { passive: true });
}
