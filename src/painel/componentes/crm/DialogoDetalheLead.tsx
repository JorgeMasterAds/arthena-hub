import { useEffect, useState, type ReactNode } from 'react';
import { Trash2 } from 'lucide-react';
import type { ColunaCrm, ContaId, FichaLead, LeadCrm, NotaCrm } from '../../../core/tipos';
import { avisar } from '../../lib/avisos';
import { resultadoSeguro } from '../../ponte';
import { CampoTexto } from '../CampoTexto';
import { EstadoErro } from '../Estados';
import { Badge } from '../ui/badge';
import { Button } from '../ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select';
import { CamposDoLead } from './CamposDoLead';
import { FormularioContato, Secao, SecaoEtiquetas } from './EditorLead';
import { SkeletonLinhas } from './EstadosCrm';
import {
  LIMITE_TEXTO_NOTA_CRM,
  LIMITE_TITULO_NOTA_CRM,
  formatarDataCrm,
  formatarTelefoneCrm,
  ordenarNotasCrm,
} from './formatar-crm';
import { LinkLead } from './LinkLead';

interface PropsDialogoDetalheLead {
  contaId: ContaId;
  lead: LeadCrm;
  colunas: ColunaCrm[];
  /** Recebe o lead com os dados que o Nexus devolveu, para o card do Kanban acompanhar a tela. */
  onLeadAtualizado(lead: LeadCrm): void;
  onFechar(): void;
}

/**
 * Detalhe do lead aberto ao clicar no card do Kanban: telefone, etapa, etiquetas, contato, dados do lead e anotações.
 * Cada seção grava no Nexus pelo próprio botão, como na ficha da conversa.
 */
