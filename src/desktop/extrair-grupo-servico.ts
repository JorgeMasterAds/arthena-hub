import { telefonesIguais } from '../core/crm';
import { descreverErro, ErroApp } from '../core/erros';
import { nomeSeguro } from '../core/formatacao';
import type {
  ContaId,
  ProgressoExtracaoGrupo,
  ResultadoCrmExtracaoGrupo,
  ResultadoExtracaoGrupo,
  SituacaoExtracaoGrupo,
} from '../core/tipos';
import {
  type AcaoPassoParticipantes,
  type LeituraParticipantes,
  lerRespostaParticipantes,
  montarScriptParticipantes,
  type ParticipanteLido,
} from '../whatsapp/extrair-grupo';
import type { ServicoCrm } from './crm-servico';
import type { PonteWhatsApp } from './ponte-whatsapp';

/**
 * Extrair leads do grupo aberto: lê os participantes (só leitura), grava um CSV e, se o usuário pedir, leva os que têm
 * telefone ao Kanban do Nexus pelo serviço de criação de lead do CRM. Nada é enviado no WhatsApp.
 * Sem Electron: o diálogo de salvar, a gravação e a janela entram por dependência (ver ipc-extrair-grupo.ts).
 */

/** Participante pronto para o CSV e para o Kanban. Telefone vazio quando o WhatsApp não mostra o número. */
export interface ParticipanteExtraido {
  nome: string;
  telefone: string;
}

type LeituraPasso = Extract<LeituraParticipantes, { ok: true }>;

export const CABECALHO_CSV = 'nome,telefone,grupo';

export const MENSAGEM_SEM_CONVERSA = 'Abra um grupo do WhatsApp para extrair os leads.';
export const MENSAGEM_NAO_E_GRUPO = 'A conversa aberta não é de grupo. Abra um grupo para extrair os leads.';
export const MENSAGEM_GAVETA_FECHADA =
  'Abra as informações do grupo (clique no nome do grupo, no topo da conversa) e tente de novo.';
export const MENSAGEM_SEM_PARTICIPANTES = 'Não encontrei a lista de participantes. Abra as informações do grupo e tente de novo.';
export const MENSAGEM_SEM_NENHUM_CONTATO = 'Não encontrei participantes com nome ou telefone nas informações deste grupo.';
export const MENSAGEM_FALHA_LEITURA = 'Não consegui ler os participantes deste grupo. Tente de novo.';
export const MENSAGEM_FALHA_AO_SALVAR =
  'Não consegui salvar o arquivo. Confira se a pasta existe, se você pode gravar nela e se o arquivo não está aberto em outro programa.';
export const MENSAGEM_SEM_CRM = 'O CRM do Nexus não está ligado. Configure o CRM em Configurações > Integrações.';
export const MENSAGEM_EXTRACAO_EXPIRADA = 'A lista de leads expirou. Extraia o grupo de novo.';
export const MENSAGEM_SEM_COLUNA = 'Escolha a coluna do Kanban onde os leads vão entrar.';
const MENSAGEM_OCUPADO = 'Já há uma extração de leads em andamento. Espere ela terminar.';

/** Por quanto tempo a lista extraída fica guardada, esperando o passo do Kanban. */
const VALIDADE_EXTRACAO_MS = 30 * 60_000;
/**
 * Pausas seguidas do limite do Nexus aceitas para o mesmo lead antes de contar erro nele. O app faz no máximo 15
 * chamadas por minuto ao Nexus e cada lead criado gasta algumas: num grupo grande, a pausa é o normal, não falha.
 */
const PAUSAS_POR_LEAD = 3;
/** Pausa usada quando o erro do limite não diz quantos segundos esperar. */
const PAUSA_PADRAO_S = 30;
/** Limites da leitura da lista: passos de rolagem, passos seguidos sem participante novo e tempo total. */
const LIMITE_PASSOS = 400;
const PASSOS_SEM_NOVOS = 3;
const LIMITE_TEMPO_LEITURA_MS = 120_000;

