/* =====================================================================
   COMO INSTALAR (5 minutos, uma vez só)
   1. Aperte Ctrl+A e depois Ctrl+C neste documento (copia tudo).
   2. Abra  script.new  no navegador (entre com sua conta Google).
   3. Apague o que estiver escrito lá, aperte Ctrl+V e depois Ctrl+S.
      Dê o nome "ProvedorIA" ao projeto.
   4. Clique em  Implantar > Nova implantação > (engrenagem) App da Web.
        Executar como: Eu
        Quem pode acessar: Qualquer pessoa
      Clique em Implantar e depois em Autorizar acesso (escolha sua conta,
      "Avançado" > "Acessar ProvedorIA" > Permitir).
   5. Copie o link que termina em /exec. Esse é o endereço do sistema.
      Abra no navegador, crie a sua senha e pronto.
   6. Dentro do sistema: Rede / RBs > "Ligar vigia 24h".
   ===================================================================== */
/**
 * ProvedorIA — versão Google (Apps Script).
 * Guarda tudo na planilha "Sistema do Provedor" e abre como site (App da Web).
 * Mesmo modelo do Controle Financeiro: a tela chama as funções daqui por google.script.run
 * (ou pelo site no Netlify, que repassa as chamadas por POST {fn, args}).
 */

var PLANILHA_ID = '1PbR1WXCeRDDotGIeKsgrBe7hXRqbB39yQQxo5gjaru8';
var FUSO = 'America/Sao_Paulo';

// Abas novas criadas pelo sistema (as outras já existem na planilha).
var ABAS_NOVAS = {
  'RBs': ['Nome', 'Endereço (IP ou DNS)', 'Porta', 'HTTPS', 'Usuário', 'Local / POP', 'Status', 'CPU %', 'Memória %',
          'Temperatura', 'Clientes PPPoE', 'Ligada há', 'Versão', 'Placa', 'Última leitura', 'Erro'],
  'Leituras RB': ['Data', 'RB', 'Status', 'CPU %', 'Memória %', 'Temperatura', 'Clientes PPPoE'],
  'Incidentes': ['Data', 'RB', 'Tipo', 'Gravidade', 'Descrição', 'O que fazer', 'Status', 'Resolvido em', 'Chave', 'OS aberta'],
  'Atendimentos': ['Data', 'Telefone', 'Cliente', 'Mensagem do cliente', 'Resposta', 'Quem respondeu'],
  'Registro do assistente': ['Data', 'Ação', 'Detalhe'],
  'Técnicos': ['Nome', 'WhatsApp', 'CPF', 'Ativo', 'Limite em mãos (R$)', 'Observações'],
  'Seriais': ['Serial / MAC', 'Código do produto', 'Produto', 'Situação', 'Técnico', 'Cliente', 'Nº OS', 'Atualizado em', 'Último protocolo'],
  'Pedidos de material': ['Data', 'Técnico', 'Código do produto', 'Produto', 'Quantidade', 'Para que (OS / cliente)', 'Situação', 'Resposta', 'Protocolos'],
  'Compras': ['Nº', 'Data', 'Quem comprou', 'Loja / fornecedor', 'Nº nota / orçamento', 'Valor total (R$)', 'Para onde vai', 'Justificativa', 'Nº OS', 'Cliente', 'Itens', 'Foto da nota', 'Situação', 'Conferido por', 'Resposta', 'Protocolos', 'Despesa lançada'],
  'Conferências': ['Data', 'Técnico', 'Código do produto', 'Produto', 'Sistema diz', 'Contado', 'Diferença', 'Seriais faltando', 'Resultado', 'Protocolos']
};

// Abas que a tela pode ler e gravar.
// Movimentações NÃO entra aqui: o estoque só muda por movimentos assinados (Estoque.gs), nunca por edição.
var ABAS_EDITAVEIS = ['Clientes', 'Faturas', 'Ordens de serviço', 'Estoque', 'Equipamentos',
                      'Despesas', 'Planos', 'RBs', 'Incidentes'];

/* ============================== Entrada web ============================== */

function doGet(e) {
  var html = typeof paginaHtml_ === 'function' ? paginaHtml_() : HtmlService.createHtmlOutputFromFile('Index').getContent();
  if (e && e.parameter && e.parameter.app === 'tecnico') html = html.replace("var MODO = 'escritorio';", "var MODO = 'tecnico';");
  var saida = HtmlService.createHtmlOutput(html);
  return saida
    .setTitle('ProvedorIA')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}

/** POST: chamadas da tela hospedada fora do Google ({fn, args}) ou mensagens do WhatsApp (gateway). */
function doPost(e) {
  var corpo = {};
  try { corpo = JSON.parse((e && e.postData && e.postData.contents) || '{}'); } catch (err) { corpo = {}; }
  if (corpo && corpo.fn) {
    var resposta;
    try {
      if (PUBLICAS.indexOf(corpo.fn) < 0) throw new Error('Função não permitida.');
      var fn = this[corpo.fn];
      if (typeof fn !== 'function') throw new Error('Função inexistente.');
      resposta = { ok: true, data: fn.apply(null, corpo.args || []) };
    } catch (err) {
      resposta = { ok: false, erro: String(err && err.message || err) };
    }
    return ContentService.createTextOutput(JSON.stringify(resposta)).setMimeType(ContentService.MimeType.JSON);
  }
  // Webhook do WhatsApp: ?wa=<token>
  var token = e && e.parameter && e.parameter.wa;
  if (token && token === prop('webhook_token')) {
    try { whatsappEntrada_(corpo); } catch (err) { registrar_('Erro no WhatsApp', String(err)); }
  }
  return ContentService.createTextOutput('{"ok":true}').setMimeType(ContentService.MimeType.JSON);
}

// Funções que a tela pode chamar (todas, menos as de login, exigem o token de acesso).
var PUBLICAS = ['situacaoAcesso', 'criarSenha', 'entrar', 'sair', 'carregarTudo', 'salvarLinha', 'apagarLinha',
  'gerarFaturasDoMes', 'darBaixaFatura', 'concluirOS', 'movimentarEstoque', 'estornarMovimento', 'salvarTecnico',
  'conferirTecnico', 'verificarIntegridade', 'historicoSerial', 'entrarTecnico', 'meuMaterial', 'registrarUsoTecnico', 'pedirMaterial', 'recusarPedido', 'registrarCompra', 'registrarCompraTecnico', 'conferirCompra', 'lerNotaComIA', 'relatorioEstoque', 'salvarRB', 'lerRBAgora',
  'pingPelaRB', 'resolverIncidente', 'perguntarCopiloto', 'escreverMensagem', 'salvarConfig', 'lerConfig',
  'ligarAutomacoes', 'testarAviso', 'simularAtendimento', 'bloquearCliente', 'trocarSenha', 'leiturasDaRB'];

/* ============================== Utilidades ============================== */

function planilha_() { return SpreadsheetApp.openById(PLANILHA_ID); }
function props_() { return PropertiesService.getScriptProperties(); }
function prop(k) { return props_().getProperty(k) || ''; }
function setProp_(k, v) { if (v === null || v === undefined || v === '') props_().deleteProperty(k); else props_().setProperty(k, String(v)); }
function agora_() { return new Date(); }
function fmtData_(d, f) { return Utilities.formatDate(d, FUSO, f || 'dd/MM/yyyy HH:mm'); }
function num_(v) {
  if (typeof v === 'number') return v;
  var s = String(v || '').replace(/[R$\s]/g, '');
  if (s.indexOf(',') >= 0) s = s.replace(/\./g, '').replace(',', '.');
  var n = parseFloat(s);
  return isNaN(n) ? 0 : n;
}
function ehData_(v) { return Object.prototype.toString.call(v) === '[object Date]' && !isNaN(v.getTime()); }
function soDigitos_(s) { return String(s || '').replace(/\D/g, ''); }
function hash_(s) {
  var b = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, s, Utilities.Charset.UTF_8);
  return b.map(function (x) { return ('0' + (x & 255).toString(16)).slice(-2); }).join('');
}
function aleatorio_() { return Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, ''); }

function registrar_(acao, detalhe) {
  try {
    var sh = garantirAba_('Registro do assistente');
    sh.appendRow([agora_(), acao, String(detalhe || '').slice(0, 500)]);
    if (sh.getLastRow() > 3000) sh.deleteRows(2, 500);
  } catch (e) { /* nunca travar por causa do registro */ }
}

function garantirAba_(nome) {
  var ss = planilha_();
  var sh = ss.getSheetByName(nome);
  if (!sh) {
    sh = ss.insertSheet(nome);
    var cab = ABAS_NOVAS[nome];
    if (cab) {
      sh.getRange(1, 1, 1, cab.length).setValues([cab]).setFontWeight('bold')
        .setBackground('#1e3a5f').setFontColor('#ffffff');
      sh.setFrozenRows(1);
    }
  }
  return sh;
}

/** Lê uma aba inteira como lista de objetos {cabeçalho: valor}, com _linha. */
function lerAba_(nome, cru) {
  var sh = nome in ABAS_NOVAS ? garantirAba_(nome) : planilha_().getSheetByName(nome);
  if (!sh) return [];
  var ult = sh.getLastRow(), cols = sh.getLastColumn();
  if (ult < 1 || cols < 1) return [];
  var cab = sh.getRange(1, 1, 1, cols).getDisplayValues()[0];
  if (ult < 2) return [];
  var vals = sh.getRange(2, 1, ult - 1, cols).getValues();
  var lista = [];
  for (var i = 0; i < vals.length; i++) {
    var lin = vals[i], vazio = true, o = { _linha: i + 2 };
    for (var c = 0; c < cab.length; c++) {
      if (!cab[c]) continue;
      var v = lin[c];
      if (ehData_(v) && !cru) v = fmtData_(v, (v.getHours() || v.getMinutes()) ? 'dd/MM/yyyy HH:mm' : 'dd/MM/yyyy');
      if (v !== '' && v !== null) vazio = false;
      o[cab[c]] = v;
    }
    if (!vazio) lista.push(o);
  }
  return lista;
}

/** Converte o que vem da tela: datas "aaaa-mm-dd" ou "dd/mm/aaaa" viram Date; números ficam números. */
function valorParaPlanilha_(v) {
  if (v === null || v === undefined) return '';
  if (typeof v !== 'string') return v;
  var m = v.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (m) return new Date(+m[1], +m[2] - 1, +m[3]);
  m = v.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (m) return new Date(+m[3], +m[2] - 1, +m[1]);
  return v;
}

/** Grava um objeto numa aba: só nas colunas que você preenche (nunca nas colunas com fórmula). */
function gravarObjeto_(nomeAba, linha, obj) {
  var sh = nomeAba in ABAS_NOVAS ? garantirAba_(nomeAba) : planilha_().getSheetByName(nomeAba);
  if (!sh) throw new Error('Aba não encontrada: ' + nomeAba);
  var cols = sh.getLastColumn();
  var cab = sh.getRange(1, 1, 1, cols).getDisplayValues()[0];
  var formulas = sh.getRange(1, 1, 1, cols).getFormulas()[0];
  if (!linha) {
    // primeira linha livre pela 1ª coluna que se preenche
    var colChave = 0;
    while (colChave < cols && formulas[colChave]) colChave++;
    var dados = sh.getRange(1, colChave + 1, Math.max(sh.getLastRow(), 1), 1).getValues();
    linha = dados.length + 1;
    for (var r = dados.length - 1; r >= 1; r--) { if (dados[r][0] === '' || dados[r][0] === null) linha = r + 1; else break; }
  }
  for (var c = 0; c < cab.length; c++) {
    if (formulas[c] || !cab[c] || !(cab[c] in obj)) continue;
    // colunas com fórmula dentro da linha (ex.: Nº da OS) também são preservadas
    var cel = sh.getRange(linha, c + 1);
    if (cel.getFormula()) continue;
    cel.setValue(valorParaPlanilha_(obj[cab[c]]));
  }
  return linha;
}

function comTrava_(fn) {
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try { return fn(); } finally { lock.releaseLock(); }
}

/* ============================== Acesso (senha) ============================== */

function situacaoAcesso() { return { temSenha: !!prop('senha_hash'), nome: nomeProvedor_() }; }

function criarSenha(senha) {
  if (prop('senha_hash')) throw new Error('A senha já foi criada. Use "Entrar".');
  validarSenha_(senha);
  var sal = aleatorio_();
  setProp_('senha_sal', sal);
  setProp_('senha_hash', hash_(sal + senha));
  instalar_();
  return entrar(senha);
}

function validarSenha_(s) { if (!s || String(s).length < 6) throw new Error('A senha precisa ter pelo menos 6 caracteres.'); }

function entrar(senha) {
  var c = CacheService.getScriptCache();
  var erros = +(c.get('erros_login') || 0);
  if (erros >= 8) throw new Error('Muitas tentativas erradas. Espere 10 minutos.');
  if (!prop('senha_hash') || hash_(prop('senha_sal') + senha) !== prop('senha_hash')) {
    c.put('erros_login', String(erros + 1), 600);
    throw new Error('Senha incorreta.');
  }
  var token = aleatorio_();
  c.put('tk_' + token, '1', 21600); // 6 horas
  return { token: token };
}

function sair(token) { CacheService.getScriptCache().remove('tk_' + token); return true; }

function trocarSenha(token, atual, nova) {
  exigir_(token);
  if (hash_(prop('senha_sal') + atual) !== prop('senha_hash')) throw new Error('Senha atual incorreta.');
  validarSenha_(nova);
  var sal = aleatorio_();
  setProp_('senha_sal', sal);
  setProp_('senha_hash', hash_(sal + nova));
  return true;
}

function exigir_(token) {
  if (!token || !CacheService.getScriptCache().get('tk_' + token)) throw new Error('SESSAO_EXPIRADA');
  CacheService.getScriptCache().put('tk_' + token, '1', 21600);
}

/* ============================== Instalação ============================== */

function instalar_() {
  Object.keys(ABAS_NOVAS).forEach(garantirAba_);
  if (!prop('webhook_token')) setProp_('webhook_token', aleatorio_().slice(0, 24));
  var rbs = lerAba_('RBs');
  if (!rbs.length) {
    gravarObjeto_('RBs', null, { 'Nome': 'RB Demonstração', 'Endereço (IP ou DNS)': 'demo', 'Porta': '', 'HTTPS': 'Sim',
      'Usuário': '', 'Local / POP': 'Exemplo — apague quando cadastrar a sua' });
  }
}

/** Rode esta função uma vez pelo editor se quiser criar as abas antes de abrir o site. */
function instalar() { instalar_(); ligarGatilhos_(); return 'Pronto'; }

function ligarGatilhos_() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (['monitorar', 'rotinaDiaria'].indexOf(t.getHandlerFunction()) >= 0) ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('monitorar').timeBased().everyMinutes(5).create();
  ScriptApp.newTrigger('rotinaDiaria').timeBased().atHour(7).everyDays(1).inTimezone(FUSO).create();
}

function ligarAutomacoes(token) {
  exigir_(token);
  instalar_();
  ligarGatilhos_();
  monitorar();
  return 'Monitoramento automático ligado: as RBs são lidas a cada 5 minutos, 24 horas por dia.';
}

/* ============================== Configurações ============================== */

var CONFIG_PADRAO = {
  nome_provedor: '', email_avisos: '', telegram_token: '', telegram_chat: '', whatsapp_url: '', whatsapp_token: '',
  anthropic_key: '', pix_chave: '', whatsapp_dono: '', cpu_alerta: '90', temp_alerta: '70', queda_pppoe_pct: '30', os_apos_min: '15',
  bloqueio_automatico: 'nao', bloqueio_na_rb: 'nao', avisos_email: 'sim',
  estoque_dias_alerta: '7', estoque_dias_bloqueio: '15', estoque_exige_pin: 'sim', estoque_exige_foto: 'sim', estoque_exige_gps: 'nao'
};
var CONFIG_SECRETAS = ['telegram_token', 'whatsapp_token', 'anthropic_key'];

function cfg_(k) { var v = prop('cfg_' + k); return v !== '' ? v : (CONFIG_PADRAO[k] || ''); }

function nomeProvedor_() {
  var n = cfg_('nome_provedor');
  if (n) return n;
  try { return String(planilha_().getSheetByName('Configurações').getRange('B3').getValue() || 'Meu Provedor'); }
  catch (e) { return 'Meu Provedor'; }
}

function lerConfig(token) {
  exigir_(token);
  var o = {};
  Object.keys(CONFIG_PADRAO).forEach(function (k) {
    var v = cfg_(k);
    o[k] = CONFIG_SECRETAS.indexOf(k) >= 0 ? (v ? '••••••' : '') : v;
  });
  o.nome_provedor = nomeProvedor_();
  o.email_dono = Session.getEffectiveUser().getEmail();
  o.webhook = ScriptApp.getService().getUrl() + '?wa=' + prop('webhook_token');
  o.app_tecnico = ScriptApp.getService().getUrl() + '?app=tecnico';
  o.automacao_ligada = ScriptApp.getProjectTriggers().some(function (t) { return t.getHandlerFunction() === 'monitorar'; });
  return o;
}

function salvarConfig(token, novo) {
  exigir_(token);
  Object.keys(novo || {}).forEach(function (k) {
    if (!(k in CONFIG_PADRAO)) return;
    var v = String(novo[k] === null || novo[k] === undefined ? '' : novo[k]).trim();
    if (CONFIG_SECRETAS.indexOf(k) >= 0 && v === '••••••') return; // não mudou
    setProp_('cfg_' + k, v);
  });
  return lerConfig(token);
}

/* ============================== Leitura geral ============================== */

function carregarTudo(token) {
  exigir_(token);
  var d = {
    nome: nomeProvedor_(),
    clientes: lerAba_('Clientes'),
    faturas: lerAba_('Faturas'),
    os: lerAba_('Ordens de serviço'),
    estoque: lerAba_('Estoque'),
    movimentacoes: lerAba_('Movimentações').slice(-500),
    equipamentos: lerAba_('Equipamentos'),
    despesas: lerAba_('Despesas'),
    planos: lerAba_('Planos'),
    rbs: lerAba_('RBs'),
    incidentes: lerAba_('Incidentes').slice(-200),
    atendimentos: lerAba_('Atendimentos').slice(-100),
    registro: lerAba_('Registro do assistente').slice(-60),
    tolerancia: num_(lerConfigPlanilha_('B4')) || 15,
    ia: !!cfg_('anthropic_key'),
    automacao: ScriptApp.getProjectTriggers().some(function (t) { return t.getHandlerFunction() === 'monitorar'; }),
    agora: fmtData_(agora_())
  };
  d.tecnicos = lerAba_('Técnicos');
  d.appTecnico = ScriptApp.getService().getUrl() + '?app=tecnico';
  d.pedidos = lerAba_('Pedidos de material').slice(-100);
  d.compras = lerAba_('Compras').slice(-200);
  d.conferencias = lerAba_('Conferências').slice(-100);
  d.cfgEstoque = { dias_alerta: cfgEst_('estoque_dias_alerta', '7'), dias_bloqueio: cfgEst_('estoque_dias_bloqueio', '15'), exige_pin: cfgEst_('estoque_exige_pin', 'sim'), exige_foto: cfgEst_('estoque_exige_foto', 'sim'), exige_gps: cfgEst_('estoque_exige_gps', 'nao') };
  d.seriais = lerAba_('Seriais');
  d.materialTecnicos = materialComTecnicos_();
  d.alertasEstoque = alertasEstoque_(d.materialTecnicos);
  d.integridade = prop('integridade_ultima') ? JSON.parse(prop('integridade_ultima')) : null;
  d.rbs.forEach(function (r) { var e = estado_(r['Nome']); r._ifs = e.ultimaColeta ? e.ultimaColeta.interfaces : []; });
  return d;
}

function lerConfigPlanilha_(cel) {
  try { return planilha_().getSheetByName('Configurações').getRange(cel).getValue(); } catch (e) { return ''; }
}

function salvarLinha(token, aba, linha, obj) {
  exigir_(token);
  if (ABAS_EDITAVEIS.indexOf(aba) < 0) throw new Error('Aba não permitida.');
  if (aba === 'RBs') throw new Error('Use o cadastro de RB.');
  return comTrava_(function () {
    var l = gravarObjeto_(aba, linha ? +linha : null, obj || {});
    registrar_(linha ? 'Alterou ' + aba : 'Cadastrou em ' + aba, (obj && (obj['Nome'] || obj['Cliente'] || obj['Produto'] || obj['Descrição'] || obj['Descrição do problema'])) || ('linha ' + l));
    return l;
  });
}

function apagarLinha(token, aba, linha) {
  exigir_(token);
  if (ABAS_EDITAVEIS.indexOf(aba) < 0) throw new Error('Aba não permitida.');
  linha = +linha;
  if (linha < 2) throw new Error('Linha inválida.');
  return comTrava_(function () {
    var sh = planilha_().getSheetByName(aba);
    if (aba === 'Estoque') {
      var cod = sh.getRange(linha, 1).getValue();
      if (lerAba_('Movimentações').some(function (m) { return m['Código do produto'] === cod; })) throw new Error('Este produto já tem movimentações e não pode ser apagado.');
    }
    if (aba === 'RBs') { var nome = sh.getRange(linha, 1).getValue(); props_().deleteProperty('rbsenha_' + nome); }
    sh.deleteRow(linha);
    registrar_('Apagou linha de ' + aba, 'linha ' + linha);
    return true;
  });
}

/* ============================== Financeiro ============================== */

function gerarFaturasDoMes(token, competencia) {
  exigir_(token);
  var m = String(competencia || '').match(/^(\d{2})\/(\d{4})$/);
  if (!m) throw new Error('Informe o mês como mm/aaaa.');
  return comTrava_(function () {
    var faturas = lerAba_('Faturas');
    var jaTem = {};
    faturas.forEach(function (f) { if (String(f['Competência (mês/ano)']) === competencia) jaTem[f['Cliente']] = true; });
    var criadas = 0;
    lerAba_('Clientes').forEach(function (c) {
      if (String(c['Status']) !== 'Ativo' || jaTem[c['Nome']]) return;
      var dia = Math.min(Math.max(+c['Dia de vencimento'] || 10, 1), 28);
      gravarObjeto_('Faturas', null, {
        'Competência (mês/ano)': "'" + competencia, 'Cliente': c['Nome'], 'Valor (R$)': num_(c['Valor do plano (R$)']),
        'Vencimento': new Date(+m[2], +m[1] - 1, dia), 'Cancelada': ''
      });
      criadas++;
    });
    registrar_('Gerou faturas', competencia + ': ' + criadas);
    return criadas;
  });
}

function darBaixaFatura(token, linha, valor, forma, data) {
  exigir_(token);
  return comTrava_(function () {
    var sh = planilha_().getSheetByName('Faturas');
    var cliente = sh.getRange(+linha, 2).getValue();
    var v = valor ? num_(valor) : num_(sh.getRange(+linha, 3).getValue());
    gravarObjeto_('Faturas', +linha, { 'Pago em': data || fmtData_(agora_(), 'dd/MM/yyyy'), 'Valor pago (R$)': v, 'Forma de pagamento': forma || 'PIX' });
    SpreadsheetApp.flush();
    // desbloqueia se não sobrou nada vencido
    var aindaDeve = lerAba_('Faturas').some(function (f) { return f['Cliente'] === cliente && f['Situação'] === 'Vencida'; });
    var msg = 'Pagamento registrado.';
    if (!aindaDeve) {
      var cli = lerAba_('Clientes').filter(function (c) { return c['Nome'] === cliente; })[0];
      if (cli && cli['Status'] === 'Bloqueado') {
        gravarObjeto_('Clientes', cli._linha, { 'Status': 'Ativo' });
        msg += ' Cliente desbloqueado.';
        if (cfg_('bloqueio_na_rb') === 'sim' && cli['Login PPPoE']) {
          try { bloquearNaRB_(cli['Login PPPoE'], false); msg += ' Liberado na RB.'; } catch (e) { msg += ' (Não consegui liberar na RB: ' + e.message + ')'; }
        }
      }
    }
    registrar_('Baixa de fatura', cliente + ' ' + v);
    return msg;
  });
}

function bloquearCliente(token, linha, bloquear) {
  exigir_(token);
  return comTrava_(function () {
    var cli = lerAba_('Clientes').filter(function (c) { return c._linha === +linha; })[0];
    if (!cli) throw new Error('Cliente não encontrado.');
    gravarObjeto_('Clientes', cli._linha, { 'Status': bloquear ? 'Bloqueado' : 'Ativo' });
    var msg = bloquear ? 'Cliente marcado como bloqueado.' : 'Cliente liberado.';
    if (cfg_('bloqueio_na_rb') === 'sim' && cli['Login PPPoE']) {
      try { bloquearNaRB_(cli['Login PPPoE'], bloquear); msg += bloquear ? ' Bloqueado na RB.' : ' Liberado na RB.'; }
      catch (e) { msg += ' (RB: ' + e.message + ')'; }
    }
    registrar_(bloquear ? 'Bloqueou cliente' : 'Liberou cliente', cli['Nome']);
    return msg;
  });
}

function concluirOS(token, linha, solucao) {
  exigir_(token);
  return comTrava_(function () {
    gravarObjeto_('Ordens de serviço', +linha, { 'Status': 'Concluída', 'Solução aplicada': solucao || '', 'Concluída em': fmtData_(agora_(), 'dd/MM/yyyy') });
    registrar_('Concluiu OS', 'linha ' + linha);
    return true;
  });
}

// Movimentação de estoque: ver Estoque.gs (controle rígido com técnicos, seriais, PIN, foto e assinatura).

/* ============================== RB MikroTik (API REST do RouterOS 7) ============================== */

function salvarRB(token, linha, rb, senha) {
  exigir_(token);
  if (!rb || !rb['Nome'] || !rb['Endereço (IP ou DNS)']) throw new Error('Informe nome e endereço da RB.');
  return comTrava_(function () {
    var dados = {
      'Nome': rb['Nome'], 'Endereço (IP ou DNS)': String(rb['Endereço (IP ou DNS)']).trim(), 'Porta': rb['Porta'] || '',
      'HTTPS': rb['HTTPS'] === 'Não' ? 'Não' : 'Sim', 'Usuário': rb['Usuário'] || '', 'Local / POP': rb['Local / POP'] || ''
    };
    var l = gravarObjeto_('RBs', linha ? +linha : null, dados);
    if (senha) setProp_('rbsenha_' + dados['Nome'], senha);
    registrar_('Cadastrou RB', dados['Nome']);
    return l;
  });
}

function rbPorNome_(nome) {
  var rb = lerAba_('RBs').filter(function (r) { return r['Nome'] === nome; })[0];
  if (!rb) throw new Error('RB não encontrada: ' + nome);
  return rb;
}

/** Chama a API REST da RB. */
function rbApi_(rb, metodo, caminho, corpo) {
  var end = String(rb['Endereço (IP ou DNS)']).trim();
  if (end === 'demo') return rbDemo_(metodo, caminho, corpo);
  var https = rb['HTTPS'] !== 'Não';
  var porta = rb['Porta'] ? ':' + String(rb['Porta']).trim() : '';
  var url = (https ? 'https://' : 'http://') + end + porta + '/rest' + caminho;
  var op = {
    method: metodo || 'get', muteHttpExceptions: true, validateHttpsCertificates: false, followRedirects: false,
    headers: { Authorization: 'Basic ' + Utilities.base64Encode(String(rb['Usuário']) + ':' + prop('rbsenha_' + rb['Nome'])) }
  };
  if (corpo) { op.contentType = 'application/json'; op.payload = JSON.stringify(corpo); }
  var r;
  try { r = UrlFetchApp.fetch(url, op); }
  catch (e) { throw new Error('Não alcancei a RB (' + end + '). Ela precisa ter IP público com o serviço www-ssl liberado.'); }
  var cod = r.getResponseCode(), txt = r.getContentText();
  if (cod === 401) throw new Error('Usuário ou senha da RB errados.');
  if (cod >= 400) {
    var det = ''; try { det = JSON.parse(txt).detail || JSON.parse(txt).message || ''; } catch (e) {}
    throw new Error('A RB recusou (' + cod + ') ' + det);
  }
  if (!txt) return null;
  try { return JSON.parse(txt); } catch (e) { throw new Error('Resposta estranha da RB. É RouterOS 7 com a API REST?'); }
}

/** "1w2d3h4m5s" → segundos */
function uptimeSeg_(u) {
  var t = { w: 604800, d: 86400, h: 3600, m: 60, s: 1 }, s = 0, m, re = /(\d+)([wdhms])/g;
  while ((m = re.exec(String(u || '')))) s += +m[1] * t[m[2]];
  return s;
}
function uptimeTexto_(seg) {
  var d = Math.floor(seg / 86400), h = Math.floor(seg % 86400 / 3600), m = Math.floor(seg % 3600 / 60);
  return d ? d + 'd ' + h + 'h' : h ? h + 'h ' + m + 'min' : m + 'min';
}

