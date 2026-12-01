import { useCallback, useEffect, useRef, useState } from 'react';
import { LoaderCircle, Users } from 'lucide-react';
import type {
  ColunaCrm,
  ContaId,
  ProgressoExtracaoGrupo,
  ResultadoCrmExtracaoGrupo,
  ResultadoExtracaoGrupo,
  SituacaoExtracaoGrupo,
} from '../../core/tipos';
import { avisar } from '../lib/avisos';
import { resultadoSeguro } from '../ponte';
import { Button } from './ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from './ui/dialog';
import { Label } from './ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from './ui/select';
import { Tooltip, TooltipContent, TooltipTrigger } from './ui/tooltip';

const ROTULO = 'Extrair leads do grupo';
const MOTIVO_VERIFICANDO = 'Verificando a conversa aberta...';

/** Passo do diálogo. 'lendo' e 'kanban' são trabalhos em andamento: o diálogo não fecha no meio deles. */
type Etapa =
  | { tipo: 'fechada' }
  | { tipo: 'lendo' }
  | { tipo: 'salvo'; extracao: ResultadoExtracaoGrupo }
  | { tipo: 'kanban'; extracao: ResultadoExtracaoGrupo }
  | { tipo: 'resumo'; extracao: ResultadoExtracaoGrupo; crm: ResultadoCrmExtracaoGrupo };

function textoDoProgresso(progresso: ProgressoExtracaoGrupo | null): string {
  if (progresso === null) return 'Começando...';
  if (progresso.etapa === 'lendo') return `Lendo participantes: ${progresso.atual} até agora...`;
  if (progresso.etapa === 'salvar') return 'Escolha onde salvar o arquivo.';
  if (progresso.esperaSegundos !== undefined) {
    return `O Nexus aceita poucas chamadas por minuto. Continuo em ${progresso.esperaSegundos} s (${progresso.atual} de ${progresso.total ?? 0} feitos).`;
  }
  return `Adicionando ao Kanban: ${progresso.atual} de ${progresso.total ?? 0}`;
}

interface PropsConteudoExtracao {
  etapa: Etapa;
  progresso: ProgressoExtracaoGrupo | null;
  colunas: ColunaCrm[] | null;
  erroColunas: string | null;
  colunaId: string;
  erroKanban: string | null;
  onColuna(id: string): void;
  onAdicionar(extracao: ResultadoExtracaoGrupo): void;
  onFechar(): void;
}

