import { useCallback, useEffect, useRef, useState } from 'react';
import { BadgeCheck, Clock, Download, ExternalLink, ListChecks, Lock, RefreshCw, Search, TriangleAlert, Users } from 'lucide-react';
import type { PessoaInsta, ProgressoSincronizacao, Resultado, ResumoSeguidores, TipoLista } from '../../nucleo/tipos';
import { formatarDataHora } from '../../../core/formatacao';
import { CarregandoLista, EstadoErro, EstadoVazio } from '../../../painel/componentes/Estados';
import { Badge } from '../../../painel/componentes/ui/badge';
import { Button } from '../../../painel/componentes/ui/button';
import { Input } from '../../../painel/componentes/ui/input';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../../../painel/componentes/ui/tabs';
import { avisar } from '../../../painel/lib/avisos';
import { cn } from '../../../painel/lib/utils';
import { MENSAGEM_SEM_PONTE, pontePronta, resultadoSeguro } from '../ponte';

/** Pessoas mostradas por vez. O resto entra com "Mostrar mais". */
const LIMITE_LISTA = 200;
/** Tempo sem digitar antes de buscar na lista. */
const ATRASO_BUSCA_MS = 250;
/** Texto quando a leitura para com erro e o processo principal não manda mensagem. */
const MENSAGEM_ERRO_LEITURA = 'A leitura parou por erro. Espere alguns minutos e tente de novo.';

const LISTAS: { tipo: TipoLista; rotulo: string; vazio: string }[] = [
  { tipo: 'nao-seguem-de-volta', rotulo: 'Não seguem de volta', vazio: 'Todo mundo que você segue segue você de volta.' },
  { tipo: 'eu-nao-sigo-de-volta', rotulo: 'Eu não sigo de volta', vazio: 'Você segue todo mundo que segue você.' },
  { tipo: 'mutuos', rotulo: 'Mútuos', vazio: 'Ainda não há contas que seguem você e que você também segue.' },
  { tipo: 'novos-seguidores', rotulo: 'Novos seguidores', vazio: 'Ninguém começou a seguir você desde a leitura anterior.' },
  { tipo: 'deixaram-de-seguir', rotulo: 'Deixaram de seguir', vazio: 'Ninguém deixou de seguir você desde a leitura anterior.' },
  { tipo: 'historico-deixaram', rotulo: 'Deixaram de seguir (histórico)', vazio: 'Ninguém deixou de seguir você nas leituras guardadas.' },
  { tipo: 'seguidores', rotulo: 'Seguidores', vazio: 'Nenhum seguidor lido nesta conta.' },
  { tipo: 'seguindo', rotulo: 'Seguindo', vazio: 'Esta conta não segue ninguém na última leitura.' },
];

/** Listas que comparam as duas leituras. Sem a situação vinda do serviço, ficam indisponíveis numa leitura incompleta. */
const COMPARACOES: readonly TipoLista[] = [
  'nao-seguem-de-volta',
  'eu-nao-sigo-de-volta',
  'mutuos',
  'novos-seguidores',
  'deixaram-de-seguir',
];
const TEXTO_INDISPONIVEL = 'Precisa da leitura completa da outra lista.';
const TEXTO_PARCIAL = 'Parcial: a leitura não terminou, pode faltar gente.';

/** A lista não dá para montar nesta leitura (precisa da outra lista lida até o fim). */
function listaIndisponivel(tipo: TipoLista, resumo: ResumoSeguidores): boolean {
  if (resumo.indisponiveis !== undefined) return resumo.indisponiveis.includes(tipo);
  const incompleta = !resumo.completoSeguidores || !resumo.completoSeguindo;
  return incompleta && COMPARACOES.includes(tipo);
}

/** A lista saiu da leitura incompleta: mostra quem já foi lido, mas pode faltar gente. */
function listaParcial(tipo: TipoLista, resumo: ResumoSeguidores): boolean {
  return resumo.parciais?.includes(tipo) ?? false;
}

/** Listas de quem segue você: a linha da pessoa mostra desde quando segue. */
const LISTAS_DE_SEGUIDORES: readonly TipoLista[] = ['seguidores', 'novos-seguidores', 'mutuos', 'eu-nao-sigo-de-volta'];

const formatadorNumero = new Intl.NumberFormat('pt-BR');

function numero(valor: number): string {
  return formatadorNumero.format(valor);
}

function ehTipoLista(valor: string): valor is TipoLista {
  return LISTAS.some((lista) => lista.tipo === valor);
}

/** Novos e deixaram de seguir só existem a partir da segunda leitura. */
function precisaDeDuasLeituras(tipo: TipoLista, resumo: ResumoSeguidores): boolean {
  return (tipo === 'novos-seguidores' || tipo === 'deixaram-de-seguir') && !resumo.anteriorEm;
}

/**
 * Há leitura anterior, mas ela não serve de base (incompleta ou vazia): falta uma leitura completa. O histórico pede
 * pelo menos uma leitura completa.
 */
