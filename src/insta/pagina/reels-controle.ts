/**
 * Controles aprimorados para Reels no Instagram Web (Desktop).
 *
 * Funcionalidades:
 * 1. Clique no meio do Reel: Pausa ou despausa a reprodução (com feedback visual elegante).
 * 2. Clicar no autor, áudio, comentários, curtir, salvar ou legendas mantém o comportamento 100% nativo.
 * 3. Duplo clique no meio do Reel: Curte o Reel com animação de coração ❤️.
 * 4. Roda do mouse sobre o vídeo: Ajusta o volume de 5% em 5% com indicador HUD.
 * 5. Atalhos de teclado no desktop (quando fora de caixas de texto):
 *    - Espaço ou K: Pausar / Despausar
 *    - M: Mutar / Desmutar
 *    - Seta Cima / Baixo: Reel anterior / próximo
 *    - Seta Esquerda / Direita: Voltar / Avançar 5 segundos
 *    - C: Abrir seção de comentários
 *    - L: Curtir Reel
 * 6. Avançar sozinho (preferência "Avançar sozinho no Reels"): quando o Reel termina ou volta ao início (loop), passa para o próximo.
 */

import { marcarMudancaDoUsuario } from './gesto-volume';
import { ehAcaoDeComentario, ehBotaoVerMais, ehElementoInterativo } from './notificacoes-regras';
import { ehRotaDeReels, podeAvancarReel, voltouAoInicio } from './reels-regras';

let iniciado = false;
/** Preferência "Avançar sozinho no Reels". Quem liga é a ponte da página (ver definirAvancarReelsSozinho). */
let avancarSozinho = false;
/** Quando foi o último avanço automático (Date.now). -Infinity: nenhum ainda. */
let ultimoAvancoEm = Number.NEGATIVE_INFINITY;
/** Último tempo visto de cada vídeo. WeakMap: o vídeo que a página remove não fica preso na memória. */
const ultimoTempoDoVideo = new WeakMap<HTMLVideoElement, number>();

/** Retorna o elemento de vídeo do Reel atualmente visível ou mais próximo do centro da tela. */
export function obterVideoReelAtivo(): HTMLVideoElement | null {
  const videos = Array.from(document.querySelectorAll<HTMLVideoElement>('video'));
  if (videos.length === 0) return null;
  if (videos.length === 1) return videos[0];

  const centroY = window.innerHeight / 2;
  let videoMaisProximo: HTMLVideoElement | null = null;
  let menorDistancia = Infinity;

  // Primeiro procura vídeo que esteja tocando no momento
  for (const v of videos) {
    if (!v.paused && !v.ended && v.readyState >= 2) {
      const r = v.getBoundingClientRect();
      if (r.height > 100 && r.top < window.innerHeight && r.bottom > 0) {
        return v;
      }
    }
  }

  // Se nenhum estiver tocando, pega o vídeo mais centralizado verticalmente no viewport
  for (const v of videos) {
    const rect = v.getBoundingClientRect();
    if (rect.height > 100 && rect.width > 100) {
      const centroV = rect.top + rect.height / 2;
      const dist = Math.abs(centroV - centroY);
      if (dist < menorDistancia) {
        menorDistancia = dist;
        videoMaisProximo = v;
      }
    }
  }

  return videoMaisProximo || videos[0];
}

/** Encontra o contêiner raiz do Reel correspondente a um vídeo ou elemento. */
export function obterConteinerDoReel(elemento: HTMLElement): HTMLElement | null {
  let atual: HTMLElement | null = elemento;
  while (atual && atual.tagName !== 'BODY' && atual.tagName !== 'HTML') {
    if (
      atual.tagName === 'ARTICLE' ||
      atual.tagName === 'SECTION' ||
      atual.getAttribute('role') === 'presentation' ||
      atual.getAttribute('role') === 'region' ||
      atual.querySelector('video')
    ) {
      if (atual.clientHeight >= 300) {
        return atual;
      }
    }
    atual = atual.parentElement;
  }
  return null;
}

