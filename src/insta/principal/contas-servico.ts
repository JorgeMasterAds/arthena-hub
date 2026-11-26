import { rm } from 'node:fs/promises';
import { join } from 'node:path';
import { deveTrocarFoto, gerarIdConta, idContaValido, validarNomeConta } from '../../core/contas';
import { ErroApp } from '../../core/erros';
import { alterarJson, lerJson } from '../../desktop/armazenamento';
import type { ContaId, ContaInsta, DadosNovaContaInsta } from '../nucleo/tipos';
import { type CaminhosInsta, pastaDaContaInsta } from './caminhos';

export const NOME_PADRAO_CONTA_INSTA = 'Instagram';

/** Contas conectadas ao app: lista em contas.json e uma pasta própria para cada conta. */
export interface ServicoContasInsta {
  listar(): Promise<ContaInsta[]>;
  /** Sem dados: "Instagram N". Nome ou foto fora do formato lançam erro, sem gravar nada. */
  criar(dados?: DadosNovaContaInsta): Promise<ContaInsta>;
  renomear(id: ContaId, nome: string): Promise<ContaInsta>;
  /** Guarda o @usuario e a foto lidos da sessão logada (a foto já vem validada). A foto guardada só troca se for outra e não houver foto própria. */
  salvarPerfil(
    id: ContaId,
    perfil: { usuario: string; fotoPerfil: string | null; nomeAutomatico: boolean }
  ): Promise<ContaInsta>;
  definirFotoPersonalizada(id: ContaId, dataUrl: string | null): Promise<ContaInsta>;
  remover(id: ContaId): Promise<void>;
}

/** Tamanho máximo, em caracteres, de uma foto guardada (miniatura de 96 pixels). */
export const LIMITE_FOTO = 60_000;
const PADRAO_FOTO = /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/;
const PADRAO_NOME_AUTOMATICO = /^Instagram( \d+)?$/;

export function fotoValida(valor: unknown): valor is string {
  return typeof valor === 'string' && valor.length <= LIMITE_FOTO && PADRAO_FOTO.test(valor);
}

function limparNome(nome: string): string {
  return nome.trim().replace(/\s+/g, ' ');
}

/** Nome de uma conta nova: "Instagram", depois "Instagram 2", "Instagram 3" e assim por diante, sem repetir. */
export function nomeParaNovaContaInsta(contas: ContaInsta[]): string {
  const emUso = new Set(contas.map((conta) => limparNome(conta.nome).toLowerCase()));
  if (!emUso.has(NOME_PADRAO_CONTA_INSTA.toLowerCase())) return NOME_PADRAO_CONTA_INSTA;
  let numero = 2;
  while (emUso.has(`${NOME_PADRAO_CONTA_INSTA} ${numero}`.toLowerCase())) numero += 1;
  return `${NOME_PADRAO_CONTA_INSTA} ${numero}`;
}

/** true quando o nome ainda é o que o app deu sozinho ("Instagram", "Instagram 2"...). */
export function nomeEhAutomatico(nome: string): boolean {
  return PADRAO_NOME_AUTOMATICO.test(limparNome(nome));
}

function contaNaoEncontrada(): ErroApp {
  return new ErroApp('Conta não encontrada.', 'CONTA_NAO_ENCONTRADA');
}

function ordenar(contas: ContaInsta[]): ContaInsta[] {
  return [...contas].sort((a, b) => Date.parse(a.criadaEm) - Date.parse(b.criadaEm));
}

function nomeValido(nome: string): string {
  const validacao = validarNomeConta(nome);
  if (!validacao.ok) throw new ErroApp(validacao.erro, 'NOME_INVALIDO');
  return validacao.nome;
}

