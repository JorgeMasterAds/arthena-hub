/**
 * Aba Publicar do Instagram: prepara post, reel ou story na conta. O app nunca publica:
 * quem clica em Compartilhar é o usuário.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { LucideIcon } from 'lucide-react';
import {
  Bookmark,
  CalendarClock,
  CircleAlert,
  CircleCheck,
  Copy,
  Film,
  Image as IconeImagem,
  Smartphone,
  Trash,
  TriangleAlert,
  Upload,
  X,
} from 'lucide-react';
import type {
  Agendamento,
  ArquivoPublicacao,
  ModeloLegenda,
  PedidoPublicacao,
  ProgressoPublicacao,
  RegistroPublicacao,
  Resultado,
  TipoPublicacao,
} from '../../nucleo/tipos';
import {
  LIMITE_CARROSSEL,
  LIMITE_HASHTAGS,
  LIMITE_LEGENDA,
  LIMITE_NOME_MODELO,
  RECOMENDACOES,
  TIPOS_PUBLICACAO,
  analisarPublicacao,
  formatarDuracao,
  formatarNumero,
  formatarTamanho,
  medidasDoArquivo,
  ordenarAgendamentos,
  ordenarModelos,
  rotuloDoTipo,
  validarModelo,
  validarQuandoAgendar,
} from '../../nucleo/publicacao';
import { formatarDataHora } from '../../../core/formatacao';
import { CampoTexto } from '../../../painel/componentes/CampoTexto';
import { ConfirmarAcao } from '../../../painel/componentes/ConfirmarAcao';
import { CarregandoLista, EstadoErro, EstadoVazio } from '../../../painel/componentes/Estados';
import { lerDataHora, mascararDataHora } from '../../../painel/componentes/lembretes/dataHora';
import { CartaoLuz } from '../../../painel/componentes/efeitos/cartao-luz';
import { Badge } from '../../../painel/componentes/ui/badge';
import { Button } from '../../../painel/componentes/ui/button';
import { avisar } from '../../../painel/lib/avisos';
import { MENSAGEM_SEM_PONTE, pontePronta, resultadoSeguro } from '../ponte';

/** Ícone de cada tipo: foto para o post, vídeo para o Reel, celular para o story. */
const ICONE_TIPO: Record<TipoPublicacao, LucideIcon> = {
  post: IconeImagem,
  reel: Film,
  story: Smartphone,
};

/** Chama a ponte com resultado seguro: sem ponte, ou com exceção, vira erro em português. */
async function chamarPonte<T>(pedido: () => Promise<Resultado<T>>): Promise<Resultado<T>> {
  if (!pontePronta()) return { ok: false, erro: MENSAGEM_SEM_PONTE };
  return resultadoSeguro(new Promise<Resultado<T>>((resolver) => resolver(pedido())));
}

function rotuloArquivos(quantidade: number): string {
  return quantidade === 1 ? '1 arquivo' : `${formatarNumero(quantidade)} arquivos`;
}

/** Linha pequena do arquivo: medidas, tamanho e, em vídeo, a duração. */
function detalhesDoArquivo(arquivo: ArquivoPublicacao): string {
  const partes = [medidasDoArquivo(arquivo), formatarTamanho(arquivo.tamanhoBytes)];
  if (arquivo.tipo === 'video' && arquivo.duracaoSegundos !== null) {
    partes.push(formatarDuracao(arquivo.duracaoSegundos));
  }
  return partes.join(' · ');
}

/** Carrossel: junta os arquivos novos aos atuais, sem repetir, até o limite. Devolve a lista e quantos ficaram de fora. */
function juntarNoCarrossel(
  atuais: ArquivoPublicacao[],
  novos: ArquivoPublicacao[],
): { lista: ArquivoPublicacao[]; deFora: number } {
  const juntados = [...atuais];
  for (const novo of novos) {
    if (!juntados.some((item) => item.caminho === novo.caminho)) juntados.push(novo);
  }
  return {
    lista: juntados.slice(0, LIMITE_CARROSSEL),
    deFora: Math.max(0, juntados.length - LIMITE_CARROSSEL),
  };
}

/**
 * Andamento a mostrar. Enquanto a publicação roda, mostra a última mensagem da conta, porque o id ainda não existe.
 * Depois, mostra a da publicação preparada nesta tela e a de qualquer publicação que aguarda "Publicou?". Assim a
 * falha de um lembrete (campo de arquivo não achado, instrução de copiar o arquivo) também aparece na tela.
 */
