import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CalendarClock, LoaderCircle, NotebookPen, Search } from 'lucide-react';
import type { AvisoNotaMudou, ModeloNota, Nota, Resultado } from '../../core/tipos';
import { formatarDataHora } from '../../core/formatacao';
import { LIMITE_TEXTO_NOTA, filtrarNotas, idDaNota, ordenarNotas, previaDaNota } from '../../core/notas';
import { CampoTexto } from '../componentes/CampoTexto';
import { CarregandoLista, EstadoErro, EstadoVazio } from '../componentes/Estados';
import { SecaoLembretes } from '../componentes/lembretes/SecaoLembretes';
import { DadosDoLeadDaConversa } from '../componentes/crm/CamposDoLead';
import { CartaoLuz } from '../componentes/efeitos/cartao-luz';
import { ContadorAnimado } from '../componentes/efeitos/contador';
import { FaixaModelos } from '../componentes/modelos-nota/FaixaModelos';
import { useModelosNota } from '../componentes/modelos-nota/useModelosNota';
import { Badge } from '../componentes/ui/badge';
import { Button } from '../componentes/ui/button';
import { avisar } from '../lib/avisos';
import { cn } from '../lib/utils';
import { resultadoSeguro } from '../ponte';

/** Tempo sem digitar até a nota ser salva. */
const ATRASO_SALVAMENTO_MS = 600;
const ID_CAMPO_NOTA = 'campo-nota';
const MENSAGEM_FALHA_PONTE = 'Não consegui falar com o aplicativo. Tente de novo.';

type SituacaoSalvamento = 'ocioso' | 'salvando' | 'salvo' | 'removida' | 'erro';

const ROTULOS_SITUACAO: Record<SituacaoSalvamento, string> = {
  ocioso: '',
  salvando: 'Salvando…',
  salvo: 'Salvo',
  removida: 'Nota removida',
  erro: 'Não consegui salvar',
};

/** Contato da nota: o nome e, quando conhecido, o telefone (chave preferida). */
interface ChaveNota {
  contaId: string;
  contato: string;
  telefone: string | null;
}

/** Texto de uma nota ainda não salvo (ou que falhou), com o contato a que pertence. */
interface Rascunho extends ChaveNota {
  texto: string;
}

/** Nota escolhida na lista. Só vale enquanto a conta e a conversa aberta forem as mesmas. */
interface Escolha {
  contaId: string | null;
  contatoAberto: string | null;
  contato: string;
  telefone: string | null;
}

interface PropsTelaNotas {
  contaId: string | null;
  contatoAberto: string | null;
}

/** Chama a ponte sem deixar exceção chegar à tela. */
async function chamar<T>(pedido: () => Promise<Resultado<T>>): Promise<Resultado<T>> {
  try {
    return await resultadoSeguro(pedido());
  } catch {
    return { ok: false, erro: MENSAGEM_FALHA_PONTE };
  }
}

function mesmaChave(a: ChaveNota | null, b: ChaveNota | null): boolean {
  if (a === null || b === null) return false;
  return a.contaId === b.contaId && a.contato === b.contato && a.telefone === b.telefone;
}

/** O aviso fala desta nota? Pelo telefone quando os dois têm, senão pelo nome. */
function avisoDaChave(aviso: AvisoNotaMudou, chave: ChaveNota): boolean {
  if (aviso.contaId !== chave.contaId) return false;
  if (aviso.telefone !== null && chave.telefone !== null) return aviso.telefone === chave.telefone;
  return aviso.contato === chave.contato;
}

/** Junta um texto ao fim da nota, numa linha nova. */
function juntarNoFim(atual: string, trecho: string): string {
  if (atual === '') return trecho;
  return atual.endsWith('\n') ? `${atual}${trecho}` : `${atual}\n${trecho}`;
}

/** Foca o campo da nota com o cursor no fim, depois que o React aplicar o texto novo. */
function focarNoFim(): void {
  window.requestAnimationFrame(() => {
    const campo = document.getElementById(ID_CAMPO_NOTA);
    if (campo instanceof HTMLTextAreaElement) {
      campo.focus();
      const fim = campo.value.length;
      campo.setSelectionRange(fim, fim);
    }
  });
}

