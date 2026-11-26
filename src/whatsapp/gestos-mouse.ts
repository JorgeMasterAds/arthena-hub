/**
 * Reconhecimento de gestos do mouse (estilo CRXMouse / Gestos do Chrome).
 *
 * Permite ao usuário segurar o botão direito do mouse e arrastar para executar ações:
 * - Esquerda (←): Voltar
 * - Direita (→): Avançar
 * - Cima (↑): Rolar até o topo da página
 * - Baixo (↓): Rolar até o fim da página
 * - Cima-Baixo ou Baixo-Cima (⟲): Recarregar página
 */

export type DirecaoGesto = 'L' | 'R' | 'U' | 'D';

export interface Ponto {
  x: number;
  y: number;
}

export interface AcaoGesto {
  id: 'voltar' | 'avancar' | 'topo' | 'fim' | 'recarregar';
  rotulo: string;
  icone: string;
}

export const ACOES_GESTO: Record<string, AcaoGesto> = {
  L: { id: 'voltar', rotulo: 'Voltar', icone: '←' },
  R: { id: 'avancar', rotulo: 'Avançar', icone: '→' },
  U: { id: 'topo', rotulo: 'Topo da página', icone: '↑' },
  D: { id: 'fim', rotulo: 'Fim da página', icone: '↓' },
  UD: { id: 'recarregar', rotulo: 'Recarregar', icone: '⟲' },
  DU: { id: 'recarregar', rotulo: 'Recarregar', icone: '⟲' },
};

export const LIMIAR_ATIVACAO_PX = 18;
export const LIMIAR_DIRECAO_PX = 28;

/**
 * Calcula a direção entre dois pontos se a distância atingir o limiar.
 * Retorna 'L' (esquerda), 'R' (direita), 'U' (cima), 'D' (baixo) ou null se abaixo do limiar.
 */
export function calcularDirecao(origem: Ponto, destino: Ponto, limiar = LIMIAR_DIRECAO_PX): DirecaoGesto | null {
  const dx = destino.x - origem.x;
  const dy = destino.y - origem.y;
  const absX = Math.abs(dx);
  const absY = Math.abs(dy);

  if (Math.max(absX, absY) < limiar) {
    return null;
  }

  if (absX >= absY) {
    return dx < 0 ? 'L' : 'R';
  } else {
    return dy < 0 ? 'U' : 'D';
  }
}

/**
 * Retorna a ação associada a uma sequência de direções (ex.: ['L'] -> Voltar, ['R'] -> Avançar).
 */
export function identificarGesto(direcoes: readonly DirecaoGesto[]): AcaoGesto | null {
  if (direcoes.length === 0) return null;
  const chave = direcoes.join('');
  return ACOES_GESTO[chave] ?? null;
}

export interface OpcoesGestos {
  onVoltar?: () => void;
  onAvancar?: () => void;
  onTopo?: () => void;
  onFim?: () => void;
  onRecarregar?: () => void;
}

let iniciado = false;

function rolarElementoOuJanela(direcao: 'topo' | 'fim'): void {
  const scrollMaxJanela =
    Math.max(document.body?.scrollHeight || 0, document.documentElement?.scrollHeight || 0) - window.innerHeight;
  if (scrollMaxJanela > 30) {
    window.scrollTo({
      top: direcao === 'topo' ? 0 : Math.max(document.body?.scrollHeight || 0, document.documentElement?.scrollHeight || 0),
      behavior: 'smooth',
    });
    return;
  }

  // Tenta encontrar container interno rolável
  const elementos = Array.from(document.querySelectorAll<HTMLElement>('*'));
  for (const el of elementos) {
    if (el.scrollHeight > el.clientHeight + 40) {
      const estilo = window.getComputedStyle(el);
      if (estilo.overflowY === 'auto' || estilo.overflowY === 'scroll') {
        el.scrollTo({
          top: direcao === 'topo' ? 0 : el.scrollHeight,
          behavior: 'smooth',
        });
        return;
      }
    }
  }

  window.scrollTo({
    top: direcao === 'topo' ? 0 : Math.max(document.body?.scrollHeight || 0, document.documentElement?.scrollHeight || 0),
    behavior: 'smooth',
  });
}

/**
 * Ativa os gestos do mouse na janela atual.
 */