export function DialogoDetalheLead({ contaId, lead, colunas, onLeadAtualizado, onFechar }: PropsDialogoDetalheLead) {
  const [ficha, setFicha] = useState<FichaLead | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [tentativa, setTentativa] = useState(0);
  const [mudandoEtapa, setMudandoEtapa] = useState(false);

  useEffect(() => {
    let cancelado = false;
    setErro(null);
    void resultadoSeguro(window.arthenaZap.crm.ficha(contaId, lead.id)).then((resultado) => {
      if (cancelado) return;
      if (resultado.ok) setFicha(resultado.dados);
      else setErro(resultado.erro);
    });
    return () => {
      cancelado = true;
    };
  }, [contaId, lead.id, tentativa]);

  const nomeEtapaAtual = colunas.find((coluna) => coluna.id === lead.colunaId)?.nome ?? lead.colunaNome;

  async function mudarEtapa(colunaId: string): Promise<void> {
    if (colunaId === lead.colunaId || mudandoEtapa) return;
    setMudandoEtapa(true);
    const resultado = await resultadoSeguro(window.arthenaZap.crm.mover(contaId, lead.id, colunaId));
    setMudandoEtapa(false);
    if (!resultado.ok) {
      avisar('erro', resultado.erro);
      return;
    }
    const nomeNova = colunas.find((coluna) => coluna.id === colunaId)?.nome ?? 'nova etapa';
    avisar('sucesso', `Movido para ${nomeNova}.`);
    setFicha((atual) => (atual === null ? atual : { ...atual, etapa: nomeNova }));
    onLeadAtualizado(resultado.dados);
  }

  function aoSalvarContato(atualizada: FichaLead): void {
    setFicha(atualizada);
    const telefone = atualizada.contato.telefone.trim();
    onLeadAtualizado({ ...lead, nome: atualizada.nome, telefone: telefone === '' ? null : telefone });
  }

  async function recarregarFicha(): Promise<void> {
    const resultado = await resultadoSeguro(window.arthenaZap.crm.ficha(contaId, lead.id));
    if (!resultado.ok) {
      avisar('erro', resultado.erro);
      return;
    }
    setFicha(resultado.dados);
    onLeadAtualizado({ ...lead, etiquetas: resultado.dados.etiquetas });
  }

  let conteudo: ReactNode;
  if (erro !== null) {
    conteudo = (
      <EstadoErro
        mensagem={erro}
        onTentar={() => setTentativa((numero) => numero + 1)}
        testid="crm-detalhe-erro"
        testidTentar="crm-detalhe-tentar"
      />
    );
  } else if (ficha === null) {
    conteudo = <SkeletonLinhas linhas={6} />;
  } else {
    conteudo = (
      <>
        <LinkLead url={ficha.url} />
        <Secao titulo="Etapa do funil">
          <Select
            value={lead.colunaId ?? undefined}
            onValueChange={(colunaId) => void mudarEtapa(colunaId)}
            disabled={mudandoEtapa || colunas.length === 0}
          >
            <SelectTrigger data-testid="crm-detalhe-etapa" aria-label="Etapa do funil">
              <SelectValue placeholder="Escolha uma etapa" />
            </SelectTrigger>
            <SelectContent>
              {colunas.map((coluna) => (
                <SelectItem key={coluna.id} value={coluna.id}>
                  {coluna.nome}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Secao>
        <Secao titulo="Contato">
          <FormularioContato contaId={contaId} leadId={ficha.id} contato={ficha.contato} onSalvo={aoSalvarContato} />
        </Secao>
        <SecaoEtiquetas contaId={contaId} leadId={ficha.id} etiquetas={ficha.etiquetas} onMudou={recarregarFicha} />
        <Secao titulo="Dados do lead">
          <CamposDoLead contaId={contaId} leadId={ficha.id} campos={ficha.campos} onSalvo={setFicha} />
        </Secao>
        <Secao titulo="Anotações">
          <AnotacoesDoLead contaId={contaId} leadId={lead.id} />
        </Secao>
      </>
    );
  }

  return (
    <Dialog
      open
      onOpenChange={(aberto) => {
        if (!aberto) onFechar();
      }}
    >
      <DialogContent
        className="flex max-h-[92vh] w-[calc(100vw-1.5rem)] max-w-none flex-col gap-0 overflow-hidden p-0"
        data-testid="crm-detalhe-lead"
      >
        <DialogHeader className="border-b border-border px-4 py-3">
          <DialogTitle className="truncate">{ficha?.nome ?? lead.nome}</DialogTitle>
          <DialogDescription>Cada seção grava no Nexus pelo próprio botão.</DialogDescription>
          <div className="flex flex-wrap items-center gap-2 pt-1 text-[12.5px]" data-testid="crm-detalhe-resumo">
            <span className="tabular-nums text-muted-foreground">{formatarTelefoneCrm(lead.telefone)}</span>
            {nomeEtapaAtual !== null && nomeEtapaAtual !== undefined ? <Badge variante="neutro">{nomeEtapaAtual}</Badge> : null}
            {lead.etiquetas.map((etiqueta) => (
              <Badge key={etiqueta} variante="neutro">
                {etiqueta}
              </Badge>
            ))}
          </div>
        </DialogHeader>
        <div className="flex flex-col gap-4 overflow-y-auto px-4 py-4">{conteudo}</div>
        <DialogFooter className="border-t border-border px-4 py-3">
          <Button variante="secundario" onClick={onFechar} data-testid="crm-detalhe-fechar">
            Fechar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

interface PropsAnotacoesDoLead {
  contaId: ContaId;
  leadId: string;
}

/** Anotações do lead: lista, adição e apagar. Apagar pede confirmação, porque o Nexus não tem lixeira para notas. */
function AnotacoesDoLead({ contaId, leadId }: PropsAnotacoesDoLead) {
  const [notas, setNotas] = useState<NotaCrm[] | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [tentativa, setTentativa] = useState(0);
  const [titulo, setTitulo] = useState('');
  const [texto, setTexto] = useState('');
  const [tentouSalvar, setTentouSalvar] = useState(false);
  const [salvando, setSalvando] = useState(false);
  const [confirmandoId, setConfirmandoId] = useState<string | null>(null);
  const [apagandoId, setApagandoId] = useState<string | null>(null);

  useEffect(() => {
    let cancelado = false;
    setErro(null);
    void resultadoSeguro(window.arthenaZap.crm.notas(contaId, leadId)).then((resultado) => {
      if (cancelado) return;
      if (resultado.ok) setNotas(ordenarNotasCrm(resultado.dados));
      else setErro(resultado.erro);
    });
    return () => {
      cancelado = true;
    };
  }, [contaId, leadId, tentativa]);

  const erroTexto = tentouSalvar && texto.trim() === '' ? 'Escreva o texto da anotação antes de salvar.' : null;

  async function salvarNota(): Promise<void> {
    setTentouSalvar(true);
    const textoLimpo = texto.trim();
    if (textoLimpo === '' || salvando) return;
    const tituloLimpo = titulo.trim();
    setSalvando(true);
    const resultado = await resultadoSeguro(
      window.arthenaZap.crm.adicionarNota(contaId, leadId, textoLimpo, tituloLimpo === '' ? null : tituloLimpo),
    );
    setSalvando(false);
    if (!resultado.ok) {
      avisar('erro', resultado.erro);
      return;
    }
    setTexto('');
    setTitulo('');
    setTentouSalvar(false);
    avisar('sucesso', 'Anotação salva no Nexus.');
    setNotas((atuais) => ordenarNotasCrm([resultado.dados, ...(atuais ?? [])]));
  }

  async function apagarNota(nota: NotaCrm): Promise<void> {
    if (apagandoId !== null) return;
    setApagandoId(nota.id);
    const resultado = await resultadoSeguro(window.arthenaZap.crm.apagarNota(contaId, leadId, nota.id));
    setApagandoId(null);
    setConfirmandoId(null);
    if (!resultado.ok) {
      avisar('erro', resultado.erro);
      return;
    }
    avisar('sucesso', 'Anotação apagada.');
    setNotas((atuais) => (atuais ?? []).filter((item) => item.id !== nota.id));
  }

  return (
    <div className="flex flex-col gap-3" data-testid="crm-detalhe-anotacoes">
      <form
        className="grid gap-2.5 rounded-[var(--radius)] border border-border bg-background/60 p-3"
        noValidate
        onSubmit={(evento) => {
          evento.preventDefault();
          void salvarNota();
        }}
      >
        <CampoTexto
          id="crm-detalhe-nota-titulo"
          data-testid="crm-detalhe-nota-titulo"
          rotulo="Título (opcional)"
          maxLength={LIMITE_TITULO_NOTA_CRM}
          valor={titulo}
          onChange={setTitulo}
          desabilitado={salvando}
        />
        <CampoTexto
          id="crm-detalhe-nota-texto"
          data-testid="crm-detalhe-nota-texto"
          rotulo="Nova anotação"
          multilinha
          maxLength={LIMITE_TEXTO_NOTA_CRM}
          placeholder="Escreva o que aconteceu com este lead…"
          valor={texto}
          onChange={setTexto}
          erro={erroTexto}
          desabilitado={salvando}
        />
        <div className="flex justify-end">
          <Button
            type="submit"
            variante="primario"
            tamanho="pequeno"
            carregando={salvando}
            data-testid="crm-detalhe-nota-salvar"
          >
            Salvar anotação
          </Button>
        </div>
      </form>

      {notas === null && erro === null ? <SkeletonLinhas linhas={2} /> : null}
      {erro !== null ? (
        <EstadoErro
          mensagem={erro}
          onTentar={() => setTentativa((numero) => numero + 1)}
          testid="crm-detalhe-notas-erro"
          testidTentar="crm-detalhe-notas-tentar"
        />
      ) : null}
      {notas !== null && notas.length === 0 ? (
        <p className="text-[12.5px] text-muted-foreground">Nenhuma anotação neste lead ainda.</p>
      ) : null}
      {notas !== null && notas.length > 0 ? (
        <ul className="flex flex-col divide-y divide-border" data-testid="crm-detalhe-notas">
          {notas.map((nota) => (
            <li key={nota.id} data-testid="crm-detalhe-nota" className="flex flex-col gap-1.5 py-2.5 first:pt-0 last:pb-0">
              <div className="flex min-w-0 items-baseline justify-between gap-2">
                {nota.titulo ? (
                  <strong className="min-w-0 truncate text-[12.5px] font-semibold">{nota.titulo}</strong>
                ) : (
                  <span />
                )}
                <time className="shrink-0 text-[11px] tabular-nums text-muted-foreground">
                  {formatarDataCrm(nota.criadaEm)}
                </time>
              </div>
              <p className="break-words whitespace-pre-line text-[12.5px] leading-relaxed text-muted-foreground">{nota.texto}</p>
              {confirmandoId === nota.id ? (
                <div className="flex flex-wrap items-center gap-2 text-[12px]" role="group" aria-label="Confirmar exclusão">
                  <span>Apagar esta anotação? Não tem como desfazer.</span>
                  <Button
                    variante="perigo"
                    tamanho="pequeno"
                    disabled={apagandoId !== null}
                    carregando={apagandoId === nota.id}
                    onClick={() => void apagarNota(nota)}
                    data-testid="crm-detalhe-nota-confirmar-apagar"
                  >
                    Sim, apagar
                  </Button>
                  <Button
                    variante="fantasma"
                    tamanho="pequeno"
                    disabled={apagandoId !== null}
                    onClick={() => setConfirmandoId(null)}
                  >
                    Não
                  </Button>
                </div>
              ) : (
                <div className="flex justify-end">
                  <Button
                    variante="fantasma"
                    tamanho="pequeno"
                    onClick={() => setConfirmandoId(nota.id)}
                    aria-label={`Apagar anotação de ${formatarDataCrm(nota.criadaEm)}`}
                    data-testid="crm-detalhe-nota-apagar"
                  >
                    <Trash2 className="size-3.5" aria-hidden="true" />
                    Apagar
                  </Button>
                </div>
              )}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
