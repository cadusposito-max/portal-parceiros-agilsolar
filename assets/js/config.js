// ==========================================
// CONFIGURACAO SUPABASE + ESTADO GLOBAL
// ==========================================

const SUPABASE_URL = 'https://tzwjxgprhorqrmpqudgg.supabase.co';
const SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InR6d2p4Z3ByaG9ycXJtcHF1ZGdnIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzIxMjczNTksImV4cCI6MjA4NzcwMzM1OX0.hwfzCb9FGVXX7Uf0pY7zFS6SZHrh0pzWk1gKFVq2DX4';

// experimental.passkey = true habilita os metodos de passkey/WebAuthn (Face ID, biometria).
// E aditivo: nao altera o login por senha nem as opcoes padrao de sessao (persist/refresh).
const _supabaseReal = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  auth: { experimental: { passkey: true } },
});
// Modo treino (treino.js): mesmas telas, sem gravar nada no banco.
const supabaseClient = window.TREINO && window.TREINO.ativo ? window.TREINO.criarCliente(_supabaseReal) : _supabaseReal;

// --- CONSTANTES DE NEGOCIO ---
// A comissão real é o comissao_pct de cada vendedor (vendedores_stats), exibida
// pelo crm-metas.js. A antiga constante fixa de R$/venda não era usada por nada.
const SESSION_TIMEOUT_HOURS = 6;      // Logout automatico apos N horas sem atividade
const MAX_LOGIN_ATTEMPTS    = 3;      // Tentativas antes de bloquear login
const LOGIN_LOCKOUT_SECONDS = 30;     // Segundos de bloqueio apos exceder tentativas
const TURNSTILE_SITE_KEY    = '0x4AAAAAACyD0uPARxpOHPqH'; // Cloudflare Turnstile Site Key (publica, seguro expor)

// --- ENDERECO OFICIAL ---
// Links que vao pro cliente (orcamento, proposta de O&M) saem sempre no dominio
// oficial, mesmo se o vendedor estiver usando o link antigo .vercel.app — que
// continua funcionando. Em localhost/IP fica o endereco local, pra testar sem
// mandar o cliente pra producao.
const DOMINIO_PLATAFORMA = 'https://plataforma.agilsolar.com.br';

function linkPublico(caminho) {
  const host = String(window.location.hostname || '').toLowerCase();
  const local = host === 'localhost' || host === '127.0.0.1' || host === '[::1]'
    || host.endsWith('.localhost') || /^\d+\.\d+\.\d+\.\d+$/.test(host);
  const base = local ? window.location.origin : DOMINIO_PLATAFORMA;
  return base + '/' + String(caminho).replace(/^\/+/, '');
}

// Link da proposta pro cliente: curto (/p/<codigo>, rewrite no vercel.json)
// quando a proposta já tem código; senão o formato antigo ?id=<uuid>.
// Aceita a proposta ou só o id (procura em state.propostas).
function linkProposta(proposta) {
  const p = (proposta && typeof proposta === 'object') ? proposta
    : (((typeof state !== 'undefined' && state.propostas) || []).find((x) => x.id === proposta) || { id: proposta });
  return p.codigo
    ? linkPublico('p/' + encodeURIComponent(p.codigo))
    : linkPublico('proposta.html?id=' + encodeURIComponent(p.id));
}

