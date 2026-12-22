import { useEffect, useState } from 'react';
import { EXPRESSAO_EMAIL, MENSAGEM_BUSCA_VAZIA } from '../../../core/crm';
import type { ContatoSemLead, LeadCrm } from '../../../core/tipos';
import { avisar } from '../../lib/avisos';
import { cn } from '../../lib/utils';
import { resultadoSeguro } from '../../ponte';
import { CampoTexto } from '../CampoTexto';
import { Button } from '../ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../ui/dialog';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../ui/tabs';

export type AbaContatoSemLead = 'criar' | 'vincular';

const LIMITE_NOME_LEAD = 120;
const LIMITE_TELEFONE_LEAD = 20;
const DIGITOS_MINIMOS_TELEFONE = 8;

interface PropsDialogoContatoSemLead {
  contaId: string;
  contato: ContatoSemLead;
  abaInicial: AbaContatoSemLead;
  onFechar(): void;
  /** Depois de criar ou vincular, o painel repete a ação que pediu (se houver) e recarrega a conversa. */
  onConcluido(): void;
  /** Leva a Integrações > Nexus, para trocar a chave. */
  onAbrirIntegracoes(): void;
}

/** Criar o lead do contato no Nexus, na primeira etapa do funil. Valida nome e telefone antes de enviar. */
function FormularioCriarLead({
  contaId,
  contato,
  onConcluido,
  onAbrirIntegracoes,
}: {
  contaId: string;
  contato: ContatoSemLead;
  onConcluido(): void;
  onAbrirIntegracoes(): void;
}) {
  const [nome, setNome] = useState(contato.nome ?? '');
  const [telefone, setTelefone] = useState(contato.telefone ?? '');
  const [email, setEmail] = useState('');
  const [tentou, setTentou] = useState(false);
  // Criação que pode ter ficado sem confirmação: o botão fica parado por 5 minutos.
  const [bloqueadaAte, setBloqueadaAte] = useState<number | null>(null);
  const [salvando, setSalvando] = useState(false);
  const [codigoErro, setCodigoErro] = useState<string | null>(null);
  const digitos = telefone.replace(/\D/g, '');
  const erroNome = tentou && nome.trim() === '' ? 'Escreva o nome do contato.' : null;
  const erroTelefone = tentou && digitos.length < DIGITOS_MINIMOS_TELEFONE ? 'Informe um telefone com DDD.' : null;
  const emailLimpo = email.trim();
  const erroEmail = tentou && emailLimpo !== '' && !EXPRESSAO_EMAIL.test(emailLimpo) ? 'Informe um e-mail válido.' : null;

  useEffect(() => {
    if (bloqueadaAte === null) return;
    const espera = window.setTimeout(() => setBloqueadaAte(null), Math.max(0, bloqueadaAte - Date.now()));
    return () => window.clearTimeout(espera);
  }, [bloqueadaAte]);

  async function criar(): Promise<void> {
    setTentou(true);
    if (salvando || nome.trim() === '' || digitos.length < DIGITOS_MINIMOS_TELEFONE || erroEmail !== null) return;
    setSalvando(true);
    const resultado = await resultadoSeguro(
      window.arthenaZap.crm.criarLead(contaId, {
        chave: contato.chave,
        chaves: contato.chaves,
        nome: nome.trim(),
        telefone: digitos,
        email: emailLimpo !== '' ? emailLimpo : undefined,
      }),
    );
    setSalvando(false);
    if (!resultado.ok) {
      setCodigoErro(resultado.codigo ?? null);
      if (resultado.codigo === 'LEAD_PODE_TER_SIDO_CRIADO' || resultado.codigo === 'CRIACAO_EM_CONFIRMACAO') {
        setBloqueadaAte(Date.now() + 5 * 60_000);
      }
      avisar('erro', resultado.erro);
      return;
    }
    avisar('sucesso', 'Lead criado no Nexus.');
    onConcluido();
  }

  return (
    <div className="flex flex-col gap-3">
      <CampoTexto
        id="contato-criar-nome"
        data-testid="contato-criar-nome"
        rotulo="Nome"
        valor={nome}
        maxLength={LIMITE_NOME_LEAD}
        onChange={setNome}
        erro={erroNome}
      />
      <CampoTexto
        id="contato-criar-telefone"
        data-testid="contato-criar-telefone"
        rotulo="Telefone com DDD"
        valor={telefone}
        maxLength={LIMITE_TELEFONE_LEAD}
        onChange={setTelefone}
        erro={erroTelefone}
      />
      <CampoTexto
        id="contato-criar-email"
        data-testid="contato-criar-email"
        rotulo="E-mail (opcional)"
        valor={email}
        maxLength={120}
        placeholder="exemplo@email.com"
        onChange={setEmail}
        erro={erroEmail}
      />
      {codigoErro === 'TOKEN_RECUSADO' ? (
        <Button variante="secundario" onClick={onAbrirIntegracoes} data-testid="contato-abrir-integracoes">
          Abrir Configurações
        </Button>
      ) : null}
      <DialogFooter>
        <Button
          variante="primario"
          carregando={salvando}
          disabled={bloqueadaAte !== null}
          onClick={() => void criar()}
          data-testid="contato-criar-enviar"
        >
          Criar lead
        </Button>
      </DialogFooter>
    </div>
  );
}

