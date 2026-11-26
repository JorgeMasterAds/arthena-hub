import { plataformaDaConta, plataformaValida } from '../../core/contas';
import type { PlataformaConta } from '../../core/tipos';

const CHAVE_PLATAFORMA = 'arthena-zap:plataforma-tema';

/**
 * Plataforma que dá o tom do painel: a da conta. Sem conta, vale o WhatsApp, o padrão do app.
 */
export function plataformaDoTema(conta: { plataforma?: PlataformaConta | null } | null | undefined): PlataformaConta {
  return conta ? plataformaDaConta(conta) : 'whatsapp';
}

/**
 * Aplica o tom no elemento raiz (data-plataforma). As cores de cada plataforma ficam em estilos.css: trocar o atributo
 * troca os tokens, sem recompilar nada.
 */
export function aplicarPlataformaDoTema(plataforma: PlataformaConta): void {
  document.documentElement.dataset.plataforma = plataforma;
}

/** Último tom usado. Serve só para a primeira pintura sair na cor certa, antes de o estado do painel chegar. */
export function lerPlataformaDoTema(): PlataformaConta {
  try {
    const guardada = localStorage.getItem(CHAVE_PLATAFORMA);
    return plataformaValida(guardada) ? guardada : 'whatsapp';
  } catch {
    return 'whatsapp';
  }
}

export function lembrarPlataformaDoTema(plataforma: PlataformaConta): void {
  try {
    localStorage.setItem(CHAVE_PLATAFORMA, plataforma);
  } catch {
    // Sem armazenamento disponível: a primeira pintura usa o WhatsApp até o estado chegar.
  }
}