/** Exibe um indicador animado no centro do vídeo (Play, Pausa, Coração, Volume). */
function mostrarFeedbackHud(tipo: 'play' | 'pause' | 'like' | 'volume' | 'mute' | 'tempo', textoOuIcone: string, video: HTMLVideoElement): void {
  const pai = video.parentElement;
  if (!pai) return;

  // Garante que o pai tenha posição relativa para abrigar o HUD centrado
  const posPai = window.getComputedStyle(pai).position;
  if (posPai === 'static') {
    pai.style.position = 'relative';
  }

  // Remove HUD anterior se houver
  const anterior = pai.querySelector('.arth-reels-hud');
  if (anterior && anterior.parentElement) {
    anterior.parentElement.removeChild(anterior);
  }

  const hud = document.createElement('div');
  hud.className = 'arth-reels-hud';
  hud.style.cssText = `
    position: absolute;
    top: 50%;
    left: 50%;
    transform: translate(-50%, -50%) scale(0.85);
    background: rgba(15, 23, 42, 0.88);
    color: #ffffff;
    font-size: ${tipo === 'like' ? '48px' : tipo === 'tempo' || tipo === 'volume' ? '18px' : '36px'};
    font-weight: 700;
    width: ${tipo === 'tempo' || tipo === 'volume' ? 'auto' : '80px'};
    height: ${tipo === 'tempo' || tipo === 'volume' ? 'auto' : '80px'};
    padding: ${tipo === 'tempo' || tipo === 'volume' ? '10px 20px' : '0'};
    border-radius: ${tipo === 'tempo' || tipo === 'volume' ? '9999px' : '50%'};
    display: flex;
    align-items: center;
    justify-content: center;
    pointer-events: none;
    z-index: 2147483640;
    backdrop-filter: blur(8px);
    -webkit-backdrop-filter: blur(8px);
    box-shadow: 0 10px 25px rgba(0, 0, 0, 0.45), 0 0 0 1px rgba(255, 255, 255, 0.2);
    opacity: 0;
    transition: opacity 0.15s ease-out, transform 0.15s cubic-bezier(0.175, 0.885, 0.32, 1.275);
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
  `;

  hud.textContent = textoOuIcone;
  pai.appendChild(hud);

  // Anima entrada
  requestAnimationFrame(() => {
    hud.style.opacity = '1';
    hud.style.transform = 'translate(-50%, -50%) scale(1)';
  });

  // Anima saída e remove
  setTimeout(() => {
    hud.style.opacity = '0';
    hud.style.transform = 'translate(-50%, -50%) scale(1.15)';
    setTimeout(() => {
      if (hud.parentElement) {
        hud.parentElement.removeChild(hud);
      }
    }, 200);
  }, 450);
}

/** Verifica se um clique deve ser tratado como alternância de Play/Pausa no Reel. */
export function devePausarReelAoClicar(alvo: HTMLElement, video: HTMLVideoElement): boolean {
  if (!alvo || !video) return false;

  // 1. Links (autor, perfil, áudio): deixa o clique nativo!
  if (alvo.closest('a')) {
    return false;
  }

  // 2. Comentários (balão, botão, lista de comentários, formulário): deixa nativo!
  if (
    ehAcaoDeComentario(alvo) ||
    alvo.closest('[aria-label*="coment" i], [aria-label*="comment" i]') ||
    alvo.closest('form, textarea, input, [contenteditable="true"]') ||
    alvo.closest('[data-testid="comments-container"]')
  ) {
    return false;
  }

  // 3. Botões e ações nativas (Curtir, Salvar, Compartilhar, Áudio/Som, Opções, Seguir)
  if (
    ehElementoInterativo(alvo) ||
    alvo.closest('button, [role="button"]') ||
    alvo.closest(
      '[aria-label*="curtir" i], [aria-label*="like" i], [aria-label*="som" i], [aria-label*="áudio" i], [aria-label*="audio" i], [aria-label*="compartilhar" i], [aria-label*="share" i], [aria-label*="salvar" i], [aria-label*="save" i], [aria-label*="opções" i], [aria-label*="options" i]'
    )
  ) {
    return false;
  }

  // 4. Botão "... mais" para expandir a legenda
  if (ehBotaoVerMais(alvo)) {
    return false;
  }

  // 5. Diálogos ou modais
  if (alvo.closest('[role="dialog"]')) {
    return false;
  }

  // 6. Controles do player interno (se houver)
  if (alvo.closest('.ai-player, .ai-pilula, #arth-gestos-canvas, #arth-gestos-hud')) {
    return false;
  }

  return true;
}

/** Alterna Play / Pausa no Reel e exibe o feedback visual. */
export function alternarPlayPausaReel(video: HTMLVideoElement): void {
  if (video.paused) {
    video.play().catch(() => undefined);
    mostrarFeedbackHud('play', '▶', video);
  } else {
    video.pause();
    mostrarFeedbackHud('pause', '⏸', video);
  }
}

let ultimoCliqueTempo = 0;
let ultimoCliqueAlvo: HTMLElement | null = null;