function coletarRB_(rb) {
  var res = rbApi_(rb, 'get', '/system/resource') || {};
  var temp = '';
  try {
    var h = rbApi_(rb, 'get', '/system/health');
    (Array.isArray(h) ? h : []).forEach(function (x) { if (/temperature/.test(x.name) && temp === '') temp = num_(x.value); });
    if (!Array.isArray(h) && h && h.temperature) temp = num_(h.temperature);
  } catch (e) { /* algumas placas não têm sensor */ }
  var ppp = [];
  try { ppp = rbApi_(rb, 'get', '/ppp/active?.proplist=name,address,uptime') || []; } catch (e) { ppp = []; }
  var ifs = [];
  try { ifs = rbApi_(rb, 'get', '/interface?.proplist=name,type,running,disabled,link-downs,comment') || []; } catch (e) { ifs = []; }
  var total = num_(res['total-memory']), livre = num_(res['free-memory']);
  return {
    cpu: num_(res['cpu-load']),
    mem: total ? Math.round((total - livre) / total * 100) : 0,
    temp: temp,
    uptime: uptimeSeg_(res.uptime),
    versao: res.version || '',
    placa: res['board-name'] || '',
    pppoe: ppp.length,
    logins: ppp.map(function (p) { return p.name; }),
    interfaces: ifs.filter(function (i) { return !/^<|pppoe-in/.test(i.name + ' ' + i.type) && i.type !== 'pppoe-in'; })
      .map(function (i) { return { nome: i.name, tipo: i.type, ativa: i.running === 'true' || i.running === true, desligada: i.disabled === 'true' || i.disabled === true, quedas: +i['link-downs'] || 0, comentario: i.comment || '' }; })
  };
}

/** RB de demonstração: dados simulados para ver o sistema funcionando. */
function rbDemo_(metodo, caminho) {
  var t = new Date().getTime() / 60000;
  var base = 120 + Math.round(15 * Math.sin(t / 90));
  if (caminho.indexOf('/system/resource') === 0) return { 'cpu-load': String(12 + Math.round(10 * Math.abs(Math.sin(t / 7)))), 'free-memory': '600000000', 'total-memory': '1073741824', uptime: '12d4h' + Math.floor(t % 60) + 'm', version: '7.16 (stable)', 'board-name': 'CCR2004-1G-12S+2XS' };
  if (caminho.indexOf('/system/health') === 0) return [{ name: 'cpu-temperature', value: String(44 + Math.round(3 * Math.sin(t / 30))), type: 'C' }];
  if (caminho.indexOf('/ppp/active') === 0) { var l = []; for (var i = 0; i < base; i++) l.push({ name: 'cliente' + i, address: '100.64.0.' + (i + 2), uptime: '3h' }); return l; }
  if (caminho.indexOf('/interface') === 0) return [{ name: 'sfp-uplink', type: 'ether', running: 'true', disabled: 'false', 'link-downs': '0' }, { name: 'sfp-olt-centro', type: 'ether', running: 'true', disabled: 'false', 'link-downs': '1' }, { name: 'ether-gerencia', type: 'ether', running: 'true', disabled: 'false', 'link-downs': '0' }];
  if (caminho.indexOf('/tool/ping') === 0) return [{ host: '8.8.8.8', time: '12ms', sent: '1', received: '1' }, { host: '8.8.8.8', time: '11ms', sent: '2', received: '2' }, { host: '8.8.8.8', time: '13ms', sent: '3', received: '3', 'packet-loss': '0', 'avg-rtt': '12ms' }];
  if (caminho.indexOf('/ppp/secret') === 0) return metodo === 'get' ? [{ '.id': '*1', name: 'demo', disabled: 'false' }] : {};
  return [];
}

function lerRBAgora(token, nome) {
  exigir_(token);
  var rb = rbPorNome_(nome);
  var r = verificarRB_(rb);
  return r;
}

function leiturasDaRB(token, nome) {
  exigir_(token);
  var sh = garantirAba_('Leituras RB');
  var ult = sh.getLastRow();
  if (ult < 2) return [];
  var ini = Math.max(2, ult - 1500);
  var v = sh.getRange(ini, 1, ult - ini + 1, 7).getValues();
  return v.filter(function (x) { return x[1] === nome; }).slice(-288).map(function (x) {
    return { t: ehData_(x[0]) ? fmtData_(x[0], 'dd/MM HH:mm') : String(x[0]), cpu: x[3], mem: x[4], temp: x[5], ppp: x[6], st: x[2] };
  });
}

function pingPelaRB(token, nome, alvo) {
  exigir_(token);
  alvo = String(alvo || '').trim();
  if (!/^[a-zA-Z0-9.\-:]{3,100}$/.test(alvo)) throw new Error('Endereço inválido.');
  var rb = rbPorNome_(nome);
  var r = rbApi_(rb, 'post', '/tool/ping', { address: alvo, count: '4' }) || [];
  var ult = r[r.length - 1] || {};
  var recebidos = num_(ult.received), enviados = num_(ult.sent) || r.length;
  return { alvo: alvo, enviados: enviados, recebidos: recebidos, perda: ult['packet-loss'] || (enviados ? Math.round((1 - recebidos / enviados) * 100) : 100), media: ult['avg-rtt'] || '' };
}

function bloquearNaRB_(login, bloquear) {
  var rbs = lerAba_('RBs').filter(function (r) { return r['Usuário'] || r['Endereço (IP ou DNS)'] === 'demo'; });
  var feito = false, ultimoErro = '';
  rbs.forEach(function (rb) {
    if (feito) return;
    try {
      var s = rbApi_(rb, 'get', '/ppp/secret?name=' + encodeURIComponent(login)) || [];
      if (!s.length) return;
      rbApi_(rb, 'patch', '/ppp/secret/' + encodeURIComponent(s[0]['.id']), { disabled: bloquear ? 'true' : 'false' });
      if (bloquear) {
        var a = rbApi_(rb, 'get', '/ppp/active?name=' + encodeURIComponent(login)) || [];
        a.forEach(function (x) { rbApi_(rb, 'delete', '/ppp/active/' + encodeURIComponent(x['.id'])); });
      }
      feito = true;
    } catch (e) { ultimoErro = e.message; }
  });
  if (!feito) throw new Error(ultimoErro || 'Login PPPoE não encontrado em nenhuma RB.');
}

/* ============================== NOC: vigia 24h ============================== */

/** Roda sozinho a cada 5 minutos (gatilho). */
function monitorar() {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(5000)) return;
  try {
    lerAba_('RBs').forEach(function (rb) { try { verificarRB_(rb); } catch (e) { registrar_('Erro ao vigiar ' + rb['Nome'], e.message); } });
    verificarPendencias_();
  } finally { lock.releaseLock(); }
}

function estado_(nome) { try { return JSON.parse(prop('estado_' + nome) || '{}'); } catch (e) { return {}; } }
function salvarEstado_(nome, e) { setProp_('estado_' + nome, JSON.stringify(e)); }

function verificarRB_(rb) {
  var nome = rb['Nome'], est = estado_(nome), c = null, erro = '';
  try { c = coletarRB_(rb); } catch (e) { erro = e.message; }
  var agora = agora_();
  var dados = { 'Última leitura': agora, 'Erro': erro };
  var sh = garantirAba_('Leituras RB');

  if (!c) {
    est.falhas = (est.falhas || 0) + 1;
    dados['Status'] = est.falhas >= 2 ? 'Fora do ar' : 'Instável';
    gravarObjeto_('RBs', rb._linha, dados);
    sh.appendRow([agora, nome, dados['Status'], '', '', '', '']);
    if (est.falhas === 2) abrirIncidente_(nome, 'Fora do ar', 'Crítica', nome + ' não responde há 2 leituras seguidas (' + erro + ').', 'off');
    salvarEstado_(nome, est);
    return { ok: false, erro: erro };
  }

  var cpuLim = num_(cfg_('cpu_alerta')) || 90, tempLim = num_(cfg_('temp_alerta')) || 70;
  if (est.falhas >= 2) resolverIncidentePorChave_(nome, 'off', nome + ' voltou a responder.');
  est.falhas = 0;

  // Reinício
  if (est.uptime && c.uptime < est.uptime - 120) abrirIncidente_(nome, 'Reinício', 'Alta', nome + ' reiniciou (estava ligada há ' + uptimeTexto_(est.uptime) + ').', 'reboot_' + Math.floor(agora.getTime() / 3600000));
  // CPU
  est.cpuAlta = c.cpu >= cpuLim ? (est.cpuAlta || 0) + 1 : 0;
  if (est.cpuAlta === 2) abrirIncidente_(nome, 'CPU alta', 'Alta', 'CPU em ' + c.cpu + '% há 2 leituras.', 'cpu');
  if (c.cpu < cpuLim - 10) resolverIncidentePorChave_(nome, 'cpu', 'CPU normalizou (' + c.cpu + '%).');
  // Memória
  if (c.mem >= 92) abrirIncidente_(nome, 'Memória cheia', 'Média', 'Memória em ' + c.mem + '%.', 'mem');
  else if (c.mem < 85) resolverIncidentePorChave_(nome, 'mem', 'Memória normalizou.');
  // Temperatura
  if (c.temp !== '' && c.temp >= tempLim) abrirIncidente_(nome, 'Temperatura alta', c.temp >= tempLim + 10 ? 'Crítica' : 'Alta', 'Temperatura em ' + c.temp + '°C.', 'temp');
  else if (c.temp !== '' && c.temp < tempLim - 5) resolverIncidentePorChave_(nome, 'temp', 'Temperatura normalizou (' + c.temp + '°C).');
  // Interfaces
  var antes = est.ifs || {};
  var agoraIfs = {};
  c.interfaces.forEach(function (i) {
    if (i.desligada) return;
    agoraIfs[i.nome] = i.ativa;
    if (antes[i.nome] === true && !i.ativa) abrirIncidente_(nome, 'Interface caiu', 'Alta', 'A porta ' + i.nome + (i.comentario ? ' (' + i.comentario + ')' : '') + ' caiu.', 'if_' + i.nome);
    if (antes[i.nome] === false && i.ativa) resolverIncidentePorChave_(nome, 'if_' + i.nome, 'A porta ' + i.nome + ' voltou.');
  });
  est.ifs = agoraIfs;
  // Queda em massa de PPPoE
  var hist = est.hist || [];
  var media = hist.length ? hist.reduce(function (a, b) { return a + b; }, 0) / hist.length : 0;
  var pct = num_(cfg_('queda_pppoe_pct')) || 30;
  if (media >= 10 && c.pppoe < media * (1 - pct / 100)) {
    var perdidos = (est.logins || []).filter(function (l) { return c.logins.indexOf(l) < 0; });
    var regiao = regiaoDaQueda_(perdidos);
    abrirIncidente_(nome, 'Queda de clientes', 'Crítica',
      'Clientes conectados caíram de ' + Math.round(media) + ' para ' + c.pppoe + ' (' + perdidos.length + ' desconectaram).' + (regiao ? ' Região mais afetada: ' + regiao + '.' : ''), 'ppp', regiao);
    est.base = est.base || Math.round(media);
  } else {
    if (est.base && c.pppoe >= est.base * 0.9) { resolverIncidentePorChave_(nome, 'ppp', 'Clientes voltaram a conectar (' + c.pppoe + ').'); est.base = 0; }
    hist.push(c.pppoe);
    if (hist.length > 6) hist.shift();
  }
  est.hist = hist;
  est.uptime = c.uptime;
  est.logins = c.logins.slice(0, 3000);

  dados['Status'] = 'Online';
  dados['CPU %'] = c.cpu; dados['Memória %'] = c.mem; dados['Temperatura'] = c.temp; dados['Clientes PPPoE'] = c.pppoe;
  dados['Ligada há'] = uptimeTexto_(c.uptime); dados['Versão'] = c.versao; dados['Placa'] = c.placa;
  gravarObjeto_('RBs', rb._linha, dados);
  sh.appendRow([agora, nome, 'Online', c.cpu, c.mem, c.temp, c.pppoe]);
  if (sh.getLastRow() > 20000) sh.deleteRows(2, 4000);
  // guarda as interfaces para a tela
  est.ultimaColeta = { interfaces: c.interfaces, quando: fmtData_(agora) };
  salvarEstado_(nome, est);
  return { ok: true, coleta: { cpu: c.cpu, mem: c.mem, temp: c.temp, pppoe: c.pppoe, uptime: uptimeTexto_(c.uptime), versao: c.versao, placa: c.placa, interfaces: c.interfaces } };
}

/** Descobre o bairro / equipamento com mais clientes caídos. */
function regiaoDaQueda_(loginsPerdidos) {
  if (!loginsPerdidos.length) return '';
  var porLogin = {};
  lerAba_('Clientes').forEach(function (c) { if (c['Login PPPoE']) porLogin[String(c['Login PPPoE'])] = c; });
  var cont = {}, achados = 0;
  loginsPerdidos.forEach(function (l) {
    var c = porLogin[l]; if (!c) return; achados++;
    var k = (c['Equipamento'] ? c['Equipamento'] + ' / ' : '') + (c['Bairro'] || '');
    cont[k] = (cont[k] || 0) + 1;
  });
  var melhor = '', max = 0;
  Object.keys(cont).forEach(function (k) { if (cont[k] > max) { max = cont[k]; melhor = k; } });
  return achados && max / achados >= 0.6 ? melhor : '';
}

var O_QUE_FAZER = {
  'Fora do ar': 'Verifique energia e nobreak do POP, o link até a RB e se o IP público mudou. Se não voltar em 15 minutos, mande o técnico.',
  'Reinício': 'Veja em /log se foi falta de energia ou travamento. Reinícios repetidos: troque a fonte ou atualize o RouterOS.',
  'CPU alta': 'Confira em /tool torch se há ataque ou tráfego anormal e as regras de firewall/fila mais pesadas.',
  'Memória cheia': 'Veja conexões em excesso em /ip firewall connection e scripts travados. Programe um reinício fora do horário de pico.',
  'Temperatura alta': 'Verifique ventilação e ar-condicionado do POP e a ventoinha do equipamento.',
  'Interface caiu': 'Verifique o cabo/fibra e o módulo SFP dessa porta e o equipamento do outro lado.',
  'Queda de clientes': 'Provável problema na OLT, splitter ou fibra da região indicada. Mande o técnico e avise os clientes da região.'
};

function abrirIncidente_(rb, tipo, gravidade, descricao, chaveCurta, regiao) {
  var chave = rb + '|' + chaveCurta;
  var aberto = lerAba_('Incidentes').some(function (i) { return i['Chave'] === chave && i['Status'] === 'Aberto'; });
  if (aberto) return;
  var oque = O_QUE_FAZER[tipo] || '';
  var analise = analisarComIA_(rb, tipo, descricao);
  if (analise) oque = analise;
  gravarObjeto_('Incidentes', null, { 'Data': agora_(), 'RB': rb, 'Tipo': tipo, 'Gravidade': gravidade, 'Descrição': descricao, 'O que fazer': oque, 'Status': 'Aberto', 'Chave': chave });
  registrar_('Abriu incidente', rb + ': ' + tipo);
  avisarDono_('🚨 ' + tipo + ' — ' + rb, descricao + '\n\nO que fazer: ' + oque + (regiao ? '\n\nRegião: ' + regiao : ''));
}

function resolverIncidentePorChave_(rb, chaveCurta, texto) {
  var chave = rb + '|' + chaveCurta;
  lerAba_('Incidentes').forEach(function (i) {
    if (i['Chave'] === chave && i['Status'] === 'Aberto') {
      gravarObjeto_('Incidentes', i._linha, { 'Status': 'Resolvido', 'Resolvido em': agora_() });
      registrar_('Incidente resolvido', rb + ': ' + i['Tipo']);
      avisarDono_('✅ Normalizado — ' + rb, texto);
    }
  });
}

function resolverIncidente(token, linha) {
  exigir_(token);
  gravarObjeto_('Incidentes', +linha, { 'Status': 'Resolvido', 'Resolvido em': agora_() });
  registrar_('Resolveu incidente manualmente', 'linha ' + linha);
  return true;
}

/** Abre OS urgente se um incidente grave continuar aberto. */
function verificarPendencias_() {
  var min = num_(cfg_('os_apos_min')) || 15;
  lerAba_('Incidentes').forEach(function (i) {
    if (i['Status'] !== 'Aberto' || i['OS aberta'] || ['Crítica', 'Alta'].indexOf(i['Gravidade']) < 0) return;
    var m = String(i['Data']).match(/(\d{2})\/(\d{2})\/(\d{4}) (\d{2}):(\d{2})/);
    if (!m) return;
    var d = new Date(+m[3], +m[2] - 1, +m[1], +m[4], +m[5]);
    if ((agora_() - d) / 60000 < min) return;
    gravarObjeto_('Ordens de serviço', null, {
      'Cliente': 'REDE — ' + i['RB'], 'Tipo': 'Reparo', 'Prioridade': 'Urgente', 'Status': 'Aberta', 'Data de abertura': agora_(),
      'Descrição do problema': '[Aberta pelo assistente] ' + i['Tipo'] + ': ' + i['Descrição'] + ' — ' + i['O que fazer']
    });
    gravarObjeto_('Incidentes', i._linha, { 'OS aberta': 'Sim' });
    registrar_('Abriu OS urgente', i['RB'] + ': ' + i['Tipo']);
    avisarDono_('🛠️ OS urgente aberta — ' + i['RB'], i['Tipo'] + ' continua há mais de ' + min + ' minutos.');
  });
}

/** Todo dia às 7h: bloqueio automático (se ligado) e resumo do dia. */
function rotinaDiaria() {
  var tol = num_(lerConfigPlanilha_('B4')) || 15, bloqueados = [];
  if (cfg_('bloqueio_automatico') === 'sim') {
    var atraso = {};
    lerAba_('Faturas').forEach(function (f) { if (f['Situação'] === 'Vencida' && num_(f['Dias em atraso']) > tol) atraso[f['Cliente']] = true; });
    lerAba_('Clientes').forEach(function (c) {
      if (c['Status'] !== 'Ativo' || !atraso[c['Nome']]) return;
      gravarObjeto_('Clientes', c._linha, { 'Status': 'Bloqueado' });
      if (cfg_('bloqueio_na_rb') === 'sim' && c['Login PPPoE']) { try { bloquearNaRB_(c['Login PPPoE'], true); } catch (e) {} }
      bloqueados.push(c['Nome']);
    });
  }
  var r = resumo_();
  try { verificarIntegridade_(); var ae = alertasEstoque_(); if (ae.length) r += '\n\nESTOQUE:\n' + ae.map(function (a) { return '• ' + a.texto; }).join('\n'); } catch (e) { r += '\n\n(Erro ao conferir estoque: ' + e.message + ')'; }
  avisarDono_('☀️ Bom dia — resumo do ' + nomeProvedor_(), r + (bloqueados.length ? '\n\nBloqueados hoje por atraso: ' + bloqueados.join(', ') : ''));
}

function resumo_() {
  var cli = lerAba_('Clientes'), fat = lerAba_('Faturas'), os = lerAba_('Ordens de serviço'), inc = lerAba_('Incidentes'), est = lerAba_('Estoque');
  var ativos = cli.filter(function (c) { return c['Status'] === 'Ativo'; }).length;
  var venc = fat.filter(function (f) { return f['Situação'] === 'Vencida'; });
  var abertos = os.filter(function (o) { return o['Status'] !== 'Concluída' && o['Status'] !== 'Cancelada'; }).length;
  var incAb = inc.filter(function (i) { return i['Status'] === 'Aberto'; }).length;
  var comprar = est.filter(function (e) { return num_(e['Comprar (quantidade sugerida)']) > 0; }).map(function (e) { return e['Produto']; });
  var risco = cli.filter(function (c) { return c['Risco de perder o cliente'] === 'Alto'; }).length;
  return 'Clientes ativos: ' + ativos + '\nFaturas vencidas: ' + venc.length + ' (R$ ' + venc.reduce(function (a, f) { return a + num_(f['Valor (R$)']); }, 0).toFixed(2).replace('.', ',') + ')' +
    '\nOS em aberto: ' + abertos + '\nIncidentes de rede abertos: ' + incAb + '\nClientes com risco alto de cancelar: ' + risco +
    (comprar.length ? '\nComprar: ' + comprar.join(', ') : '');
}

/* ============================== Avisos ============================== */

function avisarDono_(titulo, texto) {
  var enviados = [];
  if (cfg_('telegram_token') && cfg_('telegram_chat')) {
    try {
      UrlFetchApp.fetch('https://api.telegram.org/bot' + cfg_('telegram_token') + '/sendMessage', {
        method: 'post', contentType: 'application/json', muteHttpExceptions: true,
        payload: JSON.stringify({ chat_id: cfg_('telegram_chat'), text: titulo + '\n\n' + texto })
      });
      enviados.push('Telegram');
    } catch (e) {}
  }
  if (cfg_('avisos_email') === 'sim') {
    try {
      var para = cfg_('email_avisos') || Session.getEffectiveUser().getEmail();
      if (para && MailApp.getRemainingDailyQuota() > 5) { MailApp.sendEmail(para, titulo, texto); enviados.push('e-mail'); }
    } catch (e) {}
  }
  if (cfg_('whatsapp_url') && cfg_('whatsapp_dono')) {
    try { enviarWhatsApp_(cfg_('whatsapp_dono'), titulo + '\n\n' + texto); enviados.push('WhatsApp'); } catch (e) {}
  }
  return enviados;
}

function testarAviso(token) {
  exigir_(token);
  var e = avisarDono_('🔔 Teste do ProvedorIA', 'Se você recebeu esta mensagem, os avisos do assistente estão funcionando.');
  return e.length ? 'Aviso enviado por: ' + e.join(', ') + '.' : 'Nenhum canal de aviso ligado. Ligue o e-mail ou configure o Telegram.';
}

function enviarWhatsApp_(telefone, texto) {
  var url = cfg_('whatsapp_url');
  if (!url) throw new Error('WhatsApp não configurado.');
  var r = UrlFetchApp.fetch(url, {
    method: 'post', contentType: 'application/json', muteHttpExceptions: true,
    headers: cfg_('whatsapp_token') ? { apikey: cfg_('whatsapp_token'), Authorization: 'Bearer ' + cfg_('whatsapp_token') } : {},
    payload: JSON.stringify({ number: '55' + soDigitos_(telefone).replace(/^55/, ''), to: soDigitos_(telefone), text: texto, message: texto })
  });
  if (r.getResponseCode() >= 400) throw new Error('Gateway respondeu ' + r.getResponseCode());
}

/* ============================== IA (Claude) ============================== */

function chamarClaude_(sistema, mensagem, maxTokens) {
  var key = cfg_('anthropic_key');
  if (!key) return '';
  var r = UrlFetchApp.fetch('https://api.anthropic.com/v1/messages', {
    method: 'post', contentType: 'application/json', muteHttpExceptions: true,
    headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01' },
    payload: JSON.stringify({ model: 'claude-opus-5-5', max_tokens: maxTokens || 1200, system: sistema, messages: [{ role: 'user', content: mensagem }] })
  });
  if (r.getResponseCode() >= 400) { registrar_('Erro na IA', r.getResponseCode() + ' ' + r.getContentText().slice(0, 200)); return ''; }
  var j = JSON.parse(r.getContentText());
  return (j.content || []).filter(function (b) { return b.type === 'text'; }).map(function (b) { return b.text; }).join('\n').trim();
}

function analisarComIA_(rb, tipo, descricao) {
  try {
    return chamarClaude_('Você é o analista de NOC de um provedor de internet com RBs MikroTik. Responda em português, em no máximo 3 frases curtas e práticas, o que o técnico deve verificar primeiro.',
      'RB: ' + rb + '\nProblema: ' + tipo + '\nDetalhes: ' + descricao, 300);
  } catch (e) { return ''; }
}

function perguntarCopiloto(token, pergunta) {
  exigir_(token);
  var contexto = resumo_();
  var rbs = lerAba_('RBs').map(function (r) { return r['Nome'] + ': ' + r['Status'] + ', CPU ' + r['CPU %'] + '%, ' + r['Clientes PPPoE'] + ' clientes'; }).join('\n');
  var inc = lerAba_('Incidentes').filter(function (i) { return i['Status'] === 'Aberto'; }).map(function (i) { return i['RB'] + ': ' + i['Tipo'] + ' — ' + i['Descrição']; }).join('\n');
  var venc = lerAba_('Faturas').filter(function (f) { return f['Situação'] === 'Vencida'; }).slice(0, 40).map(function (f) { return f['Cliente'] + ' R$' + num_(f['Valor (R$)']) + ' (' + f['Dias em atraso'] + ' dias)'; }).join('\n');
  var risco = lerAba_('Clientes').filter(function (c) { return c['Risco de perder o cliente'] === 'Alto'; }).slice(0, 30).map(function (c) { return c['Nome'] + ' — ' + c['Ação sugerida']; }).join('\n');
  var resp = chamarClaude_('Você é o copiloto do dono de um provedor de internet. Responda em português simples, direto e curto, usando só os dados fornecidos. Se não houver dado, diga isso.',
    'DADOS DE AGORA (' + fmtData_(agora_()) + ')\n' + contexto + '\n\nRBs:\n' + rbs + '\n\nIncidentes abertos:\n' + (inc || 'nenhum') +
    '\n\nFaturas vencidas:\n' + (venc || 'nenhuma') + '\n\nClientes com risco alto:\n' + (risco || 'nenhum') + '\n\nPERGUNTA: ' + pergunta, 1200);
  if (resp) return resp;
  return '(Modo sem IA: coloque a chave da Anthropic em Configurações para conversar livremente.)\n\nResumo de agora:\n' + contexto +
    (inc ? '\n\nIncidentes abertos:\n' + inc : '') + (risco ? '\n\nClientes com risco alto:\n' + risco : '');
}

function escreverMensagem(token, objetivo, nome) {
  exigir_(token);
  var r = chamarClaude_('Escreva uma mensagem curta de WhatsApp, em português, educada e clara, de um provedor de internet para cliente. Sem emojis em excesso. Use {nome} onde vai o primeiro nome do cliente.',
    'Provedor: ' + nomeProvedor_() + '\nObjetivo da mensagem: ' + objetivo, 400);
  return r || 'Olá {nome}! Aqui é do ' + nomeProvedor_() + '. ' + objetivo;
}

/* ============================== Atendente de WhatsApp ============================== */

function whatsappEntrada_(corpo) {
  // Evolution API, Z-API ou genérico
  var tel = '', texto = '';
  var d = corpo.data || corpo;
  if (d.key && d.key.fromMe) return;
  if (corpo.fromMe) return;
  tel = (d.key && d.key.remoteJid) || corpo.phone || corpo.from || corpo.telefone || '';
  texto = (d.message && (d.message.conversation || (d.message.extendedTextMessage && d.message.extendedTextMessage.text))) ||
          (corpo.text && (corpo.text.message || corpo.text)) || corpo.message || corpo.texto || '';
  tel = soDigitos_(String(tel).split('@')[0]);
  if (!tel || !texto || typeof texto !== 'string') return;
  var resp = responderCliente_(tel, texto);
  if (resp) enviarWhatsApp_(tel, resp);
}

function clientePorTelefone_(tel) {
  var fim = soDigitos_(tel).slice(-8);
  return lerAba_('Clientes').filter(function (c) { return soDigitos_(c['WhatsApp']).slice(-8) === fim && fim.length === 8; })[0] || null;
}

function responderCliente_(tel, texto) {
  var c = clientePorTelefone_(tel), t = String(texto).toLowerCase(), resp = '';
  var primeiro = c ? String(c['Nome']).split(' ')[0] : '';
  if (!c) {
    var cpf = soDigitos_(texto);
    if (cpf.length === 11 || cpf.length === 14) {
      c = lerAba_('Clientes').filter(function (x) { return soDigitos_(x['CPF/CNPJ']) === cpf; })[0];
      if (c) { primeiro = String(c['Nome']).split(' ')[0]; resp = 'Obrigado, ' + primeiro + '! Encontrei seu cadastro. Como posso ajudar?\n1 - Segunda via / PIX\n2 - Estou sem internet\n3 - Falar com atendente'; }
    }
    if (!resp) resp = 'Olá! Aqui é o atendimento do ' + nomeProvedor_() + '. Não encontrei seu número no cadastro. Por favor, envie o CPF do titular.';
  } else if (/^\s*1\s*$|boleto|fatura|pix|segunda via|pagar|pagamento/.test(t)) {
    var abertas = lerAba_('Faturas').filter(function (f) { return f['Cliente'] === c['Nome'] && (f['Situação'] === 'Vencida' || f['Situação'] === 'A vencer'); });
    resp = abertas.length ? primeiro + ', suas faturas em aberto:\n' + abertas.map(function (f) { return '• ' + f['Competência (mês/ano)'] + ': R$ ' + num_(f['Valor (R$)']).toFixed(2).replace('.', ',') + ' — vence ' + f['Vencimento'] + (f['Situação'] === 'Vencida' ? ' (vencida)' : ''); }).join('\n') +
      (cfg_('pix_chave') ? '\n\nChave PIX: ' + cfg_('pix_chave') + '\nDepois de pagar, mande o comprovante aqui.' : '\n\nUm atendente vai te enviar o PIX.')
      : primeiro + ', você não tem nenhuma fatura em aberto. 😊';
  } else if (/^\s*2\s*$|sem internet|caiu|lenta|lento|não funciona|nao funciona|sem sinal/.test(t)) {
    var inc = lerAba_('Incidentes').filter(function (i) { return i['Status'] === 'Aberto' && i['Tipo'] === 'Queda de clientes'; })[0];
    if (c['Status'] === 'Bloqueado') resp = primeiro + ', sua internet está bloqueada por pendência financeira. Digite 1 para ver as faturas. Após o pagamento a liberação é automática.';
    else if (inc) resp = primeiro + ', estamos com uma instabilidade na rede da região e a equipe já está trabalhando. Avisaremos assim que normalizar. Desculpe o transtorno!';
    else {
      gravarObjeto_('Ordens de serviço', null, { 'Cliente': c['Nome'], 'Tipo': 'Reparo', 'Prioridade': 'Alta', 'Status': 'Aberta', 'Data de abertura': agora_(), 'Descrição do problema': '[WhatsApp] ' + texto });
      resp = primeiro + ', a rede está normal na sua região. Tente desligar o roteador e a ONU da tomada por 30 segundos. Se não voltar, já abri um chamado e um técnico vai falar com você.';
    }
  } else if (/^\s*3\s*$|atendente|humano|pessoa/.test(t)) {
    resp = 'Certo, ' + primeiro + '! Um atendente vai te responder em breve.';
    avisarDono_('💬 Cliente pediu atendente', c['Nome'] + ' (' + tel + '): ' + texto);
  } else {
    resp = 'Olá, ' + primeiro + '! Como posso ajudar?\n1 - Segunda via / PIX\n2 - Estou sem internet\n3 - Falar com atendente';
  }
  garantirAba_('Atendimentos').appendRow([agora_(), tel, c ? c['Nome'] : '', String(texto).slice(0, 500), resp, 'Assistente']);
  return resp;
}