/** Conteúdo do diálogo, conforme o passo. Nada aqui chama a ponte: quem age é o BotaoExtrairGrupo. */
function ConteudoExtracao({
  etapa,
  progresso,
  colunas,
  erroColunas,
  colunaId,
  erroKanban,
  onColuna,
  onAdicionar,
  onFechar,
}: PropsConteudoExtracao) {
  if (etapa.tipo === 'fechada') {
    return null;
  }

  if (etapa.tipo === 'lendo') {
    return (
      <>
        <DialogHeader>
          <DialogTitle>Extraindo leads do grupo</DialogTitle>
          <DialogDescription>Só leio a lista de participantes. Nada é enviado no WhatsApp.</DialogDescription>
        </DialogHeader>
        <p role="status" className="flex items-center gap-2 text-[13px] text-foreground" data-testid="extrair-grupo-progresso">
          <LoaderCircle className="size-4 shrink-0 animate-spin text-muted-foreground" aria-hidden="true" />
          {textoDoProgresso(progresso)}
        </p>
      </>
    );
  }

  if (etapa.tipo === 'salvo') {
    const { extracao } = etapa;
    const comTelefone = extracao.comTelefone > 0;
    return (
      <>
        <DialogHeader>
          <DialogTitle>Leads salvos</DialogTitle>
          <DialogDescription>
            Extraí {extracao.total} participantes de {extracao.nomeDoGrupo}: {extracao.comTelefone} com telefone e{' '}
            {extracao.semTelefone} sem telefone. Arquivo: <span className="break-all">{extracao.caminho}</span>
          </DialogDescription>
        </DialogHeader>
        {comTelefone ? (
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="extrair-grupo-coluna">
              Quer também adicionar os {extracao.comTelefone} com telefone ao Kanban do Nexus? Escolha a coluna:
            </Label>
            {erroColunas !== null ? (
              <p role="alert" className="text-[12.5px] text-destructive">
                {erroColunas}
              </p>
            ) : colunas === null ? (
              <p className="text-[12.5px] text-muted-foreground">Carregando as colunas...</p>
            ) : colunas.length === 0 ? (
              <p className="text-[12.5px] text-muted-foreground">Este projeto ainda não tem colunas.</p>
            ) : (
              <Select value={colunaId} onValueChange={onColuna}>
                <SelectTrigger id="extrair-grupo-coluna" data-testid="extrair-grupo-coluna">
                  <SelectValue placeholder="Escolha a coluna" />
                </SelectTrigger>
                <SelectContent>
                  {colunas.map((coluna) => (
                    <SelectItem key={coluna.id} value={coluna.id}>
                      {coluna.nome}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          </div>
        ) : (
          <p className="text-[12.5px] text-muted-foreground">
            Nenhum participante tem telefone visível, então não há leads para levar ao Kanban.
          </p>
        )}
        {erroKanban !== null ? (
          <p role="alert" className="text-[12.5px] text-destructive">
            {erroKanban}
          </p>
        ) : null}
        <DialogFooter>
          <Button variante="secundario" onClick={onFechar} data-testid="extrair-grupo-so-arquivo">
            {comTelefone ? 'Não, só o arquivo' : 'Fechar'}
          </Button>
          {comTelefone ? (
            <Button
              variante="primario"
              disabled={colunaId === ''}
              onClick={() => onAdicionar(extracao)}
              data-testid="extrair-grupo-adicionar"
            >
              Sim, adicionar
            </Button>
          ) : null}
        </DialogFooter>
      </>
    );
  }

  if (etapa.tipo === 'kanban') {
    return (
      <>
        <DialogHeader>
          <DialogTitle>Adicionando ao Kanban</DialogTitle>
          <DialogDescription>Quem já tem lead com o mesmo telefone não é duplicado.</DialogDescription>
        </DialogHeader>
        <p role="status" className="flex items-center gap-2 text-[13px] text-foreground" data-testid="extrair-grupo-progresso">
          <LoaderCircle className="size-4 shrink-0 animate-spin text-muted-foreground" aria-hidden="true" />
          {textoDoProgresso(progresso)}
        </p>
      </>
    );
  }

  const { crm, extracao } = etapa;
  return (
    <>
      <DialogHeader>
        <DialogTitle>Kanban atualizado</DialogTitle>
        <DialogDescription>
          {crm.adicionados} adicionados. {crm.jaExistiam} já tinham lead com o mesmo telefone e não foram duplicados.{' '}
          {crm.erros} com erro. {extracao.semTelefone} participantes ficaram de fora por não ter telefone.
        </DialogDescription>
      </DialogHeader>
      {crm.primeiroErro !== null ? (
        <p role="alert" className="text-[12.5px] text-destructive">
          {crm.primeiroErro}
        </p>
      ) : null}
      <DialogFooter>
        <Button variante="primario" onClick={onFechar} data-testid="extrair-grupo-fechar">
          Fechar
        </Button>
      </DialogFooter>
    </>
  );
}

/**
 * Botão "Extrair leads do grupo" do cabeçalho. Só fica liberado com um grupo aberto. Lê os participantes (nome e telefone),
 * pede onde salvar, grava o CSV (nome,telefone,grupo) e pergunta se quer levar os leads com telefone ao Kanban do Nexus.
 * Só lê a página: nada é enviado no WhatsApp. Uso: <BotaoExtrairGrupo contaId={contaAtiva.id} />.
 */
export function BotaoExtrairGrupo({ contaId }: { contaId: ContaId }) {
  const [situacao, setSituacao] = useState<SituacaoExtracaoGrupo | null>(null);
  const [erroSituacao, setErroSituacao] = useState<string | null>(null);
  const [etapa, setEtapa] = useState<Etapa>({ tipo: 'fechada' });
  const [progresso, setProgresso] = useState<ProgressoExtracaoGrupo | null>(null);
  const [colunas, setColunas] = useState<ColunaCrm[] | null>(null);
  const [erroColunas, setErroColunas] = useState<string | null>(null);
  const [colunaId, setColunaId] = useState('');
  const [erroKanban, setErroKanban] = useState<string | null>(null);
  const contatoRef = useRef<string | null | undefined>(undefined);
  // Conta que o botão mostra agora: resposta de conta anterior não mexe na situação da atual.
  const contaAtualRef = useRef(contaId);

  const atualizarSituacao = useCallback(async (): Promise<void> => {
    const conta = contaId;
    const resultado = await resultadoSeguro(window.arthenaZap.extrairGrupo.situacao(conta));
    if (contaAtualRef.current !== conta) return;
    if (resultado.ok) {
      setSituacao(resultado.dados);
      setErroSituacao(null);
    } else {
      setSituacao(null);
      setErroSituacao(resultado.erro);
    }
  }, [contaId]);

  // Ao montar e quando a conta muda.
  useEffect(() => {
    contaAtualRef.current = contaId;
    contatoRef.current = undefined;
    setEtapa({ tipo: 'fechada' });
    setColunas(null);
    setErroColunas(null);
    setErroKanban(null);
    setProgresso(null);
    void atualizarSituacao();
  }, [atualizarSituacao, contaId]);

  // Quando a conversa aberta muda (outro contato ou outro grupo), a situação é lida de novo. Lê de novo depois de um
  // instante também: as mensagens podem chegar depois do nome, e sem elas o grupo ainda não é reconhecido.
  useEffect(() => {
    let espera: number | undefined;
    const retirar = window.arthenaZap.eventos.aoMudarEstado((estado) => {
      const contato = estado.contatoPorConta[contaId] ?? null;
      if (contato === contatoRef.current) return;
      contatoRef.current = contato;
      void atualizarSituacao();
      window.clearTimeout(espera);
      espera = window.setTimeout(() => void atualizarSituacao(), 1500);
    });
    return () => {
      window.clearTimeout(espera);
      retirar();
    };
  }, [atualizarSituacao, contaId]);

  // Andamento vindo do processo principal.
  useEffect(() => window.arthenaZap.extrairGrupo.aoProgresso(setProgresso), []);

  const liberado = situacao?.grupo === true;
  const motivo = liberado ? ROTULO : (situacao?.motivo ?? erroSituacao ?? MOTIVO_VERIFICANDO);
  const aberto = etapa.tipo !== 'fechada';
  const ocupado = etapa.tipo === 'lendo' || etapa.tipo === 'kanban';

  async function carregarColunas(): Promise<void> {
    const conta = contaId;
    setColunas(null);
    setErroColunas(null);
    const resultado = await resultadoSeguro(window.arthenaZap.crm.colunas(conta));
    if (contaAtualRef.current !== conta) return;
    if (!resultado.ok) {
      setErroColunas(resultado.erro);
      return;
    }
    setColunas(resultado.dados);
    setColunaId(resultado.dados[0]?.id ?? '');
  }

  async function extrair(): Promise<void> {
    const conta = contaId;
    setProgresso(null);
    setErroKanban(null);
    setEtapa({ tipo: 'lendo' });
    const resultado = await resultadoSeguro(window.arthenaZap.extrairGrupo.extrair(conta));
    // Conta trocada durante a leitura: o resultado é do grupo da conta anterior e não entra na tela atual.
    if (contaAtualRef.current !== conta) return;
    setProgresso(null);
    if (!resultado.ok) {
      setEtapa({ tipo: 'fechada' });
      avisar('erro', resultado.erro);
      return;
    }
    if (!resultado.dados.salvo) {
      setEtapa({ tipo: 'fechada' });
      return;
    }
    setEtapa({ tipo: 'salvo', extracao: resultado.dados });
    if (resultado.dados.comTelefone > 0) {
      void carregarColunas();
    }
  }

  async function adicionarAoKanban(extracao: ResultadoExtracaoGrupo): Promise<void> {
    if (extracao.extracaoId === null || colunaId === '') return;
    const extracaoId = extracao.extracaoId;
    setProgresso(null);
    setErroKanban(null);
    setEtapa({ tipo: 'kanban', extracao });
    const resultado = await resultadoSeguro(
      window.arthenaZap.extrairGrupo.adicionarAoCrm(contaId, extracaoId, colunaId),
    );
    setProgresso(null);
    if (!resultado.ok) {
      setErroKanban(resultado.erro);
      setEtapa({ tipo: 'salvo', extracao });
      return;
    }
    setEtapa({ tipo: 'resumo', extracao, crm: resultado.dados });
  }

  function fechar(): void {
    if (ocupado) return;
    setErroKanban(null);
    setEtapa({ tipo: 'fechada' });
  }

  return (
    <>
      <Tooltip>
        <TooltipTrigger asChild>
          <span
            className="inline-flex rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring"
            tabIndex={liberado ? undefined : 0}
          >
            <Button
              variante="fantasma"
              tamanho="icone"
              aria-label={ROTULO}
              disabled={!liberado || aberto}
              onClick={() => void extrair()}
              data-testid="extrair-grupo-botao"
            >
              <Users className="size-4" aria-hidden="true" />
            </Button>
          </span>
        </TooltipTrigger>
        <TooltipContent side="bottom">{motivo}</TooltipContent>
      </Tooltip>
      <Dialog
        open={aberto}
        onOpenChange={(proximo) => {
          if (!proximo) fechar();
        }}
      >
        <DialogContent data-testid="extrair-grupo-dialogo">
          <ConteudoExtracao
            etapa={etapa}
            progresso={progresso}
            colunas={colunas}
            erroColunas={erroColunas}
            colunaId={colunaId}
            erroKanban={erroKanban}
            onColuna={setColunaId}
            onAdicionar={(extracao) => void adicionarAoKanban(extracao)}
            onFechar={fechar}
          />
        </DialogContent>
      </Dialog>
    </>
  );
}
