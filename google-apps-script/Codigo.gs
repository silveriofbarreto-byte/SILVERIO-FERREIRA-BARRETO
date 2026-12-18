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