function faltaLeituraCompleta(tipo: TipoLista, resumo: ResumoSeguidores): boolean {
  if (tipo === 'historico-deixaram') return !(resumo.completoSeguidores && resumo.completoSeguindo) && resumo.anteriorEm === null;
  return (tipo === 'novos-seguidores' || tipo === 'deixaram-de-seguir') && !!resumo.anteriorEm && !resumo.comparacaoDisponivel;
}

/** Data da linha: desde quando segue você (listas de quem segue você) ou quando deixou de seguir (histórico). Nula sem data. */
function textoDaData(tipo: TipoLista, pessoa: PessoaInsta): string | null {
  if (tipo === 'historico-deixaram') {
    const quando = pessoa.saiuEm ? formatarDataHora(pessoa.saiuEm) : '';
    return quando === '' ? null : `Deixou de seguir em ${quando}`;
  }
  if (!LISTAS_DE_SEGUIDORES.includes(tipo)) return null;
  const desde = pessoa.desde ? formatarDataHora(pessoa.desde) : '';
  return desde === '' ? null : `Seguindo você desde ${desde}`;
}

function textoDaContagem(pessoas: PessoaInsta[] | null, limite: number, buscando: boolean): string {
  if (pessoas === null || pessoas.length === 0) return '';
  if (pessoas.length > limite) return `Mostrando ${numero(limite)} de ${numero(pessoas.length)}`;
  const palavra = pessoas.length === 1 ? 'pessoa' : 'pessoas';
  const achada = buscando ? (pessoas.length === 1 ? ' encontrada' : ' encontradas') : '';
  return `${numero(pessoas.length)} ${palavra}${achada}`;
}

function rotuloEtapa(progresso: ProgressoSincronizacao | null): string {
  if (progresso === null) return 'Iniciando a leitura';
  return progresso.etapa === 'seguindo' ? 'Lendo quem você segue' : 'Lendo seguidores';
}

/** Lidos até agora, com o total quando o Instagram informou. */
function textoDoProgresso(progresso: ProgressoSincronizacao | null): string {
  if (progresso === null) return '';
  if (progresso.total !== null && progresso.total > 0) {
    return `${numero(progresso.carregados)} de ${numero(progresso.total)}`;
  }
  return `${numero(progresso.carregados)} lidos`;
}

/** Porcentagem quando o total é conhecido. Nulo deixa a barra sem medida. */
function porcentagemDoProgresso(progresso: ProgressoSincronizacao | null): number | null {
  if (progresso === null || progresso.total === null || progresso.total <= 0) return null;
  return Math.min(100, Math.round((progresso.carregados / progresso.total) * 100));
}

