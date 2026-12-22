/**
 * Regras puras de detecção de links e elementos interativos na página do Instagram.
 *
 * Separado do arquivo com ipcRenderer para permitir testes unitários em Node sem Electron.
 */

/** Verifica se o elemento (ou um ancestral próximo) é o botão de expandir texto ("mais", "... mais", "more"). */
export function ehBotaoVerMais(elemento: {
  textContent?: string | null;
  getAttribute?(name: string): string | null;
  parentElement?: any;
  tagName?: string;
} | null): boolean {
  if (!elemento) return false;

  let atual: any = elemento;
  for (let i = 0; i < 5 && atual && atual.tagName !== 'BODY' && atual.tagName !== 'HTML'; i++) {
    const texto = (atual.textContent || '').trim().toLowerCase();

    // Textos exatos usados pelo Instagram
    if (
      texto === 'mais' ||
      texto === '... mais' ||
      texto === '...mais' ||
      texto === 'ver mais' ||
      texto === 'ler mais' ||
      texto === 'more' ||
      texto === '... more' ||
      texto === '...more' ||
      texto === 'see more' ||
      texto === 'read more'
    ) {
      return true;
    }

    // Texto que termina com "mais" ou "more" e é curto (botão de expandir no fim da linha)
    if (
      (texto.endsWith(' mais') ||
        texto.endsWith('... mais') ||
        texto.endsWith('...mais') ||
        texto.endsWith(' more') ||
        texto.endsWith('... more') ||
        texto.endsWith('...more')) &&
      texto.length <= 25
    ) {
      return true;
    }

    // Atributos de acessibilidade
    const ariaLabel = (atual.getAttribute?.('aria-label') || '').toLowerCase();
    if (
      ariaLabel === 'mais' ||
      ariaLabel === 'ver mais' ||
      ariaLabel === 'more' ||
      ariaLabel.includes('expandir legenda') ||
      ariaLabel.includes('expand caption')
    ) {
      return true;
    }

    // Data-testid
    const testId = (atual.getAttribute?.('data-testid') || '').toLowerCase();
    if (testId.includes('more') || testId.includes('mais') || testId.includes('expand')) {
      return true;
    }

    atual = atual.parentElement;
  }

  return false;
}

/**
 * Verifica se o elemento é uma ação ou controle de comentários:
 * "ver todos os X comentários", "ver mais comentários", "responder", "ver respostas",
 * ícone de balão de comentário, formulário de comentário, etc.
 */
export function ehAcaoDeComentario(elemento: {
  textContent?: string | null;
  getAttribute?(name: string): string | null;
  parentElement?: any;
  tagName?: string;
} | null): boolean {
  if (!elemento) return false;

  let atual: any = elemento;
  for (let i = 0; i < 5 && atual && atual.tagName !== 'BODY' && atual.tagName !== 'HTML'; i++) {
    const texto = (atual.textContent || '').trim().toLowerCase();

    if (
      texto === 'responder' ||
      texto === 'reply' ||
      texto.startsWith('responder ') ||
      texto.startsWith('reply ') ||
      texto.includes('resposta') ||
      texto.includes('respostas') ||
      texto.includes('reply') ||
      texto.includes('replies') ||
      texto.includes('comentário') ||
      texto.includes('comentarios') ||
      texto.includes('comentários') ||
      texto.includes('comment') ||
      texto.includes('comments') ||
      texto.includes('ver todos') ||
      texto.includes('ver mais') ||
      texto.includes('view all') ||
      texto.includes('view more') ||
      texto.includes('ocultar') ||
      texto.includes('hide')
    ) {
      return true;
    }

    const ariaLabel = (atual.getAttribute?.('aria-label') || '').toLowerCase();
    if (
      ariaLabel.includes('coment') ||
      ariaLabel.includes('comment') ||
      ariaLabel.includes('responder') ||
      ariaLabel.includes('reply')
    ) {
      return true;
    }

    atual = atual.parentElement;
  }

  return false;
}

/** Verifica se o elemento é um controle interativo nativo que não deve ser interceptado. */
export function ehElementoInterativo(elemento: {
  closest?(selector: string): any;
  textContent?: string | null;
  getAttribute?(name: string): string | null;
  tagName?: string;
} | null): boolean {
  if (!elemento || typeof elemento.closest !== 'function') return false;

  // Botões, campos de texto, formulários, controles multimídia
  const controle = elemento.closest(
    'button, input, textarea, select, form, [contenteditable="true"], [role="menuitem"], [role="tab"], [role="switch"], [role="textbox"]'
  );
  if (controle) return true;

  const roleButton = elemento.closest('[role="button"]');
  if (roleButton) {
    return true;
  }

  if (ehBotaoVerMais(elemento) || ehAcaoDeComentario(elemento)) {
    return true;
  }

  return false;
}

