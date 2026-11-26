/**
 * Sem resposta na página do WhatsApp: lê a lista de conversas desta conta e envia ao processo principal as que estão
 * sem resposta. A regra de cada linha está em sem-resposta-leitura.ts. Aqui ficam só quando ler (ao aparecer a lista,
 * quando ela muda e a cada 60 s, porque a hora das conversas passa sozinha) e o envio. É só leitura: nada é clicado
 * nem enviado no WhatsApp.
 */
import { ipcRenderer } from 'electron';
import { CANAIS_WHATSAPP } from './canais-locais';
import { adaptarElemento, coletarElementos, primeiroElemento, relogioDaPagina } from './injecao/dom';
import { criarDebounce } from './injecao/observador';
import { lerListaSemResposta } from './sem-resposta-leitura';
import { SELETORES } from './seletores';

/** Releitura periódica, em milissegundos. A hora das conversas passa mesmo sem mudança na página. */
const INTERVALO_RELEITURA_MS = 60_000;
/** Espera depois da última mudança da lista antes de ler de novo, e o teto dessa espera. */
const ATRASO_LEITURA_MS = 500;
const TETO_LEITURA_MS = 2000;
/** Intervalo em que se confere se a lista de conversas já apareceu na página. */
const INTERVALO_ESPERA_LISTA_MS = 1000;

/** Lê a lista e envia. Sem lista na página (carregando ou fora do WhatsApp), envia lista vazia. */
function lerEEnviar(): void {
  try {
    const lista = primeiroElemento([SELETORES.listaDeConversas]);
    const linhas = lista === null ? [] : coletarElementos(SELETORES.linhaDaLista).map(adaptarElemento);
    ipcRenderer.send(CANAIS_WHATSAPP.semResposta, { itens: lerListaSemResposta(linhas, Date.now()) });
  } catch {
    // Leitura falhou desta vez. A próxima mudança da lista ou a releitura de 60 s tenta de novo.
  }
}

/**
 * Liga a leitura. Chamado uma vez pelo preload da página do WhatsApp. A lista de conversas pode aparecer depois da
 * página: até ela existir, confere a cada segundo; depois observa as mudanças dela.
 */
export function iniciarSemResposta(): void {
  const leitura = criarDebounce(lerEEnviar, {
    atrasoMs: ATRASO_LEITURA_MS,
    tetoMs: TETO_LEITURA_MS,
    relogio: relogioDaPagina,
  });
  let listaObservada: Element | null = null;
  let observador: MutationObserver | null = null;

  /** Observa a lista quando ela existe. Devolve false enquanto a página não a mostra. */
  function observarLista(): boolean {
    const lista = primeiroElemento([SELETORES.listaDeConversas]);
    if (lista === null) {
      return false;
    }
    if (lista !== listaObservada) {
      observador?.disconnect();
      listaObservada = lista;
      observador = new MutationObserver(() => leitura.acionar());
      observador.observe(lista, {
        childList: true,
        subtree: true,
        characterData: true,
        attributes: true,
        attributeFilter: ['title', 'data-id', 'data-icon'],
      });
    }
    return true;
  }

  const espera = setInterval(() => {
    if (observarLista()) {
      clearInterval(espera);
      leitura.acionar();
    }
  }, INTERVALO_ESPERA_LISTA_MS);

  setInterval(() => {
    observarLista();
    leitura.acionar();
  }, INTERVALO_RELEITURA_MS);
}
