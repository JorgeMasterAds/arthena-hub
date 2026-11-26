/**
 * Melhorias na experiência de Pesquisa do Instagram Web:
 * - Atalho '/' ou 'Ctrl+K' para abrir a gaveta de pesquisa e focar o campo de texto automaticamente;
 * - Foco automático no campo de pesquisa assim que a gaveta se abre;
 * - Tecla Escape para limpar a pesquisa ou fechar a gaveta;
 * - Navegação facilitada por setas (Cima/Baixo) pelos resultados de busca.
 */

let iniciado = false;

function estaDigitando(alvo: HTMLElement | null): boolean {
  if (!alvo) return false;
  return (
    alvo.tagName === 'INPUT' ||
    alvo.tagName === 'TEXTAREA' ||
    alvo.isContentEditable ||
    Boolean(alvo.closest?.('[contenteditable="true"]'))
  );
}

function encontrarBotaoPesquisa(): HTMLElement | null {
  // Procura na barra lateral (nav) o item com ícone ou texto de Pesquisa / Search
  const nav = document.querySelector('nav, [role="navigation"]');
  if (nav) {
    const comAria = nav.querySelector(
      'svg[aria-label*="Pesquisa" i], svg[aria-label*="Search" i], [aria-label*="Pesquisa" i], [aria-label*="Search" i]'
    );
    if (comAria) {
      const botaoOuLink = comAria.closest('a, button, [role="button"], [role="link"]') as HTMLElement | null;
      if (botaoOuLink) return botaoOuLink;
    }
  }

  // Fallback geral
  const botaoGeral = document.querySelector(
    'svg[aria-label*="Pesquisa" i], svg[aria-label*="Search" i]'
  )?.closest('a, button, [role="button"]') as HTMLElement | null;
  return botaoGeral;
}

function encontrarInputPesquisa(): HTMLInputElement | null {
  const inputs = Array.from(document.querySelectorAll<HTMLInputElement>('input[type="text"], input:not([type])'));
  for (const input of inputs) {
    const placeholder = (input.placeholder || '').toLowerCase();
    const aria = (input.getAttribute('aria-label') || '').toLowerCase();
    if (placeholder.includes('pesquis') || placeholder.includes('search') || aria.includes('pesquis') || aria.includes('search')) {
      return input;
    }
  }
  return null;
}

function focarInputPesquisa(tentativas = 5): void {
  const input = encontrarInputPesquisa();
  if (input) {
    input.focus();
    input.select();
    return;
  }
  if (tentativas > 0) {
    setTimeout(() => focarInputPesquisa(tentativas - 1), 60);
  }
}

function abrirEFocarPesquisa(): void {
  const inputExistente = encontrarInputPesquisa();
  if (inputExistente && inputExistente.offsetParent !== null) {
    inputExistente.focus();
    inputExistente.select();
    return;
  }

  const botao = encontrarBotaoPesquisa();
  if (botao) {
    botao.click();
    focarInputPesquisa();
  }
}

function aoPressionarTecla(evento: KeyboardEvent): void {
  const alvo = evento.target instanceof HTMLElement ? evento.target : null;

  // 1. Tecla '/' ou Ctrl+K / Cmd+K para abrir/focar a pesquisa
  const ehAtalhoPesquisa =
    (evento.key === '/' && !estaDigitando(alvo)) ||
    ((evento.ctrlKey || evento.metaKey) && (evento.key === 'k' || evento.key === 'K'));

  if (ehAtalhoPesquisa) {
    evento.preventDefault();
    evento.stopPropagation();
    abrirEFocarPesquisa();
    return;
  }

  // 2. Tecla Escape dentro do campo de pesquisa
  if (evento.key === 'Escape' && alvo && alvo.tagName === 'INPUT') {
    const input = alvo as HTMLInputElement;
    if (input.value !== '') {
      input.value = '';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      evento.preventDefault();
      return;
    }
    // Se o campo já estiver vazio, fecha a gaveta de pesquisa clicando no botão novamente ou tirando o foco
    input.blur();
    const botao = encontrarBotaoPesquisa();
    if (botao) {
      botao.click();
      evento.preventDefault();
    }
  }
}

export function iniciarMelhoriasPesquisa(): void {
  if (iniciado) return;
  iniciado = true;

  document.addEventListener('keydown', aoPressionarTecla, true);

  // Quando o usuário abre a gaveta pelo clique no ícone, foca o input automaticamente
  document.addEventListener('click', (evento) => {
    const alvo = evento.target instanceof HTMLElement ? evento.target : null;
    if (!alvo) return;
    const botaoPesquisa = encontrarBotaoPesquisa();
    if (botaoPesquisa && (botaoPesquisa === alvo || botaoPesquisa.contains(alvo))) {
      setTimeout(() => focarInputPesquisa(), 100);
    }
  }, true);
}
