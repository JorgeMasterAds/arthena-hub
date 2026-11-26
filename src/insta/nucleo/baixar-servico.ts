import { ErroApp } from '../../core/erros';
import { CAMINHOS_API, type ClienteApi, comoId, comoObjeto, obterObjeto } from './api-instagram';
import {
  type AlvoLink,
  codigoParaIdMidia,
  hostDeMidiaAceito,
  lerLink,
  lerMidia,
  lerStories,
  nomeDaLegenda,
  nomeDoArquivo,
  pastaDoAutor
} from './midia';
import { listaDoEndereco } from './seguidores';
import type { ContaId, MidiaInsta, RegistroDownload } from './tipos';

/** Quantos downloads ficam no histórico de cada conta. Os mais novos ficam. */
export const LIMITE_HISTORICO = 200;
/** Pedido repetido enquanto o mesmo arquivo ainda baixa. O botão mostra como "Falhou" com este texto. */
const TEXTO_JA_BAIXANDO = 'Este arquivo já está sendo baixado. Espere terminar.';

/**
 * O que o serviço precisa de fora. O processo principal implementa com a sessão de cada conta.
 * Os testes usam versões falsas, em memória.
 */
export interface DepsBaixar {
  /** Cliente da API interna da conta. Só leitura. */
  cliente(contaId: ContaId): ClienteApi;
  /** Baixa o endereço com a sessão da conta e grava em caminhoCompleto. Cria a pasta se ela não existir. */
  gravarArquivo(url: string, caminhoCompleto: string, contaId: ContaId): Promise<void>;
  /** Pasta de destino da conta, já resolvida (ex.: Downloads\ARTHENA Insta\<nome da conta>). */
  pastaDaConta(contaId: ContaId): Promise<string>;
  /** Histórico guardado da conta, só para leitura. */
  lerHistorico(contaId: ContaId): Promise<RegistroDownload[]>;
  /**
   * Põe o registro no começo do histórico e corta no LIMITE_HISTORICO, numa operação só (lê, acrescenta e grava
   * dentro da mesma fila). Assim dois downloads ao mesmo tempo não apagam o registro um do outro. Devolve a lista nova.
   */
  acrescentarHistorico(contaId: ContaId, registro: RegistroDownload): Promise<RegistroDownload[]>;
  /** A conta ainda existe? Se não (foi removida no meio do download), nada é gravado. Padrão: sempre existe. */
  contaExiste?(contaId: ContaId): boolean;
  agora(): Date;
  novoId(): string;
  /** Junta partes de um caminho com o separador do sistema. */
  juntar(...partes: string[]): string;
  /** Extrai a mídia aberta diretamente da página da conta quando o link da barra de endereço não resolve. */
  obterMidiaDaPagina?(contaId: ContaId): Promise<MidiaInsta | null>;
  /** Grava um texto (a legenda) no caminho. Sem ela, a legenda não é salva. */
  gravarTexto?(caminhoCompleto: string, texto: string): Promise<void>;
}

export interface ServicoBaixar {
  /** Baixa a mídia de um link colado pelo usuário. */
  baixarLink(contaId: ContaId, link: string): Promise<RegistroDownload>;
  /** Baixa a mídia aberta na vista da conta. Sem link de mídia, falha com IG_NADA_ABERTO. */
  baixarDoUrlAberto(contaId: ContaId, urlAtual: string | null): Promise<RegistroDownload>;
  /** Histórico da conta, do mais novo para o mais antigo. */
  historico(contaId: ContaId): Promise<RegistroDownload[]>;
}