const FORMATO_HORA_BRASILIA = new Intl.DateTimeFormat('pt-BR', {
  timeZone: 'America/Sao_Paulo',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

/** Hora de Brasília (HH:mm) de um instante ISO. Vazio quando a data não é válida. */
function horaDeBrasilia(iso: string): string {
  const data = new Date(iso);
  return Number.isNaN(data.getTime()) ? '' : FORMATO_HORA_BRASILIA.format(data);
}

/** Hora (Brasília) até quando a espera do Instagram ainda vale, ou nulo quando não há espera ou ela já passou. */
function horaDaEsperaVigente(resumo: ResumoSeguidores | null): string | null {
  if (resumo === null || resumo.esperaAte === null) return null;
  if (!(Date.parse(resumo.esperaAte) > Date.now())) return null;
  const hora = horaDeBrasilia(resumo.esperaAte);
  return hora === '' ? null : hora;
}

/** O que ainda falta ler, em palavras para a tela. Nulo quando as duas listas foram lidas até o fim. */
function textoDoQueFalta(resumo: ResumoSeguidores): string | null {
  const falta: string[] = [];
  if (!resumo.completoSeguidores) falta.push('seguidores');
  if (!resumo.completoSeguindo) falta.push('seguindo');
  return falta.length === 0 ? null : `Falta ler: ${falta.join(' e ')}.`;
}

/** A lista de seguidores ou de seguindo que a leitura não chegou a terminar (ou nem começou). */
function listaNaoLidaAteOFim(tipo: TipoLista, resumo: ResumoSeguidores): boolean {
  return (tipo === 'seguidores' && !resumo.completoSeguidores) || (tipo === 'seguindo' && !resumo.completoSeguindo);
}

/** Chama um canal da ponte e sempre devolve um Resultado. Sem a ponte, ou com exceção, o erro sai em português. */
async function pedir<T>(chamada: () => Promise<Resultado<T>>): Promise<Resultado<T>> {
  if (!pontePronta()) return { ok: false, erro: MENSAGEM_SEM_PONTE };
  try {
    return await resultadoSeguro(chamada());
  } catch {
    return { ok: false, erro: MENSAGEM_SEM_PONTE };
  }
}

function lerResumo(contaId: string): Promise<Resultado<ResumoSeguidores>> {
  return pedir(() => window.arthenaInsta.seguidores.resumo(contaId));
}

/** Aviso do fim de uma leitura. resumoNovo é o resumo relido, ou nulo se a releitura falhou. */
function anunciarFim(progresso: ProgressoSincronizacao, resumoNovo: ResumoSeguidores | null): void {
  if (progresso.etapa === 'cancelado') {
    avisar('info', progresso.mensagem ?? 'Leitura cancelada. O que já foi lido ficou guardado.');
    return;
  }
  if (progresso.etapa === 'erro') {
    avisar('erro', progresso.mensagem ?? MENSAGEM_ERRO_LEITURA);
    return;
  }
  if (resumoNovo === null) {
    avisar('info', 'A leitura terminou, mas não consegui atualizar a tela. Tente de novo.');
    return;
  }
  if (!(resumoNovo.completoSeguidores && resumoNovo.completoSeguindo)) {
    avisar('info', 'A leitura terminou, mas não ficou completa. Veja o aviso na tela.');
    return;
  }
  avisar('sucesso', 'Leitura concluída. As listas estão atualizadas.');
}

/** Foto da pessoa. Sem foto, ou se a foto não carregar, mostra a inicial. */
function FotoPessoa({ pessoa }: { pessoa: PessoaInsta }) {
  const [falhou, setFalhou] = useState(false);
  const foto = pessoa.foto ?? '';
  if (foto === '' || falhou) {
    const inicial = Array.from(pessoa.usuario)[0]?.toUpperCase() ?? '?';
    return (
      <span
        aria-hidden="true"
        className="flex size-10 shrink-0 items-center justify-center rounded-full bg-secondary text-[14px] font-semibold text-muted-foreground ring-1 ring-inset ring-border"
      >
        {inicial}
      </span>
    );
  }
  return (
    <img
      src={foto}
      alt=""
      referrerPolicy="no-referrer"
      loading="lazy"
      decoding="async"
      onError={() => setFalhou(true)}
      className="size-10 shrink-0 rounded-full bg-secondary object-cover ring-1 ring-inset ring-border"
    />
  );
}

interface PropsLinhaPessoa {
  pessoa: PessoaInsta;
  /** Data da linha (desde ou saída), ou nula quando a lista não tem data. */
  data: string | null;
  abrindo: boolean;
  bloqueada: boolean;
  onAbrirPerfil: (usuario: string) => void;
}

/** Uma pessoa da lista. O único botão abre o perfil na conta; o usuário age no Instagram à mão. */
function LinhaPessoa({ pessoa, data, abrindo, bloqueada, onAbrirPerfil }: PropsLinhaPessoa) {
  const nome = (pessoa.nome ?? '').trim();
  return (
    <li className="flex items-center gap-3 px-3 py-2.5 transition-colors hover:bg-accent/40" data-testid="seguidores-linha">
      <FotoPessoa key={pessoa.foto ?? ''} pessoa={pessoa} />
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <strong className="truncate text-[13.5px] font-semibold">@{pessoa.usuario}</strong>
        {nome !== '' || pessoa.privado === true || pessoa.verificado ? (
          <div className="flex min-w-0 items-center gap-1.5">
            {nome !== '' ? <span className="min-w-0 truncate text-[12px] text-muted-foreground">{nome}</span> : null}
            {pessoa.privado === true ? (
              <Badge variante="neutro">
                <Lock aria-hidden="true" />
                Privado
              </Badge>
            ) : null}
            {pessoa.verificado ? (
              <Badge variante="acento">
                <BadgeCheck aria-hidden="true" />
                Verificado
              </Badge>
            ) : null}
          </div>
        ) : null}
        {data !== null ? (
          <span className="text-[12px] text-muted-foreground" data-testid="seguidores-data">
            {data}
          </span>
        ) : null}
      </div>
      <Button
        variante="secundario"
        tamanho="padrao"
        carregando={abrindo}
        disabled={bloqueada}
        onClick={() => onAbrirPerfil(pessoa.usuario)}
        aria-label={`Abrir perfil de @${pessoa.usuario}`}
        data-testid="seguidores-abrir-perfil"
      >
        <ExternalLink aria-hidden="true" />
        Abrir perfil
      </Button>
    </li>
  );
}

interface PropsListaDePessoas {
  tipo: TipoLista;
  resumo: ResumoSeguidores;
  pessoas: PessoaInsta[] | null;
  carregando: boolean;
  erro: string | null;
  buscando: boolean;
  limite: number;
  abrindoPerfil: string | null;
  onAbrirPerfil: (usuario: string) => void;
  onTentarDeNovo: () => void;
  onMostrarMais: () => void;
}

function ListaDePessoas({
  tipo,
  resumo,
  pessoas,
  carregando,
  erro,
  buscando,
  limite,
  abrindoPerfil,
  onAbrirPerfil,
  onTentarDeNovo,
  onMostrarMais,
}: PropsListaDePessoas) {
  if (erro !== null) {
    return (
      <EstadoErro mensagem={erro} onTentar={onTentarDeNovo} testid="seguidores-erro-lista" testidTentar="seguidores-tentar-lista" />
    );
  }
  if (pessoas === null || (carregando && pessoas.length === 0)) {
    return <CarregandoLista linhas={3} />;
  }
  if (pessoas.length === 0) {
    if (precisaDeDuasLeituras(tipo, resumo)) {
      return (
        <EstadoVazio
          className="px-2 py-6"
          icone={Clock}
          titulo="Precisa de duas leituras para comparar."
          texto="Faça outra leitura mais tarde."
        />
      );
    }
    if (faltaLeituraCompleta(tipo, resumo)) {
      return <EstadoVazio className="px-2 py-6" icone={TriangleAlert} titulo="Falta uma leitura completa para comparar." />;
    }
    // Lista que a leitura não terminou (ou nem começou): não é "ninguém", então a tela diz isso.
    if (listaNaoLidaAteOFim(tipo, resumo)) {
      return (
        <EstadoVazio
          className="px-2 py-6"
          icone={TriangleAlert}
          titulo="Esta lista ainda não foi lida até o fim."
          texto="A leitura parou antes de terminar esta lista. Leia de novo quando a espera passar, ou depois."
        />
      );
    }
    if (buscando) {
      return <EstadoVazio className="px-2 py-6" icone={Search} titulo="Nenhuma pessoa encontrada para essa busca." />;
    }
    const vazio = LISTAS.find((lista) => lista.tipo === tipo)?.vazio;
    return <EstadoVazio className="px-2 py-6" icone={Users} titulo="Ninguém aqui." texto={vazio} />;
  }

  const visiveis = pessoas.slice(0, limite);
  const bloqueada = abrindoPerfil !== null;
  return (
    <div className="flex flex-col gap-3">
      <ul
        aria-busy={carregando || undefined}
        className={cn(
          'divide-y divide-border overflow-hidden rounded-[var(--radius-xl)] border border-border bg-card transition-opacity',
          carregando && 'opacity-60',
        )}
      >
        {visiveis.map((pessoa) => (
          <LinhaPessoa
            key={pessoa.id}
            pessoa={pessoa}
            data={textoDaData(tipo, pessoa)}
            abrindo={abrindoPerfil === pessoa.usuario}
            bloqueada={bloqueada}
            onAbrirPerfil={onAbrirPerfil}
          />
        ))}
      </ul>
      {pessoas.length > visiveis.length ? (
        <Button variante="secundario" className="self-center" onClick={onMostrarMais} data-testid="seguidores-mais">
          Mostrar mais
        </Button>
      ) : null}
    </div>
  );
}

interface PropsAvisoLeitura {
  resumo: ResumoSeguidores;
  motivoParada: string | null;
  /** Hora de Brasília até quando a espera do Instagram vale, ou nulo. */
  horaDaEspera: string | null;
}

/**
 * Aviso de leitura que não terminou: o que falta e por que parou (o motivo da última leitura ou a espera do Instagram,
 * com a hora). Fica na tela mesmo sem lista guardada: é o que explica a tela sem lista.
 */
function AvisoLeitura({ resumo, motivoParada, horaDaEspera }: PropsAvisoLeitura) {
  const falta = textoDoQueFalta(resumo);
  let titulo: string | null = null;
  if (!resumo.temDados) titulo = 'Nenhuma lista guardada: a leitura não terminou.';
  else if (falta !== null) titulo = 'A última leitura não terminou.';
  return (
    <div
      role="status"
      className="flex items-start gap-2.5 rounded-[var(--radius)] border border-warning/40 bg-warning/10 px-3 py-2.5 text-[12.5px] leading-snug"
      data-testid="seguidores-incompleta"
    >
      <TriangleAlert className="mt-px size-4 shrink-0 text-warning" aria-hidden="true" />
      <div className="flex min-w-0 flex-col gap-1">
        {titulo !== null ? <span>{falta !== null ? `${titulo} ${falta}` : titulo}</span> : null}
        {motivoParada !== null ? <span>{motivoParada}</span> : null}
        {motivoParada === null && horaDaEspera !== null ? (
          <span>
            Espera do Instagram: a leitura só volta a rodar depois das {horaDaEspera}. Toque em Ler seguidores depois dessa
            hora.
          </span>
        ) : null}
      </div>
    </div>
  );
}

interface PropsBlocoProgresso {
  progresso: ProgressoSincronizacao | null;
  cancelando: boolean;
  onCancelar: () => void;
}

function BlocoProgresso({ progresso, cancelando, onCancelar }: PropsBlocoProgresso) {
  const rotulo = rotuloEtapa(progresso);
  const porcentagem = porcentagemDoProgresso(progresso);
  return (
    <div
      className="flex flex-col gap-2.5 rounded-[var(--radius-xl)] border border-border bg-card p-4"
      data-testid="seguidores-progresso"
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-[13px] font-medium">{rotulo}</span>
        <span className="text-[12px] tabular-nums text-muted-foreground">{textoDoProgresso(progresso)}</span>
      </div>
      <div
        role="progressbar"
        aria-label={rotulo}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={porcentagem ?? undefined}
        className="h-1.5 w-full overflow-hidden rounded-full bg-secondary"
      >
        <div
          className={cn(
            'h-full rounded-full bg-primary transition-[width] duration-300 ease-out motion-reduce:transition-none',
            porcentagem === null && 'w-1/3 motion-safe:animate-pulse',
          )}
          style={porcentagem === null ? undefined : { width: `${porcentagem}%` }}
        />
      </div>
      <p className="text-[12px] leading-snug text-muted-foreground">
        Pode levar alguns minutos. Primeiro os seguidores, depois quem você segue. Mútuos, Não seguem de volta e Eu não
        sigo de volta aparecem ao fim. Se cancelar, o que já foi lido fica guardado.
      </p>
      <div className="flex justify-end">
        <Button
          variante="secundario"
          tamanho="pequeno"
          carregando={cancelando}
          disabled={cancelando}
          onClick={onCancelar}
          data-testid="seguidores-cancelar"
        >
          {cancelando ? 'Cancelando…' : 'Cancelar'}
        </Button>
      </div>
    </div>
  );
}

/**
 * Extrair a lista de seguidores ou de seguindo que está aberta na página, de qualquer perfil, para um CSV.
 * Só lê o que o próprio Instagram mostra no diálogo, rolando devagar. Nunca segue nem deixa de seguir.
 */
function BlocoExtracao({ contaId, bloqueado }: { contaId: string; bloqueado: boolean }) {
  const [extraindo, setExtraindo] = useState(false);
  const [progresso, setProgresso] = useState<ProgressoSincronizacao | null>(null);
  const [cancelando, setCancelando] = useState(false);

  useEffect(() => {
    if (!pontePronta()) return undefined;
    return window.arthenaInsta.eventos.aoProgresso((recebido) => {
      if (recebido.contaId !== contaId || recebido.extracao !== true) return;
      if (recebido.etapa === 'seguidores' || recebido.etapa === 'seguindo') setProgresso(recebido);
    });
  }, [contaId]);

  async function extrair(): Promise<void> {
    if (extraindo) return;
    setExtraindo(true);
    setCancelando(false);
    setProgresso(null);
    const resultado = await pedir(() => window.arthenaInsta.seguidores.extrairListaAberta(contaId));
    setExtraindo(false);
    setProgresso(null);
    setCancelando(false);
    if (!resultado.ok) {
      avisar('erro', resultado.erro);
      return;
    }
    const { quantidade, usuario, lista, completo, motivo } = resultado.dados;
    const nomeLista = lista === 'seguidores' ? 'seguidores' : 'quem segue';
    const texto = `${numero(quantidade)} ${quantidade === 1 ? 'pessoa' : 'pessoas'} de @${usuario} (${nomeLista}) salvas em CSV.`;
    if (completo) avisar('sucesso', texto);
    else avisar('info', `${texto} A lista não foi até o fim${motivo ? `: ${motivo}` : '.'}`);
  }

  async function cancelar(): Promise<void> {
    setCancelando(true);
    const resultado = await pedir(() => window.arthenaInsta.seguidores.cancelar(contaId));
    if (!resultado.ok) {
      setCancelando(false);
      avisar('erro', resultado.erro);
    }
  }

  return (
    <div className="flex flex-col gap-2 rounded-[var(--radius-xl)] border border-border bg-card p-3" data-testid="seguidores-extracao">
      <div className="flex items-start gap-2.5">
        <ListChecks className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
        <div className="flex min-w-0 flex-col gap-0.5">
          <span className="text-[13px] font-medium">Extrair lista de qualquer perfil</span>
          <span className="text-[12px] leading-snug text-muted-foreground">
            Na página, abra um perfil e clique em "seguidores" ou "seguindo". Depois toque em Extrair: o app rola a lista
            devagar e salva um CSV.
          </span>
        </div>
      </div>
      {extraindo ? (
        <div className="flex items-center justify-between gap-2">
          <span className="text-[12px] tabular-nums text-muted-foreground" data-testid="seguidores-extracao-progresso">
            {progresso === null ? 'Começando…' : `Lendo: ${textoDoProgresso(progresso)}`}
          </span>
          <Button variante="secundario" tamanho="pequeno" carregando={cancelando} disabled={cancelando} onClick={() => void cancelar()}>
            {cancelando ? 'Parando…' : 'Parar e salvar'}
          </Button>
        </div>
      ) : (
        <Button
          variante="secundario"
          tamanho="pequeno"
          className="self-start"
          disabled={bloqueado}
          title={bloqueado ? 'Espere a leitura da conta terminar.' : undefined}
          onClick={() => void extrair()}
          data-testid="seguidores-extrair"
        >
          <Download className="size-3.5" aria-hidden="true" />
          Extrair lista aberta
        </Button>
      )}
    </div>
  );
}

/** Tela de uma conta. Fica montada com key=contaId: trocar de conta zera tudo e não mistura dados. */
function PainelSeguidores({ contaId }: { contaId: string }) {
  const [resumo, setResumo] = useState<ResumoSeguidores | null>(null);
  const [carregandoResumo, setCarregandoResumo] = useState(true);
  const [erroResumo, setErroResumo] = useState<string | null>(null);
  const [tentativaResumo, setTentativaResumo] = useState(0);

  const [lista, setLista] = useState<TipoLista>('nao-seguem-de-volta');
  const [busca, setBusca] = useState('');
  const [buscaAtiva, setBuscaAtiva] = useState('');
  const [limite, setLimite] = useState(LIMITE_LISTA);
  const [pessoas, setPessoas] = useState<PessoaInsta[] | null>(null);
  const [carregandoLista, setCarregandoLista] = useState(false);
  const [erroLista, setErroLista] = useState<string | null>(null);
  const [tentativaLista, setTentativaLista] = useState(0);

  const [sincronizando, setSincronizando] = useState(false);
  const [progresso, setProgresso] = useState<ProgressoSincronizacao | null>(null);
  const [cancelando, setCancelando] = useState(false);
  /** Erro da última tentativa de leitura, com a mensagem pronta do processo principal. */
  const [erroLeitura, setErroLeitura] = useState<string | null>(null);
  /** Motivo de a última leitura ter parado antes do fim (ex.: pedido de espera do Instagram). */
  const [motivoParada, setMotivoParada] = useState<string | null>(null);
  /** Leitura iniciada nesta tela. Vira nulo quando o fim chega, pelo evento ou pela resposta. */
  const leituraRef = useRef<object | null>(null);

  const [exportando, setExportando] = useState(false);
  const [abrindoPerfil, setAbrindoPerfil] = useState<string | null>(null);

  const aplicarResumo = useCallback((resultado: Resultado<ResumoSeguidores>) => {
    if (resultado.ok) {
      setResumo(resultado.dados);
      setErroResumo(null);
    } else {
      setErroResumo(resultado.erro);
    }
  }, []);

  // Lê o resumo ao abrir a conta e a cada "Tentar de novo".
  useEffect(() => {
    let ativo = true;
    setCarregandoResumo(true);
    setErroResumo(null);
    void lerResumo(contaId).then((resultado) => {
      if (!ativo) return;
      setCarregandoResumo(false);
      aplicarResumo(resultado);
      // A tela reabriu no meio de uma leitura (troca de aba): volta a mostrar o progresso dela.
      if (resultado.ok && resultado.dados.emAndamento === true) {
        leituraRef.current = leituraRef.current ?? {};
        setSincronizando(true);
        setProgresso(resultado.dados.progresso ?? null);
      }
    });
    return () => {
      ativo = false;
    };
  }, [contaId, tentativaResumo, aplicarResumo]);

  // Andamento da leitura, só desta conta. Desassina ao sair da tela.
  useEffect(() => {
    if (!pontePronta()) return undefined;
    return window.arthenaInsta.eventos.aoProgresso((recebido) => {
      // Andamento de "Extrair lista aberta" é do bloco de extração, não da leitura da conta.
      if (recebido.contaId !== contaId || recebido.extracao === true) return;
      if (recebido.etapa === 'seguidores' || recebido.etapa === 'seguindo') {
        setSincronizando(true);
        setProgresso(recebido);
        // A leitura está andando: um erro antigo (ex.: "já existe uma leitura") não vale mais.
        setErroLeitura(null);
        return;
      }
      leituraRef.current = null;
      setSincronizando(false);
      setProgresso(null);
      setCancelando(false);
      // Erro e motivo de parada vêm na mensagem do próprio evento. Leitura que acabou limpa os dois.
      setErroLeitura(recebido.etapa === 'erro' ? (recebido.mensagem ?? MENSAGEM_ERRO_LEITURA) : null);
      setMotivoParada(recebido.etapa === 'fim' ? (recebido.mensagem ?? null) : null);
      void lerResumo(contaId).then((resultado) => {
        aplicarResumo(resultado);
        anunciarFim(recebido, resultado.ok ? resultado.dados : null);
      });
    });
  }, [contaId, aplicarResumo]);

  // A busca só vai para a lista depois de 250 ms sem digitar.
  useEffect(() => {
    const relogio = window.setTimeout(() => {
      setBuscaAtiva(busca.trim());
      setLimite(LIMITE_LISTA);
    }, ATRASO_BUSCA_MS);
    return () => window.clearTimeout(relogio);
  }, [busca]);

  // Relê a lista quando muda a lista ou a busca, quando o resumo muda (depois de uma leitura) ou ao tentar de novo.
  useEffect(() => {
    if (resumo === null || !resumo.temDados) return undefined;
    let ativo = true;
    setCarregandoLista(true);
    setErroLista(null);
    void pedir(() => window.arthenaInsta.seguidores.listar(contaId, lista, buscaAtiva)).then((resultado) => {
      if (!ativo) return;
      setCarregandoLista(false);
      if (resultado.ok) setPessoas(resultado.dados);
      else setErroLista(resultado.erro);
    });
    return () => {
      ativo = false;
    };
  }, [contaId, lista, buscaAtiva, resumo, tentativaLista]);

  function escolherLista(tipo: TipoLista): void {
    if (tipo === lista) return;
    setLista(tipo);
    setPessoas(null);
    setLimite(LIMITE_LISTA);
  }

  async function iniciarLeitura(): Promise<void> {
    if (leituraRef.current !== null) return;
    const minha: object = {};
    leituraRef.current = minha;
    setSincronizando(true);
    setProgresso(null);
    setCancelando(false);
    setErroLeitura(null);
    setMotivoParada(null);
    const resultado = await pedir(() => window.arthenaInsta.seguidores.sincronizar(contaId));
    // A resposta chega cedo e a leitura segue em segundo plano: só o evento de fim, cancelamento ou erro a encerra na tela.
    if (resultado.ok) return;
    // Não chegou a começar. Se o evento de erro já cuidou da tela, não repete.
    if (leituraRef.current !== minha) return;
    leituraRef.current = null;
    setSincronizando(false);
    setProgresso(null);
    setCancelando(false);
    // Fica na tela até a próxima leitura. Na espera, o aviso da leitura já traz a hora: a caixa de erro não repete.
    setErroLeitura(resultado.codigo === 'IG_ESPERA' ? null : resultado.erro);
    avisar('erro', resultado.erro);
    aplicarResumo(await lerResumo(contaId));
  }

  async function cancelarLeitura(): Promise<void> {
    if (cancelando) return;
    setCancelando(true);
    const resultado = await pedir(() => window.arthenaInsta.seguidores.cancelar(contaId));
    if (!resultado.ok) {
      setCancelando(false);
      avisar('erro', resultado.erro);
    }
  }

  async function exportarLista(): Promise<void> {
    if (exportando) return;
    setExportando(true);
    const resultado = await pedir(() => window.arthenaInsta.seguidores.exportarCsv(contaId, lista, buscaAtiva));
    setExportando(false);
    if (resultado.ok) avisar('sucesso', `CSV salvo em ${resultado.dados}`);
    else avisar('erro', resultado.erro);
  }

  async function abrirPerfil(usuario: string): Promise<void> {
    if (abrindoPerfil !== null) return;
    setAbrindoPerfil(usuario);
    const resultado = await pedir(() => window.arthenaInsta.seguidores.abrirPerfil(contaId, usuario));
    setAbrindoPerfil(null);
    if (resultado.ok) avisar('info', `Perfil de @${usuario} aberto na conta.`);
    else avisar('erro', resultado.erro);
  }

  const temDados = resumo !== null && resumo.temDados;
  const incompleta = resumo !== null && resumo.temDados && (!resumo.completoSeguidores || !resumo.completoSeguindo);
  const horaDaEspera = horaDaEsperaVigente(resumo);
  const comparacaoIndisponivel = resumo !== null && resumo.temDados && listaIndisponivel(lista, resumo);
  const parcial = resumo !== null && resumo.temDados && listaParcial(lista, resumo);
  const incompletaMaisNova = resumo?.ultimaIncompletaEm ? formatarDataHora(resumo.ultimaIncompletaEm) : '';
  const buscando = buscaAtiva !== '';
  const podeExportar =
    !comparacaoIndisponivel && pessoas !== null && pessoas.length > 0 && !carregandoLista && erroLista === null && !exportando;
  const ultimaLeitura = resumo !== null && resumo.temDados && resumo.ultimaEm ? formatarDataHora(resumo.ultimaEm) : '';
  const leituraAnterior = resumo !== null && resumo.anteriorEm ? formatarDataHora(resumo.anteriorEm) : '';

  return (
    <section className="flex min-w-0 flex-col gap-3" data-testid="painel-seguidores">
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 flex-col gap-0.5">
          <h2 className="text-[14px] font-semibold tracking-[-0.01em]">Seguidores</h2>
          {ultimaLeitura !== '' ? (
            <p className="text-[12px] leading-snug text-muted-foreground" data-testid="seguidores-ultima-leitura">
              Última leitura: {ultimaLeitura}
              {leituraAnterior !== '' ? ` · Anterior: ${leituraAnterior}` : ''}
            </p>
          ) : null}
        </div>
        {temDados ? (
          <Button
            variante="secundario"
            tamanho="pequeno"
            carregando={sincronizando}
            disabled={sincronizando}
            onClick={() => void iniciarLeitura()}
            data-testid="seguidores-sincronizar"
          >
            {sincronizando ? null : <RefreshCw className="size-3.5" aria-hidden="true" />}
            {sincronizando ? 'Lendo...' : 'Atualizar'}
          </Button>
        ) : null}
      </div>

      <BlocoExtracao contaId={contaId} bloqueado={sincronizando} />

      {erroResumo !== null ? (
        <EstadoErro
          mensagem={erroResumo}
          onTentar={() => setTentativaResumo((numeroTentativa) => numeroTentativa + 1)}
          testid="seguidores-erro"
          testidTentar="seguidores-tentar-resumo"
        />
      ) : null}
      {erroLeitura !== null ? <EstadoErro mensagem={erroLeitura} testid="seguidores-erro-leitura" /> : null}
      {carregandoResumo && resumo === null && erroResumo === null ? <CarregandoLista linhas={2} /> : null}

      {resumo !== null && (incompleta || motivoParada !== null || horaDaEspera !== null) ? (
        <AvisoLeitura resumo={resumo} motivoParada={motivoParada} horaDaEspera={horaDaEspera} />
      ) : null}

      {incompletaMaisNova !== '' && !sincronizando ? (
        <p
          role="status"
          className="rounded-[var(--radius)] border border-border bg-secondary/50 px-3 py-2 text-[12.5px] leading-snug"
          data-testid="seguidores-usando-completa"
        >
          A leitura de {incompletaMaisNova} parou antes do fim. As listas abaixo são da última leitura completa ({ultimaLeitura}).
        </p>
      ) : null}

      {sincronizando ? (
        <BlocoProgresso progresso={progresso} cancelando={cancelando} onCancelar={() => void cancelarLeitura()} />
      ) : null}

      {resumo !== null && !temDados && erroResumo === null ? (
        <EstadoVazio
          className="px-2 py-6"
          icone={Users}
          titulo={sincronizando ? 'Lendo os seguidores desta conta.' : 'Ainda não li os seguidores desta conta.'}
          texto="A leitura é lenta de propósito (alguns minutos) para não incomodar o Instagram. O app só lê; nunca segue nem deixa de seguir ninguém."
          acao={
            <Button
              variante="primario"
              carregando={sincronizando}
              disabled={sincronizando}
              onClick={() => void iniciarLeitura()}
              data-testid="seguidores-sincronizar"
            >
              {sincronizando ? 'Lendo...' : 'Ler seguidores agora'}
            </Button>
          }
        />
      ) : null}

      {resumo !== null && temDados ? (
        <Tabs
          value={lista}
          onValueChange={(valor) => {
            if (ehTipoLista(valor)) escolherLista(valor);
          }}
          className="gap-3"
        >
          <TabsList
            aria-label="Listas de pessoas"
            className="w-full justify-start overflow-x-auto p-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
          >
            {LISTAS.map(({ tipo, rotulo }) => (
              <TabsTrigger
                key={tipo}
                value={tipo}
                data-testid={`seguidores-lista-${tipo}`}
                title={
                  listaIndisponivel(tipo, resumo) ? TEXTO_INDISPONIVEL : listaParcial(tipo, resumo) ? TEXTO_PARCIAL : undefined
                }
                className="shrink-0 gap-1.5 data-[state=active]:bg-primary data-[state=active]:text-primary-foreground data-[state=active]:shadow-[0_10px_22px_-12px_var(--brilho)]"
              >
                {rotulo}
                <span className="text-[11px] tabular-nums opacity-80">
                  {listaIndisponivel(tipo, resumo)
                    ? '—'
                    : `${numero(resumo.totais[tipo] ?? 0)}${listaParcial(tipo, resumo) ? '+' : ''}`}
                </span>
              </TabsTrigger>
            ))}
          </TabsList>

          <TabsContent value={lista} className="flex min-w-0 flex-col gap-3 outline-none">
            <div className="relative">
              <Search
                className="pointer-events-none absolute top-1/2 left-3 size-3.5 -translate-y-1/2 text-muted-foreground"
                aria-hidden="true"
              />
              <Input
                type="search"
                aria-label="Buscar na lista"
                placeholder="Buscar por @usuario ou nome"
                className="pl-8"
                value={busca}
                onChange={(evento) => setBusca(evento.target.value)}
                data-testid="seguidores-busca"
              />
            </div>

            <div className="flex items-center justify-between gap-2">
              <span className="text-[12px] tabular-nums text-muted-foreground">
                {textoDaContagem(comparacaoIndisponivel ? null : pessoas, limite, buscando)}
              </span>
              <Button
                variante="secundario"
                tamanho="pequeno"
                carregando={exportando}
                disabled={!podeExportar}
                onClick={() => void exportarLista()}
                data-testid="seguidores-exportar"
              >
                <Download className="size-3.5" aria-hidden="true" />
                Exportar CSV
              </Button>
            </div>

            {parcial && !comparacaoIndisponivel ? (
              <p className="text-[12px] leading-snug text-muted-foreground" data-testid="seguidores-parcial">
                {TEXTO_PARCIAL} Leia de novo para completar.
              </p>
            ) : null}

            {comparacaoIndisponivel ? (
              <EstadoVazio
                className="px-2 py-6"
                icone={TriangleAlert}
                titulo="Lista indisponível nesta leitura."
                texto={
                  lista === 'nao-seguem-de-volta'
                    ? 'Para saber quem não segue você de volta, a lista de seguidores precisa ser lida até o fim.'
                    : lista === 'eu-nao-sigo-de-volta'
                      ? 'Para saber quem você não segue de volta, a lista de quem você segue precisa ser lida até o fim.'
                      : 'As comparações voltam numa leitura completa.'
                }
              />
            ) : (
              <ListaDePessoas
                tipo={lista}
                resumo={resumo}
                pessoas={pessoas}
                carregando={carregandoLista}
                erro={erroLista}
                buscando={buscando}
                limite={limite}
                abrindoPerfil={abrindoPerfil}
                onAbrirPerfil={(usuario) => void abrirPerfil(usuario)}
                onTentarDeNovo={() => setTentativaLista((numeroTentativa) => numeroTentativa + 1)}
                onMostrarMais={() => setLimite((atual) => atual + LIMITE_LISTA)}
              />
            )}
          </TabsContent>
        </Tabs>
      ) : null}
    </section>
  );
}

export function TelaSeguidores({ contaId }: { contaId: string | null }) {
  if (contaId === null) {
    return (
      <section className="flex flex-col gap-3" data-testid="painel-seguidores">
        <EstadoVazio icone={Users} titulo="Conecte uma conta do Instagram para começar." />
      </section>
    );
  }
  return <PainelSeguidores key={contaId} contaId={contaId} />;
}
