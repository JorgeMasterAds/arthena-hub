/**
 * Teste real do CRM via MCP (Nexus Metrics). Somente leitura.
 *
 * O token é o cabeçalho Authorization do servidor "nexus-metrics" em ~/.claude.json, lido em tempo de execução.
 * O valor nunca é impresso: antes de mostrar a saída, o script confere que o token não está nela.
 * Chamadas: initialize, tools/list, list_projects, list_boards, get_lead_pipeline e search_leads (texto neutro).
 * Imprime só ok/erro, contagens e nomes de campos. Nenhum nome, telefone ou valor de lead.
 *
 * Empacota o núcleo (src/core/cliente-mcp.ts e src/core/crm.ts) com esbuild em tests/.tmp/.
 * Uso: node tests/real/crm-real.mjs
 */
import { mkdir, readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import * as esbuild from 'esbuild';

const RAIZ = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const PASTA_TMP = join(RAIZ, 'tests', '.tmp', 'crm-real');
const URL_NEXUS = 'https://nexusmetrics.jmads.com.br/api/mcp';
const ORIGEM_NEXUS = 'https://nexusmetrics.jmads.com.br';
/** Texto neutro: não identifica ninguém, só exercita a busca. */
const TEXTO_NEUTRO = 'a';

/** Lê o Authorization do servidor nexus-metrics do projeto E:\Claude. Nunca imprime o valor. */
async function lerAuthorization() {
  const texto = await readFile(join(homedir(), '.claude.json'), 'utf8');
  let conteudo;
  try {
    conteudo = JSON.parse(texto);
  } catch {
    // A mensagem do JSON.parse pode trazer trechos do arquivo, que tem o token: não é repassada.
    throw new Error('O arquivo ~/.claude.json não está em JSON válido.');
  }
  const projetos = conteudo.projects ?? {};
  for (const chave of ['E:/Claude', 'E:\\Claude']) {
    const valor = projetos[chave]?.mcpServers?.['nexus-metrics']?.headers?.Authorization;
    if (typeof valor === 'string' && valor.trim() !== '') {
      return valor.trim();
    }
  }
  throw new Error('Não achei o cabeçalho Authorization do nexus-metrics em ~/.claude.json.');
}

/** Empacota o núcleo do CRM para Node e devolve o endereço do arquivo gerado. */
async function empacotarNucleo() {
  await mkdir(PASTA_TMP, { recursive: true });
  const saida = join(PASTA_TMP, 'nucleo-crm.mjs');
  await esbuild.build({
    stdin: {
      contents:
        "export * from './src/core/cliente-mcp';\nexport * from './src/core/crm';\n",
      resolveDir: RAIZ,
      loader: 'ts',
      sourcefile: 'entrada-crm.ts',
    },
    bundle: true,
    platform: 'node',
    format: 'esm',
    outfile: saida,
    logLevel: 'warning',
  });
  return pathToFileURL(saida).href;
}

async function main() {
  const nucleo = await import(await empacotarNucleo());
  const { criarClienteMcp, PRESET_NEXUS_METRICS, ferramentasAusentes, montarArgumentos, normalizarLeads, normalizarColunas } =
    nucleo;

  const linhas = [];
  let tudoOk = true;
  const registrar = (texto) => linhas.push(texto);
  const falhar = (rotulo, mensagem) => {
    tudoOk = false;
    registrar(`- ${rotulo}: erro. ${mensagem}`);
  };

  const token = await lerAuthorization();
  const cliente = criarClienteMcp({ url: URL_NEXUS, bearer: token });
  registrar('Teste real do CRM (Nexus Metrics), somente leitura');

  const sessao = await cliente.iniciar();
  if (!sessao.ok) {
    falhar('initialize', sessao.mensagem);
  } else {
    registrar(`- initialize: ok (protocolo ${sessao.valor.versaoProtocolo})`);
  }

  if (sessao.ok) {
    const ferramentas = await cliente.listarFerramentas();
    if (!ferramentas.ok) {
      falhar('tools/list', ferramentas.mensagem);
    } else {
      const nomes = ferramentas.valor.map((ferramenta) => ferramenta.nome);
      const faltam = ferramentasAusentes(PRESET_NEXUS_METRICS, nomes);
      registrar(
        `- tools/list: ok, ${nomes.length} ferramentas; ferramentas do preset que faltam: ${faltam.length === 0 ? 'nenhuma' : faltam.join(', ')}`
      );
      if (faltam.length > 0) {
        tudoOk = false;
      }
    }
  }

  /** Chamada de leitura: devolve o conteúdo em objeto, ou a falha com a mensagem do cliente. */
  async function chamar(ferramenta, argumentos) {
    const resposta = await cliente.chamarFerramenta(ferramenta, argumentos);
    if (!resposta.ok) {
      return { ok: false, mensagem: resposta.mensagem };
    }
    try {
      const dados = resposta.valor.estruturado ?? JSON.parse(resposta.valor.texto);
      return { ok: true, dados };
    } catch {
      return { ok: false, mensagem: 'a resposta não veio em JSON' };
    }
  }

  if (sessao.ok) {
    const projetos = await chamar('list_projects', { active_only: true });
    if (!projetos.ok) {
      falhar('list_projects', projetos.mensagem);
    } else {
      const lista = Array.isArray(projetos.dados.projects) ? projetos.dados.projects : [];
      registrar(`- list_projects: ok, ${lista.length} projetos ativos`);
      // Projeto do teste: o primeiro que tem funil de leads. Se nenhum tiver, o primeiro da lista.
      let projetoComFunil = null;
      let projetosComFunil = 0;
      for (const projeto of lista) {
        if (typeof projeto?.id !== 'string') {
          continue;
        }
        const funil = await chamar('get_lead_pipeline', { project_id: projeto.id });
        if (funil.ok && (normalizarColunas(funil.dados)?.length ?? 0) > 0) {
          projetosComFunil += 1;
          projetoComFunil = projetoComFunil ?? projeto.id;
        }
      }
      registrar(`- funil de leads (get_lead_pipeline): com colunas em ${projetosComFunil} de ${lista.length} projetos`);
      const projetoId = projetoComFunil ?? (typeof lista[0]?.id === 'string' ? lista[0].id : null);
      if (projetoId === null) {
        falhar('projeto', 'a conta não tem projeto ativo para o teste');
      } else {
        const quadros = await chamar('list_boards', { project_id: projetoId });
        if (!quadros.ok) {
          falhar('list_boards', quadros.mensagem);
        } else {
          const boards = Array.isArray(quadros.dados.boards) ? quadros.dados.boards : [];
          const colunasDosQuadros = boards.reduce(
            (total, quadro) => total + (Array.isArray(quadro.columns) ? quadro.columns.length : 0),
            0
          );
          registrar(`- list_boards: ok, ${boards.length} quadros, ${colunasDosQuadros} colunas (quadros de negócio)`);
        }

        const funil = await chamar('get_lead_pipeline', { project_id: projetoId });
        if (!funil.ok) {
          falhar('get_lead_pipeline', funil.mensagem);
        } else {
          const etapas = normalizarColunas(funil.dados);
          registrar(`- get_lead_pipeline: ok, ${etapas?.length ?? 0} colunas do funil de leads (usadas em "mover")`);
          if (etapas === null) {
            tudoOk = false;
          }
        }

        const argumentosBusca = montarArgumentos(PRESET_NEXUS_METRICS.buscarLead, {
          projeto: projetoId,
          texto: TEXTO_NEUTRO,
          limite: 5,
        });
        const busca = await chamar(PRESET_NEXUS_METRICS.buscarLead.ferramenta, argumentosBusca);
        if (!busca.ok) {
          falhar('search_leads', busca.mensagem);
        } else {
          const brutos = Array.isArray(busca.dados.leads) ? busca.dados.leads : [];
          const normalizados = normalizarLeads(busca.dados, ORIGEM_NEXUS) ?? [];
          const total = typeof busca.dados.total === 'number' ? busca.dados.total : brutos.length;
          registrar(`- search_leads (texto neutro): ok, ${brutos.length} leads retornados de ${total} encontrados`);
          registrar(`- leads lidos pelo ARTHENA: ${normalizados.length} de ${brutos.length}`);
          if (brutos.length > 0) {
            registrar(`- campos do lead: ${Object.keys(brutos[0]).join(', ')}`);
          }
          if (normalizados.length !== brutos.length) {
            tudoOk = false;
          }
        }
      }
    }
  }

  registrar(`Resultado: ${tudoOk ? 'OK' : 'ERRO'}`);
  const saida = linhas.join('\n');
  // Rede de segurança: o token nunca pode aparecer na saída.
  if (saida.includes(token)) {
    console.log('Resultado: ERRO. A saída continha dado sensível e não foi mostrada.');
    process.exit(1);
  }
  console.log(saida);
  process.exit(tudoOk ? 0 : 1);
}

main().catch((erro) => {
  // Só a mensagem, sem o objeto inteiro: o objeto pode carregar cabeçalhos.
  console.log(`Teste real do CRM: erro inesperado (${erro instanceof Error ? erro.message : 'sem mensagem'}).`);
  process.exit(1);
});