export function criarServicoBaixar(deps: DepsBaixar): ServicoBaixar {
  const existe = deps.contaExiste ?? (() => true);
  /**
   * Downloads em curso, pela chave da mídia (conta + código do post, reel ou story). Só na memória do processo.
   * Pedido igual enquanto o primeiro ainda roda é recusado: o mesmo arquivo não baixa duas vezes ao mesmo tempo.
   */
  const emCurso = new Set<string>();

  /** Conta removida no meio do download: não grava mais nada. */
  function conferirConta(contaId: ContaId): void {
    if (!existe(contaId)) throw new ErroApp('Conta não encontrada.', 'CONTA_NAO_ENCONTRADA');
  }

  /** Baixa com trava por mídia. A chave sai do registro no finally: ao terminar, ao falhar ou ao ser cancelado. */
  async function baixarAlvo(contaId: ContaId, alvo: AlvoLink): Promise<RegistroDownload> {
    const chave = `${contaId}:${alvo.codigo}`;
    if (emCurso.has(chave)) throw new ErroApp(TEXTO_JA_BAIXANDO, 'IG_JA_BAIXANDO');
    emCurso.add(chave);
    try {
      return await executarBaixar(contaId, alvo);
    } finally {
      emCurso.delete(chave);
    }
  }

  async function executarBaixarMidia(contaId: ContaId, midia: MidiaInsta): Promise<RegistroDownload> {
    for (const arquivo of midia.arquivos) {
      if (!hostDeMidiaAceito(arquivo.url)) {
        throw new ErroApp(
          'O Instagram mandou um endereço de arquivo que o app não aceita. Nada foi baixado.',
          'IG_URL_RECUSADA'
        );
      }
    }
    conferirConta(contaId);
    const pasta = deps.juntar(await deps.pastaDaConta(contaId), pastaDoAutor(midia));
    const salvos: string[] = [];
    try {
      for (const [indice, arquivo] of midia.arquivos.entries()) {
        conferirConta(contaId);
        const caminho = deps.juntar(pasta, nomeDoArquivo(midia, indice, arquivo));
        await deps.gravarArquivo(arquivo.url, caminho, contaId);
        salvos.push(caminho);
      }
    } catch (erro) {
      if (erro instanceof ErroApp && erro.codigo === 'CONTA_NAO_ENCONTRADA') throw erro;
      if (salvos.length > 0) {
        await registrar(contaId, midia, pasta, salvos);
        throw erroParcial(salvos.length, midia.arquivos.length);
      }
      if (erro instanceof ErroApp) throw erro;
      throw erroParcial(0, midia.arquivos.length);
    }
    await salvarLegenda(midia, pasta);
    return registrar(contaId, midia, pasta, salvos);
  }

  /** Legenda num .txt ao lado da mídia, só quando existe. Falha aqui não desfaz o download da mídia. */
  async function salvarLegenda(midia: MidiaInsta, pasta: string): Promise<void> {
    const legenda = midia.legenda.trim();
    if (legenda === '' || !deps.gravarTexto) return;
    try {
      await deps.gravarTexto(deps.juntar(pasta, nomeDaLegenda(midia)), legenda);
    } catch {
      // A mídia já está salva; a legenda fica de fora.
    }
  }

  async function executarBaixar(contaId: ContaId, alvo: AlvoLink): Promise<RegistroDownload> {
    const midia = await buscarMidia(contaId, alvo);
    return executarBaixarMidia(contaId, midia);
  }

  async function buscarMidia(contaId: ContaId, alvo: AlvoLink): Promise<MidiaInsta> {
    const cliente = deps.cliente(contaId);
    if (alvo.tipo === 'story') return buscarStory(cliente, alvo);
    let json: Record<string, unknown> | null = null;
    try {
      json = await obterObjeto(cliente, CAMINHOS_API.midia(codigoParaIdMidia(alvo.codigo)));
    } catch (erro) {
      if (erro instanceof ErroApp && ['IG_ESPERA', 'IG_LIMITE', 'IG_NAO_LOGADO'].includes(erro.codigo)) {
        throw erro;
      }
      try {
        json = await obterObjeto(cliente, CAMINHOS_API.midiaGraphQL(alvo.codigo));
      } catch (erroGql) {
        if (erroGql instanceof ErroApp && ['IG_ESPERA', 'IG_LIMITE', 'IG_NAO_LOGADO'].includes(erroGql.codigo)) {
          throw erroGql;
        }
        json = null;
      }
    }
    const midia = json ? lerMidia(json, alvo.tipo) : null;
    if (midia) {
      return { ...midia, codigo: midia.codigo || alvo.codigo };
    }
    if (deps.obterMidiaDaPagina) {
      try {
        const midiaPagina = await deps.obterMidiaDaPagina(contaId);
        // Só a mídia deste link: a página pode mostrar outro post (um feed, por exemplo), e baixar esse seria erro.
        if (midiaPagina && midiaPagina.arquivos.length > 0 && midiaPagina.codigo === alvo.codigo) {
          return midiaPagina;
        }
      } catch {
        // Ignora erro de fallback
      }
    }
    throw new ErroApp(
      'O Instagram não devolveu nenhuma foto ou vídeo deste link. Confira se o post ainda existe e se a conta é pública.',
      'IG_SEM_ARQUIVO'
    );
  }

  async function buscarStory(cliente: ClienteApi, alvo: AlvoLink): Promise<MidiaInsta> {
    const usuario = alvo.usuario ?? '';
    // A API de stories pede o id numérico da conta, não o @usuário.
    const perfil = await obterObjeto(cliente, CAMINHOS_API.perfil(usuario));
    const idUsuario = comoId(comoObjeto(comoObjeto(perfil.data)?.user)?.id);
    if (!idUsuario) {
      throw new ErroApp(`Não achei o perfil de @${usuario} no Instagram. Confira o link.`, 'IG_NAO_ENCONTRADO');
    }
    const json = await obterObjeto(cliente, CAMINHOS_API.stories(idUsuario));
    const midia = lerStories(json, alvo.codigo);
    if (!midia) {
      throw new ErroApp(
        'Não achei este story. Stories somem depois de 24 horas; se passou desse prazo, ele não está mais disponível.',
        'IG_SEM_ARQUIVO'
      );
    }
    return midia;
  }

  async function registrar(
    contaId: ContaId,
    midia: MidiaInsta,
    pasta: string,
    arquivos: string[]
  ): Promise<RegistroDownload> {
    conferirConta(contaId);
    const registro: RegistroDownload = {
      id: deps.novoId(),
      contaId,
      em: deps.agora().toISOString(),
      autor: midia.autor,
      codigo: midia.codigo,
      arquivos,
      pasta
    };
    await deps.acrescentarHistorico(contaId, registro);
    return registro;
  }

  return {
    async baixarLink(contaId, link) {
      const alvo = lerLink(link);
      if (!alvo) {
        throw new ErroApp(
          'Este link não é de um post, reel ou story do Instagram. Confira o endereço e cole de novo.',
          'IG_LINK'
        );
      }
      return baixarAlvo(contaId, alvo);
    },
    async baixarDoUrlAberto(contaId, urlAtual) {
      const alvo = urlAtual ? lerLink(urlAtual) : null;
      // Motivo da falha com link de mídia: é o que a tela mostra se a página também não tiver a mídia.
      let motivo: ErroApp | null = null;
      if (alvo) {
        try {
          return await baixarAlvo(contaId, alvo);
        } catch (erro) {
          // Espera do Instagram, login caído ou conta sumida: a página não resolve, o motivo real aparece.
          const semSaida = ['CONTA_NAO_ENCONTRADA', 'IG_ESPERA', 'IG_LIMITE', 'IG_NAO_LOGADO'];
          if (!deps.obterMidiaDaPagina || (erro instanceof ErroApp && semSaida.includes(erro.codigo))) {
            throw erro;
          }
          motivo = erro instanceof ErroApp ? erro : null;
        }
      } else {
        // Lista de seguidores aberta: o que se "baixa" dela é o CSV, pela aba Seguidores.
        const lista = listaDoEndereco(urlAtual);
        if (lista !== null) {
          throw new ErroApp(
            `A página mostra a lista de ${lista.lista === 'seguidores' ? 'seguidores' : 'quem segue'} de @${lista.usuario}. Para salvar essa lista, use a aba Seguidores e toque em "Extrair lista aberta".`,
            'IG_LISTA_ABERTA'
          );
        }
      }
      if (deps.obterMidiaDaPagina) {
        const midiaPagina = await deps.obterMidiaDaPagina(contaId);
        // Com link de mídia, só vale a mídia desse link (a página pode mostrar outro post).
        if (midiaPagina && midiaPagina.arquivos.length > 0 && (alvo === null || midiaPagina.codigo === alvo.codigo)) {
          const chave = `${contaId}:${midiaPagina.codigo}`;
          if (emCurso.has(chave)) throw new ErroApp(TEXTO_JA_BAIXANDO, 'IG_JA_BAIXANDO');
          emCurso.add(chave);
          try {
            return await executarBaixarMidia(contaId, midiaPagina);
          } finally {
            emCurso.delete(chave);
          }
        }
      }
      if (motivo !== null) throw motivo;
      throw new ErroApp('Abra um post, reel ou story na conta para baixar.', 'IG_NADA_ABERTO');
    },
    async historico(contaId) {
      return prepararHistorico(await deps.lerHistorico(contaId));
    }
  };
}

function erroParcial(salvos: number, total: number): ErroApp {
  const mensagem =
    salvos === 0
      ? 'Não consegui baixar nada desta mídia. Confira a conexão e tente de novo.'
      : `Salvei ${salvos} de ${total} arquivos antes de falhar. Tente de novo para baixar o resto.`;
  return new ErroApp(mensagem, 'IG_DOWNLOAD_PARCIAL');
}

/** Do mais novo para o mais antigo, no máximo LIMITE_HISTORICO. Não altera a lista recebida. */
function prepararHistorico(lista: RegistroDownload[]): RegistroDownload[] {
  return [...lista].sort((a, b) => (Date.parse(b.em) || 0) - (Date.parse(a.em) || 0)).slice(0, LIMITE_HISTORICO);
}
