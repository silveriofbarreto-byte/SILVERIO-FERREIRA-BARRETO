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
  'Registro do assistente': ['Data', 'Ação', 'Detalhe']
};

// Abas que a tela pode ler e gravar.
var ABAS_EDITAVEIS = ['Clientes', 'Faturas', 'Ordens de serviço', 'Estoque', 'Movimentações', 'Equipamentos',
                      'Despesas', 'Planos', 'RBs', 'Incidentes'];

/* ============================== Entrada web ============================== */

function doGet(e) {
  var saida = typeof paginaHtml_ === 'function' ? HtmlService.createHtmlOutput(paginaHtml_()) : HtmlService.createHtmlOutputFromFile('Index');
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
  'gerarFaturasDoMes', 'darBaixaFatura', 'concluirOS', 'movimentarEstoque', 'salvarRB', 'lerRBAgora',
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
function lerAba_(nome) {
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
      if (ehData_(v)) v = fmtData_(v, (v.getHours() || v.getMinutes()) ? 'dd/MM/yyyy HH:mm' : 'dd/MM/yyyy');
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
  bloqueio_automatico: 'nao', bloqueio_na_rb: 'nao', avisos_email: 'sim'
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
    movimentacoes: lerAba_('Movimentações').slice(-200),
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

function movimentarEstoque(token, mov) {
  exigir_(token);
  if (!mov || !mov['Código do produto'] || !(num_(mov['Quantidade']) > 0)) throw new Error('Informe o produto e a quantidade.');
  return comTrava_(function () {
    mov['Data'] = mov['Data'] || fmtData_(agora_(), 'dd/MM/yyyy');
    mov['Quantidade'] = num_(mov['Quantidade']);
    gravarObjeto_('Movimentações', null, mov);
    registrar_('Estoque: ' + mov['Tipo'], mov['Código do produto'] + ' x' + mov['Quantidade']);
    return true;
  });
}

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
  $('#app').style.display = 'none'; $('#login').style.display = 'block';
  $('#login').innerHTML = '<div class="card"><h2 style="margin-top:0">⚡ Provedor<b style="color:var(--az)">IA</b></h2><div class="vazio">Carregando…</div></div>';
  api('situacaoAcesso').then(function (s) {
    var criar = !s.temSenha;
    $('#login').innerHTML = '<div class="card"><h2 style="margin-top:0">⚡ Provedor<b style="color:var(--az)">IA</b></h2><div class="sub">' + esc(s.nome) + '</div>' +
      (criar ? '<p>Primeiro acesso: crie a senha do sistema (mínimo 6 caracteres).</p>' : '') +
      '<label>Senha</label><input type="password" id="sn" autofocus>' + (criar ? '<label>Repita a senha</label><input type="password" id="sn2">' : '') +
      '<div style="margin-top:14px"><button class="pri" id="be">' + (criar ? 'Criar senha e entrar' : 'Entrar') + '</button></div><div id="le" style="color:#f87171;margin-top:10px"></div></div>';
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
function recarregar() { return apiT('carregarTudo').then(function (d) { D = d; menu(); }).catch(function (e) { toast('Erro: ' + e.message, 6000); }); }

var PAGS = [
  ['painel', '📊 Painel'], ['rede', '📡 Rede / RBs'], ['incidentes', '🚨 Incidentes'], ['assistente', '🤖 Assistente'],
  ['clientes', '👥 Clientes'], ['faturas', '💰 Financeiro'], ['os', '🛠️ Ordens de serviço'], ['estoque', '📦 Estoque'],
  ['comunicacao', '📣 Comunicação'], ['copiloto', '💬 Copiloto IA'], ['config', '⚙️ Configurações']
];
function menu() {
  var inc = D.incidentes.filter(function (i) { return i['Status'] === 'Aberto'; }).length;
  var off = D.rbs.filter(function (r) { return r['Status'] && r['Status'] !== 'Online'; }).length;
  var osa = D.os.filter(function (o) { return o['Status'] !== 'Concluída' && o['Status'] !== 'Cancelada'; }).length;
  var b = { incidentes: inc, rede: off, os: osa };
  $('#menu').innerHTML = '<h1>⚡ Provedor<b>IA</b></h1>' + PAGS.map(function (p) {
    return '<a href="#' + p[0] + '" class="' + (PAG === p[0] ? 'at' : '') + '">' + p[1] + (b[p[0]] ? '<span class="bdg">' + b[p[0]] + '</span>' : '') + '</a>';
  }).join('') + '<div style="margin-top:18px;padding:0 8px" class="sub mst">' + esc(D.nome) + '<br>' + (D.automacao ? '🟢 Vigia 24h ligado' : '🟡 Vigia 24h desligado') + '<br>' + (D.ia ? '🟢 IA ligada' : '⚪ IA em modo regras') + '<br><br><button class="pq" onclick="sair()">Sair</button></div>';
}
window.onhashchange = function () { ir(location.hash.slice(1)); };
function ir(p) { if (!D) return; PAG = PAGS.some(function (x) { return x[0] === p; }) ? p : 'painel'; menu(); desenhar(); }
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

/* ---------- Estoque ---------- */
PAGINAS.estoque = function () {
  var total = D.estoque.reduce(function (a, e) { return a + num(e['Valor em estoque (R$)']); }, 0);
  $('#main').innerHTML = topo('Estoque', 'Valor em estoque: ' + brl(total), '<button class="pri" onclick="formMov(\\'Entrada\\')">⬇️ Entrada</button><button class="pri" onclick="formMov(\\'Saída\\')">⬆️ Saída</button><button onclick="formProduto()">+ Produto</button>') +
    '<div class="card">' + tabela([['Produto', function (e) { return '<b>' + esc(e['Produto']) + '</b><div class="sub">' + esc(e['Código']) + ' · ' + esc(e['Categoria']) + '</div>'; }], ['Saldo', function (e) { return '<b>' + esc(e['Saldo atual']) + '</b> ' + esc(e['Unidade']) + '<div class="sub">mínimo ' + esc(e['Estoque mínimo']) + '</div>'; }],
      ['Situação', function (e) { return chipStatus(e['Situação']); }], ['Previsão', function (e) { return (e['Dias até acabar'] !== '' ? 'acaba em ~' + esc(e['Dias até acabar']) + ' dias' : '—') + (num(e['Comprar (quantidade sugerida)']) ? '<div style="color:var(--am)">comprar ' + esc(e['Comprar (quantidade sugerida)']) + '</div>' : ''); }],
      ['Valor', function (e) { return brl(e['Valor em estoque (R$)']); }], ['', function (e) { return '<button class="pq" onclick="formProduto(' + e._linha + ')">Editar</button>'; }]], D.estoque, 'Nenhum produto cadastrado.') + '</div>' +
    '<div class="card" style="margin-top:12px"><h3>Últimas movimentações</h3>' + tabela([['Data', function (m) { return esc(m['Data']); }], ['Tipo', function (m) { return chipStatus(m['Tipo'] === 'Entrada' ? 'OK' : m['Tipo']) .replace('OK', 'Entrada'); }], ['Produto', function (m) { return esc(m['Produto']) + ' <b>x' + esc(m['Quantidade']) + '</b>'; }],
      ['Para / de', function (m) { return esc(m['Cliente'] || m['Fornecedor / nota fiscal']) + '<div class="sub">' + esc(m['Serial / MAC']) + '</div>'; }], ['Responsável', function (m) { return esc(m['Responsável']); }]], D.movimentacoes.slice().reverse().slice(0, 50)) + '</div>';
};
function formMov(tipo) {
  formulario(tipo + ' de material', [campo('Código do produto', 'Produto', '', null, D.estoque.map(function (e) { return e['Código']; })), campo('Quantidade', 'Quantidade', '1', 'number'), campo('Tipo', 'Tipo', tipo, null, ['Entrada', 'Saída', 'Devolução', 'Ajuste']),
    campo(tipo === 'Entrada' ? 'Fornecedor / nota fiscal' : 'Cliente', tipo === 'Entrada' ? 'Fornecedor / nota fiscal' : 'Cliente (instalação)', ''), campo('Serial / MAC', 'Serial / MAC', ''), campo('Responsável', 'Responsável', ''), campo('Observação', 'Observação', '')],
    function (o) { return apiT('movimentarEstoque', o).then(function () { return tipo + ' registrada.'; }); },
    '<div class="sub" style="margin-top:8px">Produtos: ' + D.estoque.map(function (e) { return esc(e['Código']) + ' = ' + esc(e['Produto']); }).join(' · ') + '</div>');
}
function formProduto(l) {
  var e = l ? D.estoque.filter(function (x) { return x._linha === l; })[0] : { 'Unidade': 'un' };
  formulario(l ? 'Editar produto' : 'Novo produto', [campo('Código', 'Código', e['Código']), campo('Produto', 'Nome do produto', e['Produto']), campo('Categoria', 'Categoria', e['Categoria'] || 'ONU', null, ['ONU', 'Roteador', 'Cabo / Fibra', 'Conectores', 'CTO / Splitter', 'Ferramentas', 'Outros']),
    campo('Unidade', 'Unidade', e['Unidade'], null, ['un', 'm', 'cx', 'rolo', 'pç']), campo('Estoque mínimo', 'Estoque mínimo', e['Estoque mínimo'], 'number'), campo('Custo unitário (R$)', 'Custo unitário', e['Custo unitário (R$)'] ? num(e['Custo unitário (R$)']).toFixed(2).replace('.', ',') : '')],
    function (o) { o['Custo unitário (R$)'] = num(o['Custo unitário (R$)']); o['Estoque mínimo'] = num(o['Estoque mínimo']); return apiT('salvarLinha', 'Estoque', l || null, o); });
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
      '</div><div class="lin" style="margin-top:14px"><button class="pri" id="bsc">Salvar</button><button onclick="acao(apiT(\\'testarAviso\\'))">🔔 Testar aviso</button></div></div>' +
      '<div class="card"><h3>▶️ Vigia 24 horas</h3><p>' + (c.automacao_ligada ? '🟢 Ligado: lê as RBs a cada 5 minutos e manda o resumo do dia às 7h.' : '🟡 Desligado.') + '</p><button onclick="ligarVigia()">' + (c.automacao_ligada ? 'Religar' : 'Ligar agora') + '</button>' +
      '<h3 style="margin-top:20px">💬 Webhook do WhatsApp</h3><div class="sub">No seu gateway (Evolution API, Z-API…), aponte as mensagens recebidas para:</div><input readonly value="' + esc(c.webhook) + '" onclick="this.select()">' +
      '<h3 style="margin-top:20px">🔑 Trocar senha do sistema</h3><label>Senha atual</label><input type="password" id="sa"><label>Nova senha</label><input type="password" id="sn1"><div style="margin-top:10px"><button onclick="acao(apiT(\\'trocarSenha\\',$(\\'#sa\\').value,$(\\'#sn1\\').value),\\'Senha trocada\\')">Trocar senha</button></div></div></div>';
    $('#bsc').onclick = function () { var o = {}; document.querySelectorAll('#cf [data-k]').forEach(function (e) { o[e.getAttribute('data-k')] = e.value; }); acao(apiT('salvarConfig', o), 'Configurações salvas'); };
  }).catch(function (e) { toast(e.message); });
};

/* ---------- Início ---------- */
try { TK = sessionStorage.getItem('ptk') || ''; } catch (e) {}
if (TK) iniciar(); else telaLogin();
</script>
</body>
</html>
`;
}