// --- ESTADO GLOBAL DA APLICACAO ---
let state = {
  data: [],
  clientes: [],
  propostas: [],
  vendas: [],
  franquiasCatalog: [],
  // Metas mensais de venda (crm_metas) — mês atual + anterior. Ver crm-metas.js.
  crmMetas: [],
  // Histórico de mudanças de status (aba ANÁLISE, carga lazy). Ver analise.js.
  crmStatusHistory: [],

  activeTab: 'dashboard',
  searchTerm: '',
  viewMode: 'grid',
  isEditMode: false,
  currentUser: null,

  // Ambiente ativo: 'comercial' | 'om' | 'financeiro'
  environment: 'comercial',
  // Tab ativa dentro do ambiente O&M
  omActiveTab: 'central',
  // Estado da aba Agenda (calendário de OS). anchor = 'YYYY-MM-DD' (preenchido em runtime).
  omAgenda: { view: 'mes', anchor: null, tecnico: 'todos' },
  // Tab ativa dentro do ambiente Financeiro
  finActiveTab: 'visao',
  // Sub-aba ativa de Pagamentos: 'conferencia' | 'comissoes'
  finPagSub: 'conferencia',
  // Sub-aba ativa por grupo do Financeiro (abas reagrupadas)
  finSub: { recebiveis: 'titulos', compras: 'orcamentos', margem: 'precificacao', acoes: 'pendencias' },
  // Acesso ao Financeiro (resolvido em runtime por fin_can_use_current_user)
  canFin: false,
  // Filtros/estado por aba do Financeiro
  finFilters: {
    recebiveis:  { search: '', f: 'todos' },
    pagamentos:  { f: 'todos' },
    ordemcompra: { f: 'todos' },
  },

  // Ambiente Vistoria (4º ambiente — operação de campo). Local-first até a fase Supabase.
  vistoriaActiveTab: 'visao',
  // Acesso à Vistoria (na fase atual: admin sempre; flag por perfil vem na fase Supabase)
  canVis: false,

  // Ambiente Engenharia (5º ambiente — gestão de projetos + dimensionamento).
  engActiveTab: 'visao',
  // Acesso à Engenharia (fase atual: admin sempre; flag eng_enabled + role 'engenheiro' vêm na fase Supabase)
  canEng: false,
  // Ambiente Rede (6º ambiente — gestão das unidades da rede). Só admin (state.isAdmin).
  redeActiveTab: 'visao',
  // Ambiente Marketing (artes): liberado por login (ver podeConteudo em app.js)
  mktActiveTab: 'biblioteca',
  canMkt: false,
  // Ambiente Arquivos (documentações e treinamentos, docs.js): chave docs_enabled no cadastro
  arqActiveTab: 'inicio',
  canDocs: false,
  // Sub-estado da Engenharia: inputs, último resultado calculado, presets e projetos (estado local até o banco).
  eng: {
    inputs: {},
    lastResult: null,
    modulos: [],
    inversores: [],
    projetos: [],
    currentProjectId: null,
    currentProjectName: '',
  },
  // Sub-aba ativa por grupo da Vistoria (reservado para reagrupamentos futuros)
  visSub: {},
  // Filtros/estado por aba da Vistoria
  visFilters: {
    funil:  { search: '', equipe: 'todas' },
    agenda: { equipe: 'todas', cidade: 'todas', prioridade: 'todas' },
  },

  // Admin global (overlay transversal, desvinculado do ambiente). Etapa 1.
  // Ao abrir, guardamos a vertente/aba de origem para restaurar ao fechar.
  adminOpen: false,
  returnEnvironment: null,
  returnTab: null,

  // Clientes
  clienteFilter: 'TODOS',   // Filtro de status na aba clientes (vendedor/gestor)
  clienteSort:   'recent',  // Ordenacao: 'recent' | 'alpha' (vendedor/gestor)
  clienteViewMode: 'list',  // 'list' | 'kanban' (vendedor/gestor)
  adminClientesViewMode: 'list', // 'list' | 'kanban'

  // CRM (enriquecimentos por cliente)
  omFlags: {},              // cliente_id -> { status_om, sistemas }
  crmLastAtividade: {},     // cliente_id -> { last_at, last_tipo }
  adminClientesFilters: {
    search: '',
    status: 'TODOS',
    vendedor_email: 'all',
    franquia_id: 'all',
    cidade: 'all',
    mes: 'all',
    preset: 'all',
  },

  // Proposta builder
  pbActiveClient: null,
  pbProposalMode: 'PROMOCIONAL', // 'PROMOCIONAL' | 'PERSONALIZADA' (EQUIPAMENTOS legado)
  pbCategory: 'kitsInversor',
  pbLinha: 'promocional',        // 'promocional' (lista curta, preço promo) | 'catalogo' (todas as marcas)
  pbSearch: '',
  componentes: [],          // view pública (sem preço) — futuro montador de proposta
  equipamentos: [],         // catálogo completo p/ gestão admin (com preço/custo/inativos)
  pbEquipDraft: {
    descricao:      '',
    potencia:       '',
    potenciaManual: false,
    itens:          [],
    descontoTipo:   'value',
    descontoValor:  '',
    frete:          '',
    paymentNote:    '',
    commercialNote: '',
  },

  // Vendas / dashboard
  vendasPeriod: '',         // Filtro de periodo legado para vendedor/gestor
  adminVendasFilters: {
    search: '',
    vendedor_email: 'all',
    franquia_id: 'all',
    period: 'all', // 'all' | 'today' | 'month' | '30d' | 'YYYY-MM'
    min_price: '',
    max_price: '',
    sort: 'recent', // 'recent' | 'oldest' | 'value_desc' | 'value_asc'
    preset: 'all',
  },
  dashPeriod: '',           // Periodo filtro dashboard (legado)
  dashVendedor: 'all',      // Filtro por vendedor no dashboard (admin/gestor). Session-only: não persistir (email obsoleto viraria filtro fantasma)
  dashComunicadosPage: 0,
  dashComunicadoModalOpen: false,
  dashComunicadoModalId: null,

  // Permissoes
  isAdmin: false,
  isFranqueado: false,      // gestor com acesso extra na própria unidade (franqRefreshAccess)
  isGestor: false,
  isTecnico: false,
  isParceiro: false,        // parceiro: só clientes/propostas dele e kits promocionais (ver TABS_PARCEIRO)

  // Admin
  adminSection: 'usuarios', // kits migraram p/ aba PRODUTOS do Comercial (14/07/2026)
  adminComunicadosSearch: '',
  adminComunicadosStatus: 'all',
  adminKitsFranquia: null,
  adminScopeFranquiaId: 'all', // Drill-down global quando adminViewAll = true
  adminViewAll: true,          // true = consolidado | false = minha unidade (franquia)
  adminPrefsLoaded: false,

  // Gestor
  gestorViewAll: true,      // true = unidade inteira | false = apenas carteira propria

  // Multi-franquia
  franquiaId: null,
  franquiaNome: '',
  franquiaHsp: 5.4,

  // Indicadores pessoais
  comissaoPct: 5,

  // Perfil
  profile: {
    nome: '',
    telefone: '',
    avatar_url: '',
  },

  // Resultados filtrados para exportacao respeitar UI
  lastFilteredClientes: [],
  lastFilteredVendas: [],

  // Chat interno
  chat: {
    initialized: false,
    hasAccess: false,
    isOpen: false,
    isMobile: false,
    mobileView: 'list', // 'list' | 'thread'
    loadingConversations: false,
    loadingMessages: false,
    conversations: [],
    activeConversationId: null,
    activeConversation: null,
    activeConversationTitle: '',
    messages: [],
    unreadTotal: 0,
    directory: [],
    searchTerm: '',
    directorySearch: '',
    profileCardOpen: false,
  },
};

