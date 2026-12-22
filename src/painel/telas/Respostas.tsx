import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FileText, MessageSquareText, Pencil, Plus, Search, Trash2 } from 'lucide-react';
import type { ModeloNota, RespostaPronta, Resultado } from '../../core/tipos';
import {
  AVISO_NOME_NAO_LIDO,
  LIMITE_ATALHO,
  LIMITE_MEU_NOME,
  LIMITE_TEXTO_RESPOSTA,
  LIMITE_TITULO_RESPOSTA,
  aplicarVariaveis,
  filtrarRespostas,
  nomeDaResposta,
  ordenarRespostas,
} from '../../core/respostas';
import { CampoTexto } from '../componentes/CampoTexto';
import { ConfirmarAcao } from '../componentes/ConfirmarAcao';
import { DialogoModelos } from '../componentes/modelos-nota/DialogoModelos';
import { useModelosNota, type DadosSalvarModelo } from '../componentes/modelos-nota/useModelosNota';
import { CarregandoLista, EstadoErro, EstadoVazio } from '../componentes/Estados';
import { CartaoLuz } from '../componentes/efeitos/cartao-luz';
import { ContadorAnimado } from '../componentes/efeitos/contador';
import { Badge } from '../componentes/ui/badge';
import { Button } from '../componentes/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../componentes/ui/dialog';
import { avisar } from '../lib/avisos';
import { resultadoSeguro } from '../ponte';

interface Formulario {
  /** Id da resposta em edição, ou null quando é uma resposta nova. */
  id: string | null;
  titulo: string;
  atalho: string;
  texto: string;
}

function validarAtalho(valor: string): string | null {
  const limpo = valor.trim();
  if (limpo === '') return 'Informe um atalho.';
  if (Array.from(limpo).length > LIMITE_ATALHO) {
    return `O atalho pode ter no máximo ${LIMITE_ATALHO} caracteres.`;
  }
  return null;
}

function validarTexto(valor: string): string | null {
  const limpo = valor.trim();
  if (limpo === '') return 'Escreva o texto da resposta.';
  if (Array.from(limpo).length > LIMITE_TEXTO_RESPOSTA) {
    return `O texto pode ter no máximo ${LIMITE_TEXTO_RESPOSTA} caracteres.`;
  }
  return null;
}

/** Variáveis que o texto aceita. Clicar numa insere no texto, na posição do cursor. */
const VARIAVEIS_DO_TEXTO = [
  { variavel: '{saudacao}', dica: 'Bom dia, boa tarde ou boa noite, conforme o horário' },
  { variavel: '{primeiro_nome}', dica: 'Primeiro nome do contato' },
  { variavel: '{nome}', dica: 'Nome do contato como aparece na conversa' },
  { variavel: '{meu_nome}', dica: 'Seu nome, do campo acima' },
];

/** Seu nome: entra no lugar de {meu_nome} nas respostas. Fica salvo nas preferências do app. */
function CampoSeuNome({ nomeSalvo, aoSalvar }: { nomeSalvo: string; aoSalvar: (nome: string) => void }) {
  const [rascunho, setRascunho] = useState(nomeSalvo);
  const [salvando, setSalvando] = useState(false);
  const emSalvarRef = useRef(false);

  useEffect(() => {
    setRascunho(nomeSalvo);
  }, [nomeSalvo]);

  const mudou = rascunho.trim() !== nomeSalvo;

  async function salvar(): Promise<void> {
    if (!mudou || emSalvarRef.current) return;
    emSalvarRef.current = true;
    setSalvando(true);
    const resultado = await resultadoSeguro(window.arthenaZap.preferencias.salvar({ meuNome: rascunho.trim() }));
    emSalvarRef.current = false;
    setSalvando(false);
    if (resultado.ok) {
      aoSalvar(resultado.dados.meuNome);
      avisar('sucesso', 'Seu nome foi salvo.');
    } else {
      avisar('erro', resultado.erro);
    }
  }

  return (
    <form
      className="flex flex-col gap-3 rounded-[var(--radius-xl)] border border-border bg-card p-4"
      data-testid="seu-nome"
      aria-label="Seu nome"
      noValidate
      onSubmit={(evento) => {
        evento.preventDefault();
        void salvar();
      }}
    >
      <CampoTexto
        id="campo-meu-nome"
        data-testid="seu-nome-campo"
        rotulo="Seu nome"
        maxLength={LIMITE_MEU_NOME}
        placeholder="Ex.: Jorge"
        valor={rascunho}
        onChange={setRascunho}
        ajuda="Entra no lugar de {meu_nome}, como em “Aqui é Jorge”. Sem nome, a frase que tem {meu_nome} sai da mensagem."
        desabilitado={salvando}
      />
      <div className="flex flex-wrap items-center gap-2">
        <Button
          variante="primario"
          tamanho="pequeno"
          type="submit"
          carregando={salvando}
          disabled={!mudou}
          data-testid="seu-nome-salvar"
        >
          Salvar nome
        </Button>
      </div>
    </form>
  );
}

