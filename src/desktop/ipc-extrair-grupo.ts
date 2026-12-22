import { app, dialog } from 'electron';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { CANAIS } from '../core/canais';
import { ErroApp } from '../core/erros';
import type { ContaId } from '../core/tipos';
import type { ServicoCrm } from './crm-servico';
import { criarServicoExtracaoGrupo } from './extrair-grupo-servico';
import { type CanalIpc, garantirConta, lerObjeto, lerTexto } from './ipc-base';
import type { Janelas } from './janelas';
import type { PonteWhatsApp } from './ponte-whatsapp';

/** Quanto a página do WhatsApp pode levar para responder a um passo da leitura. */
const PRAZO_PASSO_MS = 15_000;
const MENSAGEM_SEM_PAGINA = 'A conta ainda não está pronta. Tente de novo em instantes.';

/** O que os canais de "Extrair leads do grupo" precisam do processo principal. O CRM é opcional. */
export interface DependenciasIpcExtrairGrupo {
  janelas: () => Janelas;
  ponte: PonteWhatsApp;
  /** Sem CRM, o passo do Kanban avisa que o CRM não está ligado. A leitura e o CSV funcionam do mesmo jeito. */
  crm: ServicoCrm | null;
}

/** Espera a promessa por no máximo `ms`. Passou disso, rejeita: a página não respondeu. */
function comPrazo<T>(promessa: Promise<T>, ms: number): Promise<T> {
  let temporizador: ReturnType<typeof setTimeout> | undefined;
  const prazo = new Promise<never>((_, rejeitar) => {
    temporizador = setTimeout(() => rejeitar(new Error(`estourou ${ms} ms`)), ms);
  });
  return Promise.race([promessa, prazo]).finally(() => clearTimeout(temporizador));
}

/** Confere a conta do pedido: texto obrigatório e conta conhecida. Qualquer outro caso recusa antes de agir. */
function lerContaId(entrada: unknown): ContaId {
  const contaId = lerTexto(lerObjeto(entrada).contaId);
  garantirConta(contaId);
  return contaId;
}

/**
 * Canais de "Extrair leads do grupo" (painel -> processo principal). Só leitura da página do WhatsApp; o CSV vai para o
 * local que o usuário escolhe no diálogo de salvar do sistema; o Kanban recebe os leads só se o usuário pedir.
 */
export function registrarIpcExtrairGrupo(canal: CanalIpc, deps: DependenciasIpcExtrairGrupo): void {
  const servico = criarServicoExtracaoGrupo({
    ponte: deps.ponte,
    crm: deps.crm,
    executarNaPagina: async (contaId: ContaId, script: string): Promise<unknown> => {
      const vista = deps.janelas().vistaDaConta(contaId);
      if (vista === null || vista.webContents.isDestroyed()) {
        throw new ErroApp(MENSAGEM_SEM_PAGINA, 'CONTA_SEM_PAGINA');
      }
      return comPrazo(vista.webContents.executeJavaScript(script), PRAZO_PASSO_MS);
    },
    escolherArquivo: async (nomeSugerido: string): Promise<string | null> => {
      // Só no teste automatizado (pasta de teste definida): salva direto na pasta de teste, sem o diálogo do sistema,
      // que o teste não consegue clicar. Em uso normal a variável não existe e o diálogo sempre aparece.
      const pastaTeste = process.env.ARTHENA_ZAP_PASTA_TESTE?.trim();
      if (pastaTeste) {
        await mkdir(join(pastaTeste, 'Downloads'), { recursive: true });
        return join(pastaTeste, 'Downloads', nomeSugerido);
      }
      return deps.janelas().aguardarEscolhaDeArquivo(async () => {
        const escolha = await dialog.showSaveDialog(deps.janelas().janela, {
          title: 'Salvar leads do grupo',
          defaultPath: join(app.getPath('downloads'), nomeSugerido),
          filters: [{ name: 'Planilha CSV', extensions: ['csv'] }],
        });
        return escolha.canceled || escolha.filePath === '' ? null : escolha.filePath;
      });
    },
    gravarArquivo: (caminho: string, conteudo: string): Promise<void> => writeFile(caminho, conteudo, 'utf8'),
    progresso: (evento) => deps.janelas().enviarParaPainel(CANAIS.extrairGrupo.progresso, evento),
  });

  canal(CANAIS.extrairGrupo.situacao, async (entrada) => servico.situacao(lerContaId(entrada)));
  canal(CANAIS.extrairGrupo.extrair, async (entrada) => servico.extrair(lerContaId(entrada)));
  canal(CANAIS.extrairGrupo.adicionarAoCrm, async (entrada) => {
    const dados = lerObjeto(entrada);
    return servico.adicionarAoCrm(lerContaId(entrada), lerTexto(dados.extracaoId), lerTexto(dados.colunaId));
  });
}