// Franquia "Ágil Solar Matriz" (Araçatuba) — recursos liberados só para ela
// (ex.: geração de contrato/procuração em documentos.js).
const FRANQUIA_MATRIZ_ID = 'af146be2-1489-4ad0-82f8-802b9dec5b6b';

// Groner CRM — botão "GRONER →" nas vendas (vendas.js). Usa o webhook público
// POST /api/Lead/FluentForm/{origemId}, que cria Contato + Negócio sem token.
const GRONER_TENANT = 'franquiasagilsolar'; // subdomínio da conta: https://{tenant}.api.groner.app
const GRONER_ORIGEM_ID = 39; // "Portal Parceiros" — ID da origem (Groner → Configurações → Origens)

const TABS = [
  { id: 'dashboard', label: 'VISÃO GERAL', icon: 'layout-dashboard' },
  { id: 'clientes',  label: 'CLIENTES',    icon: 'users' },
  { id: 'propostas', label: 'PROPOSTAS',   icon: 'file-signature' },
  { id: 'vendas',    label: 'VENDAS',      icon: 'trophy' },
  { id: 'obras',     label: 'OBRAS',       icon: 'hard-hat' },
  { id: 'analise',   label: 'ANÁLISE',     icon: 'bar-chart-3' },
  { id: 'desempenho', label: 'DESEMPENHO', icon: 'gauge' },
  { id: 'produtos',  label: 'PRODUTOS',    icon: 'package' }
];

