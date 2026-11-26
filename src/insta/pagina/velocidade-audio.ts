/**
 * Botão de velocidade dos áudios do direct (mensagens de voz do Instagram Web).
 *
 * Roda dentro da página (preload em modo sandbox). Regras:
 * - só age em elementos <audio>: o vídeo é do player (player.ts) e não é tocado aqui;
 * - mostra um botão flutuante estilizado perto do áudio que toca (ou pausado no meio);
 * - z-index altíssimo (2147483647) para nunca ficar sob bolhas ou janelas de chat;
 * - intercepta HTMLMediaElement.prototype.play para capturar áudios criados em memória;
 * - garante que o áudio não esteja mutado e com volume audível;
 * - o clique avança o ciclo 1x → 1,5x → 2x → 1x; a última velocidade vale para os próximos áudios;
 * - atalhos de teclado 1, 2 e 5 definem velocidade direta quando não estiver digitando.
 */
import { proximaVelocidadeDoCiclo, rotuloVelocidade } from '../nucleo/player-regras';

/** Distância do botão até a borda da tela quando no fallback. */
const MARGEM_CANTO_PX = 32;
/** Folga entre o botão e o áudio. */
const FOLGA_PX = 8;

let iniciado = false;
let velocidade = 1;
let ultimoAudio: HTMLAudioElement | null = null;
let botao: HTMLButtonElement | null = null;
let atualizacaoAgendada = false;
/** Áudios que já têm os ouvintes de play, pause, fim e tempo (ver interceptarPlayDeAudio). */
const audiosComOuvintes = new WeakSet<HTMLAudioElement>();

/** Cria o botão na primeira vez que um áudio toca. */
function garantirBotao(): void {
  if (botao !== null) return;
  const novo = document.createElement('button');
  novo.type = 'button';
  novo.dataset.testid = 'velocidade-audio';
  novo.title = 'Velocidade do áudio (clique para alternar ou tecle 1, 2)';
  novo.style.cssText = [
    'position:fixed',
    'z-index:2147483647',
    'display:none',
    'min-width:48px',
    'height:28px',
    'margin:0',
    'padding:0 12px',
    'border:1px solid rgba(255,255,255,0.25)',
    'border-radius:9999px',
    'background:#18181b',
    'color:#ffffff',
    'cursor:pointer',
    'font:700 12px/26px system-ui,-apple-system,"Segoe UI",sans-serif',
    'text-align:center',
    'user-select:none',
    'box-shadow:0 4px 14px rgba(0,0,0,0.5)',
    'transition:transform 0.15s ease, background 0.15s ease',
  ].join(';');

  novo.addEventListener('mouseenter', () => {
    novo.style.background = '#27272a';
    novo.style.transform = 'scale(1.05)';
  });
  novo.addEventListener('mouseleave', () => {
    novo.style.background = '#18181b';
    novo.style.transform = 'scale(1)';
  });

  // Clicar não tira o foco de onde ele estava: a página segue com o teclado.
  novo.addEventListener('mousedown', (evento) => evento.preventDefault());
  novo.addEventListener('click', aoClicar);
  document.body.appendChild(novo);
  botao = novo;
}

/** Retângulo útil de um elemento: tem tamanho, está visível e aparece na tela. */
function retanguloUtil(elemento: Element): DOMRect | null {
  const caixa = elemento.getBoundingClientRect();
  if (caixa.width < 1 || caixa.height < 1) return null;
  if (caixa.right < 0 || caixa.bottom < 0 || caixa.left > innerWidth || caixa.top > innerHeight) return null;
  if (getComputedStyle(elemento).visibility === 'hidden') return null;
  return caixa;
}

/** Retângulo do áudio ou do contêiner de mensagem visível mais próximo. */
function retanguloDoAudio(audio: HTMLAudioElement): DOMRect | null {
  let atual: Element | null = audio;
  while (atual !== null && atual !== document.documentElement) {
    const caixa = retanguloUtil(atual);
    if (caixa !== null) return caixa;
    atual = atual.parentElement;
  }
  return null;
}