function aoClicar(evento: MouseEvent): void {
  if (evento.button !== 0) return; // Só botão esquerdo

  const alvo = evento.target instanceof HTMLElement ? evento.target : null;
  if (!alvo) return;

  const rota = window.location.pathname;
  const ehRotaReels = rota.startsWith('/reels') || rota.startsWith('/reel/');

  // Procura vídeo no contêiner ou o vídeo ativo
  const videoMaisProximo = alvo.closest('video') || (ehRotaReels ? obterVideoReelAtivo() : null);
  if (!videoMaisProximo) return;

  // Se não estiver apto para alternar play/pausa (é link, botão, comentário, etc.)
  if (!devePausarReelAoClicar(alvo, videoMaisProximo)) {
    return;
  }

  // Detecta duplo clique para curtir ❤️
  const agora = Date.now();
  if (agora - ultimoCliqueTempo < 300 && ultimoCliqueAlvo === alvo) {
    ultimoCliqueTempo = 0;
    ultimoCliqueAlvo = null;

    evento.preventDefault();
    evento.stopPropagation();

    // Tenta achar o botão Curtir no Reel correspondente
    const conteiner = obterConteinerDoReel(videoMaisProximo);
    if (conteiner) {
      const botaoCurtir = conteiner.querySelector<HTMLElement>(
        'button[aria-label*="Curtir"], button[aria-label*="Like"], [role="button"][aria-label*="Curtir"]'
      );
      if (botaoCurtir) {
        botaoCurtir.click();
      }
    }
    mostrarFeedbackHud('like', '❤️', videoMaisProximo);
    return;
  }

  ultimoCliqueTempo = agora;
  ultimoCliqueAlvo = alvo;

  // Clique no meio do Reel: Pausa ou Despausa
  evento.preventDefault();
  evento.stopPropagation();
  alternarPlayPausaReel(videoMaisProximo);
}

/** Atalhos de teclado no desktop para Reels */
function aoTeclar(evento: KeyboardEvent): void {
  // Ctrl+C, Alt+seta etc. ficam com o navegador.
  if (evento.ctrlKey || evento.metaKey || evento.altKey) return;
  const alvo = evento.target as HTMLElement | null;
  if (
    alvo &&
    (alvo.tagName === 'INPUT' ||
      alvo.tagName === 'TEXTAREA' ||
      alvo.isContentEditable ||
      alvo.getAttribute('role') === 'textbox')
  ) {
    return;
  }

  const rota = window.location.pathname;
  const ehRotaReels = rota.startsWith('/reels') || rota.startsWith('/reel/');
  if (!ehRotaReels) return;

  const video = obterVideoReelAtivo();
  if (!video) return;

  // Tecla tratada aqui não chega ao player (player.ts), senão a mesma tecla age duas vezes.
  const TECLAS_DO_REELS = [' ', 'k', 'K', 'm', 'M', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'l', 'L', 'c', 'C'];
  if (TECLAS_DO_REELS.includes(evento.key)) evento.stopImmediatePropagation();

  switch (evento.key) {
    case ' ':
    case 'k':
    case 'K':
      evento.preventDefault();
      alternarPlayPausaReel(video);
      break;

    case 'm':
    case 'M':
      evento.preventDefault();
      marcarMudancaDoUsuario();
      video.muted = !video.muted;
      mostrarFeedbackHud(video.muted ? 'mute' : 'volume', video.muted ? '🔇' : '🔊', video);
      break;

    case 'ArrowUp':
      evento.preventDefault();
      window.scrollBy({ top: -window.innerHeight * 0.85, behavior: 'smooth' });
      break;

    case 'ArrowDown':
      evento.preventDefault();
      irParaProximoReel();
      break;

    case 'ArrowLeft':
      evento.preventDefault();
      video.currentTime = Math.max(0, video.currentTime - 5);
      mostrarFeedbackHud('tempo', '⏪ -5s', video);
      break;

    case 'ArrowRight':
      evento.preventDefault();
      video.currentTime = Math.min(video.duration || Infinity, video.currentTime + 5);
      mostrarFeedbackHud('tempo', '⏩ +5s', video);
      break;

    case 'l':
    case 'L': {
      evento.preventDefault();
      const conteiner = obterConteinerDoReel(video);
      const botaoCurtir = conteiner?.querySelector<HTMLElement>(
        'button[aria-label*="Curtir"], button[aria-label*="Like"], [role="button"][aria-label*="Curtir"]'
      );
      if (botaoCurtir) botaoCurtir.click();
      mostrarFeedbackHud('like', '❤️', video);
      break;
    }

    case 'c':
    case 'C': {
      evento.preventDefault();
      const conteiner = obterConteinerDoReel(video);
      const botaoComent = conteiner?.querySelector<HTMLElement>(
        'button[aria-label*="Coment" i], button[aria-label*="Comment" i], [role="button"][aria-label*="Coment" i]'
      );
      if (botaoComent) botaoComent.click();
      break;
    }
  }
}