/** Título "Notificações" que é do próprio elemento: filho direto ou neto, não um título lá no fundo. */
function tituloProprioDeNotificacoes(elemento: any): boolean {
  const filhos: any[] = Array.from(elemento.children ?? []);
  const candidatos: any[] = [];
  for (const filho of filhos) {
    candidatos.push(filho);
    for (const neto of Array.from<any>(filho.children ?? [])) candidatos.push(neto);
  }
  return candidatos.some((no) => {
    if (!/^H[1-3]$/.test(no.tagName ?? '') && no.getAttribute?.('role') !== 'heading') return false;
    const texto = (no.textContent || '').trim().toLowerCase();
    return texto === 'notificações' || texto === 'notifications';
  });
}

/**
 * Verifica se o clique foi especificamente num botão de ação rápida dentro da notificação
 * ("Seguir", "Seguir de volta", "Seguindo", "Confirmar", "Excluir", botão Fechar X),
 * sem confundir com a linha inteira da notificação que às vezes recebe role="button".
 */
export function ehBotaoDeAcaoDaNotificacao(elemento: any): boolean {
  if (!elemento) return false;

  let atual: any = elemento;
  for (let i = 0; i < 4 && atual && atual.tagName !== 'BODY' && atual.tagName !== 'HTML'; i++) {
    const tag = (atual.tagName || '').toUpperCase();
    const role = (atual.getAttribute?.('role') || '').toLowerCase();
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') {
      return true;
    }
    if (tag === 'BUTTON' || role === 'button') {
      // A linha inteira da notificação costuma ter links ou texto longo ("fulano começou a seguir você").
      // Um botão real de ação ("Seguir de volta", "Seguindo", "Fechar") não envolve links de perfil/post.
      const contemLink = Boolean(atual.querySelector?.('a[href]'));
      if (!contemLink) {
        const aria = (atual.getAttribute?.('aria-label') || '').trim().toLowerCase();
        if (aria === 'fechar' || aria === 'close') {
          return true;
        }
        const texto = (atual.textContent || '').trim().toLowerCase();
        if (
          texto.length > 0 &&
          texto.length <= 28 &&
          /^(seguir|seguir de volta|seguindo|solicitado|confirmar|excluir|remover|follow|follow back|following|requested|confirm|delete|remove)$/i.test(
            texto
          )
        ) {
          return true;
        }
        // Botão nativo <button> curto (ex.: abas de filtro "Tudo", "Comentários", "Pessoas que você segue")
        if (tag === 'BUTTON' && texto.length <= 32) {
          return true;
        }
      }
    }
    atual = atual.parentElement;
  }
  return false;
}

/**
 * Extrai o @usuario de uma linha de notificação de seguidor quando o Instagram não renderiza <a href>.
 * Ex.: "perfilexemplo começou a seguir você. 20h" -> "perfilexemplo".
 */
export function extrairUsuarioDeNotificacaoSeguidor(elemento: any): string | null {
  if (!elemento || !estaNoPainelDeNotificacoes(elemento) || ehBotaoDeAcaoDaNotificacao(elemento)) {
    return null;
  }

  let atual: any = elemento;
  for (let i = 0; i < 7 && atual && atual.tagName !== 'BODY' && atual.tagName !== 'HTML'; i++) {
    const texto = (atual.textContent || '').replace(/\s+/g, ' ').trim();
    if (texto.length > 0 && texto.length <= 220) {
      const match = /^([a-zA-Z0-9._]{1,30})\s+(?:verificado\s+|verified\s+)?(?:começou a seguir|solicitou para seguir|started following|requested to follow)/i.exec(
        texto
      );
      if (match?.[1]) {
        return match[1];
      }
    }
    atual = atual.parentElement;
  }
  return null;
}

/**
 * Verifica se o elemento está genuinamente dentro da gaveta lateral ou página de notificações.
 *
 * Em qualquer outro lugar (feed, publicações, diálogos de post, comentários, reels, explore, perfil),
 * retorna false para NUNCA interceptar cliques e deixar o Instagram funcionar 100% nativo.
 */