/** Prévia da resposta numa conversa com a Maria, com o seu nome salvo. */
function PreviaDaResposta({ texto, meuNome }: { texto: string; meuNome: string }) {
  const previa = aplicarVariaveis(texto, { nomeContato: 'Maria', meuNome, agora: new Date() });
  return (
    <div
      className="flex flex-col gap-1.5 rounded-[var(--radius)] border border-dashed border-border px-3 py-2.5"
      data-testid="respostas-previa"
    >
      <span className="text-[12px] text-muted-foreground">Prévia para uma conversa com a Maria</span>
      <p className="whitespace-pre-line break-words text-[12.5px] leading-relaxed">
        {previa !== '' ? previa : 'Escreva o texto para ver a prévia.'}
      </p>
    </div>
  );
}

export function TelaRespostas() {
  const [respostas, setRespostas] = useState<RespostaPronta[]>([]);
  const [carregando, setCarregando] = useState(false);
  const [erroLista, setErroLista] = useState<string | null>(null);
  const [busca, setBusca] = useState('');
  const [formulario, setFormulario] = useState<Formulario | null>(null);
  // Como o formulário estava ao abrir: diz se a pessoa digitou algo que ainda não salvou.
  const [formularioInicial, setFormularioInicial] = useState<Formulario | null>(null);
  // Formulário que espera a confirmação de descartar o que foi digitado no atual.
  const [trocaPendente, setTrocaPendente] = useState<Formulario | null>(null);
  const [sessaoFormulario, setSessaoFormulario] = useState(0);
  const [tentouSalvar, setTentouSalvar] = useState(false);
  const [erroAtalhoServidor, setErroAtalhoServidor] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);
  const [paraExcluir, setParaExcluir] = useState<RespostaPronta | null>(null);
  const [excluindo, setExcluindo] = useState(false);
  const [inserindoId, setInserindoId] = useState<string | null>(null);
  const emSalvarRef = useRef(false);
  const emExcluirRef = useRef(false);
  const emInserirRef = useRef(false);
  const versaoRef = useRef(0);
  const [meuNome, setMeuNome] = useState('');

  const carregar = useCallback(async (): Promise<void> => {
    const versao = ++versaoRef.current;
    setCarregando(true);
    setErroLista(null);
    const resultado = await resultadoSeguro(window.arthenaZap.respostas.listar());
    if (versao !== versaoRef.current) return;
    setCarregando(false);
    if (resultado.ok) {
      setRespostas(resultado.dados);
    } else {
      setErroLista(resultado.erro);
    }
  }, []);

  useEffect(() => {
    void carregar();
  }, [carregar]);

  useEffect(() => {
    let ativo = true;
    void resultadoSeguro(window.arthenaZap.preferencias.obter()).then((resultado) => {
      if (ativo && resultado.ok) setMeuNome(resultado.dados.meuNome);
    });
    return () => {
      ativo = false;
    };
  }, []);

  const visiveis = useMemo(() => filtrarRespostas(ordenarRespostas(respostas), busca), [respostas, busca]);

  const erroAtalho = formulario !== null && tentouSalvar ? validarAtalho(formulario.atalho) : null;
  const erroTexto = formulario !== null && tentouSalvar ? validarTexto(formulario.texto) : null;

  const formularioAlterado =
    formulario !== null &&
    formularioInicial !== null &&
    (formulario.titulo !== formularioInicial.titulo ||
      formulario.atalho !== formularioInicial.atalho ||
      formulario.texto !== formularioInicial.texto);

  function mostrarFormulario(novo: Formulario): void {
    setFormulario(novo);
    setFormularioInicial(novo);
    setSessaoFormulario((numero) => numero + 1);
    setTentouSalvar(false);
    setErroAtalhoServidor(null);
  }

  /** Abre outro formulário. Se o atual tem texto não salvo, pede confirmação antes de descartar. */
  function trocarFormulario(novo: Formulario): void {
    if (formularioAlterado) {
      setTrocaPendente(novo);
      return;
    }
    mostrarFormulario(novo);
  }

  function abrirNova(): void {
    trocarFormulario({ id: null, titulo: '', atalho: '', texto: '' });
  }

  function abrirEdicao(resposta: RespostaPronta): void {
    trocarFormulario({ id: resposta.id, titulo: resposta.titulo, atalho: resposta.atalho, texto: resposta.texto });
  }

  function fecharFormulario(): void {
    setFormulario(null);
    setFormularioInicial(null);
    setTentouSalvar(false);
    setErroAtalhoServidor(null);
  }

  /** Insere a variável no texto, na posição do cursor, e devolve o foco ao campo logo depois. */
  function inserirVariavel(variavel: string): void {
    if (formulario === null) return;
    const campo = document.getElementById('campo-texto-resposta');
    const cursor = campo instanceof HTMLTextAreaElement ? campo : null;
    const inicio = cursor?.selectionStart ?? formulario.texto.length;
    const fim = cursor?.selectionEnd ?? formulario.texto.length;
    setFormulario({ ...formulario, texto: formulario.texto.slice(0, inicio) + variavel + formulario.texto.slice(fim) });
    const posicao = inicio + variavel.length;
    requestAnimationFrame(() => {
      cursor?.focus();
      cursor?.setSelectionRange(posicao, posicao);
    });
  }

  async function salvarFormulario(): Promise<void> {
    if (formulario === null || emSalvarRef.current) return;
    setTentouSalvar(true);
    if (validarAtalho(formulario.atalho) !== null || validarTexto(formulario.texto) !== null) return;
    emSalvarRef.current = true;
    setSalvando(true);
    setErroAtalhoServidor(null);
    const dados = {
      ...(formulario.id !== null ? { id: formulario.id } : {}),
      titulo: formulario.titulo.trim(),
      atalho: formulario.atalho.trim(),
      texto: formulario.texto.trim(),
    };
    const resultado = await resultadoSeguro(window.arthenaZap.respostas.salvar(dados));
    emSalvarRef.current = false;
    setSalvando(false);
    if (resultado.ok) {
      avisar('sucesso', 'Resposta salva.');
      fecharFormulario();
      void carregar();
    } else {
      setErroAtalhoServidor(resultado.erro);
      avisar('erro', resultado.erro);
    }
  }

  async function inserir(resposta: RespostaPronta): Promise<void> {
    if (emInserirRef.current) return;
    emInserirRef.current = true;
    setInserindoId(resposta.id);
    const resultado = await resultadoSeguro(window.arthenaZap.respostas.inserir(resposta.id));
    emInserirRef.current = false;
    setInserindoId(null);
    if (resultado.ok) {
      if (resultado.dados.nomeLido) {
        avisar('sucesso', 'Texto colocado na caixa. Revise antes de enviar.');
      } else {
        avisar('info', AVISO_NOME_NAO_LIDO);
      }
    } else {
      avisar('erro', resultado.erro);
    }
  }

  async function confirmarExclusao(): Promise<void> {
    const alvo = paraExcluir;
    if (alvo === null || emExcluirRef.current) return;
    emExcluirRef.current = true;
    setExcluindo(true);
    const resultado = await resultadoSeguro(window.arthenaZap.respostas.excluir(alvo.id));
    emExcluirRef.current = false;
    setExcluindo(false);
    if (resultado.ok) {
      setParaExcluir(null);
      avisar('sucesso', 'Resposta excluída.');
      void carregar();
    } else {
      avisar('erro', resultado.erro);
    }
  }

  function fecharDialogo(): void {
    if (!excluindo) setParaExcluir(null);
  }

  return (
    <section className="flex flex-col gap-3" data-testid="painel-respostas">
      <CampoSeuNome nomeSalvo={meuNome} aoSalvar={setMeuNome} />
      <CampoTexto
        id="campo-busca-respostas"
        data-testid="respostas-busca"
        rotulo="Buscar"
        placeholder="Buscar resposta pronta"
        valor={busca}
        onChange={setBusca}
      />

      {formulario !== null ? (
        <form
          key={sessaoFormulario}
          className="flex flex-col gap-3 rounded-[var(--radius-xl)] border border-border bg-card p-4"
          data-testid="respostas-form"
          aria-label="Resposta pronta"
          noValidate
          onSubmit={(evento) => {
            evento.preventDefault();
            void salvarFormulario();
          }}
        >
          <h2 className="text-[14px] font-semibold tracking-[-0.01em]">{formulario.id === null ? 'Nova resposta' : 'Editar resposta'}</h2>
          <CampoTexto
            id="campo-titulo-resposta"
            data-testid="respostas-titulo"
            rotulo="Título (opcional)"
            maxLength={LIMITE_TITULO_RESPOSTA}
            placeholder="Ex.: Primeiro contato"
            valor={formulario.titulo}
            onChange={(valor) => setFormulario((atual) => (atual !== null ? { ...atual, titulo: valor } : atual))}
            desabilitado={salvando}
          />
          <CampoTexto
            id="campo-atalho"
            data-testid="respostas-atalho"
            rotulo="Atalho"
            maxLength={LIMITE_ATALHO}
            placeholder="Ex.: /horario"
            valor={formulario.atalho}
            onChange={(valor) => {
              setFormulario((atual) => (atual !== null ? { ...atual, atalho: valor } : atual));
              setErroAtalhoServidor(null);
            }}
            erro={erroAtalho ?? erroAtalhoServidor}
            desabilitado={salvando}
            autoFocus
          />
          <CampoTexto
            id="campo-texto-resposta"
            data-testid="respostas-texto"
            multilinha
            rotulo="Texto da resposta"
            maxLength={LIMITE_TEXTO_RESPOSTA}
            valor={formulario.texto}
            onChange={(valor) => setFormulario((atual) => (atual !== null ? { ...atual, texto: valor } : atual))}
            erro={erroTexto}
            desabilitado={salvando}
          />
          <div className="flex flex-col gap-2">
            <span className="text-[12px] text-muted-foreground">Variáveis: clique para inserir no texto</span>
            <div className="flex flex-wrap gap-1.5">
              {VARIAVEIS_DO_TEXTO.map(({ variavel, dica }) => (
                <Button
                  key={variavel}
                  type="button"
                  variante="secundario"
                  tamanho="pequeno"
                  title={dica}
                  disabled={salvando}
                  onClick={() => inserirVariavel(variavel)}
                  data-testid="respostas-variavel"
                >
                  {variavel}
                </Button>
              ))}
            </div>
          </div>
          <PreviaDaResposta texto={formulario.texto} meuNome={meuNome} />
          <div className="flex flex-wrap items-center gap-2">
            <Button variante="primario" type="submit" carregando={salvando} data-testid="respostas-salvar">
              Salvar
            </Button>
            <Button variante="secundario" disabled={salvando} onClick={fecharFormulario} data-testid="respostas-cancelar">
              Cancelar
            </Button>
          </div>
        </form>
      ) : null}

      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <h2 className="text-[14px] font-semibold tracking-[-0.01em]">Respostas prontas</h2>
          <Badge variante="neutro">
            <ContadorAnimado valor={respostas.length} />
          </Badge>
        </div>
        <Button variante="primario" tamanho="pequeno" disabled={salvando} onClick={abrirNova} data-testid="respostas-nova">
          <Plus className="size-3.5" aria-hidden="true" />
          Nova resposta
        </Button>
      </div>

      {erroLista !== null ? (
        <EstadoErro mensagem={erroLista} onTentar={() => void carregar()} testidTentar="respostas-tentar-novo" />
      ) : null}
      {carregando && respostas.length === 0 ? <CarregandoLista linhas={2} /> : null}
      {!carregando && erroLista === null && respostas.length === 0 ? (
        <EstadoVazio
          className="px-2 py-6"
          icone={MessageSquareText}
          titulo="Nenhuma resposta pronta ainda."
          texto="Cadastre as frases que você usa com frequência, como horário ou preço, e insira com um clique."
        />
      ) : null}
      {respostas.length > 0 && visiveis.length === 0 ? (
        <EstadoVazio className="px-2 py-6" icone={Search} titulo="Nenhuma resposta encontrada para essa busca." />
      ) : null}

      <div className="flex flex-col gap-3">
        {visiveis.map((resposta) => (
          <CartaoLuz key={resposta.id} className="flex flex-col gap-2.5 p-4" data-testid="resposta-item">
            <div className="flex min-w-0 flex-col gap-0.5">
              <strong className="text-[13.5px] font-semibold break-words" data-testid="resposta-titulo">
                {nomeDaResposta(resposta)}
              </strong>
              {resposta.titulo.trim() !== '' ? (
                <span className="text-[12px] break-words text-muted-foreground" data-testid="resposta-atalho">
                  {resposta.atalho}
                </span>
              ) : null}
            </div>
            <p className="line-clamp-2 text-[12.5px] leading-relaxed break-words text-muted-foreground">{resposta.texto}</p>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                variante="primario"
                tamanho="pequeno"
                carregando={inserindoId === resposta.id}
                disabled={inserindoId !== null}
                onClick={() => void inserir(resposta)}
                data-testid="resposta-inserir"
              >
                Inserir
              </Button>
              <Button
                variante="secundario"
                tamanho="pequeno"
                disabled={salvando}
                onClick={() => abrirEdicao(resposta)}
                data-testid="resposta-editar"
              >
                Editar
              </Button>
              <Button variante="fantasma" tamanho="pequeno" onClick={() => setParaExcluir(resposta)} data-testid="resposta-excluir">
                Excluir
              </Button>
            </div>
          </CartaoLuz>
        ))}
      </div>

      <Dialog open={paraExcluir !== null} onOpenChange={(aberto) => { if (!aberto) fecharDialogo(); }}>
        <DialogContent data-testid="dialogo-excluir-resposta">
          <DialogHeader>
            <DialogTitle>Excluir resposta</DialogTitle>
            <DialogDescription>
              {paraExcluir !== null ? `Excluir a resposta “${nomeDaResposta(paraExcluir)}”? Essa ação não pode ser desfeita.` : ''}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variante="secundario" disabled={excluindo} onClick={fecharDialogo}>
              Cancelar
            </Button>
            <Button variante="perigo" carregando={excluindo} onClick={() => void confirmarExclusao()} data-testid="confirmar-excluir-resposta">
              Excluir
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ConfirmarAcao
        aberto={trocaPendente !== null}
        titulo="Descartar o que foi digitado?"
        descricao="A resposta aberta tem alterações que ainda não foram salvas. Se continuar, elas se perdem."
        textoConfirmar="Descartar e continuar"
        perigoso
        onConfirmar={() => {
          if (trocaPendente !== null) mostrarFormulario(trocaPendente);
          setTrocaPendente(null);
        }}
        onCancelar={() => setTrocaPendente(null)}
      />

      <SecaoModelosNota />
    </section>
  );
}