function simularAtendimento(token, telefone, texto) {
  exigir_(token);
  return responderCliente_(telefone, texto);
}

/**
 * ProvedorIA — Estoque com controle rígido.
 *
 * Regras:
 *  - Cada peça tem dono o tempo todo: Almoxarifado, Com técnico (nome), Instalado (cliente + OS), Defeito, Perdido.
 *  - O estoque só muda por MOVIMENTOS. Movimento não se edita nem se apaga: corrige-se com ESTORNO (com motivo).
 *  - Cada movimento recebe protocolo sequencial e uma ASSINATURA encadeada (SHA-256 do movimento + assinatura
 *    anterior). Se alguém mexer ou apagar uma linha direto na planilha, a verificação de integridade acusa.
 *  - Retirada e devolução só com o PIN do técnico (assinatura dele). Produtos com serial: um serial por unidade,
 *    e o serial precisa estar no lugar certo (não dá para retirar o que não está no almoxarifado, nem instalar o
 *    que não está com o técnico).
 *  - Instalação (uso no cliente) exige cliente e nº da OS; para produto com serial, foto obrigatória.
 *  - Técnico com material parado há muitos dias ou acima do limite em R$ fica bloqueado para novas retiradas.
 *  - Perda, defeito, ajuste e estorno avisam o dono na hora.
 */

var MOV_COLUNAS_EXTRAS = ['Técnico', 'Nº OS', 'Protocolo', 'Registrado por', 'Confirmação', 'Foto', 'Localização', 'Assinatura'];

// Efeito de cada tipo no saldo do técnico (o efeito no almoxarifado vem das fórmulas da aba Estoque).
var SINAL_TECNICO = { 'Saída': 1, 'Devolução': -1, 'Uso no cliente': -1, 'Perda': -1, 'Estorno de uso': 1, 'Estorno de perda': 1 };

function cfgEst_(k, padrao) { var v = prop('cfg_' + k); return v !== '' ? v : padrao; }

function garantirColunasMov_() {
  var sh = planilha_().getSheetByName('Movimentações');
  var cols = sh.getLastColumn();
  var cab = sh.getRange(1, 1, 1, cols).getDisplayValues()[0];
  MOV_COLUNAS_EXTRAS.forEach(function (h) {
    if (cab.indexOf(h) < 0) { cols++; sh.getRange(1, cols).setValue(h); cab.push(h); }
  });
  var est = planilha_().getSheetByName('Estoque');
  var cabE = est.getRange(1, 1, 1, est.getLastColumn()).getDisplayValues()[0];
  if (cabE.indexOf('Controle por serial') < 0) est.getRange(1, cabE.length + 1).setValue('Controle por serial');
  garantirAba_('Técnicos'); garantirAba_('Seriais'); garantirAba_('Conferências');
  return sh;
}

function produto_(codigo) {
  var p = lerAba_('Estoque').filter(function (e) { return String(e['Código']) === String(codigo); })[0];
  if (!p) throw new Error('Produto não cadastrado: ' + codigo);
  return p;
}
function ehSeriado_(p) {
  var v = String(p['Controle por serial'] || '');
  if (v) return v === 'Sim';
  return ['ONU', 'Roteador'].indexOf(String(p['Categoria'])) >= 0;
}
function tecnico_(nome) {
  var t = lerAba_('Técnicos').filter(function (x) { return String(x['Nome']).toLowerCase() === String(nome || '').trim().toLowerCase(); })[0];
  if (!t) throw new Error('Técnico não cadastrado: ' + nome);
  if (String(t['Ativo']) === 'Não') throw new Error('Técnico ' + t['Nome'] + ' está inativo.');
  return t;
}
function listaSeriais_(s) {
  return String(s || '').split(/[\n,;]+/).map(function (x) { return x.trim().toUpperCase(); }).filter(function (x) { return x; });
}
function textoSeguro_(s) { // força texto (não deixa a planilha transformar "00123" em 123)
  s = String(s === null || s === undefined ? '' : s).trim();
  return /^[=+\-@]/.test(s) || /^[\d.,\s]+$/.test(s) ? (s ? "'" + s : '') : s;
}

/* ---------- PIN do técnico ---------- */

function chavePin_(nome) { return 'pin_' + hash_(String(nome).trim().toLowerCase()).slice(0, 32); }

function salvarTecnico(token, linha, t, pin) {
  exigir_(token);
  if (!t || !t['Nome']) throw new Error('Informe o nome do técnico.');
  return comTrava_(function () {
    garantirColunasMov_();
    var existe = lerAba_('Técnicos').filter(function (x) { return String(x['Nome']).toLowerCase() === String(t['Nome']).trim().toLowerCase(); })[0];
    if (existe && (!linha || existe._linha !== +linha)) throw new Error('Já existe um técnico com esse nome.');
    if (!linha && !pin) throw new Error('Crie o PIN do técnico (4 a 6 números). Ele usa o PIN para assinar as retiradas.');
    if (pin) {
      if (!/^\d{4,6}$/.test(String(pin))) throw new Error('O PIN precisa ter de 4 a 6 números.');
      var sal = aleatorio_().slice(0, 16);
      setProp_(chavePin_(t['Nome']), sal + ':' + hash_(sal + pin));
    }
    var l = gravarObjeto_('Técnicos', linha ? +linha : null, {
      'Nome': String(t['Nome']).trim(), 'WhatsApp': textoSeguro_(t['WhatsApp']), 'CPF': textoSeguro_(t['CPF']),
      'Ativo': t['Ativo'] === 'Não' ? 'Não' : 'Sim', 'Limite em mãos (R$)': num_(t['Limite em mãos (R$)']), 'Observações': t['Observações'] || ''
    });
    registrar_(linha ? 'Alterou técnico' : 'Cadastrou técnico', t['Nome'] + (pin ? ' (PIN definido)' : ''));
    return l;
  });
}

function conferirPin_(nome, pin) {
  var c = CacheService.getScriptCache(), k = 'errpin_' + chavePin_(nome);
  var erros = +(c.get(k) || 0);
  if (erros >= 5) throw new Error('PIN do técnico bloqueado por 15 minutos (muitas tentativas erradas).');
  var g = prop(chavePin_(nome));
  if (!g) throw new Error('O técnico ' + nome + ' ainda não tem PIN. Cadastre em Estoque → Técnicos.');
  var p = g.split(':');
  if (hash_(p[0] + String(pin || '')) !== p[1]) {
    c.put(k, String(erros + 1), 900);
    throw new Error('PIN do técnico incorreto.');
  }
  c.remove(k);
}

/* ---------- Saldos ---------- */

function movimentos_() { return lerAba_('Movimentações', true); } // datas cruas (com segundos) para conferir a assinatura
function paraTela_(lista) { return lista.map(function (m) { var o = {}; Object.keys(m).forEach(function (k) { o[k] = ehData_(m[k]) ? fmtData_(m[k]) : m[k]; }); return o; }); }

/** Material nas mãos de cada técnico: { nome: { itens: {codigo: {qtd, desde, valor}}, valor, seriais: [] } } */
function materialComTecnicos_() {
  var est = {}; lerAba_('Estoque').forEach(function (e) { est[e['Código']] = e; });
  var r = {};
  movimentos_().forEach(function (m) {
    var t = m['Técnico'], s = SINAL_TECNICO[m['Tipo']];
    if (!t || !s) return;
    var cod = String(m['Código do produto']);
    r[t] = r[t] || { itens: {}, valor: 0, seriais: [] };
    var it = r[t].itens[cod] = r[t].itens[cod] || { qtd: 0, fila: [], produto: (est[cod] || {})['Produto'] || cod, unidade: (est[cod] || {})['Unidade'] || '' };
    var q = num_(m['Quantidade']);
    it.qtd += s * q;
    if (s > 0) it.fila.push({ d: m['Data'], q: q });
    else { var tira = q; while (tira > 0 && it.fila.length) { var f = it.fila[0]; if (f.q <= tira) { tira -= f.q; it.fila.shift(); } else { f.q -= tira; tira = 0; } } }
  });
  var hoje = agora_();
  Object.keys(r).forEach(function (t) {
    var tot = 0;
    Object.keys(r[t].itens).forEach(function (cod) {
      var it = r[t].itens[cod];
      if (it.qtd <= 0) { delete r[t].itens[cod]; return; }
      it.desde = it.fila.length ? it.fila[0].d : '';
      it.dias = it.desde ? Math.floor((hoje - dataDe_(it.desde)) / 864e5) : 0;
      it.valor = it.qtd * num_((est[cod] || {})['Custo unitário (R$)']);
      delete it.fila;
      tot += it.valor;
    });
    r[t].valor = tot;
  });
  lerAba_('Seriais').forEach(function (s) { if (s['Situação'] === 'Com técnico' && r[s['Técnico']]) r[s['Técnico']].seriais.push(String(s['Serial / MAC'])); });
  return r;
}

function dataDe_(v) {
  if (ehData_(v)) return v;
  var m = String(v || '').match(/(\d{2})\/(\d{2})\/(\d{4})(?: (\d{2}):(\d{2}))?/);
  return m ? new Date(+m[3], +m[2] - 1, +m[1], +(m[4] || 0), +(m[5] || 0)) : new Date(0);
}

function saldoAlmox_(codigo) { return num_(produto_(codigo)['Saldo atual']); }

/** Lista de problemas do estoque para o painel e o resumo do dia. */
function alertasEstoque_(mt) {
  mt = mt || materialComTecnicos_();
  var a = [], diasAlerta = num_(cfgEst_('estoque_dias_alerta', '7')), diasBloq = num_(cfgEst_('estoque_dias_bloqueio', '15'));
  var tecs = {}; lerAba_('Técnicos').forEach(function (t) { tecs[t['Nome']] = t; });
  Object.keys(mt).forEach(function (t) {
    Object.keys(mt[t].itens).forEach(function (cod) {
      var it = mt[t].itens[cod];
      if (it.dias >= diasAlerta) a.push({ nivel: it.dias >= diasBloq ? 'er' : 'al', texto: t + ' está com ' + it.qtd + ' ' + it.unidade + ' de ' + it.produto + ' há ' + it.dias + ' dias sem dar baixa' + (it.dias >= diasBloq ? ' (bloqueado para novas retiradas)' : '') });
    });
    var lim = num_((tecs[t] || {})['Limite em mãos (R$)']);
    if (lim && mt[t].valor > lim) a.push({ nivel: 'er', texto: t + ' está com R$ ' + mt[t].valor.toFixed(2) + ' em material (limite R$ ' + lim.toFixed(2) + ')' });
  });
  var semana = agora_().getTime() - 7 * 864e5;
  movimentos_().forEach(function (m) {
    if (m['Tipo'] === 'Perda' && dataDe_(m['Data']).getTime() >= semana) a.push({ nivel: 'er', texto: 'Perda/defeito: ' + m['Quantidade'] + ' x ' + m['Produto'] + (m['Técnico'] ? ' com ' + m['Técnico'] : '') + ' — ' + m['Observação'] });
  });
  consumoAnormal_().forEach(function (c) { a.push({ nivel: 'al', texto: c }); });
  var aConferir = lerAba_('Compras').filter(function (c) { return c['Situação'] === 'A conferir'; });
  if (aConferir.length) a.push({ nivel: 'al', texto: aConferir.length + ' compra(s) feita(s) por técnico esperando conferência da nota: ' + aConferir.map(function (c) { return c['Nº'] + ' (' + String(c['Quem comprou']).replace(/^Técnico:\s*/, '') + ', R$ ' + num_(c['Valor total (R$)']).toFixed(2).replace('.', ',') + ')'; }).join(', ') });
  var integ = prop('integridade_ultima') ? JSON.parse(prop('integridade_ultima')) : null;
  if (integ && !integ.ok) a.unshift({ nivel: 'er', texto: 'ALERTA DE INTEGRIDADE: ' + integ.problema });
  return a;
}

/** Técnico que gasta bem mais que a média por OS do mesmo produto. */
function consumoAnormal_() {
  var por = {}; // cod -> tec -> {qtd, os:{}}
  movimentos_().forEach(function (m) {
    if (m['Tipo'] !== 'Uso no cliente' || !m['Técnico']) return;
    var cod = m['Código do produto'], os = m['Nº OS'] || m['Cliente'];
    por[cod] = por[cod] || {};
    var x = por[cod][m['Técnico']] = por[cod][m['Técnico']] || { qtd: 0, os: {}, produto: m['Produto'] };
    x.qtd += num_(m['Quantidade']); x.os[os] = 1;
  });
  var r = [];
  Object.keys(por).forEach(function (cod) {
    var tecs = Object.keys(por[cod]); if (tecs.length < 2) return;
    var totQ = 0, totOS = 0;
    tecs.forEach(function (t) { totQ += por[cod][t].qtd; totOS += Object.keys(por[cod][t].os).length; });
    var media = totQ / totOS;
    tecs.forEach(function (t) {
      var n = Object.keys(por[cod][t].os).length, m = por[cod][t].qtd / n;
      if (n >= 3 && m > media * 1.5) r.push(t + ' usa em média ' + m.toFixed(1) + ' de ' + por[cod][t].produto + ' por instalação; a média da equipe é ' + media.toFixed(1) + '. Vale conferir.');
    });
  });
  return r;
}

/* ---------- Gravação assinada ---------- */

function proximoProtocolo_() {
  var n = +(prop('mov_protocolo') || 0) + 1;
  setProp_('mov_protocolo', n);
  return 'MOV-' + ('00000' + n).slice(-6);
}

