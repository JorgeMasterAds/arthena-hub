import { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronDown, Route, ScanSearch } from 'lucide-react';
import type { ConfigCrm, Conta, MapaCrm, OperacaoCrm, PresetCrm, ProjetoCrm } from '../../../core/tipos';
import { avisar } from '../../lib/avisos';
import { cn } from '../../lib/utils';
import { resultadoSeguro } from '../../ponte';
import { VALOR_SEM_CRM } from '../../../core/crm';
import { CampoTexto } from '../CampoTexto';
import { EstadoErro } from '../Estados';
import { Button } from '../ui/button';
import { Label } from '../ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select';
import { CampoSegredo, EsqueletoFormulario } from './Blocos';
import { MapeamentoCrm } from './MapeamentoCrm';
import {
  MAPA_NEXUS_METRICS,
  URL_NEXUS_METRICS,
  completarMapa,
  OPERACOES_CRM,
  operacoesSemFerramenta,
  trocarOperacao,
} from './crm-preset';
import { erroEndereco } from './validacao';

type AcaoCrm = 'salvar' | 'detectar';

const SEM_PROJETO = '__nenhum';

/** Frase que diz o que impede de salvar e onde resolver. Null quando o formulário pode ser salvo. */
function mensagemParaSalvar(url: string, semFerramenta: number): string | null {
  const partes: string[] = [];
  if (url.trim() === '') {
    partes.push('Falta o endereço do servidor do CRM.');
  } else if (erroEndereco(url, true) !== null) {
    partes.push('O endereço do servidor não está válido: use https:// (só localhost aceita http://).');
  }
  if (semFerramenta > 0) {
    partes.push(
      semFerramenta === 1
        ? '1 operação está sem ferramenta no mapeamento.'
        : `${semFerramenta} operações estão sem ferramenta no mapeamento.`,
    );
  }
  return partes.length === 0 ? null : `${partes.join(' ')} Preencha em Ajustes avançados.`;
}

export interface FormularioCrmProps {
  aoSalvo(): void;
}

