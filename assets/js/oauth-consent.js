// ==========================================
// CONECTAR IA — /oauth/consent e /oauth/conexoes
// ==========================================
// O franqueado conecta o Claude/ChatGPT dele à plataforma (MCP + OAuth do
// Supabase). Esta página só existe pra ele dizer "Permitir" ou "Recusar" —
// o login continua sendo o da plataforma, com Turnstile. Sem sessão, guarda o
// pedido e manda pro login; o auth.js traz de volta pra cá depois de entrar.
//
// O que a IA pode fazer é travado no banco (porteiro ia_pre_request + funções
// ia_*), não aqui: esta tela só explica.
(function () {
  const app = document.getElementById('app');
  const params = new URLSearchParams(location.search);
  const modoConexoes = /^\/(oauth\/conexoes|ia)\/?$/.test(location.pathname) || params.get('modo') === 'conexoes';
  // O id vai direto no caminho da chamada ao Supabase: só letras, números, - e _.
  const authIdBruto = params.get('authorization_id') || '';
  const authId = /^[A-Za-z0-9_-]{8,200}$/.test(authIdBruto) ? authIdBruto : '';
  const CHAVE_VOLTA = 'ia_consent_volta';

  const PODE = [
    'Ver os seus clientes e as propostas deles',
    'Buscar kits com o preço da sua unidade',
    'Cadastrar cliente novo',
    'Gerar proposta e devolver o link',
  ];
  const NAO_PODE = [
    'Alterar ou apagar qualquer coisa',
    'Financeiro, engenharia, O&M e arquivos',
    'Mudar preço, desconto ou cadastro de kit',
    'Ver mais do que você já vê na plataforma',
  ];

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }
  function icones() { try { window.lucide && window.lucide.createIcons(); } catch (_) {} }
  function render(html) { app.innerHTML = html; icones(); }
  function inicial(nome) { const t = String(nome || '').trim(); return t ? esc(t[0].toUpperCase()) : '<i data-lucide="bot"></i>'; }
  function hostDe(url) { try { return new URL(url).host; } catch (_) { return ''; } }
  function oauth() { return supabaseClient.auth && supabaseClient.auth.oauth; }
  function msgErro(e) { return (e && (e.message || e.error_description || e.msg)) || String(e || 'Erro desconhecido'); }

  function telaErro(titulo, texto) {
    render(`<section class="iac-card iac-ok">
      <div class="iac-ico" style="background:rgba(209,67,67,.1);color:var(--v2-red)"><i data-lucide="circle-alert"></i></div>
      <h1>${esc(titulo)}</h1>
      <p class="iac-sub">${esc(texto)}</p>
      <a class="iac-link" href="/"><i data-lucide="arrow-left"></i>Ir para a plataforma</a>
    </section>`);
  }

  function telaFim(icone, titulo, texto) {
    render(`<section class="iac-card iac-ok">
      <div class="iac-ico"><i data-lucide="${esc(icone)}"></i></div>
      <h1>${esc(titulo)}</h1>
      <p class="iac-sub">${esc(texto)}</p>
    </section>`);
  }

  // Sem sessão: guarda o pedido (só nesta aba, 15 min) e vai pro login normal.
  function irParaLogin() {
    if (authId) {
      try { sessionStorage.setItem(CHAVE_VOLTA, JSON.stringify({ id: authId, em: Date.now() })); } catch (_) {}
    } else {
      try { sessionStorage.setItem(CHAVE_VOLTA, JSON.stringify({ conexoes: true, em: Date.now() })); } catch (_) {}
    }
    location.replace('/');
  }

  async function trocarConta() {
    try { await supabaseClient.auth.signOut(); } catch (_) {}
    irParaLogin();
  }

  async function conta() {
    const { data, error } = await supabaseClient.rpc('ia_quem_sou');
    if (error) throw error;
    return data || {};
  }

  function blocoConta(eu, email) {
    const unidade = eu && eu.unidade && eu.unidade.nome ? ' · ' + eu.unidade.nome : '';
    return `<div class="iac-conta"><i data-lucide="user-round"></i>
      <span>${esc((eu && eu.nome) || email || '')}${esc(unidade)}</span>
      <button type="button" data-acao="trocar">Trocar de conta</button>
    </div>`;
  }

  // ---------- Permitir / Recusar ----------
  async function consentimento(sessao) {
    if (!oauth() || typeof oauth().getAuthorizationDetails !== 'function') {
      telaErro('Navegador desatualizado', 'Atualize a página (Ctrl+F5) e tente de novo.');
      return;
    }
    const [det, eu] = await Promise.all([
      oauth().getAuthorizationDetails(authId),
      conta().catch((e) => ({ _erro: e })),
    ]);
    if (eu && eu._erro) {
      telaErro('Conta sem acesso', 'Seu usuário está inativo ou sem acesso à plataforma. Fale com a gestão da sua unidade.');
      return;
    }
    if (det.error) {
      telaErro('Pedido expirado', 'Este pedido de conexão não vale mais. Volte para a IA e conecte de novo.');
      return;
    }
    const d = det.data || {};
    // Já autorizado antes: o Supabase devolve direto pra onde a IA espera.
    if (d.redirect_url && !d.client) { location.replace(d.redirect_url); return; }

    const cli = d.client || {};
    const nomeCli = cli.name || cli.client_name || 'Uma IA';
    const destino = hostDe(d.redirect_uri || cli.uri || '');

    render(`<section class="iac-card">
      <div class="iac-brand">
        <span class="iac-cli">${inicial(nomeCli)}</span>
        <span class="iac-elo"><i data-lucide="arrow-left-right"></i></span>
        <img src="/assets/img/icon.png" alt="Ágil Solar">
      </div>
      <h1>${esc(nomeCli)} quer acessar a Plataforma Ágil Solar</h1>
      <p class="iac-sub">${destino ? 'Depois de permitir, você volta para <b>' + esc(destino) + '</b>.' : 'Ela vai agir em seu nome, com o seu login.'}</p>
      ${blocoConta(eu, sessao.user && sessao.user.email)}
      <div class="iac-bloco"><h2>A IA vai poder</h2>
        <ul class="iac-lista pode">${PODE.map((t) => `<li><i data-lucide="check"></i>${esc(t)}</li>`).join('')}</ul>
      </div>
      <div class="iac-bloco"><h2>Não vai poder</h2>
        <ul class="iac-lista nao">${NAO_PODE.map((t) => `<li><i data-lucide="x"></i>${esc(t)}</li>`).join('')}</ul>
      </div>
      <p class="iac-nota">Só permita se foi você que pediu a conexão agora. Para desligar depois: <a class="iac-link" style="margin:0" href="/oauth/conexoes">IAs conectadas</a>.</p>
      <div class="iac-erro" hidden></div>
      <div class="iac-acts">
        <button type="button" class="iac-b2" data-acao="recusar">Recusar</button>
        <button type="button" class="iac-b1" data-acao="permitir"><i data-lucide="check"></i>Permitir</button>
      </div>
    </section>`);

    const boxErro = app.querySelector('.iac-erro');
    const botoes = app.querySelectorAll('.iac-acts button');
    const travar = (sim) => botoes.forEach((b) => { b.disabled = sim; });

    async function decidir(permitir) {
      travar(true);
      boxErro.hidden = true;
      try {
        const fn = permitir ? oauth().approveAuthorization : oauth().denyAuthorization;
        const { data, error } = await fn.call(oauth(), authId, { skipBrowserRedirect: true });
        if (error) throw error;
        const volta = data && (data.redirect_url || data.redirect_to || data.url);
        telaFim(permitir ? 'circle-check' : 'circle-x',
          permitir ? 'Conectado' : 'Conexão recusada',
          permitir ? 'Voltando para a IA… pode fechar esta aba se ela não fechar sozinha.' : 'Nada foi liberado. Voltando para a IA…');
        if (volta) location.replace(volta);
      } catch (e) {
        boxErro.textContent = 'Não deu certo: ' + msgErro(e);
        boxErro.hidden = false;
        travar(false);
      }
    }

    app.querySelector('[data-acao="permitir"]').addEventListener('click', () => decidir(true));
    app.querySelector('[data-acao="recusar"]').addEventListener('click', () => decidir(false));
    app.querySelector('[data-acao="trocar"]').addEventListener('click', trocarConta);
  }

  // ---------- Como conectar (endereço + passo a passo por IA) ----------
  const URL_MCP = (typeof DOMINIO_PLATAFORMA === 'string' ? DOMINIO_PLATAFORMA : 'https://plataforma.agilsolar.com.br') + '/mcp';
  const CMD_CLAUDE_CODE = 'claude mcp add --transport http agil-solar ' + URL_MCP;

  function copiavel(valor, rotulo) {
    return `<div class="iac-copia"><code>${esc(valor)}</code>
      <button type="button" data-copiar="${esc(valor)}" aria-label="Copiar ${esc(rotulo)}"><i data-lucide="copy"></i><span>Copiar</span></button></div>`;
  }

  function guiaConexao() {
    const passos = (itens) => `<ol class="iac-passos">${itens.map((t) => `<li><span>${t}</span></li>`).join('')}</ol>`;
    return `<div class="iac-bloco"><h2>Endereço da plataforma para a IA</h2>${copiavel(URL_MCP, 'endereço')}</div>
      <div class="iac-tabs" role="tablist">
        <button type="button" role="tab" data-aba="claude" aria-selected="true">Claude</button>
        <button type="button" role="tab" data-aba="chatgpt" aria-selected="false">ChatGPT</button>
        <button type="button" role="tab" data-aba="code" aria-selected="false">Claude Code</button>
      </div>
      <div class="iac-aba" data-painel="claude">${passos([
        'No Claude (site ou aplicativo), abra <b>Configurações → Conectores</b>.',
        'Clique em <b>Adicionar conector personalizado</b>.',
        'Nome: <b>Ágil Solar</b>. URL: o endereço acima (botão <b>Copiar</b>).',
        'Clique em <b>Conectar</b>: abre a plataforma, você entra e clica em <b>Permitir</b>.',
        'Num chat, deixe o conector <b>Ágil Solar</b> ligado e peça: <i>"faz um orçamento de 450 kWh para a cliente Maria"</i>.',
      ])}</div>
      <div class="iac-aba" data-painel="chatgpt" hidden>${passos([
        'No ChatGPT, abra <b>Configurações → Apps e conectores → Avançado</b> e ligue o <b>Modo desenvolvedor</b>.',
        'Volte em <b>Apps e conectores</b> e clique em <b>Criar</b>.',
        'Nome: <b>Ágil Solar</b>. URL do servidor MCP: o endereço acima. Autenticação: <b>OAuth</b>.',
        'Confirme e clique em <b>Criar</b>: abre a plataforma, você entra e clica em <b>Permitir</b>.',
        'Num chat novo, escolha o conector <b>Ágil Solar</b> e peça o orçamento.',
      ])}<p class="iac-nota" style="margin-top:8px">Precisa de conta paga do ChatGPT (Plus, Pro ou Business). No Business, o administrador da conta libera o modo desenvolvedor.</p></div>
      <div class="iac-aba" data-painel="code" hidden>
        <p class="iac-nota" style="margin:0 0 8px">1. No terminal, rode:</p>
        ${copiavel(CMD_CLAUDE_CODE, 'comando')}
        <p class="iac-nota" style="margin:10px 0 8px">2. Abra o <b>claude</b>, digite <b>/mcp</b>, escolha <b>agil-solar</b> e <b>Authenticate</b>: abre a plataforma, você entra e clica em <b>Permitir</b>.</p>
      </div>
      <p class="iac-nota">O nome dos menus pode mudar um pouco conforme a versão da IA. A IA só lê os seus dados e cria cliente e proposta; não altera nem apaga nada.</p>`;
  }

  function ligarGuia() {
    app.querySelectorAll('[data-copiar]').forEach((b) => b.addEventListener('click', async () => {
      const valor = b.getAttribute('data-copiar');
      let ok = false;
      try { await navigator.clipboard.writeText(valor); ok = true; } catch (_) {
        const t = document.createElement('textarea'); t.value = valor; document.body.appendChild(t); t.select();
        try { ok = document.execCommand('copy'); } catch (_) {} t.remove();
      }
      const span = b.querySelector('span');
      if (span) { span.textContent = ok ? 'Copiado' : 'Copie à mão'; setTimeout(() => { span.textContent = 'Copiar'; }, 1800); }
    }));
    app.querySelectorAll('.iac-tabs [data-aba]').forEach((b) => b.addEventListener('click', () => {
      const aba = b.getAttribute('data-aba');
      app.querySelectorAll('.iac-tabs [data-aba]').forEach((x) => x.setAttribute('aria-selected', String(x === b)));
      app.querySelectorAll('.iac-aba').forEach((p) => { p.hidden = p.getAttribute('data-painel') !== aba; });
    }));
  }

  // ---------- Conectar sua IA + IAs conectadas ----------
  async function conexoes(sessao) {
    const o = oauth();
    const listar = o && o.listGrants;
    const revogar = o && o.revokeGrant;
    if (!listar || !revogar) {
      telaErro('Navegador desatualizado', 'Atualize a página (Ctrl+F5) e tente de novo.');
      return;
    }
    const eu = await conta().catch(() => null);
    const { data, error } = await listar.call(o);
    if (error) { telaErro('Não deu para carregar', msgErro(error)); return; }
    const lista = Array.isArray(data) ? data : ((data && (data.grants || data.items)) || []);

    const item = (g) => {
      const c = g.client || {};
      const nome = c.name || c.client_name || g.client_name || 'IA';
      const id = c.id || g.client_id || '';
      const quando = g.granted_at || g.created_at;
      const dt = quando ? new Date(quando).toLocaleDateString('pt-BR') : '';
      return `<li><span class="iac-cli">${inicial(nome)}</span>
        <span class="g-txt"><b>${esc(nome)}</b><small>${dt ? 'Conectada em ' + esc(dt) : 'Conectada'}</small></span>
        <button type="button" data-cliente="${esc(id)}">Desconectar</button></li>`;
    };

    render(`<section class="iac-card iac-largo">
      <h1>Conectar sua IA</h1>
      <p class="iac-sub">Claude ou ChatGPT buscando kits e gerando propostas com o seu login.</p>
      ${blocoConta(eu, sessao.user && sessao.user.email)}
      ${guiaConexao()}
      <div class="iac-bloco"><h2>IAs conectadas</h2></div>
      ${lista.length ? `<ul class="iac-grants" style="margin-top:0">${lista.map(item).join('')}</ul>` : '<div class="iac-vazio" style="margin-top:0">Nenhuma IA conectada ainda.</div>'}
      <div class="iac-erro" hidden></div>
      <div style="text-align:center"><a class="iac-link" href="/"><i data-lucide="arrow-left"></i>Voltar para a plataforma</a></div>
    </section>`);

    ligarGuia();
    app.querySelector('[data-acao="trocar"]').addEventListener('click', trocarConta);
    app.querySelectorAll('.iac-grants button').forEach((b) => b.addEventListener('click', async () => {
      if (!await Dialogo.confirmar('Desconectar esta IA? Ela perde o acesso na hora.')) return;
      b.disabled = true;
      const id = b.getAttribute('data-cliente');
      const r = await revogar.call(o, { clientId: id }).catch((e) => ({ error: e }));
      if (r && r.error) {
        const box = app.querySelector('.iac-erro');
        box.textContent = 'Não deu certo: ' + msgErro(r.error);
        box.hidden = false;
        b.disabled = false;
        return;
      }
      conexoes(sessao);
    }));
  }

  async function iniciar() {
    // Sem pedido da IA (abriu o endereço direto): mostra o passo a passo.
    const soGuia = modoConexoes || !authId;
    const { data } = await supabaseClient.auth.getSession();
    const sessao = data && data.session;
    if (!sessao) { irParaLogin(); return; }
    // Conta com 2FA e código ainda não digitado: login completo de novo.
    try {
      const { data: aal } = await supabaseClient.auth.mfa.getAuthenticatorAssuranceLevel();
      if (aal && aal.nextLevel === 'aal2' && aal.currentLevel !== 'aal2') { await trocarConta(); return; }
    } catch (_) {}
    try { sessionStorage.removeItem(CHAVE_VOLTA); } catch (_) {}
    if (soGuia) await conexoes(sessao);
    else await consentimento(sessao);
  }

  iniciar().catch((e) => telaErro('Algo deu errado', msgErro(e)));
})();