export function TelaNotas({ contaId, contatoAberto }: PropsTelaNotas) {
  const [escolha, setEscolha] = useState<Escolha | null>(null);
  const [texto, setTexto] = useState('');
  const [situacao, setSituacao] = useState<SituacaoSalvamento>('ocioso');
  const [atualizadaEm, setAtualizadaEm] = useState<string | null>(null);
  const [telefoneAtual, setTelefoneAtual] = useState<string | null>(null);
  const [carregandoNota, setCarregandoNota] = useState(false);
  const [erroNota, setErroNota] = useState<string | null>(null);
  const [tentativaNota, setTentativaNota] = useState(0);
  const [notas, setNotas] = useState<Nota[]>([]);
  const [carregandoLista, setCarregandoLista] = useState(false);
  const [erroLista, setErroLista] = useState<string | null>(null);
  const [busca, setBusca] = useState('');
  const modelos = useModelosNota();

  // Salvamentos saem um de cada vez, na ordem em que foram pedidos.
  const pendenteRef = useRef<Rascunho | null>(null);
  const falhaRef = useRef<Rascunho | null>(null);
  const aguardandoRef = useRef(0);
  const filaRef = useRef<Promise<void>>(Promise.resolve());
  const timerRef = useRef<number | null>(null);
  const ultimoOkRef = useRef<'salvo' | 'removida' | null>(null);
  // Nota em foco (já com o telefone) e conta atual: respostas antigas não mexem na tela.
  const chaveAtualRef = useRef<ChaveNota | null>(null);
  const contaAtualRef = useRef<string | null>(contaId);
  const versaoListaRef = useRef(0);
  // Muda a cada digitação: uma releitura vinda do aviso não sobrescreve o que a pessoa acabou de digitar.
  const versaoTextoRef = useRef(0);

  const escolhaValida =
    escolha !== null && escolha.contaId === contaId && escolha.contatoAberto === contatoAberto ? escolha : null;
  const foco = escolhaValida?.contato ?? contatoAberto;
  const telefoneEscolhido = escolhaValida?.telefone ?? null;
  const daConversaAberta = escolhaValida === null;

  const recalcularSituacao = useCallback((): void => {
    if (falhaRef.current !== null) {
      setSituacao('erro');
    } else if (pendenteRef.current !== null || aguardandoRef.current > 0) {
      setSituacao('salvando');
    } else {
      setSituacao(ultimoOkRef.current ?? 'ocioso');
    }
  }, []);

  const recarregarLista = useCallback(async (conta: string): Promise<void> => {
    const versao = ++versaoListaRef.current;
    setCarregandoLista(true);
    setErroLista(null);
    const resultado = await chamar(() => window.arthenaZap.notas.listar(conta));
    if (versao !== versaoListaRef.current) return;
    setCarregandoLista(false);
    if (resultado.ok) {
      setNotas(resultado.dados);
    } else {
      setErroLista(resultado.erro);
    }
  }, []);

  const salvarRascunho = useCallback(
    async (rascunho: Rascunho): Promise<void> => {
      const resultado = await chamar(() =>
        window.arthenaZap.notas.salvar(rascunho.contaId, rascunho.contato, rascunho.texto, rascunho.telefone),
      );
      aguardandoRef.current -= 1;
      if (resultado.ok) {
        const falha = falhaRef.current;
        if (falha !== null && mesmaChave(falha, rascunho)) {
          falhaRef.current = null;
        }
        ultimoOkRef.current = resultado.dados === null ? 'removida' : 'salvo';
        if (mesmaChave(chaveAtualRef.current, rascunho)) {
          setAtualizadaEm(resultado.dados?.atualizadaEm ?? null);
        }
      } else {
        falhaRef.current = rascunho;
      }
      recalcularSituacao();
    },
    [recalcularSituacao],
  );

  const enfileirar = useCallback(
    (rascunho: Rascunho): void => {
      aguardandoRef.current += 1;
      filaRef.current = filaRef.current.then(() => salvarRascunho(rascunho));
      recalcularSituacao();
    },
    [recalcularSituacao, salvarRascunho],
  );

  /** Manda para a fila o texto que ainda está esperando o debounce. */
  const dispararPendente = useCallback((): void => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    const rascunho = pendenteRef.current;
    if (rascunho === null) return;
    pendenteRef.current = null;
    enfileirar(rascunho);
  }, [enfileirar]);

  // Trocou a conta ou a conversa aberta: a escolha feita na lista deixa de valer.
  useEffect(() => {
    setEscolha(null);
  }, [contaId, contatoAberto]);

  useEffect(() => {
    contaAtualRef.current = contaId;
    if (contaId === null) {
      versaoListaRef.current += 1;
      setNotas([]);
      setErroLista(null);
      setCarregandoLista(false);
      return;
    }
    void recarregarLista(contaId);
  }, [contaId, recarregarLista]);

  // Carrega a nota em foco. Antes de trocar de contato, o cleanup manda o texto pendente para a fila.
  useEffect(() => {
    let cancelado = false;
    if (contaId !== null && foco !== null) {
      const conta = contaId;
      const contato = foco;
      chaveAtualRef.current = null;
      ultimoOkRef.current = null;
      setTexto('');
      setAtualizadaEm(null);
      setTelefoneAtual(null);
      setErroNota(null);
      setCarregandoNota(true);
      recalcularSituacao();
      void (async () => {
        // Na conversa aberta, o telefone vira a chave da nota. Sem ele, a nota segue pelo nome.
        let telefone = telefoneEscolhido;
        if (daConversaAberta) {
          const identificado = await chamar(() => window.arthenaZap.notas.contatoAberto(conta));
          telefone = identificado.ok && identificado.dados.contato === contato ? identificado.dados.telefone : null;
        }
        // Só lê a nota depois que os salvamentos anteriores terminaram.
        await filaRef.current;
        if (cancelado) return;
        const resultado = await chamar(() => window.arthenaZap.notas.obter(conta, contato, telefone));
        if (cancelado) return;
        setCarregandoNota(false);
        if (resultado.ok) {
          chaveAtualRef.current = { contaId: conta, contato, telefone };
          versaoTextoRef.current += 1;
          setTelefoneAtual(telefone ?? resultado.dados?.telefone ?? null);
          setTexto(resultado.dados?.texto ?? '');
          setAtualizadaEm(resultado.dados?.atualizadaEm ?? null);
        } else {
          setErroNota(resultado.erro);
        }
      })();
    } else {
      chaveAtualRef.current = null;
    }
    return () => {
      cancelado = true;
      dispararPendente();
    };
  }, [contaId, foco, telefoneEscolhido, daConversaAberta, tentativaNota, dispararPendente, recalcularSituacao]);

  // Nota alterada fora da tela (botão direito, MCP) ou por esta própria tela: atualiza a lista e,
  // se for a nota aberta e não houver texto esperando para salvar, mostra o texto novo.
  useEffect(() => {
    if (contaId === null) return undefined;
    const conta = contaId;
    return window.arthenaZap.eventos.aoMudarNotas((aviso) => {
      if (aviso.contaId !== conta) return;
      void recarregarLista(conta);
      const chave = chaveAtualRef.current;
      if (chave === null || !avisoDaChave(aviso, chave)) return;
      if (pendenteRef.current !== null || aguardandoRef.current > 0) return;
      const versao = versaoTextoRef.current;
      void (async () => {
        const resultado = await chamar(() => window.arthenaZap.notas.obter(chave.contaId, chave.contato, chave.telefone));
        if (!resultado.ok || !mesmaChave(chaveAtualRef.current, chave)) return;
        if (versao !== versaoTextoRef.current || pendenteRef.current !== null || aguardandoRef.current > 0) return;
        setTexto(resultado.dados?.texto ?? '');
        setAtualizadaEm(resultado.dados?.atualizadaEm ?? null);
      })();
    });
  }, [contaId, recarregarLista]);

  const visiveis = useMemo(() => filtrarNotas(ordenarNotas(notas), busca), [notas, busca]);

  if (contaId === null) {
    return (
      <section className="flex flex-col gap-3" data-testid="painel-notas">
        <EstadoVazio icone={NotebookPen} titulo="Conecte um número para começar." />
      </section>
    );
  }

  const conta = contaId;
  // Enquanto a nota carrega (ou falhou) o campo e as notas rápidas ficam travados: nada é digitado na nota errada.
  const notaPronta = foco !== null && !carregandoNota && erroNota === null;

  function aoMudarTexto(valor: string): void {
    const chave = chaveAtualRef.current;
    if (chave === null) return;
    versaoTextoRef.current += 1;
    setTexto(valor);
    pendenteRef.current = { ...chave, texto: valor };
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(dispararPendente, ATRASO_SALVAMENTO_MS);
    recalcularSituacao();
  }

  /** Notas rápidas: junta o trecho ao fim da nota, respeitando o limite de tamanho. */
  function inserirNoFim(trecho: string): void {
    if (!notaPronta) return;
    const novo = juntarNoFim(texto, trecho);
    if (Array.from(novo).length > LIMITE_TEXTO_NOTA) {
      avisar('erro', 'A nota ficaria grande demais. Limite: 20 mil caracteres.');
      return;
    }
    aoMudarTexto(novo);
    focarNoFim();
  }

  function inserirCarimbo(): void {
    inserirNoFim(`[${formatarDataHora(new Date().toISOString())}] `);
  }

  function inserirModelo(modelo: ModeloNota): void {
    inserirNoFim(modelo.texto);
  }

  function tentarSalvarDeNovo(): void {
    const falha = falhaRef.current;
    if (falha === null) return;
    falhaRef.current = null;
    enfileirar(falha);
  }

  function escolherNota(nota: Nota): void {
    setEscolha({ contaId: conta, contatoAberto, contato: nota.contato, telefone: nota.telefone ?? null });
  }

  function voltarParaConversa(): void {
    setEscolha(null);
  }

  const idEmFoco = foco === null ? null : idDaNota({ contato: foco, telefone: telefoneAtual ?? undefined });

  return (
    <section className="flex flex-col gap-3" data-testid="painel-notas">
      <CartaoLuz className="flex flex-col gap-3 p-4">
        {foco === null ? (
          <EstadoVazio
            className="px-2 py-4"
            icone={NotebookPen}
            titulo="Abra uma conversa no WhatsApp."
            texto="Assim que um contato estiver aberto, você escreve a nota dele aqui."
          />
        ) : (
          <>
            <div className="flex min-w-0 items-center gap-2">
              <h2 className="min-w-0 flex-1 truncate text-[15px] font-semibold tracking-[-0.01em]" data-testid="notas-contato">
                {foco}
              </h2>
              {carregandoNota ? (
                <LoaderCircle className="size-3.5 shrink-0 animate-spin text-muted-foreground" aria-label="Carregando a nota" />
              ) : null}
            </div>
            {!daConversaAberta ? (
              <Button
                variante="fantasma"
                tamanho="pequeno"
                className="self-start"
                onClick={voltarParaConversa}
                data-testid="notas-voltar-conversa"
              >
                Voltar para a conversa aberta
              </Button>
            ) : null}
            {daConversaAberta && contatoAberto !== null ? (
              <DadosDoLeadDaConversa key={`${contaId}|${contatoAberto}`} contaId={contaId} />
            ) : null}

            <CampoTexto
              id={ID_CAMPO_NOTA}
              data-testid="notas-texto"
              multilinha
              rotulo="Nota do contato"
              placeholder="Escreva uma observação sobre este contato"
              maxLength={LIMITE_TEXTO_NOTA}
              valor={texto}
              onChange={aoMudarTexto}
              desabilitado={!notaPronta}
            />
            {erroNota !== null ? (
              <EstadoErro
                mensagem={erroNota}
                onTentar={() => setTentativaNota((numero) => numero + 1)}
                testidTentar="notas-tentar-carregar"
              />
            ) : null}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span
                  role="status"
                  aria-live="polite"
                  data-testid="notas-status"
                  className={cn(
                    'inline-flex items-center gap-1.5 text-[12.5px] font-medium',
                    situacao === 'erro' ? 'text-destructive' : situacao === 'salvo' ? 'text-success' : 'text-muted-foreground',
                  )}
                >
                  {situacao === 'salvando' ? <LoaderCircle className="size-3 animate-spin" aria-hidden="true" /> : null}
                  {ROTULOS_SITUACAO[situacao]}
                </span>
                {situacao === 'erro' ? (
                  <Button variante="contorno" tamanho="pequeno" onClick={tentarSalvarDeNovo} data-testid="notas-tentar-novo">
                    Tentar de novo
                  </Button>
                ) : null}
              </div>
              <p className="text-[11.5px] tabular-nums text-muted-foreground" data-testid="notas-data">
                {atualizadaEm !== null ? `Última edição: ${formatarDataHora(atualizadaEm)}` : 'Nenhuma edição ainda'}
              </p>
            </div>

            <div className="flex flex-col gap-3 border-t border-border pt-3" data-testid="notas-rapidas">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[12.5px] font-medium text-muted-foreground">Notas rápidas</span>
                <Button
                  variante="secundario"
                  tamanho="pequeno"
                  disabled={!notaPronta}
                  onClick={inserirCarimbo}
                  data-testid="notas-inserir-data"
                >
                  <CalendarClock className="size-3.5" aria-hidden="true" />
                  Inserir data e hora
                </Button>
              </div>
              <FaixaModelos
                lista={modelos.lista}
                situacao={modelos.situacao}
                erro={modelos.erro}
                desabilitado={!notaPronta}
                onInserir={inserirModelo}
                onTentar={() => void modelos.carregar()}
                onSalvar={modelos.salvar}
                onExcluir={modelos.excluir}
              />
            </div>
          </>
        )}
      </CartaoLuz>

      <CartaoLuz className="flex flex-col gap-3 p-4" data-testid="notas-lista">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-[14px] font-semibold tracking-[-0.01em]">Todas as notas</h2>
          <Badge variante="neutro" data-testid="notas-contagem">
            <ContadorAnimado valor={notas.length} />
          </Badge>
        </div>
        <CampoTexto
          id="campo-busca-notas"
          data-testid="notas-busca"
          rotulo="Buscar"
          placeholder="Buscar contato ou texto"
          valor={busca}
          onChange={setBusca}
        />
        {erroLista !== null ? (
          <EstadoErro mensagem={erroLista} onTentar={() => void recarregarLista(conta)} testidTentar="notas-tentar-lista" />
        ) : null}
        {carregandoLista && notas.length === 0 ? <CarregandoLista linhas={3} /> : null}
        {!carregandoLista && erroLista === null && notas.length === 0 ? (
          <EstadoVazio
            className="px-2 py-4"
            icone={NotebookPen}
            titulo="Nenhuma nota nesta conta ainda."
            texto="As notas aparecem aqui conforme você escreve ou usa o botão direito no WhatsApp."
          />
        ) : null}
        {notas.length > 0 && visiveis.length === 0 ? (
          <EstadoVazio className="px-2 py-4" icone={Search} titulo="Nenhuma nota encontrada para essa busca." />
        ) : null}
        <ul className="flex flex-col gap-2" aria-label="Todas as notas">
          {visiveis.map((nota) => {
            const id = idDaNota(nota);
            const ativa = id === idEmFoco;
            return (
              <li key={id}>
                <button
                  type="button"
                  aria-current={ativa ? 'true' : undefined}
                  data-testid="notas-item"
                  onClick={() => escolherNota(nota)}
                  title={nota.contato}
                  className="flex w-full min-w-0 cursor-pointer flex-col gap-1 rounded-[var(--radius)] border border-border bg-secondary/40 px-3 py-2.5 text-left outline-none transition-transform motion-safe:hover:-translate-y-px hover:bg-secondary focus-visible:ring-2 focus-visible:ring-ring aria-[current=true]:bg-accent aria-[current=true]:ring-1 aria-[current=true]:ring-primary/45"
                >
                  <strong className="block min-w-0 truncate text-[13px] font-semibold" data-testid="notas-item-contato">
                    {nota.contato}
                  </strong>
                  <span className="line-clamp-2 text-[12.5px] leading-snug text-muted-foreground">
                    {previaDaNota(nota.texto)}
                  </span>
                  <span className="text-[11px] tabular-nums text-muted-foreground">{formatarDataHora(nota.atualizadaEm)}</span>
                </button>
              </li>
            );
          })}
        </ul>
      </CartaoLuz>

      <SecaoLembretes contaId={contaId} contatoAberto={contatoAberto} />
    </section>
  );
}