/** Põe o botão ao lado do áudio; se não achar o áudio, perto do botão de pausar/tocar da mensagem. */
function posicionarBotao(elemento: HTMLButtonElement, audio: HTMLAudioElement): void {
  const caixa = retanguloDoAudio(audio);
  if (caixa !== null) {
    const esquerda = Math.min(caixa.right + FOLGA_PX, innerWidth - elemento.offsetWidth - FOLGA_PX);
    const topo = Math.min(caixa.top + (caixa.height - elemento.offsetHeight) / 2, innerHeight - elemento.offsetHeight - FOLGA_PX);
    elemento.style.right = 'auto';
    elemento.style.bottom = 'auto';
    elemento.style.left = `${Math.max(FOLGA_PX, esquerda)}px`;
    elemento.style.top = `${Math.max(FOLGA_PX, topo)}px`;
    return;
  }

  // Se o áudio em si estiver oculto no DOM, procura o controle de voz ativo no direct
  const controleVoz = document.querySelector('button:has(svg[aria-label*="Pausa"], svg[aria-label*="Pause"]), [aria-label*="Pausar"], [aria-label*="Pause"]');
  if (controleVoz) {
    const caixaControle = retanguloUtil(controleVoz);
    if (caixaControle !== null) {
      const esquerda = Math.min(caixaControle.right + FOLGA_PX, innerWidth - elemento.offsetWidth - FOLGA_PX);
      const topo = Math.min(caixaControle.top + (caixaControle.height - elemento.offsetHeight) / 2, innerHeight - elemento.offsetHeight - FOLGA_PX);
      elemento.style.right = 'auto';
      elemento.style.bottom = 'auto';
      elemento.style.left = `${Math.max(FOLGA_PX, esquerda)}px`;
      elemento.style.top = `${Math.max(FOLGA_PX, topo)}px`;
      return;
    }
  }

  // Fallback flutuante acima da barra de mensagem
  elemento.style.left = 'auto';
  elemento.style.top = 'auto';
  elemento.style.right = `${MARGEM_CANTO_PX}px`;
  elemento.style.bottom = '80px';
}

/** Só aparece enquanto o áudio toca, ou pausado no meio (tempo > 0) e sem ter terminado, exclusivo do Direct. */
function deveMostrar(audio: HTMLAudioElement): boolean {
  if (audio.ended) return false;
  const rota = window.location.pathname;
  if (!rota.startsWith('/direct')) return false;
  // Áudio fora da página (conversa trocada ou player solto): só enquanto toca. Pausado, o botão ficaria preso no
  // canto e cobriria o botão de enviar do direct.
  if (!audio.isConnected && audio.paused) return false;
  return !audio.paused || audio.currentTime > 0;
}

/** Mostra o botão ao lado do áudio atual, ou esconde quando ele não deve aparecer. */
function atualizarBotao(): void {
  if (botao === null) return;
  if (ultimoAudio === null || !deveMostrar(ultimoAudio)) {
    botao.style.display = 'none';
    return;
  }
  botao.style.display = 'inline-flex';
  posicionarBotao(botao, ultimoAudio);
}

/** Texto do botão e o aria-label com a velocidade atual. */
function atualizarRotulo(): void {
  if (botao === null) return;
  const rotulo = rotuloVelocidade(velocidade);
  botao.textContent = `⚡ ${rotulo}`;
  botao.setAttribute('aria-label', `Velocidade do áudio: ${rotulo}`);
}

function definirVelocidade(novaVelocidade: number): void {
  velocidade = novaVelocidade;
  if (ultimoAudio !== null) {
    ultimoAudio.playbackRate = velocidade;
  }
  atualizarRotulo();
  atualizarBotao();
}

function aoClicar(): void {
  definirVelocidade(proximaVelocidadeDoCiclo(velocidade));
}

