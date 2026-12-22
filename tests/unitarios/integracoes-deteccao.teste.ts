import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, describe, it } from 'node:test';
import { detectarNexusClaudeCode, interpretarClaudeJson } from '../../src/desktop/detectar-claude-code';

const URL_PADRAO = 'https://nexusmetrics.jmads.com.br/api/mcp';

const pastas: string[] = [];

async function criarPasta(): Promise<string> {
  const pasta = await mkdtemp(join(tmpdir(), 'arthena-deteccao-'));
  pastas.push(pasta);
  return pasta;
}

after(async () => {
  await Promise.all(pastas.map((pasta) => rm(pasta, { recursive: true, force: true })));
});

/** Servidor nexus-metrics de teste. Os tokens são fictícios. */
function servidor(autorizacao: string, url?: string): Record<string, unknown> {
  return { type: 'http', ...(url === undefined ? {} : { url }), headers: { Authorization: autorizacao } };
}

function claudeJson(projetos: Record<string, unknown>): string {
  return JSON.stringify({ projects: projetos });
}

describe('interpretarClaudeJson', () => {
  it('prefere o servidor registrado para o usuário inteiro (escopo user) sobre os projetos', () => {
    const resultado = interpretarClaudeJson(
      JSON.stringify({
        mcpServers: { 'nexus-metrics': servidor('Bearer token-do-usuario', 'https://nexus.invalid/mcp') },
        projects: { 'E:/Claude': { mcpServers: { 'nexus-metrics': servidor('Bearer token-antigo') } } }
      })
    );
    assert.equal(resultado.encontrado, true);
    assert.equal(resultado.valores.bearer, 'token-do-usuario');
    assert.equal(resultado.valores.urlMcp, 'https://nexus.invalid/mcp');
  });

  it('prefere D:/Claude a E:/Claude quando os dois têm o servidor', () => {
    const resultado = interpretarClaudeJson(
      claudeJson({
        'E:/Claude': { mcpServers: { 'nexus-metrics': servidor('Bearer token-e') } },
        'D:/Claude': { mcpServers: { 'nexus-metrics': servidor('Bearer token-d') } }
      })
    );
    assert.equal(resultado.valores.bearer, 'token-d');
  });

  it('usa o projeto E:/Claude quando há mais de um com o servidor', () => {
    const resultado = interpretarClaudeJson(
      claudeJson({
        'C:/outro': { mcpServers: { 'nexus-metrics': servidor('Bearer outro-token', 'https://outro.invalid/mcp') } },
        'E:/Claude': { mcpServers: { 'nexus-metrics': servidor('Bearer teste-token', 'https://nexus.invalid/mcp') } }
      })
    );
    assert.equal(resultado.encontrado, true);
    assert.equal(resultado.valores.bearer, 'teste-token');
    assert.equal(resultado.valores.urlMcp, 'https://nexus.invalid/mcp');
  });

  it('aceita o mesmo projeto escrito com barras invertidas', () => {
    const resultado = interpretarClaudeJson(
      claudeJson({
        'C:/outro': { mcpServers: { 'nexus-metrics': servidor('Bearer outro-token') } },
        'E:\\Claude': { mcpServers: { 'nexus-metrics': servidor('Bearer teste-token') } }
      })
    );
    assert.equal(resultado.valores.bearer, 'teste-token');
  });

  it('procura nos outros projetos quando E:/Claude não tem o servidor', () => {
    const resultado = interpretarClaudeJson(
      claudeJson({
        'E:/Claude': { mcpServers: {} },
        'C:/outro': { mcpServers: { 'nexus-metrics': servidor('Bearer teste-token') } }
      })
    );
    assert.equal(resultado.encontrado, true);
    assert.equal(resultado.valores.bearer, 'teste-token');
    assert.equal(resultado.valores.urlMcp, URL_PADRAO);
  });

  it('sem url, ou com url que não é http(s), usa o endereço padrão', () => {
    const semUrl = interpretarClaudeJson(claudeJson({ 'E:/Claude': { mcpServers: { 'nexus-metrics': servidor('Bearer teste-token') } } }));
    assert.equal(semUrl.valores.urlMcp, URL_PADRAO);
    const urlEstranha = interpretarClaudeJson(
      claudeJson({ 'E:/Claude': { mcpServers: { 'nexus-metrics': servidor('Bearer teste-token', 'ftp://arquivo.invalid') } } })
    );
    assert.equal(urlEstranha.valores.urlMcp, URL_PADRAO);
  });

  it('autorização que não está no formato Bearer não encontra e explica o motivo', () => {
    const resultado = interpretarClaudeJson(claudeJson({ 'E:/Claude': { mcpServers: { 'nexus-metrics': servidor('Basic abc') } } }));
    assert.equal(resultado.encontrado, false);
    assert.match(resultado.mensagem, /formato Bearer/);
    assert.deepEqual(resultado.valores, {});
  });

  it('Bearer sem token não encontra', () => {
    const resultado = interpretarClaudeJson(claudeJson({ 'E:/Claude': { mcpServers: { 'nexus-metrics': servidor('Bearer ') } } }));
    assert.equal(resultado.encontrado, false);
  });

  it('sem o servidor nexus-metrics: não encontrado, com mensagem clara', () => {
    const resultado = interpretarClaudeJson(claudeJson({ 'E:/Claude': { mcpServers: {} } }));
    assert.equal(resultado.encontrado, false);
    assert.match(resultado.mensagem, /Não encontrei o servidor nexus-metrics/);
  });

  it('texto que não é JSON: não encontrado, sem repetir o conteúdo do arquivo', () => {
    const resultado = interpretarClaudeJson('{"projects": "trecho-que-nao-deve-aparecer"');
    assert.equal(resultado.encontrado, false);
    assert.equal(resultado.mensagem.includes('trecho-que-nao-deve-aparecer'), false);
  });

  it('aceita a marca de ordem (BOM) no início do arquivo', () => {
    const resultado = interpretarClaudeJson(
      '\uFEFF' + claudeJson({ 'E:/Claude': { mcpServers: { 'nexus-metrics': servidor('Bearer teste-token') } } })
    );
    assert.equal(resultado.encontrado, true);
  });
});

describe('leitura dos arquivos na pasta do usuário', () => {
  it('sem .claude.json: não encontrado e mensagem em português', async () => {
    const resultado = await detectarNexusClaudeCode(await criarPasta());
    assert.equal(resultado.encontrado, false);
    assert.match(resultado.mensagem, /Não encontrei o arquivo de configuração do Claude Code/);
  });

  it('.claude.json que não pode ser lido (aqui, uma pasta com esse nome): mensagem de leitura', async () => {
    const pasta = await criarPasta();
    await mkdir(join(pasta, '.claude.json'));
    const resultado = await detectarNexusClaudeCode(pasta);
    assert.equal(resultado.encontrado, false);
    assert.match(resultado.mensagem, /Não consegui ler/);
  });

  it('lê o .claude.json da pasta indicada', async () => {
    const pasta = await criarPasta();
    await writeFile(
      join(pasta, '.claude.json'),
      claudeJson({ 'E:/Claude': { mcpServers: { 'nexus-metrics': servidor('Bearer teste-token') } } })
    );
    const resultado = await detectarNexusClaudeCode(pasta);
    assert.equal(resultado.encontrado, true);
    assert.equal(resultado.valores.bearer, 'teste-token');
  });
});