/** Controle de volume com a roda do mouse sobre o vídeo do Reel */
function aoRolarMouse(evento: WheelEvent): void {
  const alvo = evento.target instanceof HTMLElement ? evento.target : null;
  if (!alvo) return;

  const rota = window.location.pathname;
  if (!rota.startsWith('/reels') && !rota.startsWith('/reel/')) return;

  const video = alvo.closest('video') || obterVideoReelAtivo();
  if (!video) return;

  const rect = video.getBoundingClientRect();
  const sobreVideo =
    evento.clientX >= rect.left &&
    evento.clientX <= rect.right &&
    evento.clientY >= rect.top &&
    evento.clientY <= rect.bottom;

  if (!sobreVideo) return;

  // Intercepta e ajusta o volume
  evento.preventDefault();
  marcarMudancaDoUsuario();
  const passo = 0.05;
  if (evento.deltaY < 0) {
    // Rolou para cima: aumenta volume
    video.muted = false;
    video.volume = Math.min(1, Number((video.volume + passo).toFixed(2)));
  } else {
    // Rolou para baixo: diminui volume
    video.volume = Math.max(0, Number((video.volume - passo).toFixed(2)));
    if (video.volume === 0) video.muted = true;
  }

  const porcentagem = Math.round((video.muted ? 0 : video.volume) * 100);
  const icone = video.muted || porcentagem === 0 ? '🔇' : porcentagem < 50 ? '🔉' : '🔊';
  mostrarFeedbackHud('volume', `${icone} ${porcentagem}%`, video);
}

/** Passa para o próximo Reel. A seta para baixo usa a mesma rolagem. */
function irParaProximoReel(): void {
  window.scrollBy({ top: window.innerHeight * 0.85, behavior: 'smooth' });
}

/** O foco está numa caixa de texto (comentário, busca), então o avanço espera. */
function digitandoAgora(): boolean {
  const ativo = document.activeElement as HTMLElement | null;
  return (
    ativo !== null &&
    (ativo.tagName === 'INPUT' ||
      ativo.tagName === 'TEXTAREA' ||
      ativo.isContentEditable ||
      ativo.getAttribute('role') === 'textbox')
  );
}

/** Há um diálogo visível aberto, como os comentários: o avanço espera. */
function dialogoAberto(): boolean {
  return Array.from(document.querySelectorAll<HTMLElement>('[role="dialog"]')).some((dialogo) => {
    const caixa = dialogo.getBoundingClientRect();
    return caixa.width > 0 && caixa.height > 0;
  });
}

/** Avança se o vídeo que terminou (ou voltou ao início) é o do Reel visível e nada do usuário está em andamento. */
function avancarSeAplicavel(video: HTMLVideoElement): void {
  const pode = podeAvancarReel({
    ligado: avancarSozinho,
    emReels: ehRotaDeReels(window.location.pathname),
    digitando: digitandoAgora(),
    dialogoAberto: dialogoAberto(),
    videoEhOVisivel: obterVideoReelAtivo() === video,
    desdeUltimoAvancoMs: Date.now() - ultimoAvancoEm,
  });
  if (!pode) return;
  ultimoAvancoEm = Date.now();
  irParaProximoReel();
}

/** Reel que termina sem repetir. O Instagram costuma repetir (loop), então este caso é raro. */
function aoTerminarVideo(evento: Event): void {
  const video = evento.target;
  if (video instanceof HTMLVideoElement) avancarSeAplicavel(video);
}

/** Acompanha o tempo de cada vídeo: a volta do loop (do fim para o começo) também conta como término. */
function aoAtualizarTempo(evento: Event): void {
  const video = evento.target;
  if (!(video instanceof HTMLVideoElement)) return;
  const anterior = ultimoTempoDoVideo.get(video);
  const atual = video.currentTime;
  ultimoTempoDoVideo.set(video, atual);
  if (anterior !== undefined && voltouAoInicio(anterior, atual, video.duration)) {
    avancarSeAplicavel(video);
  }
}

/** Liga ou desliga o avanço automático. A ponte da página chama quando a configuração chega ou muda. */
export function definirAvancarReelsSozinho(ligado: boolean): void {
  avancarSozinho = ligado === true;
}

/** Inicializa os controles inteligentes de Reels na página. */
export function iniciarControlesReels(): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  if (iniciado) return;
  iniciado = true;

  window.addEventListener('click', aoClicar, true);
  window.addEventListener('keydown', aoTeclar, true);
  window.addEventListener('wheel', aoRolarMouse, { passive: false });
  // Fim do Reel e volta do loop: escuta de captura, porque esses eventos não sobem pela árvore de elementos.
  window.addEventListener('ended', aoTerminarVideo, true);
  window.addEventListener('timeupdate', aoAtualizarTempo, true);
}
