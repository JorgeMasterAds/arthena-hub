import { ipcRenderer } from 'electron';
import { CANAIS_WHATSAPP } from './canais-locais';
import { SELETORES } from './seletores';
import { ehAtalhoCtrl } from './teclas';
import { type ImagemNaJanela, pontoDoVisualizador } from './visualizador';

/**
 * Ctrl+C com o visualizador de imagem do WhatsApp aberto copia a imagem. Só age sem texto selecionado e sem campo
 * de digitação em foco; em qualquer outro caso o Ctrl+C segue o caminho normal. A cópia é feita pelo processo
 * principal, no centro da imagem. Esta página só lê a tela e envia o ponto: nada é enviado ao WhatsApp.
 */
export function iniciarCopiaDeMidia(): void {
  window.addEventListener(
    'keydown',
    (evento: KeyboardEvent) => {
      try {
        if (!ehAtalhoCtrl(evento, 'c', false) || temTextoSelecionado() || estaDigitando()) {
          return;
        }
        const ponto = pontoDoVisualizador(imagensDaPagina(), { largura: window.innerWidth, altura: window.innerHeight });
        if (ponto !== null) {
          ipcRenderer.send(CANAIS_WHATSAPP.copiarImagemAberta, ponto);
        }
      } catch {
        // Leitura falhou: o Ctrl+C segue o caminho normal do navegador.
      }
    },
    true
  );
}

function temTextoSelecionado(): boolean {
  return (window.getSelection()?.toString() ?? '') !== '';
}

function estaDigitando(): boolean {
  const ativo = document.activeElement;
  return ativo instanceof HTMLElement && (ativo.isContentEditable || ativo.closest('input, textarea, [contenteditable="true"]') !== null);
}

/** Imagens e canvas da página, medidos na janela agora. */
function imagensDaPagina(): ImagemNaJanela[] {
  return Array.from(document.querySelectorAll<HTMLElement>('img, canvas')).map((elemento) => {
    const caixa = elemento.getBoundingClientRect();
    const estilo = window.getComputedStyle(elemento);
    return {
      x: caixa.left,
      y: caixa.top,
      largura: caixa.width,
      altura: caixa.height,
      visivel: estilo.display !== 'none' && estilo.visibility !== 'hidden',
      naAreaDaConversa: elemento.closest(`${SELETORES.painelDaConversa}, ${SELETORES.listaDeConversas}`) !== null,
      emDialogo: elemento.closest('[role="dialog"]') !== null,
    };
  });
}
