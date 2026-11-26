/**
 * Modo Foco na página do Instagram Web.
 *
 * Quando ativo:
 * - Bloqueia acesso à Página Inicial ("/") e aos Reels ("/reels/", "/reel/");
 * - Se a página estiver numa rota bloqueada, exibe imediatamente um painel limpo de foco
 *   (impedindo distração com feed/vídeos) e redireciona para o Direct;
 * - Intercepta cliques nos atalhos de Página Inicial e Reels na barra de navegação.
 */
import { rotaBloqueadaModoFoco, URL_DESTINO_MODO_FOCO } from '../nucleo/modo-foco';

const ID_ESTILO = 'arthena-estilo-modo-foco';
const ID_PAINEL = 'arthena-painel-modo-foco';
const ID_AVISO = 'arthena-aviso-modo-foco';

let iniciado = false;
let ativo = false;
let timerAviso: ReturnType<typeof setTimeout> | null = null;
let ultimoRedirecionamentoEm = 0;

function pausarMidiasNaTela(): void {
  for (const video of Array.from(document.querySelectorAll('video'))) {
    try {
      video.pause();
    } catch {
      // Ignora falha em elemento já descartado pelo React.
    }
  }
}

function garantirEstilo(): void {
  if (document.getElementById(ID_ESTILO)) return;
  const style = document.createElement('style');
  style.id = ID_ESTILO;
  // Some com os atalhos da Página inicial e dos Reels (barra lateral, barra de baixo do modo celular e logo),
  // só enquanto o Modo Foco estiver ligado. Desligado, o atributo sai do <html> e tudo volta como era.
  style.textContent = `
    html[data-arthena-modo-foco="ativo"] a[href="/"],
    html[data-arthena-modo-foco="ativo"] a[href="https://www.instagram.com/"],
    html[data-arthena-modo-foco="ativo"] a[href^="/reels"],
    html[data-arthena-modo-foco="ativo"] a[href^="https://www.instagram.com/reels"] {
      display: none !important;
    }
  `;
  (document.head ?? document.documentElement).appendChild(style);
}

function mostrarAvisoCurto(texto: string): void {
  if (!document.body) return;
  let aviso = document.getElementById(ID_AVISO);
  if (!aviso) {
    aviso = document.createElement('div');
    aviso.id = ID_AVISO;
    aviso.style.cssText = [
      'position:fixed',
      'top:18px',
      'left:50%',
      'transform:translateX(-50%)',
      'z-index:2147483647',
      'padding:8px 16px',
      'border-radius:9999px',
      'background:#18181b',
      'color:#fafafa',
      'border:1px solid rgba(16,185,129,0.45)',
      'box-shadow:0 8px 24px rgba(0,0,0,0.55)',
      'font:600 12.5px/18px system-ui,-apple-system,"Segoe UI",sans-serif',
      'pointer-events:none',
      'transition:opacity 0.2s ease',
    ].join(';');
    document.body.appendChild(aviso);
  }
  aviso.textContent = texto;
  aviso.style.opacity = '1';
  if (timerAviso !== null) clearTimeout(timerAviso);
  timerAviso = setTimeout(() => {
    if (aviso) aviso.style.opacity = '0';
  }, 2400);
}

function mostrarEscudoModoFoco(mostrar: boolean): void {
  const existente = document.getElementById(ID_PAINEL);
  if (!mostrar) {
    existente?.remove();
    return;
  }
  pausarMidiasNaTela();
  if (existente || !document.body) return;

  const painel = document.createElement('div');
  painel.id = ID_PAINEL;
  painel.style.cssText = [
    'position:fixed',
    'inset:0',
    'z-index:2147483640',
    'display:flex',
    'flex-direction:column',
    'align-items:center',
    'justify-content:center',
    'gap:14px',
    'padding:24px',
    'background:#09090b',
    'color:#fafafa',
    'font-family:system-ui,-apple-system,"Segoe UI",sans-serif',
    'text-align:center',
  ].join(';');

  const selo = document.createElement('span');
  selo.textContent = 'Modo Foco ativo';
  selo.style.cssText =
    'padding:4px 12px;border-radius:9999px;background:rgba(16,185,129,0.16);color:#34d399;border:1px solid rgba(16,185,129,0.35);font-size:12px;font-weight:600;';

  const titulo = document.createElement('h2');
  titulo.textContent = 'Página Inicial e Reels estão bloqueados';
  titulo.style.cssText = 'margin:0;font-size:18px;font-weight:700;letter-spacing:-0.01em;';

  const subtitulo = document.createElement('p');
  subtitulo.textContent = 'Indo para as suas mensagens (Direct). Para desligar o Modo Foco, use Configurações no painel.';
  subtitulo.style.cssText = 'margin:0;max-width:360px;font-size:13px;line-height:1.5;color:#a1a1aa;';

  const botaoDirect = document.createElement('button');
  botaoDirect.type = 'button';
  botaoDirect.textContent = 'Ir para o Direct agora';
  botaoDirect.style.cssText =
    'margin-top:6px;padding:8px 18px;border-radius:10px;border:0;background:#10b981;color:#052e16;font-size:13px;font-weight:700;cursor:pointer;';
  botaoDirect.addEventListener('click', () => {
    window.location.replace(URL_DESTINO_MODO_FOCO);
  });

  painel.append(selo, titulo, subtitulo, botaoDirect);
  document.body.appendChild(painel);
}

function verificarRotaAtual(): void {
  if (!ativo) {
    document.documentElement.removeAttribute('data-arthena-modo-foco');
    mostrarEscudoModoFoco(false);
    return;
  }

  garantirEstilo();
  document.documentElement.setAttribute('data-arthena-modo-foco', 'ativo');

  if (rotaBloqueadaModoFoco(window.location.href)) {
    mostrarEscudoModoFoco(true);
    const agora = Date.now();
    if (agora - ultimoRedirecionamentoEm > 1200) {
      ultimoRedirecionamentoEm = agora;
      window.location.replace(URL_DESTINO_MODO_FOCO);
    }
  } else {
    mostrarEscudoModoFoco(false);
  }
}

function aoClicarEmLink(evento: MouseEvent): void {
  if (!ativo) return;
  const alvo = evento.target instanceof HTMLElement ? evento.target : null;
  const ancora = alvo?.closest('a');
  if (!(ancora instanceof HTMLAnchorElement) || !ancora.href) return;

  if (rotaBloqueadaModoFoco(ancora.href)) {
    evento.preventDefault();
    evento.stopPropagation();
    mostrarAvisoCurto('Modo Foco ligado: Feed e Reels bloqueados. Desligue em Configurações.');
    if (rotaBloqueadaModoFoco(window.location.href)) {
      window.location.replace(URL_DESTINO_MODO_FOCO);
    }
  }
}

export function definirModoFoco(novoAtivo: boolean): void {
  ativo = novoAtivo === true;
  verificarRotaAtual();
}

export function iniciarModoFoco(ativoInicial = false): void {
  ativo = ativoInicial === true;
  if (!iniciado) {
    iniciado = true;
    window.addEventListener('click', aoClicarEmLink, true);
    window.addEventListener('popstate', verificarRotaAtual);
    // Acompanha trocas de rota SPA (pushState/replaceState) do React Router do Instagram
    const observador = new MutationObserver(() => {
      if (ativo) verificarRotaAtual();
    });
    const raiz = document.body ?? document.documentElement;
    if (raiz) {
      observador.observe(raiz, { childList: true, subtree: true });
    }
  }
  verificarRotaAtual();
}