export function iniciarGestosDoMouse(opcoes: OpcoesGestos = {}): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  if (iniciado) return;
  iniciado = true;

  let pressionandoDireito = false;
  let pontoInicial: Ponto | null = null;
  let ultimoPonto: Ponto | null = null;
  const direcoes: DirecaoGesto[] = [];
  const trajetoria: Ponto[] = [];
  let gestoAtivo = false;
  let deveSuprimirMenu = false;

  let canvas: HTMLCanvasElement | null = null;
  let ctx: CanvasRenderingContext2D | null = null;
  let hud: HTMLDivElement | null = null;

  function obterOuCriarCanvas(): HTMLCanvasElement | null {
    const raiz = document.body || document.documentElement;
    if (!raiz) return null;

    if (!canvas || !canvas.parentElement) {
      canvas = document.createElement('canvas');
      canvas.id = 'arth-gestos-canvas';
      canvas.style.cssText =
        'position:fixed;top:0;left:0;width:100vw;height:100vh;pointer-events:none;z-index:2147483646;';

      const dpr = window.devicePixelRatio || 1;
      canvas.width = Math.round(window.innerWidth * dpr);
      canvas.height = Math.round(window.innerHeight * dpr);
      raiz.appendChild(canvas);

      ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.scale(dpr, dpr);
      }
    }
    return canvas;
  }

  function obterOuCriarHud(): HTMLDivElement | null {
    const raiz = document.body || document.documentElement;
    if (!raiz) return null;

    if (!hud || !hud.parentElement) {
      hud = document.createElement('div');
      hud.id = 'arth-gestos-hud';
      hud.style.cssText = `
        position: fixed;
        pointer-events: none;
        z-index: 2147483647;
        background: rgba(15, 23, 42, 0.94);
        color: #f8fafc;
        padding: 8px 18px;
        border-radius: 9999px;
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
        font-size: 14px;
        font-weight: 600;
        line-height: 1;
        letter-spacing: -0.01em;
        box-shadow: 0 10px 25px -5px rgba(0, 0, 0, 0.55), 0 0 0 1px rgba(255, 255, 255, 0.2);
        backdrop-filter: blur(12px);
        -webkit-backdrop-filter: blur(12px);
        display: flex;
        align-items: center;
        gap: 8px;
        white-space: nowrap;
        transform: translate(-50%, -100%);
        transition: opacity 0.1s ease;
      `;
      raiz.appendChild(hud);
    }
    return hud;
  }

  function atualizarVisual(x: number, y: number, acao: AcaoGesto | null): void {
    if (!ctx || !canvas) return;

    // Redesenha a linha de rastro
    ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);
    if (trajetoria.length > 1) {
      ctx.lineWidth = 4;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.shadowBlur = 10;
      ctx.shadowColor = '#00f2fe';
      ctx.strokeStyle = '#00f2fe';

      ctx.beginPath();
      ctx.moveTo(trajetoria[0].x, trajetoria[0].y);
      for (let i = 1; i < trajetoria.length; i++) {
        ctx.lineTo(trajetoria[i].x, trajetoria[i].y);
      }
      ctx.stroke();
    }

    // Atualiza o crachá HUD próximo ao cursor
    if (acao) {
      const el = obterOuCriarHud();
      if (el) {
        el.innerHTML = `<span style="font-size:18px;font-weight:700;color:#00f2fe;line-height:1;">${acao.icone}</span><span>${acao.rotulo}</span>`;
        const posX = Math.min(window.innerWidth - 80, Math.max(80, x));
        const posY = Math.max(50, y - 28);
        el.style.left = `${posX}px`;
        el.style.top = `${posY}px`;
        el.style.opacity = '1';
      }
    } else if (hud) {
      hud.style.opacity = '0';
    }
  }

  function limparVisual(): void {
    if (canvas && canvas.parentElement) {
      canvas.parentElement.removeChild(canvas);
      canvas = null;
      ctx = null;
    }
    if (hud && hud.parentElement) {
      hud.parentElement.removeChild(hud);
      hud = null;
    }
  }

  function cancelarGesto(): void {
    pressionandoDireito = false;
    pontoInicial = null;
    ultimoPonto = null;
    direcoes.length = 0;
    trajetoria.length = 0;
    gestoAtivo = false;
    limparVisual();
  }

  /** Alguma caixa de texto da página (mensagem, comentário) tem texto escrito. */
  function temTextoDigitado(): boolean {
    const campos = document.querySelectorAll<HTMLElement>('textarea, input[type="text"], [contenteditable="true"]');
    return Array.from(campos).some((campo) => {
      const valor = campo instanceof HTMLTextAreaElement || campo instanceof HTMLInputElement ? campo.value : campo.textContent;
      return (valor ?? '').trim() !== '';
    });
  }

  function executarAcao(acao: AcaoGesto): void {
    switch (acao.id) {
      case 'voltar':
        if (opcoes.onVoltar) opcoes.onVoltar();
        else window.history.back();
        break;
      case 'avancar':
        if (opcoes.onAvancar) opcoes.onAvancar();
        else window.history.forward();
        break;
      case 'topo':
        if (opcoes.onTopo) opcoes.onTopo();
        else rolarElementoOuJanela('topo');
        break;
      case 'fim':
        if (opcoes.onFim) opcoes.onFim();
        else rolarElementoOuJanela('fim');
        break;
      case 'recarregar':
        // Texto digitado numa caixa (rascunho de mensagem) se perderia: pergunta antes.
        if (temTextoDigitado() && !window.confirm('Há texto digitado numa caixa de mensagem. Recarregar a página e perder esse texto?')) break;
        if (opcoes.onRecarregar) opcoes.onRecarregar();
        else window.location.reload();
        break;
    }
  }

  window.addEventListener(
    'mousedown',
    (e: MouseEvent) => {
      // Se já estava segurando o botão direito e clicou no esquerdo (rocker / cancelamento)
      if (pressionandoDireito && e.button === 0) {
        deveSuprimirMenu = true;
        cancelarGesto();
        return;
      }

      if (e.button === 2) {
        pressionandoDireito = true;
        pontoInicial = { x: e.clientX, y: e.clientY };
        ultimoPonto = { x: e.clientX, y: e.clientY };
        direcoes.length = 0;
        trajetoria.length = 0;
        trajetoria.push({ x: e.clientX, y: e.clientY });
        gestoAtivo = false;
      }
    },
    true
  );

  window.addEventListener(
    'mousemove',
    (e: MouseEvent) => {
      if (!pressionandoDireito || !pontoInicial || !ultimoPonto) return;

      const atual: Ponto = { x: e.clientX, y: e.clientY };
      const distTotal = Math.hypot(atual.x - pontoInicial.x, atual.y - pontoInicial.y);

      // Só ativa quando moveu além do limiar mínimo de segurança
      if (!gestoAtivo && distTotal >= LIMIAR_ATIVACAO_PX) {
        gestoAtivo = true;
        obterOuCriarCanvas();
      }

      if (!gestoAtivo) return;

      trajetoria.push(atual);

      const novaDirecao = calcularDirecao(ultimoPonto, atual, LIMIAR_DIRECAO_PX);
      if (novaDirecao) {
        const ultimaAdicionada = direcoes[direcoes.length - 1];
        if (ultimaAdicionada !== novaDirecao && direcoes.length < 3) {
          direcoes.push(novaDirecao);
        }
        ultimoPonto = atual;
      }

      const acao = identificarGesto(direcoes);
      atualizarVisual(e.clientX, e.clientY, acao);
    },
    true
  );

  window.addEventListener(
    'mouseup',
    (e: MouseEvent) => {
      if (e.button !== 2) return;

      if (gestoAtivo && direcoes.length > 0) {
        const acao = identificarGesto(direcoes);
        if (acao) {
          deveSuprimirMenu = true;
          executarAcao(acao);
        }
      }

      cancelarGesto();
    },
    true
  );

  window.addEventListener(
    'contextmenu',
    (e: MouseEvent) => {
      if (deveSuprimirMenu) {
        e.preventDefault();
        e.stopPropagation();
        deveSuprimirMenu = false;
      }
    },
    true
  );

  window.addEventListener('keydown', (e: KeyboardEvent) => {
    if (e.key === 'Escape' && pressionandoDireito) {
      deveSuprimirMenu = true;
      cancelarGesto();
    }
  });

  window.addEventListener('blur', () => {
    cancelarGesto();
  });
}