function andamentoAtual(
  progresso: ProgressoPublicacao | null,
  registroIdAtual: string | null,
  executando: boolean,
  idsAguardando: readonly string[],
): ProgressoPublicacao | null {
  if (progresso === null) return null;
  if (registroIdAtual !== null && progresso.registroId === registroIdAtual) return progresso;
  if (executando && registroIdAtual === null) return progresso;
  return idsAguardando.includes(progresso.registroId) ? progresso : null;
}

function PainelPublicar({ contaId }: { contaId: string }) {
  const [tipo, setTipo] = useState<TipoPublicacao>('post');
  const [arquivos, setArquivos] = useState<ArquivoPublicacao[]>([]);
  const [legenda, setLegenda] = useState('');
  const [modelos, setModelos] = useState<ModeloLegenda[]>([]);
  const [lembretes, setLembretes] = useState<Agendamento[]>([]);
  const [publicacoes, setPublicacoes] = useState<RegistroPublicacao[]>([]);
  const [carregando, setCarregando] = useState(true);
  const [erroCarga, setErroCarga] = useState<string | null>(null);
  /** Ação em andamento. A chave diz qual botão roda; só uma por vez. */
  const [ocupado, setOcupado] = useState<string | null>(null);
  const [registroIdAtual, setRegistroIdAtual] = useState<string | null>(null);
  const [progresso, setProgresso] = useState<ProgressoPublicacao | null>(null);
  const [formularioModeloAberto, setFormularioModeloAberto] = useState(false);
  const [nomeModelo, setNomeModelo] = useState('');
  const [tipoModelo, setTipoModelo] = useState<ModeloLegenda['tipo']>('legenda');
  const [erroNomeModelo, setErroNomeModelo] = useState<string | null>(null);
  const [modeloParaExcluir, setModeloParaExcluir] = useState<ModeloLegenda | null>(null);
  const [lembreteParaCancelar, setLembreteParaCancelar] = useState<Agendamento | null>(null);
  const [quando, setQuando] = useState('');
  const [erroQuando, setErroQuando] = useState<string | null>(null);
  const ocupadoRef = useRef(false);
  const versaoCargaRef = useRef(0);

  const analise = useMemo(() => analisarPublicacao(tipo, arquivos, legenda), [tipo, arquivos, legenda]);
  const modelosOrdenados = useMemo(() => ordenarModelos(modelos), [modelos]);
  const lembretesOrdenados = useMemo(() => ordenarAgendamentos(lembretes), [lembretes]);
  const aguardando = publicacoes.filter((registro) => registro.situacao === 'aguardando');
  const publicadas = publicacoes.filter((registro) => registro.situacao === 'publicada');
  const temArquivos = arquivos.length > 0;
  /** Preparar e agendar só valem com arquivo escolhido e sem erro na conferência. */
  const podeUsarArquivos = temArquivos && analise.podeContinuar;
  const parado = ocupado !== null;
  const executando = ocupado === 'executar';
  const andamento = andamentoAtual(progresso, registroIdAtual, executando, aguardando.map((registro) => registro.id));

  const rodando = (chave: string): boolean => ocupado === chave;

  /** Lê modelos, lembretes e publicações. Só a leitura mais nova aplica o resultado. */
  const carregarTudo = useCallback(async (): Promise<void> => {
    const versao = ++versaoCargaRef.current;
    const [modelosRes, lembretesRes, publicacoesRes] = await Promise.all([
      chamarPonte(() => window.arthenaInsta.publicar.listarModelos(contaId)),
      chamarPonte(() => window.arthenaInsta.publicar.listarAgendamentos(contaId)),
      chamarPonte(() => window.arthenaInsta.publicar.listarPublicacoes(contaId)),
    ]);
    if (versao !== versaoCargaRef.current) return;
    setCarregando(false);
    if (modelosRes.ok) setModelos(modelosRes.dados);
    if (lembretesRes.ok) setLembretes(lembretesRes.dados);
    if (publicacoesRes.ok) setPublicacoes(publicacoesRes.dados);
    const erros = [modelosRes, lembretesRes, publicacoesRes].flatMap((resultado): string[] =>
      resultado.ok ? [] : [resultado.erro],
    );
    setErroCarga(erros.length > 0 ? erros[0] : null);
  }, [contaId]);

  useEffect(() => {
    void carregarTudo();
  }, [carregarTudo]);

  // Lembrete ou publicação mudou nesta conta: recarrega as listas.
  useEffect(() => {
    if (!pontePronta()) return undefined;
    return window.arthenaInsta.eventos.aoMudarPublicacoes((id) => {
      if (id === contaId) void carregarTudo();
    });
  }, [contaId, carregarTudo]);

  // Andamento da publicação: guarda a última mensagem desta conta (ver andamentoAtual).
  useEffect(() => {
    if (!pontePronta()) return undefined;
    return window.arthenaInsta.eventos.aoProgressoPublicacao((novo) => {
      if (novo.contaId === contaId) setProgresso(novo);
    });
  }, [contaId]);

  /** Uma ação por vez. Devolve null se outra já estiver rodando (os botões ficam desabilitados; isto é só uma garantia). */
  async function acaoOcupada<T>(chave: string, pedido: () => Promise<Resultado<T>>): Promise<Resultado<T> | null> {
    if (ocupadoRef.current) return null;
    ocupadoRef.current = true;
    setOcupado(chave);
    const resultado = await chamarPonte(pedido);
    ocupadoRef.current = false;
    setOcupado(null);
    return resultado;
  }

  function tentarDeNovo(): void {
    setCarregando(true);
    void carregarTudo();
  }

  function montarPedido(): PedidoPublicacao {
    return { contaId, tipo, caminhos: arquivos.map((arquivo) => arquivo.caminho), legenda };
  }

  async function escolherArquivos(): Promise<void> {
    const resultado = await acaoOcupada('arquivos', () => window.arthenaInsta.publicar.escolherArquivos(tipo));
    if (resultado === null) return;
    if (!resultado.ok) {
      avisar('erro', resultado.erro);
      return;
    }
    const novos = resultado.dados;
    if (novos.length === 0) return; // cancelou o diálogo: nada muda
    if (tipo === 'post') {
      const { lista, deFora } = juntarNoCarrossel(arquivos, novos);
      setArquivos(lista);
      if (deFora > 0) {
        avisar('info', `O carrossel aceita até ${LIMITE_CARROSSEL} arquivos. Deixei de fora o que passou do limite.`);
      }
    } else {
      setArquivos(novos);
    }
  }

  function removerArquivo(caminho: string): void {
    setArquivos((atuais) => atuais.filter((item) => item.caminho !== caminho));
  }

  async function copiarLegenda(): Promise<void> {
    const resultado = await chamarPonte(() => window.arthenaInsta.publicar.copiarTexto(legenda));
    if (resultado.ok) avisar('sucesso', 'Legenda copiada.');
    else avisar('erro', resultado.erro);
  }

  function fecharFormularioModelo(): void {
    setFormularioModeloAberto(false);
    setNomeModelo('');
    setTipoModelo('legenda');
    setErroNomeModelo(null);
  }

  async function salvarModelo(): Promise<void> {
    const verificado = validarModelo({ nome: nomeModelo, tipo: tipoModelo, texto: legenda });
    if (!verificado.ok) {
      setErroNomeModelo(verificado.erro);
      return;
    }
    const dados = verificado.dados;
    const resultado = await acaoOcupada('salvar-modelo', () => window.arthenaInsta.publicar.salvarModelo(contaId, dados));
    if (resultado === null) return;
    if (!resultado.ok) {
      avisar('erro', resultado.erro);
      return;
    }
    setModelos(resultado.dados);
    fecharFormularioModelo();
    avisar('sucesso', 'Modelo salvo.');
  }

  function usarModelo(modelo: ModeloLegenda): void {
    if (modelo.tipo === 'legenda') {
      setLegenda(modelo.texto);
      return;
    }
    // Hashtags entram no fim da legenda, separadas por uma linha em branco.
    setLegenda((atual) => {
      const base = atual.trimEnd();
      return base === '' ? modelo.texto : `${base}\n\n${modelo.texto}`;
    });
  }

  async function excluirModelo(modelo: ModeloLegenda): Promise<void> {
    const resultado = await acaoOcupada(`excluir-modelo:${modelo.id}`, () =>
      window.arthenaInsta.publicar.excluirModelo(contaId, modelo.id),
    );
    setModeloParaExcluir(null);
    if (resultado === null) return;
    if (!resultado.ok) {
      avisar('erro', resultado.erro);
      return;
    }
    setModelos(resultado.dados);
    avisar('sucesso', 'Modelo excluído.');
  }

  async function prepararAgora(): Promise<void> {
    const pedido = montarPedido();
    setRegistroIdAtual(null);
    setProgresso(null);
    const resultado = await acaoOcupada('executar', () => window.arthenaInsta.publicar.executar(pedido));
    if (resultado === null) return;
    if (!resultado.ok) {
      avisar('erro', resultado.erro);
      return;
    }
    setRegistroIdAtual(resultado.dados.id);
    avisar(
      'info',
      pedido.legenda.trim() !== ''
        ? 'Abri o Instagram em Modo celular. A legenda já está copiada.'
        : 'Abri o Instagram em Modo celular. Sem legenda: nada foi copiado.',
    );
    void carregarTudo();
  }

  async function agendarLembrete(): Promise<void> {
    if (quando.trim() === '') {
      setErroQuando('Escolha a data e a hora do lembrete.');
      return;
    }
    const leitura = lerDataHora(quando);
    if (!leitura.ok) {
      setErroQuando(leitura.erro);
      return;
    }
    const futuro = validarQuandoAgendar(leitura.iso, Date.now());
    if (!futuro.ok) {
      setErroQuando(futuro.erro);
      return;
    }
    const iso = futuro.iso;
    const pedido = montarPedido();
    const resultado = await acaoOcupada('agendar', () => window.arthenaInsta.publicar.agendar(pedido, iso));
    if (resultado === null) return;
    if (!resultado.ok) {
      avisar('erro', resultado.erro);
      return;
    }
    setQuando('');
    setErroQuando(null);
    avisar(
      'info',
      `Lembrete marcado para ${formatarDataHora(iso).replace(' ', ' às ')}. No horário, o app avisa e deixa a publicação pronta. O Instagram não agenda por aqui: quem clica em Compartilhar é você.`,
    );
    void carregarTudo();
  }

  async function cancelarLembrete(lembrete: Agendamento): Promise<void> {
    const resultado = await acaoOcupada(`cancelar-lembrete:${lembrete.id}`, () =>
      window.arthenaInsta.publicar.cancelarAgendamento(contaId, lembrete.id),
    );
    setLembreteParaCancelar(null);
    if (resultado === null) return;
    if (!resultado.ok) {
      avisar('erro', resultado.erro);
      return;
    }
    setLembretes(resultado.dados);
    avisar('sucesso', 'Lembrete cancelado.');
  }

  async function responderPublicacao(registro: RegistroPublicacao, publicou: boolean): Promise<void> {
    const chave = `${publicou ? 'publicou' : 'descartou'}:${registro.id}`;
    const resultado = await acaoOcupada(chave, () =>
      window.arthenaInsta.publicar.confirmarPublicacao(contaId, registro.id, publicou),
    );
    if (resultado === null) return;
    if (!resultado.ok) {
      avisar('erro', resultado.erro);
      return;
    }
    setPublicacoes(resultado.dados);
    if (publicou) avisar('sucesso', 'Publicação registrada no histórico.');
    else avisar('info', 'Publicação descartada.');
  }

  return (
    <section className="flex flex-col gap-3" data-testid="painel-publicar">
      {erroCarga !== null ? (
        <EstadoErro mensagem={erroCarga} onTentar={tentarDeNovo} testidTentar="publicar-tentar-novo" />
      ) : null}

      <CartaoLuz className="flex flex-col gap-3 p-4" data-testid="publicar-secao-tipo">
        <h2 className="text-[14px] font-semibold tracking-[-0.01em]">Tipo</h2>
        <div className="grid grid-cols-3 gap-2">
          {TIPOS_PUBLICACAO.map((opcao) => {
            const Icone = ICONE_TIPO[opcao];
            const selecionado = tipo === opcao;
            return (
              <Button
                key={opcao}
                variante={selecionado ? 'primario' : 'secundario'}
                className="h-auto w-full whitespace-normal py-2 leading-tight"
                aria-pressed={selecionado}
                disabled={parado}
                onClick={() => setTipo(opcao)}
                data-testid={`publicar-tipo-${opcao}`}
              >
                <Icone className="size-4" aria-hidden="true" />
                {rotuloDoTipo(opcao)}
              </Button>
            );
          })}
        </div>
        <ul className="flex list-disc flex-col gap-1 pl-4 text-[12px] leading-relaxed text-muted-foreground">
          {RECOMENDACOES[tipo].map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
      </CartaoLuz>

      <CartaoLuz className="flex flex-col gap-3 p-4" data-testid="publicar-secao-arquivos">
        <h2 className="text-[14px] font-semibold tracking-[-0.01em]">Arquivos</h2>
        <Button
          variante="secundario"
          className="w-full"
          carregando={rodando('arquivos')}
          disabled={parado}
          onClick={() => void escolherArquivos()}
          data-testid="publicar-escolher-arquivos"
        >
          {rodando('arquivos') ? null : <Upload className="size-4" aria-hidden="true" />}
          Escolher arquivos
        </Button>
        {tipo === 'post' && temArquivos ? (
          <p className="text-[12px] tabular-nums text-muted-foreground">
            {arquivos.length} de {LIMITE_CARROSSEL} arquivos
          </p>
        ) : null}
        {temArquivos ? (
          <ul className="flex flex-col gap-2" data-testid="publicar-arquivos">
            {arquivos.map((arquivo) => (
              <li
                key={arquivo.caminho}
                className="flex min-w-0 items-center justify-between gap-2 rounded-[var(--radius)] border border-border p-2.5"
              >
                <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <strong className="truncate text-[13px] font-medium" title={arquivo.nome}>
                    {arquivo.nome}
                  </strong>
                  <span className="text-[12px] tabular-nums text-muted-foreground">{detalhesDoArquivo(arquivo)}</span>
                </div>
                <Button
                  variante="fantasma"
                  tamanho="pequeno"
                  aria-label={`Remover ${arquivo.nome}`}
                  disabled={parado}
                  onClick={() => removerArquivo(arquivo.caminho)}
                  data-testid="publicar-remover-arquivo"
                >
                  <X className="size-3.5" aria-hidden="true" />
                  Remover
                </Button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-[12.5px] text-muted-foreground">Nenhum arquivo escolhido ainda.</p>
        )}
      </CartaoLuz>

      <CartaoLuz className="flex flex-col gap-2.5 p-4" data-testid="publicar-secao-conferencia">
        <h2 className="text-[14px] font-semibold tracking-[-0.01em]">Conferência</h2>
        {!temArquivos ? <p className="text-[13px] text-muted-foreground">Escolha os arquivos para conferir.</p> : null}
        {temArquivos && analise.avisos.length > 0 ? (
          <ul className="flex flex-col gap-1.5" data-testid="publicar-avisos">
            {analise.avisos.map((aviso, indice) => (
              <li
                key={indice}
                className={`flex items-start gap-2 text-[12.5px] leading-snug ${
                  aviso.nivel === 'erro' ? 'text-destructive' : 'text-amber-400'
                }`}
              >
                {aviso.nivel === 'erro' ? (
                  <CircleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
                ) : (
                  <TriangleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
                )}
                <span className="min-w-0">{aviso.mensagem}</span>
              </li>
            ))}
          </ul>
        ) : null}
        {temArquivos && analise.avisos.length === 0 ? (
          <p className="flex items-center gap-2 text-[12.5px] text-success">
            <CircleCheck className="size-3.5 shrink-0" aria-hidden="true" />
            Tudo dentro do recomendado.
          </p>
        ) : null}
        <p className="text-[12px] tabular-nums text-muted-foreground" data-testid="publicar-contagem-legenda">
          Legenda: {formatarNumero(analise.caracteres)} de {formatarNumero(LIMITE_LEGENDA)} caracteres ·{' '}
          {formatarNumero(analise.hashtags)} de {formatarNumero(LIMITE_HASHTAGS)} hashtags
        </p>
      </CartaoLuz>

      <CartaoLuz className="flex flex-col gap-3 p-4" data-testid="publicar-secao-legenda">
        <h2 className="text-[14px] font-semibold tracking-[-0.01em]">Legenda e modelos</h2>
        <CampoTexto
          id="publicar-legenda"
          data-testid="publicar-legenda-campo"
          rotulo="Legenda"
          multilinha
          placeholder="Escreva a legenda, se quiser"
          valor={legenda}
          onChange={(valor) => setLegenda(valor)}
        />
        <div className="flex flex-wrap gap-2">
          <Button
            variante="secundario"
            tamanho="pequeno"
            disabled={legenda.trim() === ''}
            onClick={() => void copiarLegenda()}
            data-testid="publicar-copiar-legenda"
          >
            <Copy className="size-3.5" aria-hidden="true" />
            Copiar legenda
          </Button>
          <Button
            variante="secundario"
            tamanho="pequeno"
            aria-expanded={formularioModeloAberto}
            disabled={parado}
            onClick={() => setFormularioModeloAberto((aberto) => !aberto)}
            data-testid="publicar-salvar-modelo-abrir"
          >
            <Bookmark className="size-3.5" aria-hidden="true" />
            Salvar como modelo
          </Button>
        </div>

        {formularioModeloAberto ? (
          <form
            className="flex flex-col gap-3 rounded-[var(--radius)] border border-border bg-background/40 p-3"
            noValidate
            aria-label="Salvar como modelo"
            data-testid="publicar-modelo-formulario"
            onSubmit={(evento) => {
              evento.preventDefault();
              void salvarModelo();
            }}
          >
            <CampoTexto
              id="publicar-modelo-nome"
              data-testid="publicar-modelo-nome"
              rotulo="Nome do modelo"
              maxLength={LIMITE_NOME_MODELO}
              valor={nomeModelo}
              erro={erroNomeModelo}
              desabilitado={parado}
              autoFocus
              onChange={(valor) => {
                setNomeModelo(valor);
                setErroNomeModelo(null);
              }}
            />
            <div className="flex flex-col gap-1.5">
              <span className="text-[13px] font-medium">Tipo do modelo</span>
              <div className="flex flex-wrap gap-2">
                {(['legenda', 'hashtags'] as const).map((opcao) => {
                  const selecionado = tipoModelo === opcao;
                  return (
                    <Button
                      key={opcao}
                      type="button"
                      variante={selecionado ? 'primario' : 'secundario'}
                      tamanho="pequeno"
                      aria-pressed={selecionado}
                      disabled={parado}
                      onClick={() => setTipoModelo(opcao)}
                      data-testid={`publicar-modelo-tipo-${opcao}`}
                    >
                      {opcao === 'legenda' ? 'Legenda' : 'Hashtags'}
                    </Button>
                  );
                })}
              </div>
            </div>
            <p className="text-[12px] leading-snug text-muted-foreground">
              O modelo guarda o texto que está na legenda agora. Para salvar hashtags, deixe só as hashtags na legenda antes.
            </p>
            <div className="flex flex-wrap gap-2">
              <Button
                type="submit"
                variante="primario"
                tamanho="pequeno"
                carregando={rodando('salvar-modelo')}
                disabled={parado}
                data-testid="publicar-modelo-salvar"
              >
                Salvar modelo
              </Button>
              <Button
                variante="fantasma"
                tamanho="pequeno"
                disabled={parado}
                onClick={fecharFormularioModelo}
                data-testid="publicar-modelo-cancelar"
              >
                Cancelar
              </Button>
            </div>
          </form>
        ) : null}

        <div className="flex flex-col gap-2 border-t border-border pt-3">
          <h3 className="text-[13px] font-semibold">Modelos salvos</h3>
          {carregando ? <CarregandoLista linhas={2} /> : null}
          {!carregando && erroCarga === null && modelosOrdenados.length === 0 ? (
            <p className="text-[12.5px] text-muted-foreground">Nenhum modelo salvo ainda.</p>
          ) : null}
          {modelosOrdenados.length > 0 ? (
            <ul className="flex flex-col gap-2" data-testid="publicar-modelos">
              {modelosOrdenados.map((modelo) => (
                <li
                  key={modelo.id}
                  className="flex items-center justify-between gap-2 rounded-[var(--radius)] border border-border p-2.5"
                  data-testid="publicar-modelo-item"
                >
                  <div className="flex min-w-0 flex-1 items-center gap-2">
                    <strong className="truncate text-[13px] font-medium">{modelo.nome}</strong>
                    <Badge variante="neutro">{modelo.tipo === 'legenda' ? 'Legenda' : 'Hashtags'}</Badge>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    <Button
                      variante="secundario"
                      tamanho="pequeno"
                      disabled={parado}
                      onClick={() => usarModelo(modelo)}
                      data-testid="publicar-modelo-usar"
                    >
                      Usar
                    </Button>
                    <Button
                      variante="fantasma"
                      tamanho="pequeno"
                      aria-label={`Excluir o modelo ${modelo.nome}`}
                      disabled={parado}
                      onClick={() => setModeloParaExcluir(modelo)}
                      data-testid="publicar-modelo-excluir"
                    >
                      <Trash className="size-3.5" aria-hidden="true" />
                      Excluir
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      </CartaoLuz>

      <CartaoLuz className="flex flex-col gap-3 p-4" data-testid="publicar-secao-publicar">
        <h2 className="text-[14px] font-semibold tracking-[-0.01em]">Publicar agora</h2>
        <p className="text-[12.5px] leading-relaxed text-muted-foreground">
          O app abre o Instagram em Modo celular, copia a legenda e prepara o arquivo. Quem clica em Compartilhar é você.
        </p>
        <Button
          variante="primario"
          tamanho="grande"
          className="w-full"
          carregando={executando}
          disabled={parado || !podeUsarArquivos}
          onClick={() => void prepararAgora()}
          data-testid="publicar-executar"
        >
          {executando ? null : <Smartphone className="size-4" aria-hidden="true" />}
          {executando ? 'Preparando…' : 'Abrir no Instagram e preparar'}
        </Button>
        {andamento !== null ? (
          <div
            role="status"
            data-testid="publicar-progresso"
            className={`rounded-[var(--radius)] border border-border bg-secondary/50 px-3 py-2.5 text-[12.5px] leading-snug ${
              andamento.etapa === 'falhou' ? 'text-destructive' : 'text-muted-foreground'
            }`}
          >
            {andamento.mensagem}
          </div>
        ) : null}

        <div className="flex flex-col gap-3 border-t border-border pt-3">
          <h3 className="text-[13px] font-semibold">Agendar lembrete</h3>
          <p className="text-[12.5px] leading-relaxed text-muted-foreground">
            No horário marcado, o app avisa e deixa a publicação pronta. Nada é publicado sozinho.
          </p>
          <CampoTexto
            id="publicar-quando"
            data-testid="publicar-quando"
            rotulo="Data e hora"
            placeholder="DD/MM/AAAA HH:mm"
            valor={quando}
            erro={erroQuando}
            desabilitado={parado}
            onChange={(valor) => {
              setQuando(mascararDataHora(valor));
              setErroQuando(null);
            }}
          />
          <Button
            variante="secundario"
            className="w-full"
            carregando={rodando('agendar')}
            disabled={parado || !podeUsarArquivos}
            onClick={() => void agendarLembrete()}
            data-testid="publicar-agendar"
          >
            {rodando('agendar') ? null : <CalendarClock className="size-4" aria-hidden="true" />}
            Agendar lembrete
          </Button>
        </div>
      </CartaoLuz>

      <CartaoLuz className="flex flex-col gap-3 p-4" data-testid="publicar-secao-lembretes">
        <h2 className="text-[14px] font-semibold tracking-[-0.01em]">Lembretes marcados</h2>
        {carregando ? <CarregandoLista linhas={2} /> : null}
        {!carregando && erroCarga === null && lembretesOrdenados.length === 0 ? (
          <p className="text-[12.5px] text-muted-foreground">Nenhum lembrete marcado.</p>
        ) : null}
        {lembretesOrdenados.length > 0 ? (
          <ul className="flex flex-col gap-2" data-testid="publicar-lembretes">
            {lembretesOrdenados.map((lembrete) => (
              <li
                key={lembrete.id}
                className="flex flex-col gap-2 rounded-[var(--radius)] border border-border p-3"
                data-testid="publicar-lembrete-item"
              >
                <div className="flex items-start justify-between gap-2">
                  <strong className="min-w-0 text-[13px] font-medium">
                    {rotuloDoTipo(lembrete.tipo)} · {formatarDataHora(lembrete.quando)} ·{' '}
                    {rotuloArquivos(lembrete.caminhos.length)}
                  </strong>
                  <Badge variante="neutro">{lembrete.situacao === 'agendada' ? 'Agendado' : 'Já saiu'}</Badge>
                </div>
                {lembrete.situacao === 'disparada' && lembrete.motivo !== null ? (
                  <p className="text-[12px] leading-snug text-amber-400">{lembrete.motivo}</p>
                ) : null}
                {lembrete.situacao === 'agendada' ? (
                  <div>
                    <Button
                      variante="fantasma"
                      tamanho="pequeno"
                      disabled={parado}
                      aria-label={`Cancelar o lembrete de ${formatarDataHora(lembrete.quando)}`}
                      onClick={() => setLembreteParaCancelar(lembrete)}
                      data-testid="publicar-lembrete-cancelar"
                    >
                      Cancelar
                    </Button>
                  </div>
                ) : null}
              </li>
            ))}
          </ul>
        ) : null}
      </CartaoLuz>

      {!carregando && aguardando.length > 0 ? (
        <CartaoLuz className="flex flex-col gap-3 p-4" data-testid="publicar-secao-aguardando">
          <h2 className="text-[14px] font-semibold tracking-[-0.01em]">Aguardando a sua confirmação</h2>
          <ul className="flex flex-col gap-2.5">
            {aguardando.map((registro) => (
              <li
                key={registro.id}
                className="flex flex-col gap-2.5 rounded-[var(--radius)] border border-border p-3"
                data-testid="publicar-aguardando-item"
              >
                <p className="text-[13px] leading-relaxed">
                  Você publicou o {rotuloDoTipo(registro.tipo)} de {rotuloArquivos(registro.quantidade)} preparado em{' '}
                  {formatarDataHora(registro.em)}?
                </p>
                <div className="flex flex-wrap gap-2">
                  <Button
                    variante="primario"
                    tamanho="pequeno"
                    carregando={rodando(`publicou:${registro.id}`)}
                    disabled={parado}
                    onClick={() => void responderPublicacao(registro, true)}
                    data-testid="publicar-publicou-sim"
                  >
                    Sim, publiquei
                  </Button>
                  <Button
                    variante="secundario"
                    tamanho="pequeno"
                    carregando={rodando(`descartou:${registro.id}`)}
                    disabled={parado}
                    onClick={() => void responderPublicacao(registro, false)}
                    data-testid="publicar-publicou-nao"
                  >
                    Não, descartar
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        </CartaoLuz>
      ) : null}

      <CartaoLuz className="flex flex-col gap-3 p-4" data-testid="publicar-secao-historico">
        <h2 className="text-[14px] font-semibold tracking-[-0.01em]">Histórico</h2>
        {carregando ? <CarregandoLista linhas={2} /> : null}
        {!carregando && erroCarga === null && publicadas.length === 0 ? (
          <p className="text-[12.5px] text-muted-foreground">Nenhuma publicação confirmada ainda.</p>
        ) : null}
        {publicadas.length > 0 ? (
          <ul className="flex flex-col gap-2" data-testid="publicar-historico">
            {publicadas.map((registro) => (
              <li
                key={registro.id}
                className="rounded-[var(--radius)] border border-border p-3 text-[13px] leading-snug"
                data-testid="publicar-historico-item"
              >
                {rotuloDoTipo(registro.tipo)} · {formatarDataHora(registro.confirmadaEm ?? registro.em)} ·{' '}
                {rotuloArquivos(registro.quantidade)}
              </li>
            ))}
          </ul>
        ) : null}
      </CartaoLuz>

      <ConfirmarAcao
        aberto={modeloParaExcluir !== null}
        titulo="Excluir este modelo?"
        descricao="O modelo sai da lista e não dá para desfazer."
        textoConfirmar="Sim, excluir"
        perigoso
        carregando={modeloParaExcluir !== null && rodando(`excluir-modelo:${modeloParaExcluir.id}`)}
        onConfirmar={() => {
          if (modeloParaExcluir !== null) void excluirModelo(modeloParaExcluir);
        }}
        onCancelar={() => setModeloParaExcluir(null)}
      />
      <ConfirmarAcao
        aberto={lembreteParaCancelar !== null}
        titulo="Cancelar este lembrete?"
        descricao="O lembrete sai da lista. Se precisar, marque outro depois."
        textoConfirmar="Sim, cancelar"
        perigoso
        carregando={lembreteParaCancelar !== null && rodando(`cancelar-lembrete:${lembreteParaCancelar.id}`)}
        onConfirmar={() => {
          if (lembreteParaCancelar !== null) void cancelarLembrete(lembreteParaCancelar);
        }}
        onCancelar={() => setLembreteParaCancelar(null)}
      />
    </section>
  );
}

export function TelaPublicar({ contaId }: { contaId: string | null }) {
  if (contaId === null) {
    return (
      <section className="flex flex-col gap-3" data-testid="painel-publicar">
        <EstadoVazio icone={Upload} titulo="Conecte uma conta do Instagram para começar." />
      </section>
    );
  }
  // Com key, trocar de conta zera o estado (arquivos, legenda, listas e ação em andamento).
  return <PainelPublicar key={contaId} contaId={contaId} />;
}