/** Intercepta chamadas a HTMLMediaElement.prototype.play para pegar áudios de voz no Direct. */
function interceptarPlayDeAudio(): void {
  try {
    const playOriginal = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function (this: HTMLMediaElement) {
      if (this instanceof HTMLAudioElement || this.tagName === 'AUDIO') {
        const audio = this as HTMLAudioElement;
        const rota = window.location.pathname;
        if (rota.startsWith('/direct')) {
          ultimoAudio = audio;
          if (velocidade !== 1) audio.playbackRate = velocidade;

          // Os ouvintes entram uma vez por áudio. Sem essa marca, cada play() empilharia mais quatro.
          if (!audiosComOuvintes.has(audio)) {
            audiosComOuvintes.add(audio);
            audio.addEventListener('play', () => {
              ultimoAudio = audio;
              if (velocidade !== 1) audio.playbackRate = velocidade;
              garantirBotao();
              atualizarRotulo();
              atualizarBotao();
            });
            audio.addEventListener('pause', agendarAtualizacao);
            audio.addEventListener('ended', agendarAtualizacao);
            audio.addEventListener('timeupdate', agendarAtualizacao);
          }

          garantirBotao();
          atualizarRotulo();
          atualizarBotao();
        }
      }
      return playOriginal.call(this);
    };
  } catch {}
}

/** Um áudio começou a tocar: no Direct vira o "último" e ganha o botão de velocidade. */
function aoTocar(evento: Event): void {
  const alvo = evento.target;
  if (!(alvo instanceof HTMLAudioElement)) return;
  const rota = window.location.pathname;
  if (!rota.startsWith('/direct')) return;
  ultimoAudio = alvo;
  if (velocidade !== 1) alvo.playbackRate = velocidade;
  garantirBotao();
  atualizarRotulo();
  atualizarBotao();
}

/** Pausa, fim ou avanço do áudio atual: o botão confere se continua visível e onde fica. */
function aoMudarAudio(evento: Event): void {
  if (evento.target === ultimoAudio) agendarAtualizacao();
}

/** Atualiza no próximo quadro, uma vez só, mesmo com muitos eventos de rolagem. */
function agendarAtualizacao(): void {
  if (atualizacaoAgendada) return;
  atualizacaoAgendada = true;
  requestAnimationFrame(() => {
    atualizacaoAgendada = false;
    atualizarBotao();
  });
}

/** Atalhos de teclado quando áudio está ativo (1 para 1x, 2 para 2x, 5 para 1.5x). */
function aoDigitarTecla(evento: KeyboardEvent): void {
  const alvo = evento.target instanceof HTMLElement ? evento.target : null;
  if (alvo && (alvo.tagName === 'INPUT' || alvo.tagName === 'TEXTAREA' || alvo.isContentEditable || alvo.closest?.('[contenteditable="true"]'))) {
    return;
  }
  if (!ultimoAudio || ultimoAudio.ended || (ultimoAudio.paused && ultimoAudio.currentTime === 0)) {
    return;
  }
  if (evento.key === '1') {
    definirVelocidade(1);
  } else if (evento.key === '2') {
    definirVelocidade(2);
  } else if (evento.key === '5') {
    definirVelocidade(1.5);
  }
}

/** Liga o botão. Chamado uma vez pelo preload. */
export function iniciarVelocidadeAudio(): void {
  if (iniciado) return;
  iniciado = true;
  interceptarPlayDeAudio();
  document.addEventListener('play', aoTocar, true);
  document.addEventListener('pause', aoMudarAudio, true);
  document.addEventListener('ended', aoMudarAudio, true);
  document.addEventListener('timeupdate', aoMudarAudio, true);
  document.addEventListener('keydown', aoDigitarTecla, true);
  document.addEventListener('scroll', agendarAtualizacao, { capture: true, passive: true });
  window.addEventListener('resize', agendarAtualizacao, { passive: true });
}