/** Seção "Modelos de nota": cards com título e prévia, criar, editar e excluir. Tem a própria lista; a aba Notas não é tocada. */
function SecaoModelosNota() {
  const { lista, situacao, erro, carregar, salvar, excluir } = useModelosNota();
  // Diálogo de criar/editar: null = fechado; { modelo: null } = novo.
  const [dialogo, setDialogo] = useState<{ modelo: ModeloNota | null } | null>(null);
  const [alvoExclusao, setAlvoExclusao] = useState<ModeloNota | null>(null);
  const [exclusaoAberta, setExclusaoAberta] = useState(false);
  const [excluindo, setExcluindo] = useState(false);
  const emExcluirRef = useRef(false);

  const pronto = situacao === 'pronto';

  function pedirExclusao(modelo: ModeloNota): void {
    setAlvoExclusao(modelo);
    setExclusaoAberta(true);
  }

  function cancelarExclusao(): void {
    if (!excluindo) setExclusaoAberta(false);
  }

  async function confirmarExclusao(): Promise<void> {
    const alvo = alvoExclusao;
    if (alvo === null || emExcluirRef.current) return;
    emExcluirRef.current = true;
    setExcluindo(true);
    const resultado = await excluir(alvo.id);
    emExcluirRef.current = false;
    setExcluindo(false);
    if (resultado.ok) {
      setExclusaoAberta(false);
      avisar('sucesso', 'Modelo excluído.');
    } else {
      avisar('erro', resultado.erro);
    }
  }

  async function salvarModelo(dados: DadosSalvarModelo): Promise<Resultado<ModeloNota>> {
    const resultado = await salvar(dados);
    if (resultado.ok) setDialogo(null);
    return resultado;
  }

  return (
    <div className="flex flex-col gap-3 border-t border-border pt-4" data-testid="secao-modelos-nota">
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <h2 className="text-[14px] font-semibold tracking-[-0.01em]">Modelos de nota</h2>
          <Badge variante="neutro">
            <ContadorAnimado valor={lista.length} />
          </Badge>
        </div>
        {lista.length > 0 ? (
          <Button
            variante="primario"
            tamanho="pequeno"
            disabled={!pronto || excluindo}
            onClick={() => setDialogo({ modelo: null })}
            data-testid="modelos-nota-novo"
          >
            <Plus className="size-3.5" aria-hidden="true" />
            Novo modelo
          </Button>
        ) : null}
      </div>

      {situacao === 'erro' ? (
        <EstadoErro
          mensagem={erro ?? 'Não consegui carregar os modelos.'}
          onTentar={() => void carregar()}
          testidTentar="modelos-nota-tentar-novo"
        />
      ) : null}
      {situacao === 'carregando' && lista.length === 0 ? <CarregandoLista linhas={2} /> : null}
      {pronto && lista.length === 0 ? (
        <EstadoVazio
          className="px-2 py-6"
          icone={FileText}
          titulo="Ainda não há modelos de nota."
          texto="Crie um para usar nas notas dos contatos."
          acao={
            <Button variante="primario" tamanho="pequeno" onClick={() => setDialogo({ modelo: null })} data-testid="modelos-nota-novo">
              <Plus className="size-3.5" aria-hidden="true" />
              Novo modelo
            </Button>
          }
        />
      ) : null}

      {lista.length > 0 ? (
        <div className="flex flex-col gap-3">
          {lista.map((modelo) => (
            <CartaoLuz key={modelo.id} className="flex flex-col gap-2.5 p-4" data-testid="modelo-nota-item">
              <strong className="text-[13.5px] font-semibold break-words">{modelo.titulo}</strong>
              <p className="line-clamp-2 text-[12.5px] leading-relaxed break-words text-muted-foreground">{modelo.texto}</p>
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  variante="secundario"
                  tamanho="pequeno"
                  disabled={excluindo}
                  onClick={() => setDialogo({ modelo })}
                  data-testid="modelo-nota-editar"
                >
                  <Pencil className="size-3.5" aria-hidden="true" />
                  Editar
                </Button>
                <Button
                  variante="fantasma"
                  tamanho="pequeno"
                  disabled={excluindo}
                  onClick={() => pedirExclusao(modelo)}
                  data-testid="modelo-nota-excluir"
                >
                  <Trash2 className="size-3.5" aria-hidden="true" />
                  Excluir
                </Button>
              </div>
            </CartaoLuz>
          ))}
        </div>
      ) : null}

      <DialogoModelos
        aberto={dialogo !== null}
        visaoInicial="novo"
        modeloInicial={dialogo?.modelo ?? null}
        soFormulario
        onFechar={() => setDialogo(null)}
        lista={lista}
        situacao={situacao}
        erro={erro}
        onTentar={() => void carregar()}
        onSalvar={salvarModelo}
        onExcluir={excluir}
      />

      <ConfirmarAcao
        aberto={exclusaoAberta}
        titulo="Excluir modelo"
        descricao={`O modelo "${alvoExclusao?.titulo ?? ''}" sai da lista. As notas que já receberam o texto não mudam.`}
        textoConfirmar="Excluir modelo"
        perigoso
        carregando={excluindo}
        onConfirmar={() => void confirmarExclusao()}
        onCancelar={cancelarExclusao}
      />
    </div>
  );
}