/** Ligar o contato a um lead que já existe. A busca é pelo nome; escolhido um resultado, o vínculo é gravado. */
function FormularioVincularLead({
  contaId,
  contato,
  onConcluido,
  onAbrirIntegracoes,
}: {
  contaId: string;
  contato: ContatoSemLead;
  onConcluido(): void;
  onAbrirIntegracoes(): void;
}) {
  const [texto, setTexto] = useState(contato.nome ?? '');
  const [resultados, setResultados] = useState<LeadCrm[] | null>(null);
  const [escolhido, setEscolhido] = useState<LeadCrm | null>(null);
  const [buscando, setBuscando] = useState(false);
  const [salvando, setSalvando] = useState(false);
  const [codigoErro, setCodigoErro] = useState<string | null>(null);
  const [erroBusca, setErroBusca] = useState<string | null>(null);

  async function buscar(): Promise<void> {
    const termo = texto.trim();
    if (termo === '') {
      setErroBusca(MENSAGEM_BUSCA_VAZIA);
      return;
    }
    setErroBusca(null);
    setBuscando(true);
    setEscolhido(null);
    const resultado = await resultadoSeguro(window.arthenaZap.crm.buscar(contaId, termo));
    setBuscando(false);
    if (!resultado.ok) {
      setErroBusca(resultado.erro);
      setCodigoErro(resultado.codigo ?? null);
      setResultados(null);
      return;
    }
    setResultados(resultado.dados);
  }

  async function vincular(): Promise<void> {
    if (escolhido === null || salvando) return;
    setSalvando(true);
    const resultado = await resultadoSeguro(
      window.arthenaZap.crm.vincularLead(contaId, { chave: contato.chave, chaves: contato.chaves }, escolhido.id),
    );
    setSalvando(false);
    if (!resultado.ok) {
      setCodigoErro(resultado.codigo ?? null);
      avisar('erro', resultado.erro);
      return;
    }
    avisar('sucesso', 'Lead vinculado.');
    onConcluido();
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-end gap-2">
        <div className="min-w-0 flex-1">
          <CampoTexto
            id="contato-vincular-busca"
            data-testid="contato-vincular-busca"
            rotulo="Nome do lead"
            valor={texto}
            maxLength={LIMITE_NOME_LEAD}
            onChange={setTexto}
            erro={erroBusca}
            onEnter={() => void buscar()}
          />
        </div>
        <Button variante="secundario" carregando={buscando} onClick={() => void buscar()} data-testid="contato-vincular-buscar">
          Buscar
        </Button>
      </div>
      {resultados !== null && resultados.length === 0 ? (
        <p className="text-[12.5px] text-muted-foreground">Nenhum lead encontrado com esse nome.</p>
      ) : null}
      {resultados !== null && resultados.length > 0 ? (
        <ul className="flex max-h-56 flex-col gap-1 overflow-y-auto" data-testid="contato-vincular-resultados">
          {resultados.map((lead) => {
            const marcado = escolhido?.id === lead.id;
            return (
              <li key={lead.id}>
                <button
                  type="button"
                  aria-pressed={marcado}
                  onClick={() => setEscolhido(lead)}
                  className={cn(
                    'flex w-full cursor-pointer flex-col rounded-[10px] border px-3 py-2 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring',
                    marcado ? 'border-primary bg-primary/10' : 'border-border hover:bg-accent',
                  )}
                >
                  <span className="truncate text-[13px] font-medium text-foreground">{lead.nome}</span>
                  <span className="truncate text-[11.5px] text-muted-foreground">
                    {[lead.telefone, lead.colunaNome].filter((parte) => parte !== null && parte !== '').join(' · ') || 'Sem telefone'}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      ) : null}
      {codigoErro === 'TOKEN_RECUSADO' ? (
        <Button variante="secundario" onClick={onAbrirIntegracoes} data-testid="contato-abrir-integracoes">
          Abrir Configurações
        </Button>
      ) : null}
      <DialogFooter>
        <Button
          variante="primario"
          disabled={escolhido === null}
          carregando={salvando}
          onClick={() => void vincular()}
          data-testid="contato-vincular-enviar"
        >
          Vincular a este lead
        </Button>
      </DialogFooter>
    </div>
  );
}

/**
 * Contato da conversa que ainda não tem lead no Nexus. Duas saídas: criar o lead ou ligar o contato a um lead
 * que já existe. Nada é enviado no WhatsApp.
 */
export function DialogoContatoSemLead({
  contaId,
  contato,
  abaInicial,
  onFechar,
  onConcluido,
  onAbrirIntegracoes,
}: PropsDialogoContatoSemLead) {
  const [aba, setAba] = useState<AbaContatoSemLead>(abaInicial);

  return (
    <Dialog
      open
      onOpenChange={(aberto) => {
        if (!aberto) onFechar();
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Este contato ainda não está no Nexus</DialogTitle>
          <DialogDescription>
            Crie o lead ou ligue {contato.nome ?? 'este contato'} a um lead que já existe. Nada é enviado no WhatsApp.
          </DialogDescription>
        </DialogHeader>
        <Tabs value={aba} onValueChange={(valor) => setAba(valor as AbaContatoSemLead)}>
          <TabsList>
            <TabsTrigger value="criar" data-testid="contato-aba-criar">
              Criar lead
            </TabsTrigger>
            <TabsTrigger value="vincular" data-testid="contato-aba-vincular">
              Vincular a um lead
            </TabsTrigger>
          </TabsList>
          <TabsContent value="criar">
            <FormularioCriarLead contaId={contaId} contato={contato} onConcluido={onConcluido} onAbrirIntegracoes={onAbrirIntegracoes} />
          </TabsContent>
          <TabsContent value="vincular">
            <FormularioVincularLead contaId={contaId} contato={contato} onConcluido={onConcluido} onAbrirIntegracoes={onAbrirIntegracoes} />
          </TabsContent>
        </Tabs>
      </DialogContent>
    </Dialog>
  );
}
