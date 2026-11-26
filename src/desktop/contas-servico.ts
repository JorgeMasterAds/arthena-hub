import { cp, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import {
  NOME_PADRAO_CONTA,
  PALETA_CORES,
  corParaNovaConta,
  corValida,
  deveTrocarFoto,
  gerarIdConta,
  idContaValido,
  nomeParaNovaConta,
  ordenarContas,
  plataformaDaConta,
  validarNomeConta
} from '../core/contas';
import { ErroApp } from '../core/erros';
import { NOME_PADRAO_TELEGRAM } from '../core/telegram';
import type { Conta, ContaId, CorConta, DadosNovaConta, PlataformaConta } from '../core/tipos';
import { hostDeFotoAceito } from '../whatsapp/diagnostico-foto';
import { alterarJson, lerJson } from './armazenamento';
import { type Caminhos, pastaDaConta } from './caminhos';

/** Contas conectadas ao app: lista em contas.json e uma pasta própria para cada conta. */
export interface ServicoContas {
  listar(): Promise<Conta[]>;
  /** Cria o número. Sem dados: "WhatsApp N" e cor livre. Nome fora do formato lança erro, sem gravar nada. Cor e foto não se escolhem aqui. */
  criar(dados?: DadosNovaConta): Promise<Conta>;
  renomear(id: ContaId, nome: string): Promise<Conta>;
  mudarCor(id: ContaId, cor: CorConta): Promise<Conta>;
  /** Guarda a foto de perfil lida (WhatsApp ou Instagram), já em data URL de imagem pequena (fotoPerfilValida). Troca a guardada só se for outra e não houver foto própria (deveTrocarFoto). Foto fora disso deixa a conta como está. */
  salvarFotoPerfil(id: ContaId, fotoPerfil: string): Promise<Conta>;
  salvarUsuarioInstagram(id: ContaId, usuario: string): Promise<Conta>;
  /** Guarda a foto que o usuário escolheu. null volta à foto do WhatsApp. Foto fora do formato lança FOTO_INVALIDA. */
  definirFotoPersonalizada(id: ContaId, dataUrl: string | null): Promise<Conta>;
  remover(id: ContaId): Promise<void>;
}

/** Tamanho máximo, em caracteres, da foto de perfil guardada (a página envia uma miniatura de 96 pixels). */
const LIMITE_FOTO_PERFIL = 60_000;

/** Endereço da foto no servidor do WhatsApp: a mesma regra da busca (hostDeFotoAceito). Qualquer outro endereço vira null. */
export function urlFotoPerfilValida(valor: unknown): string | null {
  if (typeof valor !== 'string' || valor.length > 2000 || !hostDeFotoAceito(valor)) {
    return null;
  }
  return new URL(valor).href;
}

/** Foto de perfil enviada pela página do WhatsApp: só imagem JPEG, PNG ou WebP em data URL pequena. Outra coisa vira null. */
export function fotoPerfilValida(valor: unknown): string | null {
  if (typeof valor !== 'string' || valor.length > LIMITE_FOTO_PERFIL) {
    return null;
  }
  return /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(valor) ? valor : null;
}

/** Foto que o usuário escolheu: só JPEG em data URL, com o mesmo limite de tamanho da foto do WhatsApp. */
const PADRAO_FOTO_PERSONALIZADA = /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/;

function fotoPersonalizadaValida(valor: string): boolean {
  return valor.length <= LIMITE_FOTO_PERFIL && PADRAO_FOTO_PERSONALIZADA.test(valor);
}

/** Nome escolhido pelo usuário para o número novo: devolve o nome limpo, ou lança NOME_INVALIDO. */
function nomeEscolhidoValido(nome: string): string {
  const validacao = validarNomeConta(nome);
  if (!validacao.ok) {
    throw new ErroApp(validacao.erro, 'NOME_INVALIDO');
  }
  return validacao.nome;
}

function contaNaoEncontrada(): ErroApp {
  return new ErroApp('Conta não encontrada.', 'CONTA_NAO_ENCONTRADA');
}

function criarContaPadrao(): Conta {
  return {
    id: gerarIdConta(),
    nome: NOME_PADRAO_CONTA,
    cor: corParaNovaConta([]),
    criadaEm: new Date().toISOString()
  };
}

/** Cor de uma conta do Telegram: a primeira livre da paleta, sem o rosa (rosa é a cor do Instagram). Com todas em uso, cicla. */
function corParaNovaContaTelegram(contas: Conta[]): CorConta {
  const cores = PALETA_CORES.map((item) => item.id).filter((cor) => cor !== 'rosa');
  const emUso = new Set(contas.map((conta) => conta.cor));
  return cores.find((cor) => !emUso.has(cor)) ?? cores[contas.length % cores.length];
}

/**
 * Nome e cor padrão de um número novo, pela plataforma. Cada plataforma numera as próprias contas: uma conta do Instagram
 * ou do Telegram não muda o "WhatsApp 2".
 */
function padraoDaNovaConta(
  atual: Conta[],
  plataforma: PlataformaConta,
  usuario: string | undefined
): { nome: string; cor: CorConta } {
  if (plataforma === 'instagram') {
    return { nome: usuario ? `@${usuario}` : 'Instagram', cor: 'rosa' };
  }
  if (plataforma === 'telegram') {
    const doTelegram = atual.filter((conta) => plataformaDaConta(conta) === 'telegram');
    return { nome: nomeParaNovaConta(doTelegram, NOME_PADRAO_TELEGRAM), cor: corParaNovaContaTelegram(atual) };
  }
  const doWhatsApp = atual.filter((conta) => plataformaDaConta(conta) === 'whatsapp');
  return { nome: nomeParaNovaConta(doWhatsApp), cor: corParaNovaConta(atual) };
}

/**
 * Conta como sai da lista: plataforma sempre definida, e foto só em data URL de imagem. Endereço de CDN que uma versão
 * antiga tenha guardado expira e não serve: sem foto válida, a conta mostra as iniciais até a próxima leitura trazer a foto.
 */
function normalizarConta(conta: Conta): Conta {
  const normal: Conta = { ...conta, plataforma: plataformaDaConta(conta) };
  if (typeof normal.fotoPerfil === 'string' && fotoPerfilValida(normal.fotoPerfil) === null) {
    normal.fotoPerfil = null;
  }
  return normal;
}

/** Conta como o app antigo do Instagram (arthena-insta) gravava. */
interface ContaInstaAntiga {
  id: string;
  nome: string;
  usuario?: string;
  fotoPerfil?: string;
  fotoPersonalizada?: string;
  criadaEm: string;
}

export function criarServicoContas(caminhos: Caminhos): ServicoContas {
  const arquivo = join(caminhos.dados, 'contas.json');

  /** Recusa ids fora do padrão antes de tocar em qualquer pasta. */
  function exigirId(id: ContaId): void {
    if (!idContaValido(id)) {
      throw contaNaoEncontrada();
    }
  }

  /** Altera uma conta dentro da fila de gravação. Se o id não existir, lança erro e nada é gravado. */
  async function alterarConta(id: ContaId, mudanca: (conta: Conta) => Conta): Promise<Conta> {
    exigirId(id);
    const contas = await alterarJson<Conta[]>(arquivo, [], (atual) => {
      const conta = atual.find((item) => item.id === id);
      if (!conta) {
        throw contaNaoEncontrada();
      }
      const alterada = mudanca(conta);
      return atual.map((item) => (item.id === id ? alterada : item));
    });
    const alterada = contas.find((item) => item.id === id);
    if (!alterada) {
      throw contaNaoEncontrada();
    }
    return alterada;
  }

  /** Marca que as contas do app antigo do Instagram já foram trazidas. Existe para a migração rodar uma vez só. */
  const marcadorMigracao = join(caminhos.dados, 'migracao-instagram.json');
  let migracao: Promise<void> | null = null;

  /**
   * Traz, uma única vez, as contas do app antigo (arthena-insta) e copia as sessões delas.
   * Depois disso, uma conta removida aqui não volta mais, mesmo que continue no arquivo antigo.
   */
  function garantirMigracaoInstagram(): Promise<void> {
    migracao ??= migrarInstagramAntigo().catch(() => {
      // Falhou: tenta de novo na próxima listagem.
      migracao = null;
    });
    return migracao;
  }

  async function migrarInstagramAntigo(): Promise<void> {
    // A versão anterior guardava a mesma marca em migrado-insta.ok: se ela existe, a migração já foi feita.
    if (existsSync(marcadorMigracao) || existsSync(join(caminhos.usuario, 'migrado-insta.ok'))) {
      return;
    }
    const appData = join(caminhos.usuario, '..');
    const arquivoInsta = join(appData, 'arthena-insta', 'dados', 'contas.json');
    const lidasInsta = existsSync(arquivoInsta) ? await lerJson<unknown>(arquivoInsta, []) : [];
    const contasInsta = Array.isArray(lidasInsta) ? (lidasInsta as ContaInstaAntiga[]) : [];
    const contasAtuais = await lerJson<Conta[]>(arquivo, []);
    const idsExistentes = new Set(contasAtuais.map((c) => c.id));
    // Versões anteriores migravam a cada listagem. Se alguma conta antiga já está aqui, a migração já aconteceu:
    // só grava o marcador, sem trazer de volta as que o usuário removeu.
    const jaMigrado = contasInsta.some((c) => idsExistentes.has(c.id));
    const novas: Conta[] = jaMigrado
      ? []
      : contasInsta.filter((c) => typeof c.id === 'string' && !idsExistentes.has(c.id)).map((c) => ({
          id: c.id,
          nome: c.nome || (c.usuario ? `@${c.usuario}` : 'Instagram'),
          cor: 'rosa' as CorConta,
          plataforma: 'instagram' as PlataformaConta,
          usuario: c.usuario ?? null,
          criadaEm: c.criadaEm || new Date().toISOString(),
          fotoPerfil: fotoPerfilValida(c.fotoPerfil) ?? undefined,
          fotoPersonalizada: c.fotoPersonalizada
        }));
    if (novas.length > 0) {
      // Copia as sessões antes de gravar as contas: a vista só abre depois, já com a sessão no lugar.
      for (const nova of novas) {
        const partOrigem = join(appData, 'arthena-insta', 'Partitions', `conta-${nova.id}`);
        const partDestino = join(caminhos.usuario, 'Partitions', `conta-${nova.id}`);
        if (existsSync(partOrigem) && !existsSync(partDestino)) {
          await cp(partOrigem, partDestino, { recursive: true }).catch(() => undefined);
        }
      }
      await alterarJson<Conta[]>(arquivo, [], (atual) => {
        const ids = new Set(atual.map((c) => c.id));
        return [...atual, ...novas.filter((n) => !ids.has(n.id))];
      });
    }
    await alterarJson<Record<string, unknown>>(marcadorMigracao, {}, () => ({
      feitaEm: new Date().toISOString(),
      importadas: novas.length
    }));
  }

  return {
    async listar() {
      await garantirMigracaoInstagram();
      const lidas = await lerJson<Conta[]>(arquivo, []);
      if (lidas.length > 0) {
        return ordenarContas(lidas.map(normalizarConta));
      }
      // Sem nenhuma conta: cria a padrão dentro da fila. Assim, dois pedidos simultâneos não criam duas contas.
      const contas = await alterarJson<Conta[]>(arquivo, [], (atual) =>
        atual.length > 0 ? atual : [criarContaPadrao()]
      );
      return ordenarContas(contas.map(normalizarConta));
    },

    async criar(dados) {
      // Tudo é conferido antes de gravar: um dado inválido não deixa conta pela metade.
      const nomeEscolhido = dados?.nome === undefined ? undefined : nomeEscolhidoValido(dados.nome);
      const plataforma = plataformaDaConta({ plataforma: dados?.plataforma });
      const id = gerarIdConta();
      const contas = await alterarJson<Conta[]>(arquivo, [], (atual) => {
        const padrao = padraoDaNovaConta(atual, plataforma, dados?.usuario);
        return [
          ...atual,
          {
            id,
            nome: nomeEscolhido ?? padrao.nome,
            // Cor automática da plataforma. A foto não sai daqui: vem do perfil conectado (salvarFotoPerfil).
            cor: padrao.cor,
            plataforma,
            // Telegram não tem usuário: o que vier do painel é descartado.
            usuario: plataforma === 'telegram' ? null : (dados?.usuario ?? null),
            criadaEm: new Date().toISOString()
          }
        ];
      });
      const nova = contas.find((conta) => conta.id === id);
      if (!nova) {
        throw new ErroApp('Não consegui criar a conta. Tente de novo.', 'CONTA_NAO_CRIADA');
      }
      return nova;
    },

    async renomear(id, nome) {
      const validacao = validarNomeConta(nome);
      if (!validacao.ok) {
        throw new ErroApp(validacao.erro, 'NOME_INVALIDO');
      }
      const novoNome = validacao.nome;
      return alterarConta(id, (conta) => ({ ...conta, nome: novoNome }));
    },

    async salvarFotoPerfil(id, fotoPerfil) {
      return alterarConta(id, (conta) =>
        fotoPerfilValida(fotoPerfil) !== null && deveTrocarFoto(conta.fotoPerfil, fotoPerfil, conta.fotoPersonalizada)
          ? { ...conta, fotoPerfil }
          : conta
      );
    },

    async salvarUsuarioInstagram(id, usuario) {
      return alterarConta(id, (conta) => ({
        ...conta,
        usuario,
        nome: conta.nome === 'Instagram' ? `@${usuario}` : conta.nome
      }));
    },

    async definirFotoPersonalizada(id, dataUrl) {
      if (dataUrl !== null && !fotoPersonalizadaValida(dataUrl)) {
        throw new ErroApp('A foto precisa ser uma imagem JPEG pequena. Escolha outra.', 'FOTO_INVALIDA');
      }
      return alterarConta(id, (conta) => {
        const alterada: Conta = { ...conta };
        if (dataUrl === null) {
          delete alterada.fotoPersonalizada;
        } else {
          alterada.fotoPersonalizada = dataUrl;
        }
        return alterada;
      });
    },

    async mudarCor(id, cor) {
      if (!corValida(cor)) {
        throw new ErroApp('Cor de conta desconhecida.', 'COR_INVALIDA');
      }
      const novaCor = cor;
      return alterarConta(id, (conta) => ({ ...conta, cor: novaCor }));
    },

    async remover(id) {
      exigirId(id);
      await alterarJson<Conta[]>(arquivo, [], (atual) => {
        if (!atual.some((conta) => conta.id === id)) {
          throw contaNaoEncontrada();
        }
        return atual.filter((conta) => conta.id !== id);
      });
      await rm(pastaDaConta(caminhos, id), { recursive: true, force: true });
    }
  };
}