// Abas do Comercial restritas a admin/gestor/franqueado (vendedor nem vê o botão).
// PRODUTOS = gestão de catálogo; ANÁLISE = leitura do time inteiro;
// DESEMPENHO = números de cada vendedor (crm-desempenho.js);
// OBRAS = agenda das instalações, material e OS (obras.js).
const TABS_GESTAO = ['produtos', 'analise', 'desempenho', 'obras'];

// Perfil Parceiro: acesso bem limitado — só o Comercial, com estas abas. Na ficha
// do cliente, só estas abas. O banco confere à parte (is_parceiro: só kits
// promocionais, sem vendas/metas/engenharia, sem cotação nas distribuidoras).
const TABS_PARCEIRO = ['clientes', 'propostas'];
const FICHA_TABS_PARCEIRO = ['dados', 'timeline', 'propostas', 'financiamento'];

// --- CRM: origem do lead -------------------------------------------------
// Lista única para o cadastro (index.html) e a ficha 360 (crm.js), que antes
// divergiam em opções e default. Só o que o vendedor sabe responder na hora:
// os tokens de sistema ('comercial', 'crm', 'proposta', 'om') continuam válidos
// no banco — entram por outros fluxos e são rotulados como legado na leitura.
const CLIENT_ORIGENS = [
  { v: 'indicacao', l: 'INDICAÇÃO' },
  { v: 'whatsapp',  l: 'WHATSAPP' },
  { v: 'trafego',   l: 'TRÁFEGO PAGO' },
  { v: 'porta',     l: 'PORTA A PORTA' },
  { v: 'evento',    l: 'FEIRA / EVENTO' },
  { v: 'antigo',    l: 'CLIENTE ANTIGO' },
  { v: 'manual',    l: 'OUTRO' },
];
// clientes.origem é NOT NULL: "não informado" precisa de token próprio.
const CLIENT_ORIGEM_VAZIA = 'nao_informado';
// Tokens legados/de sistema que não são escolha de vendedor (aparecem só na leitura).
// 'comercial' era o default automático de 335 das 348 linhas — não significa nada.
const CLIENT_ORIGEM_LEGADO = {
  [CLIENT_ORIGEM_VAZIA]: 'NÃO INFORMADO',
  comercial: 'NÃO INFORMADO',
  proposta: 'NÃO INFORMADO',
  crm: 'NÃO INFORMADO',
  om: 'O&M',
  meta: 'META ADS', // leads dos formulários de anúncio, criados pela edge function meta-leads
};
function clientOrigemLabel(origem) {
  const v = String(origem || '').trim().toLowerCase();
  if (!v) return 'NÃO INFORMADO';
  const known = CLIENT_ORIGENS.find((o) => o.v === v);
  return known ? known.l : (CLIENT_ORIGEM_LEGADO[v] || v.toUpperCase());
}
// Opções do <select>. Um valor legado do cliente vira uma opção própria e
// selecionada: abrir a ficha e salvar não pode reescrever a origem sozinho.
function clientOrigemOptionsHTML(atual) {
  const v = String(atual || '').trim().toLowerCase();
  const conhecida = !v || v === CLIENT_ORIGEM_VAZIA || CLIENT_ORIGENS.some((o) => o.v === v);
  const opts = [
    `<option value="${CLIENT_ORIGEM_VAZIA}" ${!v || v === CLIENT_ORIGEM_VAZIA ? 'selected' : ''}>NÃO INFORMADO</option>`,
    ...CLIENT_ORIGENS.map((o) => `<option value="${o.v}" ${v === o.v ? 'selected' : ''}>${o.l}</option>`),
  ];
  if (!conhecida) opts.push(`<option value="${v}" selected>${clientOrigemLabel(v)}</option>`);
  return opts.join('');
}