export function criarServicoContasInsta(caminhos: CaminhosInsta): ServicoContasInsta {
  const arquivo = join(caminhos.dados, 'contas.json');

  function exigirId(id: ContaId): void {
    if (!idContaValido(id)) throw contaNaoEncontrada();
  }

  async function alterarConta(id: ContaId, mudanca: (conta: ContaInsta) => ContaInsta): Promise<ContaInsta> {
    exigirId(id);
    const contas = await alterarJson<ContaInsta[]>(arquivo, [], (atual) => {
      const conta = atual.find((item) => item.id === id);
      if (!conta) throw contaNaoEncontrada();
      const alterada = mudanca(conta);
      return atual.map((item) => (item.id === id ? alterada : item));
    });
    const alterada = contas.find((item) => item.id === id);
    if (!alterada) throw contaNaoEncontrada();
    return alterada;
  }

  return {
    async listar() {
      const lidas = await lerJson<ContaInsta[]>(arquivo, []);
      if (lidas.length > 0) return ordenar(lidas);
      // Sem nenhuma conta: cria a padrão dentro da fila. Assim, dois pedidos simultâneos não criam duas contas.
      const contas = await alterarJson<ContaInsta[]>(arquivo, [], (atual) =>
        atual.length > 0
          ? atual
          : [
              {
                id: gerarIdConta(),
                nome: NOME_PADRAO_CONTA_INSTA,
                criadaEm: new Date().toISOString()
              }
            ]
      );
      return ordenar(contas);
    },

    async criar(dados) {
      // Tudo é conferido antes de gravar: um dado inválido não deixa conta pela metade.
      const nomeEscolhido = dados?.nome === undefined || dados.nome.trim() === '' ? undefined : nomeValido(dados.nome);
      const fotoEscolhida = dados?.fotoPersonalizada;
      if (fotoEscolhida !== undefined && !fotoValida(fotoEscolhida)) {
        throw new ErroApp('A foto precisa ser uma imagem pequena (JPEG, PNG ou WebP). Escolha outra.', 'FOTO_INVALIDA');
      }
      const id = gerarIdConta();
      const contas = await alterarJson<ContaInsta[]>(arquivo, [], (atual) => [
        ...atual,
        {
          id,
          nome: nomeEscolhido ?? nomeParaNovaContaInsta(atual),
          criadaEm: new Date().toISOString(),
          ...(fotoEscolhida === undefined ? {} : { fotoPersonalizada: fotoEscolhida })
        }
      ]);
      const nova = contas.find((conta) => conta.id === id);
      if (!nova) throw new ErroApp('Não consegui criar a conta. Tente de novo.', 'CONTA_NAO_CRIADA');
      return nova;
    },

    async renomear(id, nome) {
      const novoNome = nomeValido(nome);
      return alterarConta(id, (conta) => ({ ...conta, nome: novoNome }));
    },

    async salvarPerfil(id, perfil) {
      return alterarConta(id, (conta) => ({
        ...conta,
        usuario: perfil.usuario,
        // A foto nova só troca a guardada se for outra e não houver foto própria. Foto nula mantém a guardada.
        fotoPerfil: deveTrocarFoto(conta.fotoPerfil, perfil.fotoPerfil, conta.fotoPersonalizada)
          ? perfil.fotoPerfil
          : (conta.fotoPerfil ?? null),
        nome: perfil.nomeAutomatico && nomeEhAutomatico(conta.nome) ? `@${perfil.usuario}`.slice(0, 30) : conta.nome
      }));
    },

    async definirFotoPersonalizada(id, dataUrl) {
      if (dataUrl !== null && !fotoValida(dataUrl)) {
        throw new ErroApp('A foto precisa ser uma imagem pequena (JPEG, PNG ou WebP). Escolha outra.', 'FOTO_INVALIDA');
      }
      return alterarConta(id, (conta) => {
        const alterada: ContaInsta = { ...conta };
        if (dataUrl === null) delete alterada.fotoPersonalizada;
        else alterada.fotoPersonalizada = dataUrl;
        return alterada;
      });
    },

    async remover(id) {
      exigirId(id);
      await alterarJson<ContaInsta[]>(arquivo, [], (atual) => {
        if (!atual.some((conta) => conta.id === id)) throw contaNaoEncontrada();
        return atual.filter((conta) => conta.id !== id);
      });
      await rm(pastaDaContaInsta(caminhos, id), { recursive: true, force: true });
    }
  };
}
