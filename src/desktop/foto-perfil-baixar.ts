import { nativeImage, type Session } from 'electron';
import { hostDeFotoAceito, nomeDoErro } from '../whatsapp/diagnostico-foto';
import { miniaturaDeFotoBaixada } from './miniatura-foto';

/** Tamanho máximo da imagem baixada. Foto de perfil cabe com folga; o que passa disso é recusado. */
const LIMITE_BYTES = 500_000;
const TEMPO_LIMITE_MS = 8000;

export type ResultadoBaixarFoto = { ok: true; dataUrl: string } | { ok: false; motivo: string };

function falha(motivo: string): ResultadoBaixarFoto {
  return { ok: false, motivo };
}

/**
 * Baixa a foto do próprio número pelo processo principal, quando a página não consegue lê-la (a imagem vem de
 * outro domínio e o navegador bloqueia a leitura). O download usa a sessão da própria conta, a mesma partição da
 * janela do WhatsApp. Só baixa de host de foto do WhatsApp (hostDeFotoAceito); quem chama também deve ter validado o
 * endereço com urlFotoPerfilValida. Devolve a miniatura em data URL, ou o motivo de não ter dado certo. Nunca lança.
 */
export async function baixarFotoPerfil(endereco: string, sessao: Session | null): Promise<ResultadoBaixarFoto> {
  if (!hostDeFotoAceito(endereco)) {
    return falha('O endereço da foto não é de um servidor de fotos do WhatsApp, em https.');
  }
  if (sessao === null) {
    return falha('A sessão desta conta não está aberta, então a foto não pôde ser baixada.');
  }
  try {
    const resposta = await sessao.fetch(endereco, { signal: AbortSignal.timeout(TEMPO_LIMITE_MS) });
    if (!resposta.ok) {
      return falha(`O servidor do WhatsApp respondeu com erro ${resposta.status} ao devolver a foto.`);
    }
    if (!(resposta.headers.get('content-type') ?? '').startsWith('image/')) {
      return falha('O endereço da foto não devolveu uma imagem.');
    }
    const bytes = Buffer.from(await resposta.arrayBuffer());
    if (bytes.length === 0 || bytes.length > LIMITE_BYTES) {
      return falha('A imagem baixada veio vazia ou grande demais.');
    }
    const dataUrl = miniaturaDeFotoBaixada(nativeImage.createFromBuffer(bytes));
    return dataUrl === null
      ? falha('A foto baixada não serve (vazia, pequena demais ou sem conteúdo, como um placeholder).')
      : { ok: true, dataUrl };
  } catch (erro) {
    if (nomeDoErro(erro) === 'TimeoutError') {
      return falha('O servidor do WhatsApp demorou demais para devolver a foto.');
    }
    return falha(`Não consegui baixar a foto do servidor do WhatsApp (${nomeDoErro(erro)}).`);
  }
}