// --- CRM: limiares de "cliente parado" (dias no status) ------------------
// Fonte única: dashboard (alertas de aging) e fila do dia (crm-fila.js).
const CRM_AGING_LIMITS = [
  { status: 'NOVO', limit: 7 },
  { status: 'PROPOSTA ENVIADA', limit: 10 },
  { status: 'EM NEGOCIAÇÃO', limit: 14 },
];

// Tabs do ambiente O&M (Operação & Manutenção)
const OM_TABS = [
  { id: 'propostas',  label: 'PROPOSTAS O&M', icon: 'file-signature' },
  { id: 'funil',      label: 'FUNIL',         icon: 'square-kanban',  secondary: true },
  { id: 'central',    label: 'CENTRAL',       icon: 'radar',          secondary: true },
  { id: 'clientes',   label: 'CLIENTES',      icon: 'users',          secondary: true },
  { id: 'os',         label: 'OS',            icon: 'clipboard-list', secondary: true },
  { id: 'agenda',     label: 'AGENDA',        icon: 'calendar-days',  secondary: true },
  { id: 'relatorios', label: 'RELATÓRIOS',    icon: 'file-text',      secondary: true },
  { id: 'desempenho', label: 'DESEMPENHO',    icon: 'chart-column',   secondary: true }
  // Funil (prospecção) e Desempenho entraram em 08/12/2026 (om-crm.js); técnico não vê.
  // Pendências e Técnicos saíram do menu em 05/11/2026 (não são mais usados).
];

// Abas do Financeiro, pelo caminho do dinheiro (05/11/2026; telas em ui-v2-fin.js):
//   VISÃO GERAL = "Precisa de você", números, andamento das vendas, resultado
//   VENDAS      = funil automático (cada venda anda sozinha) + ficha da venda
//   A RECEBER   = Títulos · Parcelamentos
//   A PAGAR     = Compra dos kits · Comissões
//   CONFIG      = percentuais, acessos, centro de custo
// Os nomes antigos (funil, pagamentos, compras, margem, ações, relatórios...)
// são redirecionados por finResolveTab (financeiro.js).
const FIN_TABS = [
  { id: 'visao',      label: 'VISÃO GERAL', icon: 'layout-dashboard' },
  { id: 'vendas',     label: 'VENDAS',      icon: 'git-merge' },
  { id: 'recebiveis', label: 'A RECEBER',   icon: 'arrow-down-left' },
  { id: 'apagar',     label: 'A PAGAR',     icon: 'arrow-up-right' },
  { id: 'config',     label: 'CONFIG',      icon: 'settings' }
];

// Tabs do ambiente Vistoria (operação de campo). Visão Geral e Funil são primárias;
// as demais entram na sub-nav (segunda linha), espelhando o padrão O&M/Financeiro.
const VISTORIA_TABS = [
  { id: 'visao',      label: 'VISÃO GERAL', icon: 'layout-dashboard' },
  { id: 'funil',      label: 'FUNIL',       icon: 'git-merge' },
  { id: 'agenda',     label: 'AGENDA',      icon: 'calendar-days' },
  { id: 'os',         label: 'ORDENS',      icon: 'clipboard-list' },
  { id: 'checklists', label: 'CHECKLISTS',  icon: 'list-checks' },
  { id: 'fotos',      label: 'FOTOS',       icon: 'camera' },
  { id: 'laudos',     label: 'LAUDOS',      icon: 'file-check' },
  { id: 'pendencias', label: 'PENDÊNCIAS',  icon: 'alert-triangle' },
  { id: 'equipes',    label: 'EQUIPES',     icon: 'users' },
  { id: 'historico',  label: 'HISTÓRICO',   icon: 'history' },
  { id: 'config',     label: 'CONFIG',      icon: 'settings' }
];