/**
 * Uma célula do CSV. Sem quebra de linha. Entre aspas quando tem vírgula ou aspas. Texto que o Excel leria como fórmula
 * (começa com =, +, - ou @) ganha um apóstrofo na frente: o nome de um participante não pode virar fórmula ao abrir.
 */
export function celulaCsv(valor: string): string {
  let texto = valor.replace(/[\r\n]+/g, ' ').trim();
  if (/^[=+\-@]/.test(texto)) {
    texto = `'${texto}`;
  }
  return /[",]/.test(texto) ? `"${texto.replace(/"/g, '""')}"` : texto;
}

/**
 * Telefone para a planilha, com espaços: "55 11 98765-4321". Só dígitos, o Excel lê como número e mostra em notação
 * científica (5,50091E+12), perdendo dígitos. Número brasileiro (55 + DDD + 8 ou 9 dígitos) sai no formato local;
 * outro sai como "DDI resto", com espaço depois do primeiro dígito, só para virar texto.
 */
export function telefoneParaCsv(digitos: string): string {
  if (digitos === '') return '';
  const brasileiro = /^55(\d{2})(\d{4,5})(\d{4})$/.exec(digitos);
  if (brasileiro !== null) {
    return `55 ${brasileiro[1]} ${brasileiro[2]}-${brasileiro[3]}`;
  }
  return `${digitos.slice(0, 1)} ${digitos.slice(1)}`;
}

/**
 * Conteúdo do arquivo: BOM UTF-8 (o Excel mostra os acentos), cabeçalho nome,telefone,grupo e uma linha por participante,
 * com fim de linha CRLF.
 */
export function conteudoCsv(participantes: readonly ParticipanteExtraido[], nomeDoGrupo: string): string {
  const grupo = celulaCsv(nomeDoGrupo);
  const linhas = participantes.map((pessoa) => `${celulaCsv(pessoa.nome)},${celulaCsv(telefoneParaCsv(pessoa.telefone))},${grupo}`);
  return `﻿${[CABECALHO_CSV, ...linhas].join('\r\n')}\r\n`;
}

/**
 * Nome sugerido para o arquivo: "leads-<nome do grupo>-AAAA-MM-DD.csv", sem caracteres que o Windows não aceita.
 * A data evita sobrescrever, sem querer, a extração do mesmo grupo feita em outro dia.
 */
export function nomeDoArquivoDoGrupo(nomeDoGrupo: string, quando: Date = new Date()): string {
  const dois = (numero: number): string => String(numero).padStart(2, '0');
  const data = `${quando.getFullYear()}-${dois(quando.getMonth() + 1)}-${dois(quando.getDate())}`;
  return `leads-${nomeSeguro(nomeDoGrupo, 'grupo', 60)}-${data}.csv`;
}

export interface DependenciasExtracaoGrupo {
  ponte: Pick<PonteWhatsApp, 'pedirTelefone'>;
  /** Roda o código de leitura na página do WhatsApp da conta e devolve o que a página respondeu. Só lê. */
  executarNaPagina(contaId: ContaId, script: string): Promise<unknown>;
  /** Pergunta onde salvar, pelo diálogo do sistema. Devolve o caminho, ou null quando o usuário cancela. */
  escolherArquivo(nomeSugerido: string): Promise<string | null>;
  gravarArquivo(caminho: string, conteudo: string): Promise<void>;
  /** Avisa o painel do andamento. */
  progresso(evento: ProgressoExtracaoGrupo): void;
  /** CRM do Nexus. Null quando não está ligado: o passo do Kanban avisa. */
  crm: Pick<ServicoCrm, 'quadroKanban' | 'criarLead'> | null;
  /** Relógio em milissegundos (validade da lista e limite de tempo). */
  agora?(): number;
  /** Espera em milissegundos (pausa do limite do Nexus). Os testes passam uma espera falsa. */
  esperar?(ms: number): Promise<void>;
}

export interface ServicoExtracaoGrupo {
  situacao(contaId: ContaId): Promise<SituacaoExtracaoGrupo>;
  extrair(contaId: ContaId): Promise<ResultadoExtracaoGrupo>;
  adicionarAoCrm(contaId: ContaId, extracaoId: string, colunaId: string): Promise<ResultadoCrmExtracaoGrupo>;
}

interface ExtracaoGuardada {
  contaId: ContaId;
  participantes: ParticipanteExtraido[];
  validaAte: number;
}

export function criarServicoExtracaoGrupo(deps: DependenciasExtracaoGrupo): ServicoExtracaoGrupo {
  const agora = deps.agora ?? (() => Date.now());
  const esperar = deps.esperar ?? ((ms: number) => new Promise<void>((resolver) => setTimeout(resolver, ms)));
  const extracoes = new Map<string, ExtracaoGuardada>();
  let ocupado = false;

  function avisarPainel(evento: ProgressoExtracaoGrupo): void {
    try {
      deps.progresso(evento);
    } catch {
      // Painel indisponível: o trabalho segue sem o aviso.
    }
  }

  /** Uma tarefa de cada vez: leitura, arquivo e Kanban não se misturam. */
  async function exclusivo<T>(tarefa: () => Promise<T>): Promise<T> {
    if (ocupado) {
      throw new ErroApp(MENSAGEM_OCUPADO, 'OCUPADO');
    }
    ocupado = true;
    try {
      return await tarefa();
    } finally {
      ocupado = false;
    }
  }

  function limparVencidas(): void {
    const momento = agora();
    for (const [id, guardada] of extracoes) {
      if (momento > guardada.validaAte) {
        extracoes.delete(id);
      }
    }
  }

  /** Se a conversa aberta é de grupo. Só lê a página. */
  async function situacao(contaId: ContaId): Promise<SituacaoExtracaoGrupo> {
    const pedido = await deps.ponte.pedirTelefone(contaId);
    if (!pedido.conversaAberta) {
      return { aberta: false, grupo: false, nomeDoGrupo: null, motivo: MENSAGEM_SEM_CONVERSA };
    }
    if (pedido.grupo !== true) {
      return { aberta: true, grupo: false, nomeDoGrupo: pedido.contato, motivo: MENSAGEM_NAO_E_GRUPO };
    }
    return { aberta: true, grupo: true, nomeDoGrupo: pedido.contato, motivo: null };
  }

  /** Um passo de leitura na página. Falha da página ou resposta fora do formato viram erro com o texto para o usuário. */
  async function lerPasso(contaId: ContaId, acao: AcaoPassoParticipantes): Promise<LeituraPasso> {
    let bruto: unknown;
    try {
      bruto = await deps.executarNaPagina(contaId, montarScriptParticipantes(acao));
    } catch {
      throw new ErroApp(MENSAGEM_FALHA_LEITURA, 'LEITURA_FALHOU');
    }
    const leitura = lerRespostaParticipantes(bruto);
    if (leitura === null) {
      throw new ErroApp(MENSAGEM_FALHA_LEITURA, 'LEITURA_FALHOU');
    }
    if (!leitura.ok) {
      throw new ErroApp(
        leitura.motivo === 'gaveta-fechada' ? MENSAGEM_GAVETA_FECHADA : MENSAGEM_SEM_PARTICIPANTES,
        'LEITURA_DO_GRUPO',
      );
    }
    return leitura;
  }

  /**
   * Lê todos os participantes: primeiro o que está no topo da lista, depois desce a lista em partes até o fim.
   * Quem aparece em mais de uma parte entra uma vez só (pelo telefone; sem telefone, pelo nome). A página carrega a
   * linha aos poucos: se a mesma pessoa veio antes só com o nome e depois com nome e telefone, fica a linha completa;
   * se veio antes só com o telefone, o nome que aparecer depois completa a linha.
   */
  async function lerParticipantes(contaId: ContaId): Promise<ParticipanteExtraido[]> {
    const vistos = new Map<string, ParticipanteExtraido>();
    const chaveDoNome = (nome: string): string => `nome:${nome.toLocaleLowerCase('pt-BR')}`;
    const juntar = (lidos: readonly ParticipanteLido[]): void => {
      for (const pessoa of lidos) {
        if (pessoa.telefone === '') {
          const jaComTelefone = [...vistos.values()].some(
            (visto) => visto.telefone !== '' && visto.nome !== '' && chaveDoNome(visto.nome) === chaveDoNome(pessoa.nome),
          );
          if (!jaComTelefone && !vistos.has(chaveDoNome(pessoa.nome))) {
            vistos.set(chaveDoNome(pessoa.nome), { nome: pessoa.nome, telefone: '' });
          }
          continue;
        }
        const chave = `tel:${pessoa.telefone}`;
        const visto = vistos.get(chave);
        if (visto === undefined) {
          vistos.set(chave, { nome: pessoa.nome, telefone: pessoa.telefone });
        } else if (visto.nome === '' && pessoa.nome !== '') {
          visto.nome = pessoa.nome;
        }
        if (pessoa.nome !== '') {
          vistos.delete(chaveDoNome(pessoa.nome));
        }
      }
    };
    try {
      let leitura = await lerPasso(contaId, 'topo');
      juntar(leitura.participantes);
      avisarPainel({ etapa: 'lendo', atual: vistos.size, total: null });
      const inicio = agora();
      let semNovos = 0;
      for (
        let passo = 0;
        !leitura.fim && semNovos < PASSOS_SEM_NOVOS && passo < LIMITE_PASSOS && agora() - inicio < LIMITE_TEMPO_LEITURA_MS;
        passo += 1
      ) {
        const antes = vistos.size;
        leitura = await lerPasso(contaId, 'avancar');
        juntar(leitura.participantes);
        semNovos = vistos.size === antes ? semNovos + 1 : 0;
        avisarPainel({ etapa: 'lendo', atual: vistos.size, total: null });
      }
    } finally {
      // Volta a lista ao topo, como estava ao abrir. Se a página não responder agora, não importa.
      await deps.executarNaPagina(contaId, montarScriptParticipantes('topo')).catch(() => undefined);
    }
    return [...vistos.values()];
  }

  /** Lê o grupo, pergunta onde salvar e grava o CSV. Guarda a lista para o passo do Kanban. Nada é enviado. */
  async function extrair(contaId: ContaId): Promise<ResultadoExtracaoGrupo> {
    return exclusivo<ResultadoExtracaoGrupo>(async () => {
      const estado = await situacao(contaId);
      if (!estado.grupo) {
        throw new ErroApp(estado.motivo ?? MENSAGEM_SEM_CONVERSA, 'SEM_GRUPO_ABERTO');
      }
      const nomeDoGrupo = estado.nomeDoGrupo ?? 'Grupo';
      const participantes = await lerParticipantes(contaId);
      if (participantes.length === 0) {
        throw new ErroApp(MENSAGEM_SEM_NENHUM_CONTATO, 'SEM_PARTICIPANTES');
      }
      const comTelefone = participantes.filter((pessoa) => pessoa.telefone !== '').length;
      const resumo = {
        nomeDoGrupo,
        total: participantes.length,
        comTelefone,
        semTelefone: participantes.length - comTelefone,
      };
      avisarPainel({ etapa: 'salvar', atual: participantes.length, total: null });
      const caminho = await deps.escolherArquivo(nomeDoArquivoDoGrupo(nomeDoGrupo));
      if (caminho === null) {
        return { salvo: false, extracaoId: null, caminho: null, ...resumo };
      }
      try {
        await deps.gravarArquivo(caminho, conteudoCsv(participantes, nomeDoGrupo));
      } catch {
        throw new ErroApp(MENSAGEM_FALHA_AO_SALVAR, 'ARQUIVO_NAO_SALVO');
      }
      limparVencidas();
      const extracaoId = globalThis.crypto.randomUUID();
      extracoes.set(extracaoId, { contaId, participantes, validaAte: agora() + VALIDADE_EXTRACAO_MS });
      return { salvo: true, extracaoId, caminho, ...resumo };
    });
  }

  /**
   * Leva os participantes com telefone da extração ao Kanban, na coluna escolhida. Quem já tem lead com o mesmo telefone
   * no projeto não é criado de novo. Cada criação usa o serviço de criação de lead do CRM (crm-servico.ts).
   */
  async function adicionarAoCrm(contaId: ContaId, extracaoId: string, colunaId: string): Promise<ResultadoCrmExtracaoGrupo> {
    const guardada = extracoes.get(extracaoId);
    if (guardada === undefined || guardada.contaId !== contaId || agora() > guardada.validaAte) {
      extracoes.delete(extracaoId);
      throw new ErroApp(MENSAGEM_EXTRACAO_EXPIRADA, 'EXTRACAO_EXPIRADA');
    }
    const crm = deps.crm;
    if (crm === null) {
      throw new ErroApp(MENSAGEM_SEM_CRM, 'CRM_DESLIGADO');
    }
    if (colunaId.trim() === '') {
      throw new ErroApp(MENSAGEM_SEM_COLUNA, 'DADOS_INVALIDOS');
    }
    return exclusivo<ResultadoCrmExtracaoGrupo>(async () => {
      const comTelefone = guardada.participantes.filter((pessoa) => pessoa.telefone !== '');
      let adicionados = 0;
      let jaExistiam = 0;
      let erros = 0;
      let primeiroErro: string | null = null;

      /**
       * Roda a tarefa e, se o limite de chamadas do Nexus pedir pausa, espera os segundos pedidos e tenta de novo
       * (até PAUSAS_POR_LEAD vezes), avisando a tela da pausa. Outro erro, ou pausas demais, sobe para quem chamou.
       */
      async function comPausas<T>(tarefa: () => Promise<T>): Promise<T> {
        for (let pausas = 0; ; pausas += 1) {
          try {
            return await tarefa();
          } catch (erro) {
            const descrito = descreverErro(erro);
            if (descrito.codigo !== 'LIMITE_NEXUS' || pausas >= PAUSAS_POR_LEAD) {
              throw erro;
            }
            const segundos = Math.max(1, Math.ceil(descrito.segundos ?? PAUSA_PADRAO_S));
            avisarPainel({
              etapa: 'kanban',
              atual: adicionados + jaExistiam + erros,
              total: comTelefone.length,
              esperaSegundos: segundos,
            });
            await esperar(segundos * 1000);
          }
        }
      }

      avisarPainel({ etapa: 'kanban', atual: 0, total: comTelefone.length });
      const quadro = await comPausas(() => crm.quadroKanban(contaId, { atualizar: true }));
      if (!quadro.colunas.some((coluna) => coluna.id === colunaId)) {
        throw new ErroApp(MENSAGEM_SEM_COLUNA, 'COLUNA_INVALIDA');
      }
      // Telefones que já têm lead no projeto. Quem já está aqui não entra de novo.
      const telefonesNoCrm = quadro.leads
        .map((lead) => lead.telefone)
        .filter((telefone): telefone is string => telefone !== null && telefone !== '');
      for (const pessoa of comTelefone) {
        avisarPainel({ etapa: 'kanban', atual: adicionados + jaExistiam + erros, total: comTelefone.length });
        if (telefonesNoCrm.some((telefone) => telefonesIguais(telefone, pessoa.telefone))) {
          jaExistiam += 1;
          continue;
        }
        try {
          await comPausas(() =>
            crm.criarLead(
              contaId,
              {
                chave: '',
                chaves: [],
                nome: pessoa.nome !== '' ? pessoa.nome : pessoa.telefone,
                telefone: pessoa.telefone,
                colunaId,
              },
              // Quadro completo: o telefone já foi comparado com todos os leads do projeto acima. Sem a busca de
              // repetido, cada lead gasta 1 chamada ao Nexus em vez de 4 a 6.
              { jaConferido: quadro.completo === true },
            ),
          );
          adicionados += 1;
          telefonesNoCrm.push(pessoa.telefone);
        } catch (erro) {
          erros += 1;
          primeiroErro = primeiroErro ?? descreverErro(erro).erro;
        }
      }
      avisarPainel({ etapa: 'kanban', atual: comTelefone.length, total: comTelefone.length });
      extracoes.delete(extracaoId);
      return { adicionados, jaExistiam, erros, primeiroErro };
    });
  }

  return { situacao, extrair, adicionarAoCrm };
}