function canonico_(o) {
  var d = dataDe_(o['Data']);
  return [o['Protocolo'], Math.round(d.getTime() / 1000), o['Tipo'], o['Código do produto'], num_(o['Quantidade']), o['Cliente'], o['Serial / MAC'],
    o['Responsável'], o['Fornecedor / nota fiscal'], o['Observação'], o['Técnico'], o['Nº OS'], o['Registrado por'], o['Confirmação'], o['Foto'], o['Localização']]
    .map(function (v) { return String(v === null || v === undefined ? '' : v).replace(/^'/, ''); }).join('|');
}

/** Grava um movimento (uma linha) com protocolo e assinatura encadeada. Deve ser chamado dentro de comTrava_. */
function gravarMovimento_(o) {
  var sh = garantirColunasMov_();
  var cols = sh.getLastColumn();
  var cab = sh.getRange(1, 1, 1, cols).getDisplayValues()[0];
  var formulas = sh.getRange(1, 1, 1, cols).getFormulas()[0];
  var agora = agora_(); agora.setMilliseconds(0);
  o['Data'] = agora;
  o['Protocolo'] = proximoProtocolo_();
  o['Quantidade'] = num_(o['Quantidade']);
  ['Cliente', 'Serial / MAC', 'Responsável', 'Fornecedor / nota fiscal', 'Observação', 'Técnico', 'Nº OS', 'Registrado por', 'Confirmação', 'Foto', 'Localização']
    .forEach(function (k) { o[k] = String(o[k] === null || o[k] === undefined ? '' : o[k]).trim(); });
  o['Assinatura'] = hash_((prop('mov_ultima_assinatura') || 'inicio') + '|' + canonico_(o));
  // próxima linha livre pela coluna A (Data)
  var ult = sh.getLastRow() + 1;
  var col = sh.getRange(1, 1, Math.max(ult - 1, 1), 1).getValues();
  for (var r = col.length - 1; r >= 1 && (col[r][0] === '' || col[r][0] === null); r--) ult = r + 1;
  var linha = cab.map(function (h, i) {
    if (formulas[i] || !(h in o)) return null;
    var v = o[h];
    return (typeof v === 'string' && h !== 'Tipo') ? textoSeguro_(v) : v;
  });
  // grava em blocos contínuos, pulando colunas com fórmula
  var i = 0;
  while (i < linha.length) {
    if (formulas[i]) { i++; continue; }
    var j = i; while (j < linha.length && !formulas[j]) j++;
    sh.getRange(ult, i + 1, 1, j - i).setValues([linha.slice(i, j).map(function (v) { return v === null ? '' : v; })]);
    i = j;
  }
  setProp_('mov_ultima_assinatura', o['Assinatura']);
  return o['Protocolo'];
}

function atualizarSerial_(serial, dados) {
  var s = lerAba_('Seriais').filter(function (x) { return String(x['Serial / MAC']).toUpperCase() === serial; })[0];
  dados['Atualizado em'] = agora_();
  if (s) gravarObjeto_('Seriais', s._linha, dados);
  else { dados['Serial / MAC'] = textoSeguro_(serial); gravarObjeto_('Seriais', null, dados); }
}
function serialInfo_(serial) {
  return lerAba_('Seriais').filter(function (x) { return String(x['Serial / MAC']).toUpperCase() === serial; })[0] || null;
}

function salvarFoto_(dataUrl, nome) {
  if (!dataUrl) return '';
  var m = String(dataUrl).match(/^data:image\/(jpeg|png|webp);base64,(.+)$/);
  if (!m) throw new Error('Foto inválida.');
  var bytes = Utilities.base64Decode(m[2]);
  if (bytes.length > 4 * 1024 * 1024) throw new Error('Foto muito grande.');
  var pasta;
  var id = prop('pasta_fotos');
  try { pasta = id ? DriveApp.getFolderById(id) : null; } catch (e) { pasta = null; }
  if (!pasta) { pasta = DriveApp.createFolder('ProvedorIA - Fotos do estoque'); setProp_('pasta_fotos', pasta.getId()); }
  var arq = pasta.createFile(Utilities.newBlob(bytes, 'image/' + m[1], nome + '.' + (m[1] === 'jpeg' ? 'jpg' : m[1])));
  return arq.getUrl();
}

/* ---------- Movimentar ---------- */

/** Escritório (senha do sistema). */
function movimentarEstoque(token, mov) {
  exigir_(token);
  return comTrava_(function () { return movimentar_(mov || {}, 'Escritório'); });
}

/** Técnico logado com o próprio PIN (app do celular): baixa de instalação ou aviso de perda, só do material dele. */
function registrarUsoTecnico(ttoken, mov) {
  var nome = exigirTecnico_(ttoken);
  mov = mov || {};
  if (mov.acao !== 'perda') mov.acao = 'uso';
  if (mov.acao === 'perda' && !mov.foto) throw new Error('Para avisar perda ou defeito, tire uma foto (do aparelho, do local ou do boletim de ocorrência).');
  mov.tecnico = nome;
  return comTrava_(function () {
    if (mov.acao === 'perda' && mov.foto) { mov.obs = String(mov.obs || '') + ' [foto: ' + salvarFoto_(mov.foto, 'perda-' + Utilities.formatDate(agora_(), FUSO, 'yyyyMMdd-HHmmss')) + ']'; mov.foto = ''; }
    return movimentar_(mov, 'Técnico: ' + nome);
  });
}

/* ---------- Pedidos de material (app do técnico → almoxarifado) ---------- */

function pedirMaterial(ttoken, codigo, quantidade, motivo) {
  var nome = exigirTecnico_(ttoken);
  var p = produto_(codigo);
  var q = num_(quantidade);
  if (!(q > 0)) throw new Error('Informe a quantidade.');
  return comTrava_(function () {
    garantirAba_('Pedidos de material').appendRow([agora_(), nome, String(p['Código']), p['Produto'], q, String(motivo || ''), 'Pendente', '', '']);
    registrar_('Pedido de material', nome + ': ' + q + ' x ' + p['Produto']);
    avisarDono_('📦 Pedido de material — ' + nome, q + ' x ' + p['Produto'] + (motivo ? '\nPara: ' + motivo : ''));
    return 'Pedido enviado ao estoque. Quando for buscar, leve o celular: você confirma a retirada com o seu PIN.';
  });
}

function recusarPedido(token, linha, motivo) {
  exigir_(token);
  gravarObjeto_('Pedidos de material', +linha, { 'Situação': 'Recusado', 'Resposta': motivo || '' });
  return 'Pedido recusado.';
}

function movimentar_(mov, quem, interno) {
  var acao = mov.acao;
  var p = produto_(mov.codigo);
  var cod = String(p['Código']);
  var seriado = ehSeriado_(p);
  var qtd = num_(mov.quantidade);
  var seriais = listaSeriais_(mov.seriais);
  var obs = String(mov.obs || '').trim();
  var tec = mov.tecnico ? tecnico_(mov.tecnico)['Nome'] : '';
  var exigeFoto = cfgEst_('estoque_exige_foto', 'sim') === 'sim';
  var exigeGps = cfgEst_('estoque_exige_gps', 'nao') === 'sim';
  var exigePin = cfgEst_('estoque_exige_pin', 'sim') === 'sim';
  var porTecnico = quem.indexOf('Técnico:') === 0;
  var confirm = porTecnico ? 'Login do técnico (PIN)' : 'Senha do escritório';

  if (acao === 'cadastrar_seriais') {
    if (!seriado) throw new Error('Este produto não é controlado por serial.');
    var noAlmox = lerAba_('Seriais').filter(function (s) { return String(s['Código do produto']) === cod && s['Situação'] === 'Almoxarifado'; }).length;
    if (!seriais.length) throw new Error('Informe os seriais.');
    if (noAlmox + seriais.length > saldoAlmox_(cod)) throw new Error('O almoxarifado tem ' + saldoAlmox_(cod) + ' unidades e já há ' + noAlmox + ' seriais cadastrados. Não cabem mais ' + seriais.length + '.');
    seriais.forEach(function (s) { if (serialInfo_(s)) throw new Error('Serial já cadastrado: ' + s); });
    seriais.forEach(function (s) { atualizarSerial_(s, { 'Código do produto': cod, 'Produto': p['Produto'], 'Situação': 'Almoxarifado', 'Técnico': '', 'Cliente': '', 'Nº OS': '', 'Último protocolo': 'cadastro' }); });
    registrar_('Cadastrou seriais do estoque atual', cod + ': ' + seriais.length);
    return seriais.length + ' seriais cadastrados no almoxarifado.';
  }

  if (acao === 'ajuste') {
    if (porTecnico) throw new Error('Técnico não pode fazer ajuste.');
    if (!qtd || Math.round(qtd) !== qtd) throw new Error('Informe a quantidade do ajuste (positiva para somar, negativa para tirar).');
    if (obs.length < 10) throw new Error('Ajuste exige o motivo (pelo menos 10 letras).');
    if (seriado && qtd < 0 && seriais.length !== -qtd) throw new Error('Informe os ' + (-qtd) + ' seriais que estão saindo no ajuste.');
    seriais.forEach(function (s) { var i = serialInfo_(s); if (!i || i['Situação'] !== 'Almoxarifado') throw new Error('Serial ' + s + ' não está no almoxarifado.'); });
    if (qtd < 0 && saldoAlmox_(cod) + qtd < 0) throw new Error('O almoxarifado só tem ' + saldoAlmox_(cod) + '.');
    var prot = gravarMovimento_({ 'Tipo': 'Ajuste', 'Código do produto': cod, 'Quantidade': qtd, 'Serial / MAC': seriais.join(', '), 'Observação': obs, 'Responsável': mov.responsavel || '', 'Registrado por': quem, 'Confirmação': confirm });
    seriais.forEach(function (s) { atualizarSerial_(s, { 'Situação': 'Baixado em ajuste', 'Último protocolo': prot }); });
    avisarDono_('⚠️ Ajuste de estoque ' + prot, qtd + ' x ' + p['Produto'] + '\nMotivo: ' + obs);
    return 'Ajuste registrado (' + prot + '). O dono foi avisado.';
  }

  if (!(qtd > 0) || Math.round(qtd) !== qtd && seriado) throw new Error('Informe a quantidade.');
  if (seriado) {
    if (seriais.length !== qtd) throw new Error(p['Produto'] + ' é controlado por serial: informe ' + qtd + ' serial(is), um por unidade (você informou ' + seriais.length + ').');
    var vistos = {};
    seriais.forEach(function (s) { if (vistos[s]) throw new Error('Serial repetido: ' + s); vistos[s] = 1; });
  } else if (seriais.length) { /* serial opcional em produto sem controle: só anota */ }

  var protocolos = [];
  var unidades = seriado ? seriais.map(function (s) { return { serial: s, q: 1 }; }) : [{ serial: seriais.join(', '), q: qtd }];
  var base = { 'Código do produto': cod, 'Responsável': mov.responsavel || '', 'Registrado por': quem, 'Observação': obs };
  function grava(tipo, extra, u) {
    var o = {}; Object.keys(base).forEach(function (k) { o[k] = base[k]; });
    Object.keys(extra).forEach(function (k) { o[k] = extra[k]; });
    o['Tipo'] = tipo; o['Quantidade'] = u.q; o['Serial / MAC'] = u.serial;
    var pr = gravarMovimento_(o); protocolos.push(pr); return pr;
  }

  if (acao === 'entrada') {
    if (porTecnico) throw new Error('Técnico não pode dar entrada.');
    if (!String(mov.fornecedor || '').trim()) throw new Error('Entrada exige fornecedor e nota fiscal.');
    if (seriado) seriais.forEach(function (s) { if (serialInfo_(s)) throw new Error('Serial já existe no sistema: ' + s); });
    unidades.forEach(function (u) {
      var pr = grava('Entrada', { 'Fornecedor / nota fiscal': mov.fornecedor, 'Confirmação': confirm }, u);
      if (seriado) atualizarSerial_(u.serial, { 'Código do produto': cod, 'Produto': p['Produto'], 'Situação': 'Almoxarifado', 'Técnico': '', 'Cliente': '', 'Nº OS': '', 'Último protocolo': pr });
    });
    registrar_('Entrada de estoque', qtd + ' x ' + p['Produto'] + ' — ' + mov.fornecedor);
    return 'Entrada registrada: ' + protocolos.join(', ');
  }

  if (acao === 'retirada') {
    if (porTecnico) throw new Error('A retirada é feita no almoxarifado.');
    if (!tec) throw new Error('Informe o técnico.');
    if (exigePin && !interno) conferirPin_(tec, mov.pin);
    if (saldoAlmox_(cod) < qtd) throw new Error('O almoxarifado só tem ' + saldoAlmox_(cod) + ' ' + p['Unidade'] + ' de ' + p['Produto'] + '.');
    var mt = materialComTecnicos_()[tec];
    var diasBloq = num_(cfgEst_('estoque_dias_bloqueio', '15'));
    if (mt && !interno) Object.keys(mt.itens).forEach(function (c) { var it = mt.itens[c]; if (it.dias >= diasBloq) throw new Error(tec + ' está BLOQUEADO: tem ' + it.qtd + ' ' + it.produto + ' há ' + it.dias + ' dias sem dar baixa. Ele precisa lançar o uso ou devolver antes de retirar mais.'); });
    var lim = num_(tecnico_(tec)['Limite em mãos (R$)']);
    var valorNovo = (mt ? mt.valor : 0) + qtd * num_(p['Custo unitário (R$)']);
    if (lim && valorNovo > lim && !interno) throw new Error('Passa do limite de ' + tec + ': ficaria com R$ ' + valorNovo.toFixed(2) + ' em material (limite R$ ' + lim.toFixed(2) + ').');
    if (seriado) seriais.forEach(function (s) { var i = serialInfo_(s); if (!i) throw new Error('Serial ' + s + ' não está cadastrado. Dê entrada com o serial ou cadastre os seriais do estoque atual.'); if (i['Situação'] !== 'Almoxarifado') throw new Error('Serial ' + s + ' não está no almoxarifado (está: ' + i['Situação'] + (i['Técnico'] ? ' — ' + i['Técnico'] : '') + ').'); if (String(i['Código do produto']) !== cod) throw new Error('Serial ' + s + ' é de outro produto.'); });
    unidades.forEach(function (u) {
      var pr = grava('Saída', { 'Técnico': tec, 'Nº OS': mov.os || '', 'Confirmação': interno ? String(interno) : exigePin ? 'PIN do técnico' : confirm }, u);
      if (seriado) atualizarSerial_(u.serial, { 'Situação': 'Com técnico', 'Técnico': tec, 'Cliente': '', 'Nº OS': textoSeguro_(mov.os || ''), 'Último protocolo': pr });
    });
    if (mov.pedido) gravarObjeto_('Pedidos de material', +mov.pedido, { 'Situação': 'Entregue', 'Protocolos': protocolos.join(', ') });
    registrar_('Retirada pelo técnico', tec + ': ' + qtd + ' x ' + p['Produto']);
    return 'Retirada registrada e assinada por ' + tec + ': ' + protocolos.join(', ');
  }

  if (acao === 'devolucao' || acao === 'perda' || acao === 'uso') {
    if (!tec) throw new Error('Informe o técnico.');
    var tem = ((materialComTecnicos_()[tec] || { itens: {} }).itens[cod] || { qtd: 0 }).qtd;
    if (tem < qtd) throw new Error(tec + ' só tem ' + tem + ' ' + p['Unidade'] + ' de ' + p['Produto'] + ' com ele.');
    if (seriado) seriais.forEach(function (s) { var i = serialInfo_(s); if (!i || i['Situação'] !== 'Com técnico' || i['Técnico'] !== tec) throw new Error('Serial ' + s + ' não está com ' + tec + '.'); });
  }

  if (acao === 'devolucao') {
    if (porTecnico) throw new Error('A devolução é feita no almoxarifado.');
    if (exigePin) conferirPin_(tec, mov.pin);
    var defeito = mov.condicao === 'defeito';
    if (defeito && obs.length < 10) throw new Error('Descreva o defeito (pelo menos 10 letras).');
    unidades.forEach(function (u) {
      var pr = grava(defeito ? 'Perda' : 'Devolução', { 'Técnico': tec, 'Confirmação': exigePin ? 'PIN do técnico' : confirm, 'Observação': defeito ? 'Devolvido com defeito: ' + obs : obs }, u);
      if (seriado) atualizarSerial_(u.serial, { 'Situação': defeito ? 'Defeito' : 'Almoxarifado', 'Técnico': '', 'Último protocolo': pr });
    });
    if (defeito) avisarDono_('🔧 Material com defeito ' + protocolos[0], tec + ' devolveu ' + qtd + ' x ' + p['Produto'] + ' com defeito.\n' + obs);
    registrar_(defeito ? 'Devolução com defeito' : 'Devolução do técnico', tec + ': ' + qtd + ' x ' + p['Produto']);
    return (defeito ? 'Devolução com defeito' : 'Devolução') + ' registrada: ' + protocolos.join(', ');
  }

  if (acao === 'perda') {
    if (obs.length < 10) throw new Error('Explique o que aconteceu (pelo menos 10 letras).');
    unidades.forEach(function (u) {
      var pr = grava('Perda', { 'Técnico': tec, 'Confirmação': confirm }, u);
      if (seriado) atualizarSerial_(u.serial, { 'Situação': 'Perdido', 'Último protocolo': pr });
    });
    avisarDono_('🚫 Perda de material ' + protocolos[0], tec + ': ' + qtd + ' x ' + p['Produto'] + ' (R$ ' + (qtd * num_(p['Custo unitário (R$)'])).toFixed(2) + ')\n' + obs);
    registrar_('Perda de material', tec + ': ' + qtd + ' x ' + p['Produto']);
    return 'Perda registrada (' + protocolos.join(', ') + '). O dono foi avisado.';
  }

  if (acao === 'uso' || acao === 'comodato') {
    var cliente = String(mov.cliente || '').trim();
    var os = String(mov.os || '').trim();
    if (!cliente) throw new Error('Informe o cliente.');
    if (!lerAba_('Clientes').some(function (c) { return String(c['Nome']).toLowerCase() === cliente.toLowerCase(); })) throw new Error('Cliente não encontrado no cadastro: ' + cliente);
    if (acao === 'uso') {
      if (!os) throw new Error('Informe o número da OS.');
      var ordem = lerAba_('Ordens de serviço').filter(function (o) { return String(o['Nº']) === os; })[0];
      if (!ordem) throw new Error('A OS nº ' + os + ' não existe.');
      if (ordem['Status'] === 'Cancelada') throw new Error('A OS nº ' + os + ' está cancelada.');
      if (String(ordem['Cliente']).toLowerCase() !== cliente.toLowerCase() && String(ordem['Cliente']).indexOf('REDE') !== 0) throw new Error('A OS nº ' + os + ' é de ' + ordem['Cliente'] + ', não de ' + cliente + '.');
      if (seriado && exigeFoto && !mov.foto) throw new Error('Tire a foto do aparelho instalado mostrando a etiqueta do serial.');
      if (exigeGps && !mov.local) throw new Error('Ative a localização do celular para dar baixa.');
    } else {
      if (porTecnico) throw new Error('Não permitido.');
      if (saldoAlmox_(cod) < qtd) throw new Error('O almoxarifado só tem ' + saldoAlmox_(cod) + '.');
      if (seriado) seriais.forEach(function (s) { var i = serialInfo_(s); if (!i || i['Situação'] !== 'Almoxarifado') throw new Error('Serial ' + s + ' não está no almoxarifado.'); });
    }
    var foto = mov.foto ? salvarFoto_(mov.foto, (os ? 'OS' + os + '-' : '') + cod + '-' + Utilities.formatDate(agora_(), FUSO, 'yyyyMMdd-HHmmss')) : '';
    unidades.forEach(function (u) {
      var pr = grava(acao === 'uso' ? 'Uso no cliente' : 'Comodato', { 'Técnico': acao === 'uso' ? tec : '', 'Cliente': cliente, 'Nº OS': os, 'Confirmação': confirm, 'Foto': foto, 'Localização': mov.local || '' }, u);
      if (seriado) atualizarSerial_(u.serial, { 'Situação': 'Instalado', 'Técnico': acao === 'uso' ? tec : '', 'Cliente': cliente, 'Nº OS': textoSeguro_(os), 'Último protocolo': pr });
    });
    registrar_(acao === 'uso' ? 'Material instalado' : 'Comodato direto', (tec ? tec + ' → ' : '') + cliente + ': ' + qtd + ' x ' + p['Produto'] + (os ? ' (OS ' + os + ')' : ''));
    return 'Baixa registrada no cliente ' + cliente + ': ' + protocolos.join(', ');
  }

  throw new Error('Tipo de movimento desconhecido.');
}

/* ---------- Estorno ---------- */

var ESTORNO_DE = { 'Entrada': 'Ajuste', 'Saída': 'Devolução', 'Devolução': 'Saída', 'Uso no cliente': 'Estorno de uso', 'Perda': 'Estorno de perda', 'Ajuste': 'Ajuste', 'Comodato': 'Devolução' };

function estornarMovimento(token, protocolo, motivo) {
  exigir_(token);
  motivo = String(motivo || '').trim();
  if (motivo.length < 10) throw new Error('O estorno exige o motivo (pelo menos 10 letras).');
  return comTrava_(function () {
    if (prop('estorno_' + protocolo)) throw new Error(protocolo + ' já foi estornado (' + prop('estorno_' + protocolo) + ').');
    var m = movimentos_().filter(function (x) { return x['Protocolo'] === protocolo; })[0];
    if (!m) throw new Error('Protocolo não encontrado.');
    if (/^Estorno/.test(String(m['Observação'])) || /^Estorno/.test(m['Tipo'])) throw new Error('Não se estorna um estorno. Faça um novo movimento.');
    var novo = ESTORNO_DE[m['Tipo']];
    if (!novo) throw new Error('Este movimento não pode ser estornado.');
    var q = num_(m['Quantidade']);
    if (m['Tipo'] === 'Entrada' || m['Tipo'] === 'Ajuste') q = -q;
    var serial = String(m['Serial / MAC'] || '').toUpperCase();
    var info = serial && serial.indexOf(',') < 0 ? serialInfo_(serial) : null;
    var tipo = novo;
    // Estornar perda sem técnico = devolver ao almoxarifado
    if (m['Tipo'] === 'Perda' && !m['Técnico']) { tipo = 'Ajuste'; q = Math.abs(q); }
    if (m['Tipo'] === 'Entrada' && saldoAlmox_(m['Código do produto']) + q < 0) throw new Error('Não dá: esse material já saiu do almoxarifado.');
    if (info) {
      var esperado = { 'Entrada': 'Almoxarifado', 'Saída': 'Com técnico', 'Devolução': 'Almoxarifado', 'Uso no cliente': 'Instalado', 'Perda': info['Situação'], 'Comodato': 'Instalado' }[m['Tipo']];
      if (esperado && info['Situação'] !== esperado) throw new Error('O serial ' + serial + ' já mudou de lugar depois desse movimento (agora: ' + info['Situação'] + '). Estorne primeiro os movimentos mais novos.');
    }
    var pr = gravarMovimento_({ 'Tipo': tipo, 'Código do produto': m['Código do produto'], 'Quantidade': q, 'Serial / MAC': m['Serial / MAC'], 'Técnico': m['Técnico'],
      'Cliente': m['Cliente'], 'Nº OS': m['Nº OS'], 'Observação': 'Estorno de ' + protocolo + ': ' + motivo, 'Registrado por': 'Escritório', 'Confirmação': 'Senha do escritório' });
    setProp_('estorno_' + protocolo, pr);
    if (info) {
      var volta = { 'Entrada': { 'Situação': 'Estornado' }, 'Saída': { 'Situação': 'Almoxarifado', 'Técnico': '' }, 'Devolução': { 'Situação': 'Com técnico', 'Técnico': m['Técnico'] },
        'Uso no cliente': { 'Situação': 'Com técnico', 'Cliente': '', 'Nº OS': '' }, 'Perda': m['Técnico'] ? { 'Situação': 'Com técnico', 'Técnico': m['Técnico'] } : { 'Situação': 'Almoxarifado' },
        'Comodato': { 'Situação': 'Almoxarifado', 'Cliente': '' } }[m['Tipo']] || {};
      volta['Último protocolo'] = pr;
      atualizarSerial_(serial, volta);
    }
    avisarDono_('↩️ Estorno ' + pr, 'Estornado ' + protocolo + ' (' + m['Tipo'] + ' de ' + m['Quantidade'] + ' x ' + m['Produto'] + ').\nMotivo: ' + motivo);
    registrar_('Estorno', protocolo + ' → ' + pr);
    return 'Estorno registrado: ' + pr + '. O dono foi avisado.';
  });
}

/* ---------- Conferência do técnico ---------- */

function conferirTecnico(token, tecnico, contagem, seriaisVistos, confirmar) {
  exigir_(token);
  var tec = tecnico_(tecnico)['Nome'];
  var mt = materialComTecnicos_()[tec] || { itens: {}, seriais: [] };
  var vistos = (seriaisVistos || []).map(function (s) { return String(s).trim().toUpperCase(); });
  var res = [];
  var codigos = {}; Object.keys(mt.itens).forEach(function (c) { codigos[c] = 1; }); Object.keys(contagem || {}).forEach(function (c) { codigos[c] = 1; });
  Object.keys(codigos).forEach(function (cod) {
    var p = produto_(cod), sist = (mt.itens[cod] || { qtd: 0 }).qtd, cont = num_((contagem || {})[cod]);
    var faltando = [];
    if (ehSeriado_(p)) {
      faltando = mt.seriais.filter(function (s) { var i = serialInfo_(s); return i && String(i['Código do produto']) === cod && vistos.indexOf(s) < 0; });
      cont = sist - faltando.length;
    }
    res.push({ codigo: cod, produto: p['Produto'], sistema: sist, contado: cont, diferenca: cont - sist, faltando: faltando, seriado: ehSeriado_(p) });
  });
  if (!confirmar) return { tecnico: tec, itens: res };
  return comTrava_(function () {
    var protos = [];
    res.forEach(function (r) {
      var prots = [];
      if (r.diferenca < 0) {
        var u = r.seriado ? r.faltando.map(function (s) { return { serial: s, q: 1 }; }) : [{ serial: '', q: -r.diferenca }];
        u.forEach(function (x) {
          var pr = gravarMovimento_({ 'Tipo': 'Perda', 'Código do produto': r.codigo, 'Quantidade': x.q, 'Serial / MAC': x.serial, 'Técnico': tec, 'Observação': 'Divergência na conferência: faltou com o técnico',
            'Registrado por': 'Conferência', 'Confirmação': 'Senha do escritório' });
          if (x.serial) atualizarSerial_(x.serial, { 'Situação': 'Perdido', 'Último protocolo': pr });
          prots.push(pr);
        });
      }
      garantirAba_('Conferências').appendRow([agora_(), tec, r.codigo, r.produto, r.sistema, r.contado, r.diferenca, r.faltando.join(', '),
        r.diferenca === 0 ? 'OK' : r.diferenca < 0 ? 'Faltou' : 'Sobrou', prots.join(', ')]);
      protos = protos.concat(prots);
    });
    var falt = res.filter(function (r) { return r.diferenca < 0; });
    avisarDono_((falt.length ? '🚫 Conferência com falta — ' : '✅ Conferência OK — ') + tec,
      res.map(function (r) { return r.produto + ': sistema ' + r.sistema + ', contado ' + r.contado + (r.faltando.length ? ' (faltam seriais ' + r.faltando.join(', ') + ')' : ''); }).join('\n'));
    registrar_('Conferência do técnico', tec + (falt.length ? ' — com falta' : ' — OK'));
    return { tecnico: tec, itens: res, protocolos: protos };
  });
}

/* ---------- Integridade ---------- */

function verificarIntegridade(token) { exigir_(token); return verificarIntegridade_(); }

function verificarIntegridade_() {
  var lista = movimentos_();
  var ant = 'inicio', n = 0, esperado = 0, problema = '';
  for (var i = 0; i < lista.length && !problema; i++) {
    var m = lista[i];
    if (!m['Protocolo']) { if (n > 0) problema = 'Linha ' + m._linha + ' da aba Movimentações foi incluída direto na planilha, sem protocolo.'; continue; }
    var num = +String(m['Protocolo']).replace(/\D/g, '');
    if (esperado && num !== esperado) problema = num > esperado ? 'Movimento(s) ' + 'MOV-' + ('00000' + esperado).slice(-6) + (num - esperado > 1 ? ' a MOV-' + ('00000' + (num - 1)).slice(-6) : '') + ' foram APAGADOS da planilha.' : 'Protocolo ' + m['Protocolo'] + ' fora de ordem (linha ' + m._linha + ').';
    else if (hash_(ant + '|' + canonico_(m)) !== m['Assinatura']) problema = 'O movimento ' + m['Protocolo'] + ' (linha ' + m._linha + ') foi ALTERADO direto na planilha.';
    ant = m['Assinatura']; esperado = num + 1; n++;
  }
  if (!problema && n && +(prop('mov_protocolo') || 0) !== esperado - 1) problema = 'Os últimos movimentos (depois de MOV-' + ('00000' + (esperado - 1)).slice(-6) + ') foram APAGADOS da planilha.';
  var r = { ok: !problema, verificados: n, problema: problema, quando: fmtData_(agora_()) };
  setProp_('integridade_ultima', JSON.stringify(r));
  if (!r.ok && prop('integridade_avisado') !== problema) { avisarDono_('🚨 ALERTA: estoque alterado na planilha', problema); setProp_('integridade_avisado', problema); }
  return r;
}

function historicoSerial(token, serial) {
  exigir_(token);
  serial = String(serial || '').trim().toUpperCase();
  return { info: serialInfo_(serial), movimentos: paraTela_(movimentos_()).filter(function (m) { return listaSeriais_(m['Serial / MAC']).indexOf(serial) >= 0; }) };
}

/* ---------- Área do técnico ---------- */

function entrarTecnico(nome, pin) {
  var t = tecnico_(nome);
  conferirPin_(t['Nome'], pin);
  var tk = aleatorio_();
  CacheService.getScriptCache().put('tt_' + tk, t['Nome'], 21600);
  return { token: tk, nome: t['Nome'] };
}
function exigirTecnico_(tk) {
  var n = tk && CacheService.getScriptCache().get('tt_' + tk);
  if (!n) throw new Error('SESSAO_EXPIRADA');
  return n;
}
function meuMaterial(tk) {
  var nome = exigirTecnico_(tk);
  var mt = materialComTecnicos_()[nome] || { itens: {}, valor: 0, seriais: [] };
  var seriais = lerAba_('Seriais').filter(function (s) { return s['Situação'] === 'Com técnico' && s['Técnico'] === nome; })
    .map(function (s) { return { serial: String(s['Serial / MAC']), codigo: String(s['Código do produto']), produto: s['Produto'] }; });
  var os = lerAba_('Ordens de serviço').filter(function (o) { return o['Técnico'] === nome && o['Status'] !== 'Concluída' && o['Status'] !== 'Cancelada'; })
    .map(function (o) { return { numero: String(o['Nº']), cliente: o['Cliente'], tipo: o['Tipo'], descricao: o['Descrição do problema'], bairro: o['Bairro'] }; });
  var feitos = movimentos_().filter(function (m) { return m['Técnico'] === nome; }).slice(-30).reverse()
    .map(function (m) { return { data: ehData_(m['Data']) ? fmtData_(m['Data']) : m['Data'], tipo: m['Tipo'], produto: m['Produto'], qtd: m['Quantidade'], serial: m['Serial / MAC'], cliente: m['Cliente'], protocolo: m['Protocolo'] }; });
  var pedidos = lerAba_('Pedidos de material').filter(function (x) { return x['Técnico'] === nome; }).slice(-15).reverse();
  var produtos = lerAba_('Estoque').map(function (e) { return { codigo: String(e['Código']), produto: e['Produto'], unidade: e['Unidade'], seriado: ehSeriado_(e) }; });
  var clientes = lerAba_('Clientes').filter(function (c) { return c['Status'] !== 'Cancelado'; }).map(function (c) { return c['Nome']; });
  var compras = lerAba_('Compras').filter(function (x) { return x['Quem comprou'] === 'Técnico: ' + nome; }).slice(-15).reverse()
    .map(function (x) { return { id: x['Nº'], data: x['Data'], loja: x['Loja / fornecedor'], valor: num_(x['Valor total (R$)']), situacao: x['Situação'], resposta: x['Resposta'] }; });
  return { nome: nome, compras: compras, ia: !!cfg_('anthropic_key'), pedidos: pedidos, produtos: produtos, clientes: clientes, itens: mt.itens, valor: mt.valor, seriais: seriais, os: os, ultimos: feitos, exigeFoto: cfgEst_('estoque_exige_foto', 'sim') === 'sim', exigeGps: cfgEst_('estoque_exige_gps', 'nao') === 'sim' };
}

/* ---------- Relatório do mês por técnico ---------- */

function relatorioEstoque(token, mes) {
  exigir_(token);
  var m = String(mes || '').match(/^(\d{2})\/(\d{4})$/);
  if (!m) throw new Error('Informe o mês como mm/aaaa.');
  var ini = new Date(+m[2], +m[1] - 1, 1), fim = new Date(+m[2], +m[1], 1);
  var custo = {}; lerAba_('Estoque').forEach(function (e) { custo[e['Código']] = num_(e['Custo unitário (R$)']); });
  var r = {};
  movimentos_().forEach(function (x) {
    var d = dataDe_(x['Data']); if (d < ini || d >= fim || !x['Técnico']) return;
    var t = r[x['Técnico']] = r[x['Técnico']] || { retirado: 0, instalado: 0, devolvido: 0, perdas: 0, os: {}, itens: 0 };
    var v = num_(x['Quantidade']) * (custo[x['Código do produto']] || 0);
    if (/^Estorno/.test(String(x['Observação']))) return;
    if (x['Tipo'] === 'Saída') t.retirado += v;
    else if (x['Tipo'] === 'Uso no cliente') { t.instalado += v; t.itens += num_(x['Quantidade']); if (x['Nº OS']) t.os[x['Nº OS']] = 1; }
    else if (x['Tipo'] === 'Devolução') t.devolvido += v;
    else if (x['Tipo'] === 'Perda') t.perdas += v;
  });
  return Object.keys(r).map(function (t) {
    var o = r[t], n = Object.keys(o.os).length;
    return { tecnico: t, retirado: o.retirado, instalado: o.instalado, devolvido: o.devolvido, perdas: o.perdas, os: n, custoPorOS: n ? o.instalado / n : 0, perdaPct: o.retirado ? o.perdas / o.retirado * 100 : 0 };
  }).sort(function (a, b) { return b.perdas - a.perdas; });
}

/* ---------- Compras na rua (com foto da nota e destino) ----------
 * Quem vai à loja (o dono, o escritório ou um técnico) fotografa a nota / orçamento e diz para onde vai o material.
 * - Escritório: a compra entra na hora (material vai para o almoxarifado; pode virar despesa paga).
 * - Técnico (app): fica "A conferir". O escritório confere a foto e aprova: o material entra e já fica no nome
 *   do técnico (porque está com ele). Ou recusa com motivo. O dono é avisado de toda compra de técnico.
 */

function proximaCompra_() {
  var n = num_(prop('compra_seq')) + 1;
  setProp_('compra_seq', n);
  return 'CMP-' + ('000' + n).slice(-4);
}

/** Confere os dados da compra e devolve a versão limpa (não grava nada). */
function validarCompra_(c) {
  c = c || {};
  var o = {
    loja: String(c.loja || '').trim(),
    nota: String(c.nota || '').trim(),
    valor: num_(c.valor),
    destino: String(c.destino || '').trim(),
    justificativa: String(c.justificativa || '').trim(),
    os: String(c.os || '').trim().replace(/^'/, ''),
    cliente: String(c.cliente || '').trim(),
    outros: String(c.outros || '').trim(),
    itens: []
  };
  if (!c.foto) throw new Error('Tire a foto da nota ou do orçamento da loja. Sem a foto a compra não é aceita.');
  if (!o.loja) throw new Error('Informe a loja / fornecedor.');
  if (!(o.valor > 0)) throw new Error('Informe o valor total da nota.');
  if (!o.destino) throw new Error('Diga para onde vai o material.');
  if (o.justificativa.length < 10) throw new Error('Explique para que é o material (pelo menos 10 letras).');
  if (o.os) {
    var ordem = lerAba_('Ordens de serviço').filter(function (x) { return String(x['Nº']) === o.os; })[0];
    if (!ordem) throw new Error('OS ' + o.os + ' não existe.');
    if (!o.cliente && ordem['Cliente']) o.cliente = ordem['Cliente'];
  }
  if (o.cliente && !lerAba_('Clientes').some(function (x) { return String(x['Nome']).toLowerCase() === o.cliente.toLowerCase(); })) throw new Error('Cliente não encontrado: ' + o.cliente);
  var todosSeriais = {};
  (c.itens || []).forEach(function (it) {
    if (!it || !String(it.codigo || '').trim()) return;
    var p = produto_(it.codigo);
    var q = num_(it.quantidade);
    var ss = listaSeriais_(it.seriais);
    if (!(q > 0)) throw new Error('Quantidade inválida para ' + p['Produto'] + '.');
    if (ehSeriado_(p)) {
      if (ss.length !== q) throw new Error(p['Produto'] + ' é controlado por serial: informe ' + q + ' serial(is).');
      ss.forEach(function (s) { if (todosSeriais[s] || serialInfo_(s)) throw new Error('Serial já existe no sistema: ' + s); todosSeriais[s] = 1; });
    }
    o.itens.push({ codigo: String(p['Código']), produto: p['Produto'], quantidade: q, seriais: ss.join('\n') });
  });
  if (!o.itens.length && !o.outros) throw new Error('Diga o que foi comprado (itens do estoque ou "outros itens").');
  return o;
}

function textoItens_(o) {
  return o.itens.map(function (i) { return i.quantidade + ' x ' + i.produto + (i.seriais ? ' [' + i.seriais.replace(/\n/g, ', ') + ']' : ''); })
    .concat(o.outros ? ['Outros: ' + o.outros] : []).join('; ');
}

/** Dá entrada dos itens no almoxarifado e, se for compra de técnico, já passa para o nome dele. */
function efetivarCompra_(id, o, tecnico, quem, lancarDespesa) {
  var prots = [];
  var forn = o.loja + (o.nota ? ' / ' + o.nota : '') + ' (' + id + ')';
  o.itens.forEach(function (i) {
    var r = movimentar_({ acao: 'entrada', codigo: i.codigo, quantidade: i.quantidade, seriais: i.seriais, fornecedor: forn, obs: 'Compra ' + id + ' — ' + o.destino + ': ' + o.justificativa }, quem);
    prots = prots.concat(String(r).match(/MOV-\d+/g) || []);
    if (tecnico) {
      r = movimentar_({ acao: 'retirada', codigo: i.codigo, quantidade: i.quantidade, seriais: i.seriais, tecnico: tecnico, os: o.os, obs: 'Material comprado pelo próprio técnico (' + id + ')' }, quem, 'Compra ' + id + ' conferida (técnico já está com o material)');
      prots = prots.concat(String(r).match(/MOV-\d+/g) || []);
    }
  });
  var despesa = '';
  if (lancarDespesa) {
    var hoje = agora_();
    gravarObjeto_('Despesas', null, { 'Descrição': 'Compra ' + id + ' — ' + o.loja + (o.nota ? ' nº ' + o.nota : '') + ' — ' + o.destino, 'Categoria': 'Equipamentos', 'Valor (R$)': o.valor, 'Vencimento': hoje, 'Pago em': hoje });
    despesa = 'Sim';
  }
  return { protocolos: prots.join(', '), despesa: despesa };
}

function gravarCompra_(o, quem, situacao, foto) {
  var id = proximaCompra_();
  gravarObjeto_('Compras', null, {
    'Nº': id, 'Data': agora_(), 'Quem comprou': quem, 'Loja / fornecedor': o.loja, 'Nº nota / orçamento': textoSeguro_(o.nota),
    'Valor total (R$)': o.valor, 'Para onde vai': o.destino, 'Justificativa': o.justificativa, 'Nº OS': textoSeguro_(o.os), 'Cliente': o.cliente,
    'Itens': textoItens_(o), 'Foto da nota': foto, 'Situação': situacao
  });
  setProp_('compra_dados_' + id, JSON.stringify(o));
  return id;
}

function linhaCompra_(id) {
  var c = lerAba_('Compras').filter(function (x) { return String(x['Nº']) === String(id); })[0];
  if (!c) throw new Error('Compra não encontrada: ' + id);
  return c;
}

/** Escritório / dono que foi à loja. */
function registrarCompra(token, c) {
  exigir_(token);
  c = c || {};
  var o = validarCompra_(c);
  var quem = String(c.quem || '').trim() || 'Escritório';
  return comTrava_(function () {
    var foto = salvarFoto_(c.foto, 'nota-' + Utilities.formatDate(agora_(), FUSO, 'yyyyMMdd-HHmmss'));
    var id = gravarCompra_(o, quem, 'Lançada', foto);
    var r = efetivarCompra_(id, o, '', 'Escritório (' + quem + ')', c.despesa !== false && c.despesa !== 'nao');
    gravarObjeto_('Compras', linhaCompra_(id)._linha, { 'Conferido por': 'Lançada pelo escritório', 'Protocolos': r.protocolos, 'Despesa lançada': r.despesa });
    registrar_('Compra na loja', id + ' ' + o.loja + ' R$ ' + o.valor.toFixed(2) + ' — ' + o.destino);
    return 'Compra ' + id + ' registrada' + (r.protocolos ? ' (estoque: ' + r.protocolos + ')' : '') + (r.despesa ? ' e lançada nas despesas' : '') + '.';
  });
}

/** Técnico que comprou na rua (app do celular). Fica para o escritório conferir. */
function registrarCompraTecnico(ttoken, c) {
  var nome = exigirTecnico_(ttoken);
  c = c || {};
  var o = validarCompra_(c);
  return comTrava_(function () {
    var foto = salvarFoto_(c.foto, 'nota-' + nome.replace(/\W+/g, '_') + '-' + Utilities.formatDate(agora_(), FUSO, 'yyyyMMdd-HHmmss'));
    var id = gravarCompra_(o, 'Técnico: ' + nome, 'A conferir', foto);
    registrar_('Compra do técnico', id + ' ' + nome + ' — ' + o.loja + ' R$ ' + o.valor.toFixed(2));
    avisarDono_('🧾 Compra de material ' + id + ' — ' + nome, o.loja + (o.nota ? ' nº ' + o.nota : '') + ' — R$ ' + o.valor.toFixed(2) +
      '\nPara: ' + o.destino + (o.os ? ' (OS ' + o.os + ')' : '') + '\nPor quê: ' + o.justificativa + '\nItens: ' + textoItens_(o) + '\nFoto da nota: ' + foto);
    return 'Compra ' + id + ' enviada. O escritório vai conferir a nota; quando aprovar, o material aparece no seu nome.';
  });
}

/** Escritório confere a compra do técnico: aprova (entra no estoque e fica com o técnico) ou recusa. */
function conferirCompra(token, id, aprovar, resposta, lancarDespesa) {
  exigir_(token);
  return comTrava_(function () {
    var c = linhaCompra_(id);
    if (c['Situação'] !== 'A conferir') throw new Error('Esta compra já foi ' + String(c['Situação']).toLowerCase() + '.');
    var tec = String(c['Quem comprou']).replace(/^Técnico:\s*/, '');
    if (!aprovar) {
      if (String(resposta || '').trim().length < 5) throw new Error('Diga o motivo da recusa.');
      gravarObjeto_('Compras', c._linha, { 'Situação': 'Recusada', 'Conferido por': 'Escritório', 'Resposta': resposta });
      registrar_('Compra recusada', id + ' — ' + resposta);
      return 'Compra ' + id + ' recusada.';
    }
    var o = JSON.parse(prop('compra_dados_' + id) || 'null');
    if (!o) throw new Error('Dados da compra não encontrados.');
    var r = efetivarCompra_(id, o, tec, 'Escritório', lancarDespesa !== false);
    gravarObjeto_('Compras', c._linha, { 'Situação': 'Conferida', 'Conferido por': 'Escritório', 'Resposta': resposta || '', 'Protocolos': r.protocolos, 'Despesa lançada': r.despesa });
    registrar_('Compra conferida', id + ' — ' + tec);
    return 'Compra ' + id + ' conferida' + (r.protocolos ? '. Material no nome de ' + tec + ' (' + r.protocolos + ')' : '') + (r.despesa ? '. Lançada nas despesas' : '') + '.';
  });
}

/** IA lê a foto da nota e sugere loja, número, valor e itens (precisa da chave da IA). */
function lerNotaComIA(token, foto) {
  var ok = false;
  try { exigir_(token); ok = true; } catch (e) {}
  if (!ok) exigirTecnico_(token);
  if (!cfg_('anthropic_key')) throw new Error('A leitura automática da nota precisa da chave da IA (Configurações). Preencha os campos à mão.');
  var m = String(foto || '').match(/^data:(image\/(?:jpeg|png|webp));base64,(.+)$/);
  if (!m) throw new Error('Tire a foto da nota primeiro.');
  var produtos = lerAba_('Estoque').map(function (e) { return e['Código'] + ' = ' + e['Produto']; }).join('\n');
  var txt = chamarClaude_('Você lê notas fiscais, cupons e orçamentos de lojas brasileiras. Responda SOMENTE com um JSON, sem texto em volta.',
    [{ type: 'image', source: { type: 'base64', media_type: m[1], data: m[2] } },
     { type: 'text', text: 'Leia esta nota/orçamento e responda neste formato JSON: {"loja":"","nota":"número da nota ou orçamento","valor":0.0,"itens":[{"descricao":"","quantidade":0,"codigo":"código do nosso estoque se for o mesmo produto, senão vazio"}]}\nNosso estoque (código = produto):\n' + produtos }], 1500);
  var j = String(txt || '').match(/\{[\s\S]*\}/);
  if (!j) throw new Error('A IA não conseguiu ler a nota. Preencha à mão.');
  var r;
  try { r = JSON.parse(j[0]); } catch (e) { throw new Error('A IA não conseguiu ler a nota. Preencha à mão.'); }
  var cods = {}; lerAba_('Estoque').forEach(function (e) { cods[String(e['Código'])] = 1; });
  r.itens = (r.itens || []).map(function (i) { return { descricao: String(i.descricao || ''), quantidade: num_(i.quantidade) || 1, codigo: cods[String(i.codigo || '')] ? String(i.codigo) : '' }; });
  return r;
}

/* ============================== Tela (gerada de Index.html) ============================== */
function paginaHtml_() {
  return `<!DOCTYPE html>
<html lang="pt-BR">
<head>
<base target="_top">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>ProvedorIA</title>
<style>
:root{--bg:#0b1220;--pn:#111a2e;--pn2:#16213a;--bd:#22304d;--tx:#e6edf7;--mt:#8ea0bf;--az:#3b82f6;--vd:#22c55e;--am:#f59e0b;--vm:#ef4444;--rx:#a855f7}
*{box-sizing:border-box}body{margin:0;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;background:var(--bg);color:var(--tx);font-size:14px}
a{color:#60a5fa}button{font:inherit;cursor:pointer;border:1px solid var(--bd);background:var(--pn2);color:var(--tx);padding:7px 12px;border-radius:8px}
button:hover{border-color:var(--az)}button.pri{background:var(--az);border-color:var(--az);color:#fff}button.ver{background:#7f1d1d;border-color:#991b1b}
button.pq{padding:4px 8px;font-size:12px}input,select,textarea{font:inherit;background:#0d1628;color:var(--tx);border:1px solid var(--bd);border-radius:8px;padding:8px;width:100%}
label{display:block;color:var(--mt);font-size:12px;margin:8px 0 4px}
#app{display:flex;min-height:100vh}#menu{width:220px;background:#0d1628;border-right:1px solid var(--bd);padding:14px 10px;position:sticky;top:0;height:100vh;overflow:auto;flex-shrink:0}
#menu h1{font-size:18px;margin:4px 8px 16px}#menu h1 b{color:var(--az)}#menu a{display:flex;justify-content:space-between;gap:6px;padding:9px 10px;border-radius:8px;color:var(--tx);text-decoration:none;margin-bottom:2px}
#menu a.at{background:#1d2b4a}#menu a:hover{background:#16213a}.bdg{background:var(--vm);color:#fff;border-radius:10px;padding:0 7px;font-size:11px;line-height:18px}
#main{flex:1;padding:18px 22px;min-width:0}.topo{display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:14px}
.topo h2{margin:0;font-size:20px}.sub{color:var(--mt);font-size:13px}
.grid{display:grid;gap:12px}.g4{grid-template-columns:repeat(auto-fit,minmax(180px,1fr))}.g2{grid-template-columns:repeat(auto-fit,minmax(340px,1fr))}
.card{background:var(--pn);border:1px solid var(--bd);border-radius:12px;padding:14px}.card h3{margin:0 0 10px;font-size:15px}
.kpi .n{font-size:26px;font-weight:700;margin-top:4px}.kpi .r{color:var(--mt);font-size:12px;text-transform:uppercase;letter-spacing:.4px}
table{width:100%;border-collapse:collapse}th,td{text-align:left;padding:8px;border-bottom:1px solid var(--bd);vertical-align:top}th{color:var(--mt);font-size:12px;font-weight:600}
tr:hover td{background:#0f1930}.tw{overflow:auto}
.chip{display:inline-block;border-radius:20px;padding:2px 9px;font-size:12px;border:1px solid var(--bd)}
.ok{color:var(--vd);border-color:#14532d;background:#052e16}.al{color:var(--am);border-color:#78350f;background:#2a1a05}.er{color:#f87171;border-color:#7f1d1d;background:#2a0a0a}.nt{color:var(--mt)}
.rb{border-left:4px solid var(--vd)}.rb.off{border-left-color:var(--vm)}.rb.ins{border-left-color:var(--am)}
.gs{display:grid;grid-template-columns:repeat(4,1fr);gap:8px;margin:10px 0}.gs div{background:#0d1628;border-radius:8px;padding:8px}.gs b{display:block;font-size:20px}.gs span{color:var(--mt);font-size:11px}
.barra{height:6px;background:#0d1628;border-radius:3px;margin-top:4px;overflow:hidden}.barra i{display:block;height:100%}
.lin{display:flex;gap:8px;flex-wrap:wrap;align-items:center}.vazio{color:var(--mt);padding:10px 0}
#modal{position:fixed;inset:0;background:#000a;display:none;align-items:center;justify-content:center;z-index:9;padding:14px}#modal .card{width:min(640px,100%);max-height:92vh;overflow:auto}
.f2{display:grid;grid-template-columns:1fr 1fr;gap:0 12px}
#toast{position:fixed;bottom:18px;right:18px;background:#1e293b;border:1px solid var(--bd);padding:12px 16px;border-radius:10px;display:none;z-index:10;max-width:360px}
.chat{display:flex;flex-direction:column;gap:8px;max-height:420px;overflow:auto;padding:4px}.msg{padding:10px 12px;border-radius:12px;max-width:80%;white-space:pre-wrap}.msg.eu{align-self:flex-end;background:#1d4ed8}.msg.ele{background:var(--pn2);border:1px solid var(--bd)}
#login{max-width:380px;margin:12vh auto;padding:0 16px}
.feed div{padding:6px 0;border-bottom:1px dashed var(--bd);font-size:13px}.feed small{color:var(--mt)}
@media(max-width:820px){#app{flex-direction:column}#menu{width:auto;height:auto;position:static;display:flex;overflow-x:auto;gap:4px;padding:8px}#menu h1{display:none}#menu{align-items:center}#menu a{white-space:nowrap}#menu .mst{display:none}.g4{grid-template-columns:repeat(2,1fr)}.kpi .n{font-size:20px}#main{padding:12px}.gs{grid-template-columns:repeat(2,1fr)}.f2{grid-template-columns:1fr}}
</style>
</head>
<body>
<div id="login"></div>
<div id="app" style="display:none">
  <nav id="menu"></nav>
  <main id="main"></main>
</div>
<div id="modal"><div class="card" id="mc"></div></div>
<div id="toast"></div>
<script>
var MODO = 'escritorio';
var TK = '', D = null, PAG = 'painel', TIMER = null;
var $ = function (s) { return document.querySelector(s); };
function esc(s) { return String(s === undefined || s === null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
function num(v) { if (typeof v === 'number') return v; var s = String(v || '').replace(/[R$\\s]/g, ''); if (s.indexOf(',') >= 0) s = s.replace(/\\./g, '').replace(',', '.'); var n = parseFloat(s); return isNaN(n) ? 0 : n; }
function brl(v) { return 'R$ ' + num(v).toFixed(2).replace('.', ',').replace(/\\B(?=(\\d{3})+(?!\\d))/g, '.'); }
function hoje() { var d = new Date(); return ('0' + d.getDate()).slice(-2) + '/' + ('0' + (d.getMonth() + 1)).slice(-2) + '/' + d.getFullYear(); }
function mesAtual() { var d = new Date(); return ('0' + (d.getMonth() + 1)).slice(-2) + '/' + d.getFullYear(); }
function toast(t, ms) { var e = $('#toast'); e.textContent = t; e.style.display = 'block'; clearTimeout(e._t); e._t = setTimeout(function () { e.style.display = 'none'; }, ms || 3500); }
function fone(s) { var d = String(s || '').replace(/\\D/g, ''); return d ? (d.indexOf('55') === 0 && d.length > 11 ? d : '55' + d) : ''; }
function wa(tel, txt) { return 'https://wa.me/' + fone(tel) + '?text=' + encodeURIComponent(txt); }

/* Chamada ao servidor (Apps Script). */
function api(fn) {
  var args = Array.prototype.slice.call(arguments, 1);
  return new Promise(function (ok, falha) {
    google.script.run.withSuccessHandler(ok).withFailureHandler(function (e) {
      var m = (e && e.message) || String(e);
      if (m.indexOf('SESSAO_EXPIRADA') >= 0) { sairLocal(); toast('Sua sessão expirou. Entre de novo.'); }
      falha(new Error(m.replace(/^Error:\\s*/, '')));
    })[fn].apply(null, args);
  });
}
function apiT(fn) { var a = Array.prototype.slice.call(arguments, 1); return api.apply(null, [fn, TK].concat(a)); }

/* ---------------- Login ---------------- */
function telaLogin() {
  $('#login').style.maxWidth = ''; $('#login').style.margin = '';
  $('#app').style.display = 'none'; $('#login').style.display = 'block';
  $('#login').innerHTML = '<div class="card"><h2 style="margin-top:0">⚡ Provedor<b style="color:var(--az)">IA</b></h2><div class="vazio">Carregando…</div></div>';
  api('situacaoAcesso').then(function (s) {
    var criar = !s.temSenha;
    $('#login').innerHTML = '<div class="card"><h2 style="margin-top:0">⚡ Provedor<b style="color:var(--az)">IA</b></h2><div class="sub">' + esc(s.nome) + '</div>' +
      (criar ? '<p>Primeiro acesso: crie a senha do sistema (mínimo 6 caracteres).</p>' : '') +
      '<label>Senha</label><input type="password" id="sn" autofocus>' + (criar ? '<label>Repita a senha</label><input type="password" id="sn2">' : '') +
      '<div style="margin-top:14px"><button class="pri" id="be">' + (criar ? 'Criar senha e entrar' : 'Entrar') + '</button></div><div id="le" style="color:#f87171;margin-top:10px"></div>' + (criar ? '' : '<div style="margin-top:16px"><a href="javascript:void 0" onclick="appTecnico()">🧑‍🔧 Sou técnico — abrir o app do técnico</a></div>') + '</div>';
    function vai() {
      var p = $('#sn').value; $('#le').textContent = '';
      if (criar && p !== $('#sn2').value) { $('#le').textContent = 'As senhas não são iguais.'; return; }
      $('#be').disabled = true; $('#be').textContent = 'Entrando…';
      api(criar ? 'criarSenha' : 'entrar', p).then(function (r) { TK = r.token; try { sessionStorage.setItem('ptk', TK); } catch (e) {} iniciar(); })
        .catch(function (e) { $('#le').textContent = e.message; $('#be').disabled = false; $('#be').textContent = criar ? 'Criar senha e entrar' : 'Entrar'; });
    }
    $('#be').onclick = vai; $('#login').onkeydown = function (e) { if (e.key === 'Enter') vai(); };
  }).catch(function (e) { $('#login').innerHTML = '<div class="card">Não consegui falar com o sistema: ' + esc(e.message) + '<br><br><button onclick="location.reload()">Tentar de novo</button></div>'; });
}
function sairLocal() { TK = ''; try { sessionStorage.removeItem('ptk'); } catch (e) {} clearInterval(TIMER); telaLogin(); }
function sair() { api('sair', TK).finally(sairLocal); }

/* ---------------- Carregamento ---------------- */
function iniciar() {
  $('#login').style.display = 'none'; $('#app').style.display = 'flex';
  $('#main').innerHTML = '<div class="vazio">Carregando dados da planilha…</div>';
  recarregar().then(function () { ir(location.hash.slice(1) || 'painel'); });
  clearInterval(TIMER); TIMER = setInterval(function () { if (!$('#modal').style.display || $('#modal').style.display === 'none') recarregar().then(function () { desenhar(true); }); }, 120000);
}
var ULT = 0;
function recarregar() { return apiT('carregarTudo').then(function (d) { D = d; ULT = Date.now(); menu(); }).catch(function (e) { toast('Erro: ' + e.message, 6000); }); }

var PAGS = [
  ['painel', '📊 Painel'], ['rede', '📡 Rede / RBs'], ['incidentes', '🚨 Incidentes'], ['assistente', '🤖 Assistente'],
  ['clientes', '👥 Clientes'], ['faturas', '💰 Financeiro'], ['os', '🛠️ Ordens de serviço'], ['estoque', '📦 Estoque'],
  ['comunicacao', '📣 Comunicação'], ['copiloto', '💬 Copiloto IA'], ['config', '⚙️ Configurações']
];
function menu() {
  var inc = D.incidentes.filter(function (i) { return i['Status'] === 'Aberto'; }).length;
  var off = D.rbs.filter(function (r) { return r['Status'] && r['Status'] !== 'Online'; }).length;
  var osa = D.os.filter(function (o) { return o['Status'] !== 'Concluída' && o['Status'] !== 'Cancelada'; }).length;
  var b = { incidentes: inc, rede: off, os: osa, estoque: (D.pedidos || []).filter(function (p) { return p['Situação'] === 'Pendente'; }).length + (D.compras || []).filter(function (c) { return c['Situação'] === 'A conferir'; }).length + (D.alertasEstoque || []).filter(function (a) { return a.nivel === 'er'; }).length };
  $('#menu').innerHTML = '<h1>⚡ Provedor<b>IA</b></h1>' + PAGS.map(function (p) {
    return '<a href="#' + p[0] + '" class="' + (PAG === p[0] ? 'at' : '') + '">' + p[1] + (b[p[0]] ? '<span class="bdg">' + b[p[0]] + '</span>' : '') + '</a>';
  }).join('') + '<div style="margin-top:18px;padding:0 8px" class="sub mst">' + esc(D.nome) + '<br>' + (D.automacao ? '🟢 Vigia 24h ligado' : '🟡 Vigia 24h desligado') + '<br>' + (D.ia ? '🟢 IA ligada' : '⚪ IA em modo regras') + '<br><br><button class="pq" onclick="sair()">Sair</button></div>';
}
window.onhashchange = function () { ir(location.hash.slice(1)); };
function ir(p) { if (!D) return; PAG = PAGS.some(function (x) { return x[0] === p; }) ? p : 'painel'; menu(); desenhar(); if (Date.now() - ULT > 15000) recarregar().then(function () { desenhar(true); }); }
function desenhar(silencioso) { if (!D) return; var y = window.scrollY; PAGINAS[PAG](); if (silencioso) window.scrollTo(0, y); }
function topo(t, s, botoes) { return '<div class="topo"><div><h2>' + t + '</h2><div class="sub">' + (s || '') + '</div></div><div class="lin">' + (botoes || '') + '</div></div>'; }
function chipStatus(s) {
  var m = { 'Online': 'ok', 'Ativo': 'ok', 'Paga': 'ok', 'Concluída': 'ok', 'Resolvido': 'ok', 'OK': 'ok', 'A vencer': 'nt', 'Aberta': 'al', 'Em andamento': 'al', 'Instável': 'al', 'Comprar': 'al', 'Baixo': 'ok', 'Médio': 'al',
    'Fora do ar': 'er', 'Offline': 'er', 'Vencida': 'er', 'Bloqueado': 'er', 'Aberto': 'er', 'Alto': 'er', 'Crítica': 'er', 'Alta': 'al', 'Urgente': 'er', 'Cancelado': 'nt', 'Cancelada': 'nt', 'Média': 'al' };
  return '<span class="chip ' + (m[s] || 'nt') + '">' + esc(s || '—') + '</span>';
}
function tabela(cols, linhas, vazio) {
  if (!linhas.length) return '<div class="vazio">' + (vazio || 'Nada por aqui.') + '</div>';
  return '<div class="tw"><table><tr>' + cols.map(function (c) { return '<th>' + c[0] + '</th>'; }).join('') + '</tr>' +
    linhas.map(function (l) { return '<tr>' + cols.map(function (c) { return '<td>' + c[1](l) + '</td>'; }).join('') + '</tr>'; }).join('') + '</table></div>';
}
function kpi(r, n, s, cor) { return '<div class="card kpi"><div class="r">' + r + '</div><div class="n" style="color:' + (cor || 'inherit') + '">' + n + '</div><div class="sub">' + (s || '') + '</div></div>'; }

/* ---------------- Modal / formulários ---------------- */
function abrirModal(html) { $('#mc').innerHTML = html; $('#modal').style.display = 'flex'; }
function fecharModal() { $('#modal').style.display = 'none'; }
$('#modal').onclick = function (e) { if (e.target.id === 'modal') fecharModal(); };
function campo(k, rot, v, tipo, ops) {
  var id = 'f_' + btoa(unescape(encodeURIComponent(k))).replace(/[^a-zA-Z0-9]/g, '');
  var h = '<div><label>' + rot + '</label>';
  if (ops) h += '<select data-k="' + esc(k) + '" id="' + id + '">' + ops.map(function (o) { return '<option' + (String(o) === String(v) ? ' selected' : '') + '>' + esc(o) + '</option>'; }).join('') + '</select>';
  else if (tipo === 'area') h += '<textarea data-k="' + esc(k) + '" rows="3">' + esc(v) + '</textarea>';
  else h += '<input data-k="' + esc(k) + '" type="' + (tipo || 'text') + '" value="' + esc(tipo === 'date' ? paraISO(v) : v) + '">';
  return h + '</div>';
}
function paraISO(v) { var m = String(v || '').match(/^(\\d{2})\\/(\\d{2})\\/(\\d{4})/); return m ? m[3] + '-' + m[2] + '-' + m[1] : (v || ''); }
function lerForm() { var o = {}; document.querySelectorAll('#mc [data-k]').forEach(function (e) { o[e.getAttribute('data-k')] = e.value; }); return o; }
function formulario(titulo, campos, salvar, extra) {
  abrirModal('<h3>' + titulo + '</h3><div class="f2">' + campos.join('') + '</div>' + (extra || '') +
    '<div class="lin" style="margin-top:16px"><button class="pri" id="bs">Salvar</button><button onclick="fecharModal()">Cancelar</button></div>');
  $('#bs').onclick = function () {
    $('#bs').disabled = true; $('#bs').textContent = 'Salvando…';
    Promise.resolve(salvar(lerForm())).then(function (m) { fecharModal(); toast(typeof m === 'string' ? m : 'Salvo na planilha.'); return recarregar(); }).then(function () { desenhar(); })
      .catch(function (e) { toast('Erro: ' + e.message, 6000); $('#bs').disabled = false; $('#bs').textContent = 'Salvar'; });
  };
}
function acao(p, msg) { toast('Aguarde…', 20000); return p.then(function (m) { toast(typeof m === 'string' ? m : (msg || 'Feito.')); return recarregar(); }).then(function () { desenhar(); }).catch(function (e) { toast('Erro: ' + e.message, 7000); }); }
function confirmar(t) { return window.confirm(t); }

/* ---------------- Mini gráfico SVG ---------------- */
function grafico(pts, campos, alt) {
  alt = alt || 140; var W = 600;
  if (pts.length < 2) return '<div class="vazio">Ainda poucas leituras para o gráfico (o vigia lê a cada 5 minutos).</div>';
  var max = 1; campos.forEach(function (c) { pts.forEach(function (p) { max = Math.max(max, num(p[c[0]])); }); });
  var sx = function (i) { return 30 + i * (W - 40) / (pts.length - 1); }, sy = function (v) { return alt - 18 - num(v) / max * (alt - 30); };
  var s = '<svg viewBox="0 0 ' + W + ' ' + alt + '" style="width:100%;height:' + alt + 'px">';
  [0, .5, 1].forEach(function (f) { var y = sy(max * f); s += '<line x1="30" x2="' + (W - 10) + '" y1="' + y + '" y2="' + y + '" stroke="#22304d"/><text x="2" y="' + (y + 4) + '" fill="#8ea0bf" font-size="10">' + Math.round(max * f) + '</text>'; });
  campos.forEach(function (c) { s += '<polyline fill="none" stroke="' + c[1] + '" stroke-width="2" points="' + pts.map(function (p, i) { return sx(i) + ',' + sy(p[c[0]]); }).join(' ') + '"/>'; });
  s += '<text x="30" y="' + (alt - 3) + '" fill="#8ea0bf" font-size="10">' + esc(pts[0].t) + '</text><text x="' + (W - 10) + '" y="' + (alt - 3) + '" fill="#8ea0bf" font-size="10" text-anchor="end">' + esc(pts[pts.length - 1].t) + '</text>';
  return s + '</svg><div class="lin sub">' + campos.map(function (c) { return '<span style="color:' + c[1] + '">■ ' + c[2] + '</span>'; }).join('') + '</div>';
}

/* ================= Páginas ================= */
var PAGINAS = {};

PAGINAS.painel = function () {
  var cli = D.clientes, at = cli.filter(function (c) { return c['Status'] === 'Ativo'; });
  var mrr = at.reduce(function (a, c) { return a + num(c['Valor do plano (R$)']); }, 0);
  var venc = D.faturas.filter(function (f) { return f['Situação'] === 'Vencida'; });
  var mes = mesAtual();
  var recebido = D.faturas.filter(function (f) { return f['Mês do pagamento'] === mes; }).reduce(function (a, f) { return a + num(f['Valor pago (R$)']); }, 0);
  var desp = D.despesas.filter(function (d) { return d['Mês'] === mes && d['Situação'] === 'Paga'; }).reduce(function (a, d) { return a + num(d['Valor (R$)']); }, 0);
  var incAb = D.incidentes.filter(function (i) { return i['Status'] === 'Aberto'; });
  var osAb = D.os.filter(function (o) { return o['Status'] !== 'Concluída' && o['Status'] !== 'Cancelada'; });
  var ppp = D.rbs.reduce(function (a, r) { return a + num(r['Clientes PPPoE']); }, 0);
  var rbOn = D.rbs.filter(function (r) { return r['Status'] === 'Online'; }).length;
  var atencao = [];
  incAb.forEach(function (i) { atencao.push('🚨 <b>' + esc(i['RB']) + '</b>: ' + esc(i['Tipo']) + ' — ' + esc(i['Descrição'])); });
  D.rbs.filter(function (r) { return r['Status'] && r['Status'] !== 'Online'; }).forEach(function (r) { atencao.push('📡 RB <b>' + esc(r['Nome']) + '</b> está ' + esc(r['Status'])); });
  if (venc.length) atencao.push('💰 ' + venc.length + ' faturas vencidas (' + brl(venc.reduce(function (a, f) { return a + num(f['Valor (R$)']); }, 0)) + ') — <a href="#faturas">cobrar</a>');
  D.estoque.filter(function (e) { return num(e['Comprar (quantidade sugerida)']) > 0; }).forEach(function (e) { atencao.push('📦 Comprar ' + esc(e['Comprar (quantidade sugerida)']) + ' ' + esc(e['Unidade']) + ' de <b>' + esc(e['Produto']) + '</b> (saldo ' + esc(e['Saldo atual']) + ')'); });
  var risco = cli.filter(function (c) { return c['Risco de perder o cliente'] === 'Alto' && c['Status'] !== 'Cancelado'; });
  if (risco.length) atencao.push('⚠️ ' + risco.length + ' clientes com risco alto de cancelar — <a href="#clientes">ver</a>');
  if (osAb.length) atencao.push('🛠️ ' + osAb.length + ' ordens de serviço em aberto');
  (D.alertasEstoque || []).forEach(function (a) { atencao.push((a.nivel === 'er' ? '🚫 ' : '📦 ') + esc(a.texto) + ' — <a href="#estoque">estoque</a>'); });
  var pedPend = (D.pedidos || []).filter(function (p) { return p['Situação'] === 'Pendente'; }).length;
  if (pedPend) atencao.push('📥 ' + pedPend + ' pedidos de material dos técnicos esperando — <a href="#estoque" onclick="EST_ABA=\\'pedidos\\'">ver</a>');
  $('#main').innerHTML = topo('Painel', esc(D.nome) + ' · atualizado ' + esc(D.agora), '<button onclick="acao(Promise.resolve(),\\'Atualizado\\')">🔄 Atualizar</button>') +
    '<div class="grid g4">' + kpi('Clientes ativos', at.length, cli.length + ' cadastrados') + kpi('Receita mensal', brl(mrr), 'planos ativos') +
    kpi('Recebido no mês', brl(recebido), 'despesas pagas ' + brl(desp)) + kpi('Em atraso', brl(venc.reduce(function (a, f) { return a + num(f['Valor (R$)']); }, 0)), venc.length + ' faturas', venc.length ? 'var(--vm)' : '') +
    kpi('Clientes conectados', ppp, 'PPPoE nas RBs') + kpi('RBs online', rbOn + '/' + D.rbs.length, D.automacao ? 'vigiadas a cada 5 min' : 'vigia desligado', rbOn < D.rbs.length ? 'var(--vm)' : 'var(--vd)') +
    kpi('Incidentes abertos', incAb.length, '', incAb.length ? 'var(--vm)' : 'var(--vd)') + kpi('OS em aberto', osAb.length, '') + '</div>' +
    '<div class="grid g2" style="margin-top:12px"><div class="card"><h3>O que precisa de atenção agora</h3>' + (atencao.length ? '<div class="feed">' + atencao.map(function (a) { return '<div>' + a + '</div>'; }).join('') + '</div>' : '<div class="vazio">Tudo tranquilo 🎉</div>') + '</div>' +
    '<div class="card"><h3>Rede</h3>' + D.rbs.map(function (r) { return '<div class="lin" style="justify-content:space-between;padding:6px 0;border-bottom:1px solid var(--bd)"><span><b>' + esc(r['Nome']) + '</b> <span class="sub">' + esc(r['Local / POP']) + '</span></span><span>' + chipStatus(r['Status'] || 'Sem leitura') + ' <span class="sub">CPU ' + esc(r['CPU %']) + '% · ' + esc(r['Clientes PPPoE']) + ' clientes</span></span></div>'; }).join('') + '<div style="margin-top:10px"><a href="#rede">Abrir monitoramento →</a></div></div></div>';
};

/* ---------- Rede / RBs ---------- */
PAGINAS.rede = function () {
  var bt = '<button class="pri" onclick="formRB()">+ Cadastrar RB</button>' + (D.automacao ? '' : '<button onclick="ligarVigia()">▶️ Ligar vigia 24h</button>');
  $('#main').innerHTML = topo('Monitoramento das RBs', 'RouterOS 7 pela API REST. ' + (D.automacao ? 'O vigia lê todas as RBs a cada 5 minutos, mesmo com o site fechado.' : '<b style="color:var(--am)">O vigia automático está desligado.</b>'), bt) +
    (D.rbs.length ? '<div class="grid g2">' + D.rbs.map(cartaoRB).join('') + '</div>' : '<div class="card vazio">Nenhuma RB cadastrada.</div>') +
    '<div class="card" style="margin-top:12px"><h3>Outros equipamentos (OLTs, switches, rádios)</h3>' + tabela([
      ['Nome', function (e) { return '<b>' + esc(e['Nome']) + '</b><div class="sub">' + esc(e['Tipo']) + ' ' + esc(e['Fabricante']) + ' ' + esc(e['Modelo']) + '</div>'; }],
      ['IP', function (e) { return esc(e['IP de gerência']); }], ['Local', function (e) { return esc(e['Local / POP']); }],
      ['Status', function (e) { return chipStatus(e['Status']); }], ['Clientes', function (e) { return esc(e['Clientes ligados']); }],
      ['', function (e) { return '<button class="pq" onclick="formEquip(' + e._linha + ')">Editar</button>'; }]
    ], D.equipamentos) + '<div style="margin-top:8px"><button class="pq" onclick="formEquip()">+ Equipamento</button></div></div>';
};
function cartaoRB(r) {
  var st = r['Status'] || 'Sem leitura', cls = st === 'Online' ? '' : st === 'Instável' ? 'ins' : 'off';
  var cor = function (v, a, b) { v = num(v); return v >= b ? 'var(--vm)' : v >= a ? 'var(--am)' : 'var(--vd)'; };
  var demo = String(r['Endereço (IP ou DNS)']) === 'demo';
  var ifs = (r._ifs || []).map(function (i) { return '<span class="chip ' + (i.desligada ? 'nt' : i.ativa ? 'ok' : 'er') + '" title="' + esc(i.comentario) + '">' + esc(i.nome) + '</span>'; }).join(' ');
  return '<div class="card rb ' + cls + '"><div class="lin" style="justify-content:space-between"><div><b style="font-size:16px">' + esc(r['Nome']) + '</b><div class="sub">' + esc(r['Placa']) + ' · ' + esc(demo ? 'demonstração' : r['Endereço (IP ou DNS)']) + ' · ' + esc(r['Local / POP']) + '</div></div>' + chipStatus(st) + '</div>' +
    '<div class="gs"><div><span>CPU</span><b style="color:' + cor(r['CPU %'], 70, 90) + '">' + esc(r['CPU %'] === '' ? '—' : r['CPU %'] + '%') + '</b><div class="barra"><i style="width:' + num(r['CPU %']) + '%;background:' + cor(r['CPU %'], 70, 90) + '"></i></div></div>' +
    '<div><span>Memória</span><b style="color:' + cor(r['Memória %'], 80, 92) + '">' + esc(r['Memória %'] === '' ? '—' : r['Memória %'] + '%') + '</b><div class="barra"><i style="width:' + num(r['Memória %']) + '%;background:' + cor(r['Memória %'], 80, 92) + '"></i></div></div>' +
    '<div><span>Temperatura</span><b style="color:' + cor(r['Temperatura'], 60, 70) + '">' + esc(r['Temperatura'] === '' ? '—' : r['Temperatura'] + '°C') + '</b></div>' +
    '<div><span>Clientes PPPoE</span><b>' + esc(r['Clientes PPPoE'] === '' ? '—' : r['Clientes PPPoE']) + '</b></div></div>' +
    '<div class="sub">Ligada há ' + esc(r['Ligada há'] || '—') + ' · RouterOS ' + esc(r['Versão'] || '—') + ' · leitura ' + esc(r['Última leitura'] || 'nunca') + '</div>' +
    (r['Erro'] ? '<div style="color:#f87171;margin-top:6px">⚠️ ' + esc(r['Erro']) + '</div>' : '') +
    (ifs ? '<div style="margin-top:8px">' + ifs + '</div>' : '') +
    '<div class="lin" style="margin-top:10px"><button class="pq" onclick="lerRB(\\'' + esc(r['Nome']) + '\\')">🔄 Ler agora</button><button class="pq" onclick="historicoRB(\\'' + esc(r['Nome']) + '\\')">📈 Histórico</button><button class="pq" onclick="pingRB(\\'' + esc(r['Nome']) + '\\')">📶 Ping pela RB</button><button class="pq" onclick="formRB(' + r._linha + ')">Editar</button></div></div>';
}
function rbPorLinha(l) { return D.rbs.filter(function (r) { return r._linha === l; })[0] || {}; }
function formRB(l) {
  var r = l ? rbPorLinha(l) : { 'HTTPS': 'Sim', 'Porta': '' };
  formulario(l ? 'Editar RB' : 'Cadastrar RB', [campo('Nome', 'Nome (ex.: BNG Centro)', r['Nome']), campo('Endereço (IP ou DNS)', 'IP público ou DNS da RB', r['Endereço (IP ou DNS)']),
    campo('Porta', 'Porta do www-ssl (vazio = 443)', r['Porta']), campo('HTTPS', 'Usar HTTPS', r['HTTPS'] || 'Sim', null, ['Sim', 'Não']),
    campo('Usuário', 'Usuário da RB', r['Usuário']), campo('_senha', l ? 'Senha (deixe vazio para manter)' : 'Senha', '', 'password'), campo('Local / POP', 'Local / POP', r['Local / POP'])],
    function (o) { var s = o._senha; delete o._senha; return apiT('salvarRB', l || null, o, s).then(function () { return 'RB salva. Clique em "Ler agora" para testar.'; }); },
    '<div class="sub" style="margin-top:10px">A senha fica guardada só no Google (não vai para a planilha). Na RB: <code>/ip service enable www-ssl</code> e um usuário do grupo <code>read,api,rest-api</code>' +
    ' (+<code>write</code> para bloquear/reconectar). Use <b>demo</b> no endereço para ver dados de exemplo.' + (l ? '<div style="margin-top:10px"><button class="pq ver" onclick="if(confirmar(\\'Apagar esta RB?\\'))acao(apiT(\\'apagarLinha\\',\\'RBs\\',' + l + ')).then(fecharModal)">Apagar RB</button></div>' : '') + '</div>');
}
function lerRB(n) { acao(apiT('lerRBAgora', n).then(function (r) { return r.ok ? 'Leitura feita: CPU ' + r.coleta.cpu + '%, ' + r.coleta.pppoe + ' clientes conectados.' : 'Não consegui ler: ' + r.erro; })); }
function ligarVigia() { acao(apiT('ligarAutomacoes')); }
function historicoRB(n) {
  abrirModal('<h3>📈 ' + esc(n) + ' — últimas 24h</h3><div id="hg" class="vazio">Carregando…</div><div style="margin-top:12px"><button onclick="fecharModal()">Fechar</button></div>');
  apiT('leiturasDaRB', n).then(function (p) { p = p.filter(function (x) { return x.st === 'Online'; }); $('#hg').innerHTML = '<b>Clientes conectados</b>' + grafico(p, [['ppp', '#3b82f6', 'PPPoE']]) + '<b>CPU, memória e temperatura</b>' + grafico(p, [['cpu', '#22c55e', 'CPU %'], ['mem', '#a855f7', 'Memória %'], ['temp', '#f59e0b', 'Temp °C']]); })
    .catch(function (e) { $('#hg').textContent = e.message; });
}
function pingRB(n) {
  abrirModal('<h3>📶 Ping a partir de ' + esc(n) + '</h3><label>Endereço (IP do cliente, da OLT, 8.8.8.8…)</label><input id="pa" value="8.8.8.8"><div id="pr" style="margin-top:10px"></div><div class="lin" style="margin-top:12px"><button class="pri" id="pb">Pingar</button><button onclick="fecharModal()">Fechar</button></div>');
  $('#pb').onclick = function () { $('#pr').textContent = 'Pingando…'; apiT('pingPelaRB', n, $('#pa').value).then(function (r) { $('#pr').innerHTML = (r.recebidos ? '✅' : '❌') + ' ' + r.recebidos + ' de ' + r.enviados + ' respostas · perda ' + esc(r.perda) + '% · média ' + esc(r.media || '—'); }).catch(function (e) { $('#pr').textContent = e.message; }); };
}
function formEquip(l) {
  var e = l ? D.equipamentos.filter(function (x) { return x._linha === l; })[0] : {};
  formulario(l ? 'Editar equipamento' : 'Novo equipamento', [campo('Nome', 'Nome', e['Nome']), campo('Tipo', 'Tipo', e['Tipo'] || 'OLT', null, ['OLT', 'Switch', 'Rádio', 'Roteador', 'Servidor', 'Outro']),
    campo('Fabricante', 'Fabricante', e['Fabricante']), campo('Modelo', 'Modelo', e['Modelo']), campo('IP de gerência', 'IP de gerência', e['IP de gerência']), campo('Local / POP', 'Local / POP', e['Local / POP']),
    campo('Status', 'Status', e['Status'] || 'Online', null, ['Online', 'Instável', 'Offline', 'Manutenção']), campo('Observações', 'Observações', e['Observações'])],
    function (o) { o['Última verificação'] = hoje(); return apiT('salvarLinha', 'Equipamentos', l || null, o); });
}

/* ---------- Incidentes ---------- */
PAGINAS.incidentes = function () {
  var l = D.incidentes.slice().reverse();
  var ab = l.filter(function (i) { return i['Status'] === 'Aberto'; });
  $('#main').innerHTML = topo('Incidentes de rede', 'Abertos e resolvidos sozinhos pelo vigia. Você recebe o aviso no e-mail/Telegram.') +
    '<div class="card"><h3>Abertos (' + ab.length + ')</h3>' + tabInc(ab, true) + '</div><div class="card" style="margin-top:12px"><h3>Histórico</h3>' + tabInc(l.filter(function (i) { return i['Status'] !== 'Aberto'; }).slice(0, 60)) + '</div>';
};
function tabInc(l, acoes) {
  return tabela([['Quando', function (i) { return esc(i['Data']); }], ['RB', function (i) { return '<b>' + esc(i['RB']) + '</b>'; }], ['Problema', function (i) { return chipStatus(i['Gravidade']) + ' <b>' + esc(i['Tipo']) + '</b><div>' + esc(i['Descrição']) + '</div><div class="sub">💡 ' + esc(i['O que fazer']) + '</div>'; }],
    ['Situação', function (i) { return chipStatus(i['Status']) + (i['Resolvido em'] ? '<div class="sub">' + esc(i['Resolvido em']) + '</div>' : '') + (i['OS aberta'] ? '<div class="sub">OS aberta</div>' : ''); }],
    ['', function (i) { return acoes ? '<button class="pq" onclick="acao(apiT(\\'resolverIncidente\\',' + i._linha + '),\\'Marcado como resolvido\\')">Resolvido</button>' : ''; }]], l, acoes ? 'Nenhum incidente aberto. Rede tranquila 🎉' : 'Sem histórico ainda.');
}

/* ---------- Assistente ---------- */
PAGINAS.assistente = function () {
  var hoje_ = hoje();
  var incHoje = D.incidentes.filter(function (i) { return String(i['Data']).indexOf(hoje_) === 0; }).length;
  var atHoje = D.atendimentos.filter(function (a) { return String(a['Data']).indexOf(hoje_) === 0; }).length;
  var acHoje = D.registro.filter(function (a) { return String(a['Data']).indexOf(hoje_) === 0; }).length;
  $('#main').innerHTML = topo('🤖 Assistente virtual', 'Trabalha 24 horas: vigia as RBs, abre incidentes e OS, avisa você e atende os clientes no WhatsApp.', '<button onclick="simulador()">💬 Testar atendimento</button><button onclick="ir(\\'config\\');location.hash=\\'config\\'">⚙️ Configurar</button>') +
    '<div class="card lin" style="margin-bottom:12px">' + (D.automacao ? '<span class="chip ok">Vigia 24h ligado</span>' : '<span class="chip al">Vigia 24h desligado</span> <button class="pq" onclick="ligarVigia()">Ligar agora</button>') + (D.ia ? '<span class="chip ok">IA ligada</span>' : '<span class="chip al">IA em modo regras (sem chave)</span>') + '</div>' +
    '<div class="grid g4">' + kpi('Incidentes hoje', incHoje) + kpi('Atendimentos hoje', atHoje) + kpi('Ações do assistente hoje', acHoje) + kpi('RBs vigiadas', D.rbs.length) + '</div>' +
    '<div class="grid g2" style="margin-top:12px"><div class="card"><h3>📝 O que o assistente fez</h3><div class="feed">' + (D.registro.slice().reverse().slice(0, 30).map(function (r) { return '<div><small>' + esc(r['Data']) + '</small> <b>' + esc(r['Ação']) + '</b> — ' + esc(r['Detalhe']) + '</div>'; }).join('') || '<div class="vazio">Nada ainda.</div>') + '</div></div>' +
    '<div class="card"><h3>💬 Atendimentos no WhatsApp</h3>' + tabela([['Quando', function (a) { return esc(a['Data']); }], ['Cliente', function (a) { return '<b>' + esc(a['Cliente'] || a['Telefone']) + '</b>'; }], ['Conversa', function (a) { return '<div>👤 ' + esc(a['Mensagem do cliente']) + '</div><div class="sub">🤖 ' + esc(String(a['Resposta']).slice(0, 160)) + '</div>'; }]], D.atendimentos.slice().reverse().slice(0, 30), 'Nenhum atendimento ainda.') + '</div></div>';
};
function simulador() {
  var ops = D.clientes.filter(function (c) { return c['WhatsApp']; }).map(function (c) { return '<option value="' + esc(c['WhatsApp']) + '">' + esc(c['Nome']) + ' — ' + esc(c['WhatsApp']) + '</option>'; }).join('');
  abrirModal('<h3>💬 Testar o atendente virtual</h3><div class="sub">Escreva como se fosse o cliente no WhatsApp. Nada é enviado de verdade.</div><label>Cliente</label><select id="st">' + ops + '<option value="11900000000">Número desconhecido</option></select>' +
    '<div class="lin" style="margin:10px 0">' + ['Estou sem internet', 'Quero a segunda via do boleto', 'Quero falar com um atendente', 'Oi'].map(function (t) { return '<button class="pq" onclick="$(\\'#sm\\').value=this.textContent;envSim()">' + t + '</button>'; }).join('') + '</div>' +
    '<div class="chat" id="sc"></div><div class="lin" style="margin-top:10px;flex-wrap:nowrap"><input id="sm" placeholder="Mensagem do cliente…"><button class="pri" onclick="envSim()">Enviar</button></div><div style="margin-top:10px"><button onclick="fecharModal();recarregar().then(function(){desenhar()})">Fechar</button></div>');
  $('#sm').onkeydown = function (e) { if (e.key === 'Enter') envSim(); };
}
function envSim() {
  var t = $('#sm').value.trim(); if (!t) return; $('#sm').value = '';
  $('#sc').insertAdjacentHTML('beforeend', '<div class="msg eu">' + esc(t) + '</div>');
  apiT('simularAtendimento', $('#st').value, t).then(function (r) { $('#sc').insertAdjacentHTML('beforeend', '<div class="msg ele">' + esc(r) + '</div>'); $('#sc').scrollTop = 1e6; }).catch(function (e) { toast(e.message); });
}

/* ---------- Clientes ---------- */
var FILTRO_CLI = '';
PAGINAS.clientes = function () {
  var f = FILTRO_CLI.toLowerCase();
  var l = D.clientes.filter(function (c) { return !f || JSON.stringify(c).toLowerCase().indexOf(f) >= 0; });
  $('#main').innerHTML = topo('Clientes', D.clientes.length + ' cadastrados', '<input id="bc" placeholder="Buscar nome, CPF, bairro, login…" value="' + esc(FILTRO_CLI) + '" style="width:260px"><button class="pri" onclick="formCliente()">+ Novo cliente</button>') +
    '<div class="card">' + tabela([
      ['Cliente', function (c) { return '<b>' + esc(c['Nome']) + '</b><div class="sub">' + esc(c['Bairro']) + ' · ' + esc(c['Login PPPoE']) + '</div>'; }],
      ['Plano', function (c) { return esc(c['Plano']) + '<div class="sub">' + esc(c['Valor do plano (R$)'] ? brl(c['Valor do plano (R$)']) : '') + ' · dia ' + esc(c['Dia de vencimento']) + '</div>'; }],
      ['Status', function (c) { return chipStatus(c['Status']); }],
      ['Em atraso', function (c) { return num(c['Valor em atraso (R$)']) ? '<b style="color:#f87171">' + brl(c['Valor em atraso (R$)']) + '</b>' : '—'; }],
      ['Risco', function (c) { return chipStatus(c['Risco de perder o cliente']) + '<div class="sub">' + esc(c['Ação sugerida'] !== 'Nenhuma' ? c['Ação sugerida'] : '') + '</div>'; }],
      ['', function (c) { return '<div class="lin">' + (c['WhatsApp'] ? '<a class="chip" target="_blank" href="' + wa(c['WhatsApp'], 'Olá ' + String(c['Nome']).split(' ')[0] + '!') + '">WhatsApp</a>' : '') + '<button class="pq" onclick="formCliente(' + c._linha + ')">Editar</button>' +
        (c['Status'] === 'Bloqueado' ? '<button class="pq" onclick="acao(apiT(\\'bloquearCliente\\',' + c._linha + ',false))">Liberar</button>' : c['Status'] === 'Ativo' ? '<button class="pq" onclick="if(confirmar(\\'Bloquear ' + esc(c['Nome']) + '?\\'))acao(apiT(\\'bloquearCliente\\',' + c._linha + ',true))">Bloquear</button>' : '') + '</div>'; }]
    ], l, 'Nenhum cliente encontrado.') + '</div>';
  var b = $('#bc'); b.oninput = function () { FILTRO_CLI = b.value; clearTimeout(b._t); b._t = setTimeout(function () { PAGINAS.clientes(); var n = $('#bc'); n.focus(); n.setSelectionRange(n.value.length, n.value.length); }, 300); };
};
function formCliente(l) {
  var c = l ? D.clientes.filter(function (x) { return x._linha === l; })[0] : { 'Status': 'Ativo', 'Aceita mensagens': 'Sim', 'Dia de vencimento': 10, 'Data de instalação': hoje() };
  var planos = D.planos.map(function (p) { return p['Plano']; });
  var equips = [''].concat(D.equipamentos.map(function (e) { return e['Nome']; }));
  formulario(l ? 'Editar cliente' : 'Novo cliente', [campo('Nome', 'Nome completo', c['Nome']), campo('CPF/CNPJ', 'CPF/CNPJ', c['CPF/CNPJ']), campo('WhatsApp', 'WhatsApp', c['WhatsApp']), campo('E-mail', 'E-mail', c['E-mail']),
    campo('Endereço', 'Endereço', c['Endereço']), campo('Bairro', 'Bairro', c['Bairro']), campo('Cidade', 'Cidade', c['Cidade']), campo('Plano', 'Plano', c['Plano'] || planos[0], null, planos),
    campo('Dia de vencimento', 'Dia de vencimento', c['Dia de vencimento'], 'number'), campo('Status', 'Status', c['Status'], null, ['Ativo', 'Bloqueado', 'Suspenso', 'Cancelado']),
    campo('Login PPPoE', 'Login PPPoE', c['Login PPPoE']), campo('Equipamento', 'Equipamento (OLT/POP)', c['Equipamento'], null, equips),
    campo('Data de instalação', 'Data de instalação', c['Data de instalação'], 'date'), campo('Aceita mensagens', 'Aceita mensagens', c['Aceita mensagens'] || 'Sim', null, ['Sim', 'Não']), campo('Observações', 'Observações', c['Observações'], 'area')],
    function (o) { if (!o['Nome']) throw new Error('Informe o nome.'); o['Dia de vencimento'] = num(o['Dia de vencimento']) || 10; return apiT('salvarLinha', 'Clientes', l || null, o); });
}

/* ---------- Financeiro ---------- */
var FIN_FILTRO = 'Vencida';
PAGINAS.faturas = function () {
  var mes = mesAtual();
  var venc = D.faturas.filter(function (f) { return f['Situação'] === 'Vencida'; });
  var aVencer = D.faturas.filter(function (f) { return f['Situação'] === 'A vencer'; });
  var receb = D.faturas.filter(function (f) { return f['Mês do pagamento'] === mes; }).reduce(function (a, f) { return a + num(f['Valor pago (R$)']); }, 0);
  var despMes = D.despesas.filter(function (d) { return d['Mês'] === mes; });
  var despPagas = despMes.filter(function (d) { return d['Situação'] === 'Paga'; }).reduce(function (a, d) { return a + num(d['Valor (R$)']); }, 0);
  var l = D.faturas.filter(function (f) { return FIN_FILTRO === 'Todas' || f['Situação'] === FIN_FILTRO; }).slice().reverse().slice(0, 300);
  $('#main').innerHTML = topo('Financeiro', 'Mês ' + mes, '<button class="pri" onclick="gerarMes()">⚡ Gerar faturas do mês</button><button onclick="formFatura()">+ Fatura avulsa</button><button onclick="formDespesa()">+ Despesa</button>') +
    '<div class="grid g4">' + kpi('Recebido no mês', brl(receb), '', 'var(--vd)') + kpi('Em atraso', brl(venc.reduce(function (a, f) { return a + num(f['Valor (R$)']); }, 0)), venc.length + ' faturas', 'var(--vm)') +
    kpi('A receber', brl(aVencer.reduce(function (a, f) { return a + num(f['Valor (R$)']); }, 0)), aVencer.length + ' faturas') + kpi('Despesas pagas no mês', brl(despPagas), 'saldo ' + brl(receb - despPagas)) + '</div>' +
    '<div class="card" style="margin-top:12px"><div class="lin" style="justify-content:space-between"><h3>Faturas</h3><div class="lin">' + ['Vencida', 'A vencer', 'Paga', 'Todas'].map(function (s) { return '<button class="pq' + (FIN_FILTRO === s ? ' pri' : '') + '" onclick="FIN_FILTRO=\\'' + s + '\\';PAGINAS.faturas()">' + s + '</button>'; }).join('') + '</div></div>' +
    tabela([['Cliente', function (f) { return '<b>' + esc(f['Cliente']) + '</b><div class="sub">' + esc(f['Competência (mês/ano)']) + '</div>'; }], ['Valor', function (f) { return brl(f['Valor (R$)']); }],
      ['Vencimento', function (f) { return esc(f['Vencimento']) + (f['Dias em atraso'] ? '<div class="sub" style="color:#f87171">' + esc(f['Dias em atraso']) + ' dias</div>' : ''); }], ['Situação', function (f) { return chipStatus(f['Situação']) + (f['Pago em'] ? '<div class="sub">pago ' + esc(f['Pago em']) + ' · ' + esc(f['Forma de pagamento']) + '</div>' : ''); }],
      ['', function (f) { return f['Situação'] === 'Paga' || f['Situação'] === 'Cancelada' ? '' : '<div class="lin"><button class="pq pri" onclick="baixa(' + f._linha + ',\\'' + esc(f['Valor (R$)']) + '\\')">Recebi</button>' + (f['WhatsApp'] ? '<a class="chip" target="_blank" href="' + wa(f['WhatsApp'], 'Olá, ' + String(f['Cliente']).split(' ')[0] + '! Sua fatura de ' + brl(f['Valor (R$)']) + ' ' + (f['Situação'] === 'Vencida' ? 'venceu' : 'vence') + ' em ' + f['Vencimento'] + '. Posso te enviar o PIX?') + '">Cobrar</a>' : '') + '</div>'; }]], l, 'Nenhuma fatura nesta situação.') + '</div>' +
    '<div class="card" style="margin-top:12px"><h3>Despesas</h3>' + tabela([['Descrição', function (d) { return '<b>' + esc(d['Descrição']) + '</b><div class="sub">' + esc(d['Categoria']) + '</div>'; }], ['Valor', function (d) { return brl(d['Valor (R$)']); }], ['Vencimento', function (d) { return esc(d['Vencimento']); }], ['Situação', function (d) { return chipStatus(d['Situação']); }],
      ['', function (d) { return d['Situação'] === 'Paga' ? '' : '<button class="pq" onclick="acao(apiT(\\'salvarLinha\\',\\'Despesas\\',' + d._linha + ',{\\'Pago em\\':\\'' + hoje() + '\\'}),\\'Despesa paga\\')">Paguei</button>'; }]], D.despesas.slice().reverse().slice(0, 60)) + '</div>';
};
function gerarMes() { var m = prompt('Gerar faturas de qual mês? (mm/aaaa)', mesAtual()); if (m) acao(apiT('gerarFaturasDoMes', m.trim()).then(function (n) { return n + ' faturas geradas para ' + m + '.'; })); }
function baixa(l, v) {
  formulario('Registrar pagamento', [campo('valor', 'Valor recebido', num(v).toFixed(2).replace('.', ',')), campo('forma', 'Forma', 'PIX', null, ['PIX', 'Boleto', 'Dinheiro', 'Cartão', 'Transferência']), campo('data', 'Data', hoje(), 'date')],
    function (o) { var d = o.data.split('-'); return apiT('darBaixaFatura', l, o.valor, o.forma, d.length === 3 ? d[2] + '/' + d[1] + '/' + d[0] : hoje()); });
}
function formFatura() {
  formulario('Fatura avulsa', [campo('Cliente', 'Cliente', '', null, D.clientes.map(function (c) { return c['Nome']; })), campo('Competência (mês/ano)', 'Competência (mm/aaaa)', mesAtual()), campo('Valor (R$)', 'Valor', ''), campo('Vencimento', 'Vencimento', '', 'date')],
    function (o) { o['Valor (R$)'] = num(o['Valor (R$)']); o['Competência (mês/ano)'] = "'" + o['Competência (mês/ano)']; return apiT('salvarLinha', 'Faturas', null, o); });
}
function formDespesa() {
  formulario('Nova despesa', [campo('Descrição', 'Descrição', ''), campo('Categoria', 'Categoria', 'Link / Trânsito', null, ['Link / Trânsito', 'Salários', 'Energia', 'Aluguel', 'Equipamentos', 'Impostos', 'Veículos', 'Outros']), campo('Valor (R$)', 'Valor', ''), campo('Vencimento', 'Vencimento', '', 'date'), campo('Pago em', 'Pago em (vazio se não pagou)', '', 'date')],
    function (o) { o['Valor (R$)'] = num(o['Valor (R$)']); return apiT('salvarLinha', 'Despesas', null, o); });
}

/* ---------- OS ---------- */
PAGINAS.os = function () {
  var ab = D.os.filter(function (o) { return o['Status'] !== 'Concluída' && o['Status'] !== 'Cancelada'; }).sort(function (a, b) { return num(b['Pontuação de prioridade']) - num(a['Pontuação de prioridade']); });
  var fe = D.os.filter(function (o) { return o['Status'] === 'Concluída' || o['Status'] === 'Cancelada'; }).slice().reverse().slice(0, 40);
  var cols = [['Nº', function (o) { return esc(o['Nº']); }], ['Cliente', function (o) { return '<b>' + esc(o['Cliente']) + '</b><div class="sub">' + esc(o['Bairro']) + '</div>'; }],
    ['Problema', function (o) { return chipStatus(o['Prioridade']) + ' ' + esc(o['Tipo']) + '<div>' + esc(o['Descrição do problema']) + '</div>' + (o['Solução aplicada'] ? '<div class="sub">✔ ' + esc(o['Solução aplicada']) + '</div>' : ''); }],
    ['Técnico', function (o) { return esc(o['Técnico']) + '<div class="sub">' + esc(o['Agendada para']) + '</div>'; }], ['Status', function (o) { return chipStatus(o['Status']) + '<div class="sub">' + esc(o['Dias em aberto'] ? o['Dias em aberto'] + ' dias' : '') + '</div>'; }],
    ['', function (o) { return o['Status'] === 'Concluída' ? '' : '<div class="lin"><button class="pq" onclick="formOS(' + o._linha + ')">Editar</button><button class="pq pri" onclick="concluir(' + o._linha + ')">Concluir</button>' + (o['WhatsApp do cliente'] ? '<a class="chip" target="_blank" href="' + wa(o['WhatsApp do cliente'], 'Olá! Aqui é do ' + D.nome + ' sobre o seu chamado.') + '">WhatsApp</a>' : '') + '</div>'; }]];
  $('#main').innerHTML = topo('Ordens de serviço', 'Ordenadas pela urgência', '<button class="pri" onclick="formOS()">+ Nova OS</button>') + '<div class="card"><h3>Em aberto (' + ab.length + ')</h3>' + tabela(cols, ab, 'Nenhuma OS aberta.') + '</div><div class="card" style="margin-top:12px"><h3>Concluídas</h3>' + tabela(cols, fe) + '</div>';
};
function formOS(l) {
  var o = l ? D.os.filter(function (x) { return x._linha === l; })[0] : { 'Tipo': 'Reparo', 'Prioridade': 'Média', 'Status': 'Aberta', 'Data de abertura': hoje() };
  formulario(l ? 'Editar OS' : 'Nova OS', [campo('Cliente', 'Cliente', o['Cliente'], null, (o['Cliente'] && D.clientes.every(function (c) { return c['Nome'] !== o['Cliente']; }) ? [o['Cliente']] : []).concat(D.clientes.map(function (c) { return c['Nome']; }))),
    campo('Tipo', 'Tipo', o['Tipo'], null, ['Instalação', 'Reparo', 'Mudança de endereço', 'Retirada', 'Manutenção de rede']), campo('Prioridade', 'Prioridade', o['Prioridade'], null, ['Baixa', 'Média', 'Alta', 'Urgente']),
    campo('Status', 'Status', o['Status'], null, ['Aberta', 'Em andamento', 'Concluída', 'Cancelada']), campo('Data de abertura', 'Aberta em', o['Data de abertura'], 'date'), campo('Agendada para', 'Agendada para', o['Agendada para'], 'date'),
    campo('Técnico', 'Técnico', o['Técnico']), campo('Descrição do problema', 'Descrição do problema', o['Descrição do problema'], 'area')],
    function (x) { return apiT('salvarLinha', 'Ordens de serviço', l || null, x); });
}
function concluir(l) { var s = prompt('O que foi feito para resolver?'); if (s !== null) acao(apiT('concluirOS', l, s), 'OS concluída'); }

/* ---------- Estoque (controle rígido) ---------- */
var EST_ABA = 'almox';
var NOMES_ACAO = { entrada: '⬇️ Entrada (compra)', retirada: '🧑‍🔧 Retirada pelo técnico', devolucao: '↩️ Devolução do técnico', uso: '🏠 Instalado no cliente', perda: '🚫 Perda / extravio', comodato: '📦 Comodato direto (sem técnico)', ajuste: '⚖️ Ajuste de inventário', cadastrar_seriais: '🏷️ Cadastrar seriais do estoque atual' };
function prodPorCod(c) { return D.estoque.filter(function (e) { return String(e['Código']) === String(c); })[0] || {}; }
function seriado(p) { var v = String(p['Controle por serial'] || ''); return v ? v === 'Sim' : ['ONU', 'Roteador'].indexOf(String(p['Categoria'])) >= 0; }
PAGINAS.estoque = function () {
  var total = D.estoque.reduce(function (a, e) { return a + num(e['Valor em estoque (R$)']); }, 0);
  var mt = D.materialTecnicos || {}, comTec = Object.keys(mt).reduce(function (a, t) { return a + mt[t].valor; }, 0);
  var pend = (D.pedidos || []).filter(function (p) { return p['Situação'] === 'Pendente'; });
  var integ = D.integridade;
  var cConf = (D.compras || []).filter(function (c) { return c['Situação'] === 'A conferir'; }).length;
  var abas = [['almox', '🏬 Almoxarifado'], ['tecnicos', '🧑‍🔧 Com os técnicos'], ['pedidos', '📥 Pedidos' + (pend.length ? ' (' + pend.length + ')' : '')], ['compras', '🧾 Compras' + (cConf ? ' (' + cConf + ')' : '')], ['movs', '📜 Movimentos'], ['seriais', '🏷️ Seriais'], ['equipe', '👷 Técnicos'], ['confs', '📋 Conferências'], ['relat', '📊 Relatório do mês']];
  var h = topo('Estoque — controle rígido', 'Almoxarifado ' + brl(total) + ' · com os técnicos ' + brl(comTec) + ' · ' + (integ ? (integ.ok ? '🔒 integridade OK (' + esc(integ.quando) + ')' : '<b style="color:#f87171">🚨 ' + esc(integ.problema) + '</b>') : 'integridade ainda não verificada'),
    '<button class="pri" onclick="formMov(\\'retirada\\')">🧑‍🔧 Retirada</button><button class="pri" onclick="formMov(\\'devolucao\\')">↩️ Devolução</button><button onclick="formMov(\\'uso\\')">🏠 Instalado</button><button onclick="formMov(\\'entrada\\')">⬇️ Entrada</button><button onclick="formCompra()">🧾 Compra na loja</button><button onclick="menuMov()">Mais…</button>');
  var al = D.alertasEstoque || [];
  if (al.length) h += '<div class="card" style="margin-bottom:12px;border-color:#7f1d1d"><h3>⚠️ Atenção no estoque</h3><div class="feed">' + al.map(function (a) { return '<div><span class="chip ' + a.nivel + '">' + (a.nivel === 'er' ? 'grave' : 'atenção') + '</span> ' + esc(a.texto) + '</div>'; }).join('') + '</div></div>';
  h += '<div class="lin" style="margin-bottom:10px">' + abas.map(function (a) { return '<button class="pq' + (EST_ABA === a[0] ? ' pri' : '') + '" onclick="EST_ABA=\\'' + a[0] + '\\';PAGINAS.estoque()">' + a[1] + '</button>'; }).join('') + '</div><div class="card">';
  if (EST_ABA === 'almox') h += tabela([['Produto', function (e) { return '<b>' + esc(e['Produto']) + '</b><div class="sub">' + esc(e['Código']) + ' · ' + esc(e['Categoria']) + (seriado(e) ? ' · 🏷️ por serial' : '') + '</div>'; }], ['No almoxarifado', function (e) { return '<b>' + esc(e['Saldo atual']) + '</b> ' + esc(e['Unidade']) + '<div class="sub">mínimo ' + esc(e['Estoque mínimo']) + '</div>'; }],
      ['Com técnicos', function (e) { var q = 0; Object.keys(mt).forEach(function (t) { q += (mt[t].itens[e['Código']] || { qtd: 0 }).qtd; }); return q ? q + ' ' + esc(e['Unidade']) : '—'; }],
      ['Situação', function (e) { return chipStatus(e['Situação']) + (num(e['Comprar (quantidade sugerida)']) ? '<div style="color:var(--am)">comprar ' + esc(e['Comprar (quantidade sugerida)']) + '</div>' : ''); }], ['Valor', function (e) { return brl(e['Valor em estoque (R$)']); }],
      ['', function (e) { return '<button class="pq" onclick="formProduto(' + e._linha + ')">Editar</button>'; }]], D.estoque, 'Nenhum produto.') + '<div style="margin-top:10px"><button class="pq" onclick="formProduto()">+ Produto</button></div>';
  if (EST_ABA === 'tecnicos') {
    var ts = Object.keys(mt).filter(function (t) { return Object.keys(mt[t].itens).length; });
    h += ts.length ? ts.map(function (t) {
      return '<div style="padding:10px 0;border-bottom:1px solid var(--bd)"><div class="lin" style="justify-content:space-between"><b style="font-size:15px">🧑‍🔧 ' + esc(t) + '</b><span>' + brl(mt[t].valor) + ' em material <button class="pq" onclick="conferir(\\'' + esc(t) + '\\')">📋 Conferir</button></span></div>' +
        tabela([['Material', function (k) { return esc(mt[t].itens[k].produto); }], ['Quantidade', function (k) { return mt[t].itens[k].qtd + ' ' + esc(mt[t].itens[k].unidade); }],
          ['Há quanto tempo', function (k) { var d = mt[t].itens[k].dias; return '<span class="chip ' + (d >= num(D.cfgEstoque.dias_bloqueio) ? 'er' : d >= num(D.cfgEstoque.dias_alerta) ? 'al' : 'ok') + '">' + d + ' dias</span>'; }],
          ['Seriais', function (k) { return esc(mt[t].seriais.filter(function (s) { var x = D.seriais.filter(function (y) { return String(y['Serial / MAC']) === s; })[0]; return x && String(x['Código do produto']) === k; }).join(', ')); }]], Object.keys(mt[t].itens)) + '</div>';
    }).join('') : '<div class="vazio">Nenhum material com técnicos agora.</div>';
  }
  if (EST_ABA === 'pedidos') h += tabela([['Quando', function (p) { return esc(p['Data']); }], ['Técnico', function (p) { return '<b>' + esc(p['Técnico']) + '</b>'; }], ['Pedido', function (p) { return esc(p['Quantidade']) + ' x ' + esc(p['Produto']) + '<div class="sub">' + esc(p['Para que (OS / cliente)']) + '</div>'; }],
      ['Situação', function (p) { return chipStatus(p['Situação'] === 'Pendente' ? 'Aberta' : p['Situação'] === 'Entregue' ? 'OK' : 'Cancelada').replace(/>[^<]+</, '>' + esc(p['Situação']) + '<') + '<div class="sub">' + esc(p['Protocolos'] || p['Resposta']) + '</div>'; }],
      ['', function (p) { return p['Situação'] !== 'Pendente' ? '' : '<div class="lin"><button class="pq pri" onclick="formMov(\\'retirada\\',{tecnico:\\'' + esc(p['Técnico']) + '\\',codigo:\\'' + esc(p['Código do produto']) + '\\',quantidade:' + num(p['Quantidade']) + ',pedido:' + p._linha + '})">Entregar</button><button class="pq" onclick="var m=prompt(\\'Motivo da recusa\\');if(m!==null)acao(apiT(\\'recusarPedido\\',' + p._linha + ',m))">Recusar</button></div>'; }]],
      (D.pedidos || []).slice().reverse(), 'Nenhum pedido dos técnicos.');
  if (EST_ABA === 'compras') h += '<div class="lin" style="margin-bottom:8px;justify-content:space-between"><span class="sub">Material comprado direto na loja, com a foto da nota e para onde foi.</span><button class="pq pri" onclick="formCompra()">🧾 Registrar compra na loja</button></div>' +
    tabela([['Nº', function (c) { return '<b>' + esc(c['Nº']) + '</b><div class="sub">' + esc(c['Data']) + '</div>'; }], ['Quem comprou', function (c) { return esc(String(c['Quem comprou']).replace(/^Técnico:\\s*/, '🧑‍🔧 ')); }],
      ['Loja / nota', function (c) { return '<b>' + esc(c['Loja / fornecedor']) + '</b><div class="sub">' + esc(c['Nº nota / orçamento']) + '</div>' + brl(c['Valor total (R$)']) + (c['Foto da nota'] ? ' <a target="_blank" href="' + esc(c['Foto da nota']) + '">🧾 ver nota</a>' : ''); }],
      ['Para onde vai', function (c) { return '<b>' + esc(c['Para onde vai']) + '</b>' + (c['Nº OS'] ? ' (OS ' + esc(c['Nº OS']) + ')' : '') + (c['Cliente'] ? ' → ' + esc(c['Cliente']) : '') + '<div class="sub">' + esc(c['Justificativa']) + '</div><div class="sub">📦 ' + esc(c['Itens']) + '</div>'; }],
      ['Situação', function (c) { return chipStatus({ 'Lançada': 'OK', 'Conferida': 'OK', 'A conferir': 'Aberta', 'Recusada': 'Cancelada' }[c['Situação']] || 'nt').replace(/>[^<]+</, '>' + esc(c['Situação']) + '<') + '<div class="sub">' + esc(c['Protocolos']) + ' ' + esc(c['Resposta']) + (c['Despesa lançada'] ? ' · 💰 nas despesas' : '') + '</div>'; }],
      ['', function (c) { return c['Situação'] !== 'A conferir' ? '' : '<div class="lin"><button class="pq pri" onclick="aprovarCompra(\\'' + esc(c['Nº']) + '\\')">✅ Conferi a nota</button><button class="pq" onclick="var m=prompt(\\'Motivo da recusa (o técnico vai ver)\\');if(m!==null)acao(apiT(\\'conferirCompra\\',\\'' + esc(c['Nº']) + '\\',false,m))">Recusar</button></div>'; }]],
      (D.compras || []).slice().reverse(), 'Nenhuma compra na loja registrada.');
  if (EST_ABA === 'movs') h += '<div class="lin" style="margin-bottom:8px"><input id="fm" placeholder="Filtrar: técnico, produto, cliente, serial, protocolo…" style="max-width:360px" value="' + esc(window.FM || '') + '"><button class="pq" onclick="acao(apiT(\\'verificarIntegridade\\').then(function(r){return r.ok?\\'🔒 Integridade OK: \\'+r.verificados+\\' movimentos conferidos.\\':\\'🚨 \\'+r.problema}))">🔒 Verificar integridade</button></div>' +
    tabela([['Protocolo', function (m) { return '<b>' + esc(m['Protocolo'] || '—') + '</b><div class="sub">' + esc(m['Data']) + '</div>'; }], ['Movimento', function (m) { return esc(m['Tipo']) + ': <b>' + esc(m['Quantidade']) + '</b> ' + esc(m['Produto']) + (m['Serial / MAC'] ? '<div class="sub">🏷️ ' + esc(m['Serial / MAC']) + '</div>' : ''); }],
      ['Com quem', function (m) { return esc(m['Técnico']) + (m['Cliente'] ? ' → ' + esc(m['Cliente']) : '') + (m['Nº OS'] ? ' (OS ' + esc(m['Nº OS']) + ')' : '') + '<div class="sub">' + esc(m['Fornecedor / nota fiscal']) + ' ' + esc(m['Observação']) + '</div>'; }],
      ['Assinado', function (m) { return '<div class="sub">' + esc(m['Registrado por']) + '<br>' + esc(m['Confirmação']) + '</div>' + (m['Foto'] ? '<a target="_blank" href="' + esc(m['Foto']) + '">📷 foto</a> ' : '') + (m['Localização'] ? '<a target="_blank" href="https://maps.google.com/?q=' + esc(m['Localização']) + '">📍 local</a>' : ''); }],
      ['', function (m) { return '<div class="lin">' + (m['Técnico'] ? recibo(m) : '') + (m['Protocolo'] && !/^Estorno/.test(m['Observação']) ? '<button class="pq" onclick="estornar(\\'' + esc(m['Protocolo']) + '\\')">Estornar</button>' : '') + '</div>'; }]],
      D.movimentacoes.slice().reverse().filter(function (m) { var f = (window.FM || '').toLowerCase(); return !f || JSON.stringify(m).toLowerCase().indexOf(f) >= 0; }).slice(0, 200), 'Nenhum movimento.');
  if (EST_ABA === 'seriais') h += '<div class="lin" style="margin-bottom:8px"><input id="fs" placeholder="Buscar serial / MAC…" style="max-width:300px"><button class="pq" onclick="histSerial($(\\'#fs\\').value)">Ver histórico</button></div>' +
    tabela([['Serial / MAC', function (s) { return '<a href="javascript:void 0" onclick="histSerial(\\'' + esc(s['Serial / MAC']) + '\\')"><b>' + esc(s['Serial / MAC']) + '</b></a>'; }], ['Produto', function (s) { return esc(s['Produto']); }], ['Onde está', function (s) { return chipStatus({ 'Almoxarifado': 'OK', 'Com técnico': 'Aberta', 'Instalado': 'Ativo', 'Defeito': 'Média', 'Perdido': 'Crítica' }[s['Situação']] || 'nt').replace(/>[^<]+</, '>' + esc(s['Situação']) + '<') + ' ' + esc(s['Técnico'] || s['Cliente']) + (s['Nº OS'] ? ' (OS ' + esc(s['Nº OS']) + ')' : ''); }], ['Atualizado', function (s) { return esc(s['Atualizado em']) + '<div class="sub">' + esc(s['Último protocolo']) + '</div>'; }]], D.seriais.slice().reverse(), 'Nenhum serial cadastrado.');
  if (EST_ABA === 'equipe') h += tabela([['Técnico', function (t) { return '<b>' + esc(t['Nome']) + '</b><div class="sub">' + esc(t['WhatsApp']) + '</div>'; }], ['Ativo', function (t) { return chipStatus(t['Ativo'] === 'Não' ? 'Cancelado' : 'Ativo'); }], ['Limite em mãos', function (t) { return num(t['Limite em mãos (R$)']) ? brl(t['Limite em mãos (R$)']) : 'sem limite'; }], ['Com ele agora', function (t) { return brl((mt[t['Nome']] || { valor: 0 }).valor); }],
      ['', function (t) { return '<div class="lin"><button class="pq" onclick="formTecnico(' + t._linha + ')">Editar / trocar PIN</button>' + (t['WhatsApp'] ? '<a class="chip" target="_blank" href="' + wa(t['WhatsApp'], 'Olá ' + t['Nome'] + '! Este é o seu aplicativo de estoque do ' + D.nome + '. Salve na tela inicial do celular: ' + (D.appTecnico || '') + '  Entre com seu nome e o seu PIN.') + '">Enviar app</a>' : '') + '</div>'; }]], D.tecnicos, 'Nenhum técnico cadastrado.') + '<div style="margin-top:10px"><button class="pq pri" onclick="formTecnico()">+ Técnico</button></div>';
  if (EST_ABA === 'confs') h += tabela([['Quando', function (c) { return esc(c['Data']); }], ['Técnico', function (c) { return esc(c['Técnico']); }], ['Produto', function (c) { return esc(c['Produto']); }], ['Sistema / contado', function (c) { return esc(c['Sistema diz']) + ' / ' + esc(c['Contado']); }], ['Resultado', function (c) { return chipStatus(c['Resultado'] === 'OK' ? 'OK' : 'Crítica').replace(/>[^<]+</, '>' + esc(c['Resultado']) + '<') + '<div class="sub">' + esc(c['Seriais faltando']) + ' ' + esc(c['Protocolos']) + '</div>'; }]], (D.conferencias || []).slice().reverse(), 'Nenhuma conferência ainda.');
  if (EST_ABA === 'relat') h += '<div class="lin" style="margin-bottom:8px"><input id="rm" value="' + esc(window.RM || mesAtual()) + '" style="max-width:120px"><button class="pq pri" onclick="window.RM=$(\\'#rm\\').value;relatorio()">Gerar</button></div><div id="rr" class="vazio">Escolha o mês e clique em Gerar.</div>';
  $('#main').innerHTML = h + '</div>';
  if (EST_ABA === 'relat') relatorio();
  var fm = $('#fm'); if (fm) fm.oninput = function () { window.FM = fm.value; clearTimeout(fm._t); fm._t = setTimeout(function () { PAGINAS.estoque(); var n = $('#fm'); n.focus(); n.setSelectionRange(n.value.length, n.value.length); }, 300); };
};
function relatorio() {
  var mes = window.RM || mesAtual();
  apiT('relatorioEstoque', mes).then(function (l) {
    var el = $('#rr'); if (!el) return; el.className = '';
    el.innerHTML = '<div class="sub" style="margin-bottom:8px">Valores pelo custo de cada material. Ordenado por quem teve mais perda.</div>' + tabela([['Técnico', function (r) { return '<b>' + esc(r.tecnico) + '</b>'; }], ['Retirou', function (r) { return brl(r.retirado); }], ['Instalou', function (r) { return brl(r.instalado) + '<div class="sub">' + r.os + ' OS</div>'; }],
      ['Custo por instalação', function (r) { return r.os ? brl(r.custoPorOS) : '—'; }], ['Devolveu', function (r) { return brl(r.devolvido); }], ['Perdas', function (r) { return '<b style="color:' + (r.perdas ? '#f87171' : 'inherit') + '">' + brl(r.perdas) + '</b><div class="sub">' + r.perdaPct.toFixed(1) + '% do retirado</div>'; }]], l, 'Nenhum movimento de técnico em ' + esc(mes) + '.');
  }).catch(function (e) { toast(e.message); });
}
/* Lê código de barras / QR de uma foto (Chrome no Android). */
function lerCodigoFoto(cb) {
  if (!('BarcodeDetector' in window)) { toast('Este celular não lê código pela câmera aqui. Digite o serial (no Android, use o Chrome).', 6000); return; }
  var inp = document.createElement('input'); inp.type = 'file'; inp.accept = 'image/*'; inp.capture = 'environment';
  inp.onchange = function () {
    var f = inp.files[0]; if (!f) return;
    createImageBitmap(f).then(function (img) { return new BarcodeDetector().detect(img); }).then(function (r) {
      var v = r.map(function (x) { return String(x.rawValue || '').trim(); }).filter(function (x) { return x; });
      if (!v.length) { toast('Não achei código na foto. Tente mais perto e com luz.', 5000); return; }
      cb(v); toast('Lido: ' + v.join(', '));
    }).catch(function () { toast('Não consegui ler o código.'); });
  };
  inp.click();
}
function recibo(m) {
  var t = D.tecnicos.filter(function (x) { return x['Nome'] === m['Técnico']; })[0];
  if (!t || !t['WhatsApp']) return '';
  var txt = '📦 Recibo ' + D.nome + '\\nProtocolo: ' + m['Protocolo'] + '\\nData: ' + m['Data'] + '\\n' + m['Tipo'] + ': ' + m['Quantidade'] + ' x ' + m['Produto'] + (m['Serial / MAC'] ? '\\nSerial: ' + m['Serial / MAC'] : '') + (m['Cliente'] ? '\\nCliente: ' + m['Cliente'] : '') + '\\nConfirmação: ' + m['Confirmação'];
  return '<a class="chip" target="_blank" title="Enviar recibo ao técnico" href="' + wa(t['WhatsApp'], txt) + '">📲 recibo</a>';
}
function menuMov() {
  abrirModal('<h3>Movimentar estoque</h3><div class="grid">' + Object.keys(NOMES_ACAO).map(function (a) { return '<button onclick="formMov(\\'' + a + '\\')">' + NOMES_ACAO[a] + '</button>'; }).join('') + '</div><div style="margin-top:12px"><button onclick="fecharModal()">Fechar</button></div>');
}
function formMov(a, pre) {
  pre = pre || {};
  var tecs = D.tecnicos.filter(function (t) { return t['Ativo'] !== 'Não'; }).map(function (t) { return t['Nome']; });
  var precisaTec = ['retirada', 'devolucao', 'uso', 'perda'].indexOf(a) >= 0;
  if (precisaTec && !tecs.length) { toast('Cadastre os técnicos primeiro (aba 👷 Técnicos).', 5000); EST_ABA = 'equipe'; ir('estoque'); return; }
  var c = [campo('codigo', 'Produto', pre.codigo || '', null, D.estoque.map(function (e) { return e['Código']; }))];
  if (precisaTec) c.push(campo('tecnico', 'Técnico', pre.tecnico || '', null, tecs));
  if (a !== 'cadastrar_seriais') c.push(campo('quantidade', a === 'ajuste' ? 'Quantidade (+ soma, − tira)' : 'Quantidade', pre.quantidade || 1, 'number'));
  if (a === 'entrada') c.push(campo('fornecedor', 'Fornecedor e nº da nota fiscal (obrigatório)', ''));
  if (a === 'uso' || a === 'comodato') { c.push(campo('cliente', 'Cliente', '', null, D.clientes.map(function (x) { return x['Nome']; }))); }
  if (a === 'uso' || a === 'retirada') c.push(campo('os', 'Nº da OS' + (a === 'uso' ? ' (obrigatório)' : ''), ''));
  if (a === 'devolucao') c.push(campo('condicao', 'Estado do material', 'bom', null, ['bom', 'defeito']));
  c.push(campo('responsavel', 'Quem está registrando', ''));
  var extra = '<div id="sx"><label>Seriais / MAC (um por linha) — obrigatório para produto com 🏷️ serial</label><textarea data-k="seriais" rows="3" placeholder="Leia com o leitor de código de barras ou digite"></textarea><button type="button" class="pq" style="margin-top:6px" onclick="lerCodigoFoto(function(v){var t=document.querySelector(\\'#mc [data-k=seriais]\\');t.value=(t.value?t.value.trim()+\\'\\\\n\\':\\'\\')+v.join(\\'\\\\n\\');})">📷 Ler código pela câmera</button></div>' +
    '<label>' + (['ajuste', 'perda'].indexOf(a) >= 0 ? 'Motivo (obrigatório, mínimo 10 letras)' : a === 'devolucao' ? 'Observação (se defeito, descreva)' : 'Observação') + '</label><textarea data-k="obs" rows="2"></textarea>' +
    ((a === 'retirada' || a === 'devolucao') && D.cfgEstoque.exige_pin === 'sim' ? '<div class="card" style="margin-top:12px;border-color:var(--az)"><b>✍️ Assinatura do técnico</b><div class="sub">O técnico digita o PIN dele para confirmar.</div><input type="password" inputmode="numeric" data-k="pin" placeholder="PIN do técnico" style="margin-top:6px"></div>' : '') +
    (a === 'uso' ? '<label>📷 Foto do aparelho instalado (com a etiqueta do serial)</label><input type="file" accept="image/*" capture="environment" id="ffoto">' : '') +
    (pre.pedido ? '<input type="hidden" data-k="pedido" value="' + pre.pedido + '">' : '');
  formulario(NOMES_ACAO[a], c, function (o) {
    o.acao = a;
    return lerFoto('#ffoto').then(function (f) { if (f) o.foto = f; return apiT('movimentarEstoque', o); });
  }, extra);
  var sel = document.querySelector('#mc [data-k="codigo"]');
  function mostraSerial() { var p = prodPorCod(sel.value); $('#sx').style.display = seriado(p) || a === 'cadastrar_seriais' ? '' : 'none'; }
  sel.onchange = mostraSerial; mostraSerial();
}
/* ---------- Compra na loja (foto da nota + para onde vai) ---------- */
var DESTINOS = ['Almoxarifado (estoque)', 'Ordem de serviço / cliente', 'Obra ou manutenção da rede', 'Uso da empresa (escritório, veículo, ferramenta)', 'Outro'];
var CP = null; // { produtos:[{codigo,produto,seriado}], ia, token, tecnico }
function htmlCompra(clientes, os) {
  return '<div class="card" style="border-color:var(--az);margin-bottom:10px"><label style="margin-top:0">🧾 Foto da nota / orçamento da loja (obrigatória)</label><input type="file" accept="image/*" capture="environment" id="cf">' +
    (CP.ia ? '<button type="button" class="pq" style="margin-top:6px" onclick="iaNota()">🤖 Ler a nota com IA (preenche sozinho)</button>' : '') + '</div>' +
    '<div class="grid" style="grid-template-columns:repeat(auto-fit,minmax(200px,1fr))"><div><label>Loja / fornecedor</label><input id="cl1" placeholder="ex.: MCM Materiais Elétricos"></div><div><label>Nº da nota ou orçamento</label><input id="cn"></div></div>' +
    '<label>Valor total da nota (R$)</label><input id="cv" inputmode="decimal">' +
    '<label>Para onde vai o material?</label><select id="cd">' + DESTINOS.map(function (d) { return '<option>' + esc(d) + '</option>'; }).join('') + '</select>' +
    '<div class="grid" style="grid-template-columns:repeat(auto-fit,minmax(200px,1fr))"><div><label>Nº da OS (se for para uma OS)</label><input id="co" list="lco" inputmode="numeric"><datalist id="lco">' + os.map(function (o) { return '<option value="' + esc(o[0]) + '">' + esc(o[1]) + '</option>'; }).join('') + '</datalist></div>' +
    '<div><label>Cliente (se for para um cliente)</label><input id="cc" list="lcc"><datalist id="lcc">' + clientes.map(function (c) { return '<option value="' + esc(c) + '">'; }).join('') + '</datalist></div></div>' +
    '<label>Por que comprou / onde vai usar? (obrigatório)</label><textarea id="cj" rows="2" placeholder="ex.: faltou conector na rua, instalação do cliente João no Centro"></textarea>' +
    '<label>Itens do estoque comprados</label><div id="ci"></div><button type="button" class="pq" style="margin-top:6px" onclick="linhaItem()">+ Item do estoque</button>' +
    '<label>Outros itens (que não são do estoque)</label><textarea id="cx" rows="2" placeholder="ex.: 2 fitas isolantes, 1 abraçadeira"></textarea>';
}
function linhaItem(cod, q, desc) {
  var d = document.createElement('div'); d.className = 'card it'; d.style.cssText = 'padding:8px;margin-top:6px';
  d.innerHTML = (desc ? '<div class="sub">Na nota: ' + esc(desc) + '</div>' : '') + '<div class="lin"><select class="ic" style="flex:2"><option value="">— escolha o produto —</option>' + CP.produtos.map(function (p) { return '<option value="' + esc(p.codigo) + '"' + (p.codigo === cod ? ' selected' : '') + '>' + esc(p.produto) + '</option>'; }).join('') + '</select><input class="iq" type="number" value="' + (q || 1) + '" style="max-width:80px"><button type="button" class="pq" onclick="this.closest(\\'.it\\').remove()">✕</button></div><textarea class="is" rows="2" placeholder="Seriais / MAC, um por linha" style="display:none;margin-top:6px"></textarea>';
  $('#ci').appendChild(d);
  var sel = d.querySelector('.ic'); function mostra() { var p = CP.produtos.filter(function (x) { return x.codigo === sel.value; })[0]; d.querySelector('.is').style.display = p && p.seriado ? '' : 'none'; }
  sel.onchange = mostra; mostra();
}
function lerCompra() {
  var itens = []; document.querySelectorAll('#ci .it').forEach(function (d) { var c = d.querySelector('.ic').value; if (c) itens.push({ codigo: c, quantidade: d.querySelector('.iq').value, seriais: d.querySelector('.is').value }); });
  return lerFoto('#cf', 1600).then(function (f) {
    return { foto: f, loja: $('#cl1').value, nota: $('#cn').value, valor: $('#cv').value, destino: $('#cd').value, os: $('#co').value, cliente: $('#cc').value, justificativa: $('#cj').value, itens: itens, outros: $('#cx').value, quem: ($('#cq2') || {}).value, despesa: $('#cdp') ? ($('#cdp').checked ? 'sim' : 'nao') : undefined };
  });
}
function iaNota() {
  if (!$('#cf').files[0]) { toast('Tire a foto da nota primeiro.'); return; }
  toast('Lendo a nota…', 30000);
  lerFoto('#cf', 1600).then(function (f) { return api('lerNotaComIA', CP.token, f); }).then(function (r) {
    if (r.loja) $('#cl1').value = r.loja; if (r.nota) $('#cn').value = r.nota; if (r.valor) $('#cv').value = String(r.valor).replace('.', ',');
    var outros = [];
    (r.itens || []).forEach(function (i) { if (i.codigo) linhaItem(i.codigo, i.quantidade, i.descricao); else outros.push(i.quantidade + ' ' + i.descricao); });
    if (outros.length) $('#cx').value = ($('#cx').value ? $('#cx').value + '\\n' : '') + outros.join('\\n');
    toast('Pronto. Confira o que a IA preencheu antes de enviar.', 6000);
  }).catch(function (e) { toast(e.message, 7000); });
}
function formCompra() {
  CP = { token: TK, ia: D.ia, produtos: D.estoque.map(function (e) { return { codigo: String(e['Código']), produto: e['Produto'], seriado: seriado(e) }; }) };
  var os = D.os.filter(function (o) { return o['Status'] !== 'Concluída' && o['Status'] !== 'Cancelada'; }).map(function (o) { return [String(o['Nº']), o['Cliente']]; });
  abrirModal('<h3>🧾 Compra na loja</h3><div class="sub">Para quando alguém vai buscar material direto na loja. O material entra no almoxarifado.</div>' +
    '<label>Quem foi comprar</label><input id="cq2" placeholder="seu nome">' + htmlCompra(D.clientes.map(function (c) { return c['Nome']; }), os) +
    '<label style="display:flex;gap:8px;align-items:center;color:var(--tx)"><input type="checkbox" id="cdp" checked style="width:auto"> Lançar como despesa paga (Financeiro)</label>' +
    '<div id="cr" style="margin-top:10px"></div><div class="lin" style="margin-top:14px"><button class="pri" id="cb">Registrar compra</button><button onclick="fecharModal()">Cancelar</button></div>');
  $('#cb').onclick = function () {
    $('#cb').disabled = true;
    lerCompra().then(function (c) { return apiT('registrarCompra', c); }).then(function (m) { fecharModal(); toast(m, 6000); EST_ABA = 'compras'; return recarregar().then(function () { desenhar(); }); })
      .catch(function (e) { $('#cr').innerHTML = '<span style="color:#f87171">' + esc(e.message) + '</span>'; $('#cb').disabled = false; });
  };
}
function aprovarCompra(id) {
  var c = (D.compras || []).filter(function (x) { return x['Nº'] === id; })[0] || {};
  if (!confirmar('Conferiu a foto da nota de ' + id + ' (' + c['Loja / fornecedor'] + ', ' + brl(c['Valor total (R$)']) + ')?\\n\\nO material entra no estoque e fica no nome do técnico.')) return;
  var desp = confirmar('Lançar ' + brl(c['Valor total (R$)']) + ' como despesa paga no Financeiro?\\n(OK = sim, Cancelar = não)');
  acao(apiT('conferirCompra', id, true, '', desp));
}
function tecCompra() {
  CP = { token: TT, ia: TM.ia, produtos: TM.produtos };
  tecForm('🧾 Comprei material na loja', '<div class="sub">Tire a foto da nota e diga para onde vai. O escritório confere e o material entra no seu nome.</div>' + htmlCompra(TM.clientes, TM.os.map(function (o) { return [o.numero, o.cliente]; })),
    function () { return lerCompra().then(function (c) { return api('registrarCompraTecnico', TT, c); }); });
}
function lerFoto(sel, max) {
  return new Promise(function (ok) {
    var inp = typeof sel === 'string' ? document.querySelector(sel) : sel;
    if (!inp || !inp.files || !inp.files[0]) return ok('');
    var img = new Image(), r = new FileReader();
    r.onload = function () { img.onload = function () { var m = max || 1280, w = img.width, h = img.height, k = Math.min(1, m / Math.max(w, h)); var cv = document.createElement('canvas'); cv.width = w * k; cv.height = h * k; cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height); ok(cv.toDataURL('image/jpeg', 0.7)); }; img.onerror = function () { ok(''); }; img.src = r.result; };
    r.readAsDataURL(inp.files[0]);
  });
}
function lerLocal() {
  return new Promise(function (ok) {
    if (!navigator.geolocation) return ok('');
    navigator.geolocation.getCurrentPosition(function (p) { ok(p.coords.latitude.toFixed(6) + ',' + p.coords.longitude.toFixed(6)); }, function () { ok(''); }, { enableHighAccuracy: true, timeout: 12000 });
  });
}
function estornar(p) { var m = prompt('Motivo do estorno de ' + p + ' (mínimo 10 letras). O dono será avisado.'); if (m !== null) acao(apiT('estornarMovimento', p, m)); }
function histSerial(s) {
  if (!s) return;
  abrirModal('<h3>🏷️ ' + esc(s) + '</h3><div id="hs" class="vazio">Carregando…</div><div style="margin-top:12px"><button onclick="fecharModal()">Fechar</button></div>');
  apiT('historicoSerial', s).then(function (r) {
    $('#hs').className = '';
    $('#hs').innerHTML = (r.info ? '<p>Agora: <b>' + esc(r.info['Situação']) + '</b> ' + esc(r.info['Técnico'] || r.info['Cliente']) + '</p>' : '<p>Serial não cadastrado.</p>') +
      tabela([['Quando', function (m) { return esc(m['Protocolo']) + '<div class="sub">' + esc(m['Data']) + '</div>'; }], ['O que', function (m) { return esc(m['Tipo']) + ' ' + esc(m['Técnico']) + (m['Cliente'] ? ' → ' + esc(m['Cliente']) : ''); }], ['', function (m) { return m['Foto'] ? '<a target="_blank" href="' + esc(m['Foto']) + '">📷</a>' : ''; }]], r.movimentos);
  }).catch(function (e) { $('#hs').textContent = e.message; });
}
function formTecnico(l) {
  var t = l ? D.tecnicos.filter(function (x) { return x._linha === l; })[0] : { 'Ativo': 'Sim' };
  formulario(l ? 'Editar técnico' : 'Novo técnico', [campo('Nome', 'Nome', t['Nome']), campo('WhatsApp', 'WhatsApp', t['WhatsApp']), campo('CPF', 'CPF', t['CPF']), campo('Ativo', 'Ativo', t['Ativo'] || 'Sim', null, ['Sim', 'Não']),
    campo('Limite em mãos (R$)', 'Limite de material em mãos (R$, vazio = sem limite)', t['Limite em mãos (R$)']), campo('_pin', l ? 'Novo PIN (vazio = manter)' : 'PIN do técnico (4 a 6 números)', '', 'password'), campo('Observações', 'Observações', t['Observações'])],
    function (o) { var p = o._pin; delete o._pin; return apiT('salvarTecnico', l || null, o, p); }, '<div class="sub" style="margin-top:8px">O PIN é a assinatura do técnico: ele usa para confirmar retiradas e devoluções e para entrar no app dele. O PIN fica guardado de forma secreta, nem você consegue ver.</div>');
}
function conferir(t) {
  var it = (D.materialTecnicos[t] || { itens: {} }).itens;
  var cods = Object.keys(it);
  abrirModal('<h3>📋 Conferência — ' + esc(t) + '</h3><div class="sub">Conte o que o técnico tem em mãos agora. Para produto com serial, marque os seriais que você viu.</div>' +
    cods.map(function (k) {
      var p = prodPorCod(k);
      if (seriado(p)) return '<div style="margin-top:10px"><b>' + esc(it[k].produto) + '</b> (sistema: ' + it[k].qtd + ')<br>' + D.materialTecnicos[t].seriais.filter(function (s) { var x = D.seriais.filter(function (y) { return String(y['Serial / MAC']) === s; })[0]; return x && String(x['Código do produto']) === k; }).map(function (s) { return '<label style="display:inline-block;margin-right:12px"><input type="checkbox" class="cs" value="' + esc(s) + '" style="width:auto"> ' + esc(s) + '</label>'; }).join('') + '</div>';
      return '<label>' + esc(it[k].produto) + ' — sistema diz ' + it[k].qtd + ' ' + esc(it[k].unidade) + '. Contado:</label><input type="number" class="cq" data-c="' + esc(k) + '" value="">';
    }).join('') + '<div id="cr" style="margin-top:12px"></div><div class="lin" style="margin-top:12px"><button class="pri" id="cb">Comparar</button><button onclick="fecharModal()">Cancelar</button></div>');
  function dados() { var c = {}; document.querySelectorAll('.cq').forEach(function (e) { c[e.getAttribute('data-c')] = e.value === '' ? 0 : e.value; }); var s = []; document.querySelectorAll('.cs:checked').forEach(function (e) { s.push(e.value); }); return [c, s]; }
  $('#cb').onclick = function () {
    var d = dados();
    apiT('conferirTecnico', t, d[0], d[1], false).then(function (r) {
      var falta = r.itens.some(function (i) { return i.diferenca < 0; });
      $('#cr').innerHTML = tabela([['Material', function (i) { return esc(i.produto); }], ['Sistema', function (i) { return i.sistema; }], ['Contado', function (i) { return i.contado; }], ['Resultado', function (i) { return i.diferenca === 0 ? '<span class="chip ok">OK</span>' : i.diferenca < 0 ? '<span class="chip er">faltam ' + (-i.diferenca) + '</span> ' + esc(i.faltando.join(', ')) : '<span class="chip al">sobram ' + i.diferenca + '</span>'; }]], r.itens) +
        '<p>' + (falta ? '⚠️ Ao confirmar, a falta vira <b>perda assinada em nome de ' + esc(t) + '</b> e você é avisado.' : '✅ Tudo confere.') + '</p>';
      $('#cb').textContent = 'Confirmar conferência'; $('#cb').onclick = function () { var d2 = dados(); acao(apiT('conferirTecnico', t, d2[0], d2[1], true).then(function () { fecharModal(); return 'Conferência registrada.'; })); };
    }).catch(function (e) { toast(e.message); });
  };
}
function formProduto(l) {
  var e = l ? D.estoque.filter(function (x) { return x._linha === l; })[0] : { 'Unidade': 'un' };
  formulario(l ? 'Editar produto' : 'Novo produto', [campo('Código', 'Código', e['Código']), campo('Produto', 'Nome do produto', e['Produto']), campo('Categoria', 'Categoria', e['Categoria'] || 'ONU', null, ['ONU', 'Roteador', 'Cabo / Fibra', 'Conectores', 'CTO / Splitter', 'Ferramentas', 'Outros']),
    campo('Unidade', 'Unidade', e['Unidade'], null, ['un', 'm', 'cx', 'rolo', 'pç']), campo('Estoque mínimo', 'Estoque mínimo', e['Estoque mínimo'], 'number'), campo('Custo unitário (R$)', 'Custo unitário', e['Custo unitário (R$)'] ? num(e['Custo unitário (R$)']).toFixed(2).replace('.', ',') : ''),
    campo('Controle por serial', 'Controle por serial/MAC (um por unidade)', e['Controle por serial'] || (seriado(e) ? 'Sim' : 'Não'), null, ['Sim', 'Não'])],
    function (o) { o['Custo unitário (R$)'] = num(o['Custo unitário (R$)']); o['Estoque mínimo'] = num(o['Estoque mínimo']); return apiT('salvarLinha', 'Estoque', l || null, o); });
}

/* ================= App do técnico (celular) ================= */
var TT = '', TM = null;
function appTecnico() {
  try { TT = localStorage.getItem('ttk') || ''; } catch (e) {}
  if (TT) return carregarTec();
  $('#app').style.display = 'none'; $('#login').style.display = 'block';
  $('#login').innerHTML = '<div class="card"><h2 style="margin-top:0">🧑‍🔧 App do técnico</h2><div class="sub">Entre com seu nome e seu PIN.</div><label>Seu nome</label><input id="tn" autocomplete="username"><label>PIN</label><input id="tp" type="password" inputmode="numeric">' +
    '<div style="margin-top:14px"><button class="pri" id="tb">Entrar</button></div><div id="te" style="color:#f87171;margin-top:10px"></div><div class="sub" style="margin-top:16px">Dica: no celular, toque em ⋮ (ou Compartilhar) → "Adicionar à tela inicial" para virar um aplicativo.</div>' +
    (MODO === 'escritorio' ? '<div style="margin-top:12px"><a href="javascript:void 0" onclick="MODO_ATUAL=\\'escritorio\\';telaLogin()">← Voltar ao sistema do escritório</a></div>' : '') + '</div>';
  $('#tb').onclick = function () { $('#te').textContent = ''; api('entrarTecnico', $('#tn').value, $('#tp').value).then(function (r) { TT = r.token; try { localStorage.setItem('ttk', TT); localStorage.setItem('tnome', r.nome); } catch (e) {} carregarTec(); }).catch(function (e) { $('#te').textContent = e.message; }); };
}
function sairTec() { TT = ''; try { localStorage.removeItem('ttk'); } catch (e) {} appTecnico(); }
function carregarTec() {
  $('#login').style.display = 'block'; $('#app').style.display = 'none';
  $('#login').style.maxWidth = '560px'; $('#login').style.margin = '12px auto';
  $('#login').innerHTML = '<div class="vazio">Carregando…</div>';
  api('meuMaterial', TT).then(function (m) { TM = m; telaTec(); }).catch(function (e) { if (/SESSAO/.test(e.message)) sairTec(); else $('#login').innerHTML = '<div class="card">' + esc(e.message) + '<br><button onclick="carregarTec()">Tentar de novo</button></div>'; });
}
function telaTec() {
  var m = TM, cods = Object.keys(m.itens);
  $('#login').innerHTML = '<div class="topo"><div><h2>🧑‍🔧 ' + esc(m.nome) + '</h2><div class="sub">Material com você: ' + brl(m.valor) + '</div></div><div class="lin"><button class="pq" onclick="carregarTec()">🔄</button><button class="pq" onclick="sairTec()">Sair</button></div></div>' +
    '<div class="grid" style="grid-template-columns:1fr 1fr;margin-bottom:12px"><button class="pri" style="padding:14px" onclick="tecUso()">🏠 Instalei no cliente</button><button style="padding:14px" onclick="tecPedir()">📥 Pedir material</button><button style="padding:14px" onclick="tecPerda()">🚫 Perda / defeito</button><button style="padding:14px" onclick="tecHist()">📜 Meus movimentos</button><button style="padding:14px;grid-column:1/-1" onclick="tecCompra()">🧾 Comprei material na loja</button></div>' +
    '<div class="card"><h3>📦 Meu material</h3>' + (cods.length ? cods.map(function (k) { var it = m.itens[k]; var ss = m.seriais.filter(function (s) { return s.codigo === k; }).map(function (s) { return s.serial; }); return '<div style="padding:8px 0;border-bottom:1px solid var(--bd)"><b>' + it.qtd + ' ' + esc(it.unidade) + '</b> ' + esc(it.produto) + ' <span class="chip ' + (it.dias >= 7 ? 'al' : 'ok') + '">' + it.dias + ' dias</span>' + (ss.length ? '<div class="sub">🏷️ ' + esc(ss.join(', ')) + '</div>' : '') + '</div>'; }).join('') : '<div class="vazio">Nenhum material com você.</div>') + '</div>' +
    '<div class="card" style="margin-top:12px"><h3>🛠️ Minhas OS abertas</h3>' + (m.os.length ? m.os.map(function (o) { return '<div style="padding:8px 0;border-bottom:1px solid var(--bd)"><b>OS ' + esc(o.numero) + '</b> — ' + esc(o.cliente) + ' <span class="sub">' + esc(o.bairro) + '</span><div class="sub">' + esc(o.tipo) + ': ' + esc(o.descricao) + '</div><button class="pq" onclick="tecUso(\\'' + esc(o.numero) + '\\',\\'' + esc(o.cliente) + '\\')">Lançar material desta OS</button></div>'; }).join('') : '<div class="vazio">Nenhuma OS aberta para você.</div>') + '</div>' +
    ((m.compras || []).length ? '<div class="card" style="margin-top:12px"><h3>🧾 Minhas compras</h3>' + m.compras.map(function (c) { return '<div style="padding:6px 0;border-bottom:1px solid var(--bd)"><b>' + esc(c.id) + '</b> ' + esc(c.loja) + ' ' + brl(c.valor) + ' — <b>' + esc(c.situacao) + '</b> <span class="sub">' + esc(c.data) + ' ' + esc(c.resposta) + '</span></div>'; }).join('') + '</div>' : '') +
    '<div class="card" style="margin-top:12px"><h3>📥 Meus pedidos</h3>' + (m.pedidos.length ? m.pedidos.map(function (p) { return '<div style="padding:6px 0;border-bottom:1px solid var(--bd)">' + esc(p['Quantidade']) + ' x ' + esc(p['Produto']) + ' — <b>' + esc(p['Situação']) + '</b> <span class="sub">' + esc(p['Data']) + ' ' + esc(p['Resposta']) + '</span></div>'; }).join('') : '<div class="vazio">Nenhum pedido.</div>') + '</div>';
}
function tecForm(titulo, corpo, enviar) {
  abrirModal('<h3>' + titulo + '</h3>' + corpo + '<div id="tr" style="margin-top:10px"></div><div class="lin" style="margin-top:14px"><button class="pri" id="tbs" style="padding:12px 18px">Enviar</button><button onclick="fecharModal()">Cancelar</button></div>');
  $('#tbs').onclick = function () { $('#tbs').disabled = true; $('#tbs').textContent = 'Enviando…'; enviar().then(function (r) { fecharModal(); toast(r, 5000); carregarTec(); }).catch(function (e) { $('#tr').innerHTML = '<span style="color:#f87171">' + esc(e.message) + '</span>'; $('#tbs').disabled = false; $('#tbs').textContent = 'Enviar'; }); };
}
function opcoesMeuMaterial() { return Object.keys(TM.itens).map(function (k) { return '<option value="' + esc(k) + '">' + esc(TM.itens[k].produto) + ' (' + TM.itens[k].qtd + ')</option>'; }).join(''); }
function seriaisDe(k) { return TM.seriais.filter(function (s) { return s.codigo === k; }); }
function blocoSeriais() { return '<div id="tsx"></div>'; }
function marcarLido(v) { var achou = 0; document.querySelectorAll('.tss').forEach(function (e) { if (v.map(function (x) { return x.toUpperCase(); }).indexOf(e.value.toUpperCase()) >= 0) { e.checked = true; achou++; } }); if (!achou) toast('Esse serial não está com você: ' + v.join(', '), 6000); }
function atualizaSeriais() { var k = $('#tc').value, ss = seriaisDe(k); $('#tsx').innerHTML = ss.length ? '<label>Qual serial? (marque ou <a href="javascript:void 0" onclick="lerCodigoFoto(marcarLido)">📷 leia a etiqueta</a>)</label>' + ss.map(function (s) { return '<label style="display:block;color:var(--tx)"><input type="checkbox" class="tss" value="' + esc(s.serial) + '" style="width:auto"> ' + esc(s.serial) + '</label>'; }).join('') : ''; var q = $('#tq'); if (q) q.parentNode.style.display = ss.length ? 'none' : ''; }
function seriaisMarcados() { var s = []; document.querySelectorAll('.tss:checked').forEach(function (e) { s.push(e.value); }); return s; }
function tecUso(os, cliente) {
  if (!Object.keys(TM.itens).length) { toast('Você não tem material para lançar.'); return; }
  tecForm('🏠 Instalei no cliente', '<label>Nº da OS</label><input id="to" value="' + esc(os || '') + '" inputmode="numeric"><label>Cliente</label><input id="tcl" list="lcl" value="' + esc(cliente || '') + '"><datalist id="lcl">' + TM.clientes.map(function (c) { return '<option value="' + esc(c) + '">'; }).join('') + '</datalist>' +
    '<label>Material</label><select id="tc">' + opcoesMeuMaterial() + '</select><div><label>Quantidade</label><input id="tq" type="number" value="1"></div>' + blocoSeriais() +
    '<label>📷 Foto do aparelho instalado (mostrando a etiqueta)' + (TM.exigeFoto ? ' — obrigatória para aparelho com serial' : '') + '</label><input type="file" accept="image/*" capture="environment" id="tf"><div class="sub" style="margin-top:6px">📍 A localização do celular é registrada junto.</div>',
    function () {
      var ss = seriaisMarcados();
      return Promise.all([lerFoto('#tf'), lerLocal()]).then(function (r) {
        return api('registrarUsoTecnico', TT, { codigo: $('#tc').value, quantidade: ss.length || $('#tq').value, seriais: ss.join('\\n'), cliente: $('#tcl').value, os: $('#to').value, foto: r[0], local: r[1] });
      });
    });
  $('#tc').onchange = atualizaSeriais; atualizaSeriais();
}
function tecPerda() {
  if (!Object.keys(TM.itens).length) { toast('Você não tem material.'); return; }
  tecForm('🚫 Perda ou defeito', '<label>Material</label><select id="tc">' + opcoesMeuMaterial() + '</select><div><label>Quantidade</label><input id="tq" type="number" value="1"></div>' + blocoSeriais() +
    '<label>O que aconteceu? (obrigatório)</label><textarea id="tx" rows="3"></textarea><label>📷 Foto (obrigatória)</label><input type="file" accept="image/*" capture="environment" id="tf"><div class="sub">O dono é avisado na hora.</div>',
    function () { var ss = seriaisMarcados(); return lerFoto('#tf').then(function (f) { return api('registrarUsoTecnico', TT, { acao: 'perda', codigo: $('#tc').value, quantidade: ss.length || $('#tq').value, seriais: ss.join('\\n'), obs: $('#tx').value, foto: f }); }); });
  $('#tc').onchange = atualizaSeriais; atualizaSeriais();
}
function tecPedir() {
  tecForm('📥 Pedir material', '<label>Material</label><select id="tc">' + TM.produtos.map(function (p) { return '<option value="' + esc(p.codigo) + '">' + esc(p.produto) + '</option>'; }).join('') + '</select><label>Quantidade</label><input id="tq" type="number" value="1"><label>Para qual OS / cliente?</label><input id="tx">',
    function () { return api('pedirMaterial', TT, $('#tc').value, $('#tq').value, $('#tx').value); });
}
function tecHist() {
  abrirModal('<h3>📜 Meus últimos movimentos</h3>' + tabela([['Protocolo', function (m) { return esc(m.protocolo) + '<div class="sub">' + esc(m.data) + '</div>'; }], ['O que', function (m) { return esc(m.tipo) + ': ' + esc(m.qtd) + ' ' + esc(m.produto) + (m.cliente ? ' → ' + esc(m.cliente) : '') + '<div class="sub">' + esc(m.serial) + '</div>'; }]], TM.ultimos, 'Nada ainda.') + '<div style="margin-top:12px"><button onclick="fecharModal()">Fechar</button></div>');
}

/* ---------- Comunicação ---------- */
PAGINAS.comunicacao = function () {
  var bairros = []; D.clientes.forEach(function (c) { if (c['Bairro'] && bairros.indexOf(c['Bairro']) < 0) bairros.push(c['Bairro']); });
  var equips = D.equipamentos.map(function (e) { return e['Nome']; });
  $('#main').innerHTML = topo('Comunicação com clientes', 'Monte a mensagem, escolha quem recebe e envie pelo WhatsApp.') +
    '<div class="grid g2"><div class="card"><label>Para quem</label><select id="cq"><option value="todos">Todos os clientes ativos</option><option value="atraso">Só quem está em atraso</option>' +
    bairros.map(function (b) { return '<option value="b:' + esc(b) + '">Bairro: ' + esc(b) + '</option>'; }).join('') + equips.map(function (e) { return '<option value="e:' + esc(e) + '">Ligados em: ' + esc(e) + '</option>'; }).join('') + '</select>' +
    '<label>Mensagem (use {nome} para o primeiro nome)</label><textarea id="ct" rows="6">Olá {nome}! Aviso do ' + esc(D.nome) + ': </textarea><div class="lin" style="margin-top:10px"><button onclick="iaMsg()">🤖 IA escreve</button><button class="pri" onclick="listaCom()">Montar lista</button></div></div>' +
    '<div class="card"><h3>Lista de envio</h3><div id="cl" class="vazio">Clique em "Montar lista".</div></div></div>';
};
function iaMsg() { var o = prompt('Qual o objetivo da mensagem? (ex.: manutenção amanhã das 2h às 4h no Centro)'); if (!o) return; toast('Escrevendo…'); apiT('escreverMensagem', o).then(function (t) { $('#ct').value = t; toast('Pronto. Revise antes de enviar.'); }).catch(function (e) { toast(e.message); }); }
function listaCom() {
  var q = $('#cq').value, t = $('#ct').value;
  var l = D.clientes.filter(function (c) { if (!c['WhatsApp'] || c['Aceita mensagens'] === 'Não' || c['Status'] === 'Cancelado') return false; if (q === 'todos') return c['Status'] === 'Ativo'; if (q === 'atraso') return num(c['Valor em atraso (R$)']) > 0; if (q.indexOf('b:') === 0) return c['Bairro'] === q.slice(2); if (q.indexOf('e:') === 0) return c['Equipamento'] === q.slice(2); return false; });
  $('#cl').className = ''; $('#cl').innerHTML = '<div class="sub">' + l.length + ' clientes. Clique em cada um para abrir o WhatsApp com a mensagem pronta.</div>' + l.map(function (c) {
    return '<div class="lin" style="justify-content:space-between;padding:6px 0;border-bottom:1px solid var(--bd)"><span>' + esc(c['Nome']) + ' <span class="sub">' + esc(c['WhatsApp']) + '</span></span><a class="chip ok" target="_blank" onclick="this.className=\\'chip nt\\';this.textContent=\\'Enviado ✓\\'" href="' + wa(c['WhatsApp'], t.split('{nome}').join(String(c['Nome']).split(' ')[0])) + '">Enviar</a></div>'; }).join('');
}

/* ---------- Copiloto ---------- */
var CHAT = [];
PAGINAS.copiloto = function () {
  $('#main').innerHTML = topo('💬 Copiloto IA', D.ia ? 'Pergunte em português. Ele responde lendo seus dados de agora.' : 'Sem a chave da IA ele mostra o resumo. Coloque a chave em Configurações para conversar livremente.') +
    '<div class="card"><div class="lin" style="margin-bottom:10px">' + ['O que faço primeiro hoje?', 'Como está a rede?', 'Quem preciso cobrar?', 'Quem pode cancelar?'].map(function (p) { return '<button class="pq" onclick="perg(this.textContent)">' + p + '</button>'; }).join('') + '</div>' +
    '<div class="chat" id="cc">' + CHAT.map(function (m) { return '<div class="msg ' + m[0] + '">' + esc(m[1]) + '</div>'; }).join('') + '</div><div class="lin" style="margin-top:10px;flex-wrap:nowrap"><input id="cp" placeholder="Sua pergunta…"><button class="pri" onclick="perg()">Perguntar</button></div></div>';
  $('#cp').onkeydown = function (e) { if (e.key === 'Enter') perg(); };
};
function perg(t) {
  t = t || $('#cp').value.trim(); if (!t) return; CHAT.push(['eu', t]); CHAT.push(['ele', 'Pensando…']); PAGINAS.copiloto();
  apiT('perguntarCopiloto', t).then(function (r) { CHAT[CHAT.length - 1] = ['ele', r]; }).catch(function (e) { CHAT[CHAT.length - 1] = ['ele', 'Erro: ' + e.message]; }).then(function () { if (PAG === 'copiloto') PAGINAS.copiloto(); $('#cc').scrollTop = 1e6; });
}

/* ---------- Configurações ---------- */
PAGINAS.config = function () {
  $('#main').innerHTML = topo('Configurações') + '<div class="card vazio">Carregando…</div>';
  apiT('lerConfig').then(function (c) {
    var sn = function (k, r) { return campo(k, r, c[k], null, ['sim', 'nao']); };
    $('#main').innerHTML = topo('Configurações', 'Tudo fica guardado no seu Google. Chaves e senhas não aparecem na planilha.') +
      '<div class="grid g2"><div class="card"><h3>🤖 Assistente e avisos</h3><div class="f2" id="cf">' +
      campo('nome_provedor', 'Nome do provedor', c.nome_provedor) + campo('email_avisos', 'E-mail para avisos (vazio = ' + esc(c.email_dono) + ')', c.email_avisos) + sn('avisos_email', 'Avisar por e-mail') +
      campo('telegram_token', 'Telegram: token do robô', c.telegram_token) + campo('telegram_chat', 'Telegram: seu chat id', c.telegram_chat) +
      campo('cpu_alerta', 'Alerta de CPU acima de (%)', c.cpu_alerta, 'number') + campo('temp_alerta', 'Alerta de temperatura acima de (°C)', c.temp_alerta, 'number') +
      campo('queda_pppoe_pct', 'Queda de clientes: alerta se cair mais de (%)', c.queda_pppoe_pct, 'number') + campo('os_apos_min', 'Abrir OS urgente se durar mais de (min)', c.os_apos_min, 'number') +
      sn('bloqueio_automatico', 'Bloquear sozinho quem passar da tolerância') + sn('bloqueio_na_rb', 'Bloquear/liberar também na RB (PPPoE)') +
      campo('anthropic_key', 'Chave da IA (Anthropic) — opcional', c.anthropic_key) + campo('pix_chave', 'Chave PIX (o atendente envia ao cliente)', c.pix_chave) +
      campo('whatsapp_url', 'WhatsApp: URL de envio do gateway', c.whatsapp_url) + campo('whatsapp_token', 'WhatsApp: token do gateway', c.whatsapp_token) + campo('whatsapp_dono', 'Seu WhatsApp (para avisos)', c.whatsapp_dono) +
      '<div style="grid-column:1/-1"><h3 style="margin:16px 0 0">📦 Regras do estoque</h3></div>' +
      sn('estoque_exige_pin', 'Retirada e devolução só com PIN do técnico') + sn('estoque_exige_foto', 'Foto obrigatória ao instalar aparelho com serial') + sn('estoque_exige_gps', 'Localização obrigatória ao instalar') +
      campo('estoque_dias_alerta', 'Avisar material parado com o técnico após (dias)', c.estoque_dias_alerta, 'number') + campo('estoque_dias_bloqueio', 'Bloquear novas retiradas após (dias parado)', c.estoque_dias_bloqueio, 'number') +
      '</div><div class="lin" style="margin-top:14px"><button class="pri" id="bsc">Salvar</button><button onclick="acao(apiT(\\'testarAviso\\'))">🔔 Testar aviso</button></div></div>' +
      '<div class="card"><h3>▶️ Vigia 24 horas</h3><p>' + (c.automacao_ligada ? '🟢 Ligado: lê as RBs a cada 5 minutos e manda o resumo do dia às 7h.' : '🟡 Desligado.') + '</p><button onclick="ligarVigia()">' + (c.automacao_ligada ? 'Religar' : 'Ligar agora') + '</button>' +
      '<h3 style="margin-top:20px">🧑‍🔧 App do técnico</h3><div class="sub">Mande este link para cada técnico salvar na tela inicial do celular. Ele entra com o nome e o PIN dele.</div><input readonly value="' + esc(c.app_tecnico) + '" onclick="this.select()">' +
      '<h3 style="margin-top:20px">💬 Webhook do WhatsApp</h3><div class="sub">No seu gateway (Evolution API, Z-API…), aponte as mensagens recebidas para:</div><input readonly value="' + esc(c.webhook) + '" onclick="this.select()">' +
      '<h3 style="margin-top:20px">🔑 Trocar senha do sistema</h3><label>Senha atual</label><input type="password" id="sa"><label>Nova senha</label><input type="password" id="sn1"><div style="margin-top:10px"><button onclick="acao(apiT(\\'trocarSenha\\',$(\\'#sa\\').value,$(\\'#sn1\\').value),\\'Senha trocada\\')">Trocar senha</button></div></div></div>';
    $('#bsc').onclick = function () { var o = {}; document.querySelectorAll('#cf [data-k]').forEach(function (e) { o[e.getAttribute('data-k')] = e.value; }); acao(apiT('salvarConfig', o), 'Configurações salvas'); };
  }).catch(function (e) { toast(e.message); });
};

/* ---------- Início ---------- */
try { TK = sessionStorage.getItem('ptk') || ''; } catch (e) {}
if (MODO === 'tecnico') appTecnico(); else if (TK) iniciar(); else telaLogin();
</script>
</body>
</html>
`;
}