export function estaNoPainelDeNotificacoes(elemento: any): boolean {
  if (!elemento) return false;

  // 1. Se estiver dentro de <nav> (barra lateral com ícones de navegação), nunca é notificação
  if (elemento.closest?.('nav, [role="navigation"]')) {
    return false;
  }

  // 2. Se for vídeo ou estiver dentro de vídeo: nunca é notificação
  if (elemento.tagName === 'VIDEO' || elemento.closest?.('video')) {
    return false;
  }

  // 3. Post do feed/modal: nunca é a gaveta de notificações.
  if (elemento.closest?.('article, [data-testid="post-container"]')) {
    return false;
  }

  // 4. Rota explícita da página de notificações
  const naPaginaNotificacoes =
    typeof window !== 'undefined' &&
    window.location &&
    (window.location.pathname.startsWith('/notifications') ||
      window.location.pathname.startsWith('/accounts/activity'));

  // 5. Dentro de main / [role="main"]: só é notificação na página dedicada de notificações.
  if (elemento.closest?.('main, [role="main"]')) {
    return Boolean(naPaginaNotificacoes);
  }

  // 6. Se estiver dentro de [role="dialog"] ou [role="region"], só aceita se o próprio diálogo/região
  // for explicitamente o painel de Notificações (e nunca um modal de post ou comentários).
  const dialogoOuRegiao = elemento.closest?.('[role="dialog"], [role="region"]');
  if (dialogoOuRegiao) {
    const ariaDialogo = (dialogoOuRegiao.getAttribute?.('aria-label') || '').toLowerCase();
    if (ariaDialogo.includes('notificaç') || ariaDialogo.includes('notification')) {
      return true;
    }
    return tituloProprioDeNotificacoes(dialogoOuRegiao);
  }

  // 7. Na gaveta lateral (flyout fora de <main>): sobe procurando a própria gaveta.
  let atual: any = elemento;
  for (let i = 0; i < 12 && atual && atual.tagName !== 'BODY' && atual.tagName !== 'HTML'; i++) {
    if (atual.tagName === 'MAIN' || atual.id === 'react-root') {
      return false;
    }
    const ariaLabel = (atual.getAttribute?.('aria-label') || '').toLowerCase();
    if (ariaLabel.includes('notificaç') || ariaLabel.includes('notification')) {
      return true;
    }
    // Ancestral que já tem o conteúdo principal ou a barra de navegação não é a gaveta: para de subir.
    if (atual.querySelector?.('main, [role="main"], nav')) {
      return false;
    }
    if (tituloProprioDeNotificacoes(atual)) {
      return true;
    }
    atual = atual.parentElement;
  }

  return false;
}

export function encontrarLinkDaNotificacao(elemento: any): HTMLAnchorElement | null {
  if (!elemento) return null;

  // 1. Se NÃO estiver dentro do painel de notificações, nunca interceptar!
  if (!estaNoPainelDeNotificacoes(elemento)) {
    return null;
  }

  // 2. Se for botão de ação direta ("Seguir de volta", "Seguindo", abas de filtro, inputs), deixa nativo
  if (ehBotaoDeAcaoDaNotificacao(elemento)) {
    return null;
  }

  // 3. Se o próprio elemento ou ancestral imediato já for um <a> com link válido (post, reel ou perfil!)
  const ancoraDireta = elemento.closest?.('a');
  if (ancoraDireta && ancoraDireta.href) {
    return ancoraDireta;
  }

  // 4. Linha da lista de notificações: sobe procurando a mídia associada ou o perfil da linha.
  // Para de subir assim que encontra um contêiner que já agrupe múltiplas notificações (mais de 1 perfil distinto).
  let atual: any = elemento;
  let linhaCandidata: any = null;

  for (let i = 0; i < 8 && atual && atual.tagName !== 'BODY' && atual.tagName !== 'HTML'; i++) {
    if (tituloProprioDeNotificacoes(atual) || (atual.getAttribute?.('aria-label') || '').toLowerCase().includes('notificaç')) {
      break;
    }
    const temMidia = atual.querySelector?.(
      'a[href*="/p/"], a[href*="/reel/"], a[href*="/reels/"], a[href*="/stories/"], a[href*="/direct/t/"]'
    );
    if (temMidia && temMidia.href) {
      return temMidia;
    }
    const qualquerLink = atual.querySelector?.('a[href]');
    if (qualquerLink && qualquerLink.href && !linhaCandidata) {
      linhaCandidata = qualquerLink;
      break;
    }
    atual = atual.parentElement;
  }

  return linhaCandidata;
}

/**
 * Para botão direito (menu de contexto) em posts: encontra o link da publicação
 * para permitir "Abrir em nova aba" ou "Copiar link do post".
 */
export function encontrarLinkParaMenuContexto(elemento: any): HTMLAnchorElement | null {
  if (!elemento) return null;

  // Não oferece link de postagem sobre botões, comentários, "mais", "responder" ou campos de texto
  if (ehBotaoVerMais(elemento) || ehAcaoDeComentario(elemento) || ehElementoInterativo(elemento)) {
    return null;
  }

  // Se for âncora direta, usa ela
  const ancoraDireta = elemento.closest?.('a');
  if (ancoraDireta && ancoraDireta.href) {
    return ancoraDireta;
  }

  // Se estiver em <article>, busca o link do post (/p/... ou /reel/...)
  const artigo = elemento.closest?.('article');
  if (artigo) {
    const linkDoPost = artigo.querySelector?.('a[href*="/p/"], a[href*="/reel/"]');
    if (linkDoPost && linkDoPost.href) {
      return linkDoPost;
    }
    return null;
  }

  // Fora de <article>, se estiver em notificações, usa o link da notificação
  if (estaNoPainelDeNotificacoes(elemento)) {
    return encontrarLinkDaNotificacao(elemento);
  }

  return null;
}
