import { ipcRenderer, webFrame } from 'electron';
import { CANAIS_WHATSAPP } from './canais-locais';
import type { AudioDoWhatsApp } from '../core/tipos';

/** Limite de tamanho aceito para um evento de áudio: 40 milhões de caracteres (base64 de um áudio de até 25 MB). */
const LIMITE_CARACTERES_DETALHE = 40_000_000;

/**
 * Código JavaScript que roda no mundo da própria página do WhatsApp (não no mundo isolado da ponte).
 *
 * Troca URL.createObjectURL por uma função que, ao receber um áudio (Blob com tipo "audio/" e entre
 * 1 byte e 25 MB), lê os bytes, converte para base64 e avisa a ponte pelo evento "arthenazap:audio".
 * O valor devolvido à página é sempre o original, então o comportamento do WhatsApp não muda.
 * Qualquer erro é engolido, para nunca quebrar a página.
 *
 * O texto abaixo é fixo: nenhum dado da página entra nele.
 * Limite conhecido: áudio criado pela página antes desta instalação não é capturado.
 */
const CODIGO_MUNDO_DA_PAGINA = `(function () {
  var original = URL.createObjectURL;
  if (typeof original !== 'function' || original.arthenaZapAudio === true) {
    return;
  }
  var LIMITE_BYTES = 26214400;
  var TAMANHO_BLOCO = 32768;

  function paraBase64(buffer) {
    var bytes = new Uint8Array(buffer);
    var partes = [];
    for (var i = 0; i < bytes.length; i += TAMANHO_BLOCO) {
      partes.push(String.fromCharCode.apply(null, bytes.subarray(i, i + TAMANHO_BLOCO)));
    }
    return btoa(partes.join(''));
  }

  function capturar(objeto) {
    try {
      if (typeof Blob === 'undefined' || !(objeto instanceof Blob)) {
        return;
      }
      var mime = objeto.type || '';
      if (mime.indexOf('audio/') !== 0 || objeto.size < 1 || objeto.size > LIMITE_BYTES) {
        return;
      }
      objeto.arrayBuffer().then(function (buffer) {
        window.dispatchEvent(new CustomEvent('arthenazap:audio', {
          detail: JSON.stringify({ mime: mime, base64: paraBase64(buffer) })
        }));
      }).catch(function () {});
    } catch (erro) {
      return;
    }
  }

  function criarObjectURL() {
    capturar(arguments[0]);
    return original.apply(URL, arguments);
  }

  criarObjectURL.arthenaZapAudio = true;
  URL.createObjectURL = criarObjectURL;
})();`;

/**
 * Instala a captura no início do carregamento da página. A promessa nunca é rejeitada: se a
 * instalação falhar, a conversa continua funcionando, só sem captura de áudio.
 */
export async function instalarCapturaDeAudio(): Promise<void> {
  try {
    await webFrame.executeJavaScript(CODIGO_MUNDO_DA_PAGINA);
  } catch {
    console.warn('Arthena Hub: a captura de áudio não foi instalada nesta conversa.');
  }
}

/**
 * Escuta o evento disparado pelo código da página e envia o áudio ao processo principal.
 * Qualquer valor fora do formato esperado é ignorado em silêncio.
 *
 * Atenção: qualquer script da página pode disparar este evento. Por isso o processo principal
 * deve tratar o áudio como dado não confiável e validar de novo antes de salvar.
 */
export function ouvirAudiosCarregados(obterContato: () => string | null): void {
  window.addEventListener('arthenazap:audio', (evento: Event) => {
    try {
      const detalhe: unknown = (evento as CustomEvent<unknown>).detail;
      if (typeof detalhe !== 'string' || detalhe.length === 0 || detalhe.length > LIMITE_CARACTERES_DETALHE) {
        return;
      }
      const carga = interpretarCarga(detalhe);
      if (!carga) {
        return;
      }
      const { mime, base64 } = carga;
      ipcRenderer.send(CANAIS_WHATSAPP.audio, { mime, base64, contato: obterContato() } satisfies AudioDoWhatsApp);
    } catch {
      // Áudio inválido ou falha no envio: a página e a ponte seguem normalmente.
    }
  });
}

/** Lê o JSON do evento e confere o formato: mime de áudio e base64 não vazio. */
function interpretarCarga(detalhe: string): { mime: string; base64: string } | null {
  let dados: unknown;
  try {
    dados = JSON.parse(detalhe);
  } catch {
    return null;
  }
  if (typeof dados !== 'object' || dados === null || !('mime' in dados) || !('base64' in dados)) {
    return null;
  }
  const mime: unknown = dados.mime;
  const base64: unknown = dados.base64;
  if (typeof mime !== 'string' || !mime.startsWith('audio/')) {
    return null;
  }
  if (typeof base64 !== 'string' || base64.length === 0) {
    return null;
  }
  return { mime, base64 };
}
