import { ipcRenderer } from 'electron';
import { CANAIS_WHATSAPP } from './canais-locais';

/**
 * Modo privacidade da página do WhatsApp: desfoca conversas, mensagens, imagens e vídeos até o mouse passar por cima.
 *
 * O valor vem do processo principal, que guarda a preferência. Ele chega ao carregar a página e a cada mudança.
 * O atalho Ctrl+Shift+X só pede a troca ao processo principal, para o painel e todas as contas mudarem juntos.
 */

/**
 * Seletores do modo privacidade. Se o WhatsApp Web mudar a estrutura da página, ajuste só esta constante.
 * - desfocados: o que fica borrado.
 * - conteineres: linhas da lista e mensagens. Ao passar o mouse sobre elas, as imagens e vídeos de dentro também
 *   aparecem. Sem isso, um emoji que é imagem dentro de uma mensagem continuaria borrado.
 */
const SELETORES = {
  desfocados: ['#pane-side [role="listitem"]', '#main [role="row"]', 'img', 'video'],
  conteineres: ['#pane-side [role="listitem"]', '#main [role="row"]', '[data-arthena-faixa-fotos] [data-arthena-foto]'],
};

/** Id do <style> que liga o desfoque. Sem ele na página, o desfoque está desligado. */
const ID_ESTILO = 'arthena-privacidade';

/** Regras do desfoque. A transição de 0,15 s deixa a troca suave ao passar o mouse. */
const CSS_PRIVACIDADE = [
  `${SELETORES.desfocados.join(', ')} { filter: blur(6px); transition: filter 0.15s; }`,
  `${SELETORES.desfocados.map((seletor) => `${seletor}:hover`).join(', ')} { filter: none; }`,
  ...SELETORES.conteineres.map((seletor) => `${seletor}:hover img, ${seletor}:hover video { filter: none; }`),
].join('\n');

/** Liga ou desliga o desfoque, criando ou removendo o <style id="arthena-privacidade"> da página. */
function aplicarDesfoque(ativo: boolean): void {
  const existente = document.getElementById(ID_ESTILO);
  if (!ativo) {
    existente?.remove();
    return;
  }
  if (existente !== null) {
    return;
  }
  // Página ainda sem cabeçalho: nada a fazer agora. O próximo aviso do processo principal aplica o desfoque.
  const raiz: HTMLElement | null = document.head ?? document.documentElement;
  if (raiz === null) {
    return;
  }
  const estilo = document.createElement('style');
  estilo.id = ID_ESTILO;
  estilo.textContent = CSS_PRIVACIDADE;
  raiz.appendChild(estilo);
}

/** Lê o valor recebido do processo principal. Dado fora do formato conta como desligado. */
function lerAtivo(dados: unknown): boolean {
  return typeof dados === 'object' && dados !== null && (dados as { ativo?: unknown }).ativo === true;
}

/**
 * Liga o modo privacidade desta página. O preload chama uma vez. Além do <style> de desfoque, não lê nem altera
 * a página: só recebe o valor do processo principal e pede a troca pelo atalho.
 */
export function iniciarModoPrivacidade(): void {
  ipcRenderer.on(CANAIS_WHATSAPP.modoPrivacidade, (_evento, dados: unknown) => {
    aplicarDesfoque(lerAtivo(dados));
  });
  window.addEventListener(
    'keydown',
    (evento: KeyboardEvent) => {
      // Ctrl+Shift+X. A tecla segurada (repeat) não pede outra troca. AltGr (Ctrl+Alt) não conta.
      if (evento.repeat || !evento.ctrlKey || !evento.shiftKey || evento.altKey || evento.key.toLowerCase() !== 'x') {
        return;
      }
      ipcRenderer.send(CANAIS_WHATSAPP.alternarModoPrivacidade);
    },
    true
  );
}
