import { ipcRenderer } from 'electron';
import { CANAIS_PAGINA } from './canais-locais';
import {
  ehAcaoDeComentario,
  ehBotaoDeAcaoDaNotificacao,
  ehBotaoVerMais,
  ehElementoInterativo,
  encontrarLinkDaNotificacao,
  encontrarLinkParaMenuContexto,
  estaNoPainelDeNotificacoes,
  extrairUsuarioDeNotificacaoSeguidor,
} from './notificacoes-regras';

export {
  ehAcaoDeComentario,
  ehBotaoDeAcaoDaNotificacao,
  ehBotaoVerMais,
  ehElementoInterativo,
  encontrarLinkDaNotificacao,
  encontrarLinkParaMenuContexto,
  estaNoPainelDeNotificacoes,
  extrairUsuarioDeNotificacaoSeguidor,
};

let iniciado = false;

/** Link https do Instagram (instagram.com ou subdomínio). Outros endereços não abrem aba do app. */
function linkDoInstagram(href: string): boolean {
  try {
    const url = new URL(href);
    return url.protocol === 'https:' && (url.hostname === 'instagram.com' || url.hostname.endsWith('.instagram.com'));
  } catch {
    return false;
  }
}

/**
 * Trata cliques na página.
 *
 * Regra fundamental:
 * No Feed, nas publicações, nos diálogos/modais de post ([role="dialog"]), na área de comentários,
 * nos reels, no explorar e nos perfis:
 * O Instagram Web gerencia 100% das interações via React (expandir "... mais",
 * "Ver todos os comentários", "Ver mais comentários", "Responder", "Ver respostas",
 * curtir comentários, escrever comentários, etc.).
 *
 * NUNCA interceptamos cliques com botão esquerdo fora do painel de notificações!
 * O clique nativo do Instagram ocorre 100% desimpedido.
 *
 * Apenas na gaveta lateral de notificações (Heart icon):
 * Se o usuário clicar no texto estático de uma notificação (span não clicável no Instagram Web desktop),
 * acionamos o clique na miniatura correspondente (link.click()) para navegar nativamente pelo SPA.
 */
function navegarParaUrl(urlDestino: string): void {
  if (!urlDestino || typeof window === 'undefined' || !linkDoInstagram(urlDestino)) return;
  window.location.href = urlDestino;
}

function navegarParaNotificacao(link: HTMLAnchorElement): void {
  const urlDestino = link.href;
  const urlOrigem = typeof window !== 'undefined' ? window.location.href : '';
  try {
    link.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, view: window }));
    link.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true, view: window }));
  } catch {
    // Ambiente sem MouseEvent completo segue pelo click nativo abaixo.
  }
  link.click();

  if (urlDestino && typeof window !== 'undefined' && linkDoInstagram(urlDestino)) {
    setTimeout(() => {
      if (window.location.href === urlOrigem && !document.querySelector('article [role="dialog"], [role="dialog"] article')) {
        window.location.href = urlDestino;
      }
    }, 180);
  }
}

function aoClicar(evento: MouseEvent): void {
  // Apenas botão esquerdo
  if (evento.button !== 0) return;

  const alvo = evento.target instanceof HTMLElement ? evento.target : null;
  if (!alvo) return;

  // 1. Se o usuário segurou Ctrl/Cmd ao clicar num link <a>, abre em nova aba
  if (evento.ctrlKey || evento.metaKey) {
    const ancora = alvo.closest('a');
    // Só links https do próprio Instagram viram aba nova; o resto segue o comportamento normal da página.
    if (ancora instanceof HTMLAnchorElement && linkDoInstagram(ancora.href)) {
      evento.preventDefault();
      evento.stopPropagation();
      ipcRenderer.invoke(CANAIS_PAGINA.abrirAba, ancora.href).catch(() => undefined);
      return;
    }
  }

  // 2. Se NÃO estiver dentro do painel/gaveta de notificações:
  // RETORNA IMEDIATAMENTE!
  if (!estaNoPainelDeNotificacoes(alvo)) {
    return;
  }

  // 3. Dentro do painel de notificações:
  // Se for botão real de ação ("Seguir de volta", "Seguindo", fechar, filtros ou inputs), deixa nativo
  if (ehBotaoDeAcaoDaNotificacao(alvo)) {
    return;
  }

  // 4. Procura o link da notificação (post, reel ou perfil do seguidor — inclusive clicando direto no @ ou na foto)
  const link = encontrarLinkDaNotificacao(alvo);
  if (link && link.href && linkDoInstagram(link.href)) {
    evento.preventDefault();
    evento.stopPropagation();
    navegarParaNotificacao(link);
    return;
  }

  // 5. Fallback para quando o Instagram não renderiza <a href> na linha de seguidor ("perfilexemplo começou a seguir você")
  const usuarioSeguidor = extrairUsuarioDeNotificacaoSeguidor(alvo);
  if (usuarioSeguidor) {
    evento.preventDefault();
    evento.stopPropagation();
    navegarParaUrl(`https://www.instagram.com/${encodeURIComponent(usuarioSeguidor)}/`);
  }
}

/** Clique com botão do meio (roda do mouse) em link ou notificação abre em nova aba. */
function aoClicarAuxiliar(evento: MouseEvent): void {
  if (evento.button !== 1) return; // botão do meio
  const alvo = evento.target instanceof HTMLElement ? evento.target : null;
  if (!alvo || ehBotaoVerMais(alvo) || ehAcaoDeComentario(alvo) || ehElementoInterativo(alvo)) return;

  const link = encontrarLinkParaMenuContexto(alvo);
  if (link && link.href && linkDoInstagram(link.href)) {
    evento.preventDefault();
    evento.stopPropagation();
    ipcRenderer.invoke(CANAIS_PAGINA.abrirAba, link.href).catch(() => undefined);
  }
}

/** Ao abrir menu de contexto (botão direito), avisa o processo principal qual link está sob o cursor. */
function aoContextMenu(evento: MouseEvent): void {
  const alvo = evento.target instanceof HTMLElement ? evento.target : null;
  if (!alvo || ehBotaoVerMais(alvo) || ehAcaoDeComentario(alvo) || ehElementoInterativo(alvo)) return;

  const link = encontrarLinkParaMenuContexto(alvo);
  if (link && link.href) {
    ipcRenderer.send(CANAIS_PAGINA.linkSobCursor, link.href);
  }
}

/** Passar o mouse sobre notificações ajusta o cursor para indicar que a linha é clicável. */
function aoMoverPonteiro(evento: MouseEvent): void {
  const alvo = evento.target instanceof HTMLElement ? evento.target : null;
  if (!alvo) return;

  // Só altera o cursor na lista de notificações (fora de posts, diálogos, comentários, feed)
  if (!estaNoPainelDeNotificacoes(alvo)) return;

  const link = encontrarLinkDaNotificacao(alvo);
  if (link && !alvo.closest('a')) {
    alvo.style.cursor = 'pointer';
  }
}

export function iniciarAjusteNotificacoes(): void {
  if (iniciado) return;
  iniciado = true;

  window.addEventListener('click', aoClicar, true);
  window.addEventListener('auxclick', aoClicarAuxiliar, true);
  window.addEventListener('contextmenu', aoContextMenu, true);
  window.addEventListener('pointerover', aoMoverPonteiro, { capture: true, passive: true });
}