/** Formulário do CRM via MCP: servidor (com o preset Nexus Metrics), token, projeto de cada conta e o mapeamento. */
export function FormularioCrm({ aoSalvo }: FormularioCrmProps) {
  const [config, setConfig] = useState<ConfigCrm | null>(null);
  const [contas, setContas] = useState<Conta[]>([]);
  const [erroCarga, setErroCarga] = useState<string | null>(null);
  const [preset, setPreset] = useState<PresetCrm>('personalizado');
  const [urlMcp, setUrlMcp] = useState('');
  const [bearer, setBearer] = useState('');
  const [projetos, setProjetos] = useState<Record<string, string>>({});
  const [mapa, setMapa] = useState<MapaCrm>(() => completarMapa(undefined));
  const [telaMapa, setTelaMapa] = useState(false);
  const [tentou, setTentou] = useState(false);
  const [ocupado, setOcupado] = useState<AcaoCrm | null>(null);
  const emAndamento = useRef(false);
  const [projetosCrm, setProjetosCrm] = useState<ProjetoCrm[] | null>(null);
  const [conectando, setConectando] = useState(false);
  const [avancado, setAvancado] = useState(false);
  const autoConectou = useRef(false);

  /** Lista os projetos do CRM para escolher pelo nome. Sem conexão válida, a lista fica vazia e o campo vira texto. */
  const carregarProjetos = useCallback(async () => {
    const r = await resultadoSeguro(window.arthenaZap.crm.projetos());
    setProjetosCrm(r.ok ? r.dados : null);
    return r.ok;
  }, []);

  /**
   * Conexão automática: se ainda não há endereço e token, lê do Claude Code deste computador e salva com o preset do
   * Nexus Metrics. Depois busca os projetos. O usuário só escolhe o projeto de cada número.
   */
  const conectarSozinho = useCallback(
    async (cfg: ConfigCrm, contasAtuais: Conta[]) => {
      if (autoConectou.current) return;
      autoConectou.current = true;
      let atual = cfg;
      if (cfg.urlMcp === '' || !cfg.bearerSalvo) {
        setConectando(true);
        const detectada = await resultadoSeguro(window.arthenaZap.integracoes.detectar('crm'));
        if (detectada.ok && detectada.dados.encontrado) {
          const nova = await resultadoSeguro(window.arthenaZap.crm.obterConfig());
          if (nova.ok) {
            const salva = await resultadoSeguro(
              window.arthenaZap.crm.salvarConfig({
                preset: 'nexus-metrics',
                urlMcp: nova.dados.urlMcp || URL_NEXUS_METRICS,
                projetoPorConta: Object.fromEntries(contasAtuais.map((c) => [c.id, nova.dados.projetoPorConta[c.id] ?? null])),
                mapa: MAPA_NEXUS_METRICS,
              }),
            );
            if (salva.ok) {
              atual = salva.dados;
              setConfig(salva.dados);
              setPreset(salva.dados.preset);
              setUrlMcp(salva.dados.urlMcp);
              setMapa(completarMapa(salva.dados.mapa));
            }
          }
        }
        setConectando(false);
      }
      if (atual.urlMcp !== '' && atual.bearerSalvo) await carregarProjetos();
    },
    [carregarProjetos],
  );

  const carregar = useCallback(async () => {
    setErroCarga(null);
    const [rConfig, rPainel] = await Promise.all([
      resultadoSeguro(window.arthenaZap.crm.obterConfig()),
      resultadoSeguro(window.arthenaZap.painel.estado()),
    ]);
    if (!rConfig.ok) {
      setErroCarga(rConfig.erro);
      return;
    }
    if (!rPainel.ok) {
      setErroCarga(rPainel.erro);
      return;
    }
    const cfg = rConfig.dados;
    setConfig(cfg);
    setContas(rPainel.dados.contas);
    setPreset(cfg.preset);
    setUrlMcp(cfg.urlMcp);
    setBearer('');
    setProjetos(
      Object.fromEntries(rPainel.dados.contas.map((conta) => [conta.id, cfg.projetoPorConta[conta.id] ?? ''])),
    );
    setMapa(completarMapa(cfg.mapa));
    void conectarSozinho(cfg, rPainel.dados.contas);
  }, [conectarSozinho]);

  useEffect(() => {
    void carregar();
  }, [carregar]);

  async function executar(acao: AcaoCrm, tarefa: () => Promise<void>) {
    if (emAndamento.current) return;
    emAndamento.current = true;
    setOcupado(acao);
    try {
      await tarefa();
    } finally {
      emAndamento.current = false;
      setOcupado(null);
    }
  }

  /** Escolher o preset Nexus preenche o endereço e o mapeamento. Personalizado não mexe em nada. */
  function aoEscolherPreset(valor: PresetCrm) {
    setPreset(valor);
    if (valor === 'nexus-metrics') {
      setUrlMcp(URL_NEXUS_METRICS);
      setMapa(MAPA_NEXUS_METRICS);
    }
  }

  async function detectar() {
    const r = await resultadoSeguro(window.arthenaZap.integracoes.detectar('crm'));
    if (!r.ok) {
      avisar('erro', r.erro);
      return;
    }
    avisar(r.dados.encontrado ? 'sucesso' : 'info', r.dados.mensagem);
    if (!r.dados.encontrado) return;
    const novo = await resultadoSeguro(window.arthenaZap.crm.obterConfig());
    if (!novo.ok) {
      avisar('erro', novo.erro);
      return;
    }
    setConfig(novo.dados);
    setPreset(novo.dados.preset);
    setUrlMcp(novo.dados.urlMcp);
    setBearer('');
    await carregarProjetos();
  }

  async function salvar() {
    setTentou(true);
    if (mensagemParaSalvar(urlMcp, operacoesSemFerramenta(mapa)) !== null) {
      // Os dois problemas ficam dentro de Ajustes avançados: abre a seção para o usuário ver e corrigir.
      setAvancado(true);
      return;
    }
    if (bearer.trim() === '' && !config?.bearerSalvo) {
      avisar('erro', 'Falta o token de acesso do CRM.');
      setAvancado(true);
      return;
    }
    const r = await resultadoSeguro(
      window.arthenaZap.crm.salvarConfig({
        preset,
        urlMcp: urlMcp.trim(),
        bearer: bearer.trim() || undefined,
        projetoPorConta: Object.fromEntries(contas.map((conta) => [conta.id, projetos[conta.id]?.trim() || null])),
        mapa,
      }),
    );
    if (!r.ok) {
      avisar('erro', r.erro);
      return;
    }
    const teste = await resultadoSeguro(window.arthenaZap.integracoes.testar('crm'));
    if (teste.ok && !teste.dados.ok) {
      avisar('erro', teste.dados.mensagem);
    } else {
      avisar('sucesso', 'Configuração do CRM salva.');
    }
    aoSalvo();
  }

  function mudarFerramenta(operacao: OperacaoCrm, ferramenta: string) {
    setMapa((atual) => trocarOperacao(atual, operacao, { ...atual[operacao], ferramenta }));
  }

  function mudarArgumento(operacao: OperacaoCrm, campo: string, argumento: string) {
    setMapa((atual) =>
      trocarOperacao(atual, operacao, {
        ...atual[operacao],
        argumentos: { ...atual[operacao].argumentos, [campo]: argumento },
      }),
    );
  }

  if (erroCarga) {
    return (
      <EstadoErro mensagem={erroCarga} onTentar={() => void carregar()} testid="crm-erro-carga" testidTentar="crm-tentar-carga" />
    );
  }
  if (!config) {
    return <EsqueletoFormulario linhas={5} />;
  }

  if (telaMapa) {
    return (
      <MapeamentoCrm
        mapa={mapa}
        mostrarFaltas={tentou}
        onFerramenta={mudarFerramenta}
        onArgumento={mudarArgumento}
        onRestaurar={() => setMapa(MAPA_NEXUS_METRICS)}
        onVoltar={() => setTelaMapa(false)}
      />
    );
  }

  const erroUrl = tentou ? erroEndereco(urlMcp, true) : null;
  const faltas = operacoesSemFerramenta(mapa);
  const motivoSalvar = tentou ? mensagemParaSalvar(urlMcp, faltas) : null;
  const bloqueado = ocupado !== null;

  return (
    <div className="flex flex-col gap-4">
      <p className="text-[12.5px] leading-relaxed text-muted-foreground" data-testid="crm-estado-conexao">
        {conectando
          ? 'Conectando ao CRM pelo Claude Code deste computador...'
          : config.urlMcp !== '' && config.bearerSalvo
            ? projetosCrm !== null
              ? 'CRM conectado. Escolha o projeto de cada número e salve.'
              : 'CRM com endereço salvo, mas não consegui listar os projetos. Abra os ajustes avançados.'
            : 'Não encontrei o CRM no Claude Code deste computador. Abra os ajustes avançados e preencha o endereço e o token de acesso.'}
      </p>

      <div className="flex flex-col gap-3">
        <div className="flex flex-col gap-1">
          <h3 className="text-[13px] font-semibold">Projeto de cada conta</h3>
          <p className="text-[12px] leading-relaxed text-muted-foreground">
            Cada número do WhatsApp usa um projeto do CRM nas buscas, etiquetas e notas. Sem projeto, o número não usa o CRM.
          </p>
        </div>
        {contas.length === 0 ? (
          <p className="text-[12.5px] text-muted-foreground">Conecte um número para definir o projeto de cada conta.</p>
        ) : (
          contas.map((conta) =>
            projetosCrm !== null ? (
              <div key={conta.id} className="flex flex-col gap-1.5">
                <Label htmlFor={`campo-projeto-${conta.id}`}>{conta.nome}</Label>
                <Select
                  value={projetos[conta.id] === VALOR_SEM_CRM ? SEM_PROJETO : projetos[conta.id] || ''}
                  onValueChange={(valor) =>
                    setProjetos((atual) => ({ ...atual, [conta.id]: valor === SEM_PROJETO ? VALOR_SEM_CRM : valor }))
                  }
                >
                  <SelectTrigger id={`campo-projeto-${conta.id}`} data-testid={`campo-projeto-${conta.id}`}>
                    <SelectValue placeholder="Escolha o projeto" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={SEM_PROJETO}>Não usar o CRM neste número</SelectItem>
                    {projetosCrm.map((projeto) => (
                      <SelectItem key={projeto.id} value={projeto.id}>
                        {projeto.nome}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            ) : (
              <CampoTexto
                key={conta.id}
                id={`campo-projeto-${conta.id}`}
                data-testid={`campo-projeto-${conta.id}`}
                rotulo={`Projeto de ${conta.nome}`}
                valor={projetos[conta.id] ?? ''}
                onChange={(valor) => setProjetos((atual) => ({ ...atual, [conta.id]: valor }))}
              />
            ),
          )
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Button
          variante="primario"
          data-testid="salvar-crm"
          carregando={ocupado === 'salvar'}
          disabled={bloqueado}
          onClick={() => void executar('salvar', salvar)}
        >
          Salvar
        </Button>
        {motivoSalvar !== null ? (
          <p role="alert" data-testid="crm-motivo-salvar" className="w-full text-[12.5px] leading-relaxed text-destructive">
            {motivoSalvar}
          </p>
        ) : null}
      </div>
      <button
        type="button"
        data-testid="crm-ajustes-avancados"
        aria-expanded={avancado}
        onClick={() => setAvancado((v) => !v)}
        className="inline-flex items-center gap-1.5 self-start text-[12.5px] font-medium text-muted-foreground hover:text-foreground"
      >
        <ChevronDown className={cn('size-3.5 transition-transform', avancado && 'rotate-180')} aria-hidden="true" />
        Ajustes avançados
      </button>
      {avancado ? (
        <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-2">
        <p className="text-[12px] text-muted-foreground">Atalho opcional. Você pode preencher tudo à mão.</p>
        <Button
          variante="secundario"
          tamanho="pequeno"
          className="self-start"
          data-testid="detectar-crm"
          carregando={ocupado === 'detectar'}
          disabled={bloqueado}
          onClick={() => void executar('detectar', detectar)}
        >
          {ocupado === 'detectar' ? null : <ScanSearch className="size-3.5" aria-hidden="true" />}
          Detectar do Claude Code
        </Button>
      </div>

      <div className="flex flex-col gap-1.5">
        <Label htmlFor="campo-preset-crm">Servidor</Label>
        <Select value={preset} onValueChange={(valor) => aoEscolherPreset(valor as PresetCrm)}>
          <SelectTrigger id="campo-preset-crm" data-testid="campo-preset-crm">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="nexus-metrics">Nexus Metrics</SelectItem>
            <SelectItem value="personalizado">Personalizado</SelectItem>
          </SelectContent>
        </Select>
      </div>

      <CampoTexto
        id="campo-url-crm"
        data-testid="campo-url-crm"
        tipo="url"
        rotulo="Endereço do servidor MCP"
        placeholder="https://..."
        ajuda="Use https://. Só localhost aceita http://."
        valor={urlMcp}
        onChange={setUrlMcp}
        erro={erroUrl}
      />

      <CampoSegredo
        id="campo-bearer-crm"
        testid="campo-bearer-crm"
        rotulo="Token de acesso (Bearer)"
        valor={bearer}
        salvo={config.bearerSalvo}
        onChange={setBearer}
      />

      <div className="flex flex-col gap-2 border-t border-border pt-4">
        <Button
          variante="secundario"
          tamanho="pequeno"
          className="self-start"
          data-testid="crm-abrir-mapeamento"
          onClick={() => setTelaMapa(true)}
        >
          <Route className="size-3.5" aria-hidden="true" />
          Mapeamento de ferramentas
        </Button>
        <p className={cn('text-[12px] leading-relaxed', tentou && faltas > 0 ? 'text-destructive' : 'text-muted-foreground')}>
          {faltas === 0
            ? `Todas as ${OPERACOES_CRM.length} operações têm ferramenta.`
            : `${faltas} ${faltas === 1 ? 'operação sem ferramenta' : 'operações sem ferramenta'}. Preencha no mapeamento antes de salvar.`}
        </p>
      </div>

        </div>
      ) : null}
    </div>
  );
}