// Tabs do ambiente Engenharia (engenharia central): projetos das franquias, OS,
// catálogo técnico e a calculadora antiga. Módulo eng-v2.js.
const ENG_TABS = [
  { id: 'visao',        label: 'VISÃO GERAL',       icon: 'layout-dashboard' },
  { id: 'funil',        label: 'FUNIL',             icon: 'kanban' },
  { id: 'os',           label: 'ORDENS DE SERVIÇO', icon: 'clipboard-list' },
  { id: 'catalogo',     label: 'CATÁLOGO TÉCNICO',  icon: 'cpu' },
  { id: 'calculadora',  label: 'CALCULADORA',       icon: 'calculator', secondary: true }
];

// Tabs do ambiente Rede (só admin): unidades, CNPJs, impostos, DRE e receitas da franqueadora.
const REDE_TABS = [
  { id: 'visao',        label: 'VISÃO GERAL',              icon: 'layout-dashboard' },
  { id: 'unidades',     label: 'UNIDADES',                 icon: 'store' },
  { id: 'dre',          label: 'RESULTADO (DRE)',          icon: 'sheet' },
  { id: 'franqueadora', label: 'RECEITAS DA FRANQUEADORA', icon: 'landmark' },
  { id: 'padroes',      label: 'PADRÕES DA REDE',          icon: 'sliders-horizontal' }
];
// Franqueado entra no mesmo ambiente, mas só vê a própria unidade.
const REDE_TABS_FRANQUEADO = [
  { id: 'unidades',     label: 'MINHA UNIDADE',            icon: 'store' }
];

// Ambiente Marketing (mkt.js). `chave` = qual liberação do cadastro abre a aba; `admin` = só admin vê.
// A Documentação (docs.js) não é aba daqui: desde 13/11 mora no ambiente Arquivos (ARQ_TABS abaixo).
const MKT_TABS = [
  { id: 'inicio',      label: 'INÍCIO',              icon: 'layout-dashboard', chave: 'mkt' },
  { id: 'biblioteca',  label: 'ARTES',               icon: 'layout-grid',    chave: 'mkt' },
  { id: 'campanhas',   label: 'CAMPANHAS',           icon: 'flag',           chave: 'mkt' },
  { id: 'montar',      label: 'MONTAR ARTE',         icon: 'pencil-ruler',   chave: 'mkt', admin: true },
  { id: 'uso',         label: 'QUEM BAIXOU',         icon: 'chart-column',   chave: 'mkt', admin: true },
  // Obras com depoimento (PDF) e vídeos (online) das propostas, por unidade (mkt-vitrine.js)
  { id: 'vitrine',     label: 'VITRINE DA PROPOSTA', icon: 'images',         chave: 'mkt', admin: true }
];
// Ids de documentação que não são do Marketing (o mkt.js ignora essas abas)
const MKT_TABS_DOCS = ['docs', 'obrigatoria', 'leituras'];

// Ambiente Arquivos — documentações e treinamentos (docs.js). Vê quem tem docs_enabled; admin sempre.
const ARQ_TABS = [
  { id: 'inicio',      label: 'INÍCIO',              icon: 'house' },
  { id: 'obrigatoria', label: 'LEITURA OBRIGATÓRIA', icon: 'triangle-alert' },
  { id: 'leituras',    label: 'QUEM JÁ LEU',         icon: 'eye', admin: true }
];
