import { useEffect, useState } from 'react';
import { hexDaCor } from '../../../core/contas';
import { VALOR_SEM_CRM } from '../../../core/crm';
import type { CorConta, ProjetoCrm } from '../../../core/tipos';
import { avisar } from '../../lib/avisos';
import { resultadoSeguro } from '../../ponte';
import { EstadoErro } from '../Estados';
import { Button } from '../ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../ui/dialog';
import { Label } from '../ui/label';
import { RadioGroup, RadioGroupItem } from '../ui/radio-group';
import { SkeletonLinhas } from './EstadosCrm';

interface PropsDialogoProjetoDaConta {
  contaId: string;
  nomeDaConta: string;
  corDaConta: CorConta;
  /** Escolha que a conta já tem: id do projeto, VALOR_SEM_CRM, ou null quando ainda não escolheu. */
  atual: string | null;
  onFechar(): void;
  /** Depois de salvar, o painel repete a ação que pediu. */
  onSalvo(escolha: string): void;
  /** Leva a Integrações > Nexus, para trocar a chave. */
  onAbrirIntegracoes(): void;
}

/** Projeto do Nexus que este número usa. Não grava nada até o botão Salvar. */
export function DialogoProjetoDaConta({
  contaId,
  nomeDaConta,
  corDaConta,
  atual,
  onFechar,
  onSalvo,
  onAbrirIntegracoes,
}: PropsDialogoProjetoDaConta) {
  const [projetos, setProjetos] = useState<ProjetoCrm[]>([]);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState<string | null>(null);
  const [tentativa, setTentativa] = useState(0);
  const [escolhida, setEscolhida] = useState(atual ?? '');
  const [salvando, setSalvando] = useState(false);
  const [codigoErro, setCodigoErro] = useState<string | null>(null);

  useEffect(() => {
    let cancelado = false;
    setCarregando(true);
    setErro(null);
    void resultadoSeguro(window.arthenaZap.crm.projetos()).then((resultado) => {
      if (cancelado) return;
      setCarregando(false);
      if (resultado.ok) {
        setProjetos(resultado.dados);
        setCodigoErro(null);
      } else {
        setErro(resultado.erro);
        setCodigoErro(resultado.codigo ?? null);
      }
    });
    // A lista guardada aparece na hora; esta busca atualiza por trás, sem voltar a tela de carregamento.
    void resultadoSeguro(window.arthenaZap.crm.projetos({ atualizar: true })).then((resultado) => {
      if (cancelado || !resultado.ok) return;
      setProjetos(resultado.dados);
      setErro(null);
      setCodigoErro(null);
      setCarregando(false);
    });
    return () => {
      cancelado = true;
    };
  }, [tentativa]);

  const escolhaValida = escolhida !== '' && (escolhida === VALOR_SEM_CRM || projetos.some((projeto) => projeto.id === escolhida));

  async function salvar(): Promise<void> {
    if (!escolhaValida || salvando) return;
    setSalvando(true);
    const resultado = await resultadoSeguro(window.arthenaZap.crm.definirProjeto(contaId, escolhida));
    setSalvando(false);
    if (!resultado.ok) {
      setCodigoErro(resultado.codigo ?? null);
      avisar('erro', resultado.erro);
      return;
    }
    avisar(
      'sucesso',
      escolhida === VALOR_SEM_CRM ? `${nomeDaConta} não usa o CRM.` : `Projeto salvo para ${nomeDaConta}.`,
    );
    onSalvo(escolhida);
  }

  return (
    <Dialog
      open
      onOpenChange={(aberto) => {
        if (!aberto) onFechar();
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Qual projeto do Nexus este número usa?</DialogTitle>
          <DialogDescription className="flex items-center gap-2">
            <span
              className="inline-block size-2.5 shrink-0 rounded-full"
              style={{ background: hexDaCor(corDaConta) }}
              aria-hidden="true"
            />
            <span>{nomeDaConta}</span>
          </DialogDescription>
        </DialogHeader>

        {carregando ? <SkeletonLinhas linhas={3} /> : null}
        {erro !== null ? (
          <EstadoErro mensagem={erro} onTentar={() => setTentativa((numero) => numero + 1)} testidTentar="crm-tentar-projetos" />
        ) : null}

        {!carregando && erro === null ? (
          <div className="flex flex-col gap-3">
            {projetos.length === 0 ? (
              <p className="text-[12.5px] text-muted-foreground" data-testid="crm-sem-projetos">
                Nenhum projeto apareceu no Nexus. Confira a chave em Configurações &gt; Integrações.
              </p>
            ) : null}
            <RadioGroup value={escolhida} onValueChange={setEscolhida} aria-label="Projeto do Nexus" data-testid="crm-projetos">
              {projetos.map((projeto) => (
                <div key={projeto.id} className="flex items-center gap-2.5">
                  <RadioGroupItem id={`projeto-${projeto.id}`} value={projeto.id} />
                  <Label htmlFor={`projeto-${projeto.id}`} className="text-[13px] font-normal">
                    {projeto.nome}
                  </Label>
                </div>
              ))}
              <div className="flex items-center gap-2.5 border-t border-border pt-2">
                <RadioGroupItem id="projeto-sem-crm" value={VALOR_SEM_CRM} />
                <Label htmlFor="projeto-sem-crm" className="text-[13px] font-normal">
                  Não usar o CRM neste número
                </Label>
              </div>
            </RadioGroup>
            {escolhida === '' ? (
              <p className="text-[12px] text-muted-foreground">Escolha um projeto ou “Não usar o CRM neste número”.</p>
            ) : null}
          </div>
        ) : null}

        <DialogFooter>
          {codigoErro === 'TOKEN_RECUSADO' ? (
            <Button variante="secundario" onClick={onAbrirIntegracoes} data-testid="crm-abrir-integracoes">
              Abrir Configurações
            </Button>
          ) : null}
          <Button variante="secundario" onClick={onFechar}>
            Cancelar
          </Button>
          <Button
            variante="primario"
            disabled={!escolhaValida || carregando}
            carregando={salvando}
            onClick={() => void salvar()}
            data-testid="crm-projeto-salvar"
          >
            Salvar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
