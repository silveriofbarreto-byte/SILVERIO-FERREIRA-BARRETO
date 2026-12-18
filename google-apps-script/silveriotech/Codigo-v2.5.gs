/* =====================================================================
   SILVERIOTECH v2.5 - COMPRA NA LOJA
   - Quem vai buscar material na loja tira a foto da nota (obrigatória) e diz
     para onde vai o material e por quê. Escritório: entra na hora. Técnico
     (pelo app): fica "A conferir" até o Estoque ou o Gestor conferir a nota;
     aprovada, o material entra e já fica no nome do técnico. Aba "Compras".
   - A IA pode ler a foto da nota e preencher loja, número, valor e itens.
   =====================================================================
   v2.4.1 - NOVIDADES
   - Catálogo de materiais de provedor (fibra e rádio) já cadastrado no
     estoque na primeira vez que o sistema abre, sem repetir o que já existe.
     O gestor completa o custo, cadastra o que faltar e desativa o que não usa.
   - Etiqueta do QR com o logo do provedor no meio, telefone do suporte e
     número do equipamento (EQ-000001...). O técnico liga o número ao
     cliente na OS e o atendente acha o cliente pelo número.
   - O técnico marca numa lista o material que vai pegar, com a quantidade, e
     pode ler o código pela câmera ou digitar/colar (leitor USB funciona).
   - Almoxarifado: retirada de vários materiais de uma vez para o técnico.
   =====================================================================
   v2.4 - INTEGRAÇÃO IXC
   - Integração opcional com o IXC Provedor (desligada até o gestor ligar, na
     tela "Integração IXC"): testa a conexão, puxa os clientes do IXC para cá
     (liga pelo id do IXC ou pelo CPF/CNPJ, mantém nome, status e código do
     cliente daqui) e manda as OS daqui para o IXC. O token do IXC fica só nas
     propriedades do script e nunca volta inteiro para a tela.
   =====================================================================
   v2.3.3 - NOVIDADES
   - Histórico de alterações: o sistema grava quem fez cada mudança, o quê e
     quando (aba "Histórico" da planilha). Tela "Histórico" só para o gestor,
     com filtro por pessoa, área, período e busca.
   - App do técnico mais simples no celular: botões grandes, escolha em lista
     em vez de digitar, foto de ANTES (ao chegar) e de DEPOIS (na baixa).
   - Material sem furo: o técnico só dá baixa na OS depois de lançar o material
     usado (ou dizer que não usou, menos em instalação). A devolução só é aceita
     com o login de quem confere (Estoque ou Gestor), que fica registrado.
   - Código fixo do cliente: o QR Code de suporte é um só para todos e pede o
     código do cliente; o atendente busca o cliente pelo código.
   - Controle dos carros: quilometragem na saída e na volta, abastecimento com
     foto do cupom e relatório do mês por carro (tela "Carros").
   - Painel do gestor: chamados abertos, atrasados, tempo médio de atendimento
     e gasto do mês, no alto do Painel.
   - Marca SILVERIOTECH nas telas.
   ===================================================================== */
/* =====================================================================
   ProvedorIA v2.3 (login por pessoa, OS do técnico com mensagens, cobrança PIX,
   chamado por QR Code e leitura de código de barras)
   Desenvolvido por Silvério Barreto
   COMO ATUALIZAR (quem já usa a v2.2)
   1. Planilha "Sistema do Provedor" > Extensões > Apps Script > Código.gs:
      apague tudo, cole este texto inteiro e aperte Ctrl+S.
   2. Escolha a função  testarCorrecoes  e clique em Executar. O Google pode
      pedir autorização de novo (agora o sistema também manda e-mail de
      "esqueci a senha"): sua conta > Avançado > Acessar > Permitir.
      No registro tem que aparecer "Correções ativas (v2.3)".
   3. Implantar > Gerenciar implantações > lápis > Versão: Nova versão >
      Implantar. O link /exec continua o mesmo.
   4. Abra o sistema. Na primeira vez ele pede o cadastro do GESTOR (você):
      nome, e-mail, uma senha nova só sua e a senha antiga do escritório,
      que serve só de prova. Depois disso a senha antiga deixa de valer.
   5. Mande para a equipe o link do sistema. Cada um toca em "Criar meu
      cadastro" e cria a própria senha. Você aprova em Usuários.
   6. Técnicos continuam entrando com nome e PIN até você desligar isso em
      Configurações. Ao aprovar um técnico, ligue ao técnico que já existe
      para manter o material dele.
   ===================================================================== */
/**
 * ProvedorIA v2.3 — versão Google (Apps Script).
 * Desenvolvido por Silvério Barreto.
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
  'Conferências': ['Data', 'Técnico', 'Código do produto', 'Produto', 'Sistema diz', 'Contado', 'Diferença', 'Seriais faltando', 'Resultado', 'Protocolos'],
  'Usuários': ['Nome', 'E-mail', 'Função', 'Situação', 'WhatsApp', 'Técnico vinculado', 'Pediu em', 'Aprovado por', 'Último acesso'],
  'Mensagens OS': ['Data', 'Nº OS', 'De', 'Função', 'Mensagem'],
  'Histórico': ['Data', 'Quem', 'Função', 'Ação', 'Onde', 'Registro', 'O que mudou'],
  'Carros': ['Placa', 'Apelido', 'Situação', 'Km atual', 'Com quem', 'Saiu em', 'Km na saída', 'Observação'],
  'Compras': ['Nº', 'Data', 'Quem comprou', 'Loja / fornecedor', 'Nº nota / orçamento', 'Valor total (R$)', 'Para onde vai', 'Justificativa',
              'Nº OS', 'Cliente', 'Itens', 'Foto da nota', 'Situação', 'Conferido por', 'Resposta', 'Protocolos', 'Despesa lançada'],
  'Uso dos carros': ['Data', 'Placa', 'Carro', 'Técnico', 'Tipo', 'Km', 'Km rodados', 'Litros', 'Valor (R$)', 'Foto', 'Local', 'Observação']
};


// Abas que a tela pode ler e gravar.
// Movimentações NÃO entra aqui: o estoque só muda por movimentos assinados (Estoque.gs), nunca por edição.
var ABAS_EDITAVEIS = ['Clientes', 'Faturas', 'Ordens de serviço', 'Estoque', 'Equipamentos',
                      'Despesas', 'Planos', 'RBs', 'Incidentes'];


/* ============================== Entrada web ============================== */


function doGet(e) {
  var p = (e && e.parameter) || {};
  if (p.suporte || p.chamado === 'codigo') return paginaChamadoCodigo_();
  if (p.chamado) return paginaChamado_(String(p.chamado));
  var html = paginaHtml_();
  if (p.app === 'tecnico') html = html.replace("var MODO = 'escritorio';", "var MODO = 'tecnico';");
  if (/^[0-9a-f]{64}$/.test(String(p.nova_senha || ''))) html = html.replace("var REDEF = '';", "var REDEF = '" + p.nova_senha + "';");
  var saida = HtmlService.createHtmlOutput(html);
  return saida
    .setTitle(nomeProvedor_() + ' - SILVERIOTECH')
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

/* ============================== v2.4: integração com o IXC Provedor (opcional) ============================== */
/*
  Desligada até o gestor configurar. Usa a API oficial do IXC (webservice v1):
  - endereço: https://SEU-IXC/webservice/v1/<tabela>
  - autenticação Basic com o token "ID:TOKEN" do usuário de API do IXC (Configurações > Usuários > Usuário > Permite acesso a API)
  - para listar: POST com o cabeçalho "ixcsoft: listar" e qtype, query, oper, page, rp, sortname, sortorder
  O token fica só nas propriedades do script, nunca na planilha, e nunca volta inteiro para a tela.
*/
var IXC_PRIORIDADE = { 'Baixa': 'B', 'Normal': 'N', 'Alta': 'A', 'Urgente': 'C' };

function ixcCfg_() {
  return {
    url: prop('ixc_url'), token: prop('ixc_token'), ligado: prop('ixc_ligado') === 'sim',
    assunto: prop('ixc_assunto'), setor: prop('ixc_setor'), filial: prop('ixc_filial'), auto: prop('ixc_envio_auto') === 'sim'
  };
}

function ixcBase_(url) {
  var u = String(url || '').trim().replace(/\/+$/, '');
  if (!u) return '';
  if (!/^https:\/\/[a-z0-9.-]+(:\d+)?(\/.*)?$/i.test(u)) throw new Error('O endereço do IXC precisa começar com https:// (ex.: https://ixc.seuprovedor.com.br).');
  u = u.replace(/\/webservice\/v1$/i, '');
  return u + '/webservice/v1';
}

function ixcMascara_(t) {
  t = String(t || '');
  if (!t) return '';
  var p = t.split(':');
  return (p.length > 1 ? p[0] + ':' : '') + '••••••' + t.slice(-4);
}

function ixcPedido_(tabela, corpo, listar, c) {
  c = c || ixcCfg_();
  if (!c.url || !c.token) throw new Error('Configure o endereço e o token do IXC primeiro.');
  var cab = { Authorization: 'Basic ' + Utilities.base64Encode(c.token, Utilities.Charset.UTF_8) };
  if (listar) cab.ixcsoft = 'listar';
  var r;
  try {
    r = UrlFetchApp.fetch(ixcBase_(c.url) + '/' + tabela, {
      method: 'post', contentType: 'application/json', headers: cab, muteHttpExceptions: true, followRedirects: false,
      payload: JSON.stringify(corpo || {})
    });
  } catch (e) { throw new Error('Não consegui chegar ao IXC: ' + String(e.message || e).slice(0, 160)); }
  var cod = r.getResponseCode(), txt = r.getContentText() || '';
  if (cod === 401 || cod === 403) throw new Error('O IXC recusou o token (erro ' + cod + '). Confira o token, se o usuário tem "Permite acesso a API" e as permissões do grupo dele.');
  if (cod === 404) throw new Error('O IXC não encontrou o endereço (erro 404). Confira o endereço do IXC.');
  if (cod >= 300) throw new Error('O IXC respondeu com erro ' + cod + '. ' + txt.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').slice(0, 160));
  var j;
  try { j = JSON.parse(txt); } catch (e) { throw new Error('O IXC respondeu algo que não é dado da API. Confira se o endereço é o do seu IXC.'); }
  if (j && j.type === 'error') throw new Error('O IXC recusou: ' + String(j.message || '').replace(/<[^>]*>/g, ' ').slice(0, 200));
  return j;
}

function ixcListar_(tabela, pagina, porPagina, c) {
  var j = ixcPedido_(tabela, { qtype: tabela + '.id', query: '0', oper: '>', page: String(pagina || 1), rp: String(porPagina || 500), sortname: tabela + '.id', sortorder: 'asc' }, true, c);
  return { total: +(j.total || 0), registros: j.registros || [] };
}

/** Situação da integração para a tela (sem o token). */
function ixcSituacao(token) {
  exigir_(token, 'ixcSituacao');
  var c = ixcCfg_();
  return {
    url: c.url, token: ixcMascara_(c.token), temToken: !!c.token, ligado: c.ligado, assunto: c.assunto, setor: c.setor, filial: c.filial, auto: c.auto,
    ultimoTeste: prop('ixc_ultimo_teste'), ultimaImportacao: prop('ixc_ultima_importacao'), pendente: +(prop('ixc_pagina') || 0) > 0
  };
}

function ixcSalvar(token, o) {
  var s = exigir_(token, 'ixcSalvar');
  o = o || {};
  var antes = ixcCfg_(), mud = [];
  var url = String(o.url || '').trim();
  if (url) ixcBase_(url);
  if (url !== antes.url) { setProp_('ixc_url', url); mud.push('endereço'); }
  var tk = String(o.token || '').trim();
  if (tk) {
    if (!/^\d+:\S{8,}$/.test(tk)) throw new Error('O token do IXC tem o formato ID:TOKEN (o número do usuário, dois-pontos e o código). Copie do campo "Token de acesso" do usuário no IXC e ponha o número do usuário na frente.');
    setProp_('ixc_token', tk); mud.push('token (trocado)');
  }
  [['assunto', 'ixc_assunto', 'assunto da OS'], ['setor', 'ixc_setor', 'setor'], ['filial', 'ixc_filial', 'filial']].forEach(function (k) {
    var v = String(o[k[0]] || '').replace(/\D/g, '');
    if (v !== antes[k[0]]) { setProp_(k[1], v); mud.push(k[2] + ': ' + (v || 'vazio')); }
  });
  var lig = o.ligado === true || o.ligado === 'Sim', auto = o.auto === true || o.auto === 'Sim';
  if (lig && !(prop('ixc_url') && prop('ixc_token'))) throw new Error('Para ligar, preencha o endereço e o token do IXC.');
  if (lig !== antes.ligado) { setProp_('ixc_ligado', lig ? 'sim' : ''); mud.push(lig ? 'integração ligada' : 'integração desligada'); }
  if (auto !== antes.auto) { setProp_('ixc_envio_auto', auto ? 'sim' : ''); mud.push(auto ? 'envio automático das OS ligado' : 'envio automático das OS desligado'); }
  if (mud.length) registrar_('Configurou a integração com o IXC', s.n + ': ' + mud.join(', '));
  return mud.length ? 'Integração com o IXC salva.' : 'Nada mudou.';
}

function ixcTestar(token) {
  exigir_(token, 'ixcTestar');
  var r = ixcListar_('cliente', 1, 1);
  var txt = 'Conectado ao IXC em ' + fmtData_(agora_(), 'dd/MM/yyyy HH:mm') + '. O IXC tem ' + r.total + ' cliente(s).';
  setProp_('ixc_ultimo_teste', txt);
  registrar_('Testou a conexão com o IXC', txt);
  return txt;
}

function ixcSeguro_(v) { return typeof v === 'string' && v ? textoSeguro_(v) : v; }   // texto vindo de fora nunca vira fórmula

function ixcColuna_(sh, nome) {
  var cab = sh.getRange(1, 1, 1, Math.max(1, sh.getLastColumn())).getDisplayValues()[0], col = cab.indexOf(nome) + 1;
  if (!col) { col = cab.length + 1; if (cab.length === 1 && !cab[0]) col = 1; sh.getRange(1, col).setValue(nome).setBackground('#1e3a5f').setFontColor('#ffffff').setFontWeight('bold'); }
  return col;
}

/**
  Puxa os clientes do IXC para a aba Clientes.
  Liga pelo id do IXC (coluna "ID no IXC"); se ainda não ligado, procura pelo CPF/CNPJ.
  Cliente novo entra com status Ativo (ou Cancelado, se inativo no IXC) e ganha o código fixo do cliente.
  Cliente que já existe: atualiza CPF/CNPJ, WhatsApp, e-mail, endereço e bairro, e mantém o nome, o status e o código.
  Lê 500 por vez e para antes do limite de tempo do Google; o próximo clique continua de onde parou.
*/
function ixcPuxarClientes(token) {
  var s = exigir_(token, 'ixcPuxarClientes');
  var c = ixcCfg_();
  if (!c.ligado) throw new Error('Ligue a integração com o IXC primeiro.');
  var inicio = Date.now(), pagina = +(prop('ixc_pagina') || 0) || 1;
  var res = comTrava_(function () {
    var sh = planilha_().getSheetByName('Clientes');
    if (!sh) throw new Error('A aba Clientes não existe.');
    var colId = ixcColuna_(sh, 'ID no IXC');
    var cab = sh.getRange(1, 1, 1, sh.getLastColumn()).getDisplayValues()[0];
    var col = {}; ['Nome', 'CPF/CNPJ', 'WhatsApp', 'E-mail', 'Endereço', 'Bairro', 'Status', 'ID no IXC'].forEach(function (k) { col[k] = cab.indexOf(k) + 1; });
    ['Nome', 'CPF/CNPJ', 'WhatsApp', 'E-mail', 'Endereço', 'Bairro', 'Status'].forEach(function (k) { if (!col[k]) throw new Error('A aba Clientes não tem a coluna "' + k + '".'); });
    // linhas de cliente = até o último nome preenchido (as colunas com fórmula não contam)
    var tot = Math.max(0, sh.getLastRow() - 1), nomesCol = tot ? sh.getRange(2, col['Nome'], tot, 1).getValues() : [], n = 0;
    for (var q = nomesCol.length - 1; q >= 0; q--) if (String(nomesCol[q][0]).trim()) { n = q + 1; break; }
    var dados = {};
    Object.keys(col).forEach(function (k) { dados[k] = n ? sh.getRange(2, col[k], n, 1).getValues() : []; });
    var porId = {}, porDoc = {}, nomes = {};
    for (var i = 0; i < n; i++) {
      var id = String(dados['ID no IXC'][i][0]).trim(), doc = soDigitos_(dados['CPF/CNPJ'][i][0]);
      if (id) porId[id] = i;
      if (doc && doc.length >= 11) porDoc[doc] = i;
      nomes[String(dados['Nome'][i][0]).trim().toLowerCase()] = 1;
    }
    var novos = [], atualizados = 0, iguais = 0, lidos = 0, total = 0, terminou = false;
    while (true) {
      var r = ixcListar_('cliente', pagina, 500, c);
      total = r.total;
      r.registros.forEach(function (x) {
        lidos++;
        var id = String(x.id || '').trim(); if (!id) return;
        var nome = String(x.razao || x.fantasia || '').trim().slice(0, 120);
        var doc = String(x.cnpj_cpf || '').trim(), whats = soDigitos_(x.whatsapp || x.telefone_celular || x.fone || '');
        var end = [x.endereco, x.numero, x.complemento].filter(function (v) { return String(v || '').trim(); }).join(', ');
        var v = { 'CPF/CNPJ': doc, 'WhatsApp': whats, 'E-mail': String(x.email || '').trim(), 'Endereço': end.slice(0, 200), 'Bairro': String(x.bairro || '').trim().slice(0, 80) };
        var lin = porId[id];
        if (lin === undefined && soDigitos_(doc).length >= 11) {
          var l2 = porDoc[soDigitos_(doc)];
          if (l2 !== undefined && l2 < n && !String(dados['ID no IXC'][l2][0]).trim()) lin = l2;   // só liga pelo CPF se a linha ainda não tem outro id do IXC
        }
        if (lin === undefined) {
          if (!nome) return;
          if (nomes[nome.toLowerCase()]) nome = nome + ' (IXC ' + id + ')';   // OS ligam pelo nome: não repetir nome
          nomes[nome.toLowerCase()] = 1;
          v['Nome'] = nome; v['Status'] = String(x.ativo) === 'N' ? 'Cancelado' : 'Ativo'; v['ID no IXC'] = id;
          porId[id] = n + novos.length; novos.push(v);
          return;
        }
        var mudou = false;
        if (lin >= n) { var o = novos[lin - n]; Object.keys(v).forEach(function (k) { if (v[k]) o[k] = v[k]; }); return; }
        if (String(dados['ID no IXC'][lin][0]).trim() !== id) { dados['ID no IXC'][lin][0] = id; mudou = true; }
        Object.keys(v).forEach(function (k) {
          if (!v[k]) return;   // não apaga o que já está no nosso cadastro
          if (String(dados[k][lin][0]).trim() !== v[k]) { dados[k][lin][0] = v[k]; mudou = true; }
        });
        if (mudou) atualizados++; else iguais++;
      });
      if (r.registros.length < 500 || pagina * 500 >= total) { terminou = true; break; }
      pagina++;
      if (Date.now() - inicio > 240000) break;
    }
    if (n) ['CPF/CNPJ', 'WhatsApp', 'E-mail', 'Endereço', 'Bairro', 'ID no IXC'].forEach(function (k) {
      var rg = sh.getRange(2, col[k], n, 1);
      if (k === 'CPF/CNPJ' || k === 'WhatsApp' || k === 'ID no IXC') rg.setNumberFormat('@');
      rg.setValues(dados[k].map(function (l) { return [ixcSeguro_(l[0])]; }));
    });
    if (novos.length) {
      var ini = n + 2;
      Object.keys(col).forEach(function (k) {
        var rg = sh.getRange(ini, col[k], novos.length, 1);
        if (k === 'CPF/CNPJ' || k === 'WhatsApp' || k === 'ID no IXC') rg.setNumberFormat('@');
        rg.setValues(novos.map(function (o) { return [ixcSeguro_(o[k] || '')]; }));
      });
    }
    setProp_('ixc_pagina', terminou ? '' : String(pagina + 1));
    return { novos: novos.length, atualizados: atualizados, iguais: iguais, lidos: lidos, total: total, terminou: terminou };
  });
  try { CacheService.getScriptCache().remove('cod_cli_ok'); garantirCodigosClientes_(true); } catch (e) {}
  var txt = 'Clientes do IXC: ' + res.novos + ' novo(s), ' + res.atualizados + ' atualizado(s), ' + res.iguais + ' sem mudança' +
    (res.terminou ? '.' : '. Ainda falta uma parte: clique de novo em "Puxar clientes" para continuar.');
  setProp_('ixc_ultima_importacao', fmtData_(agora_(), 'dd/MM/yyyy HH:mm') + ' - ' + txt);
  registrar_('Puxou clientes do IXC', s.n + ': ' + txt);
  return txt;
}

/** Envia uma OS nossa para o IXC como ordem de serviço (su_oss_chamado). Guarda o número do IXC na coluna "OS no IXC". */
function ixcEnviarOS_(numero) {
  var c = ixcCfg_();
  if (!c.ligado) throw new Error('A integração com o IXC está desligada.');
  if (!c.assunto || !c.filial) throw new Error('Preencha o assunto e a filial do IXC na tela Integração IXC.');
  garantirColunasOS_();
  var os = lerAba_('Ordens de serviço').filter(function (o) { return String(o['Nº']) === String(numero); })[0];
  if (!os) throw new Error('OS ' + numero + ' não encontrada.');
  if (String(os['OS no IXC'] || '').trim()) return 'A OS ' + numero + ' já está no IXC com o número ' + os['OS no IXC'] + '.';
  var cli = lerAba_('Clientes').filter(function (x) { return x['Nome'] === os['Cliente']; })[0];
  var idCli = cli ? String(cli['ID no IXC'] || '').trim() : '';
  if (!idCli) throw new Error('O cliente "' + os['Cliente'] + '" não está ligado a um cliente do IXC. Puxe os clientes do IXC primeiro.');
  var corpo = {
    tipo: 'C', id_cliente: idCli, id_assunto: c.assunto, id_filial: c.filial, origem_endereco: 'C', status: 'A',
    prioridade: IXC_PRIORIDADE[os['Prioridade']] || 'N',
    mensagem: ('OS ' + numero + ' do sistema SILVERIOTECH. ' + String(os['Descrição do problema'] || '')).slice(0, 2000)
  };
  if (c.setor) corpo.setor = c.setor;
  var j = ixcPedido_('su_oss_chamado', corpo, false, c);
  var idIxc = String(j.id || '').trim();
  if (!idIxc) throw new Error('O IXC não devolveu o número da OS. Resposta: ' + String(j.message || '').slice(0, 120));
  gravarObjeto_('Ordens de serviço', os._linha, { 'OS no IXC': idIxc });
  registrar_('Enviou OS para o IXC', 'OS ' + numero + ' virou a OS ' + idIxc + ' no IXC (' + os['Cliente'] + ')');
  return 'OS ' + numero + ' enviada. No IXC ela é a número ' + idIxc + '.';
}

function ixcEnviarOS(token, numero) {
  exigir_(token, 'ixcEnviarOS');
  return comTrava_(function () { return ixcEnviarOS_(numero); });
}

/** Envia todas as OS abertas que ainda não estão no IXC (até 30 por vez). */
function ixcEnviarAbertas(token) {
  var s = exigir_(token, 'ixcEnviarAbertas');
  var lista = lerAba_('Ordens de serviço').filter(function (o) { return o['Nº'] && osAberta_(o) && !String(o['OS no IXC'] || '').trim(); }).slice(0, 30);
  var ok = 0, erros = [];
  lista.forEach(function (o) {
    try { comTrava_(function () { ixcEnviarOS_(o['Nº']); }); ok++; } catch (e) { erros.push('OS ' + o['Nº'] + ': ' + e.message); }
  });
  var txt = ok + ' OS enviada(s) para o IXC.' + (erros.length ? ' Não foram: ' + erros.slice(0, 3).join(' | ') + (erros.length > 3 ? ' (e mais ' + (erros.length - 3) + ')' : '') : '');
  registrar_('Enviou OS abertas para o IXC', s.n + ': ' + txt);
  return txt;
}

/** Chamado novo do cliente: se o gestor ligou o envio automático, manda para o IXC sem atrapalhar o chamado. */
function ixcEnvioAutomatico_(numero) {
  try {
    var c = ixcCfg_();
    if (!c.ligado || !c.auto) return;
    comTrava_(function () { ixcEnviarOS_(numero); });
  } catch (e) {
    try { registrar_('Falhou ao enviar OS para o IXC', 'OS ' + numero + ': ' + e.message); } catch (x) {}
  }
}



/* ================= Catálogo padrão de materiais de provedor (v2.4.1) ================= */
/*
  Entra sozinho uma vez (na primeira vez que alguém abre o sistema depois desta versão).
  Não repete produto que já existe com o mesmo nome ou o mesmo código.
  O custo fica em branco para o gestor preencher. Para tirar um item da lista do técnico,
  edite o produto e marque "Ativo: Não" (o produto com movimentação não pode ser apagado).
  Colunas: código, produto, categoria, unidade, estoque mínimo, controle por serial.
*/
var CATALOGO_MATERIAIS = [
  ['DROP-1F', 'Cabo drop 1 fibra (flat)', 'Cabo / Fibra', 'm', 1000, 'Não'],
  ['DROP-2F', 'Cabo drop 2 fibras (flat)', 'Cabo / Fibra', 'm', 500, 'Não'],
  ['DROP-F8', 'Cabo drop figura 8 com mensageiro, 1 fibra', 'Cabo / Fibra', 'm', 500, 'Não'],
  ['AS80-06F', 'Cabo óptico autossustentado AS80, 6 fibras', 'Cabo / Fibra', 'm', 500, 'Não'],
  ['AS80-12F', 'Cabo óptico autossustentado AS80, 12 fibras', 'Cabo / Fibra', 'm', 500, 'Não'],
  ['AS80-24F', 'Cabo óptico autossustentado AS80, 24 fibras', 'Cabo / Fibra', 'm', 300, 'Não'],
  ['AS120-12F', 'Cabo óptico autossustentado AS120, 12 fibras', 'Cabo / Fibra', 'm', 300, 'Não'],
  ['UTP-C5E', 'Cabo de rede UTP Cat5e', 'Cabo / Fibra', 'm', 300, 'Não'],
  ['UTP-C6', 'Cabo de rede UTP Cat6', 'Cabo / Fibra', 'm', 100, 'Não'],
  ['PIG-APC', 'Pigtail SC/APC', 'Cabo / Fibra', 'un', 20, 'Não'],
  ['PIG-UPC', 'Pigtail SC/UPC', 'Cabo / Fibra', 'un', 20, 'Não'],
  ['PATCH-APC-APC', 'Cordão óptico (patch cord) SC/APC - SC/APC, 3 m', 'Cabo / Fibra', 'un', 20, 'Não'],
  ['PATCH-APC-UPC', 'Cordão óptico (patch cord) SC/APC - SC/UPC, 3 m', 'Cabo / Fibra', 'un', 20, 'Não'],
  ['CON-APC', 'Conector rápido SC/APC (verde)', 'Conectores', 'un', 100, 'Não'],
  ['CON-UPC', 'Conector rápido SC/UPC (azul)', 'Conectores', 'un', 50, 'Não'],
  ['ADAP-APC', 'Adaptador óptico SC/APC (emenda de conector)', 'Conectores', 'un', 30, 'Não'],
  ['ADAP-UPC', 'Adaptador óptico SC/UPC (emenda de conector)', 'Conectores', 'un', 20, 'Não'],
  ['RJ45-C5E', 'Conector RJ45 Cat5e', 'Conectores', 'un', 100, 'Não'],
  ['RJ45-C6', 'Conector RJ45 Cat6', 'Conectores', 'un', 50, 'Não'],
  ['CAPA-RJ45', 'Capa protetora para RJ45', 'Conectores', 'un', 100, 'Não'],
  ['TUBETE', 'Tubete protetor de emenda por fusão, 40 mm', 'Conectores', 'un', 200, 'Não'],
  ['SPL-1X2', 'Splitter PLC 1x2 com conector SC/APC', 'CTO / Splitter', 'un', 5, 'Não'],
  ['SPL-1X4', 'Splitter PLC 1x4 com conector SC/APC', 'CTO / Splitter', 'un', 5, 'Não'],
  ['SPL-1X8', 'Splitter PLC 1x8 com conector SC/APC', 'CTO / Splitter', 'un', 10, 'Não'],
  ['SPL-1X16', 'Splitter PLC 1x16 com conector SC/APC', 'CTO / Splitter', 'un', 5, 'Não'],
  ['SPL-10-90', 'Splitter desbalanceado 10/90', 'CTO / Splitter', 'un', 5, 'Não'],
  ['SPL-20-80', 'Splitter desbalanceado 20/80', 'CTO / Splitter', 'un', 5, 'Não'],
  ['CTO-08', 'Caixa de atendimento (CTO) 8 portas', 'CTO / Splitter', 'un', 5, 'Não'],
  ['CTO-16', 'Caixa de atendimento (CTO) 16 portas', 'CTO / Splitter', 'un', 3, 'Não'],
  ['CEO-24', 'Caixa de emenda óptica (CEO) 24 fibras', 'CTO / Splitter', 'un', 2, 'Não'],
  ['CEO-48', 'Caixa de emenda óptica (CEO) 48 fibras', 'CTO / Splitter', 'un', 1, 'Não'],
  ['PTO', 'Ponto de terminação óptica (PTO / roseta) na casa do cliente', 'CTO / Splitter', 'un', 30, 'Não'],
  ['ONU-GPON', 'ONU GPON 1 porta (bridge)', 'ONU', 'un', 10, 'Sim'],
  ['ONT-GPON-WIFI', 'ONT GPON com Wi-Fi', 'ONU', 'un', 10, 'Sim'],
  ['ONU-EPON', 'ONU EPON 1 porta', 'ONU', 'un', 5, 'Sim'],
  ['ROT-AC', 'Roteador Wi-Fi 5 (AC) dual band', 'Roteador', 'un', 10, 'Sim'],
  ['ROT-AX', 'Roteador Wi-Fi 6 (AX)', 'Roteador', 'un', 5, 'Sim'],
  ['ROT-MESH', 'Roteador mesh (ponto extra de Wi-Fi)', 'Roteador', 'un', 3, 'Sim'],
  ['RAD-CPE', 'Antena / CPE de rádio 5 GHz para cliente', 'Rádio / Rede', 'un', 5, 'Sim'],
  ['RAD-AP', 'Rádio base (setorial) 5 GHz', 'Rádio / Rede', 'un', 1, 'Sim'],
  ['SW-5P', 'Switch 5 portas', 'Rádio / Rede', 'un', 3, 'Sim'],
  ['SW-8P', 'Switch 8 portas', 'Rádio / Rede', 'un', 2, 'Sim'],
  ['POE-24V', 'Fonte PoE 24 V', 'Energia', 'un', 5, 'Não'],
  ['FONTE-12V', 'Fonte 12 V 1 A (ONU / roteador)', 'Energia', 'un', 10, 'Não'],
  ['REGUA', 'Filtro de linha / régua de tomadas', 'Energia', 'un', 3, 'Não'],
  ['ALCA-DROP', 'Alça preformada para cabo drop', 'Fixação / Acessórios', 'un', 100, 'Não'],
  ['ESTIC-DROP', 'Esticador (fixador) para cabo drop', 'Fixação / Acessórios', 'un', 100, 'Não'],
  ['GANCHO', 'Gancho olhal / suporte de fixação para drop', 'Fixação / Acessórios', 'un', 100, 'Não'],
  ['SUP-ANTENA', 'Suporte / mastro para antena', 'Fixação / Acessórios', 'un', 5, 'Não'],
  ['ABRAC-NYLON', 'Abraçadeira de nylon (pacote com 100)', 'Fixação / Acessórios', 'pct', 5, 'Não'],
  ['FITA-ACO', 'Fita de aço inox (fita BAP) para poste', 'Fixação / Acessórios', 'rolo', 2, 'Não'],
  ['FECHO-FITA', 'Fecho para fita de aço inox', 'Fixação / Acessórios', 'un', 100, 'Não'],
  ['GRAMPO-DROP', 'Grampo / fixa-fio para cabo drop (pacote com 100)', 'Fixação / Acessórios', 'pct', 5, 'Não'],
  ['BUCHA-6', 'Bucha 6 mm (pacote com 100)', 'Fixação / Acessórios', 'pct', 3, 'Não'],
  ['PARAF-6', 'Parafuso para bucha 6 mm (pacote com 100)', 'Fixação / Acessórios', 'pct', 3, 'Não'],
  ['KIT-FIX', 'Kit de fixação (bucha e parafuso)', 'Fixação / Acessórios', 'kit', 30, 'Não'],
  ['PLAQUETA', 'Plaqueta de identificação de cabo', 'Fixação / Acessórios', 'un', 100, 'Não'],
  ['FITA-ISOL', 'Fita isolante', 'Fixação / Acessórios', 'rolo', 10, 'Não'],
  ['FITA-AUTOF', 'Fita de autofusão', 'Fixação / Acessórios', 'rolo', 5, 'Não'],
  ['RESERVA-DROP', 'Suporte de reserva técnica (sobra de cabo)', 'Fixação / Acessórios', 'un', 20, 'Não'],
  ['ALCOOL', 'Álcool isopropílico 1 L (limpeza de fibra)', 'Ferramentas', 'un', 3, 'Não'],
  ['LENCO-FIBRA', 'Lenço de limpeza de fibra (pacote)', 'Ferramentas', 'pct', 3, 'Não']
];

function garantirCatalogoMateriais_() {
  if (prop('catalogo_materiais') === 'v1') return 0;
  var feitos = comTrava_(function () {
    if (prop('catalogo_materiais') === 'v1') return 0;
    var sh = planilha_().getSheetByName('Estoque');
    if (!sh) return 0;
    garantirColunasMov_();   // garante "Controle por serial", "Código de barras" e "Ativo"
    var cab = sh.getRange(1, 1, 1, sh.getLastColumn()).getDisplayValues()[0];
    var c = function (k) { return cab.indexOf(k) + 1; };
    ['Código', 'Produto', 'Categoria', 'Unidade', 'Estoque mínimo', 'Controle por serial', 'Ativo'].forEach(function (k) { if (!c(k)) throw new Error('A aba Estoque não tem a coluna "' + k + '".'); });
    // última linha com código (as colunas de fórmula não contam)
    var tot = Math.max(0, sh.getLastRow() - 1), cods = tot ? sh.getRange(2, c('Código'), tot, 1).getValues() : [], n = 0;
    for (var q = cods.length - 1; q >= 0; q--) if (String(cods[q][0]).trim()) { n = q + 1; break; }
    var nomes = n ? sh.getRange(2, c('Produto'), n, 1).getValues() : [];
    var temCod = {}, temNome = {};
    for (var i = 0; i < n; i++) { temCod[String(cods[i][0]).trim().toUpperCase()] = 1; temNome[normal_(nomes[i][0]).trim()] = 1; }
    var novos = CATALOGO_MATERIAIS.filter(function (p) { return !temCod[p[0].toUpperCase()] && !temNome[normal_(p[1]).trim()]; });
    if (novos.length) {
      var ini = n + 2;
      var col = function (k, f) { sh.getRange(ini, c(k), novos.length, 1).setValues(novos.map(function (p) { return [f(p)]; })); };
      sh.getRange(ini, c('Código'), novos.length, 1).setNumberFormat('@');
      col('Código', function (p) { return p[0]; });
      col('Produto', function (p) { return p[1]; });
      col('Categoria', function (p) { return p[2]; });
      col('Unidade', function (p) { return p[3]; });
      col('Estoque mínimo', function (p) { return p[4]; });
      col('Controle por serial', function (p) { return p[5]; });
      col('Ativo', function () { return 'Sim'; });
    }
    setProp_('catalogo_materiais', 'v1');
    return novos.length;
  });
  if (feitos) registrar_('Cadastrou o catálogo de materiais de provedor', feitos + ' produto(s) novos no estoque, com o custo em branco para preencher');
  return feitos;
}


/* ================= Etiqueta do aparelho com número (v2.4.1) =================
   Cada etiqueta impressa ganha um número único e sequencial (EQ-000001, EQ-000002...).
   O técnico liga o número ao cliente na OS; o atendente acha o cliente pelo número. */
ABAS_NOVAS['Etiquetas'] = ['Número', 'Impressa em', 'Impressa por', 'Cliente', 'Código do cliente', 'Ligada em', 'Ligada por', 'OS'];

function numeroEtiqueta_(v) {
  var d = soDigitos_(v);
  if (!d || d.length > 6 || +d < 1) return '';
  return 'EQ-' + ('000000' + (+d)).slice(-6);
}
function codNorm_(v) { var d = soDigitos_(v); return d ? ('000000' + d).slice(-6) : ''; }
function quemEtq_() { var q = quemAgora_(); return q && q.n ? String(q.n) : ''; }

function reservarEtiquetas(token, n) {
  exigir_(token, 'reservarEtiquetas');
  n = Math.max(1, Math.min(120, parseInt(n, 10) || 0));
  return comTrava_(function () {
    var sh = garantirAba_('Etiquetas'), ult = sh.getLastRow();
    var naPlanilha = ult > 1 ? +soDigitos_(sh.getRange(ult, 1).getDisplayValue()) || 0 : 0;
    var ini = Math.max(parseInt(prop('etq_seq'), 10) || 0, naPlanilha) + 1, fim = ini + n - 1;
    if (fim > 999999) throw new Error('Acabaram os números de etiqueta.');
    var quem = quemEtq_(), quando = agora_(), linhas = [];
    for (var i = ini; i <= fim; i++) linhas.push([numeroEtiqueta_(i), quando, celSegura_(quem), '', '', '', '', '']);
    sh.getRange(ult + 1, 1, linhas.length, 8).setValues(linhas);
    setProp_('etq_seq', String(fim));
    registrar_('Imprimiu etiquetas', n + ' etiqueta(s), de ' + linhas[0][0] + ' a ' + linhas[linhas.length - 1][0]);
    return { numeros: linhas.map(function (l) { return l[0]; }), fone: cfg_('fone_atendimento') };
  });
}

function ligarEtiqueta_(numero, cli, os) {
  var num = numeroEtiqueta_(numero);
  if (!num) throw new Error('Confira o número da etiqueta (por exemplo EQ-000123).');
  if (!cli || !cli['Nome']) throw new Error('Cliente não encontrado.');
  var cod = codNorm_(cli['Código do cliente']);
  if (!cod) { garantirCodigosClientes_(true); cli = lerAba_('Clientes').filter(function (x) { return String(x['Nome']).trim() === String(cli['Nome']).trim(); })[0] || cli; cod = codNorm_(cli['Código do cliente']); }
  return comTrava_(function () {
    var e = lerAba_('Etiquetas').filter(function (x) { return String(x['Número']) === num; })[0];
    if (!e) throw new Error('A etiqueta ' + num + ' não foi impressa por este sistema. Confira o número.');
    var atual = codNorm_(e['Código do cliente']);
    if (atual === cod && cod) return 'A etiqueta ' + num + ' já está ligada a ' + cli['Nome'] + '.';
    var q = quemAgora_() || {};
    if (atual && q.f !== 'Gestor') throw new Error('A etiqueta ' + num + ' já está ligada a ' + e['Cliente'] + '. Só o gestor pode trocar.');
    gravarObjeto_('Etiquetas', e._linha, { 'Cliente': celSegura_(String(cli['Nome']).trim()), 'Código do cliente': "'" + cod, 'Ligada em': agora_(), 'Ligada por': celSegura_(quemEtq_()), 'OS': os ? "'" + os : '' });
    registrar_(atual ? 'Trocou etiqueta de cliente' : 'Ligou etiqueta ao cliente', num + ': ' + (atual ? e['Cliente'] + ' para ' : '') + cli['Nome'] + ' (código ' + cod + ')' + (os ? ', OS ' + os : ''));
    return 'Etiqueta ' + num + ' ligada a ' + cli['Nome'] + '.';
  });
}

function ligarEtiqueta(token, numero, codigoCliente) {
  exigir_(token, 'ligarEtiqueta');
  var cli = clientePorCodigo_(codigoCliente);
  if (!cli) throw new Error('Nenhum cliente com esse código.');
  return ligarEtiqueta_(numero, cli, '');
}

function tecLigarEtiqueta(ttoken, nOS, numero) {
  var nome = exigirTecnico_(ttoken);
  var o = lerAba_('Ordens de serviço').filter(function (x) { return String(x['Nº']) === String(nOS) && String(x['Técnico']) === nome; })[0];
  if (!o) throw new Error('Esta OS não está com você.');
  var cli = lerAba_('Clientes').filter(function (x) { return String(x['Nome']).trim() === String(o['Cliente']).trim(); })[0];
  if (!cli) throw new Error('O cliente desta OS não está no cadastro. Avise o escritório.');
  return ligarEtiqueta_(numero, cli, String(o['Nº']));
}

function etiquetasPorCodigo_() {
  var m = {};
  lerAba_('Etiquetas').forEach(function (e) { var c = codNorm_(e['Código do cliente']); if (c) (m[c] = m[c] || []).push(String(e['Número'])); });
  return m;
}

/** Busca pelo número da etiqueta ({numero}) ou lista as etiquetas de um cliente ({codigo}). */
function consultaEtiqueta(token, q) {
  exigir_(token, 'consultaEtiqueta');
  q = q || {};
  if (q.numero !== undefined) {
    var num = numeroEtiqueta_(q.numero);
    if (!num) throw new Error('Confira o número da etiqueta.');
    var e = lerAba_('Etiquetas').filter(function (x) { return String(x['Número']) === num; })[0];
    if (!e) return { numero: num, existe: false };
    return { numero: num, existe: true, codigo: codNorm_(e['Código do cliente']), cliente: String(e['Cliente'] || ''), impressa: e['Impressa em'] ? fmtData_(new Date(e['Impressa em']), 'dd/MM/yyyy') : '' };
  }
  var cod = codNorm_(q.codigo);
  return { codigo: cod, etiquetas: (etiquetasPorCodigo_()[cod] || []) };
}


var PUBLICAS = ['situacaoAcesso', 'criarPrimeiroGestor', 'pedirCadastro', 'esqueciSenha', 'redefinirSenha', 'entrar', 'sair',
  'carregarTudo', 'painelGestor', 'salvarLinha', 'apagarLinha', 'salvarUsuario', 'trocarSenhaTec', 'definirMeuPin', 'tecOS', 'enviarMensagemOS',
  'mensagensOS', 'tecMensagem', 'tecMensagens', 'pedirMateriais', 'reservarEtiquetas', 'ligarEtiqueta', 'tecLigarEtiqueta', 'consultaEtiqueta', 'pixFatura', 'linksChamado', 'abrirChamadoCliente', 'salvarLogo',
  'gerarFaturasDoMes', 'darBaixaFatura', 'concluirOS', 'movimentarEstoque', 'estornarMovimento', 'salvarTecnico',
  'conferirTecnico', 'verificarIntegridade', 'historicoSerial', 'entrarTecnico', 'meuMaterial', 'registrarUsoTecnico', 'pedirMaterial', 'recusarPedido', 'relatorioEstoque', 'salvarRB', 'lerRBAgora',
  'pingPelaRB', 'resolverIncidente', 'perguntarCopiloto', 'escreverMensagem', 'salvarConfig', 'lerConfig',
  'ligarAutomacoes', 'testarAviso', 'simularAtendimento', 'bloquearCliente', 'trocarSenha', 'leiturasDaRB', 'historico',
  'tecCarro', 'relatorioCarros', 'salvarCarro', 'abrirChamadoPorCodigo',
  'ixcSituacao', 'ixcSalvar', 'ixcTestar', 'ixcPuxarClientes', 'ixcEnviarOS', 'ixcEnviarAbertas',
  'registrarCompra', 'registrarCompraTecnico', 'conferirCompra', 'lerNotaComIA'];


/* ============================== Utilidades ============================== */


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


function registrar_(acao, detalhe, semHistorico) {
  try {
    var sh = garantirAba_('Registro do assistente');
    sh.appendRow([agora_(), acao, String(detalhe || '').slice(0, 500)]);
    if (sh.getLastRow() > 3000) sh.deleteRows(2, 500);
  } catch (e) { /* nunca travar por causa do registro */ }
  if (!semHistorico && !/^Erro/.test(String(acao))) historico_(acao, '', detalhe, '');
}


/* ============================== Histórico de alterações (v2.3.3) ============================== */
// Cada mudança feita no sistema vira uma linha na aba "Histórico": quando, quem (nome e função),
// a ação, a área, qual registro e o que mudou (antes e depois). Se a gravação falhar, o sistema segue normal.

var QUEM_ = null;   // quem está agindo quando não é um login do escritório (técnico, cliente, cadastro)

function celSegura_(v) {
  v = String(v === null || v === undefined ? '' : v);
  return /^[=+\-@]/.test(v) ? "'" + v : v;
}

function quemAgora_() {
  if (SESSAO_) return { n: String(SESSAO_.n), f: String(SESSAO_.f) };
  if (QUEM_) return QUEM_;
  return { n: 'Sistema (automático)', f: 'Automático' };
}

function ondeDe_(acao) {
  var a = String(acao || '');
  if (/carro|quilometr|abasteci/i.test(a)) return 'Carros';
  if (/fatura|pagamento/i.test(a)) return 'Financeiro';
  if (/^OS |\bOS\b|chamado/i.test(a)) return 'Ordens de serviço';
  if (/incidente/i.test(a)) return 'Incidentes';
  if (/\bRB\b|vigia/i.test(a)) return 'Rede';
  if (/cliente/i.test(a)) return 'Clientes';
  if (/senha|\bPIN\b|gestor|usu[aá]rio|entrou|cadastro\b/i.test(a)) return 'Acesso';
  if (/estoque|material|t[eé]cnico|serial|retirada|devolu|perda|estorno|comodato|confer|pedido|instalado/i.test(a)) return 'Estoque';
  return 'Sistema';
}

function historico_(acao, onde, registro, mudou) {
  try {
    var q = quemAgora_();
    var sh = garantirAba_('Histórico');
    sh.appendRow([agora_(), celSegura_(q.n), celSegura_(q.f), celSegura_(acao), celSegura_(onde || ondeDe_(acao)),
      celSegura_(String(registro || '').slice(0, 300)), celSegura_(String(mudou || '').slice(0, 1500))]);
    if (sh.getLastRow() > 15001) sh.deleteRows(2, 1500);   // guarda as 15 mil alterações mais recentes
  } catch (e) { /* nunca travar por causa do histórico */ }
}

/** Uma linha da planilha como {cabeçalho: texto que aparece}. */
function linhaObj_(aba, linha) {
  try {
    var sh = planilha_().getSheetByName(aba);
    if (!sh || !(linha >= 2)) return null;
    var cols = sh.getLastColumn(), cab = sh.getRange(1, 1, 1, cols).getDisplayValues()[0], v = sh.getRange(linha, 1, 1, cols).getDisplayValues()[0], o = {};
    for (var i = 0; i < cab.length; i++) if (cab[i]) o[cab[i]] = v[i];
    return o;
  } catch (e) { return null; }
}

function nomeRegistro_(aba, o) {
  if (!o) return '';
  if (aba === 'Ordens de serviço') return 'OS ' + (o['Nº'] || '') + (o['Cliente'] ? ' - ' + o['Cliente'] : '');
  if (aba === 'Faturas') return [o['Cliente'], o['Competência (mês/ano)']].filter(function (x) { return x; }).join(' - ');
  if (aba === 'Estoque') return [o['Código'], o['Produto']].filter(function (x) { return x; }).join(' - ');
  return String(o['Nome'] || o['Plano'] || o['Descrição'] || o['Produto'] || o['Cliente'] || o['RB'] || '');
}

function curto_(v) { v = String(v === null || v === undefined ? '' : v).trim(); return v.length > 80 ? v.slice(0, 77) + '...' : v; }

function mudancas_(antes, depois, chaves) {
  var m = [];
  (chaves || Object.keys(depois)).forEach(function (k) {
    if (!k || k.charAt(0) === '_') return;
    var a = String(antes[k] === undefined ? '' : antes[k]).trim(), d = String(depois[k] === undefined ? '' : depois[k]).trim();
    if (a !== d) m.push(k + ': ' + (curto_(a) || '(vazio)') + ' → ' + (curto_(d) || '(vazio)'));
  });
  return m.join('; ');
}

function resumoLinha_(o, chaves) {
  var m = [];
  (chaves || Object.keys(o)).forEach(function (k) {
    if (!k || k.charAt(0) === '_' || m.length >= 8) return;
    var v = String(o[k] === undefined || o[k] === null ? '' : o[k]).trim();
    if (v) m.push(k + ': ' + curto_(v));
  });
  return m.join('; ');
}

function historicoSalvar_(aba, antes, linha, chaves) {
  try {
    var depois = linhaObj_(aba, linha) || {};
    if (antes) {
      var mud = mudancas_(antes, depois, chaves);
      if (mud) historico_('Alterou', aba, nomeRegistro_(aba, depois), mud);
    } else historico_('Cadastrou', aba, nomeRegistro_(aba, depois), resumoLinha_(depois, chaves));
  } catch (e) {}
}

function dataFiltro_(s, fim) {
  var m = String(s || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return null;
  return Utilities.parseDate(m[3] + '/' + m[2] + '/' + m[1] + (fim ? ' 23:59:59' : ' 00:00:00'), FUSO, 'dd/MM/yyyy HH:mm:ss');
}

function normal_(s) { return String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase(); }

/** Tela "Histórico" (só o gestor). Filtros: de, ate (aaaa-mm-dd), pessoa, onde, texto, auto. */
function historico(token, f) {
  exigir_(token, 'historico');
  f = f || {};
  var r = { linhas: [], total: 0, pessoas: [], areas: [], hoje: 0, semana: 0, pessoasSemana: 0, apagadosSemana: 0, limite: 500 };
  var sh = garantirAba_('Histórico'), ult = sh.getLastRow();
  if (ult < 2) return r;
  var vals = sh.getRange(2, 1, ult - 1, 7).getValues();
  var de = dataFiltro_(f.de, false), ate = dataFiltro_(f.ate, true), pessoa = String(f.pessoa || ''), onde = String(f.onde || ''), txt = normal_(String(f.texto || '').trim()), auto = !!f.auto;
  var agora = agora_(), hojeIni = Utilities.parseDate(fmtData_(agora, 'dd/MM/yyyy'), FUSO, 'dd/MM/yyyy'), semanaIni = new Date(agora.getTime() - 7 * 864e5);
  var pes = {}, ars = {}, pesSem = {};
  for (var i = vals.length - 1; i >= 0; i--) {
    var v = vals[i];
    if (!v[0] && !v[3]) continue;
    var d = ehData_(v[0]) ? v[0] : null, quem = String(v[1]), fun = String(v[2]), acao = String(v[3]), area = String(v[4]), ehAuto = fun === 'Automático';
    if (quem) pes[quem] = 1;
    if (area) ars[area] = 1;
    if (d && !ehAuto) {
      if (d >= hojeIni) r.hoje++;
      if (d >= semanaIni) { r.semana++; pesSem[quem] = 1; if (/^(Apagou|Removeu)/.test(acao)) r.apagadosSemana++; }
    }
    if (ehAuto && !auto && pessoa !== quem) continue;
    if (de && (!d || d < de)) continue;
    if (ate && (!d || d > ate)) continue;
    if (pessoa && quem !== pessoa) continue;
    if (onde && area !== onde) continue;
    if (txt && normal_(v.slice(1).join(' ')).indexOf(txt) < 0) continue;
    r.total++;
    if (r.linhas.length < r.limite) r.linhas.push({ data: d ? fmtData_(d, 'dd/MM/yyyy HH:mm') : String(v[0]), quem: quem, funcao: fun, acao: acao, onde: area, registro: String(v[5]), mudou: String(v[6]) });
  }
  r.pessoas = Object.keys(pes).sort();
  r.areas = Object.keys(ars).sort();
  r.pessoasSemana = Object.keys(pesSem).length;
  return r;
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
  if (!lock.tryLock(45000)) throw new Error('O sistema está ocupado gravando outra coisa. Tente de novo em alguns segundos.');
  try { return fn(); } finally { lock.releaseLock(); }
}


/** Rode pelo editor para conferir que a v2.1 (com as correções) está valendo. */
function testarCorrecoes() {
  var ok = textoSeguro_('12/05') === "'12/05" && typeof temMovimentos_ === 'function' && typeof criarPrimeiroGestor === 'function';
  if (ok) { instalar_(); MailApp.getRemainingDailyQuota(); }
  Logger.log(ok ? 'Correções ativas (v2.3)' : 'ATENÇÃO: as correções NÃO estão valendo.');
  return ok;
}


/* ============================== Acesso (senha) ============================== */


function validarSenha_(s) { if (!s || String(s).length < 6) throw new Error('A senha precisa ter pelo menos 6 caracteres.'); }


/* ============================== Instalação ============================== */


function instalar_() {
  if (!PLANILHA_ID) criarPlanilhaBase_();
  Object.keys(ABAS_NOVAS).forEach(garantirAba_);
  garantirColunasMov_(); garantirColunasOS_();
  if (!prop('webhook_token')) setProp_('webhook_token', aleatorio_().slice(0, 24));
  var rbs = lerAba_('RBs');
  if (!rbs.length) {
    gravarObjeto_('RBs', null, { 'Nome': 'RB Demonstração', 'Endereço (IP ou DNS)': 'demo', 'Porta': '', 'HTTPS': 'Sim',
      'Usuário': '', 'Local / POP': 'Exemplo — apague quando cadastrar a sua' });
  }
}


/** Rode esta função uma vez pelo editor se quiser criar as abas antes de abrir o site. */
function instalar() { instalar_(); ligarGatilhos_(); var r = primeiroAcesso(); Logger.log(r); return r; }


function ligarGatilhos_() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (['monitorar', 'rotinaDiaria'].indexOf(t.getHandlerFunction()) >= 0) ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('monitorar').timeBased().everyMinutes(5).create();
  ScriptApp.newTrigger('rotinaDiaria').timeBased().atHour(7).everyDays(1).inTimezone(FUSO).create();
}


function ligarAutomacoes(token) {
  exigir_(token, 'ligarAutomacoes');
  instalar_();
  ligarGatilhos_();
  historico_('Ligou o vigia 24h', 'Rede', 'Monitoramento automático', '');
  monitorar();
  return 'Monitoramento automático ligado: as RBs são lidas a cada 5 minutos, 24 horas por dia.';
}


/* ============================== Configurações ============================== */


var CONFIG_PADRAO = {
  nome_provedor: '', email_avisos: '', telegram_token: '', telegram_chat: '', whatsapp_url: '', whatsapp_token: '',
  anthropic_key: '', pix_chave: '', whatsapp_dono: '', cpu_alerta: '90', temp_alerta: '70', queda_pppoe_pct: '30', os_apos_min: '15',
  bloqueio_na_rb: 'nao', avisos_email: 'sim',
  logo_url: '', fone_atendimento: '', pix_nome: '', pix_cidade: '', cobranca_lembrete: 'nao', cobranca_dias_antes: '3', cobranca_gerar_auto: 'nao',
  login_tecnico_pin: 'sim',
  estoque_dias_alerta: '7', estoque_dias_bloqueio: '15', estoque_exige_pin: 'sim', estoque_exige_foto: 'sim', estoque_exige_gps: 'nao'
};
var CONFIG_SECRETAS = ['telegram_token', 'whatsapp_token', 'anthropic_key'];


function cfg_(k) { var v = prop('cfg_' + k); return v !== '' ? v : (CONFIG_PADRAO[k] || ''); }


function nomeProvedor_() {
  var n = cfg_('nome_provedor');
  if (n && n !== 'Meu Provedor') return n;
  return NOME_INICIAL;
}


function lerConfig(token) {
  exigir_(token, 'lerConfig');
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
  exigir_(token, 'salvarConfig');
  var antesC = {};
  Object.keys(CONFIG_PADRAO).forEach(function (k) { antesC[k] = cfg_(k); });
  Object.keys(novo || {}).forEach(function (k) {
    if (!(k in CONFIG_PADRAO)) return;
    var v = String(novo[k] === null || novo[k] === undefined ? '' : novo[k]).trim();
    if (CONFIG_SECRETAS.indexOf(k) >= 0 && v === '••••••') return; // não mudou
    setProp_('cfg_' + k, v);
  });
  try {
    var mudC = [];
    Object.keys(CONFIG_PADRAO).forEach(function (k) {
      var d = cfg_(k);
      if (d === antesC[k]) return;
      var rot = k.replace(/_/g, ' '); rot = rot.charAt(0).toUpperCase() + rot.slice(1);
      mudC.push(CONFIG_SECRETAS.indexOf(k) >= 0 ? rot + ': alterada' : rot + ': ' + (curto_(antesC[k]) || '(vazio)') + ' → ' + (curto_(d) || '(vazio)'));
    });
    if (mudC.length) historico_('Alterou configurações', 'Configurações', 'Configurações do sistema', mudC.join('; '));
  } catch (e) {}
  CacheService.getScriptCache().remove('logo_v232');
  return lerConfig(token);
}


/* ============================== Leitura geral ============================== */


function dadosTudo_() {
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
  try { garantirAba_('Compras'); d.compras = lerAba_('Compras').slice(-100); } catch (e) { d.compras = []; }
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
  exigir_(token, 'salvarLinha');
  if (ABAS_EDITAVEIS.indexOf(aba) < 0) throw new Error('Aba não permitida.');
  if (aba === 'RBs') throw new Error('Use o cadastro de RB.');
  podeAba_(aba, 's');
  obj = obj || {};
  if (aba === 'Clientes') delete obj['Código do cliente'];   // o código do cliente é fixo: o sistema cria e não muda
  return comTrava_(function () {
    if (aba === 'Estoque') {
      garantirColunasMov_();   // cria a coluna "Controle por serial" antes de gravar
      var produtos = lerAba_('Estoque');
      var atual = linha ? produtos.filter(function (e) { return e._linha === +linha; })[0] : null;
      if ('Código' in obj) {
        var novoCod = String(obj['Código'] || '').trim();
        if (!novoCod) throw new Error('Informe o código do produto.');
        var repetido = produtos.some(function (e) { return e._linha !== +linha && String(e['Código']).trim().toUpperCase() === novoCod.toUpperCase(); });
        if (repetido) throw new Error('Já existe um produto com o código ' + novoCod + '.');
        if (atual && String(atual['Código']).trim() !== novoCod && temMovimentos_(atual['Código'])) throw new Error('Este produto já tem movimentações: o código não pode mudar.');
        obj['Código'] = textoSeguro_(novoCod);
      }
      if ('Código de barras' in obj) {
        var cb = String(obj['Código de barras'] || '').trim();
        if (cb && produtos.some(function (e) { return e._linha !== +linha && String(e['Código de barras'] || '').trim().toUpperCase() === cb.toUpperCase(); })) throw new Error('Este código de barras já está em outro produto.');
        obj['Código de barras'] = textoSeguro_(cb);
      }
      if (atual && 'Controle por serial' in obj && String(obj['Controle por serial']) !== (ehSeriado_(atual) ? 'Sim' : 'Não')) {
        var comTec = materialComTecnicos_(), cod = String(atual['Código']);
        var algum = Object.keys(comTec).filter(function (t) { return comTec[t].itens[cod]; });
        if (algum.length) throw new Error('Não dá para mudar o controle por serial enquanto há técnico com este produto (' + algum.join(', ') + '). Peça a devolução primeiro.');
      }
    }
    var antesH = linha ? linhaObj_(aba, +linha) : null;
    var l = gravarObjeto_(aba, linha ? +linha : null, obj);
    historicoSalvar_(aba, antesH, l, Object.keys(obj));
    if (aba === 'Clientes' && !linha) CacheService.getScriptCache().remove('cod_cli_ok');
    registrar_(linha ? 'Alterou ' + aba : 'Cadastrou em ' + aba, (obj['Nome'] || obj['Cliente'] || obj['Produto'] || obj['Descrição'] || obj['Descrição do problema']) || ('linha ' + l), true);
    return l;
  });
}


function apagarLinha(token, aba, linha) {
  exigir_(token, 'apagarLinha');
  if (ABAS_EDITAVEIS.indexOf(aba) < 0) throw new Error('Aba não permitida.');
  podeAba_(aba, 'a');
  linha = +linha;
  if (linha < 2) throw new Error('Linha inválida.');
  return comTrava_(function () {
    var sh = planilha_().getSheetByName(aba);
    if (aba === 'Estoque' && temMovimentos_(sh.getRange(linha, 1).getValue())) throw new Error('Este produto já tem movimentações e não pode ser apagado.');
    if (aba === 'RBs') { var nome = sh.getRange(linha, 1).getValue(); props_().deleteProperty('rbsenha_' + nome); }
    var antesH = linhaObj_(aba, linha);
    sh.deleteRow(linha);
    historico_('Apagou', aba, nomeRegistro_(aba, antesH) || ('linha ' + linha), antesH ? resumoLinha_(antesH) : '');
    registrar_('Apagou linha de ' + aba, 'linha ' + linha, true);
    return true;
  });
}


/* ============================== Financeiro ============================== */


function gerarFaturasDoMes(token, competencia) {
  exigir_(token, 'gerarFaturasDoMes');
  return gerarFaturas_(competencia);
}
function gerarFaturas_(competencia) {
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
  exigir_(token, 'darBaixaFatura');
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
  exigir_(token, 'bloquearCliente');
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
  exigir_(token, 'concluirOS');
  return comTrava_(function () {
    gravarObjeto_('Ordens de serviço', +linha, { 'Status': 'Concluída', 'Solução aplicada': solucao || '', 'Concluída em': agora_() });
    registrar_('Concluiu OS', 'linha ' + linha);
    return true;
  });
}


// Movimentação de estoque: ver Estoque.gs (controle rígido com técnicos, seriais, PIN, foto e assinatura).


/* ============================== RB MikroTik (API REST do RouterOS 7) ============================== */


function salvarRB(token, linha, rb, senha) {
  exigir_(token, 'salvarRB');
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


// Lê a RB pela internet (função original).
function coletarRBDaRede_(rb) {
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

// Durante o vigia, usa a leitura já feita fora da trava (correção da v2.1).
var COLETA_PRONTA_ = null;
function coletarRB_(rb) {
  var nome = rb && rb['Nome'];
  if (COLETA_PRONTA_ && nome in COLETA_PRONTA_) {
    var c = COLETA_PRONTA_[nome];
    if (c.erro) throw new Error(c.erro);
    return c.dados;
  }
  return coletarRBDaRede_(rb);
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
  exigir_(token, 'lerRBAgora');
  var rb = rbPorNome_(nome);
  var r = verificarRB_(rb);
  return r;
}


function leiturasDaRB(token, nome) {
  exigir_(token, 'leiturasDaRB');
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
  exigir_(token, 'pingPelaRB');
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
  var cache = CacheService.getScriptCache();
  if (cache.get('vigia_rodando')) return;            // a rodada anterior ainda não terminou
  cache.put('vigia_rodando', '1', 600);
  try {
    var rbs = lerAba_('RBs');
    COLETA_PRONTA_ = {};
    rbs.forEach(function (rb) {                        // parte demorada: fora da trava
      try { COLETA_PRONTA_[rb['Nome']] = { dados: coletarRBDaRede_(rb) }; }
      catch (e) { COLETA_PRONTA_[rb['Nome']] = { erro: e.message }; }
    });
    var lock = LockService.getScriptLock();
    if (!lock.tryLock(30000)) return;                  // tenta de novo daqui a 5 minutos
    try {
      rbs.forEach(function (rb) { try { verificarRB_(rb); } catch (e) { registrar_('Erro ao vigiar ' + rb['Nome'], e.message); } });
      verificarPendencias_();
    } finally { lock.releaseLock(); }
  } finally {
    COLETA_PRONTA_ = null;
    cache.remove('vigia_rodando');
  }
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
  avisarDono_('' + tipo + ' — ' + rb, descricao + '\n\nO que fazer: ' + oque + (regiao ? '\n\nRegião: ' + regiao : ''));
}


function resolverIncidentePorChave_(rb, chaveCurta, texto) {
  var chave = rb + '|' + chaveCurta;
  lerAba_('Incidentes').forEach(function (i) {
    if (i['Chave'] === chave && i['Status'] === 'Aberto') {
      gravarObjeto_('Incidentes', i._linha, { 'Status': 'Resolvido', 'Resolvido em': agora_() });
      registrar_('Incidente resolvido', rb + ': ' + i['Tipo']);
      avisarDono_('Normalizado — ' + rb, texto);
    }
  });
}


function resolverIncidente(token, linha) {
  exigir_(token, 'resolverIncidente');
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
    avisarDono_('OS urgente aberta — ' + i['RB'], i['Tipo'] + ' continua há mais de ' + min + ' minutos.');
  });
}


/** Todo dia às 7h: bloqueio automático (se ligado) e resumo do dia. */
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


/* ============================== v2.3.3: painel do gestor ============================== */
/*
  Os quatro números que o dono olha todo dia: chamados abertos, atrasados, tempo médio de atendimento no mês
  e gasto do mês (combustível dos carros + material usado e perdido, pelo custo unitário do estoque).
  Prazo adotado: OS urgente atrasa depois de 24 horas aberta; as outras, depois de 48 horas.
  Se a OS tem data agendada, ela atrasa quando o dia agendado passa sem ser concluída.
*/
var PRAZO_HORAS = { 'Urgente': 24 };
var PRAZO_PADRAO_HORAS = 48;

function painelGestor(token) {
  exigir_(token, 'painelGestor');
  var agora = agora_(), hojeIni = new Date(agora.getFullYear(), agora.getMonth(), agora.getDate());
  var ini = new Date(agora.getFullYear(), agora.getMonth(), 1), fim = new Date(agora.getFullYear(), agora.getMonth() + 1, 1);
  var iniAnt = new Date(agora.getFullYear(), agora.getMonth() - 1, 1);
  var os = lerAba_('Ordens de serviço', true).filter(function (o) { return o['Nº'] !== '' && o['Nº'] !== undefined; });
  var abertas = [], atrasadas = [], doCliente = 0, semTecnico = 0;
  os.forEach(function (o) {
    if (o['Status'] === 'Concluída' || o['Status'] === 'Cancelada') return;
    abertas.push(o);
    if (/^\[Chamado do cliente\]/.test(String(o['Descrição do problema']))) doCliente++;
    if (!o['Técnico']) semTecnico++;
    var ab = ehData_(o['Data de abertura']) ? o['Data de abertura'] : dataDe_(o['Data de abertura']);
    var horas = ab.getTime() > 0 ? (agora - ab) / 3600000 : 0;
    var ag = o['Agendada para'] ? (ehData_(o['Agendada para']) ? o['Agendada para'] : dataDe_(o['Agendada para'])) : null;
    var prazo = PRAZO_HORAS[o['Prioridade']] || PRAZO_PADRAO_HORAS, motivo = '';
    if (ag && ag.getTime() > 0) { if (ag < hojeIni) motivo = 'agendada para ' + fmtData_(ag, 'dd/MM'); }
    else if (horas > prazo) motivo = 'aberta há ' + duracao_(horas);
    if (motivo) atrasadas.push({ numero: String(o['Nº']), cliente: String(o['Cliente']), tecnico: String(o['Técnico'] || ''), prioridade: String(o['Prioridade'] || ''), motivo: motivo, horas: horas });
  });
  atrasadas.sort(function (a, b) { return b.horas - a.horas; });
  function media(de, ate) {
    var soma = 0, n = 0;
    os.forEach(function (o) {
      if (o['Status'] !== 'Concluída') return;
      var c = ehData_(o['Concluída em']) ? o['Concluída em'] : dataDe_(o['Concluída em']);
      var a = ehData_(o['Data de abertura']) ? o['Data de abertura'] : dataDe_(o['Data de abertura']);
      if (c < de || c >= ate || a.getTime() <= 0 || c < a) return;
      soma += (c - a) / 3600000; n++;
    });
    return { horas: n ? soma / n : 0, os: n };
  }
  var mMes = media(ini, fim), mAnt = media(iniAnt, ini);
  var combustivel = 0, abastecimentos = 0;
  lerAba_('Uso dos carros', true).forEach(function (u) {
    var d = dataDe_(u['Data']);
    if (u['Tipo'] === 'Abastecimento' && d >= ini && d < fim) { combustivel += num_(u['Valor (R$)']); abastecimentos++; }
  });
  var custo = {}; lerAba_('Estoque').forEach(function (e) { custo[String(e['Código'])] = num_(e['Custo unitário (R$)']); });
  var usado = 0, perdido = 0, semCusto = 0;
  movimentos_().forEach(function (x) {
    var d = dataDe_(x['Data']);
    if (d < ini || d >= fim || /^Estorno/.test(String(x['Observação']))) return;
    if (x['Tipo'] !== 'Uso no cliente' && x['Tipo'] !== 'Perda') return;
    var c = custo[String(x['Código do produto'])];
    if (!c) { semCusto++; return; }
    var v = num_(x['Quantidade']) * c;
    if (x['Tipo'] === 'Uso no cliente') usado += v; else perdido += v;
  });
  return {
    mes: fmtData_(agora, 'MM/yyyy'), agora: fmtData_(agora, 'dd/MM/yyyy HH:mm'),
    abertos: abertas.length, doCliente: doCliente, semTecnico: semTecnico,
    atrasados: atrasadas.length, listaAtrasados: atrasadas.slice(0, 10).map(function (a) { delete a.horas; return a; }),
    tempoMedio: mMes.horas, tempoMedioTexto: mMes.os ? duracao_(mMes.horas) : '', osConcluidas: mMes.os,
    tempoAnterior: mAnt.horas, tempoAnteriorTexto: mAnt.os ? duracao_(mAnt.horas) : '',
    gasto: combustivel + usado + perdido, combustivel: combustivel, abastecimentos: abastecimentos, material: usado, perdas: perdido, semCusto: semCusto,
    prazo: 'Urgente: 24 horas. Demais: 48 horas. Com data agendada: o dia agendado.'
  };
}

function duracao_(h) {
  if (h < 1) return Math.max(1, Math.round(h * 60)) + ' min';
  if (h < 24) return Math.round(h) + ' h';
  var d = Math.floor(h / 24), r = Math.round(h - d * 24);
  if (r === 24) { d++; r = 0; }
  return d + (d === 1 ? ' dia' : ' dias') + (r ? ' e ' + r + ' h' : '');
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
  exigir_(token, 'testarAviso');
  var e = avisarDono_('Teste do SILVERIOTECH', 'Se você recebeu esta mensagem, os avisos do assistente estão funcionando.');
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
  exigir_(token, 'perguntarCopiloto');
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
  exigir_(token, 'escreverMensagem');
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
      (cfg_('pix_chave') ? textoPixCliente_(abertas) : '\n\nUm atendente vai te enviar o PIX.')
      : primeiro + ', você não tem nenhuma fatura em aberto. ';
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
    avisarDono_('Cliente pediu atendente', c['Nome'] + ' (' + tel + '): ' + texto);
  } else {
    resp = 'Olá, ' + primeiro + '! Como posso ajudar?\n1 - Segunda via / PIX\n2 - Estou sem internet\n3 - Falar com atendente';
  }
  garantirAba_('Atendimentos').appendRow([agora_(), tel, c ? c['Nome'] : '', String(texto).slice(0, 500), resp, 'Assistente']);
  return resp;
}


function simularAtendimento(token, telefone, texto) {
  exigir_(token, 'simularAtendimento');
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
  ['Controle por serial', 'Código de barras', 'Ativo'].forEach(function (h) { if (cabE.indexOf(h) < 0) { est.getRange(1, cabE.length + 1).setValue(h); cabE.push(h); } });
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
function textoSeguro_(s) {
  s = String(s === null || s === undefined ? '' : s).trim();
  return s ? "'" + s : '';
}

function temMovimentos_(codigo) {
  var c = String(codigo === null || codigo === undefined ? '' : codigo).trim().toUpperCase();
  return movimentos_().some(function (m) { return String(m['Código do produto']).trim().toUpperCase() === c; });
}


/* ---------- PIN do técnico ---------- */


function chavePin_(nome) { return 'pin_' + hash_(String(nome).trim().toLowerCase()).slice(0, 32); }


function salvarTecnico(token, linha, t, pin) {
  exigir_(token, 'salvarTecnico');
  if (!t || !t['Nome']) throw new Error('Informe o nome do técnico.');
  return comTrava_(function () {
    garantirColunasMov_();
    var nomeNovo = String(t['Nome']).trim();
    var lista = lerAba_('Técnicos');
    var existe = lista.filter(function (x) { return String(x['Nome']).toLowerCase() === nomeNovo.toLowerCase(); })[0];
    if (existe && (!linha || existe._linha !== +linha)) throw new Error('Já existe um técnico com esse nome.');
    var antigo = linha ? lista.filter(function (x) { return x._linha === +linha; })[0] : null;
    var nomeAntigo = antigo ? String(antigo['Nome']).trim() : '';
    if (antigo && nomeAntigo !== nomeNovo) {
      if (movimentos_().some(function (m) { return String(m['Técnico']) === nomeAntigo; }))
        throw new Error(nomeAntigo + ' já tem movimentos no estoque, então o nome não pode mudar. Se precisar, desative e cadastre de novo.');
      if (!pin && prop(chavePin_(nomeAntigo))) setProp_(chavePin_(nomeNovo), prop(chavePin_(nomeAntigo)));   // leva o PIN junto
      props_().deleteProperty(chavePin_(nomeAntigo));
    }
    if (pin === 'LIMPAR') props_().deleteProperty(chavePin_(nomeNovo));   // o técnico cria outro no app dele
    var l = gravarObjeto_('Técnicos', linha ? +linha : null, {
      'Nome': nomeNovo, 'WhatsApp': textoSeguro_(t['WhatsApp']), 'CPF': textoSeguro_(t['CPF']),
      'Ativo': t['Ativo'] === 'Não' ? 'Não' : 'Sim', 'Limite em mãos (R$)': num_(t['Limite em mãos (R$)']), 'Observações': t['Observações'] || ''
    });
    registrar_(linha ? 'Alterou técnico' : 'Cadastrou técnico', nomeNovo + (pin === 'LIMPAR' ? ' (PIN apagado)' : ''));
    return l;
  });
}


function conferirPin_(nome, pin) {
  var c = CacheService.getScriptCache(), k = 'errpin_' + chavePin_(nome);
  var erros = +(c.get(k) || 0);
  if (erros >= 5) throw new Error('PIN do técnico bloqueado por 15 minutos (muitas tentativas erradas).');
  var g = prop(chavePin_(nome));
  if (!g) throw new Error('O técnico ' + nome + ' ainda não tem PIN. Ele cria no app do técnico, no botão "Meu PIN".');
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
  var n = +(prop('mov_protocolo') || 0) + 1;
  o['Data'] = agora;
  o['Protocolo'] = 'MOV-' + ('00000' + n).slice(-6);
  o['Quantidade'] = num_(o['Quantidade']);
  ['Cliente', 'Serial / MAC', 'Responsável', 'Fornecedor / nota fiscal', 'Observação', 'Técnico', 'Nº OS', 'Registrado por', 'Confirmação', 'Foto', 'Localização']
    .forEach(function (k) { o[k] = String(o[k] === null || o[k] === undefined ? '' : o[k]).trim(); });
  o['Assinatura'] = hash_((prop('mov_ultima_assinatura') || 'inicio') + '|' + canonico_(o));
  var ult = sh.getLastRow() + 1;
  var col = sh.getRange(1, 1, Math.max(ult - 1, 1), 1).getValues();
  for (var r = col.length - 1; r >= 1 && (col[r][0] === '' || col[r][0] === null); r--) ult = r + 1;
  var linha = cab.map(function (h, i) {
    if (formulas[i] || !(h in o)) return null;
    var v = o[h];
    return (typeof v === 'string' && h !== 'Tipo') ? textoSeguro_(v) : v;
  });
  var i = 0;
  while (i < linha.length) {
    if (formulas[i]) { i++; continue; }
    var j = i; while (j < linha.length && !formulas[j]) j++;
    sh.getRange(ult, i + 1, 1, j - i).setValues([linha.slice(i, j).map(function (v) { return v === null ? '' : v; })]);
    i = j;
  }
  SpreadsheetApp.flush();
  setProp_('mov_protocolo', n);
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
  var s = exigir_(token, 'movimentarEstoque');
  if (mov && mov.acao === 'devolucao' && s.f !== 'Gestor' && s.f !== 'Estoque')
    throw new Error('A devolução é conferida no almoxarifado: quem confere (Estoque ou Gestor) registra com o próprio login.');
  return comTrava_(function () { return movimentar_(mov || {}, quemSou_()); });
}


/** Técnico logado com o próprio PIN (app do celular): baixa de instalação ou aviso de perda, só do material dele. */
function registrarUsoTecnico(ttoken, mov) {
  var nome = exigirTecnico_(ttoken);
  mov = mov || {};
  if (mov.acao !== 'perda') mov.acao = 'uso';
  if (mov.acao === 'perda' && !mov.foto) throw new Error('Para avisar perda ou defeito, tire uma foto (do aparelho, do local ou do boletim de ocorrência).');
  if (mov.acao === 'perda' && String(mov.obs || '').trim().length < 10) throw new Error('Explique o que aconteceu (pelo menos 10 letras).');
  mov.tecnico = nome;
  return comTrava_(function () {
    if (mov.acao === 'perda' && mov.foto) { mov.obs = String(mov.obs || '').trim() + ' [foto: ' + salvarFoto_(mov.foto, 'perda-' + Utilities.formatDate(agora_(), FUSO, 'yyyyMMdd-HHmmss')) + ']'; mov.foto = ''; }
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
    avisarDono_('Pedido de material — ' + nome, q + ' x ' + p['Produto'] + (motivo ? '\nPara: ' + motivo : ''));
    return 'Pedido enviado ao estoque. Quando for buscar, leve o celular: você confirma a retirada com o seu PIN.';
  });
}


/** App do técnico: pede vários materiais de uma vez (marcados na lista). */
function pedirMateriais(ttoken, itens, motivo) {
  var nome = exigirTecnico_(ttoken);
  itens = (itens || []).filter(function (x) { return x && x.codigo; }).slice(0, 60);
  if (!itens.length) throw new Error('Marque pelo menos um material.');
  var lista = itens.map(function (x) {
    var p = produto_(x.codigo), q = num_(x.quantidade);
    if (!(q > 0)) throw new Error('Confira a quantidade de ' + p['Produto'] + '.');
    if (String(p['Ativo']) === 'Não') throw new Error(p['Produto'] + ' está desativado no estoque.');
    return { p: p, q: q };
  });
  return comTrava_(function () {
    var sh = garantirAba_('Pedidos de material');
    lista.forEach(function (x) { sh.appendRow([agora_(), nome, String(x.p['Código']), x.p['Produto'], x.q, String(motivo || ''), 'Pendente', '', '']); });
    var txt = lista.map(function (x) { return x.q + ' ' + (x.p['Unidade'] || '') + ' de ' + x.p['Produto']; }).join('; ');
    registrar_('Pedido de material', nome + ': ' + txt);
    try { avisarDono_('Pedido de material — ' + nome, txt + (motivo ? String.fromCharCode(10) + 'Para: ' + motivo : '')); } catch (e) {}
    return lista.length + ' material(is) pedido(s) ao estoque. Quando for buscar, leve o celular: você confirma a retirada com o seu PIN.';
  });
}


function recusarPedido(token, linha, motivo) {
  exigir_(token, 'recusarPedido');
  return comTrava_(function () {
    var p = lerAba_('Pedidos de material').filter(function (x) { return x._linha === +linha; })[0];
    if (!p) throw new Error('Pedido não encontrado.');
    if (p['Situação'] !== 'Pendente') throw new Error('Este pedido já foi ' + String(p['Situação']).toLowerCase() + '.');
    gravarObjeto_('Pedidos de material', +linha, { 'Situação': 'Recusado', 'Resposta': motivo || '' });
    registrar_('Recusou pedido de material', p['Técnico'] + ': ' + p['Quantidade'] + ' x ' + p['Produto'] + (motivo ? ' (' + motivo + ')' : ''));
    return 'Pedido recusado.';
  });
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
  var confirm = porTecnico ? 'Login do técnico (PIN)' : confirmacaoEscritorio_();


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
    avisarDono_('Ajuste de estoque ' + prot, qtd + ' x ' + p['Produto'] + '\nMotivo: ' + obs);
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
      var pr = grava(defeito ? 'Perda' : 'Devolução', { 'Técnico': tec, 'Confirmação': (exigePin ? 'PIN do técnico' : confirm) + (SESSAO_ ? ' | Conferido por ' + SESSAO_.n + ' (' + SESSAO_.f + ')' : ''), 'Observação': defeito ? 'Devolvido com defeito: ' + obs : obs }, u);
      if (seriado) atualizarSerial_(u.serial, { 'Situação': defeito ? 'Defeito' : 'Almoxarifado', 'Técnico': '', 'Último protocolo': pr });
    });
    if (defeito) avisarDono_('Material com defeito ' + protocolos[0], tec + ' devolveu ' + qtd + ' x ' + p['Produto'] + ' com defeito.\n' + obs);
    registrar_(defeito ? 'Devolução com defeito' : 'Devolução do técnico', tec + ': ' + qtd + ' x ' + p['Produto']);
    var resta = '';
    try {
      var ainda = (materialComTecnicos_()[tec] || { itens: {} }).itens, ks = Object.keys(ainda);
      resta = ks.length ? ' Ainda fica com ' + tec + ': ' + ks.map(function (k) { return ainda[k].qtd + ' ' + ainda[k].produto; }).join(', ') + '.' : ' ' + tec + ' não tem mais material com ele.';
    } catch (e) {}
    return (defeito ? 'Devolução com defeito' : 'Devolução') + ' registrada: ' + protocolos.join(', ') + '. Conferido por ' + (SESSAO_ ? SESSAO_.n : 'escritório') + '.' + resta;
  }


  if (acao === 'perda') {
    if (obs.length < 10) throw new Error('Explique o que aconteceu (pelo menos 10 letras).');
    unidades.forEach(function (u) {
      var pr = grava('Perda', { 'Técnico': tec, 'Confirmação': confirm }, u);
      if (seriado) atualizarSerial_(u.serial, { 'Situação': 'Perdido', 'Último protocolo': pr });
    });
    avisarDono_('Perda de material ' + protocolos[0], tec + ': ' + qtd + ' x ' + p['Produto'] + ' (R$ ' + (qtd * num_(p['Custo unitário (R$)'])).toFixed(2) + ')\n' + obs);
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
  exigir_(token, 'estornarMovimento');
  protocolo = String(protocolo || '').trim().toUpperCase();
  motivo = String(motivo || '').trim();
  if (motivo.length < 10) throw new Error('O estorno exige o motivo (pelo menos 10 letras).');
  return comTrava_(function () {
    if (prop('estorno_' + protocolo)) throw new Error(protocolo + ' já foi estornado (' + prop('estorno_' + protocolo) + ').');
    var m = movimentos_().filter(function (x) { return x['Protocolo'] === protocolo; })[0];
    if (!m) throw new Error('Protocolo não encontrado.');
    if (/^Estorno/.test(String(m['Observação'])) || /^Estorno/.test(m['Tipo'])) throw new Error('Não se estorna um estorno. Faça um novo movimento.');
    var tipo = ESTORNO_DE[m['Tipo']];
    if (!tipo) throw new Error('Este movimento não pode ser estornado.');
    var cod = String(m['Código do produto']);
    var p = produto_(cod);
    var q = num_(m['Quantidade']);
    if (m['Tipo'] === 'Entrada' || m['Tipo'] === 'Ajuste') q = -q;
    if (m['Tipo'] === 'Perda' && !m['Técnico']) { tipo = 'Ajuste'; q = Math.abs(q); }
    var saldo = saldoAlmox_(cod);
    var tec = String(m['Técnico'] || '');

    // o almoxarifado não pode ficar negativo
    var tiraDoAlmox = tipo === 'Saída' ? q : (tipo === 'Ajuste' && q < 0 ? -q : 0);
    if (tiraDoAlmox && saldo - tiraDoAlmox < 0) throw new Error('Não dá: o almoxarifado tem ' + saldo + ' e o estorno tiraria ' + tiraDoAlmox + '. Esse material já saiu.');
    // o técnico precisa ainda ter o que está sendo devolvido
    if (m['Tipo'] === 'Saída' && tec) {
      var tem = ((materialComTecnicos_()[tec] || { itens: {} }).itens[cod] || { qtd: 0 }).qtd;
      if (tem < q) throw new Error(tec + ' só tem ' + tem + ' de ' + p['Produto'] + ' com ele. O material já foi usado: estorne primeiro a baixa no cliente ou a perda.');
    }

    // seriais (só para produto controlado por serial)
    // (ajuste para SOMAR não mexe em serial: os seriais novos se cadastram depois)
    var seriais = ehSeriado_(p) && !(m['Tipo'] === 'Ajuste' && num_(m['Quantidade']) > 0) ? listaSeriais_(m['Serial / MAC']) : [];
    var infos = seriais.map(function (s) {
      var info = serialInfo_(s);
      if (!info) throw new Error('O serial ' + s + ' não está na aba Seriais.');
      var esperado = { 'Entrada': 'Almoxarifado', 'Saída': 'Com técnico', 'Devolução': 'Almoxarifado', 'Uso no cliente': 'Instalado', 'Comodato': 'Instalado',
        'Ajuste': 'Baixado em ajuste' }[m['Tipo']];
      if (esperado && info['Situação'] !== esperado) throw new Error('O serial ' + s + ' já mudou de lugar depois desse movimento (agora: ' + info['Situação'] + '). Estorne primeiro os movimentos mais novos.');
      if (m['Tipo'] === 'Saída' && String(info['Técnico']) !== tec) throw new Error('O serial ' + s + ' não está mais com ' + tec + '.');
      return info;
    });

    var pr = gravarMovimento_({ 'Tipo': tipo, 'Código do produto': cod, 'Quantidade': q, 'Serial / MAC': m['Serial / MAC'], 'Técnico': tec,
      'Cliente': m['Cliente'], 'Nº OS': m['Nº OS'], 'Observação': 'Estorno de ' + protocolo + ': ' + motivo, 'Registrado por': quemSou_(), 'Confirmação': confirmacaoEscritorio_() });
    setProp_('estorno_' + protocolo, pr);

    var volta = {
      'Entrada': { 'Situação': 'Estornado' },
      'Saída': { 'Situação': 'Almoxarifado', 'Técnico': '' },
      'Devolução': { 'Situação': 'Com técnico', 'Técnico': tec },
      'Uso no cliente': { 'Situação': 'Com técnico', 'Cliente': '', 'Nº OS': '' },
      'Perda': tec ? { 'Situação': 'Com técnico', 'Técnico': tec } : { 'Situação': 'Almoxarifado' },
      'Comodato': { 'Situação': 'Almoxarifado', 'Cliente': '', 'Nº OS': '' },
      'Ajuste': { 'Situação': 'Almoxarifado', 'Técnico': '' }
    }[m['Tipo']] || {};
    infos.forEach(function (info, i) {
      var d = {}; Object.keys(volta).forEach(function (k) { d[k] = volta[k]; });
      d['Último protocolo'] = pr;
      atualizarSerial_(seriais[i], d);
    });

    avisarDono_('Estorno ' + pr, 'Estornado ' + protocolo + ' (' + m['Tipo'] + ' de ' + m['Quantidade'] + ' x ' + p['Produto'] + ').\nMotivo: ' + motivo);
    registrar_('Estorno', protocolo + ' → ' + pr);
    return 'Estorno registrado: ' + pr + '. O dono foi avisado.';
  });
}


/* ---------- Conferência do técnico ---------- */


function conferirTecnico(token, tecnico, contagem, seriaisVistos, confirmar) {
  exigir_(token, 'conferirTecnico');
  contagem = contagem || {};
  function calcular() {
    var tec = tecnico_(tecnico)['Nome'];
    var mt = materialComTecnicos_()[tec] || { itens: {}, seriais: [] };
    var vistos = (seriaisVistos || []).map(function (s) { return String(s).trim().toUpperCase(); });
    var res = [], semContagem = [];
    var codigos = {}; Object.keys(mt.itens).forEach(function (c) { codigos[c] = 1; }); Object.keys(contagem).forEach(function (c) { codigos[c] = 1; });
    Object.keys(codigos).forEach(function (cod) {
      var p = produto_(cod), sist = (mt.itens[cod] || { qtd: 0 }).qtd, faltando = [], cont;
      if (ehSeriado_(p)) {
        faltando = mt.seriais.filter(function (s) { var i = serialInfo_(s); return i && String(i['Código do produto']) === cod && vistos.indexOf(String(s).toUpperCase()) < 0; });
        cont = sist - faltando.length;
      } else {
        var v = contagem[cod];
        if (v === undefined || v === null || String(v).trim() === '') { semContagem.push(p['Produto']); return; }
        cont = num_(v);
      }
      res.push({ codigo: cod, produto: p['Produto'], sistema: sist, contado: cont, diferenca: cont - sist, faltando: faltando, seriado: ehSeriado_(p) });
    });
    if (semContagem.length) throw new Error('Preencha a contagem de: ' + semContagem.join(', ') + ' (se não tem nenhum, digite 0).');
    return { tec: tec, res: res };
  }
  if (!confirmar) { var prev = calcular(); return { tecnico: prev.tec, itens: prev.res }; }
  return comTrava_(function () {
    var c = calcular(), tec = c.tec, res = c.res, protos = [];
    res.forEach(function (r) {
      var prots = [];
      if (r.diferenca < 0) {
        var u = r.seriado ? r.faltando.map(function (s) { return { serial: s, q: 1 }; }) : [{ serial: '', q: -r.diferenca }];
        u.forEach(function (x) {
          var pr = gravarMovimento_({ 'Tipo': 'Perda', 'Código do produto': r.codigo, 'Quantidade': x.q, 'Serial / MAC': x.serial, 'Técnico': tec, 'Observação': 'Divergência na conferência: faltou com o técnico',
            'Registrado por': 'Conferência', 'Confirmação': confirmacaoEscritorio_() });
          if (x.serial) atualizarSerial_(x.serial, { 'Situação': 'Perdido', 'Último protocolo': pr });
          prots.push(pr);
        });
      }
      garantirAba_('Conferências').appendRow([agora_(), tec, textoSeguro_(r.codigo), r.produto, r.sistema, r.contado, r.diferenca, r.faltando.join(', '),
        r.diferenca === 0 ? 'OK' : r.diferenca < 0 ? 'Faltou' : 'Sobrou', prots.join(', ')]);
      protos = protos.concat(prots);
    });
    var falt = res.filter(function (r) { return r.diferenca < 0; });
    avisarDono_((falt.length ? 'Conferência com falta — ' : 'Conferência OK — ') + tec,
      res.map(function (r) { return r.produto + ': sistema ' + r.sistema + ', contado ' + r.contado + (r.faltando.length ? ' (faltam seriais ' + r.faltando.join(', ') + ')' : ''); }).join('\n'));
    registrar_('Conferência do técnico', tec + (falt.length ? ' — com falta' : ' — OK'));
    return { tecnico: tec, itens: res, protocolos: protos };
  });
}


/* ---------- Integridade ---------- */


function verificarIntegridade(token) { exigir_(token, 'verificarIntegridade'); return verificarIntegridade_(); }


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
  if (!r.ok && prop('integridade_avisado') !== problema) { avisarDono_('ALERTA: estoque alterado na planilha', problema); setProp_('integridade_avisado', problema); }
  return r;
}


function historicoSerial(token, serial) {
  exigir_(token, 'historicoSerial');
  serial = String(serial || '').trim().toUpperCase();
  return { info: serialInfo_(serial), movimentos: paraTela_(movimentos_()).filter(function (m) { return listaSeriais_(m['Serial / MAC']).indexOf(serial) >= 0; }) };
}


/* ---------- Área do técnico ---------- */


function meuMaterialBase_(tk) {
  var nome = exigirTecnico_(tk);
  var mt = materialComTecnicos_()[nome] || { itens: {}, valor: 0, seriais: [] };
  var seriais = lerAba_('Seriais').filter(function (s) { return s['Situação'] === 'Com técnico' && s['Técnico'] === nome; })
    .map(function (s) { return { serial: String(s['Serial / MAC']), codigo: String(s['Código do produto']), produto: s['Produto'] }; });
  var os = lerAba_('Ordens de serviço').filter(function (o) { return o['Técnico'] === nome && o['Status'] !== 'Concluída' && o['Status'] !== 'Cancelada'; })
    .map(function (o) { return { numero: String(o['Nº']), cliente: o['Cliente'], tipo: o['Tipo'], descricao: o['Descrição do problema'], bairro: o['Bairro'] }; });
  var feitos = movimentos_().filter(function (m) { return m['Técnico'] === nome; }).slice(-30).reverse()
    .map(function (m) { return { data: ehData_(m['Data']) ? fmtData_(m['Data']) : m['Data'], tipo: m['Tipo'], produto: m['Produto'], qtd: m['Quantidade'], serial: m['Serial / MAC'], cliente: m['Cliente'], protocolo: m['Protocolo'] }; });
  var pedidos = lerAba_('Pedidos de material').filter(function (x) { return x['Técnico'] === nome; }).slice(-15).reverse();
  var produtos = lerAba_('Estoque').filter(function (e) { return e['Código'] && String(e['Ativo']) !== 'Não'; }).map(function (e) { return { codigo: String(e['Código']), produto: e['Produto'], unidade: e['Unidade'], categoria: e['Categoria'], barras: String(e['Código de barras'] || ''), seriado: ehSeriado_(e) }; });
  var clientes = lerAba_('Clientes').filter(function (c) { return c['Status'] !== 'Cancelado'; }).map(function (c) { return c['Nome']; });
  return { nome: nome, pedidos: pedidos, produtos: produtos, clientes: clientes, itens: mt.itens, valor: mt.valor, seriais: seriais, os: os, ultimos: feitos, exigeFoto: cfgEst_('estoque_exige_foto', 'sim') === 'sim', exigeGps: cfgEst_('estoque_exige_gps', 'nao') === 'sim' };
}


/* ---------- Relatório do mês por técnico ---------- */


function relatorioEstoque(token, mes) {
  exigir_(token, 'relatorioEstoque');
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


/* ============================== v2.3: acesso por pessoa, OS do técnico, cobrança e chamados ============================== */

/* ============================== v2.3: acesso por pessoa e por função ============================== */
/*
  Cada pessoa cria o próprio cadastro e a própria senha (ninguém vê nem cria a senha de outra pessoa).
  O gestor aprova e escolhe a função. Senhas ficam só nas propriedades do script, nunca na planilha.
  Funções: Gestor (tudo), Administrativo (planilhas e clientes), Atendente (clientes, planos, estoque, OS),
           Estoque (estoque e OS), Técnico (app do técnico: só o material e as OS dele).
*/

var FUNCOES = ['Gestor', 'Administrativo', 'Atendente', 'Estoque', 'Técnico'];
var SIGLA = { 'Gestor': 'G', 'Administrativo': 'A', 'Atendente': 'T', 'Estoque': 'E' };
var TELAS = {
  'Gestor': ['painel', 'rede', 'incidentes', 'assistente', 'clientes', 'faturas', 'os', 'estoque', 'carros', 'comunicacao', 'copiloto', 'usuarios', 'historico', 'ixc', 'config'],
  'Administrativo': ['painel', 'rede', 'incidentes', 'clientes', 'os', 'estoque', 'comunicacao'],
  'Atendente': ['painel', 'rede', 'incidentes', 'assistente', 'clientes', 'os', 'estoque', 'comunicacao'],
  'Estoque': ['painel', 'os', 'estoque']
};
// Quem pode chamar cada função (G gestor, A administrativo, T atendente, E estoque). Função fora da lista: só o gestor.
var PERM = {
  carregarTudo: 'GATE', salvarLinha: 'GATE', apagarLinha: 'GATE', trocarSenha: 'GATE', historicoSerial: 'GATE',
  mensagensOS: 'GATE', enviarMensagemOS: 'GATE', verificarIntegridade: 'GTE',
  concluirOS: 'GAT', lerRBAgora: 'GAT', leiturasDaRB: 'GAT', pingPelaRB: 'GAT', resolverIncidente: 'GAT',
  escreverMensagem: 'GAT', linksChamado: 'GAT', reservarEtiquetas: 'GAT', ligarEtiqueta: 'GAT', consultaEtiqueta: 'GAT', simularAtendimento: 'GT',
  movimentarEstoque: 'GTE', recusarPedido: 'GTE',
  registrarCompra: 'GAE', conferirCompra: 'GE',
  salvarTecnico: 'GE', estornarMovimento: 'GE', conferirTecnico: 'GE', relatorioEstoque: 'GE'
};
// Quem pode salvar (s) e apagar (a) em cada aba.
var ABA_PERM = {
  'Clientes': { s: 'GAT', a: 'GA' }, 'Faturas': { s: 'G', a: 'G' }, 'Despesas': { s: 'G', a: 'G' },
  'Ordens de serviço': { s: 'GAT', a: 'GA' }, 'Estoque': { s: 'GE', a: 'GE' },
  'Equipamentos': { s: 'GA', a: 'GA' }, 'Planos': { s: 'GA', a: 'GA' }, 'RBs': { s: 'G', a: 'G' }, 'Incidentes': { s: 'GAT', a: 'G' }
};
var SESSAO_ = null;
var PLANILHA_ABERTA_ = null;
var LOGO_PADRAO = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAASwAAABVCAMAAADE+Sn6AAAKMWlDQ1BJQ0MgUHJvZmlsZQAAeJydlndUU9kWh8+9N71QkhCKlNBraFICSA29SJEuKjEJEErAkAAiNkRUcERRkaYIMijggKNDkbEiioUBUbHrBBlE1HFwFBuWSWStGd+8ee/Nm98f935rn73P3Wfvfda6AJD8gwXCTFgJgAyhWBTh58WIjYtnYAcBDPAAA2wA4HCzs0IW+EYCmQJ82IxsmRP4F726DiD5+yrTP4zBAP+flLlZIjEAUJiM5/L42VwZF8k4PVecJbdPyZi2NE3OMErOIlmCMlaTc/IsW3z2mWUPOfMyhDwZy3PO4mXw5Nwn4405Er6MkWAZF+cI+LkyviZjg3RJhkDGb+SxGXxONgAoktwu5nNTZGwtY5IoMoIt43kA4EjJX/DSL1jMzxPLD8XOzFouEiSniBkmXFOGjZMTi+HPz03ni8XMMA43jSPiMdiZGVkc4XIAZs/8WRR5bRmyIjvYODk4MG0tbb4o1H9d/JuS93aWXoR/7hlEH/jD9ld+mQ0AsKZltdn6h21pFQBd6wFQu/2HzWAvAIqyvnUOfXEeunxeUsTiLGcrq9zcXEsBn2spL+jv+p8Of0NffM9Svt3v5WF485M4knQxQ143bmZ6pkTEyM7icPkM5p+H+B8H/nUeFhH8JL6IL5RFRMumTCBMlrVbyBOIBZlChkD4n5r4D8P+pNm5lona+BHQllgCpSEaQH4eACgqESAJe2Qr0O99C8ZHA/nNi9GZmJ37z4L+fVe4TP7IFiR/jmNHRDK4ElHO7Jr8WgI0IABFQAPqQBvoAxPABLbAEbgAD+ADAkEoiARxYDHgghSQAUQgFxSAtaAYlIKtYCeoBnWgETSDNnAYdIFj4DQ4By6By2AE3AFSMA6egCnwCsxAEISFyBAVUod0IEPIHLKFWJAb5AMFQxFQHJQIJUNCSAIVQOugUqgcqobqoWboW+godBq6AA1Dt6BRaBL6FXoHIzAJpsFasBFsBbNgTzgIjoQXwcnwMjgfLoK3wJVwA3wQ7oRPw5fgEVgKP4GnEYAQETqiizARFsJGQpF4JAkRIauQEqQCaUDakB6kH7mKSJGnyFsUBkVFMVBMlAvKHxWF4qKWoVahNqOqUQdQnag+1FXUKGoK9RFNRmuizdHO6AB0LDoZnYsuRlegm9Ad6LPoEfQ4+hUGg6FjjDGOGH9MHCYVswKzGbMb0445hRnGjGGmsVisOtYc64oNxXKwYmwxtgp7EHsSewU7jn2DI+J0cLY4X1w8TogrxFXgWnAncFdwE7gZvBLeEO+MD8Xz8MvxZfhGfA9+CD+OnyEoE4wJroRIQiphLaGS0EY4S7hLeEEkEvWITsRwooC4hlhJPEQ8TxwlviVRSGYkNimBJCFtIe0nnSLdIr0gk8lGZA9yPFlM3kJuJp8h3ye/UaAqWCoEKPAUVivUKHQqXFF4pohXNFT0VFysmK9YoXhEcUjxqRJeyUiJrcRRWqVUo3RU6YbStDJV2UY5VDlDebNyi/IF5UcULMWI4kPhUYoo+yhnKGNUhKpPZVO51HXURupZ6jgNQzOmBdBSaaW0b2iDtCkVioqdSrRKnkqNynEVKR2hG9ED6On0Mvph+nX6O1UtVU9Vvuom1TbVK6qv1eaoeajx1UrU2tVG1N6pM9R91NPUt6l3qd/TQGmYaYRr5Grs0Tir8XQObY7LHO6ckjmH59zWhDXNNCM0V2ju0xzQnNbS1vLTytKq0jqj9VSbru2hnaq9Q/uE9qQOVcdNR6CzQ+ekzmOGCsOTkc6oZPQxpnQ1df11Jbr1uoO6M3rGelF6hXrtevf0Cfos/ST9Hfq9+lMGOgYhBgUGrQa3DfGGLMMUw12G/YavjYyNYow2GHUZPTJWMw4wzjduNb5rQjZxN1lm0mByzRRjyjJNM91tetkMNrM3SzGrMRsyh80dzAXmu82HLdAWThZCiwaLG0wS05OZw2xljlrSLYMtCy27LJ9ZGVjFW22z6rf6aG1vnW7daH3HhmITaFNo02Pzq62ZLde2xvbaXPJc37mr53bPfW5nbse322N3055qH2K/wb7X/oODo4PIoc1h0tHAMdGx1vEGi8YKY21mnXdCO3k5rXY65vTW2cFZ7HzY+RcXpkuaS4vLo3nG8/jzGueNueq5clzrXaVuDLdEt71uUnddd457g/sDD30PnkeTx4SnqWeq50HPZ17WXiKvDq/XbGf2SvYpb8Tbz7vEe9CH4hPlU+1z31fPN9m31XfKz95vhd8pf7R/kP82/xsBWgHcgOaAqUDHwJWBfUGkoAVB1UEPgs2CRcE9IXBIYMj2kLvzDecL53eFgtCA0O2h98KMw5aFfR+OCQ8Lrwl/GGETURDRv4C6YMmClgWvIr0iyyLvRJlESaJ6oxWjE6Kbo1/HeMeUx0hjrWJXxl6K04gTxHXHY+Oj45vipxf6LNy5cDzBPqE44foi40V5iy4s1licvvj4EsUlnCVHEtGJMYktie85oZwGzvTSgKW1S6e4bO4u7hOeB28Hb5Lvyi/nTyS5JpUnPUp2Td6ePJninlKR8lTAFlQLnqf6p9alvk4LTduf9ik9Jr09A5eRmHFUSBGmCfsytTPzMoezzLOKs6TLnJftXDYlChI1ZUPZi7K7xTTZz9SAxESyXjKa45ZTk/MmNzr3SJ5ynjBvYLnZ8k3LJ/J9879egVrBXdFboFuwtmB0pefK+lXQqqWrelfrry5aPb7Gb82BtYS1aWt/KLQuLC98uS5mXU+RVtGaorH1futbixWKRcU3NrhsqNuI2ijYOLhp7qaqTR9LeCUXS61LK0rfb+ZuvviVzVeVX33akrRlsMyhbM9WzFbh1uvb3LcdKFcuzy8f2x6yvXMHY0fJjpc7l+y8UGFXUbeLsEuyS1oZXNldZVC1tep9dUr1SI1XTXutZu2m2te7ebuv7PHY01anVVda926vYO/Ner/6zgajhop9mH05+x42Rjf2f836urlJo6m06cN+4X7pgYgDfc2Ozc0tmi1lrXCrpHXyYMLBy994f9Pdxmyrb6e3lx4ChySHHn+b+O31w0GHe4+wjrR9Z/hdbQe1o6QT6lzeOdWV0iXtjusePhp4tLfHpafje8vv9x/TPVZzXOV42QnCiaITn07mn5w+lXXq6enk02O9S3rvnIk9c60vvG/wbNDZ8+d8z53p9+w/ed71/LELzheOXmRd7LrkcKlzwH6g4wf7HzoGHQY7hxyHui87Xe4Znjd84or7ldNXva+euxZw7dLI/JHh61HXb95IuCG9ybv56Fb6ree3c27P3FlzF3235J7SvYr7mvcbfjT9sV3qID0+6j068GDBgztj3LEnP2X/9H686CH5YcWEzkTzI9tHxyZ9Jy8/Xvh4/EnWk5mnxT8r/1z7zOTZd794/DIwFTs1/lz0/NOvm1+ov9j/0u5l73TY9P1XGa9mXpe8UX9z4C3rbf+7mHcTM7nvse8rP5h+6PkY9PHup4xPn34D94Tz+6TMXDkAAABgUExURQAAAAGw8SA2cgaw/GXb9hS07wT7/hYrdyO37/T09lplmyg7dAAA/w9ldWppbjpPgwB//y5DekhbjDJGfBZgnhdopZ7i9ACxsTE5cZeetFey6CTM/StBejZSiXSMq6mwzyD9mksAAAAgdFJOUwD8+gkaoQUDYQUZlgEOB2ICnVlh+hUNA2wRHVzUkBsLsnP+DAAADHJJREFUeNrtnImSozgMhgU2BpsjkARydHf6/d9ybU7Z+EqmZ7eqN6qa3S5COD6k35JsAhBrTZ6zquoJg7cFrN7+JG8aQVbi0D2yJPsYoHo7l5+V6FIoPyCRVgC8aflYHVJp92SyjLM3Lae0T6wAkpXWW7ecrIRildJkteKt8s4g7BSrJttgJZS1bzAWE3BUrEqGWCXZ27VsVuU83TmWdK03LYvlk7rrjiWNX95s9ur+GB0LMgPWW+Od6l7SxLShfSdb9rRh51hvjXc71pDsjb5rRFvakMKHBdbbtaxpQwqJzaI0nhDGWPW/cKwxbUivzAor4dEaX5OeSGP1r+W2qLtN3mfX6gOuCbQglFKubfvN6p6WPHFYsERsh5lzlhWF4nb/7Y7lisIYja+gML90wD3q1Zi+sWkWKcCeKPLZGstGzWXHjaIxy5FqFRjtZPuj1suZRGShM6t7ur/f+BKxIsa3z+cmrtH6M+HK/i3HOqR+yYpyLUbQ189nWZHLctNyT0KXv6OY/I8vf4z7HA+Hw/hPbAf5Pqot47bNM27TNoGZM7n1AVI+uTyQwNWvmI9wXPaut1Md+ojHxvLvmVUJidtC6QNHtM7qaAdorOPuKcWjAKTpTe5YAZdfyFdY5XxJ20YJa9l2XINLfW2yTmy3ymSZ201u0KeY7CzNcu/lqOpyFhNW1TAdaznEdfDA8pSIbNYd1o+0RlTpyeZX6umeUm1DmXZ8umvzGxKK/jgkuV0Ezxvr9JNj750oW2DZM6f0+0l1l/dHfbCsgcilvk7/v3EmnRS+zsazC8FKz2pfzbMWRzI27HEixje0t4KlUOexsOpUOC7XkTYEYZkl4sJJ/iFF4Hi7qTCoyiWinV0zE1Yn1H3tYVk3gANWDfKUGJa4SgB9FKxmhNVEOdZxDdoTT+Jcq1k4weN46rruIG6GKtxcYmmBJbcIiIPFvznn30YYNk0jxuNgWCcphjIwd7D4jSt7DdaaNoyhk3lpKY3fON3EQZHpTkptZcp6HzZY7nNbYOVSt24RsL73mj951jioonNOsITCt4P1qY7wKfCzjIYl1rRhvEfihZXc57h7HA8TlNOYBvTyvySDe73A6kE8EYZKcDpNdOyw5F71qZame9aXEOL4haJwhHWA8T87WPVozSue1eQ3xEpecuFjBRQGmZZ0n5MsjS4FOZHBybKk38Lw5FFLGyyZ/6RXeE2zLO42w6pVeIsf1Cyk7qN9qdu26tXHx/0B3Zr+LKSahwxACskXwGWB5WNl9yy18Wh+zwZrdIu81gX+IR4C5V4LLKHC+7iDlatDiBdgobRhts8G6Eemy7rkdISyRA7YK4HM5UWr8voOyfm6LlXq3AOhGxao+3p9NJR2wrc7wWqUHn/+nGeZjjWlpvKyBsqUUXoXcC3xp4tL1ZXqXUlUkuwZLeWS401eeZ+PmcF3c3IKxwCsIe2Oc7lT6UlpNY0RJqzRFwxYU3FzEhqFGFgCpQ26lbOZm5fgm/N1oApVCetN5SArrDowonR6Bj/nSaI06iPeGRtu85Mtr+v5JKzxayx/oPJKlUu1qqyb0ePY5tWHrbSpEKy+E6G6sFqLwihbfWruIo+otBD8b43/tYaG3m2IINV/zzI1XZjUKl6MdaCJ6tXr+zt91fzHWInnXKqv8H2NSca5/J/M6FjV3UmqQd9TNo6Y6YshKEeO2ZjnM2z7Y9g/ol7TXZleCGnHORZyCYb47VmZmvxRqtUxm7pWDeSvRM8PNDX/+BDUnIG5MG80BxSrPGgytXgVO81p/rmkr97o4HQZBjFOoe2meQClUb51UZpLiyzLximWrFAfeBb+594oPE15Z1/pKgdwuC5u9eooyFru7r+2jlqear5EgNo+asHfY1L7tuMVTEmP3iUYfP7K42VqQ1XON3OObZftrcc8jI6idDpHWVpp3X5u7XcTf2mrJovnpMf6SAru7pzzWJlap5SOXVnAhKocXmVF9MfPzfBytNJ6DXdhbbORQItp2pXsvWrtqrjmksdybCdTt51MbajO5fFjdqvTy4mo7hVLYEDAN7RoNXAnKAwDsNRhvO5XwMWROfRm3mmRKYQqvc4rbNLXQ1D1JgrPpJHrdgmSk8rAvYoWAx6IQgL3QKi6aEl3LtdScJGpCuyoPtPrHdZprlNUE9bqWBX1BRiL0Hdm3u7CO0bfg7LmWosmvUPUp1MvHmCVKYQKSvGBpgQjW9ZWxTJp8Oo5fd/hXmFJpwVv7zLh4SEg48yVw29MakePALhElS49QVhbqvWLrAr7aL7AuhebZVb32+PO5ouRB89WQx+vVoDpe5l+ngm9K4Goar2nbUd1HQC71TQp/IprtYw+oRKFTdhsvjHs7w+pFz6/JmrZctC7Pri2L3QBJlRqCnBZOnlGwwHPfyQIzUyrIptlFn1v28Gm22QZahfbbj+7L9uYrnbqBcH+oj4AbTt9mlbVr6hotkeVaj3vWLuji6L2fNM+MG76jnBnhXMZBrF6Za2pHdnKG6a567Pr/ldUKXCbW43TqPmzgciQVyAppvZVXFokVRYKtHBGDvZggkC7kMj7dY3P8ahO2+LlXQL7vMbjvIBvf9ufJM7l18tnDOMmbtHitqyj4s4yC3N8RrTYiqrb6oKzpTB6Nn2QGSF63CicrLAutkjCHsORWhN9kNASrtUrL8Dwsk+mn41YR4QAKqnbw4jqs9ku18bqWdfCdU6GH2VmHasxFzbvgeucAu9R+Pykt25l4MTL41rcCtVtRCUjcHsOZ3t34jmNx82Gu5RU4mi/uPWdXTTcGu9LWN+xChTs4oYVNz2Sq6WIs9cMWYhVGpghNEdC7BU91m+baOn6znbNBlq1GAk32l02fdeFrPUoZLgNq6ro2zyP2OBxw8nKnAT1Dhq4+lXv9Ld+hW+1q28nXdGDEO9iOKdN37Xujzki6CFKYlDNfWYcgbZxcLNHtMbjfLCQeWCPcs7MIn4Wfcf+MiWaDufUsNjbqL4yLLx4VqL6WnSba2n22QOri1UtXP1mywX6ypV9JOn3A9sU084b7HkA88FiEJuUKu/4XlA1Zu3lndQQkbTwva+F8r5c8eh7i9PvfanNI/TdPeBdmNbTd4/yTb55lRmBAceKTh+CHTcS1PdAy/iOFNuWdRhhaGgc/oYnJ9VQaWNgFKy49MFa/doK/XXxuD46kfBchMbbmr9rvTL98eA8xh2FGio5uFkuKABLpg/sqSB0TLqw6eEv1AjXI6kO4MYFXWvVd12XEmhrdHmDc9JNQ/X4QomA7ZZCsA5h1wq3J8cLrCTTbG4FEE2yWn36zD3J5U0DtEdWyNNRVlVMzbfS4IskBioHqyCscImIq19PEE19kkK9EUu0uOBMXX8S5N0G0gDtoEm20dXedKaW90gUKvGVRizrDsHqQplpMAhHB1he/MkGvUmq7pex0LQNbrg68nf51PSjFFQtiKdF6A2lHSrP23N/6lokOOcyBtGWK+gddBWiEbjxIMYdAhSWA0v2XtU7VGnnfnbnP3ItbVK14ANfbUAiTsHFY6yYtUF/ix95kH0rxqXvY1kQmrHmpNpNQzy+zDsGlrxMK9BsKHa5+7IkjqBVGa7boDUl3D3mZ7tc0lPm1S0NTYPpglXlwC3Lbq2/5xBJi3snoNH1MUYYNpRLcbcU4c59wokcwlYj1V7LfWUeA+JlZWQNzTi7bFnP7R+xzj5eN0+zTKtzjEuvAENwDZNamULMRTds50VOfd91RHfnqkxW/MsRSyHxc/PikSmW+XZnrwURcbBqtVLE9JTBbENVTn2faX07XiG5g6FXDdw+XYuy3AtxMDALstIt8JrY2iasFt+CooXd48pUa53gOXna1uYJEtDJoFPKz2rLJQGxTF6S3U/Y5iA+PYv9gH+EeW3UFjs4p5RVV2qbPN895VZe9jazrt7WwDPpy/VzPP3OPCeYaukWGNq/tQ3P8rjaibLie79Gkrv9ansRhUUDW6Prh37LtFJoBkJU74Xcx9T/L6zcVTzHZ0CnE5FxmWnf7vtW4ZcESgWMfhTxxPy9sm1CnXg/nWYk+m2nahW4Vt9pd+fm8Svv/tN5L+hqauuOedTCd7Vaa3rX6eMjInN2r+t4bf1We5mXJfxlq+rxSV1a5wqj+plXdRQyuFHJzAPtN/8gYF/G01L7z2+IXeFwOBaFXrRNIvx7WeUwLfa7Xq9lyK7Xba9O/bteQb3n/pDaO7fAye/+yfg8h59VGPjdVtXrjyA9YTD9FlMlSwK2DkA1vO1t8A+wh6MrVuRu0gAAAABJRU5ErkJggg==';
var NOME_INICIAL = 'Internet a Jato';


function planilha_() {
  if (PLANILHA_ABERTA_) return PLANILHA_ABERTA_;
  if (PLANILHA_ID) return (PLANILHA_ABERTA_ = SpreadsheetApp.openById(PLANILHA_ID));
  var id = prop('planilha_id');
  if (id) return (PLANILHA_ABERTA_ = SpreadsheetApp.openById(id));
  var a = SpreadsheetApp.getActiveSpreadsheet();
  if (!a) throw new Error('Abra o Apps Script pela planilha (Extensões > Apps Script) e rode a função instalar uma vez.');
  setProp_('planilha_id', a.getId());
  return (PLANILHA_ABERTA_ = a);
}


function chaveEmail_(email) { return hash_(String(email || '').trim().toLowerCase()).slice(0, 32); }
function emailValido_(e) { return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(e || '').trim()); }
function usuarios_() { garantirAba_('Usuários'); return lerAba_('Usuários'); }
function usuarioPorEmail_(email) {
  var e = String(email || '').trim().toLowerCase();
  return usuarios_().filter(function (u) { return String(u['E-mail']).trim().toLowerCase() === e; })[0];
}
function temGestor_() { return usuarios_().some(function (u) { return u['Função'] === 'Gestor' && u['Situação'] === 'Ativo'; }); }
function senhaConfere_(email, senha) {
  var v = prop('pw_' + chaveEmail_(email));
  if (!v) return false;
  var p = v.split(':');
  return hash_(p[0] + String(senha || '')) === p[1];
}
function gravarSenha_(email, senha) {
  validarSenha_(senha);
  var sal = aleatorio_().slice(0, 16);
  setProp_('pw_' + chaveEmail_(email), sal + ':' + hash_(sal + senha));
}
function revogar_(email) { var k = 'rev_' + chaveEmail_(email); setProp_(k, String((+prop(k) || 0) + 1)); }
function quemSou_() { return SESSAO_ ? 'Escritório: ' + SESSAO_.n + ' (' + SESSAO_.f + ')' : 'Escritório'; }
function confirmacaoEscritorio_() { return SESSAO_ ? 'Login de ' + SESSAO_.n : 'Senha do escritório'; }
function escHtml_(s) { return String(s === null || s === undefined ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }


function situacaoAcesso() {
  var tem = false;
  try { tem = temGestor_(); } catch (e) {}
  return { temGestor: tem, legado: !!prop('senha_hash'), nome: nomeProvedor_(), logo: logoDataUrl_(), loginPin: cfg_('login_tecnico_pin') === 'sim' };
}


/** Primeiro acesso: cria o gestor. A prova é a senha antiga do escritório (quem vem da v2.2)
 *  ou o código de primeiro acesso que a função instalar mostra no editor (instalação nova). */
function criarPrimeiroGestor(nome, email, senha, prova) {
  var c = CacheService.getScriptCache(), erros = +(c.get('erros_prova') || 0);
  if (erros >= 6) throw new Error('Muitas tentativas erradas. Espere 15 minutos.');
  nome = String(nome || '').trim(); email = String(email || '').trim().toLowerCase();
  if (nome.length < 3) throw new Error('Escreva seu nome.');
  if (!emailValido_(email)) throw new Error('E-mail inválido.');
  validarSenha_(senha);
  comTrava_(function () {
    instalar_();
    if (temGestor_()) throw new Error('O gestor já foi cadastrado. Use "Entrar".');
    // Primeiro acesso sem senha antiga: só vale enquanto não existe nenhum gestor.
    gravarSenha_(email, senha);
    gravarObjeto_('Usuários', null, { 'Nome': textoSeguro_(nome), 'E-mail': textoSeguro_(email), 'Função': 'Gestor', 'Situação': 'Ativo', 'Pediu em': agora_(), 'Aprovado por': 'Primeiro acesso' });
    setProp_('codigo_primeiro_acesso', '');
    setProp_('senha_hash', ''); setProp_('senha_sal', '');
    QUEM_ = { n: nome, f: 'Gestor' };
    registrar_('Primeiro gestor cadastrado', nome);
  });
  return entrar(email, senha);
}


/** Rode pelo editor numa instalação nova: mostra o código de primeiro acesso no registro de execução. */
function primeiroAcesso() {
  instalar_();
  if (temGestor_()) { Logger.log('O gestor já existe. Entre pela tela do sistema.'); return 'O gestor já existe.'; }
  if (prop('senha_hash')) { Logger.log('No primeiro acesso, use a senha antiga do escritório como prova.'); return 'Use a senha antiga do escritório.'; }
  var cod = prop('codigo_primeiro_acesso') || aleatorio_().replace(/[^A-Za-z0-9]/g, '').slice(0, 8).toUpperCase();
  setProp_('codigo_primeiro_acesso', cod);
  Logger.log('Código de primeiro acesso: ' + cod);
  return 'Pronto. O código aparece no registro de execução, logo abaixo.';
}


function pedirCadastro(nome, email, whats, funcao, senha) {
  var c = CacheService.getScriptCache(), n = +(c.get('cadastros_hora') || 0);
  if (n >= 20) throw new Error('Muitos pedidos agora. Tente de novo mais tarde.');
  nome = String(nome || '').trim(); email = String(email || '').trim().toLowerCase();
  if (nome.length < 3) throw new Error('Escreva seu nome completo.');
  if (!emailValido_(email)) throw new Error('E-mail inválido.');
  if (FUNCOES.indexOf(funcao) < 0 || funcao === 'Gestor') throw new Error('Escolha a sua função.');
  validarSenha_(senha);
  comTrava_(function () {
    if (!temGestor_()) throw new Error('O gestor ainda não fez o primeiro acesso.');
    if (usuarioPorEmail_(email)) throw new Error('Este e-mail já tem cadastro. Use "Entrar" ou "Esqueci a senha".');
    gravarSenha_(email, senha);
    gravarObjeto_('Usuários', null, { 'Nome': textoSeguro_(nome), 'E-mail': textoSeguro_(email), 'Função': funcao, 'Situação': 'Aguardando aprovação', 'WhatsApp': textoSeguro_(whats), 'Pediu em': agora_() });
    QUEM_ = { n: nome, f: funcao + ' (pedido de cadastro)' };
    historico_('Pediu cadastro', 'Usuários', nome, 'Função pedida: ' + funcao);
  });
  c.put('cadastros_hora', String(n + 1), 3600);
  try { avisarDono_('Cadastro esperando aprovação', nome + ' (' + funcao + ') pediu acesso ao sistema. Aprove em Usuários.'); } catch (e) {}
  return 'Pedido enviado. Assim que o gestor aprovar, você entra com seu e-mail e sua senha.';
}


function entrar(email, senha) {
  if (senha === undefined) throw new Error('Atualize a página: agora cada pessoa entra com o próprio e-mail e senha.');
  var c = CacheService.getScriptCache(), k = chaveEmail_(email), erros = +(c.get('erros_' + k) || 0);
  if (erros >= 8) throw new Error('Muitas tentativas erradas. Espere 10 minutos ou use "Esqueci a senha".');
  var u = usuarioPorEmail_(email);
  if (!u || !senhaConfere_(email, senha)) {
    c.put('erros_' + k, String(erros + 1), 600);
    if (u) { QUEM_ = { n: String(u['Nome']), f: String(u['Função']) }; historico_('Senha errada ao entrar', 'Acesso', String(u['Nome']), 'Tentativa ' + (erros + 1) + ' de 8'); }
    throw new Error('E-mail ou senha incorretos.');
  }
  if (u['Situação'] === 'Aguardando aprovação') throw new Error('Seu cadastro ainda espera a aprovação do gestor.');
  if (u['Situação'] !== 'Ativo') throw new Error('Seu acesso está bloqueado. Fale com o gestor.');
  c.remove('erros_' + k);
  try { gravarObjeto_('Usuários', u._linha, { 'Último acesso': agora_() }); } catch (e) {}
  QUEM_ = { n: String(u['Nome']), f: String(u['Função']) };
  historico_('Entrou no sistema', 'Acesso', String(u['Nome']), '');
  var tk = aleatorio_(), rev = prop('rev_' + k) || '0', mail = String(u['E-mail']).trim().toLowerCase();
  if (u['Função'] === 'Técnico') {
    if (!u['Técnico vinculado']) throw new Error('Seu cadastro de técnico ainda não foi ligado. Fale com o gestor.');
    var t = tecnico_(u['Técnico vinculado']);
    c.put('tt_' + tk, t['Nome'], 21600);
    c.put('ttu_' + tk, JSON.stringify({ e: k, r: rev, m: mail }), 21600);
    return { token: tk, tecnico: true, nome: t['Nome'] };
  }
  c.put('tk_' + tk, JSON.stringify({ e: k, f: u['Função'], n: String(u['Nome']), r: rev, m: mail }), 21600);
  return { token: tk, funcao: u['Função'], nome: u['Nome'] };
}


function sair(token) {
  var c = CacheService.getScriptCache();
  c.removeAll(['tk_' + token, 'tt_' + token, 'ttu_' + token]);
  return true;
}


function exigir_(token, fn) {
  var c = CacheService.getScriptCache(), v = token && c.get('tk_' + token);
  if (!v || v === '1') throw new Error('SESSAO_EXPIRADA');
  var s;
  try { s = JSON.parse(v); } catch (e) { throw new Error('SESSAO_EXPIRADA'); }
  if ((prop('rev_' + s.e) || '0') !== String(s.r)) { c.remove('tk_' + token); throw new Error('SESSAO_EXPIRADA'); }
  var p = PERM[fn] || 'G';
  if (p.indexOf(SIGLA[s.f] || '-') < 0) throw new Error('Seu acesso (' + s.f + ') não permite isso. Fale com o gestor.');
  c.put('tk_' + token, v, 21600);
  SESSAO_ = s;
  return s;
}


function podeAba_(aba, tipo) {
  var p = ABA_PERM[aba], sig = SESSAO_ ? (SIGLA[SESSAO_.f] || '-') : '-';
  if (!p || p[tipo].indexOf(sig) < 0) throw new Error('Seu acesso (' + (SESSAO_ ? SESSAO_.f : '') + ') não permite ' + (tipo === 'a' ? 'apagar' : 'alterar') + ' em ' + aba + '.');
}


function trocarSenha(token, atual, nova) {
  var s = exigir_(token, 'trocarSenha');
  if (!senhaConfere_(s.m, atual)) throw new Error('Senha atual incorreta.');
  gravarSenha_(s.m, nova);
  historico_('Trocou a própria senha', 'Acesso', s.n, '');
  return 'Senha trocada.';
}


function trocarSenhaTec(tt, atual, nova) {
  exigirTecnico_(tt);
  var u = CacheService.getScriptCache().get('ttu_' + tt);
  if (!u) throw new Error('Entre com seu e-mail e senha para poder trocar a senha.');
  var m = JSON.parse(u).m;
  if (!senhaConfere_(m, atual)) throw new Error('Senha atual incorreta.');
  gravarSenha_(m, nova);
  historico_('Trocou a própria senha', 'Acesso', QUEM_ ? QUEM_.n : '', '');
  return 'Senha trocada.';
}


function esqueciSenha(email) {
  var msg = 'Se este e-mail tiver cadastro, chega em alguns minutos uma mensagem com o link para criar uma senha nova. Olhe também a caixa de spam.';
  email = String(email || '').trim().toLowerCase();
  if (!emailValido_(email)) throw new Error('E-mail inválido.');
  var c = CacheService.getScriptCache(), k = chaveEmail_(email), n = +(c.get('rsn_' + k) || 0);
  if (n >= 3) return msg;
  c.put('rsn_' + k, String(n + 1), 3600);
  var u = usuarioPorEmail_(email);
  if (!u || u['Situação'] === 'Bloqueado') return msg;
  var tk = aleatorio_();
  c.put('rs_' + tk, email, 1800);
  var link = ScriptApp.getService().getUrl() + '?nova_senha=' + tk;
  MailApp.sendEmail({
    to: email, subject: 'Criar senha nova - ' + nomeProvedor_(),
    body: 'Olá, ' + String(u['Nome']).split(' ')[0] + '!\n\nFoi pedido um link para criar uma senha nova no sistema do ' + nomeProvedor_() + '.\n' +
      'Abra este link em até 30 minutos:\n' + link + '\n\nSe não foi você, ignore este e-mail. A sua senha atual continua valendo.'
  });
  return msg;
}


function redefinirSenha(tk, nova) {
  var c = CacheService.getScriptCache(), email = tk && c.get('rs_' + tk);
  if (!email) throw new Error('Este link venceu ou já foi usado. Peça outro em "Esqueci a senha".');
  gravarSenha_(email, nova);
  c.remove('rs_' + tk); c.remove('erros_' + chaveEmail_(email));
  revogar_(email);
  try { var ur = usuarioPorEmail_(email); QUEM_ = { n: ur ? String(ur['Nome']) : email.replace(/^(.).*@/, '$1***@'), f: ur ? String(ur['Função']) : 'Link por e-mail' }; } catch (e) {}
  registrar_('Senha nova criada pelo e-mail', email.replace(/^(.).*@/, '$1***@'));
  return 'Senha nova criada. Agora entre com seu e-mail e a senha nova.';
}


/** Gestor: aprovar, mudar função, bloquear, desbloquear ou remover um cadastro. Nunca mexe na senha da pessoa. */
function salvarUsuario(token, linha, acao, dados) {
  var s = exigir_(token, 'salvarUsuario');
  dados = dados || {};
  return comTrava_(function () {
    var lista = usuarios_(), u = lista.filter(function (x) { return x._linha === +linha; })[0];
    if (!u) throw new Error('Cadastro não encontrado.');
    var antesF = String(u['Função']), antesS = String(u['Situação']);
    var email = String(u['E-mail']).trim().toLowerCase(), eu = chaveEmail_(email) === s.e;
    var gestores = lista.filter(function (x) { return x['Função'] === 'Gestor' && x['Situação'] === 'Ativo'; }).length;
    var ultimoGestor = u['Função'] === 'Gestor' && u['Situação'] === 'Ativo' && gestores <= 1;
    if (acao === 'aprovar' || acao === 'funcao') {
      var f = dados.funcao || u['Função'];
      if (FUNCOES.indexOf(f) < 0) throw new Error('Função inválida.');
      if ((eu || ultimoGestor) && f !== 'Gestor') throw new Error('Não dá para tirar o acesso de gestor de você mesmo nem do último gestor.');
      var o = { 'Função': f };
      if (acao === 'aprovar') { o['Situação'] = 'Ativo'; o['Aprovado por'] = s.n + ' em ' + fmtData_(agora_()); }
      if (f === 'Técnico') o['Técnico vinculado'] = vincularTecnico_(u, dados.tecnico);
      gravarObjeto_('Usuários', u._linha, o);
    } else if (acao === 'bloquear') {
      if (eu || ultimoGestor) throw new Error('Não dá para bloquear você mesmo nem o último gestor.');
      gravarObjeto_('Usuários', u._linha, { 'Situação': 'Bloqueado' });
    } else if (acao === 'desbloquear') {
      gravarObjeto_('Usuários', u._linha, { 'Situação': 'Ativo' });
    } else if (acao === 'remover') {
      if (eu || ultimoGestor) throw new Error('Não dá para apagar você mesmo nem o último gestor.');
      planilha_().getSheetByName('Usuários').deleteRow(u._linha);
      props_().deleteProperty('pw_' + chaveEmail_(email));
    } else throw new Error('Ação inválida.');
    if (!eu) revogar_(email);
    var nomesAcao = { aprovar: 'Aprovou cadastro', funcao: 'Mudou a função', bloquear: 'Bloqueou o acesso', desbloquear: 'Desbloqueou o acesso', remover: 'Removeu o cadastro' };
    var mudU = '';
    if (acao === 'aprovar' || acao === 'funcao') mudU = (acao === 'aprovar' ? 'Situação: ' + antesS + ' → Ativo; ' : '') + 'Função: ' + antesF + ' → ' + (dados.funcao || antesF);
    else if (acao === 'bloquear') mudU = 'Situação: ' + antesS + ' → Bloqueado';
    else if (acao === 'desbloquear') mudU = 'Situação: ' + antesS + ' → Ativo';
    else if (acao === 'remover') mudU = 'Cadastro apagado (' + antesF + ', ' + email + ')';
    historico_(nomesAcao[acao] || acao, 'Usuários', String(u['Nome']), mudU);
    registrar_('Usuários: ' + acao, u['Nome'] + (dados.funcao ? ' (' + dados.funcao + ')' : ''), true);
    return true;
  });
}


function vincularTecnico_(u, nomeTec) {
  garantirColunasMov_();
  var alvo = String(nomeTec || u['Nome']).trim();
  var outro = usuarios_().filter(function (x) { return x._linha !== u._linha && String(x['Técnico vinculado']).toLowerCase() === alvo.toLowerCase(); })[0];
  if (outro) throw new Error('O técnico ' + alvo + ' já está ligado ao cadastro de ' + outro['Nome'] + '.');
  var t = lerAba_('Técnicos').filter(function (x) { return String(x['Nome']).trim().toLowerCase() === alvo.toLowerCase(); })[0];
  if (t) return String(t['Nome']).trim();
  gravarObjeto_('Técnicos', null, { 'Nome': textoSeguro_(alvo), 'WhatsApp': textoSeguro_(u['WhatsApp']), 'Ativo': 'Sim', 'Observações': 'Criado pelo cadastro de ' + u['E-mail'] });
  return alvo;
}


/* ---------- Técnico ---------- */


function exigirTecnico_(tk) {
  var c = CacheService.getScriptCache(), n = tk && c.get('tt_' + tk);
  if (!n) throw new Error('SESSAO_EXPIRADA');
  var u = c.get('ttu_' + tk);
  if (u) {
    var s = JSON.parse(u);
    if ((prop('rev_' + s.e) || '0') !== String(s.r)) { c.remove('tt_' + tk); throw new Error('SESSAO_EXPIRADA'); }
  } else if (cfg_('login_tecnico_pin') !== 'sim') { c.remove('tt_' + tk); throw new Error('SESSAO_EXPIRADA'); }
  QUEM_ = { n: String(n), f: 'Técnico' };
  return n;
}


function entrarTecnico(nome, pin) {
  if (cfg_('login_tecnico_pin') !== 'sim') throw new Error('Agora o técnico entra com o próprio e-mail e senha. Toque em "Criar meu cadastro".');
  var t = tecnico_(nome);
  conferirPin_(t['Nome'], pin);
  QUEM_ = { n: String(t['Nome']), f: 'Técnico' };
  historico_('Entrou no app do técnico (nome e PIN)', 'Acesso', String(t['Nome']), '');
  var tk = aleatorio_();
  CacheService.getScriptCache().put('tt_' + tk, t['Nome'], 21600);
  return { token: tk, nome: t['Nome'] };
}


/** O próprio técnico cria ou troca o PIN (assinatura das retiradas). Ninguém mais cria o PIN dele. */
function definirMeuPin(tt, confirmacao, novo) {
  var nome = exigirTecnico_(tt), u = CacheService.getScriptCache().get('ttu_' + tt);
  if (!/^\d{4,6}$/.test(String(novo))) throw new Error('O PIN precisa ter de 4 a 6 números.');
  if (u) { if (!senhaConfere_(JSON.parse(u).m, confirmacao)) throw new Error('Senha da sua conta incorreta.'); }
  else conferirPin_(nome, confirmacao);
  var sal = aleatorio_().slice(0, 16);
  setProp_(chavePin_(nome), sal + ':' + hash_(sal + novo));
  registrar_('Técnico criou o próprio PIN', nome);
  return 'PIN salvo. Use este PIN para assinar as retiradas e devoluções no escritório.';
}


/* ---------- Ordens de serviço: o técnico pega, vai, chega e dá baixa ---------- */


var OS_COLUNAS_EXTRAS = ['Etapa do técnico', 'Pega em', 'A caminho em', 'Chegou em', 'Concluída por', 'Local da baixa', 'Foto da baixa', 'Foto antes', 'OS no IXC'];


function garantirColunasOS_() {
  var sh = planilha_().getSheetByName('Ordens de serviço');
  var cab = sh.getRange(1, 1, 1, sh.getLastColumn()).getDisplayValues()[0];
  OS_COLUNAS_EXTRAS.forEach(function (h) {
    if (cab.indexOf(h) < 0) { cab.push(h); sh.getRange(1, cab.length).setValue(h).setBackground('#1e3a5f').setFontColor('#ffffff').setFontWeight('bold'); }
  });
  garantirAba_('Mensagens OS');
  return sh;
}


function osPorNumero_(numero) {
  var o = lerAba_('Ordens de serviço').filter(function (x) { return String(x['Nº']) === String(numero); })[0];
  if (!o) throw new Error('OS ' + numero + ' não encontrada.');
  return o;
}
function osAberta_(o) { return o['Status'] !== 'Concluída' && o['Status'] !== 'Cancelada'; }
function msgOS_(numero, de, funcao, texto) {
  garantirAba_('Mensagens OS').appendRow([agora_(), textoSeguro_(String(numero)), textoSeguro_(de), funcao, textoSeguro_(String(texto).slice(0, 1000))]);
}


function tecOS(tt, numero, etapa, dados) {
  var nome = exigirTecnico_(tt);
  dados = dados || {};
  var foto = (etapa === 'concluir' || etapa === 'cheguei' || etapa === 'foto_antes') && dados.foto ? salvarFoto_(dados.foto, 'OS ' + numero + (etapa === 'concluir' ? ' depois ' : ' antes ') + nome) : '';
  return comTrava_(function () {
    garantirColunasOS_();
    var o = osPorNumero_(numero), meu = String(o['Técnico']) === nome, quando = fmtData_(agora_());
    if (!osAberta_(o)) throw new Error('Esta OS já está ' + String(o['Status']).toLowerCase() + '.');
    var up, txt;
    if (etapa === 'pegar') {
      if (o['Técnico'] && !meu) throw new Error('Esta OS já é de ' + o['Técnico'] + '.');
      up = { 'Técnico': nome, 'Status': 'Em andamento', 'Etapa do técnico': 'Pegou a OS', 'Pega em': quando };
      txt = 'Peguei esta OS.';
    } else {
      if (!meu) throw new Error('Esta OS não é sua. Pegue a OS primeiro.');
      if (etapa === 'caminho') {
        up = { 'Etapa do técnico': 'A caminho', 'A caminho em': quando };
        txt = 'Estou a caminho do cliente.';
      } else if (etapa === 'cheguei') {
        up = { 'Etapa do técnico': 'No cliente', 'Chegou em': quando };
        if (dados.local) up['Local da baixa'] = dados.local;
        if (foto) up['Foto antes'] = foto;
        txt = 'Cheguei no cliente.' + (foto ? ' Foto de antes enviada.' : '');
      } else if (etapa === 'foto_antes') {
        if (!foto) throw new Error('Tire a foto do equipamento antes do serviço.');
        up = { 'Foto antes': foto };
        txt = 'Foto de antes do serviço enviada.';
      } else if (etapa === 'concluir') {
        var sol = String(dados.solucao || '').trim();
        if (sol.length < 5) throw new Error('Escreva o que foi feito (mínimo 5 letras).');
        var usados = materialDaOS_(numero);
        if (!usados.length) {
          if (/instala/i.test(String(o['Tipo']))) throw new Error('Esta OS é de instalação: lance o material usado antes de dar baixa.');
          if (dados.semMaterial !== true) throw new Error('Lance o material usado nesta OS antes de dar baixa. Se não usou nenhum, marque "Não usei material".');
          sol += ' (sem uso de material)';
        }
        up = { 'Status': 'Concluída', 'Solução aplicada': textoSeguro_(sol), 'Concluída em': agora_(), 'Concluída por': nome, 'Etapa do técnico': 'Concluída' };
        if (dados.local) up['Local da baixa'] = dados.local;
        if (foto) up['Foto da baixa'] = foto;
        txt = 'Dei baixa: ' + sol;
      } else if (etapa === 'devolver') {
        var mot = String(dados.motivo || '').trim();
        if (mot.length < 5) throw new Error('Diga por que está devolvendo a OS.');
        up = { 'Técnico': '', 'Status': 'Aberta', 'Etapa do técnico': 'Devolvida' };
        txt = 'Devolvi a OS: ' + mot;
      } else throw new Error('Etapa inválida.');
    }
    gravarObjeto_('Ordens de serviço', o._linha, up);
    msgOS_(numero, nome, 'Técnico', txt);
    registrar_('OS ' + numero + ': ' + (up['Etapa do técnico'] || (etapa === 'foto_antes' ? 'foto de antes' : etapa)), nome);
    return txt;
  });
}


/* ============================== Controle dos carros (v2.3.3) ==============================
   Na saída o técnico marca a quilometragem; na volta marca de novo (o sistema calcula quanto rodou).
   Ao abastecer, lança o valor e tira foto do cupom. No fim do mês o gestor vê quanto cada carro rodou e gastou. */

function carrosAtivos_() {
  garantirAba_('Carros');
  return lerAba_('Carros').filter(function (c) { return c['Placa'] && c['Situação'] !== 'Inativo'; });
}

function placa_(p) { return String(p || '').toUpperCase().replace(/[^A-Z0-9]/g, ''); }

function nomeCarro_(c) { return String(c['Placa']) + (c['Apelido'] ? ' (' + c['Apelido'] + ')' : ''); }

function tecCarro(tt, acao, dados) {
  var nome = exigirTecnico_(tt);
  dados = dados || {};
  var foto = dados.foto ? salvarFoto_(dados.foto, (acao === 'abastecer' ? 'Cupom ' : 'Painel ') + placa_(dados.placa) + ' ' + nome) : '';
  return comTrava_(function () {
    garantirAba_('Uso dos carros');
    var lista = carrosAtivos_(), meu = lista.filter(function (c) { return String(c['Com quem']) === nome; })[0];
    var car = dados.placa ? lista.filter(function (c) { return placa_(c['Placa']) === placa_(dados.placa); })[0] : meu;
    if (!car) throw new Error(dados.placa ? 'Carro não encontrado.' : 'Escolha o carro.');
    var km = Math.round(num_(dados.km)), atual = num_(car['Km atual']), linha = { 'Data': agora_(), 'Placa': textoSeguro_(car['Placa']), 'Carro': textoSeguro_(nomeCarro_(car)), 'Técnico': textoSeguro_(nome), 'Foto': foto, 'Local': dados.local || '' };
    var txt;
    if (acao === 'saida') {
      if (meu && meu._linha !== car._linha) throw new Error('Você já está com o carro ' + nomeCarro_(meu) + '. Marque a volta dele primeiro.');
      if (car['Com quem'] && String(car['Com quem']) !== nome) throw new Error('Este carro está com ' + car['Com quem'] + '. Ele precisa marcar a volta primeiro.');
      if (!(km > 0)) throw new Error('Digite a quilometragem do painel.');
      if (atual && km < atual) throw new Error('A quilometragem não pode ser menor que a última marcada (' + atual + ' km).');
      if (atual && km - atual > 3000) throw new Error('Confira a quilometragem: está ' + (km - atual) + ' km acima da última marcada (' + atual + ' km).');
      gravarObjeto_('Carros', car._linha, { 'Com quem': textoSeguro_(nome), 'Saiu em': agora_(), 'Km na saída': km, 'Km atual': km });
      linha['Tipo'] = 'Saída'; linha['Km'] = km;
      if (atual && km > atual) linha['Observação'] = 'Diferença de ' + (km - atual) + ' km desde a última marcação';
      txt = 'Saída marcada: ' + nomeCarro_(car) + ' com ' + km + ' km.';
    } else if (acao === 'volta') {
      if (String(car['Com quem']) !== nome) throw new Error('Este carro não está com você.');
      var saiu = num_(car['Km na saída']);
      if (!(km > 0)) throw new Error('Digite a quilometragem do painel.');
      if (km < saiu) throw new Error('A quilometragem da volta não pode ser menor que a da saída (' + saiu + ' km).');
      if (km - saiu > 2000) throw new Error('Confira a quilometragem: deu ' + (km - saiu) + ' km rodados neste uso.');
      gravarObjeto_('Carros', car._linha, { 'Com quem': '', 'Saiu em': '', 'Km na saída': '', 'Km atual': km });
      linha['Tipo'] = 'Volta'; linha['Km'] = km; linha['Km rodados'] = km - saiu;
      txt = 'Volta marcada: ' + nomeCarro_(car) + ' rodou ' + (km - saiu) + ' km.';
    } else if (acao === 'abastecer') {
      var valor = num_(dados.valor), litros = num_(dados.litros);
      if (!(valor > 0)) throw new Error('Digite o valor pago.');
      if (valor > 2000) throw new Error('Confira o valor do abastecimento.');
      if (!foto) throw new Error('Tire a foto do cupom do posto.');
      if (km && atual && km < atual) throw new Error('A quilometragem não pode ser menor que a última marcada (' + atual + ' km).');
      linha['Tipo'] = 'Abastecimento'; linha['Valor (R$)'] = valor; if (litros) linha['Litros'] = litros; if (km) linha['Km'] = km;
      if (km > atual) gravarObjeto_('Carros', car._linha, { 'Km atual': km });
      txt = 'Abastecimento lançado: R$ ' + valor.toFixed(2).replace('.', ',') + ' no ' + nomeCarro_(car) + '.';
    } else throw new Error('Ação inválida.');
    gravarObjeto_('Uso dos carros', null, linha);
    registrar_((acao === 'saida' ? 'Saída com o carro' : acao === 'volta' ? 'Volta do carro' : 'Abastecimento do carro') + ' ' + car['Placa'], nome + ': ' + txt);
    return txt;
  });
}

/** Cadastro de carro (só o gestor). dados: {linha, placa, apelido, km, situacao, obs} */
function salvarCarro(token, dados) {
  exigir_(token, 'salvarCarro');
  dados = dados || {};
  var placa = String(dados.placa || '').toUpperCase().trim();
  if (placa_(placa).length < 5) throw new Error('Digite a placa do carro.');
  return comTrava_(function () {
    garantirAba_('Carros');
    var lista = lerAba_('Carros'), outra = lista.filter(function (c) { return placa_(c['Placa']) === placa_(placa) && c._linha !== +dados.linha; })[0];
    if (outra) throw new Error('Essa placa já está cadastrada.');
    var antes = dados.linha ? linhaObj_('Carros', +dados.linha) : null;
    var obj = { 'Placa': textoSeguro_(placa), 'Apelido': textoSeguro_(String(dados.apelido || '').trim()), 'Situação': dados.situacao === 'Inativo' ? 'Inativo' : 'Ativo', 'Observação': textoSeguro_(String(dados.obs || '').trim()) };
    if (String(dados.km || '').trim() !== '') obj['Km atual'] = Math.round(num_(dados.km));
    var l = gravarObjeto_('Carros', dados.linha ? +dados.linha : null, obj);
    historicoSalvar_('Carros', antes, l, Object.keys(obj));
    return dados.linha ? 'Carro atualizado.' : 'Carro cadastrado.';
  });
}

/** Relatório do mês por carro (só o gestor). mes = 'aaaa-mm' */
function relatorioCarros(token, mes) {
  exigir_(token, 'relatorioCarros');
  var m = String(mes || '').match(/^(\d{4})-(\d{2})$/);
  var hoje = agora_();
  if (!m) m = [0, fmtData_(hoje, 'yyyy'), fmtData_(hoje, 'MM')];
  var ini = Utilities.parseDate('01/' + m[2] + '/' + m[1], FUSO, 'dd/MM/yyyy'), fim = new Date(ini.getFullYear(), ini.getMonth() + 1, 1);
  garantirAba_('Uso dos carros');
  var carros = lerAba_('Carros').filter(function (c) { return c['Placa']; }), r = {}, tec = {}, lanc = [];
  carros.forEach(function (c) { r[placa_(c['Placa'])] = { linha: c._linha, placa: String(c['Placa']), apelido: String(c['Apelido'] || ''), situacao: String(c['Situação'] || 'Ativo'), kmAtual: num_(c['Km atual']), comQuem: String(c['Com quem'] || ''), saiuEm: c['Saiu em'] ? String(c['Saiu em']) : '', km: 0, valor: 0, litros: 0, abastecimentos: 0, usos: 0, obs: String(c['Observação'] || '') }; });
  lerAba_('Uso dos carros', true).forEach(function (u) {
    var d = ehData_(u['Data']) ? u['Data'] : dataDe_(u['Data']);
    if (!d || d < ini || d >= fim) return;
    var k = placa_(u['Placa']), x = r[k] = r[k] || { placa: String(u['Placa']), apelido: '', situacao: 'Removido', kmAtual: 0, comQuem: '', saiuEm: '', km: 0, valor: 0, litros: 0, abastecimentos: 0, usos: 0, obs: '' };
    var t = String(u['Técnico']), y = tec[t] = tec[t] || { tecnico: t, km: 0, valor: 0 };
    if (u['Tipo'] === 'Volta') { x.km += num_(u['Km rodados']); x.usos++; y.km += num_(u['Km rodados']); }
    if (u['Tipo'] === 'Abastecimento') { x.valor += num_(u['Valor (R$)']); x.litros += num_(u['Litros']); x.abastecimentos++; y.valor += num_(u['Valor (R$)']); }
    lanc.push({ data: fmtData_(d, 'dd/MM HH:mm'), placa: String(u['Placa']), tecnico: t, tipo: String(u['Tipo']), km: num_(u['Km']), rodados: num_(u['Km rodados']), litros: num_(u['Litros']), valor: num_(u['Valor (R$)']), foto: String(u['Foto'] || ''), obs: String(u['Observação'] || '') });
  });
  var lista = Object.keys(r).map(function (k) { var x = r[k]; x.custoKm = x.km ? x.valor / x.km : 0; x.kmPorLitro = x.litros ? x.km / x.litros : 0; return x; });
  return { mes: m[1] + '-' + m[2], carros: lista, tecnicos: Object.keys(tec).map(function (k) { return tec[k]; }), lancamentos: lanc.reverse().slice(0, 300),
    total: { km: lista.reduce(function (a, x) { return a + x.km; }, 0), valor: lista.reduce(function (a, x) { return a + x.valor; }, 0) } };
}


/** Material lançado como "Uso no cliente" numa OS: [{produto, qtd, serial}] */
function materialDaOS_(numero, movs) {
  var n = String(numero).replace(/^'/, '').trim(), r = [];
  (movs || movimentos_()).forEach(function (m) {
    if (m['Tipo'] !== 'Uso no cliente') return;
    if (String(m['Nº OS']).replace(/^'/, '').trim() !== n) return;
    r.push({ produto: String(m['Produto'] || m['Código do produto']), qtd: num_(m['Quantidade']), serial: String(m['Serial / MAC'] || '') });
  });
  return r;
}


function mensagensOS_(numero) {
  garantirAba_('Mensagens OS');
  return lerAba_('Mensagens OS').filter(function (m) { return String(m['Nº OS']) === String(numero); }).slice(-80)
    .map(function (m) { return { data: m['Data'], de: m['De'], funcao: m['Função'], texto: m['Mensagem'] }; });
}
function contagemMsgs_() {
  var m = {};
  try { lerAba_('Mensagens OS').forEach(function (x) { var k = String(x['Nº OS']); m[k] = (m[k] || 0) + 1; }); } catch (e) {}
  return m;
}
function enviarMensagemOS(token, numero, texto) {
  var s = exigir_(token, 'enviarMensagemOS');
  texto = String(texto || '').trim();
  if (!texto) throw new Error('Escreva a mensagem.');
  osPorNumero_(numero);
  msgOS_(numero, s.n, s.f, texto);
  return mensagensOS_(numero);
}
function mensagensOS(token, numero) { exigir_(token, 'mensagensOS'); return mensagensOS_(numero); }
function osDoTecnico_(tt, numero) {
  var nome = exigirTecnico_(tt), o = osPorNumero_(numero);
  if (String(o['Técnico']) !== nome) throw new Error('Esta OS não é sua.');
  return nome;
}
function tecMensagem(tt, numero, texto) {
  var nome = osDoTecnico_(tt, numero);
  texto = String(texto || '').trim();
  if (!texto) throw new Error('Escreva a mensagem.');
  msgOS_(numero, nome, 'Técnico', texto);
  return mensagensOS_(numero);
}
function tecMensagens(tt, numero) { osDoTecnico_(tt, numero); return mensagensOS_(numero); }


function meuMaterial(tk) {
  var r = meuMaterialBase_(tk), nome = r.nome, cli = {}, movs = movimentos_();
  try { garantirCodigosClientes_(); } catch (e) {}
  lerAba_('Clientes').forEach(function (c) { cli[c['Nome']] = c; });
  var etqs = {}; try { etqs = etiquetasPorCodigo_(); } catch (e) {}
  var mapa = function (o) {
    var c = cli[o['Cliente']] || {};
    return {
      numero: String(o['Nº']), cliente: o['Cliente'], tipo: o['Tipo'], prioridade: o['Prioridade'], status: o['Status'],
      etapa: o['Etapa do técnico'] || '', descricao: o['Descrição do problema'], bairro: o['Bairro'] || c['Bairro'] || '',
      endereco: [c['Endereço'], c['Bairro'] || o['Bairro'], c['Cidade']].filter(function (x) { return x; }).join(', '),
      fone: o['WhatsApp do cliente'] || c['WhatsApp'] || '', agendada: o['Agendada para'] || '', pontos: num_(o['Pontuação de prioridade']),
      codigo: String(c['Código do cliente'] || ''), etiquetas: etqs[codNorm_(c['Código do cliente'])] || [], fotoAntes: !!o['Foto antes'], usados: String(o['Técnico']) === nome ? materialDaOS_(o['Nº'], movs) : []
    };
  };
  var abertas = lerAba_('Ordens de serviço').filter(function (o) { return o['Nº'] && osAberta_(o); });
  r.os = abertas.filter(function (o) { return String(o['Técnico']) === nome; }).map(mapa);
  r.osLivres = abertas.filter(function (o) { return !o['Técnico']; }).map(mapa).sort(function (a, b) { return b.pontos - a.pontos; }).slice(0, 30);
  var barras = {};
  lerAba_('Estoque').forEach(function (e) { barras[String(e['Código'])] = String(e['Código de barras'] || '').trim(); });
  r.produtos.forEach(function (p) { p.barras = barras[p.codigo] || ''; });
  r.foneEscritorio = cfg_('fone_atendimento') || cfg_('whatsapp_dono');
  r.temPin = !!prop(chavePin_(nome));
  r.conta = !!CacheService.getScriptCache().get('ttu_' + tk);
  r.msgsOS = contagemMsgs_();
  r.logo = logoDataUrl_();
  r.nomeProvedor = nomeProvedor_();
  r.carros = carrosAtivos_().map(function (c) { return { placa: String(c['Placa']), apelido: String(c['Apelido'] || ''), comQuem: String(c['Com quem'] || ''), km: num_(c['Km atual']) }; });
  r.meuCarro = r.carros.filter(function (c) { return c.comQuem === nome; })[0] || null;
  r.ia = !!cfg_('anthropic_key');
  try {
    garantirAba_('Compras');
    r.compras = lerAba_('Compras').filter(function (c) { return String(c['Quem comprou']) === 'Técnico: ' + nome; }).slice(-10).reverse()
      .map(function (c) { return { id: String(c['Nº']), loja: String(c['Loja / fornecedor']), valor: num_(c['Valor total (R$)']), situacao: String(c['Situação']), resposta: String(c['Resposta'] || ''), data: ehData_(c['Data']) ? fmtData_(c['Data']) : String(c['Data']) }; });
  } catch (e) { r.compras = []; }
  return r;
}


/* ---------- Leitura geral por função ---------- */


function carregarTudo(token) {
  var s = exigir_(token, 'carregarTudo'), f = s.f;
  try { garantirCodigosClientes_(); } catch (e) {}
  try { garantirCatalogoMateriais_(); } catch (e) {}
  var d = dadosTudo_();
  if (f !== 'Gestor') { d.faturas = []; d.despesas = []; }
  if (f !== 'Gestor' && f !== 'Atendente') { d.registro = []; d.atendimentos = []; }
  if (f === 'Estoque') {
    d.clientes = d.clientes.map(function (c) { return { _linha: c._linha, 'Nome': c['Nome'], 'Endereço': c['Endereço'], 'Bairro': c['Bairro'], 'Cidade': c['Cidade'], 'Status': c['Status'] }; });
    d.rbs = []; d.incidentes = []; d.equipamentos = [];
  }
  if (f === 'Gestor') {
    d.usuarios = usuarios_();
    d.paraBloquear = paraBloquear_();
    d.pixOk = !!cfg_('pix_chave');
    d.cobranca = { lembrete: cfg_('cobranca_lembrete'), dias: cfg_('cobranca_dias_antes'), gateway: !!cfg_('whatsapp_url') };
  }
  d.funcao = f; d.usuario = s.n; d.telas = TELAS[f] || ['painel'];
  if (f === 'Gestor') d.ixc = { ligado: prop('ixc_ligado') === 'sim' };
  d.msgsOS = contagemMsgs_();
  d.logo = logoDataUrl_();
  d.foneEscritorio = cfg_('fone_atendimento') || cfg_('whatsapp_dono');
  d.tecFones = {};
  (d.tecnicos || []).forEach(function (t) { d.tecFones[t['Nome']] = String(t['WhatsApp'] || ''); });
  return d;
}


/* ---------- Cobrança: PIX, lembretes e lista para bloquear ---------- */


function semAcento_(s) { return String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z0-9 .\-]/g, '').trim(); }
function campoPix_(id, v) { v = String(v); return id + ('0' + v.length).slice(-2) + v; }
function crc16_(s) {
  var crc = 0xFFFF;
  for (var i = 0; i < s.length; i++) {
    crc ^= s.charCodeAt(i) << 8;
    for (var j = 0; j < 8; j++) crc = (crc & 0x8000) ? ((crc << 1) ^ 0x1021) & 0xFFFF : (crc << 1) & 0xFFFF;
  }
  return ('0000' + crc.toString(16).toUpperCase()).slice(-4);
}
/** Código "PIX copia e cola" (padrão do Banco Central), com o valor já preenchido. */
function pixCopiaCola_(valor, txid) {
  var chave = String(cfg_('pix_chave') || '').trim();
  if (!chave) return '';
  var nome = semAcento_(cfg_('pix_nome') || nomeProvedor_()).toUpperCase().slice(0, 25) || 'PROVEDOR';
  var cidade = semAcento_(cfg_('pix_cidade') || 'SAO PAULO').toUpperCase().slice(0, 15) || 'SAO PAULO';
  var t = String(txid || '').replace(/[^A-Za-z0-9]/g, '').slice(0, 25) || '***';
  var p = campoPix_('00', '01') + campoPix_('26', campoPix_('00', 'br.gov.bcb.pix') + campoPix_('01', chave)) +
    campoPix_('52', '0000') + campoPix_('53', '986') + (valor > 0 ? campoPix_('54', Number(valor).toFixed(2)) : '') +
    campoPix_('58', 'BR') + campoPix_('59', nome) + campoPix_('60', cidade) + campoPix_('62', campoPix_('05', t)) + '6304';
  return p + crc16_(p);
}
function txidFatura_(f) { return ('F' + f._linha + String(f['Competência (mês/ano)']).replace(/\D/g, '')).slice(0, 25); }


function pixFatura(token, linha) {
  exigir_(token, 'pixFatura');
  var f = lerAba_('Faturas').filter(function (x) { return x._linha === +linha; })[0];
  if (!f) throw new Error('Fatura não encontrada.');
  if (!cfg_('pix_chave')) throw new Error('Cadastre a chave PIX em Configurações.');
  return { codigo: pixCopiaCola_(num_(f['Valor (R$)']), txidFatura_(f)), valor: num_(f['Valor (R$)']), cliente: f['Cliente'], vencimento: f['Vencimento'], whats: String(f['WhatsApp'] || '') };
}


function textoPixCliente_(abertas) {
  var t = '\n\nChave PIX: ' + cfg_('pix_chave');
  abertas.slice(0, 3).forEach(function (f) {
    t += '\n\nPIX copia e cola de ' + f['Competência (mês/ano)'] + ' (valor já preenchido):\n' + pixCopiaCola_(num_(f['Valor (R$)']), txidFatura_(f));
  });
  return t + '\n\nDepois de pagar, mande o comprovante aqui.';
}


/** Clientes ativos com fatura vencida além da tolerância. O sistema só MARCA: quem bloqueia é o gestor. */
function paraBloquear_() {
  var tol = num_(lerConfigPlanilha_('B4')) || 15, atraso = {};
  lerAba_('Faturas').forEach(function (f) {
    if (f['Situação'] !== 'Vencida' || num_(f['Dias em atraso']) <= tol) return;
    var a = atraso[f['Cliente']] || (atraso[f['Cliente']] = { dias: 0, valor: 0 });
    a.dias = Math.max(a.dias, num_(f['Dias em atraso'])); a.valor += num_(f['Valor (R$)']);
  });
  return lerAba_('Clientes').filter(function (c) { return c['Status'] === 'Ativo' && atraso[c['Nome']]; })
    .map(function (c) { return { nome: c['Nome'], linha: c._linha, dias: atraso[c['Nome']].dias, valor: atraso[c['Nome']].valor, whats: String(c['WhatsApp'] || '') }; });
}


function gerarFaturasAutomatico_() {
  if (cfg_('cobranca_gerar_auto') !== 'sim') return '';
  var hoje = agora_();
  if (+Utilities.formatDate(hoje, FUSO, 'd') !== 1) return '';
  var comp = Utilities.formatDate(hoje, FUSO, 'MM/yyyy');
  if (prop('faturas_auto_' + comp)) return '';
  var n = gerarFaturas_(comp);
  setProp_('faturas_auto_' + comp, String(n));
  return 'Faturas do mês ' + comp + ' geradas sozinhas: ' + n + '.';
}


/** Lembrete antes do vencimento. Só funciona se o gestor ligar em Configurações.
 *  Com o WhatsApp do gateway configurado, envia; sem ele, a lista sai no resumo da manhã para mandar à mão. */
function lembretesCobranca_() {
  if (cfg_('cobranca_lembrete') !== 'sim') return '';
  var dias = Math.max(0, Math.min(15, +cfg_('cobranca_dias_antes') || 3));
  var hojeStr = Utilities.formatDate(agora_(), FUSO, 'yyyy-MM-dd'), hoje0 = new Date(hojeStr + 'T12:00:00');
  var corte = Utilities.formatDate(new Date(hoje0.getTime() - 60 * 86400000), FUSO, 'yyyy-MM-dd');
  var enviados = {};
  try { enviados = JSON.parse(prop('lembretes_enviados') || '{}'); } catch (e) {}
  Object.keys(enviados).forEach(function (k) { if (enviados[k] < corte) delete enviados[k]; });
  var cli = {};
  lerAba_('Clientes').forEach(function (c) { cli[c['Nome']] = c; });
  var auto = !!cfg_('whatsapp_url'), mandados = [], manual = [];
  lerAba_('Faturas', true).forEach(function (f) {
    if (f['Situação'] !== 'A vencer' || !(f['Vencimento'] instanceof Date)) return;
    var vStr = Utilities.formatDate(f['Vencimento'], FUSO, 'yyyy-MM-dd');
    var falta = Math.round((new Date(vStr + 'T12:00:00') - hoje0) / 86400000);
    if (falta < 0 || falta > dias) return;
    var chave = f['Cliente'] + '|' + vStr;
    if (enviados[chave]) return;
    var c = cli[f['Cliente']] || {};
    if (String(c['Aceita mensagens']) === 'Não' || !c['WhatsApp']) return;
    var valor = num_(f['Valor (R$)']);
    var txt = 'Olá, ' + String(f['Cliente']).split(' ')[0] + '! Lembrete do ' + nomeProvedor_() + ': sua fatura de R$ ' + valor.toFixed(2).replace('.', ',') +
      ' vence em ' + Utilities.formatDate(f['Vencimento'], FUSO, 'dd/MM/yyyy') + '.' +
      (cfg_('pix_chave') ? '\n\nPIX copia e cola (valor já preenchido):\n' + pixCopiaCola_(valor, txidFatura_(f)) : '') + '\n\nSe já pagou, desconsidere.';
    if (auto) {
      try { enviarWhatsApp_(c['WhatsApp'], txt); enviados[chave] = hojeStr; mandados.push(f['Cliente']); }
      catch (e) { manual.push(f['Cliente']); }
    } else manual.push(f['Cliente']);
  });
  setProp_('lembretes_enviados', JSON.stringify(enviados));
  var r = [];
  if (mandados.length) r.push('Lembretes de cobrança enviados pelo WhatsApp: ' + mandados.join(', '));
  if (manual.length) r.push('Lembretes para mandar à mão (tela Financeiro, botão Cobrar): ' + manual.join(', '));
  return r.join('\n');
}


/** Todo dia às 7h: faturas do mês (se ligado), lembretes (se ligado), lista para bloquear e resumo. Nunca bloqueia sozinho. */
function rotinaDiaria() {
  var cache = CacheService.getScriptCache();
  if (cache.get('rotina_rodou')) return;
  cache.put('rotina_rodou', '1', 3600);
  var r = resumo_(), extras = [];
  try { var g = gerarFaturasAutomatico_(); if (g) extras.push(g); } catch (e) { extras.push('Erro ao gerar faturas: ' + e.message); }
  try { var l = lembretesCobranca_(); if (l) extras.push(l); } catch (e) { extras.push('Erro nos lembretes: ' + e.message); }
  try {
    var pb = paraBloquear_();
    if (pb.length) extras.push('PARA BLOQUEAR (confirme no sistema, em Financeiro):\n' + pb.map(function (c) { return '• ' + c.nome + ': ' + c.dias + ' dias, R$ ' + c.valor.toFixed(2).replace('.', ','); }).join('\n'));
  } catch (e) {}
  try {
    verificarIntegridade_();
    var ae = alertasEstoque_();
    if (ae.length) extras.push('ESTOQUE:\n' + ae.map(function (a) { return '• ' + a.texto; }).join('\n'));
  } catch (e) { extras.push('(Erro ao conferir estoque: ' + e.message + ')'); }
  avisarDono_('Bom dia: resumo do ' + nomeProvedor_(), r + (extras.length ? '\n\n' + extras.join('\n\n') : ''));
}


/* ---------- Chamado aberto pelo próprio cliente (QR Code no roteador ou link no WhatsApp) ---------- */


function segredoChamado_() {
  var s = prop('chamado_segredo');
  if (!s) { s = aleatorio_(); setProp_('chamado_segredo', s); }
  return s;
}
function clientePorChamado_(tk) {
  if (!/^[0-9a-f]{16}$/.test(String(tk || ''))) return null;
  var c = CacheService.getScriptCache(), nome = c.get('chm_' + tk), lista = lerAba_('Clientes'), seg = segredoChamado_();
  var achou = nome ? lista.filter(function (x) { return String(x['Nome']).trim() === nome; })[0] : null;
  if (!achou) achou = lista.filter(function (x) { return x['Nome'] && hash_(seg + '|' + String(x['Nome']).trim()).slice(0, 16) === tk; })[0];
  if (!achou || achou['Status'] === 'Cancelado') return null;
  c.put('chm_' + tk, String(achou['Nome']).trim(), 21600);
  return achou;
}


function linksChamado(token) {
  exigir_(token, 'linksChamado');
  garantirCodigosClientes_(true);
  var url = ScriptApp.getService().getUrl();
  var lista = lerAba_('Clientes').filter(function (x) { return x['Nome'] && x['Status'] !== 'Cancelado'; }).map(function (x) {
    return { nome: String(x['Nome']).trim(), bairro: x['Bairro'] || '', whats: String(x['WhatsApp'] || ''), codigo: String(x['Código do cliente'] || '') };
  });
  return { link: url + '?suporte=1', lista: lista, nome: nomeProvedor_() };
}


/* ---------- Código fixo do cliente (v2.3.3) ----------
   Cada cliente tem um código de 6 números que nunca muda (mesmo se o nome mudar).
   O técnico escreve o código na etiqueta do equipamento. O QR Code é o mesmo para todos:
   o cliente lê, digita o código e conta o problema. Por telefone, o atendente acha o cliente pelo código. */

function garantirCodigosClientes_(forcar) {
  var c = CacheService.getScriptCache();
  if (!forcar && c.get('cod_cli_ok')) return;
  comTrava_(function () {
    var sh = planilha_().getSheetByName('Clientes');
    if (!sh || sh.getLastColumn() < 1) return;
    var cab = sh.getRange(1, 1, 1, sh.getLastColumn()).getDisplayValues()[0], col = cab.indexOf('Código do cliente') + 1;
    if (!col) { col = cab.length + 1; sh.getRange(1, col).setValue('Código do cliente').setBackground('#1e3a5f').setFontColor('#ffffff').setFontWeight('bold'); }
    var n = sh.getLastRow() - 1;
    if (n < 1) return;
    var nomes = sh.getRange(2, cab.indexOf('Nome') + 1, n, 1).getDisplayValues(), cods = sh.getRange(2, col, n, 1).getDisplayValues();
    var usados = {}, mudou = false;
    cods.forEach(function (r) { var v = String(r[0]).trim(); if (v) usados[v] = 1; });
    for (var i = 0; i < n; i++) {
      if (String(cods[i][0]).trim() || !String(nomes[i][0]).trim()) continue;
      var novo;
      do { novo = String(100000 + Math.floor(Math.random() * 900000)); } while (usados[novo]);
      usados[novo] = 1; cods[i][0] = novo; mudou = true;
    }
    if (mudou) { sh.getRange(2, col, n, 1).setNumberFormat('@').setValues(cods); historico_('Gerou códigos de cliente', 'Clientes', '', 'Clientes sem código receberam um código fixo de 6 números'); }
  });
  c.put('cod_cli_ok', '1', 300);
}

function clientePorCodigo_(codigo) {
  var k = String(codigo || '').replace(/\D/g, '');
  if (k.length !== 6) return null;
  var achou = lerAba_('Clientes').filter(function (x) { return String(x['Código do cliente']).replace(/\D/g, '') === k; })[0];
  return achou && achou['Status'] !== 'Cancelado' ? achou : null;
}

/** Abre (ou soma a uma OS aberta) o chamado de um cliente. */
function abrirChamado_(cli, texto, contato, origem) {
  texto = String(texto || '').trim().slice(0, 800); contato = String(contato || '').trim().slice(0, 40);
  if (texto.length < 5) throw new Error('Conte em poucas palavras o que está acontecendo.');
  var desc = '[Chamado do cliente] ' + texto + (contato ? ' | Contato: ' + contato : '');
  var num = comTrava_(function () {
    garantirColunasOS_();
    var aberta = lerAba_('Ordens de serviço').filter(function (o) { return o['Cliente'] === cli['Nome'] && o['Nº'] && osAberta_(o); })[0];
    if (aberta) { msgOS_(aberta['Nº'], 'Cliente ' + String(cli['Nome']).split(' ')[0], 'Cliente', desc); return String(aberta['Nº']); }
    var l = gravarObjeto_('Ordens de serviço', null, { 'Cliente': textoSeguro_(cli['Nome']), 'Tipo': 'Reparo', 'Prioridade': 'Normal', 'Status': 'Aberta', 'Data de abertura': agora_(), 'Descrição do problema': textoSeguro_(desc) });
    return String(l - 1);
  });
  QUEM_ = { n: 'Cliente: ' + cli['Nome'], f: origem };
  registrar_('Chamado aberto pelo cliente', cli['Nome'] + ' (OS ' + num + ')');
  ixcEnvioAutomatico_(num);
  try { avisarDono_('Chamado do cliente: ' + cli['Nome'], texto + (contato ? '\nContato: ' + contato : '') + '\nOS ' + num); } catch (e) {}
  return 'Recebemos seu chamado (número ' + num + '). Nossa equipe vai falar com você em breve.';
}

function abrirChamadoPorCodigo(codigo, texto, contato) {
  var c = CacheService.getScriptCache(), erros = +(c.get('chc_erros') || 0);
  if (erros >= 40) throw new Error('Muitas tentativas com código errado agora. Tente de novo em alguns minutos ou fale com o provedor pelo WhatsApp.');
  var k = String(codigo || '').replace(/\D/g, '');
  if (k.length !== 6) throw new Error('O código do cliente tem 6 números. Ele está escrito na etiqueta do seu aparelho.');
  if (String(texto || '').trim().length < 5) throw new Error('Conte em poucas palavras o que está acontecendo.');
  var cli = clientePorCodigo_(k);
  if (!cli) { c.put('chc_erros', String(erros + 1), 600); throw new Error('Código não encontrado. Confira os 6 números na etiqueta do aparelho.'); }
  var n = +(c.get('chq_cod_' + k) || 0);
  if (n >= 5) throw new Error('Você já mandou vários chamados agora. Aguarde: a equipe vai falar com você.');
  c.put('chq_cod_' + k, String(n + 1), 3600);
  return abrirChamado_(cli, texto, contato, 'Cliente (código ' + k + ')');
}


function abrirChamadoCliente(tk, texto, contato) {
  var c = CacheService.getScriptCache(), n = +(c.get('chq_' + tk) || 0);
  if (n >= 5) throw new Error('Você já mandou vários chamados agora. Aguarde: a equipe vai falar com você.');
  var cli = clientePorChamado_(tk);
  if (!cli) throw new Error('Este link não vale mais. Fale com o provedor pelo WhatsApp.');
  if (String(texto || '').trim().length < 5) throw new Error('Conte em poucas palavras o que está acontecendo.');
  c.put('chq_' + tk, String(n + 1), 3600);
  return abrirChamado_(cli, texto, contato, 'Cliente (QR antigo)');
}


function paginaChamadoCodigo_() {
  var nome = nomeProvedor_(), logo = logoDataUrl_();
  var css = 'body{margin:0;font-family:system-ui,Segoe UI,Roboto,Arial,sans-serif;background:#eef2f7;color:#0f172a}' +
    '.box{max-width:440px;margin:24px auto;background:#fff;border-radius:16px;padding:22px;box-shadow:0 6px 24px rgba(0,0,0,.08)}' +
    '.logo{max-width:220px;max-height:80px;display:block;margin:0 auto 10px}h2{text-align:center;margin:6px 0 14px}' +
    'label{display:block;margin:14px 0 6px;font-weight:600}textarea,input{width:100%;box-sizing:border-box;border:1px solid #cbd5e1;border-radius:10px;padding:12px;font:inherit;font-size:17px}' +
    '#k{font-size:26px;letter-spacing:6px;text-align:center}' +
    'button{margin-top:16px;width:100%;padding:14px;border:0;border-radius:12px;background:#0a2a5c;color:#fff;font-size:17px;font-weight:700}' +
    '.sub{color:#64748b;font-size:14px}.ok{background:#dcfce7;border-radius:12px;padding:14px;margin-top:14px}.er{color:#b91c1c;margin-top:12px}';
  var h = '<!DOCTYPE html><html><head><meta charset="utf-8"><base target="_top"><style>' + css + '</style></head><body><div class="box">' +
    (logo ? '<img class="logo" src="' + escHtml_(logo) + '" alt="">' : '') + '<h2>' + escHtml_(nome) + '</h2>' +
    '<div id="f"><p>Vamos abrir um chamado de suporte.</p>' +
    '<label>Código do cliente</label><input id="k" inputmode="numeric" maxlength="7" autocomplete="off" placeholder="000000">' +
    '<div class="sub">São 6 números. Estão escritos na etiqueta do seu aparelho.</div>' +
    '<label>O que está acontecendo com a sua internet?</label><textarea id="t" rows="4" maxlength="800" placeholder="Ex.: sem internet desde a manhã, luz vermelha no aparelho"></textarea>' +
    '<label>Telefone para contato (se for outro)</label><input id="c" maxlength="40" inputmode="tel">' +
    '<button id="b">Pedir suporte</button><div id="e" class="er"></div></div><div id="r"></div>' +
    '<script>document.getElementById("b").onclick=function(){var b=this;b.disabled=true;b.textContent="Enviando...";document.getElementById("e").textContent="";' +
    'google.script.run.withSuccessHandler(function(m){document.getElementById("f").style.display="none";document.getElementById("r").innerHTML="<div class=ok>"+m.replace(/</g,"&lt;")+"</div>";})' +
    '.withFailureHandler(function(e){b.disabled=false;b.textContent="Pedir suporte";document.getElementById("e").textContent=String(e&&e.message||e).replace(/^Error:\s*/,"");})' +
    '.abrirChamadoPorCodigo(document.getElementById("k").value,document.getElementById("t").value,document.getElementById("c").value);};<\/script>';
  h += '</div></body></html>';
  return HtmlService.createHtmlOutput(h).setTitle('Suporte - ' + nome).addMetaTag('viewport', 'width=device-width, initial-scale=1')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}


function paginaChamado_(tk) {
  var cli = null;
  try { cli = clientePorChamado_(tk); } catch (e) {}
  var nome = nomeProvedor_(), logo = logoDataUrl_();
  var css = 'body{margin:0;font-family:system-ui,Segoe UI,Roboto,Arial,sans-serif;background:#eef2f7;color:#0f172a}' +
    '.box{max-width:440px;margin:24px auto;background:#fff;border-radius:16px;padding:22px;box-shadow:0 6px 24px rgba(0,0,0,.08)}' +
    '.logo{max-width:220px;max-height:80px;display:block;margin:0 auto 10px}h2{text-align:center;margin:6px 0 14px}' +
    'label{display:block;margin:14px 0 6px;font-weight:600}textarea,input{width:100%;box-sizing:border-box;border:1px solid #cbd5e1;border-radius:10px;padding:12px;font:inherit}' +
    'button{margin-top:16px;width:100%;padding:14px;border:0;border-radius:12px;background:#2563eb;color:#fff;font-size:17px;font-weight:700}' +
    '.sub{color:#64748b;font-size:14px}.ok{background:#dcfce7;border-radius:12px;padding:14px;margin-top:14px}.er{color:#b91c1c;margin-top:12px}';
  var h = '<!DOCTYPE html><html><head><meta charset="utf-8"><base target="_top"><style>' + css + '</style></head><body><div class="box">' +
    (logo ? '<img class="logo" src="' + escHtml_(logo) + '" alt="">' : '') + '<h2>' + escHtml_(nome) + '</h2>';
  if (!cli) {
    h += '<p>Este link não vale mais. Fale com o provedor pelo WhatsApp.</p>';
  } else {
    var end = [cli['Endereço'], cli['Bairro']].filter(function (x) { return x; }).join(', ');
    h += '<div id="f"><p>Olá, <b>' + escHtml_(String(cli['Nome']).split(' ')[0]) + '</b>! Vamos abrir um chamado de suporte.</p>' +
      (end ? '<div class="sub">' + escHtml_(end) + '</div>' : '') +
      '<label>O que está acontecendo com a sua internet?</label><textarea id="t" rows="4" maxlength="800" placeholder="Ex.: sem internet desde a manhã, luz vermelha no aparelho"></textarea>' +
      '<label>Telefone para contato (se for outro)</label><input id="c" maxlength="40" inputmode="tel">' +
      '<button id="b">Pedir suporte</button><div id="e" class="er"></div></div><div id="r"></div>' +
      '<script>var TKC=' + JSON.stringify(String(tk)) + ';document.getElementById("b").onclick=function(){var b=this;b.disabled=true;b.textContent="Enviando...";' +
      'google.script.run.withSuccessHandler(function(m){document.getElementById("f").style.display="none";document.getElementById("r").innerHTML="<div class=ok>"+m.replace(/</g,"&lt;")+"</div>";})' +
      '.withFailureHandler(function(e){b.disabled=false;b.textContent="Pedir suporte";document.getElementById("e").textContent=String(e&&e.message||e).replace(/^Error:\\s*/,"");})' +
      '.abrirChamadoCliente(TKC,document.getElementById("t").value,document.getElementById("c").value);};<\/script>';
  }
  h += '</div></body></html>';
  return HtmlService.createHtmlOutput(h).setTitle('Suporte - ' + nome).addMetaTag('viewport', 'width=device-width, initial-scale=1')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}


/* ---------- Logotipo (link ou imagem enviada; fica no Google Drive do dono, sem ficar público) ---------- */


function pastaArquivos_() {
  var it = DriveApp.getFoldersByName('ProvedorIA - Arquivos');
  return it.hasNext() ? it.next() : DriveApp.createFolder('ProvedorIA - Arquivos');
}
function logoDataUrl_() {
  var c = CacheService.getScriptCache(), v = c.get('logo_v232');
  if (v !== null) return v === '-' ? '' : v;
  var r = '';
  try {
    var id = prop('logo_arquivo');
    if (id) { var b = DriveApp.getFileById(id).getBlob(); r = 'data:' + b.getContentType() + ';base64,' + Utilities.base64Encode(b.getBytes()); }
    else if (/^https:\/\/\S+$/.test(cfg_('logo_url'))) r = cfg_('logo_url');
    else r = LOGO_PADRAO;
  } catch (e) { r = LOGO_PADRAO; }
  if (r.length < 95000) c.put('logo_v232', r || '-', 21600);
  return r;
}
function salvarLogo(token, dataUrl) {
  exigir_(token, 'salvarLogo');
  if (!dataUrl) setProp_('logo_arquivo', '');
  else {
    var m = String(dataUrl).match(/^data:(image\/(png|jpeg|webp));base64,(.+)$/);
    if (!m) throw new Error('Envie uma imagem PNG ou JPG.');
    var bytes = Utilities.base64Decode(m[3]);
    if (bytes.length > 70000) throw new Error('A imagem é grande demais. Use uma de até 70 KB.');
    var f = pastaArquivos_().createFile(Utilities.newBlob(bytes, m[1], 'logo.' + (m[2] === 'jpeg' ? 'jpg' : m[2])));
    setProp_('logo_arquivo', f.getId());
  }
  historico_(dataUrl ? 'Trocou o logotipo' : 'Tirou o logotipo', 'Configurações', 'Logotipo', '');
  CacheService.getScriptCache().remove('logo_v232');
  return logoDataUrl_();
}


/* ---------- Instalação nova (cópia de venda): cria as abas da planilha vazia ---------- */


var BASE_PLANILHA = [{"aba": "Configurações", "valores": [["Nome do provedor", "__NOME__"], ["Dias de tolerância antes do bloqueio", 15], ["Dias de estoque que cada compra deve cobrir", 30], ["Pontos de risco por fatura vencida", 30], ["Pontos de risco por reparo nos últimos 90 dias", 20], ["Pontos de risco por cliente bloqueado", 20], ["Pontos a partir dos quais o risco é alto", 50], ["Pontos a partir dos quais o risco é médio", 25]], "notas": ["Como usar a planilha", "Títulos em azul-escuro: colunas que você preenche.", "Títulos em cinza: colunas calculadas automaticamente. Não digite nelas."]}, {"aba": "Planos", "cab": ["Plano", "Download (Mbps)", "Upload (Mbps)", "Valor mensal (R$)", "Tecnologia"], "f": {"F": "={\"Clientes ativos\";ARRAYFORMULA(IF(LEN(A2:A),COUNTIFS(Clientes!H2:H,A2:A,Clientes!K2:K,\"Ativo\")+COUNTIFS(Clientes!H2:H,A2:A,Clientes!K2:K,\"Bloqueado\"),\"\"))}", "G": "={\"Receita mensal (R$)\";ARRAYFORMULA(IF(LEN(A2:A),F2:F*D2:D,\"\"))}"}}, {"aba": "Equipamentos", "cab": ["Nome", "Tipo", "Fabricante", "Modelo", "IP de gerência", "Local / POP", "Status", "Última verificação", "Observações"], "f": {"J": "={\"Clientes ligados\";ARRAYFORMULA(IF(LEN(A2:A),COUNTIFS(Clientes!M2:M,A2:A,Clientes!K2:K,\"<>Cancelado\"),\"\"))}"}, "lista": {"B": ["OLT", "Roteador / Concentrador", "Switch", "Rádio", "Servidor", "Outro"], "G": ["Online", "Degradado", "Offline"]}, "datas": ["H"]}, {"aba": "Clientes", "cab": ["Nome", "CPF/CNPJ", "WhatsApp", "E-mail", "Endereço", "Bairro", "Cidade", "Plano", "Valor do plano (R$)", "Dia de vencimento", "Status", "Login PPPoE", "Equipamento", "Data de instalação", "Aceita mensagens", "Observações"], "f": {"I": "={\"Valor do plano (R$)\";ARRAYFORMULA(IF(LEN(A2:A),IFERROR(VLOOKUP(H2:H,Planos!A:D,4,FALSE),\"\"),\"\"))}", "Q": "={\"Faturas vencidas\";ARRAYFORMULA(IF(LEN(A2:A),COUNTIFS(Faturas!B2:B,A2:A,Faturas!I2:I,\"Vencida\"),\"\"))}", "R": "={\"Valor em atraso (R$)\";MAP(A2:A,LAMBDA(n,IF(LEN(n),SUMIFS(Faturas!C2:C,Faturas!B2:B,n,Faturas!I2:I,\"Vencida\"),\"\")))}", "S": "={\"Reparos nos últimos 90 dias\";ARRAYFORMULA(IF(LEN(A2:A),COUNTIFS('Ordens de serviço'!B2:B,A2:A,'Ordens de serviço'!C2:C,\"Reparo\",'Ordens de serviço'!F2:F,\">=\"&(TODAY()-90)),\"\"))}", "T": "={\"Pontos de risco\";ARRAYFORMULA(IF(LEN(A2:A),Q2:Q*'Configurações'!$B$6+S2:S*'Configurações'!$B$7+(K2:K=\"Bloqueado\")*'Configurações'!$B$8,\"\"))}", "U": "={\"Risco de perder o cliente\";ARRAYFORMULA(IF(LEN(A2:A),IF(T2:T>='Configurações'!$B$9,\"Alto\",IF(T2:T>='Configurações'!$B$10,\"Médio\",\"Baixo\")),\"\"))}", "V": "={\"Ação sugerida\";ARRAYFORMULA(IF(LEN(A2:A),IF(R2:R>0,\"Cobrar e oferecer acordo ou PIX\",IF(S2:S>=2,\"Visita técnica preventiva e ligação\",IF(U2:U<>\"Baixo\",\"Ligar e perguntar se está satisfeito\",\"Nenhuma\"))),\"\"))}"}, "lista": {"K": ["Ativo", "Bloqueado", "Suspenso", "Cancelado", "Prospecto"], "O": ["Sim", "Não"]}, "ref": {"H": "Planos", "M": "Equipamentos"}, "datas": ["N"]}, {"aba": "Faturas", "cab": ["Competência (mês/ano)", "Cliente", "Valor (R$)", "Vencimento", "Pago em", "Valor pago (R$)", "Forma de pagamento", "Cancelada"], "f": {"I": "={\"Situação\";ARRAYFORMULA(IF(LEN(B2:B),IF(H2:H=\"Sim\",\"Cancelada\",IF(LEN(E2:E),\"Paga\",IF(D2:D<TODAY(),\"Vencida\",\"A vencer\"))),\"\"))}", "J": "={\"Dias em atraso\";ARRAYFORMULA(IF(I2:I=\"Vencida\",TODAY()-D2:D,\"\"))}", "K": "={\"WhatsApp\";ARRAYFORMULA(IF(LEN(B2:B),IFERROR(VLOOKUP(B2:B,Clientes!A:C,3,FALSE),\"\"),\"\"))}", "L": "={\"Cobrar pelo WhatsApp\";ARRAYFORMULA(IF((I2:I=\"Vencida\")*LEN(K2:K),HYPERLINK(\"https://wa.me/55\"&REGEXREPLACE(K2:K&\"\",\"\\D\",\"\")&\"?text=\"&ENCODEURL(\"Olá, \"&B2:B&\"! Sua fatura de R$ \"&FIXED(C2:C,2)&\" venceu em \"&TEXT(D2:D,\"dd/mm/yyyy\")&\". Posso te enviar o PIX para pagamento?\"),\"Enviar cobrança\"),\"\"))}", "M": "={\"Mês do pagamento\";ARRAYFORMULA(IF(LEN(E2:E),TEXT(E2:E,\"mm/yyyy\"),\"\"))}"}, "lista": {"G": ["PIX", "Boleto", "Cartão", "Dinheiro", "Transferência"], "H": ["Sim"]}, "ref": {"B": "Clientes"}, "datas": ["D", "E"]}, {"aba": "Ordens de serviço", "cab": ["Nº", "Cliente", "Tipo", "Prioridade", "Status", "Data de abertura", "Agendada para", "Técnico", "Descrição do problema", "Solução aplicada", "Concluída em"], "f": {"A": "={\"Nº\";ARRAYFORMULA(IF(LEN(B2:B)+LEN(I2:I),ROW(B2:B)-1,\"\"))}", "L": "={\"Dias em aberto\";ARRAYFORMULA(IF(LEN(F2:F)*(E2:E<>\"Concluída\")*(E2:E<>\"Cancelada\"),TODAY()-F2:F,\"\"))}", "M": "={\"Pontuação de prioridade\";ARRAYFORMULA(IF(LEN(L2:L),IF(D2:D=\"Urgente\",50,IF(D2:D=\"Alta\",30,IF(D2:D=\"Normal\",15,0)))+IF(L2:L*3>25,25,L2:L*3)+IF(C2:C=\"Reparo\",15,IF(C2:C=\"Instalação\",10,0)),\"\"))}", "N": "={\"Bairro\";ARRAYFORMULA(IF(LEN(B2:B),IFERROR(VLOOKUP(B2:B,Clientes!A:F,6,FALSE),\"\"),\"\"))}", "O": "={\"WhatsApp do cliente\";ARRAYFORMULA(IF(LEN(B2:B),IFERROR(VLOOKUP(B2:B,Clientes!A:C,3,FALSE),\"\"),\"\"))}"}, "lista": {"C": ["Instalação", "Reparo", "Mudança de endereço", "Troca de plano", "Retirada", "Outro"], "D": ["Urgente", "Alta", "Normal", "Baixa"], "E": ["Aberta", "Agendada", "Em andamento", "Concluída", "Cancelada"]}, "ref": {"B": "Clientes"}, "datas": ["F", "G", "K"]}, {"aba": "Estoque", "cab": ["Código", "Produto", "Categoria", "Unidade", "Estoque mínimo", "Custo unitário (R$)"], "f": {"G": "={\"Entradas\";MAP(A2:A,LAMBDA(c,IF(LEN(c),SUMIFS('Movimentações'!E2:E,'Movimentações'!C2:C,c,'Movimentações'!B2:B,\"Entrada\")+SUMIFS('Movimentações'!E2:E,'Movimentações'!C2:C,c,'Movimentações'!B2:B,\"Devolução\"),\"\")))}", "H": "={\"Saídas\";MAP(A2:A,LAMBDA(c,IF(LEN(c),SUMIFS('Movimentações'!E2:E,'Movimentações'!C2:C,c,'Movimentações'!B2:B,\"Saída\")+SUMIFS('Movimentações'!E2:E,'Movimentações'!C2:C,c,'Movimentações'!B2:B,\"Comodato\"),\"\")))}", "I": "={\"Ajustes\";MAP(A2:A,LAMBDA(c,IF(LEN(c),SUMIFS('Movimentações'!E2:E,'Movimentações'!C2:C,c,'Movimentações'!B2:B,\"Ajuste\"),\"\")))}", "J": "={\"Saldo atual\";ARRAYFORMULA(IF(LEN(A2:A),G2:G-H2:H+I2:I,\"\"))}", "K": "={\"Situação\";ARRAYFORMULA(IF(LEN(A2:A),IF(J2:J<=0,\"Zerado\",IF(J2:J<=E2:E,\"Comprar\",\"OK\")),\"\"))}", "L": "={\"Saídas nos últimos 90 dias\";MAP(A2:A,LAMBDA(c,IF(LEN(c),SUMIFS('Movimentações'!E2:E,'Movimentações'!C2:C,c,'Movimentações'!B2:B,\"Saída\",'Movimentações'!A2:A,\">=\"&(TODAY()-90))+SUMIFS('Movimentações'!E2:E,'Movimentações'!C2:C,c,'Movimentações'!B2:B,\"Comodato\",'Movimentações'!A2:A,\">=\"&(TODAY()-90)),\"\")))}", "M": "={\"Dias até acabar\";ARRAYFORMULA(IF(LEN(A2:A)*(L2:L>0),ROUND(J2:J/(L2:L/90)),\"\"))}", "N": "={\"Comprar (quantidade sugerida)\";ARRAYFORMULA(IF(LEN(A2:A),IF(ROUNDUP(L2:L/90*'Configurações'!$B$5+E2:E-J2:J)>0,ROUNDUP(L2:L/90*'Configurações'!$B$5+E2:E-J2:J),0),\"\"))}", "O": "={\"Valor em estoque (R$)\";ARRAYFORMULA(IF(LEN(A2:A),J2:J*F2:F,\"\"))}"}}, {"aba": "Movimentações", "cab": ["Data", "Tipo", "Código do produto", "", "Quantidade", "Cliente", "Serial / MAC", "Responsável", "Fornecedor / nota fiscal", "Observação"], "f": {"D": "={\"Produto\";ARRAYFORMULA(IF(LEN(C2:C),IFERROR(VLOOKUP(C2:C,Estoque!A:B,2,FALSE),\"Código não cadastrado\"),\"\"))}"}, "lista": {"B": ["Entrada", "Saída", "Comodato", "Devolução", "Ajuste"]}, "ref": {"C": "Estoque", "F": "Clientes"}, "datas": ["A"]}, {"aba": "Despesas", "cab": ["Descrição", "Categoria", "Valor (R$)", "Vencimento", "Pago em"], "f": {"F": "={\"Situação\";ARRAYFORMULA(IF(LEN(A2:A),IF(LEN(E2:E),\"Paga\",IF(D2:D<TODAY(),\"Vencida\",\"A pagar\")),\"\"))}", "G": "={\"Mês\";ARRAYFORMULA(IF(LEN(A2:A),TEXT(IF(LEN(E2:E),E2:E,D2:D),\"mm/yyyy\"),\"\"))}"}, "lista": {"B": ["Link / Trânsito", "Salários", "Aluguel de poste", "Energia", "Material", "Impostos", "Veículos", "Outros"]}, "datas": ["D", "E"]}];


function criarPlanilhaBase_() {
  var ss = planilha_(), criadas = [];
  BASE_PLANILHA.forEach(function (b) {
    if (ss.getSheetByName(b.aba)) return;
    var sh = ss.insertSheet(b.aba);
    criadas.push(b.aba);
    if (b.aba === 'Configurações') {
      sh.getRange('A1').setValue('Configurações').setFontWeight('bold').setFontSize(14);
      sh.getRange(3, 1, b.valores.length, 2).setValues(b.valores.map(function (v) { return [v[0], v[1] === '__NOME__' ? NOME_INICIAL : v[1]]; }));
      sh.getRange(3, 1, b.valores.length, 1).setFontWeight('bold');
      sh.getRange(12, 1, b.notas.length, 1).setValues(b.notas.map(function (n) { return [n]; }));
      sh.getRange('A12').setFontWeight('bold');
      sh.setColumnWidth(1, 360); sh.setColumnWidth(2, 180);
      return;
    }
    sh.getRange(1, 1, 1, b.cab.length).setValues([b.cab]).setBackground('#1e3a5f').setFontColor('#ffffff').setFontWeight('bold');
    (b.datas || []).forEach(function (col) { sh.getRange(col + '2:' + col).setNumberFormat('dd/mm/yyyy'); });
    Object.keys(b.lista || {}).forEach(function (col) {
      sh.getRange(col + '2:' + col).setDataValidation(SpreadsheetApp.newDataValidation().requireValueInList(b.lista[col], true).setAllowInvalid(b.aba === 'Movimentações').build());
    });
    sh.setFrozenRows(1);
  });
  BASE_PLANILHA.forEach(function (b) {
    if (criadas.indexOf(b.aba) < 0) return;
    var sh = ss.getSheetByName(b.aba);   // fórmulas só depois de todas as abas existirem
    Object.keys(b.f || {}).forEach(function (col) { sh.getRange(col + '1').setFormula(b.f[col]).setBackground('#6b7280').setFontColor('#ffffff').setFontWeight('bold'); });
    Object.keys(b.ref || {}).forEach(function (col) {
      var alvo = ss.getSheetByName(b.ref[col]);
      if (alvo) ss.getSheetByName(b.aba).getRange(col + '2:' + col).setDataValidation(SpreadsheetApp.newDataValidation().requireValueInRange(alvo.getRange('A2:A'), true).setAllowInvalid(true).build());
    });
  });
  ss.getSheets().forEach(function (sh) {
    var n = sh.getName();
    if (['Página1', 'Planilha1', 'Sheet1', 'Página 1'].indexOf(n) >= 0 && sh.getLastRow() === 0 && ss.getSheets().length > 1) ss.deleteSheet(sh);
  });
  return criadas;
}


/* ============================== Tela (gerada de Index.html) ============================== */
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
  garantirAba_('Compras');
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
  var s = exigir_(token, 'registrarCompra');
  c = c || {};
  var o = validarCompra_(c);
  var quem = s.n;
  return comTrava_(function () {
    var foto = salvarFoto_(c.foto, 'nota-' + Utilities.formatDate(agora_(), FUSO, 'yyyyMMdd-HHmmss'));
    var id = gravarCompra_(o, quem, 'Lançada', foto);
    var r = efetivarCompra_(id, o, '', quem + ' (' + s.f + ')', c.despesa !== false && c.despesa !== 'nao');
    gravarObjeto_('Compras', linhaCompra_(id)._linha, { 'Conferido por': 'Lançada por ' + quem, 'Protocolos': r.protocolos, 'Despesa lançada': r.despesa });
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
  var s = exigir_(token, 'conferirCompra');
  return comTrava_(function () {
    var c = linhaCompra_(id);
    if (c['Situação'] !== 'A conferir') throw new Error('Esta compra já foi ' + String(c['Situação']).toLowerCase() + '.');
    var tec = String(c['Quem comprou']).replace(/^Técnico:\s*/, '');
    if (!aprovar) {
      if (String(resposta || '').trim().length < 5) throw new Error('Diga o motivo da recusa.');
      gravarObjeto_('Compras', c._linha, { 'Situação': 'Recusada', 'Conferido por': s.n, 'Resposta': resposta });
      registrar_('Compra recusada', id + ' — ' + resposta);
      return 'Compra ' + id + ' recusada.';
    }
    var o = JSON.parse(prop('compra_dados_' + id) || 'null');
    if (!o) throw new Error('Dados da compra não encontrados.');
    var r = efetivarCompra_(id, o, tec, s.n + ' (' + s.f + ')', lancarDespesa !== false);
    gravarObjeto_('Compras', c._linha, { 'Situação': 'Conferida', 'Conferido por': s.n, 'Resposta': resposta || '', 'Protocolos': r.protocolos, 'Despesa lançada': r.despesa });
    registrar_('Compra conferida', id + ' — ' + tec);
    return 'Compra ' + id + ' conferida' + (r.protocolos ? '. Material no nome de ' + tec + ' (' + r.protocolos + ')' : '') + (r.despesa ? '. Lançada nas despesas' : '') + '.';
  });
}

/** IA lê a foto da nota e sugere loja, número, valor e itens (precisa da chave da IA). */
function lerNotaComIA(token, foto) {
  var ok = false;
  try { exigir_(token, 'registrarCompra'); ok = true; } catch (e) {}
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


function paginaHtml_() {
  return `<!DOCTYPE html>
<html lang="pt-BR">
<head>
<base target="_top">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Internet a Jato - SILVERIOTECH</title>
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
#credito{position:fixed;right:10px;bottom:6px;font-size:11px;color:var(--mt);opacity:.8;pointer-events:none;z-index:1}
.feed div{padding:6px 0;border-bottom:1px dashed var(--bd);font-size:13px}.feed small{color:var(--mt)}
@media(max-width:820px){#app{flex-direction:column}#menu{width:auto;height:auto;position:static;display:flex;overflow-x:auto;gap:4px;padding:8px}#menu h1{display:none}#menu{align-items:center}#menu a{white-space:nowrap}#menu .mst{display:none}.g4{grid-template-columns:repeat(2,1fr)}.kpi .n{font-size:20px}#main{padding:12px}.gs{grid-template-columns:repeat(2,1fr)}.f2{grid-template-columns:1fr}}
.logobox{background:#fff;border-radius:12px;padding:10px;text-align:center;margin-bottom:12px}.logobox img{max-width:100%;max-height:72px;vertical-align:middle}
.menu-logo{margin:0 4px 10px;padding:6px}.menu-logo img{max-height:46px}
.etqs{display:grid;grid-template-columns:repeat(auto-fill,minmax(170px,1fr));gap:8px}.etq{background:#fff;color:#111;border-radius:8px;padding:8px;text-align:center;font-size:12px;border:1px dashed #999}.etq img{max-width:100%}.etq .sub{color:#444}.etl{max-height:28px;display:block;margin:0 auto 4px}
textarea[readonly]{font-family:ui-monospace,Consolas,monospace;font-size:12px}
@media print{body.imprimindo #app,body.imprimindo #login,body.imprimindo #toast,body.imprimindo #credito,body.imprimindo .noprint,body.imprimindo #mc>h3{display:none!important}body.imprimindo{background:#fff}body.imprimindo #modal{position:static;display:block!important;background:none;padding:0}body.imprimindo #modal .card{max-height:none;width:auto;border:0;background:#fff;padding:0}.etq{break-inside:avoid}}
@media(max-width:820px){.menu-logo{display:none}}
:root{--bg:#f3f7fc;--pn:#ffffff;--pn2:#eaf1fa;--bd:#c9d7ea;--tx:#0f2445;--mt:#5b6f8f;--az:#0096d6;--vd:#15803d;--am:#b45309;--rx:#7e22ce}
#menu{background:#0a2a5c;color:#fff}#menu a{color:#dbe8fb}#menu a.at{background:#0096d6;color:#fff}#menu a:hover{background:#123b7a}#menu h1 b{color:#4cc9f5}#menu .mst{color:#b9cbe6}
input,select,textarea{background:#fff;color:#0f2445}tr:hover td{background:#e6f2fb}a{color:#0077b6}
.gs div,.barra{background:#eaf1fa}#toast{background:#fff;color:#0f2445}
.ok{background:#dcfce7;border-color:#86efac}.al{background:#fef3c7;border-color:#fcd34d}.er{background:#fee2e2;border-color:#fca5a5;color:#b91c1c}
body.modo-tec #login{max-width:640px}
.modo-tec button{min-height:46px;font-size:16px;padding:10px 14px;border-radius:10px}.modo-tec button.pq{min-height:40px;font-size:14px}
.modo-tec a.chip{display:inline-flex;align-items:center;min-height:44px;padding:0 14px;font-size:15px}
.modo-tec input,.modo-tec select,.modo-tec textarea{font-size:16px;min-height:46px}.modo-tec label{font-size:15px}
.tec-acoes{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:10px}.tec-acoes .lg{grid-column:1/-1}.tec-acoes button{width:100%}
button.lg{min-height:54px;font-size:17px;font-weight:700}
.tec-os{padding:12px 0;border-bottom:1px solid var(--bd)}.tec-cli{font-size:17px;font-weight:600;margin:4px 0}
.tec-ok{margin-top:8px;padding:8px 10px;border-radius:8px;background:#dcfce7;color:#14532d;font-size:14px}
.tec-av{margin-top:8px;padding:8px 10px;border-radius:8px;background:#fef3c7;color:#78350f;font-size:14px}
.tec-erro{margin-top:10px;color:#b91c1c;font-weight:600}
.opcoes{display:flex;flex-wrap:wrap;gap:8px}.opcoes .op{background:#fff;border:1px solid var(--bd);color:var(--tx);min-height:46px;font-size:15px;padding:8px 12px;border-radius:10px}.opcoes .op.sel{background:#0a2a5c;color:#fff;border-color:#0a2a5c}
.passo{display:flex;gap:8px;align-items:center}.passo button{width:56px;min-height:50px;font-size:22px;font-weight:700}.passo input{width:110px;text-align:center;font-size:20px;min-height:50px}
.fotobtn{width:100%;min-height:54px;font-size:17px;font-weight:600;background:#eaf1fa;border:1px dashed #0096d6;color:#0a2a5c}
.fotoprev img{max-width:100%;max-height:220px;border-radius:10px;margin-top:8px;display:block}
.tec-ser{display:flex;align-items:center;gap:10px;padding:10px;border:1px solid var(--bd);border-radius:10px;margin:6px 0;color:var(--tx);font-size:16px}.tec-ser input{width:22px;height:22px;min-height:0}
@media(max-width:640px){body.modo-tec #modal{padding:0;align-items:stretch}body.modo-tec #modal .card{width:100%;max-height:none;min-height:100%;border-radius:0}}
.hfil{display:grid;grid-template-columns:repeat(4,1fr) 2fr;gap:0 12px}.hmud{font-size:12px;color:var(--mt);max-width:420px}
@media(max-width:820px){.hfil{grid-template-columns:1fr 1fr}}
.etq-cod{margin-top:6px;font-size:12px;text-align:left}.qrsvg{width:100%;height:auto;display:block;margin:0 auto}.etq .qrsvg{max-width:150px;margin:4px auto}.etq-prov{font-weight:700;font-size:13px}.etq-fone{font-size:15px;font-weight:800;margin-top:4px}.etq-eq{margin-top:6px;font-size:12px;text-align:left}.etq-eq b{font-size:14px;letter-spacing:1px}.etq-linha{border-bottom:1px solid #111;height:22px}
.cod-cli{font-family:ui-monospace,Consolas,monospace;font-weight:700;letter-spacing:2px;color:var(--tx)}
.pgest{margin-bottom:6px}.pg-card{padding:18px}.pg-card .pg-r{font-size:13px;color:var(--mt);text-transform:uppercase;letter-spacing:.5px;font-weight:600}
.pg-card .pg-n{font-size:40px;font-weight:800;line-height:1.15;margin:6px 0 4px}.pg-ir{cursor:pointer}.pg-ir:hover{border-color:var(--az)}
.pg-tit{margin:18px 2px 8px;font-size:14px;color:var(--mt);text-transform:uppercase;letter-spacing:.5px}
@media (max-width:700px){.pg-card .pg-n{font-size:32px}}
.lm-busca input,.lm-leitor input{width:100%;min-height:46px;font-size:16px}.lm-leitor{display:grid;gap:8px;margin-top:8px}.lm-lista{max-height:52vh;overflow:auto;border:1px solid #d7dde4;border-radius:10px;margin-top:6px;background:#fff}.lm-cat{background:#eef2f6;font-weight:700;padding:8px 12px;position:sticky;top:0}.lm-item{padding:10px 12px;border-top:1px solid #eef1f4;display:grid;grid-template-columns:1fr auto;gap:8px;align-items:center}.lm-item.on{background:#e8f3ff}.lm-marca{display:flex;gap:10px;align-items:center;margin:0;cursor:pointer}.lm-marca input{width:26px;height:26px;flex:none}.lm-qtd{display:flex;gap:6px;align-items:center}.lm-qtd input{width:76px;min-height:42px;font-size:16px;text-align:center}.lm-s{grid-column:1/-1}
.marca-st{margin:4px 6px 16px;line-height:0}.marca-st svg{height:32px;width:auto;max-width:100%;display:block}.marca-st-login{line-height:0}.marca-st-login svg{height:40px;width:auto;max-width:100%;display:block}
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
<div id="credito">Desenvolvido por SILVERIOTECH</div>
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
  caixaLogin(marcaLogin() + '<div class="vazio">Carregando…</div>');
  api('situacaoAcesso').then(function (s) {
    SIT = s;
    if (!s.temGestor) return telaPrimeiroGestor();
    caixaLogin(marcaLogin(MODO === 'tecnico' ? 'App do técnico' : '') +
      '<label>Seu e-mail</label><input id="le1" type="email" autocomplete="username" autofocus><label>Sua senha</label><input id="le2" type="password" autocomplete="current-password">' +
      '<div style="margin-top:14px"><button class="pri" id="be" style="width:100%;padding:11px">Entrar</button></div><div id="le" style="color:#f87171;margin-top:10px"></div>' +
      '<div class="lin" style="justify-content:space-between;margin-top:14px"><a href="javascript:void 0" onclick="telaCadastro()">Criar meu cadastro</a><a href="javascript:void 0" onclick="telaEsqueci()">Esqueci a senha</a></div>' +
      (s.loginPin ? '<div style="margin-top:14px" class="sub"><a href="javascript:void 0" onclick="appTecnicoPin()">Técnico: entrar com nome e PIN</a></div>' : '') +
      '<div class="sub" style="margin-top:14px">Cada pessoa entra com o próprio e-mail e a própria senha.</div>');
    function vai() {
      $('#le').textContent = ''; botaoOcupado($('#be'), 'Entrando…');
      api('entrar', $('#le1').value.trim(), $('#le2').value).then(entrou).catch(function (e) { erroLogin(e); botaoOcupado($('#be')); });
    }
    $('#be').onclick = vai; $('#login').onkeydown = function (e) { if (e.key === 'Enter') vai(); };
  }).catch(function (e) { caixaLogin('Não consegui falar com o sistema: ' + esc(e.message) + '<br><br><button onclick="location.reload()">Tentar de novo</button>'); });
}


function sairLocal() { TK = ''; D = null; try { sessionStorage.removeItem('ptk'); } catch (e) {} clearInterval(TIMER); telaLogin(); }


function sair() { api('sair', TK).finally(sairLocal); }


/* ---------------- Carregamento ---------------- */
function iniciar() {
  document.body.classList.remove('modo-tec'); $('#login').onclick = null;
  $('#login').style.display = 'none'; $('#app').style.display = 'flex';
  $('#main').innerHTML = '<div class="vazio">Carregando dados da planilha…</div>';
  recarregar().then(function () { if (D) ir(location.hash.slice(1) || 'painel'); });
  clearInterval(TIMER);
  TIMER = setInterval(function () {
    var livre = !$('#modal').style.display || $('#modal').style.display === 'none';
    if (livre && D && (PAG === 'os' || PAG === 'painel' || Date.now() - ULT > 120000)) recarregar().then(function () { desenhar(true); });
  }, 45000);
}


var ULT = 0;
function recarregar() { return apiT('carregarTudo').then(function (d) { D = d; ULT = Date.now(); menu(); }).catch(function (e) { toast('Erro: ' + e.message, 6000); }); }


var PAGS = [
  ['painel', 'Painel'], ['rede', 'Rede / RBs'], ['incidentes', 'Incidentes'], ['assistente', 'Assistente'],
  ['clientes', 'Clientes'], ['faturas', 'Financeiro'], ['os', 'Ordens de serviço'], ['estoque', 'Estoque'],
  ['carros', 'Carros'], ['comunicacao', 'Comunicação'], ['copiloto', 'Copiloto IA'], ['usuarios', 'Usuários'], ['historico', 'Histórico'], ['ixc', 'Integração IXC'], ['config', 'Configurações']
];


function menu() {
  var inc = D.incidentes.filter(function (i) { return i['Status'] === 'Aberto'; }).length;
  var off = D.rbs.filter(function (r) { return r['Status'] && r['Status'] !== 'Online'; }).length;
  var osa = osAbertas().length;
  var pend = (D.usuarios || []).filter(function (u) { return u['Situação'] === 'Aguardando aprovação'; }).length;
  var b = { incidentes: inc, rede: off, os: osa, usuarios: pend, faturas: (D.paraBloquear || []).length, estoque: (D.pedidos || []).filter(function (p) { return p['Situação'] === 'Pendente'; }).length + (D.compras || []).filter(function (c) { return c['Situação'] === 'A conferir'; }).length + (D.alertasEstoque || []).filter(function (a) { return a.nivel === 'er'; }).length };
  $('#menu').innerHTML = (D.logo ? '<div class="logobox menu-logo"><img src="' + esc(D.logo) + '" alt=""></div>' : '') + '<h1 class="marca-st" role="img" aria-label="SILVERIOTECH">' + LOGO_ST_ESCURO + '</h1>' + PAGS.filter(function (p) { return pode(p[0]); }).map(function (p) {
    return '<a href="#' + p[0] + '" class="' + (PAG === p[0] ? 'at' : '') + '">' + p[1] + (b[p[0]] ? '<span class="bdg">' + b[p[0]] + '</span>' : '') + '</a>';
  }).join('') + '<div style="margin-top:18px;padding:0 8px" class="sub mst">' + esc(D.nome) + '<br>' + esc(D.usuario) + ' · ' + esc(D.funcao) + '<br>' + (D.automacao ? 'Vigia 24h ligado' : 'Vigia 24h desligado') +
    (ehGestor() ? '<br>' + (D.ia ? 'IA ligada' : 'IA em modo regras') : '') + '<br><br><div class="lin"><button class="pq" onclick="minhaSenha()">Minha senha</button><button class="pq" onclick="sair()">Sair</button></div></div>';
}


window.onhashchange = function () { ir(location.hash.slice(1)); };
// v2.2: no Apps Script a tela roda dentro de um quadro com <base target="_top">, então um link "#pagina"
// tentava abrir o endereço interno do Google na janela inteira e o sistema travava.
// Agora os links do menu e do painel trocam de tela aqui mesmo, sem sair da página.
document.addEventListener('click', function (e) {
  var a = e.target && e.target.closest ? e.target.closest('a[href^="#"]') : null;
  if (!a || a.target === '_blank') return;
  e.preventDefault();
  var p = a.getAttribute('href').slice(1);
  if (p && MODO !== 'tecnico') ir(p);
});
function ir(p) { if (!D) return; PAG = pode(p) ? p : 'painel'; if (PAG === 'historico') HIST.quando = 0; if (PAG === 'carros') { CARROS.r = null; CARROS.erro = ''; } menu(); desenhar(); if (Date.now() - ULT > 15000) recarregar().then(function () { desenhar(true); }); }


function desenhar(silencioso) { if (!D) return; var y = window.scrollY; PAGINAS[PAG](); if (silencioso) window.scrollTo(0, y); }
function topo(t, s, botoes) { return '<div class="topo"><div><h2>' + t + '</h2><div class="sub">' + (s || '') + '</div></div><div class="lin">' + (botoes || '') + '</div></div>'; }
function chipStatus(s) {
  var m = { 'Online': 'ok', 'Ativo': 'ok', 'Paga': 'ok', 'Concluída': 'ok', 'Resolvido': 'ok', 'OK': 'ok', 'A vencer': 'nt', 'Aberta': 'al', 'Em andamento': 'al', 'Instável': 'al', 'Comprar': 'al', 'Baixo': 'ok', 'Médio': 'al',
    'Fora do ar': 'er', 'Offline': 'er', 'Vencida': 'er', 'Bloqueado': 'er', 'Aberto': 'er', 'Alto': 'er', 'Crítica': 'er', 'Alta': 'al', 'Urgente': 'er', 'Cancelado': 'nt', 'Cancelada': 'nt', 'Média': 'al',
    'Normal': 'nt', 'Agendada': 'nt', 'Pegou a OS': 'al', 'A caminho': 'al', 'No cliente': 'ok', 'Devolvida': 'er', 'Aguardando aprovação': 'al', 'Zerado': 'er' };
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
  var g = ehGestor(), cli = D.clientes, at = cli.filter(function (c) { return c['Status'] === 'Ativo'; });
  var mrr = at.reduce(function (a, c) { return a + num(c['Valor do plano (R$)']); }, 0);
  var venc = D.faturas.filter(function (f) { return f['Situação'] === 'Vencida'; });
  var mes = mesAtual();
  var recebido = D.faturas.filter(function (f) { return f['Mês do pagamento'] === mes; }).reduce(function (a, f) { return a + num(f['Valor pago (R$)']); }, 0);
  var desp = D.despesas.filter(function (d) { return d['Mês'] === mes && d['Situação'] === 'Paga'; }).reduce(function (a, d) { return a + num(d['Valor (R$)']); }, 0);
  var incAb = D.incidentes.filter(function (i) { return i['Status'] === 'Aberto'; });
  var osAb = osAbertas();
  var ppp = D.rbs.reduce(function (a, r) { return a + num(r['Clientes PPPoE']); }, 0);
  var rbOn = D.rbs.filter(function (r) { return r['Status'] === 'Online'; }).length;
  var atencao = [];
  var pend = (D.usuarios || []).filter(function (u) { return u['Situação'] === 'Aguardando aprovação'; });
  if (pend.length) atencao.push('' + pend.length + ' cadastro(s) esperando sua aprovação — <a href="#usuarios">aprovar</a>');
  if ((D.paraBloquear || []).length) atencao.push('' + D.paraBloquear.length + ' cliente(s) passaram da tolerância e estão marcados para bloquear — <a href="#faturas">confirmar</a>');
  var chamados = osAb.filter(function (o) { return /^\\[Chamado do cliente\\]/.test(String(o['Descrição do problema'])) && !o['Técnico']; });
  if (chamados.length && pode('os')) atencao.push('' + chamados.length + ' chamado(s) aberto(s) pelos clientes sem técnico — <a href="#os">ver</a>');
  incAb.forEach(function (i) { atencao.push('<b>' + esc(i['RB']) + '</b>: ' + esc(i['Tipo']) + ' — ' + esc(i['Descrição'])); });
  D.rbs.filter(function (r) { return r['Status'] && r['Status'] !== 'Online'; }).forEach(function (r) { atencao.push('RB <b>' + esc(r['Nome']) + '</b> está ' + esc(r['Status'])); });
  if (venc.length) atencao.push('' + venc.length + ' faturas vencidas (' + brl(venc.reduce(function (a, f) { return a + num(f['Valor (R$)']); }, 0)) + ') — <a href="#faturas">cobrar</a>');
  if (pode('estoque')) D.estoque.filter(function (e) { return num(e['Comprar (quantidade sugerida)']) > 0; }).forEach(function (e) { atencao.push('Comprar ' + esc(e['Comprar (quantidade sugerida)']) + ' ' + esc(e['Unidade']) + ' de <b>' + esc(e['Produto']) + '</b> (saldo ' + esc(e['Saldo atual']) + ')'); });
  var risco = cli.filter(function (c) { return c['Risco de perder o cliente'] === 'Alto' && c['Status'] !== 'Cancelado'; });
  if (risco.length && pode('clientes')) atencao.push('' + risco.length + ' clientes com risco alto de cancelar — <a href="#clientes">ver</a>');
  if (osAb.length) atencao.push('' + osAb.length + ' ordens de serviço em aberto — <a href="#os">ver</a>');
  if (pode('estoque')) (D.alertasEstoque || []).forEach(function (a) { atencao.push((a.nivel === 'er' ? '' : '') + esc(a.texto) + ' — <a href="#estoque">estoque</a>'); });
  var pedPend = (D.pedidos || []).filter(function (p) { return p['Situação'] === 'Pendente'; }).length;
  if (pedPend && pode('estoque')) atencao.push('' + pedPend + ' pedidos de material dos técnicos esperando — <a href="#estoque" onclick="EST_ABA=\\'pedidos\\'">ver</a>');
  var campo_ = osAb.filter(function (o) { return o['Técnico'] && o['Etapa do técnico'] && o['Etapa do técnico'] !== 'Devolvida'; });
  var kpis = g ? kpi('Clientes ativos', at.length, cli.length + ' cadastrados') + kpi('Receita mensal', brl(mrr), 'planos ativos') +
    kpi('Recebido no mês', brl(recebido), 'despesas pagas ' + brl(desp)) + kpi('Em atraso', brl(venc.reduce(function (a, f) { return a + num(f['Valor (R$)']); }, 0)), venc.length + ' faturas', venc.length ? 'var(--vm)' : '')
    : kpi('Clientes ativos', at.length, cli.length + ' cadastrados') + kpi('OS em aberto', osAb.length, campo_.length + ' com técnico em campo');
  if (D.rbs.length || g) kpis += kpi('Clientes conectados', ppp, 'PPPoE nas RBs') + kpi('RBs online', rbOn + '/' + D.rbs.length, D.automacao ? 'vigiadas a cada 5 min' : 'vigia desligado', rbOn < D.rbs.length ? 'var(--vm)' : 'var(--vd)') +
    kpi('Incidentes abertos', incAb.length, '', incAb.length ? 'var(--vm)' : 'var(--vd)');
  if (g) kpis += kpi('OS em aberto', osAb.length, campo_.length + ' com técnico em campo');
  $('#main').innerHTML = topo('Painel', esc(D.nome) + ' · ' + esc(D.usuario) + ' (' + esc(D.funcao) + ') · atualizado ' + esc(D.agora), '<button onclick="acao(Promise.resolve(),\\'Atualizado\\')">Atualizar</button>') +
    (g ? blocoPainelGestor() + '<h3 class="pg-tit">Visão geral</h3>' : '') +
    '<div class="grid g4">' + kpis + '</div>' +
    '<div class="grid g2" style="margin-top:12px"><div class="card"><h3>O que precisa de atenção agora</h3>' + (atencao.length ? '<div class="feed">' + atencao.map(function (a) { return '<div>' + a + '</div>'; }).join('') + '</div>' : '<div class="vazio">Tudo tranquilo </div>') + '</div>' +
    '<div class="card"><h3>Técnicos em campo</h3>' + (campo_.length ? campo_.map(function (o) {
      return '<div class="lin" style="justify-content:space-between;padding:6px 0;border-bottom:1px solid var(--bd)"><span><b>' + esc(o['Técnico']) + '</b> · OS ' + esc(o['Nº']) + ' ' + esc(o['Cliente']) + ' <span class="sub">' + esc(o['Bairro']) + '</span></span><span>' + chipStatus(o['Etapa do técnico']) + ' ' + ligar((D.tecFones || {})[o['Técnico']], 'Ligar') + '</span></div>';
    }).join('') : '<div class="vazio">Nenhum técnico com OS em andamento agora.</div>') +
    (D.rbs.length ? '<h3 style="margin-top:16px">Rede</h3>' + D.rbs.map(function (r) { return '<div class="lin" style="justify-content:space-between;padding:6px 0;border-bottom:1px solid var(--bd)"><span><b>' + esc(r['Nome']) + '</b> <span class="sub">' + esc(r['Local / POP']) + '</span></span><span>' + chipStatus(r['Status'] || 'Sem leitura') + ' <span class="sub">CPU ' + esc(r['CPU %']) + '% · ' + esc(r['Clientes PPPoE']) + ' clientes</span></span></div>'; }).join('') + (pode('rede') ? '<div style="margin-top:10px"><a href="#rede">Abrir monitoramento →</a></div>' : '') : '') + '</div></div>';
  if (g) carregarPainelGestor();
};


/* ---------- Rede / RBs ---------- */
PAGINAS.rede = function () {
  var bt = '<button class="pri" onclick="comandosRB()">Preparar RB nova (comandos)</button><button onclick="formRB()">+ Cadastrar RB</button>' + (D.automacao ? '' : '<button onclick="ligarVigia()">Ligar vigia 24h</button>');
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
    (r['Erro'] ? '<div style="color:#f87171;margin-top:6px">' + esc(r['Erro']) + '</div>' : '') +
    (ifs ? '<div style="margin-top:8px">' + ifs + '</div>' : '') +
    '<div class="lin" style="margin-top:10px"><button class="pq" onclick="lerRB(\\'' + esc(r['Nome']) + '\\')">Ler agora</button><button class="pq" onclick="historicoRB(\\'' + esc(r['Nome']) + '\\')">Histórico</button><button class="pq" onclick="pingRB(\\'' + esc(r['Nome']) + '\\')">Ping pela RB</button><button class="pq" onclick="formRB(' + r._linha + ')">Editar</button></div></div>';
}
function senhaAleatoria(n) {
  var c = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789', a = new Uint32Array(n || 16), s = '';
  (window.crypto || window.msCrypto).getRandomValues(a);
  for (var i = 0; i < a.length; i++) s += c[a[i] % c.length];
  return s;
}
function textoComandosRB(o) {
  var grupo = 'provedoria-' + (o.bloquear ? 'controle' : 'leitura');
  var pol = 'read,api,rest-api,test' + (o.bloquear ? ',write' : '');
  return [
    '# SILVERIOTECH - preparar a RB ' + (o.nome || '') + ' para o monitoramento',
    ':if ([:len [/certificate find name=provedoria-ca]]=0) do={/certificate add name=provedoria-ca common-name=provedoria-ca days-valid=3650 key-usage=key-cert-sign,crl-sign; /certificate sign provedoria-ca}',
    ':if ([:len [/certificate find name=provedoria]]=0) do={/certificate add name=provedoria common-name=provedoria days-valid=3650; /certificate sign provedoria ca=provedoria-ca}',
    '/ip service set www-ssl certificate=provedoria port=' + o.porta + ' disabled=no',
    ':if ([:len [/user group find name=' + grupo + ']]=0) do={/user group add name=' + grupo + ' policy=' + pol + '}',
    ':if ([:len [/user find name=' + o.usuario + ']]=0) do={/user add name=' + o.usuario + ' group=' + grupo + ' password=' + o.senha + '} else={/user set [find name=' + o.usuario + '] group=' + grupo + ' password=' + o.senha + '}',
    ':if ([:len [/ip firewall filter find comment="SILVERIOTECH monitoramento"]]=0) do={:if ([:len [/ip firewall filter find]]>0) do={/ip firewall filter add chain=input protocol=tcp dst-port=' + o.porta + ' action=accept comment="SILVERIOTECH monitoramento" place-before=0} else={/ip firewall filter add chain=input protocol=tcp dst-port=' + o.porta + ' action=accept comment="SILVERIOTECH monitoramento"}}',
    '/ip service print where name=www-ssl'
  ].join('\\n');
}
function comandosRB() {
  abrirModal('<h3>Comandos para preparar a RB</h3><div class="sub">Preencha, copie os comandos e cole no terminal da RB (Winbox > New Terminal). Depois clique em "Salvar a RB no sistema". A senha é criada aqui, vai só para a RB e para o Google, e não aparece na planilha.</div>' +
    '<label>Nome da RB no sistema</label><input id="crn" placeholder="ex.: RB-Cotia-1">' +
    '<label>Endereço (IP público ou DNS da RB)</label><input id="cre" placeholder="ex.: 200.100.50.10 ou xxxx.sn.mynetname.net">' +
    '<div class="grid" style="grid-template-columns:1fr 1fr"><div><label>Porta do HTTPS</label><input id="crp" value="8443" inputmode="numeric"></div><div><label>Local / POP</label><input id="crl"></div></div>' +
    '<label>O que o sistema pode fazer na RB</label><select id="crb"><option value="0">Só ler (CPU, memória, clientes, ping)</option><option value="1">Ler e bloquear/reconectar clientes</option></select>' +
    '<label>Comandos (copie tudo e cole na RB)</label><textarea id="crt" rows="10" readonly style="font-family:monospace;font-size:12px"></textarea>' +
    '<div class="lin" style="margin-top:10px"><button class="pq" id="crc">Copiar comandos</button><button class="pq" id="crs">Gerar outra senha</button></div>' +
    '<div class="sub" style="margin-top:8px">Se a RB não tem IP fixo, rode na RB: /ip cloud set ddns-enabled=yes e depois /ip cloud print. Use o dns-name como endereço.</div>' +
    '<div id="crr" style="margin-top:8px"></div><div class="lin" style="margin-top:14px"><button class="pri" id="crv">Salvar a RB no sistema</button><button onclick="fecharModal()">Fechar</button></div>');
  var senha = senhaAleatoria(16);
  var monta = function () {
    var p = String($('#crp').value || '8443').replace(/\\D/g, '') || '8443';
    $('#crt').value = textoComandosRB({ nome: $('#crn').value.trim(), porta: p, usuario: 'provedoria', senha: senha, bloquear: $('#crb').value === '1' });
  };
  ['#crn', '#crp'].forEach(function (s) { $(s).oninput = monta; });
  $('#crb').onchange = monta;
  $('#crs').onclick = function () { senha = senhaAleatoria(16); monta(); toast('Senha nova gerada. Cole os comandos de novo na RB.'); };
  $('#crc').onclick = function () { $('#crt').select(); try { navigator.clipboard.writeText($('#crt').value); } catch (e) { document.execCommand('copy'); } toast('Comandos copiados. Cole no terminal da RB.'); };
  $('#crv').onclick = function () {
    var nome = $('#crn').value.trim(), end = $('#cre').value.trim();
    if (!nome || !end) { $('#crr').innerHTML = '<span style="color:#f87171">Preencha o nome e o endereço da RB.</span>'; return; }
    $('#crv').disabled = true;
    apiT('salvarRB', null, { 'Nome': nome, 'Endereço (IP ou DNS)': end, 'Porta': String($('#crp').value || '8443').replace(/\\D/g, ''), 'HTTPS': 'Sim', 'Usuário': 'provedoria', 'Local / POP': $('#crl').value.trim() }, senha)
      .then(function () { fecharModal(); toast('RB salva. Depois de colar os comandos na RB, clique em "Ler agora".', 7000); return recarregar().then(function () { desenhar(); }); })
      .catch(function (e) { $('#crr').innerHTML = '<span style="color:#f87171">' + esc(e.message) + '</span>'; $('#crv').disabled = false; });
  };
  monta();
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
  abrirModal('<h3>' + esc(n) + ' — últimas 24h</h3><div id="hg" class="vazio">Carregando…</div><div style="margin-top:12px"><button onclick="fecharModal()">Fechar</button></div>');
  apiT('leiturasDaRB', n).then(function (p) { p = p.filter(function (x) { return x.st === 'Online'; }); $('#hg').innerHTML = '<b>Clientes conectados</b>' + grafico(p, [['ppp', '#3b82f6', 'PPPoE']]) + '<b>CPU, memória e temperatura</b>' + grafico(p, [['cpu', '#22c55e', 'CPU %'], ['mem', '#a855f7', 'Memória %'], ['temp', '#f59e0b', 'Temp °C']]); })
    .catch(function (e) { $('#hg').textContent = e.message; });
}
function pingRB(n) {
  abrirModal('<h3>Ping a partir de ' + esc(n) + '</h3><label>Endereço (IP do cliente, da OLT, 8.8.8.8…)</label><input id="pa" value="8.8.8.8"><div id="pr" style="margin-top:10px"></div><div class="lin" style="margin-top:12px"><button class="pri" id="pb">Pingar</button><button onclick="fecharModal()">Fechar</button></div>');
  $('#pb').onclick = function () { $('#pr').textContent = 'Pingando…'; apiT('pingPelaRB', n, $('#pa').value).then(function (r) { $('#pr').innerHTML = (r.recebidos ? '' : '') + ' ' + r.recebidos + ' de ' + r.enviados + ' respostas · perda ' + esc(r.perda) + '% · média ' + esc(r.media || '—'); }).catch(function (e) { $('#pr').textContent = e.message; }); };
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
  return tabela([['Quando', function (i) { return esc(i['Data']); }], ['RB', function (i) { return '<b>' + esc(i['RB']) + '</b>'; }], ['Problema', function (i) { return chipStatus(i['Gravidade']) + ' <b>' + esc(i['Tipo']) + '</b><div>' + esc(i['Descrição']) + '</div><div class="sub">' + esc(i['O que fazer']) + '</div>'; }],
    ['Situação', function (i) { return chipStatus(i['Status']) + (i['Resolvido em'] ? '<div class="sub">' + esc(i['Resolvido em']) + '</div>' : '') + (i['OS aberta'] ? '<div class="sub">OS aberta</div>' : ''); }],
    ['', function (i) { return acoes ? '<button class="pq" onclick="acao(apiT(\\'resolverIncidente\\',' + i._linha + '),\\'Marcado como resolvido\\')">Resolvido</button>' : ''; }]], l, acoes ? 'Nenhum incidente aberto. Rede tranquila ' : 'Sem histórico ainda.');
}


/* ---------- Assistente ---------- */
PAGINAS.assistente = function () {
  var hoje_ = hoje();
  var incHoje = D.incidentes.filter(function (i) { return String(i['Data']).indexOf(hoje_) === 0; }).length;
  var atHoje = D.atendimentos.filter(function (a) { return String(a['Data']).indexOf(hoje_) === 0; }).length;
  var acHoje = D.registro.filter(function (a) { return String(a['Data']).indexOf(hoje_) === 0; }).length;
  $('#main').innerHTML = topo('Assistente virtual', 'Trabalha 24 horas: vigia as RBs, abre incidentes e OS, avisa você e atende os clientes no WhatsApp.', '<button onclick="simulador()">Testar atendimento</button><button onclick="ir(\\'config\\')">Configurar</button>') +
    '<div class="card lin" style="margin-bottom:12px">' + (D.automacao ? '<span class="chip ok">Vigia 24h ligado</span>' : '<span class="chip al">Vigia 24h desligado</span> <button class="pq" onclick="ligarVigia()">Ligar agora</button>') + (D.ia ? '<span class="chip ok">IA ligada</span>' : '<span class="chip al">IA em modo regras (sem chave)</span>') + '</div>' +
    '<div class="grid g4">' + kpi('Incidentes hoje', incHoje) + kpi('Atendimentos hoje', atHoje) + kpi('Ações do assistente hoje', acHoje) + kpi('RBs vigiadas', D.rbs.length) + '</div>' +
    '<div class="grid g2" style="margin-top:12px"><div class="card"><h3>O que o assistente fez</h3><div class="feed">' + (D.registro.slice().reverse().slice(0, 30).map(function (r) { return '<div><small>' + esc(r['Data']) + '</small> <b>' + esc(r['Ação']) + '</b> — ' + esc(r['Detalhe']) + '</div>'; }).join('') || '<div class="vazio">Nada ainda.</div>') + '</div></div>' +
    '<div class="card"><h3>Atendimentos no WhatsApp</h3>' + tabela([['Quando', function (a) { return esc(a['Data']); }], ['Cliente', function (a) { return '<b>' + esc(a['Cliente'] || a['Telefone']) + '</b>'; }], ['Conversa', function (a) { return '<div>' + esc(a['Mensagem do cliente']) + '</div><div class="sub">' + esc(String(a['Resposta']).slice(0, 160)) + '</div>'; }]], D.atendimentos.slice().reverse().slice(0, 30), 'Nenhum atendimento ainda.') + '</div></div>';
};
function simulador() {
  var ops = D.clientes.filter(function (c) { return c['WhatsApp']; }).map(function (c) { return '<option value="' + esc(c['WhatsApp']) + '">' + esc(c['Nome']) + ' — ' + esc(c['WhatsApp']) + '</option>'; }).join('');
  abrirModal('<h3>Testar o atendente virtual</h3><div class="sub">Escreva como se fosse o cliente no WhatsApp. Nada é enviado de verdade.</div><label>Cliente</label><select id="st">' + ops + '<option value="11900000000">Número desconhecido</option></select>' +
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
  var f = FILTRO_CLI.toLowerCase(), g = ehGestor();
  var l = D.clientes.filter(function (c) { return !f || JSON.stringify(c).toLowerCase().indexOf(f) >= 0; });
  $('#main').innerHTML = topo('Clientes', D.clientes.length + ' cadastrados', '<input id="bc" placeholder="Buscar nome, CPF, bairro, login…" value="' + esc(FILTRO_CLI) + '" style="width:260px"><button class="pri" onclick="formCliente()">+ Novo cliente</button><button onclick="buscarCodigo()">Cliente pelo código</button>' + (pode('os') ? '<button onclick="linksChamado()">QR Code de suporte</button>' : '')) +
    '<div class="card">' + tabela([
      ['Cliente', function (c) { return '<b>' + esc(c['Nome']) + '</b>' + (c['Código do cliente'] ? ' <span class="sub">Código <span class="cod-cli">' + esc(c['Código do cliente']) + '</span></span>' : '') + '<div class="sub">' + esc(c['Bairro']) + ' · ' + esc(c['Login PPPoE']) + '</div>'; }],
      ['Plano', function (c) { return esc(c['Plano']) + '<div class="sub">' + esc(c['Valor do plano (R$)'] ? brl(c['Valor do plano (R$)']) : '') + ' · dia ' + esc(c['Dia de vencimento']) + '</div>'; }],
      ['Status', function (c) { return chipStatus(c['Status']); }],
      ['Em atraso', function (c) { return num(c['Valor em atraso (R$)']) ? '<b style="color:#f87171">' + brl(c['Valor em atraso (R$)']) + '</b>' : '—'; }],
      ['Risco', function (c) { return chipStatus(c['Risco de perder o cliente']) + '<div class="sub">' + esc(c['Ação sugerida'] !== 'Nenhuma' ? c['Ação sugerida'] : '') + '</div>'; }],
      ['', function (c) { return '<div class="lin">' + zap(c['WhatsApp'], 'Olá ' + String(c['Nome']).split(' ')[0] + '!') + ligar(c['WhatsApp']) + '<button class="pq" onclick="formCliente(' + c._linha + ')">Editar</button>' +
        (!g ? '' : c['Status'] === 'Bloqueado' ? '<button class="pq" onclick="acao(apiT(\\'bloquearCliente\\',' + c._linha + ',false))">Liberar</button>' : c['Status'] === 'Ativo' ? '<button class="pq" onclick="if(confirmar(\\'Bloquear ' + esc(c['Nome']) + '?\\'))acao(apiT(\\'bloquearCliente\\',' + c._linha + ',true))">Bloquear</button>' : '') + '</div>'; }]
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
  var pb = D.paraBloquear || [], cb = D.cobranca || {};
  var aviso = '<div class="card" style="margin-bottom:12px"><div class="lin" style="justify-content:space-between"><span>' +
    (D.pixOk ? 'PIX copia e cola ligado (botão PIX em cada fatura)' : 'Cadastre a chave PIX em Configurações para gerar o PIX copia e cola') + ' · ' +
    (cb.lembrete === 'sim' ? 'Lembrete ' + esc(cb.dias) + ' dia(s) antes do vencimento ' + (cb.gateway ? '(envio automático)' : '(lista no resumo da manhã)') : 'Lembrete antes do vencimento desligado') +
    '</span><button class="pq" onclick="ir(\\'config\\')">Configurar</button></div></div>';
  var bloq = pb.length ? '<div class="card" style="margin-bottom:12px;border-color:#7f1d1d"><h3>Marcados para bloquear (' + pb.length + ')</h3><div class="sub">Passaram da tolerância. O sistema não corta ninguém sozinho: confira e confirme.</div>' +
    tabela([['Cliente', function (c) { return '<b>' + esc(c.nome) + '</b>'; }], ['Atraso', function (c) { return c.dias + ' dias · ' + brl(c.valor); }],
      ['', function (c) { return '<div class="lin">' + zap(c.whats, 'Olá, ' + c.nome.split(' ')[0] + '! Sua conta está com ' + c.dias + ' dias de atraso (' + brl(c.valor) + '). Para evitar o bloqueio, posso te mandar o PIX?', 'Avisar') + '<button class="pq ver" onclick="if(confirmar(\\'Bloquear ' + esc(c.nome) + ' agora?\\'))acao(apiT(\\'bloquearCliente\\',' + c.linha + ',true),\\'Cliente bloqueado\\')">Bloquear</button></div>'; }]], pb) + '</div>' : '';
  $('#main').innerHTML = topo('Financeiro', 'Mês ' + mes, '<button class="pri" onclick="gerarMes()">Gerar faturas do mês</button><button onclick="formFatura()">+ Fatura avulsa</button><button onclick="formDespesa()">+ Despesa</button>') + aviso + bloq +
    '<div class="grid g4">' + kpi('Recebido no mês', brl(receb), '', 'var(--vd)') + kpi('Em atraso', brl(venc.reduce(function (a, f) { return a + num(f['Valor (R$)']); }, 0)), venc.length + ' faturas', 'var(--vm)') +
    kpi('A receber', brl(aVencer.reduce(function (a, f) { return a + num(f['Valor (R$)']); }, 0)), aVencer.length + ' faturas') + kpi('Despesas pagas no mês', brl(despPagas), 'saldo ' + brl(receb - despPagas)) + '</div>' +
    '<div class="card" style="margin-top:12px"><div class="lin" style="justify-content:space-between"><h3>Faturas</h3><div class="lin">' + ['Vencida', 'A vencer', 'Paga', 'Todas'].map(function (s) { return '<button class="pq' + (FIN_FILTRO === s ? ' pri' : '') + '" onclick="FIN_FILTRO=\\'' + s + '\\';PAGINAS.faturas()">' + s + '</button>'; }).join('') + '</div></div>' +
    tabela([['Cliente', function (f) { return '<b>' + esc(f['Cliente']) + '</b><div class="sub">' + esc(f['Competência (mês/ano)']) + '</div>'; }], ['Valor', function (f) { return brl(f['Valor (R$)']); }],
      ['Vencimento', function (f) { return esc(f['Vencimento']) + (f['Dias em atraso'] ? '<div class="sub" style="color:#f87171">' + esc(f['Dias em atraso']) + ' dias</div>' : ''); }], ['Situação', function (f) { return chipStatus(f['Situação']) + (f['Pago em'] ? '<div class="sub">pago ' + esc(f['Pago em']) + ' · ' + esc(f['Forma de pagamento']) + '</div>' : ''); }],
      ['', function (f) { return f['Situação'] === 'Paga' || f['Situação'] === 'Cancelada' ? '' : '<div class="lin"><button class="pq pri" onclick="baixa(' + f._linha + ',\\'' + esc(f['Valor (R$)']) + '\\')">Recebi</button>' + (D.pixOk ? '<button class="pq" onclick="pixModal(' + f._linha + ')">PIX</button>' : '') + (f['WhatsApp'] ? '<a class="chip" target="_blank" href="' + wa(f['WhatsApp'], 'Olá, ' + String(f['Cliente']).split(' ')[0] + '! Sua fatura de ' + brl(f['Valor (R$)']) + ' ' + (f['Situação'] === 'Vencida' ? 'venceu' : 'vence') + ' em ' + f['Vencimento'] + '. Posso te enviar o PIX?') + '">Cobrar</a>' : '') + '</div>'; }]], l, 'Nenhuma fatura nesta situação.') + '</div>' +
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
  var ab = osAbertas().sort(function (a, b) { return num(b['Pontuação de prioridade']) - num(a['Pontuação de prioridade']); });
  var fe = D.os.filter(function (o) { return o['Status'] === 'Concluída' || o['Status'] === 'Cancelada'; }).slice().reverse().slice(0, 40);
  var endereco = function (o) { var c = D.clientes.filter(function (x) { return x['Nome'] === o['Cliente']; })[0] || {}; return [c['Endereço'], c['Bairro'] || o['Bairro'], c['Cidade']].filter(function (x) { return x; }).join(', '); };
  var cols = [['Nº', function (o) { return '<b>' + esc(o['Nº']) + '</b>'; }],
    ['Cliente', function (o) { return '<b>' + esc(o['Cliente']) + '</b><div class="sub">' + esc(endereco(o) || o['Bairro']) + '</div><div class="lin" style="margin-top:4px">' + ligar(o['WhatsApp do cliente']) + zap(o['WhatsApp do cliente'], 'Olá! Aqui é do ' + D.nome + ' sobre o seu chamado.') + mapa(endereco(o)) + '</div>'; }],
    ['Problema', function (o) { return chipStatus(o['Prioridade']) + ' ' + esc(o['Tipo']) + '<div>' + esc(o['Descrição do problema']) + '</div>' + (o['Solução aplicada'] ? '<div class="sub">' + esc(o['Solução aplicada']) + '</div>' : ''); }],
    ['Técnico', function (o) {
      var t = o['Técnico'], tf = (D.tecFones || {})[t];
      return (t ? '<b>' + esc(t) + '</b> ' + (o['Etapa do técnico'] ? chipStatus(o['Etapa do técnico']) : '') : '<span class="sub">sem técnico</span>') +
        '<div class="sub">' + esc(o['Agendada para'] ? 'agendada ' + o['Agendada para'] : '') + (o['Chegou em'] ? ' chegou ' + esc(o['Chegou em']) : o['A caminho em'] ? ' saiu ' + esc(o['A caminho em']) : '') + '</div>' +
        (t ? '<div class="lin" style="margin-top:4px">' + ligar(tf, 'Ligar') + zap(tf, 'Olá ' + t + ', sobre a OS ' + o['Nº'] + ' (' + o['Cliente'] + '): ') + '</div>' : '') +
        (o['Foto antes'] ? '<a target="_blank" href="' + esc(o['Foto antes']) + '">foto antes</a> ' : '') + (o['Foto da baixa'] ? '<a target="_blank" href="' + esc(o['Foto da baixa']) + '">foto depois</a> ' : '') + (o['Local da baixa'] ? '<a target="_blank" href="https://maps.google.com/?q=' + esc(o['Local da baixa']) + '">local</a>' : '');
    }],
    ['Status', function (o) { return chipStatus(o['Status']) + '<div class="sub">' + esc(o['Dias em aberto'] ? o['Dias em aberto'] + ' dias' : '') + (o['Concluída por'] ? 'baixa: ' + esc(o['Concluída por']) : '') + '</div>'; }],
    ['', function (o) {
      var n = naoLidas(o['Nº'], 'lo_'), tot = (D.msgsOS || {})[o['Nº']] || 0;
      return '<div class="lin"><button class="pq" onclick="chatOS(\\'' + esc(o['Nº']) + '\\')">Mensagens' + (n ? ' <span class="bdg">' + n + '</span>' : tot ? ' (' + tot + ')' : '') + '</button>' +
        (o['Status'] === 'Concluída' || o['Status'] === 'Cancelada' ? '' : '<button class="pq" onclick="formOS(' + o._linha + ')">Editar</button>' + (pode('clientes') ? '<button class="pq pri" onclick="concluir(' + o._linha + ')">Concluir</button>' : '')) + '</div>';
    }]];
  $('#main').innerHTML = topo('Ordens de serviço', 'Ordenadas pela urgência. A etapa do técnico atualiza sozinha (a cada 45 segundos).', '<button class="pri" onclick="formOS()">+ Nova OS</button>' + (pode('clientes') ? '<button onclick="buscarCodigo()">Cliente pelo código</button><button onclick="linksChamado()">QR Code de suporte</button>' : '')) +
    '<div class="card"><h3>Em aberto (' + ab.length + ')</h3>' + tabela(cols, ab, 'Nenhuma OS aberta.') + '</div><div class="card" style="margin-top:12px"><h3>Concluídas</h3>' + tabela(cols, fe) + '</div>';
};


function formOS(l) {
  var o = l ? D.os.filter(function (x) { return x._linha === l; })[0] : { 'Tipo': 'Reparo', 'Prioridade': 'Normal', 'Status': 'Aberta', 'Data de abertura': hoje() };
  var tecs = [''].concat(D.tecnicos.filter(function (t) { return t['Ativo'] !== 'Não'; }).map(function (t) { return t['Nome']; }));
  formulario(l ? 'Editar OS ' + esc(o['Nº']) : 'Nova OS', [campo('Cliente', 'Cliente', o['Cliente'], null, opsCom(o['Cliente'], D.clientes.map(function (c) { return c['Nome']; }))),
    campo('Tipo', 'Tipo', o['Tipo'], null, opsCom(o['Tipo'], ['Instalação', 'Reparo', 'Mudança de endereço', 'Troca de plano', 'Retirada', 'Outro'])),
    campo('Prioridade', 'Prioridade', o['Prioridade'], null, opsCom(o['Prioridade'], ['Urgente', 'Alta', 'Normal', 'Baixa'])),
    campo('Status', 'Status', o['Status'], null, opsCom(o['Status'], ['Aberta', 'Agendada', 'Em andamento', 'Concluída', 'Cancelada'])), campo('Data de abertura', 'Aberta em', o['Data de abertura'], 'date'), campo('Agendada para', 'Agendada para', o['Agendada para'], 'date'),
    campo('Técnico', 'Técnico (vazio = qualquer um pode pegar)', o['Técnico'] || '', null, opsCom(o['Técnico'], tecs)), campo('Descrição do problema', 'Descrição do problema', o['Descrição do problema'], 'area')],
    function (x) { return apiT('salvarLinha', 'Ordens de serviço', l || null, x); },
    (l && D.ixc && D.ixc.ligado ? (o['OS no IXC'] ? '<div class="sub" style="margin-top:12px">No IXC: OS ' + esc(o['OS no IXC']) + '</div>' :
      '<div style="margin-top:12px"><button data-n="' + esc(o['Nº']) + '" onclick="enviarOSIxc(this.getAttribute(&quot;data-n&quot;))">Enviar esta OS ao IXC</button></div>') : ''));
}


/* ================= Integração IXC (v2.4, só o gestor) ================= */
PAGINAS.ixc = function () {
  $('#main').innerHTML = topo('Integração com o IXC') + '<div class="card vazio">Carregando…</div>';
  apiT('ixcSituacao').then(function (c) {
    var sn = function (v) { return v ? 'Sim' : 'Não'; };
    var estado = c.ligado ? '<b style="color:#15803d">Ligada</b>' : '<b style="color:#b45309">Desligada</b>';
    $('#main').innerHTML = topo('Integração com o IXC', 'Opcional. Puxa os clientes do IXC para cá e pode mandar as OS daqui para o IXC.') +
      '<div class="grid g2"><div class="card"><div class="f2" id="ixf">' +
      '<div style="grid-column:1/-1"><h3>Acesso ao IXC</h3><div class="sub">Situação: ' + estado + (c.temToken ? ' · token guardado: ' + esc(c.token) : ' · sem token') + '</div></div>' +
      campo('url', 'Endereço do seu IXC (ex.: https://ixc.seuprovedor.com.br)', c.url) +
      campo('token', c.temToken ? 'Token novo (deixe vazio para manter o atual)' : 'Token do IXC (formato número:código)', '', 'password') +
      campo('ligado', 'Integração ligada', sn(c.ligado), null, ['Não', 'Sim']) +
      '<div style="grid-column:1/-1"><h3 style="margin-top:12px">Ordens de serviço no IXC</h3><div class="sub">Os números abaixo são os IDs do cadastro do seu IXC. Assunto e filial são obrigatórios para enviar OS.</div></div>' +
      campo('assunto', 'ID do assunto da OS no IXC', c.assunto, 'number') + campo('filial', 'ID da filial no IXC', c.filial, 'number') +
      campo('setor', 'ID do setor no IXC (opcional)', c.setor, 'number') +
      campo('auto', 'Mandar sozinho cada chamado novo do cliente para o IXC', sn(c.auto), null, ['Não', 'Sim']) +
      '</div><div class="lin" style="margin-top:16px"><button class="pri" id="ixs">Salvar</button><button id="ixt">Testar conexão</button></div></div>' +
      '<div class="card"><h3>Clientes e OS</h3>' +
      '<div class="sub" style="margin:8px 0">Último teste: ' + esc(c.ultimoTeste || 'nenhum') + '</div>' +
      '<div class="sub" style="margin:8px 0">Última vez que puxou clientes: ' + esc(c.ultimaImportacao || 'nunca') + '</div>' +
      '<p class="sub">Puxar clientes cria aqui quem só existe no IXC e atualiza CPF/CNPJ, WhatsApp, e-mail, endereço e bairro de quem já existe. O nome, o status e o código do cliente daqui não mudam.</p>' +
      '<div class="lin" style="margin-top:12px"><button class="pri" id="ixp">' + (c.pendente ? 'Continuar puxando clientes' : 'Puxar clientes agora') + '</button>' +
      '<button id="ixo">Enviar OS abertas para o IXC</button></div></div></div>';
    $('#ixs').onclick = function () {
      var x = {}; Array.prototype.forEach.call(document.querySelectorAll('#ixf [data-k]'), function (e) { x[e.getAttribute('data-k')] = e.value; });
      acao(apiT('ixcSalvar', x)).then(function () { PAGINAS.ixc(); });
    };
    $('#ixt').onclick = function () { toast('Testando…', 20000); apiT('ixcTestar').then(function (m) { toast(m, 8000); PAGINAS.ixc(); }).catch(function (e) { toast('Erro: ' + e.message, 9000); }); };
    $('#ixp').onclick = function () {
      if (!confirmar('Puxar os clientes do IXC para a planilha agora? Pode levar alguns minutos.')) return;
      toast('Puxando clientes do IXC…', 300000);
      apiT('ixcPuxarClientes').then(function (m) { toast(m, 9000); return recarregar(); }).then(function () { PAGINAS.ixc(); }).catch(function (e) { toast('Erro: ' + e.message, 9000); });
    };
    $('#ixo').onclick = function () {
      if (!confirmar('Mandar para o IXC as OS abertas que ainda não estão lá (até 30 por vez)?')) return;
      acao(apiT('ixcEnviarAbertas')).then(function () { PAGINAS.ixc(); });
    };
  }).catch(function (e) { $('#main').innerHTML = topo('Integração com o IXC') + '<div class="card">Erro: ' + esc(e.message) + '</div>'; });
};
function enviarOSIxc(n) { if (confirmar('Mandar a OS ' + n + ' para o IXC?')) { fecharModal(); acao(apiT('ixcEnviarOS', n)); } }


/* ================= Lista de materiais para marcar (v2.4.1) ================= */
// prods: [{codigo, produto, unidade, categoria, barras, seriado}]
function listaMateriaisHtml(prods, comSerial) {
  var cats = {}, ordem = [];
  prods.forEach(function (p) { var c = p.categoria || 'Outros'; if (!cats[c]) { cats[c] = []; ordem.push(c); } cats[c].push(p); });
  return '<div class="lm-busca"><input id="lmq" type="search" placeholder="Procurar material pelo nome"></div>' +
    '<div class="lm-leitor"><button type="button" class="lg" id="lmfoto">Ler código pela câmera</button>' +
    '<input id="lmcod" placeholder="Ou digite / cole o código e aperte Enter" autocomplete="off"></div>' +
    '<div class="sub" id="lmmsg" style="margin:6px 0">Marque o que vai levar e a quantidade.</div>' +
    '<div class="lm-lista">' + ordem.map(function (c) {
      return '<div class="lm-cat" data-cat="' + esc(c) + '">' + esc(c) + '</div>' + cats[c].map(function (p) {
        return '<div class="lm-item" data-cod="' + esc(p.codigo) + '" data-nome="' + esc(String(p.produto || '').toLowerCase()) + '" data-barras="' + esc(String(p.barras || '').toUpperCase()) + '">' +
          '<label class="lm-marca"><input type="checkbox" class="lm-ck"><span><b>' + esc(p.produto) + '</b><span class="sub"> ' + esc(p.codigo) + (p.seriado ? ' · por serial' : '') + '</span></span></label>' +
          '<div class="lm-qtd"><input type="number" inputmode="numeric" min="1" value="1" class="lm-q"><span class="sub">' + esc(p.unidade || 'un') + '</span></div>' +
          (comSerial && p.seriado ? '<textarea class="lm-s" rows="2" placeholder="Seriais / MAC, um por linha" style="display:none"></textarea>' : '') +
          '</div>';
      }).join('');
    }).join('') + '</div>';
}
function ativarListaMateriais() {
  var itens = Array.prototype.slice.call(document.querySelectorAll('.lm-item'));
  var msg = function (t) { var m = $('#lmmsg'); if (m) m.textContent = t; };
  var atualiza = function (it) {
    var ck = it.querySelector('.lm-ck'), s = it.querySelector('.lm-s');
    it.classList.toggle('on', ck.checked);
    if (s) s.style.display = ck.checked ? '' : 'none';
    var n = itens.filter(function (x) { return x.querySelector('.lm-ck').checked; }).length;
    msg(n ? n + ' material(is) marcado(s).' : 'Marque o que vai levar e a quantidade.');
  };
  itens.forEach(function (it) {
    it.querySelector('.lm-ck').onchange = function () { atualiza(it); };
    it.querySelector('.lm-q').oninput = function () { if (+this.value > 0 && !it.querySelector('.lm-ck').checked) { it.querySelector('.lm-ck').checked = true; atualiza(it); } };
  });
  $('#lmq').oninput = function () {
    var q = this.value.trim().toLowerCase();
    itens.forEach(function (it) { it.style.display = !q || it.getAttribute('data-nome').indexOf(q) >= 0 || it.getAttribute('data-cod').toLowerCase().indexOf(q) >= 0 ? '' : 'none'; });
    Array.prototype.forEach.call(document.querySelectorAll('.lm-cat'), function (c) { c.style.display = q ? 'none' : ''; });
  };
  var marcar = function (v) {
    var x = String(v || '').trim().toUpperCase(); if (!x) return;
    var it = itens.filter(function (i) { return i.getAttribute('data-barras') === x || i.getAttribute('data-cod').toUpperCase() === x; })[0];
    if (!it) {
      var s = document.querySelector('.lm-item.on .lm-s');
      if (s) { s.value = (s.value ? s.value + String.fromCharCode(10) : '') + v; msg('Serial ' + v + ' anotado.'); return; }
      msg('Código ' + v + ' não está cadastrado. Peça ao gestor para pôr esse código no produto.'); toast('Código não cadastrado: ' + v, 5000); return;
    }
    var ck = it.querySelector('.lm-ck'), q = it.querySelector('.lm-q');
    if (ck.checked) q.value = (+q.value || 0) + 1; else ck.checked = true;
    it.style.display = ''; atualiza(it);
    it.scrollIntoView({ block: 'center' });
    msg('Marcado: ' + it.querySelector('b').textContent + ' (' + q.value + ')');
  };
  $('#lmfoto').onclick = function () { lerCodigoFoto(function (v) { v.forEach(marcar); }); };
  $('#lmcod').onkeydown = function (e) { if (e.key === 'Enter') { e.preventDefault(); marcar(this.value); this.value = ''; } };
}
function itensMarcados() {
  return Array.prototype.slice.call(document.querySelectorAll('.lm-item')).filter(function (it) { return it.querySelector('.lm-ck').checked; }).map(function (it) {
    var s = it.querySelector('.lm-s');
    return { codigo: it.getAttribute('data-cod'), nome: it.querySelector('b').textContent, quantidade: +it.querySelector('.lm-q').value || 0, seriais: s ? s.value : '' };
  });
}

/** Almoxarifado: retirada de vários materiais de uma vez para o mesmo técnico. */
function formRetiradaVarios() {
  var tecs = D.tecnicos.filter(function (t) { return t['Ativo'] !== 'Não'; }).map(function (t) { return t['Nome']; });
  if (!tecs.length) { toast('Cadastre os técnicos primeiro (aba Técnicos).', 5000); return; }
  var prods = D.estoque.filter(function (e) { return e['Ativo'] !== 'Não' && e['Código']; }).map(function (e) {
    return { codigo: String(e['Código']), produto: e['Produto'], unidade: e['Unidade'], categoria: e['Categoria'], barras: e['Código de barras'], seriado: seriado(e) };
  });
  var pin = D.cfgEstoque && D.cfgEstoque.exige_pin === 'sim';
  abrirModal('<h3>Retirada de vários materiais</h3><div class="f2">' + campo('tecnico', 'Técnico', '', null, tecs) + campo('os', 'Nº da OS (se for para uma OS)', '') + '</div>' +
    listaMateriaisHtml(prods, true) +
    (pin ? '<div class="card" style="margin-top:12px;border-color:var(--az)"><b>Assinatura do técnico</b><div class="sub">O técnico digita o PIN dele para confirmar.</div><input type="password" inputmode="numeric" id="rvpin" placeholder="PIN do técnico" style="margin-top:6px"></div>' : '') +
    '<div id="rvr" class="sub" style="margin-top:8px"></div><div class="lin" style="margin-top:16px"><button class="pri" id="rvs">Registrar retirada</button><button onclick="fecharModal()">Cancelar</button></div>');
  ativarListaMateriais();
  $('#rvs').onclick = function () {
    var it = itensMarcados(), tec = document.querySelector('#mc [data-k="tecnico"]').value, os = document.querySelector('#mc [data-k="os"]').value;
    if (!it.length) { toast('Marque pelo menos um material.'); return; }
    var ruim = it.filter(function (x) { return !(x.quantidade > 0); });
    if (ruim.length) { toast('Confira a quantidade de ' + ruim[0].nome + '.'); return; }
    var b = $('#rvs'); b.disabled = true; b.textContent = 'Registrando...';
    var ok = [], erros = [];
    it.reduce(function (p, x) {
      return p.then(function () {
        return apiT('movimentarEstoque', { acao: 'retirada', codigo: x.codigo, tecnico: tec, quantidade: x.quantidade, os: os, seriais: x.seriais, pin: pin ? $('#rvpin').value : '', responsavel: D.usuario || '', obs: 'Retirada de vários itens' })
          .then(function () { ok.push(x.nome); }).catch(function (e) { erros.push(x.nome + ': ' + e.message); });
      });
    }, Promise.resolve()).then(function () {
      if (!erros.length) { fecharModal(); toast(ok.length + ' material(is) registrado(s) para ' + tec + '.', 6000); return recarregar().then(function () { desenhar(); }); }
      $('#rvr').innerHTML = (ok.length ? '<b>Registrados:</b> ' + esc(ok.join(', ')) + '<br>' : '') + '<b style="color:#b91c1c">Não foram:</b> ' + esc(erros.join(' | ')) + '<br>Corrija e registre de novo só os que faltaram.';
      itensMarcados().forEach(function (x) { if (ok.indexOf(x.nome) >= 0) { var el = document.querySelector('.lm-item[data-cod="' + x.codigo + '"] .lm-ck'); if (el) { el.checked = false; el.onchange(); } } });
      b.disabled = false; b.textContent = 'Registrar retirada';
    });
  };
}


/* ================= QR com o logo no meio e etiqueta numerada (v2.4.1) ================= */
// Desenha o QR em SVG. Com logo: correção de erro alta (H) e logo em cerca de 18% da largura, num quadrado branco.
function qrSvgLogo(qr, logo) {
  var n = qr.getModuleCount(), m = 3, t = n + m * 2, d = [];
  for (var r = 0; r < n; r++) for (var c = 0; c < n; c++) if (qr.isDark(r, c)) d.push('M' + (c + m) + ' ' + (r + m) + 'h1v1h-1z');
  var svg = '<svg class="qrsvg" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + t + ' ' + t + '" shape-rendering="crispEdges"><rect width="' + t + '" height="' + t + '" fill="#fff"/><path d="' + d.join('') + '" fill="#000"/>';
  if (logo) {
    var caixa = Math.round(n * 0.22), x = (t - caixa) / 2, lg = Math.round(n * 0.18), xl = (t - lg) / 2;
    svg += '<rect x="' + x + '" y="' + x + '" width="' + caixa + '" height="' + caixa + '" rx="1" fill="#fff"/>' +
      '<image href="' + esc(logo) + '" x="' + xl + '" y="' + xl + '" width="' + lg + '" height="' + lg + '" preserveAspectRatio="xMidYMid meet"/>';
  }
  return svg + '</svg>';
}
function qrComLogo(txt, logo) {
  var lib = carregarScript('https://cdn.jsdelivr.net/npm/qrcode-generator@1.4.4/qrcode.min.js', 'qrcode').then(function (q) { var qr = q(0, logo ? 'H' : 'M'); qr.addData(txt); qr.make(); return qrSvgLogo(qr, logo); });
  var espera = new Promise(function (ok, falha) { setTimeout(function () { falha(new Error('demorou')); }, 8000); });
  return Promise.race([lib, espera]).catch(function () { return '<div class="sub" style="color:#334155;padding:6px">Sem internet para desenhar o QR agora.</div>'; });
}
function foneEtiqueta(v) {
  var d = soNumeros(v);
  if ((d.length === 12 || d.length === 13) && d.slice(0, 2) === '55') d = d.slice(2);
  if (d.length === 11) return '(' + d.slice(0, 2) + ') ' + d.slice(2, 7) + '-' + d.slice(7);
  if (d.length === 10) return '(' + d.slice(0, 2) + ') ' + d.slice(2, 6) + '-' + d.slice(6);
  return String(v || '');
}

function imprimirEtiquetas() {
  var r = window.LQ; if (!r) return;
  var n = Math.max(1, Math.min(120, parseInt($('#lqn').value, 10) || 24));
  toast('Montando as etiquetas...', 20000);
  Promise.all([apiT('reservarEtiquetas', n), qrComLogo(r.link, D.logo)]).then(function (x) {
    var res = x[0], img = x[1], fone = foneEtiqueta(res.fone);
    var et = res.numeros.map(function (num) {
      return '<div class="etq"><div class="etq-prov">' + esc(D.nome || '') + '</div>' + img +
        '<div><b>Precisa de suporte?</b><br>Aponte a câmera do celular</div>' +
        (fone ? '<div class="etq-fone">Suporte: ' + esc(fone) + '</div>' : '') +
        '<div class="etq-cod">Código do cliente:<div class="etq-linha"></div></div>' +
        '<div class="etq-eq">Nº do equipamento: <b>' + esc(num) + '</b></div></div>';
    });
    abrirModal('<h3>Etiquetas ' + esc(res.numeros[0]) + ' a ' + esc(res.numeros[res.numeros.length - 1]) + '</h3><div class="etqs">' + et.join('') + '</div><div class="lin noprint" style="margin-top:12px"><button class="pri" id="eti">Imprimir</button><button id="etf">Fechar</button></div>');
    $('#eti').onclick = function () { document.body.classList.add('imprimindo'); window.print(); setTimeout(function () { document.body.classList.remove('imprimindo'); }, 500); };
    $('#etf').onclick = fecharModal;
    toast('Pronto. Use papel adesivo. Na instalação, o técnico escreve o código do cliente e liga o número da etiqueta na OS.' + (fone ? '' : ' Para o telefone do suporte aparecer, preencha o telefone do atendimento nas configurações.'), 8000);
  }).catch(function (e) { toast(e.message, 6000); });
}

function cartaoBuscaCliente(c, etq) {
  var os = osAbertas().filter(function (o) { return o['Cliente'] === c['Nome']; });
  var linha = function (r, v) { return v ? '<div><span class="sub">' + r + ':</span> ' + esc(v) + '</div>' : ''; };
  $('#bcr').innerHTML = '<div class="card"><div class="lin" style="justify-content:space-between"><b style="font-size:17px">' + esc(c['Nome']) + '</b>' + chipStatus(c['Status']) + '</div>' +
    (etq ? '<div class="chip ok" style="margin:6px 0">Etiqueta ' + esc(etq) + '</div>' : '') +
    linha('Código', c['Código do cliente']) + linha('Endereço', [c['Endereço'], c['Bairro'], c['Cidade']].filter(function (x) { return x; }).join(', ')) +
    linha('Plano', c['Plano']) + linha('Vencimento', c['Dia de vencimento'] ? 'dia ' + c['Dia de vencimento'] : '') + linha('Login PPPoE', c['Login PPPoE']) + linha('WhatsApp', c['WhatsApp']) +
    (num(c['Valor em atraso (R$)']) ? '<div><span class="sub">Em atraso:</span> <b style="color:#b91c1c">' + brl(c['Valor em atraso (R$)']) + '</b></div>' : '') +
    linha('Observações', c['Observações']) +
    '<div id="bcetq"><span class="sub">Aparelhos (etiquetas):</span> ...</div>' +
    '<div style="margin-top:8px"><span class="sub">OS abertas:</span> ' + (os.length ? os.map(function (o) { return 'OS ' + esc(o['Nº']) + ' (' + esc(o['Status']) + ')'; }).join(', ') : 'nenhuma') + '</div>' +
    '<div class="lin" style="margin-top:10px">' + ligar(c['WhatsApp']) + zap(c['WhatsApp'], 'Olá ' + String(c['Nome']).split(' ')[0] + '!') + '<button class="pq" id="bced">Abrir cadastro</button><button class="pq" id="bcle">Ligar etiqueta</button></div></div>';
  $('#bced').onclick = function () { formCliente(c._linha); };
  $('#bcle').onclick = function () {
    var v = prompt('Número da etiqueta do aparelho (por exemplo EQ-000123):');
    if (!v) return;
    apiT('ligarEtiqueta', v, c['Código do cliente']).then(function (m) { toast(m, 5000); cartaoBuscaCliente(c, etq); }).catch(function (e) { toast(e.message, 6000); });
  };
  apiT('consultaEtiqueta', { codigo: c['Código do cliente'] }).then(function (r) {
    if ($('#bcetq')) $('#bcetq').innerHTML = '<span class="sub">Aparelhos (etiquetas):</span> ' + (r.etiquetas.length ? esc(r.etiquetas.join(', ')) : 'nenhuma ligada');
  }).catch(function () { if ($('#bcetq')) $('#bcetq').innerHTML = ''; });
}

function buscarCodigo() {
  abrirModal('<h3>Achar o cliente</h3><label>Código do cliente (6 números) ou número da etiqueta do aparelho (EQ-000123)</label><input id="bcod" maxlength="12" autocomplete="off" style="font-size:22px;letter-spacing:3px">' +
    '<div id="bcr" style="margin-top:12px"><div class="sub">Peça ao cliente o código escrito na etiqueta do aparelho, ou o número que vem depois de "Nº do equipamento".</div></div><div class="lin" style="margin-top:12px"><button id="bcf">Fechar</button></div>');
  $('#bcf').onclick = fecharModal;
  var i = $('#bcod'), espera = null; i.focus();
  var porEtiqueta = function () {
    var v = i.value;
    apiT('consultaEtiqueta', { numero: v }).then(function (r) {
      if (i.value !== v) return;
      if (!r.existe) { $('#bcr').innerHTML = '<div class="chip er">A etiqueta ' + esc(r.numero) + ' não foi impressa por este sistema.</div>'; return; }
      if (!r.codigo) { $('#bcr').innerHTML = '<div class="chip av">A etiqueta ' + esc(r.numero) + ' ainda não foi ligada a nenhum cliente.</div>'; return; }
      var c = D.clientes.filter(function (x) { return soNumeros(x['Código do cliente']) === r.codigo; })[0];
      if (!c) { $('#bcr').innerHTML = '<div class="chip er">A etiqueta ' + esc(r.numero) + ' é de ' + esc(r.cliente) + ', mas não achei esse cliente. Atualize a tela.</div>'; return; }
      cartaoBuscaCliente(c, r.numero);
    }).catch(function (e) { $('#bcr').innerHTML = '<div class="chip er">' + esc(e.message) + '</div>'; });
  };
  i.oninput = function () {
    clearTimeout(espera);
    var v = i.value, k = soNumeros(v);
    if (/[a-z]/i.test(v)) {
      if (!k) { $('#bcr').innerHTML = '<div class="sub">Digite o número da etiqueta.</div>'; return; }
      $('#bcr').innerHTML = '<div class="sub">Procurando a etiqueta...</div>';
      espera = setTimeout(porEtiqueta, 500);
      return;
    }
    if (k.length < 6) { $('#bcr').innerHTML = '<div class="sub">Digite os 6 números do código, ou EQ e o número da etiqueta.</div>'; return; }
    var c = D.clientes.filter(function (x) { return soNumeros(x['Código do cliente']) === k; })[0];
    if (!c) { $('#bcr').innerHTML = '<div class="chip er">Nenhum cliente com esse código.</div>'; return; }
    cartaoBuscaCliente(c, '');
  };
}

function tecEtiqueta(n) {
  var o = tecOSDe(n) || {};
  tecForm('Etiqueta do aparelho - OS ' + esc(n), '<div class="tec-cli">' + esc(o.cliente || '') + '</div>' +
    (o.etiquetas && o.etiquetas.length ? '<div class="tec-ok">Já ligada: ' + esc(o.etiquetas.join(', ')) + '</div>' : '') +
    '<label>Número impresso na etiqueta (Nº do equipamento)</label><div class="lin" style="flex-wrap:nowrap"><b style="font-size:22px">EQ-</b><input id="teq" inputmode="numeric" maxlength="6" autocomplete="off" placeholder="000123" style="font-size:22px;letter-spacing:3px"></div>' +
    (o.codigo ? '<div class="sub" style="margin-top:8px">Escreva na linha da etiqueta o código do cliente: <b class="cod-cli">' + esc(o.codigo) + '</b></div>' : ''),
    function () { var v = soNumeros($('#teq').value); if (!v) throw new Error('Digite o número da etiqueta.'); return api('tecLigarEtiqueta', TT, n, v); }, 'Ligar ao cliente');
}


function concluir(l) { var s = prompt('O que foi feito para resolver?'); if (s !== null) acao(apiT('concluirOS', l, s), 'OS concluída'); }


/* ---------- Estoque (controle rígido) ---------- */
var EST_ABA = 'almox';
var NOMES_ACAO = { entrada: 'Entrada (compra)', retirada: 'Retirada pelo técnico', devolucao: 'Devolução do técnico', uso: 'Instalado no cliente', perda: 'Perda / extravio', comodato: 'Comodato direto (sem técnico)', ajuste: 'Ajuste de inventário', cadastrar_seriais: 'Cadastrar seriais do estoque atual' };
function prodPorCod(c) { return D.estoque.filter(function (e) { return String(e['Código']) === String(c); })[0] || {}; }
function seriado(p) { var v = String(p['Controle por serial'] || ''); return v ? v === 'Sim' : ['ONU', 'Roteador'].indexOf(String(p['Categoria'])) >= 0; }
PAGINAS.estoque = function () {
  var total = D.estoque.reduce(function (a, e) { return a + num(e['Valor em estoque (R$)']); }, 0);
  var mt = D.materialTecnicos || {}, comTec = Object.keys(mt).reduce(function (a, t) { return a + mt[t].valor; }, 0);
  var pend = (D.pedidos || []).filter(function (p) { return p['Situação'] === 'Pendente'; });
  var integ = D.integridade;
  var cConf = (D.compras || []).filter(function (c) { return c['Situação'] === 'A conferir'; }).length;
  var abas = [['almox', 'Almoxarifado'], ['tecnicos', 'Com os técnicos'], ['pedidos', 'Pedidos' + (pend.length ? ' (' + pend.length + ')' : '')], ['compras', 'Compras' + (cConf ? ' (' + cConf + ')' : '')], ['movs', 'Movimentos'], ['seriais', 'Seriais'], ['equipe', 'Técnicos'], ['confs', 'Conferências'], ['relat', 'Relatório do mês']];
  var h = topo('Estoque — controle rígido', 'Almoxarifado ' + brl(total) + ' · com os técnicos ' + brl(comTec) + ' · ' + (integ ? (integ.ok ? 'integridade OK (' + esc(integ.quando) + ')' : '<b style="color:#f87171">' + esc(integ.problema) + '</b>') : 'integridade ainda não verificada'),
    '<button class="pri" onclick="formRetiradaVarios()">Retirada de vários</button><button class="pri" onclick="formMov(\\'retirada\\')">Retirada</button><button class="pri" onclick="formMov(\\'devolucao\\')">Devolução</button><button onclick="formMov(\\'uso\\')">Instalado</button><button onclick="formMov(\\'entrada\\')">Entrada</button><button onclick="formCompra()">Compra na loja</button><button onclick="menuMov()">Mais…</button>');
  var al = D.alertasEstoque || [];
  if (al.length) h += '<div class="card" style="margin-bottom:12px;border-color:#7f1d1d"><h3>Atenção no estoque</h3><div class="feed">' + al.map(function (a) { return '<div><span class="chip ' + a.nivel + '">' + (a.nivel === 'er' ? 'grave' : 'atenção') + '</span> ' + esc(a.texto) + '</div>'; }).join('') + '</div></div>';
  h += '<div class="lin" style="margin-bottom:10px">' + abas.map(function (a) { return '<button class="pq' + (EST_ABA === a[0] ? ' pri' : '') + '" onclick="EST_ABA=\\'' + a[0] + '\\';PAGINAS.estoque()">' + a[1] + '</button>'; }).join('') + '</div><div class="card">';
  if (EST_ABA === 'almox') h += tabela([['Produto', function (e) { return '<b>' + esc(e['Produto']) + '</b><div class="sub">' + esc(e['Código']) + ' · ' + esc(e['Categoria']) + (seriado(e) ? ' · por serial' : '') + (e['Ativo'] === 'Não' ? ' · <b>desativado</b>' : '') + '</div>'; }], ['No almoxarifado', function (e) { return '<b>' + esc(e['Saldo atual']) + '</b> ' + esc(e['Unidade']) + '<div class="sub">mínimo ' + esc(e['Estoque mínimo']) + '</div>'; }],
      ['Com técnicos', function (e) { var q = 0; Object.keys(mt).forEach(function (t) { q += (mt[t].itens[e['Código']] || { qtd: 0 }).qtd; }); return q ? q + ' ' + esc(e['Unidade']) : '—'; }],
      ['Situação', function (e) { return chipStatus(e['Situação']) + (num(e['Comprar (quantidade sugerida)']) ? '<div style="color:var(--am)">comprar ' + esc(e['Comprar (quantidade sugerida)']) + '</div>' : ''); }], ['Valor', function (e) { return brl(e['Valor em estoque (R$)']); }],
      ['', function (e) { return '<button class="pq" onclick="formProduto(' + e._linha + ')">Editar</button>'; }]], D.estoque, 'Nenhum produto.') + '<div style="margin-top:10px"><button class="pq" onclick="formProduto()">+ Produto</button></div>';
  if (EST_ABA === 'tecnicos') {
    var ts = Object.keys(mt).filter(function (t) { return Object.keys(mt[t].itens).length; });
    h += ts.length ? ts.map(function (t) {
      return '<div style="padding:10px 0;border-bottom:1px solid var(--bd)"><div class="lin" style="justify-content:space-between"><b style="font-size:15px">' + esc(t) + '</b><span>' + brl(mt[t].valor) + ' em material <button class="pq" onclick="conferir(\\'' + esc(t) + '\\')">Conferir</button></span></div>' +
        tabela([['Material', function (k) { return esc(mt[t].itens[k].produto); }], ['Quantidade', function (k) { return mt[t].itens[k].qtd + ' ' + esc(mt[t].itens[k].unidade); }],
          ['Há quanto tempo', function (k) { var d = mt[t].itens[k].dias; return '<span class="chip ' + (d >= num(D.cfgEstoque.dias_bloqueio) ? 'er' : d >= num(D.cfgEstoque.dias_alerta) ? 'al' : 'ok') + '">' + d + ' dias</span>'; }],
          ['Seriais', function (k) { return esc(mt[t].seriais.filter(function (s) { var x = D.seriais.filter(function (y) { return String(y['Serial / MAC']) === s; })[0]; return x && String(x['Código do produto']) === k; }).join(', ')); }]], Object.keys(mt[t].itens)) + '</div>';
    }).join('') : '<div class="vazio">Nenhum material com técnicos agora.</div>';
  }
  if (EST_ABA === 'pedidos') h += tabela([['Quando', function (p) { return esc(p['Data']); }], ['Técnico', function (p) { return '<b>' + esc(p['Técnico']) + '</b>'; }], ['Pedido', function (p) { return esc(p['Quantidade']) + ' x ' + esc(p['Produto']) + '<div class="sub">' + esc(p['Para que (OS / cliente)']) + '</div>'; }],
      ['Situação', function (p) { return chipStatus(p['Situação'] === 'Pendente' ? 'Aberta' : p['Situação'] === 'Entregue' ? 'OK' : 'Cancelada').replace(/>[^<]+</, '>' + esc(p['Situação']) + '<') + '<div class="sub">' + esc(p['Protocolos'] || p['Resposta']) + '</div>'; }],
      ['', function (p) { return p['Situação'] !== 'Pendente' ? '' : '<div class="lin"><button class="pq pri" onclick="formMov(\\'retirada\\',{tecnico:\\'' + esc(p['Técnico']) + '\\',codigo:\\'' + esc(p['Código do produto']) + '\\',quantidade:' + num(p['Quantidade']) + ',pedido:' + p._linha + '})">Entregar</button><button class="pq" onclick="var m=prompt(\\'Motivo da recusa\\');if(m!==null)acao(apiT(\\'recusarPedido\\',' + p._linha + ',m))">Recusar</button></div>'; }]],
      (D.pedidos || []).slice().reverse(), 'Nenhum pedido dos técnicos.');
  if (EST_ABA === 'compras') h += '<div class="lin" style="margin-bottom:8px;justify-content:space-between"><span class="sub">Material comprado direto na loja, com a foto da nota e para onde foi.</span><button class="pq pri" onclick="formCompra()">Registrar compra na loja</button></div>' +
    tabela([['Nº', function (c) { return '<b>' + esc(c['Nº']) + '</b><div class="sub">' + esc(c['Data']) + '</div>'; }], ['Quem comprou', function (c) { return esc(String(c['Quem comprou']).replace(/^Técnico:\\s*/, 'Técnico: ')); }],
      ['Loja / nota', function (c) { return '<b>' + esc(c['Loja / fornecedor']) + '</b><div class="sub">' + esc(c['Nº nota / orçamento']) + '</div>' + brl(c['Valor total (R$)']) + (c['Foto da nota'] ? ' <a target="_blank" href="' + esc(c['Foto da nota']) + '">ver nota</a>' : ''); }],
      ['Para onde vai', function (c) { return '<b>' + esc(c['Para onde vai']) + '</b>' + (c['Nº OS'] ? ' (OS ' + esc(c['Nº OS']) + ')' : '') + (c['Cliente'] ? ' → ' + esc(c['Cliente']) : '') + '<div class="sub">' + esc(c['Justificativa']) + '</div><div class="sub">' + esc(c['Itens']) + '</div>'; }],
      ['Situação', function (c) { return chipStatus({ 'Lançada': 'OK', 'Conferida': 'OK', 'A conferir': 'Aberta', 'Recusada': 'Cancelada' }[c['Situação']] || 'nt').replace(/>[^<]+</, '>' + esc(c['Situação']) + '<') + '<div class="sub">' + esc(c['Protocolos']) + ' ' + esc(c['Resposta']) + (c['Despesa lançada'] ? ' · nas despesas' : '') + '</div>'; }],
      ['', function (c) { return c['Situação'] !== 'A conferir' ? '' : '<div class="lin"><button class="pq pri" onclick="aprovarCompra(\\'' + esc(c['Nº']) + '\\')">Conferi a nota</button><button class="pq" onclick="var m=prompt(\\'Motivo da recusa (o técnico vai ver)\\');if(m!==null)acao(apiT(\\'conferirCompra\\',\\'' + esc(c['Nº']) + '\\',false,m))">Recusar</button></div>'; }]],
      (D.compras || []).slice().reverse(), 'Nenhuma compra na loja registrada.');
  if (EST_ABA === 'movs') h += '<div class="lin" style="margin-bottom:8px"><input id="fm" placeholder="Filtrar: técnico, produto, cliente, serial, protocolo…" style="max-width:360px" value="' + esc(window.FM || '') + '"><button class="pq" onclick="acao(apiT(\\'verificarIntegridade\\').then(function(r){return r.ok?\\'Integridade OK: \\'+r.verificados+\\' movimentos conferidos.\\':\\'\\'+r.problema}))">Verificar integridade</button></div>' +
    tabela([['Protocolo', function (m) { return '<b>' + esc(m['Protocolo'] || '—') + '</b><div class="sub">' + esc(m['Data']) + '</div>'; }], ['Movimento', function (m) { return esc(m['Tipo']) + ': <b>' + esc(m['Quantidade']) + '</b> ' + esc(m['Produto']) + (m['Serial / MAC'] ? '<div class="sub">' + esc(m['Serial / MAC']) + '</div>' : ''); }],
      ['Com quem', function (m) { return esc(m['Técnico']) + (m['Cliente'] ? ' → ' + esc(m['Cliente']) : '') + (m['Nº OS'] ? ' (OS ' + esc(m['Nº OS']) + ')' : '') + '<div class="sub">' + esc(m['Fornecedor / nota fiscal']) + ' ' + esc(m['Observação']) + '</div>'; }],
      ['Assinado', function (m) { return '<div class="sub">' + esc(m['Registrado por']) + '<br>' + esc(m['Confirmação']) + '</div>' + (m['Foto'] ? '<a target="_blank" href="' + esc(m['Foto']) + '">foto</a> ' : '') + (m['Localização'] ? '<a target="_blank" href="https://maps.google.com/?q=' + esc(m['Localização']) + '">local</a>' : ''); }],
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
  var inp = document.createElement('input'); inp.type = 'file'; inp.accept = 'image/*'; inp.capture = 'environment';
  inp.onchange = function () {
    var f = inp.files[0]; if (!f) return;
    toast('Lendo o código…', 15000);
    var pronto = function (v) {
      v = v.map(function (x) { return String(x || '').trim(); }).filter(function (x) { return x; });
      if (!v.length) { toast('Não achei código na foto. Chegue mais perto, com luz e sem tremer.', 6000); return; }
      toast('Lido: ' + v.join(', ')); cb(v);
    };
    var zxing = function () {
      return carregarScript('https://unpkg.com/@zxing/library@0.20.0/umd/index.min.js', 'ZXing').then(function (Z) {
        var url = URL.createObjectURL(f);
        return new Z.BrowserMultiFormatReader().decodeFromImageUrl(url).then(function (r) { URL.revokeObjectURL(url); pronto([r.getText()]); });
      }).catch(function () { pronto([]); });
    };
    if ('BarcodeDetector' in window) createImageBitmap(f).then(function (img) { return new BarcodeDetector().detect(img); }).then(function (r) { var v = r.map(function (x) { return x.rawValue; }); if (v.length) pronto(v); else zxing(); }).catch(zxing);
    else zxing();
  };
  inp.click();
}


function recibo(m) {
  var t = D.tecnicos.filter(function (x) { return x['Nome'] === m['Técnico']; })[0];
  if (!t || !t['WhatsApp']) return '';
  var txt = 'Recibo ' + D.nome + '\\nProtocolo: ' + m['Protocolo'] + '\\nData: ' + m['Data'] + '\\n' + m['Tipo'] + ': ' + m['Quantidade'] + ' x ' + m['Produto'] + (m['Serial / MAC'] ? '\\nSerial: ' + m['Serial / MAC'] : '') + (m['Cliente'] ? '\\nCliente: ' + m['Cliente'] : '') + '\\nConfirmação: ' + m['Confirmação'];
  return '<a class="chip" target="_blank" title="Enviar recibo ao técnico" href="' + wa(t['WhatsApp'], txt) + '">recibo</a>';
}
function menuMov() {
  abrirModal('<h3>Movimentar estoque</h3><div class="grid">' + Object.keys(NOMES_ACAO).map(function (a) { return '<button onclick="formMov(\\'' + a + '\\')">' + NOMES_ACAO[a] + '</button>'; }).join('') + '</div><div style="margin-top:12px"><button onclick="fecharModal()">Fechar</button></div>');
}
function formMov(a, pre) {
  pre = pre || {};
  var tecs = D.tecnicos.filter(function (t) { return t['Ativo'] !== 'Não'; }).map(function (t) { return t['Nome']; });
  var precisaTec = ['retirada', 'devolucao', 'uso', 'perda'].indexOf(a) >= 0;
  if (precisaTec && !tecs.length) { toast('Cadastre os técnicos primeiro (aba Técnicos).', 5000); EST_ABA = 'equipe'; ir('estoque'); return; }
  var c = [campo('codigo', 'Produto', pre.codigo || '', null, D.estoque.filter(function (e) { return e['Ativo'] !== 'Não' || String(e['Código']) === String(pre.codigo || ''); }).map(function (e) { return e['Código']; }))];
  if (precisaTec) c.push(campo('tecnico', 'Técnico', pre.tecnico || '', null, tecs));
  if (a !== 'cadastrar_seriais') c.push(campo('quantidade', a === 'ajuste' ? 'Quantidade (+ soma, − tira)' : 'Quantidade', pre.quantidade || 1, 'number'));
  if (a === 'entrada') c.push(campo('fornecedor', 'Fornecedor e nº da nota fiscal (obrigatório)', ''));
  if (a === 'uso' || a === 'comodato') { c.push(campo('cliente', 'Cliente', '', null, D.clientes.map(function (x) { return x['Nome']; }))); }
  if (a === 'uso' || a === 'retirada') c.push(campo('os', 'Nº da OS' + (a === 'uso' ? ' (obrigatório)' : ''), ''));
  if (a === 'devolucao') c.push(campo('condicao', 'Estado do material', 'bom', null, ['bom', 'defeito']));
  c.push(campo('responsavel', 'Quem está registrando', D.usuario || ''));
  var extra = '<div style="margin-top:8px"><button type="button" class="pq" onclick="lerNoFormMov()">Ler o código de barras do produto (a contagem soma sozinha)</button><span class="sub" id="lnm"></span></div>' +
    '<div id="sx"><label>Seriais / MAC (um por linha) — obrigatório para produto com serial</label><textarea data-k="seriais" rows="3" placeholder="Leia com o leitor de código de barras ou digite"></textarea><button type="button" class="pq" style="margin-top:6px" onclick="lerCodigoFoto(function(v){var t=document.querySelector(\\'#mc [data-k=seriais]\\');t.value=(t.value?t.value.trim()+\\'\\\\n\\':\\'\\')+v.join(\\'\\\\n\\');})">Ler serial pela câmera</button></div>' +
    '<label>' + (['ajuste', 'perda'].indexOf(a) >= 0 ? 'Motivo (obrigatório, mínimo 10 letras)' : a === 'devolucao' ? 'Observação (se defeito, descreva)' : 'Observação') + '</label><textarea data-k="obs" rows="2"></textarea>' +
    (a === 'devolucao' ? '<div class="card" style="margin-top:12px;border-color:var(--az)"><b>Conferência no almoxarifado</b><div class="sub">' + (D.funcao === 'Gestor' || D.funcao === 'Estoque' ? 'Confira o material na mão. A devolução fica registrada como conferida por ' + esc(D.usuario) + '.' : 'Só quem é do Estoque ou o Gestor pode registrar a devolução, com o próprio login.') + '</div></div>' : '') +
    ((a === 'retirada' || a === 'devolucao') && D.cfgEstoque.exige_pin === 'sim' ? '<div class="card" style="margin-top:12px;border-color:var(--az)"><b>Assinatura do técnico</b><div class="sub">O técnico digita o PIN dele para confirmar. Quem ainda não tem PIN cria no app dele, no botão "Meu PIN".</div><input type="password" inputmode="numeric" data-k="pin" placeholder="PIN do técnico" style="margin-top:6px"></div>' : '') +
    (a === 'uso' ? '<label>Foto do aparelho instalado (com a etiqueta do serial)</label><input type="file" accept="image/*" capture="environment" id="ffoto">' : '') +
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
  return '<div class="card" style="border-color:var(--az);margin-bottom:10px"><label style="margin-top:0">Foto da nota / orçamento da loja (obrigatória)</label><input type="file" accept="image/*" capture="environment" id="cf">' +
    (CP.ia ? '<button type="button" class="pq" style="margin-top:6px" onclick="iaNota()">Ler a nota com IA (preenche sozinho)</button>' : '') + '</div>' +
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
  d.innerHTML = (desc ? '<div class="sub">Na nota: ' + esc(desc) + '</div>' : '') + '<div class="lin"><select class="ic" style="flex:2"><option value="">— escolha o produto —</option>' + CP.produtos.map(function (p) { return '<option value="' + esc(p.codigo) + '"' + (p.codigo === cod ? ' selected' : '') + '>' + esc(p.produto) + '</option>'; }).join('') + '</select><input class="iq" type="number" value="' + (q || 1) + '" style="max-width:80px"><button type="button" class="pq" onclick="this.closest(\\'.it\\').remove()"></button></div><textarea class="is" rows="2" placeholder="Seriais / MAC, um por linha" style="display:none;margin-top:6px"></textarea>';
  $('#ci').appendChild(d);
  var sel = d.querySelector('.ic'); function mostra() { var p = CP.produtos.filter(function (x) { return x.codigo === sel.value; })[0]; d.querySelector('.is').style.display = p && p.seriado ? '' : 'none'; }
  sel.onchange = mostra; mostra();
}
function lerCompra() {
  var itens = []; document.querySelectorAll('#ci .it').forEach(function (d) { var c = d.querySelector('.ic').value; if (c) itens.push({ codigo: c, quantidade: d.querySelector('.iq').value, seriais: d.querySelector('.is').value }); });
  return lerFoto('#cf').then(function (f) {
    return { foto: f, loja: $('#cl1').value, nota: $('#cn').value, valor: $('#cv').value, destino: $('#cd').value, os: $('#co').value, cliente: $('#cc').value, justificativa: $('#cj').value, itens: itens, outros: $('#cx').value, quem: ($('#cq2') || {}).value, despesa: $('#cdp') ? ($('#cdp').checked ? 'sim' : 'nao') : undefined };
  });
}
function iaNota() {
  if (!$('#cf').files[0]) { toast('Tire a foto da nota primeiro.'); return; }
  toast('Lendo a nota…', 30000);
  lerFoto('#cf').then(function (f) { return api('lerNotaComIA', CP.token, f); }).then(function (r) {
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
  abrirModal('<h3>Compra na loja</h3><div class="sub">Para quando alguém vai buscar material direto na loja. O material entra no almoxarifado.</div>' +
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
  tecForm('Comprei material na loja', '<div class="sub">Tire a foto da nota e diga para onde vai. O escritório confere e o material entra no seu nome.</div>' + htmlCompra(TM.clientes, TM.os.map(function (o) { return [o.numero, o.cliente]; })),
    function () { return lerCompra().then(function (c) { return api('registrarCompraTecnico', TT, c); }); });
}
function lerFoto(sel) {
  return new Promise(function (ok) {
    var inp = typeof sel === 'string' ? document.querySelector(sel) : sel;
    if (!inp || !inp.files || !inp.files[0]) return ok('');
    var img = new Image(), r = new FileReader();
    r.onload = function () { img.onload = function () { var m = 1280, w = img.width, h = img.height, k = Math.min(1, m / Math.max(w, h)); var cv = document.createElement('canvas'); cv.width = w * k; cv.height = h * k; cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height); ok(cv.toDataURL('image/jpeg', 0.7)); }; img.onerror = function () { ok(''); }; img.src = r.result; };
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
  abrirModal('<h3>' + esc(s) + '</h3><div id="hs" class="vazio">Carregando…</div><div style="margin-top:12px"><button onclick="fecharModal()">Fechar</button></div>');
  apiT('historicoSerial', s).then(function (r) {
    $('#hs').className = '';
    $('#hs').innerHTML = (r.info ? '<p>Agora: <b>' + esc(r.info['Situação']) + '</b> ' + esc(r.info['Técnico'] || r.info['Cliente']) + '</p>' : '<p>Serial não cadastrado.</p>') +
      tabela([['Quando', function (m) { return esc(m['Protocolo']) + '<div class="sub">' + esc(m['Data']) + '</div>'; }], ['O que', function (m) { return esc(m['Tipo']) + ' ' + esc(m['Técnico']) + (m['Cliente'] ? ' → ' + esc(m['Cliente']) : ''); }], ['', function (m) { return m['Foto'] ? '<a target="_blank" href="' + esc(m['Foto']) + '">Ver foto</a>' : ''; }]], r.movimentos);
  }).catch(function (e) { $('#hs').textContent = e.message; });
}
function formTecnico(l) {
  var t = l ? D.tecnicos.filter(function (x) { return x._linha === l; })[0] : { 'Ativo': 'Sim' };
  formulario(l ? 'Editar técnico' : 'Novo técnico', [campo('Nome', 'Nome', t['Nome']), campo('WhatsApp', 'WhatsApp', t['WhatsApp']), campo('CPF', 'CPF', t['CPF']), campo('Ativo', 'Ativo', t['Ativo'] || 'Sim', null, ['Sim', 'Não']),
    campo('Limite em mãos (R$)', 'Limite de material em mãos (R$, vazio = sem limite)', t['Limite em mãos (R$)']), campo('Observações', 'Observações', t['Observações']),
    l ? campo('_pin', 'PIN do técnico', 'manter', null, ['manter', 'apagar o PIN (ele cria outro no app)']) : ''],
    function (o) { var p = o._pin; delete o._pin; return apiT('salvarTecnico', l || null, o, /^apagar/.test(p || '') ? 'LIMPAR' : ''); },
    '<div class="sub" style="margin-top:8px">O próprio técnico cria o PIN dele no app (botão "Meu PIN"). O PIN é a assinatura das retiradas e devoluções. Ninguém consegue ver o PIN.</div>');
}


function conferir(t) {
  var it = (D.materialTecnicos[t] || { itens: {} }).itens;
  var cods = Object.keys(it);
  abrirModal('<h3>Conferência — ' + esc(t) + '</h3><div class="sub">Conte o que o técnico tem em mãos agora. Para produto com serial, marque os seriais que você viu.</div>' +
    cods.map(function (k) {
      var p = prodPorCod(k);
      if (seriado(p)) return '<div style="margin-top:10px"><b>' + esc(it[k].produto) + '</b> (sistema: ' + it[k].qtd + ')<br>' + D.materialTecnicos[t].seriais.filter(function (s) { var x = D.seriais.filter(function (y) { return String(y['Serial / MAC']) === s; })[0]; return x && String(x['Código do produto']) === k; }).map(function (s) { return '<label style="display:inline-block;margin-right:12px"><input type="checkbox" class="cs" value="' + esc(s) + '" style="width:auto"> ' + esc(s) + '</label>'; }).join('') + '</div>';
      return '<label>' + esc(it[k].produto) + ' — sistema diz ' + it[k].qtd + ' ' + esc(it[k].unidade) + '. Contado:</label><input type="number" class="cq" data-c="' + esc(k) + '" value="">';
    }).join('') + '<div id="cr" style="margin-top:12px"></div><div class="lin" style="margin-top:12px"><button class="pri" id="cb">Comparar</button><button onclick="fecharModal()">Cancelar</button></div>');
  function dados() { var c = {}; document.querySelectorAll('.cq').forEach(function (e) { c[e.getAttribute('data-c')] = e.value; }); var s = []; document.querySelectorAll('.cs:checked').forEach(function (e) { s.push(e.value); }); return [c, s]; }
  $('#cb').onclick = function () {
    var d = dados();
    apiT('conferirTecnico', t, d[0], d[1], false).then(function (r) {
      var falta = r.itens.some(function (i) { return i.diferenca < 0; });
      $('#cr').innerHTML = tabela([['Material', function (i) { return esc(i.produto); }], ['Sistema', function (i) { return i.sistema; }], ['Contado', function (i) { return i.contado; }], ['Resultado', function (i) { return i.diferenca === 0 ? '<span class="chip ok">OK</span>' : i.diferenca < 0 ? '<span class="chip er">faltam ' + (-i.diferenca) + '</span> ' + esc(i.faltando.join(', ')) : '<span class="chip al">sobram ' + i.diferenca + '</span>'; }]], r.itens) +
        '<p>' + (falta ? 'Ao confirmar, a falta vira <b>perda assinada em nome de ' + esc(t) + '</b> e você é avisado.' : 'Tudo confere.') + '</p>';
      $('#cb').textContent = 'Confirmar conferência'; $('#cb').onclick = function () { var d2 = dados(); acao(apiT('conferirTecnico', t, d2[0], d2[1], true).then(function () { fecharModal(); return 'Conferência registrada.'; })); };
    }).catch(function (e) { toast(e.message); });
  };
}
function formProduto(l) {
  var e = l ? D.estoque.filter(function (x) { return x._linha === l; })[0] : { 'Unidade': 'un' };
  formulario(l ? 'Editar produto' : 'Novo produto', [campo('Código', 'Código', e['Código']), campo('Produto', 'Nome do produto', e['Produto']), campo('Categoria', 'Categoria', e['Categoria'] || 'ONU', null, opsCom(e['Categoria'], ['ONU', 'Roteador', 'Cabo / Fibra', 'Conectores', 'CTO / Splitter', 'Rádio / Rede', 'Energia', 'Fixação / Acessórios', 'Ferramentas', 'Outros'])),
    campo('Unidade', 'Unidade', e['Unidade'], null, opsCom(e['Unidade'], ['un', 'm', 'cx', 'rolo', 'pç', 'pct', 'kit'])), campo('Estoque mínimo', 'Estoque mínimo', e['Estoque mínimo'], 'number'), campo('Custo unitário (R$)', 'Custo unitário', e['Custo unitário (R$)'] ? num(e['Custo unitário (R$)']).toFixed(2).replace('.', ',') : ''),
    campo('Controle por serial', 'Controle por serial/MAC (um por unidade)', e['Controle por serial'] || (seriado(e) ? 'Sim' : 'Não'), null, ['Sim', 'Não']), campo('Código de barras', 'Código de barras ou QR do produto (opcional)', e['Código de barras'] || ''), campo('Ativo', 'Ativo (Não = some da lista do técnico)', e['Ativo'] === 'Não' ? 'Não' : 'Sim', null, ['Sim', 'Não'])],
    function (o) { o['Custo unitário (R$)'] = num(o['Custo unitário (R$)']); o['Estoque mínimo'] = num(o['Estoque mínimo']); return apiT('salvarLinha', 'Estoque', l || null, o); },
    '<button type="button" class="pq" style="margin-top:8px" onclick="lerCodigoFoto(function(v){document.querySelector(\\'#mc [data-k=&quot;Código de barras&quot;]\\').value=v[0];})">Ler o código de barras da caixa</button>');
}


/* ================= App do técnico (celular) ================= */
var TT = '', TM = null, TTIMER = null;


function appTecnico() {
  try { TT = localStorage.getItem('ttk') || ''; } catch (e) {}
  if (TT) return carregarTec();
  telaLogin();
}


function sairTec() { var t = TT; TT = ''; TM = null; clearInterval(TTIMER); try { localStorage.removeItem('ttk'); } catch (e) {} if (t) api('sair', t).catch(function () {}); telaLogin(); }


function carregarTec(silencioso) {
  $('#login').style.display = 'block'; $('#app').style.display = 'none';
  $('#login').style.maxWidth = '600px'; $('#login').style.margin = '12px auto';
  if (!silencioso) $('#login').innerHTML = '<div class="vazio">Carregando…</div>';
  clearInterval(TTIMER);
  TTIMER = setInterval(function () { if (TT && (!$('#modal').style.display || $('#modal').style.display === 'none')) carregarTec(true); }, 60000);
  return api('meuMaterial', TT).then(function (m) { TM = m; var y = window.scrollY; telaTec(); if (silencioso) window.scrollTo(0, y); })
    .catch(function (e) { if (/SESSAO/.test(e.message)) sairTec(); else if (!silencioso) $('#login').innerHTML = '<div class="card">' + esc(e.message) + '<br><button onclick="carregarTec()">Tentar de novo</button></div>'; });
}


/* ---------- Comunicação ---------- */
PAGINAS.comunicacao = function () {
  var bairros = []; D.clientes.forEach(function (c) { if (c['Bairro'] && bairros.indexOf(c['Bairro']) < 0) bairros.push(c['Bairro']); });
  var equips = D.equipamentos.map(function (e) { return e['Nome']; });
  $('#main').innerHTML = topo('Comunicação com clientes', 'Monte a mensagem, escolha quem recebe e envie pelo WhatsApp.') +
    '<div class="grid g2"><div class="card"><label>Para quem</label><select id="cq"><option value="todos">Todos os clientes ativos</option><option value="atraso">Só quem está em atraso</option>' +
    bairros.map(function (b) { return '<option value="b:' + esc(b) + '">Bairro: ' + esc(b) + '</option>'; }).join('') + equips.map(function (e) { return '<option value="e:' + esc(e) + '">Ligados em: ' + esc(e) + '</option>'; }).join('') + '</select>' +
    '<label>Mensagem (use {nome} para o primeiro nome)</label><textarea id="ct" rows="6">Olá {nome}! Aviso do ' + esc(D.nome) + ': </textarea><div class="lin" style="margin-top:10px"><button onclick="iaMsg()">IA escreve</button><button class="pri" onclick="listaCom()">Montar lista</button></div></div>' +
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
  $('#main').innerHTML = topo('Copiloto IA', D.ia ? 'Pergunte em português. Ele responde lendo seus dados de agora.' : 'Sem a chave da IA ele mostra o resumo. Coloque a chave em Configurações para conversar livremente.') +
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
    var url = String(c.app_tecnico || '').replace('?app=tecnico', '');
    $('#main').innerHTML = topo('Configurações', 'Tudo fica guardado no seu Google. Chaves e senhas não aparecem na planilha.') +
      '<div class="grid g2"><div class="card"><div class="f2" id="cf">' +
      '<div style="grid-column:1/-1"><h3>Provedor</h3></div>' +
      campo('nome_provedor', 'Nome do provedor', c.nome_provedor) + campo('fone_atendimento', 'Telefone/WhatsApp do atendimento (o técnico liga para cá e ele sai na etiqueta do QR)', c.fone_atendimento) +
      campo('logo_url', 'Logotipo: link https da imagem (ou envie ao lado)', c.logo_url) +
      '<div style="grid-column:1/-1"><h3 style="margin-top:12px">Cobrança</h3></div>' +
      campo('pix_chave', 'Chave PIX', c.pix_chave) + campo('pix_nome', 'Nome do recebedor do PIX (como no banco)', c.pix_nome) + campo('pix_cidade', 'Cidade do recebedor do PIX', c.pix_cidade) +
      sn('cobranca_gerar_auto', 'Gerar as faturas sozinho no dia 1º') + sn('cobranca_lembrete', 'Mandar lembrete antes do vencimento') + campo('cobranca_dias_antes', 'Lembrete quantos dias antes', c.cobranca_dias_antes, 'number') +
      '<div style="grid-column:1/-1" class="sub">Atraso além da tolerância (aba Configurações da planilha) só marca o cliente para bloquear. Quem bloqueia é você, na tela Financeiro.</div>' +
      '<div style="grid-column:1/-1"><h3 style="margin-top:12px">Assistente e avisos</h3></div>' +
      campo('email_avisos', 'E-mail para avisos (vazio = ' + esc(c.email_dono) + ')', c.email_avisos) + sn('avisos_email', 'Avisar por e-mail') +
      campo('telegram_token', 'Telegram: token do robô', c.telegram_token) + campo('telegram_chat', 'Telegram: seu chat id', c.telegram_chat) +
      campo('cpu_alerta', 'Alerta de CPU acima de (%)', c.cpu_alerta, 'number') + campo('temp_alerta', 'Alerta de temperatura acima de (°C)', c.temp_alerta, 'number') +
      campo('queda_pppoe_pct', 'Queda de clientes: alerta se cair mais de (%)', c.queda_pppoe_pct, 'number') + campo('os_apos_min', 'Abrir OS urgente se durar mais de (min)', c.os_apos_min, 'number') +
      sn('bloqueio_na_rb', 'Ao bloquear/liberar, fazer também na RB (PPPoE)') +
      campo('anthropic_key', 'Chave de uma IA paga (Anthropic), opcional: sem ela o sistema funciona em modo regras', c.anthropic_key) +
      campo('whatsapp_url', 'WhatsApp: URL de envio do gateway', c.whatsapp_url) + campo('whatsapp_token', 'WhatsApp: token do gateway', c.whatsapp_token) + campo('whatsapp_dono', 'Seu WhatsApp (para avisos)', c.whatsapp_dono) +
      '<div style="grid-column:1/-1"><h3 style="margin:16px 0 0">Estoque e técnicos</h3></div>' +
      sn('estoque_exige_pin', 'Retirada e devolução só com PIN do técnico') + sn('estoque_exige_foto', 'Foto obrigatória ao instalar aparelho com serial') + sn('estoque_exige_gps', 'Localização obrigatória ao instalar') +
      campo('estoque_dias_alerta', 'Avisar material parado com o técnico após (dias)', c.estoque_dias_alerta, 'number') + campo('estoque_dias_bloqueio', 'Bloquear novas retiradas após (dias parado)', c.estoque_dias_bloqueio, 'number') +
      sn('login_tecnico_pin', 'Técnico ainda pode entrar só com nome e PIN (desligue quando todos tiverem cadastro)') +
      '</div><div class="lin" style="margin-top:14px"><button class="pri" id="bsc">Salvar</button><button onclick="acao(apiT(\\'testarAviso\\'))">Testar aviso</button></div></div>' +
      '<div class="card"><h3>Logotipo</h3><div id="lgv">' + (D.logo ? '<div class="logobox"><img src="' + esc(D.logo) + '"></div>' : '<div class="sub">Sem logotipo.</div>') + '</div><input type="file" accept="image/png,image/jpeg" id="lgf" style="margin-top:8px"><div class="lin" style="margin-top:8px"><button class="pq" onclick="enviarLogo()">Enviar logotipo</button>' + (D.logo ? '<button class="pq" onclick="acao(apiT(\\'salvarLogo\\',\\'\\'),\\'Logotipo removido\\')">Remover</button>' : '') + '</div><div class="sub">A imagem fica no seu Google Drive (pasta ProvedorIA - Arquivos), sem ficar pública.</div>' +
      '<h3 style="margin-top:20px">Vigia 24 horas</h3><p>' + (c.automacao_ligada ? 'Ligado: lê as RBs a cada 5 minutos e manda o resumo do dia às 7h (com cobrança e lista para bloquear).' : 'Desligado.') + '</p><button onclick="ligarVigia()">' + (c.automacao_ligada ? 'Religar' : 'Ligar agora') + '</button>' +
      '<h3 style="margin-top:20px">Links</h3><label>Sistema (equipe entra e se cadastra)</label><input readonly value="' + esc(url) + '" onclick="this.select()"><label>App do técnico</label><input readonly value="' + esc(c.app_tecnico) + '" onclick="this.select()">' +
      '<label>Webhook do WhatsApp (no seu gateway, aponte as mensagens recebidas para cá)</label><input readonly value="' + esc(c.webhook) + '" onclick="this.select()"></div></div>';
    $('#bsc').onclick = function () { var o = {}; document.querySelectorAll('#cf [data-k]').forEach(function (e) { o[e.getAttribute('data-k')] = e.value; }); acao(apiT('salvarConfig', o), 'Configurações salvas'); };
  }).catch(function (e) { toast(e.message); });
};


/* ---------- v2.3 ---------- */
var REDEF = '';

var SIT = null;

function marcaLogin(sub) {
  var logo = SIT && SIT.logo ? '<div class="logobox"><img src="' + esc(SIT.logo) + '" alt=""></div>' : '';
  return logo + '<h2 class="marca-st-login" role="img" aria-label="SILVERIOTECH" style="margin:0">' + LOGO_ST_CLARO + '</h2><div class="sub">' + esc(SIT ? SIT.nome : '') + '</div>' + (sub ? '<p style="margin-bottom:0">' + sub + '</p>' : '');
}

function caixaLogin(html) {
  document.body.classList.remove('modo-tec'); $('#login').onclick = null;
  $('#login').style.maxWidth = ''; $('#login').style.margin = '';
  $('#app').style.display = 'none'; $('#login').style.display = 'block';
  $('#login').innerHTML = '<div class="card">' + html + '</div>';
}

function erroLogin(e) { var el = $('#le'); if (el) el.textContent = e.message || String(e); }

function botaoOcupado(b, t) { b.disabled = !!t; if (t) { b._t = b._t || b.textContent; b.textContent = t; } else if (b._t) b.textContent = b._t; }

function entrou(r) {
  if (r.tecnico) { TT = r.token; try { localStorage.setItem('ttk', TT); localStorage.setItem('tnome', r.nome); } catch (e) {} carregarTec(); return; }
  TK = r.token; try { sessionStorage.setItem('ptk', TK); } catch (e) {}
  iniciar();
}

function telaPrimeiroGestor() {
  var leg = SIT.legado;
  caixaLogin(marcaLogin('<b>Primeiro acesso:</b> cadastre o gestor (quem tem acesso a tudo).') +
    '<label>Seu nome</label><input id="pg1"><label>Seu e-mail</label><input id="pg2" type="email"><label>Crie sua senha (mínimo 6)</label><input id="pg3" type="password"><label>Repita a senha</label><input id="pg4" type="password">' +
    '<div style="margin-top:14px"><button class="pri" id="be" style="width:100%;padding:11px">Cadastrar e entrar</button></div><div id="le" style="color:#f87171;margin-top:10px"></div>');
  $('#be').onclick = function () {
    $('#le').textContent = '';
    if ($('#pg3').value !== $('#pg4').value) { $('#le').textContent = 'As senhas não são iguais.'; return; }
    botaoOcupado($('#be'), 'Cadastrando…');
    api('criarPrimeiroGestor', $('#pg1').value, $('#pg2').value, $('#pg3').value, '').then(entrou).catch(function (e) { erroLogin(e); botaoOcupado($('#be')); });
  };
}

function telaCadastro() {
  caixaLogin(marcaLogin('<b>Criar meu cadastro.</b> O gestor aprova antes do primeiro acesso.') +
    '<label>Nome completo</label><input id="cd1"><label>E-mail</label><input id="cd2" type="email"><label>WhatsApp</label><input id="cd3" inputmode="tel">' +
    '<label>Sua função</label><select id="cd4">' + ['Técnico', 'Atendente', 'Administrativo', 'Estoque'].map(function (f) { return '<option' + (MODO === 'tecnico' && f === 'Técnico' ? ' selected' : '') + '>' + f + '</option>'; }).join('') + '</select>' +
    '<label>Crie sua senha (mínimo 6)</label><input id="cd5" type="password"><label>Repita a senha</label><input id="cd6" type="password">' +
    '<div class="sub" style="margin-top:6px">Só você sabe a sua senha. Nem o gestor consegue ver.</div>' +
    '<div class="lin" style="margin-top:14px"><button class="pri" id="be">Enviar cadastro</button><button onclick="telaLogin()">Voltar</button></div><div id="le" style="color:#f87171;margin-top:10px"></div>');
  $('#be').onclick = function () {
    $('#le').textContent = '';
    if ($('#cd5').value !== $('#cd6').value) { $('#le').textContent = 'As senhas não são iguais.'; return; }
    botaoOcupado($('#be'), 'Enviando…');
    api('pedirCadastro', $('#cd1').value, $('#cd2').value, $('#cd3').value, $('#cd4').value, $('#cd5').value)
      .then(function (m) { caixaLogin(marcaLogin() + '<p>' + esc(m) + '</p><button class="pri" onclick="telaLogin()">Ir para o login</button>'); })
      .catch(function (e) { erroLogin(e); botaoOcupado($('#be')); });
  };
}

function telaEsqueci() {
  caixaLogin(marcaLogin('<b>Esqueci a senha.</b> Mandamos um link para o seu e-mail.') +
    '<label>Seu e-mail</label><input id="es1" type="email"><div class="lin" style="margin-top:14px"><button class="pri" id="be">Enviar link</button><button onclick="telaLogin()">Voltar</button></div><div id="le" style="color:#f87171;margin-top:10px"></div>');
  $('#be').onclick = function () {
    botaoOcupado($('#be'), 'Enviando…');
    api('esqueciSenha', $('#es1').value).then(function (m) { caixaLogin(marcaLogin() + '<p>' + esc(m) + '</p><button onclick="telaLogin()">Voltar ao login</button>'); })
      .catch(function (e) { erroLogin(e); botaoOcupado($('#be')); });
  };
}

function telaRedefinir() {
  var tk = REDEF;
  api('situacaoAcesso').then(function (s) { SIT = s; mostra(); }).catch(mostra);
  function mostra() {
    caixaLogin(marcaLogin('<b>Criar senha nova</b>') + '<label>Senha nova (mínimo 6)</label><input id="rd1" type="password"><label>Repita a senha</label><input id="rd2" type="password">' +
      '<div style="margin-top:14px"><button class="pri" id="be">Salvar senha nova</button></div><div id="le" style="color:#f87171;margin-top:10px"></div>');
    $('#be').onclick = function () {
      $('#le').textContent = '';
      if ($('#rd1').value !== $('#rd2').value) { $('#le').textContent = 'As senhas não são iguais.'; return; }
      botaoOcupado($('#be'), 'Salvando…');
      api('redefinirSenha', tk, $('#rd1').value).then(function (m) { REDEF = ''; caixaLogin(marcaLogin() + '<p>' + esc(m) + '</p><button class="pri" onclick="telaLogin()">Entrar</button>'); })
        .catch(function (e) { erroLogin(e); botaoOcupado($('#be')); });
    };
  }
}

function minhaSenha() {
  abrirModal('<h3>Minha senha</h3><label>Senha atual</label><input type="password" id="sa"><label>Senha nova (mínimo 6)</label><input type="password" id="sn1"><label>Repita a senha nova</label><input type="password" id="sn2">' +
    '<div class="lin" style="margin-top:14px"><button class="pri" id="bms">Trocar</button><button onclick="fecharModal()">Cancelar</button></div>');
  $('#bms').onclick = function () {
    if ($('#sn1').value !== $('#sn2').value) { toast('As senhas novas não são iguais.'); return; }
    acao((MODO_TEC() ? api('trocarSenhaTec', TT, $('#sa').value, $('#sn1').value) : apiT('trocarSenha', $('#sa').value, $('#sn1').value)).then(function (m) { fecharModal(); return m; }));
  };
}

function MODO_TEC() { return !!TT && !TK; }

function pode(p) { return !!D && (D.telas || []).indexOf(p) >= 0; }

function ehGestor() { return !!D && D.funcao === 'Gestor'; }

function osAbertas() { return D.os.filter(function (o) { return o['Nº'] && o['Status'] !== 'Concluída' && o['Status'] !== 'Cancelada'; }); }

function naoLidas(n, pref) { var tot = ((D || TM || {}).msgsOS || {})[n] || 0, vistas = 0; try { vistas = +(localStorage.getItem((pref || 'lo_') + n) || 0); } catch (e) {} return Math.max(0, tot - vistas); }

function opsCom(v, lista) { return v && lista.indexOf(v) < 0 ? [v].concat(lista) : lista; }

function mapa(end) { return end ? '<a class="chip" target="_blank" href="https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(end) + '">Mapa</a>' : ''; }

function ligar(tel, rot) { return fone(tel) ? '<a class="chip" href="tel:+' + fone(tel) + '">' + (rot || 'Ligar') + '</a>' : ''; }

function zap(tel, txt, rot) { return fone(tel) ? '<a class="chip" target="_blank" href="' + wa(tel, txt || '') + '">' + (rot || 'WhatsApp') + '</a>' : ''; }

function carregarScript(url, global) {
  return new Promise(function (ok, falha) {
    if (window[global]) return ok(window[global]);
    var s = document.createElement('script'); s.src = url; s.onload = function () { window[global] ? ok(window[global]) : falha(new Error('Não carregou ' + global)); }; s.onerror = function () { falha(new Error('Sem internet para carregar o leitor.')); };
    document.head.appendChild(s);
  });
}

function qrImg(txt, cel) {
  var lib = carregarScript('https://cdn.jsdelivr.net/npm/qrcode-generator@1.4.4/qrcode.min.js', 'qrcode').then(function (q) { var qr = q(0, 'M'); qr.addData(txt); qr.make(); return qr.createImgTag(cel || 4, 8); });
  var espera = new Promise(function (ok, falha) { setTimeout(function () { falha(new Error('demorou')); }, 8000); });
  return Promise.race([lib, espera]).catch(function () { return '<div class="sub" style="color:#334155;padding:6px">Sem internet para desenhar o QR agora. O copia e cola funciona normal.</div>'; });
}

function pixModal(l) {
  abrirModal('<h3>PIX da fatura</h3><div id="px" class="vazio">Gerando…</div><div class="lin" style="margin-top:12px"><button onclick="fecharModal()">Fechar</button></div>');
  apiT('pixFatura', l).then(function (p) {
    return qrImg(p.codigo, 5).then(function (img) {
      $('#px').className = '';
      $('#px').innerHTML = '<p><b>' + esc(p.cliente) + '</b> · ' + brl(p.valor) + ' · vence ' + esc(p.vencimento) + '</p><div style="background:#fff;display:inline-block;padding:6px;border-radius:8px">' + img + '</div>' +
        '<label>PIX copia e cola</label><textarea id="pxc" rows="4" readonly>' + esc(p.codigo) + '</textarea><div class="lin" style="margin-top:8px"><button class="pq" onclick="$(\\'#pxc\\').select();document.execCommand(\\'copy\\');toast(\\'Copiado\\')">Copiar</button>' +
        zap(p.whats, 'Olá, ' + String(p.cliente).split(' ')[0] + '! Segue o PIX da sua fatura de ' + brl(p.valor) + ' (vence ' + p.vencimento + '). É só copiar e colar no app do banco:\\n\\n' + p.codigo, 'Mandar pelo WhatsApp') + '</div>' +
        '<div class="sub" style="margin-top:8px">Confira no app do seu banco, antes de mandar, que o nome e o valor aparecem certos.</div>';
    });
  }).catch(function (e) { $('#px').textContent = e.message; });
}

var CHAT_OS = null;

function chatOS(n, tecnico) {
  CHAT_OS = { n: n, tec: !!tecnico };
  abrirModal('<h3>Mensagens da OS ' + esc(n) + '</h3><div class="sub">' + (tecnico ? 'Conversa com o escritório.' : 'Conversa com o técnico. Ele vê no app dele.') + '</div><div class="chat" id="co" style="min-height:160px;margin-top:8px"><div class="vazio">Carregando…</div></div>' +
    '<div class="lin" style="margin-top:10px;flex-wrap:nowrap"><input id="cm" placeholder="Escreva…"><button class="pri" id="cmb">Enviar</button></div><div style="margin-top:10px"><button onclick="CHAT_OS=null;fecharModal();' + (tecnico ? 'telaTec()' : 'desenhar(true)') + '">Fechar</button></div>');
  var mostra = function (l) {
    if (!CHAT_OS || CHAT_OS.n !== n || !$('#co')) return;
    try { localStorage.setItem((tecnico ? 'lt_' : 'lo_') + n, String(l.length)); } catch (e) {}
    var eu = tecnico ? 'Técnico' : '';
    $('#co').innerHTML = l.length ? l.map(function (m) { var meu = tecnico ? m.funcao === 'Técnico' : m.funcao !== 'Técnico' && m.funcao !== 'Cliente'; return '<div class="msg ' + (meu ? 'eu' : 'ele') + '"><div class="sub" style="color:inherit;opacity:.75">' + esc(m.de) + ' · ' + esc(m.data) + '</div>' + esc(m.texto) + '</div>'; }).join('') : '<div class="vazio">Nenhuma mensagem ainda.</div>';
    $('#co').scrollTop = 1e6;
  };
  var busca = function () { return (tecnico ? api('tecMensagens', TT, n) : apiT('mensagensOS', n)).then(mostra).catch(function (e) { toast(e.message); }); };
  var envia = function () {
    var t = $('#cm').value.trim(); if (!t) return; $('#cm').value = '';
    (tecnico ? api('tecMensagem', TT, n, t) : apiT('enviarMensagemOS', n, t)).then(mostra).catch(function (e) { toast(e.message, 6000); });
  };
  $('#cmb').onclick = envia; $('#cm').onkeydown = function (e) { if (e.key === 'Enter') envia(); };
  busca();
  var t = setInterval(function () { if (!CHAT_OS || CHAT_OS.n !== n || $('#modal').style.display === 'none') { clearInterval(t); return; } busca(); }, 15000);
}

PAGINAS.usuarios = function () {
  var us = D.usuarios || [], url = String(D.appTecnico || '').replace('?app=tecnico', '');
  var pend = us.filter(function (u) { return u['Situação'] === 'Aguardando aprovação'; });
  var acoes = function (u) {
    var b = '';
    if (u['Situação'] === 'Aguardando aprovação') b += '<button class="pq pri" onclick="aprovarUsuario(' + u._linha + ')">Aprovar</button><button class="pq" onclick="if(confirmar(\\'Recusar e apagar o pedido de ' + esc(u['Nome']) + '?\\'))acao(apiT(\\'salvarUsuario\\',' + u._linha + ',\\'remover\\'),\\'Pedido recusado\\')">Recusar</button>';
    else if (u['Situação'] === 'Ativo') b += '<button class="pq" onclick="aprovarUsuario(' + u._linha + ',true)">Mudar função</button><button class="pq" onclick="if(confirmar(\\'Bloquear o acesso de ' + esc(u['Nome']) + '? Ele sai do sistema na hora.\\'))acao(apiT(\\'salvarUsuario\\',' + u._linha + ',\\'bloquear\\'),\\'Acesso bloqueado\\')">Bloquear</button>';
    else b += '<button class="pq" onclick="acao(apiT(\\'salvarUsuario\\',' + u._linha + ',\\'desbloquear\\'),\\'Acesso liberado\\')">Desbloquear</button><button class="pq ver" onclick="if(confirmar(\\'Apagar o cadastro de ' + esc(u['Nome']) + '?\\'))acao(apiT(\\'salvarUsuario\\',' + u._linha + ',\\'remover\\'),\\'Cadastro apagado\\')">Apagar</button>';
    return '<div class="lin">' + b + zap(u['WhatsApp']) + '</div>';
  };
  $('#main').innerHTML = topo('Usuários', 'Cada pessoa cria o próprio cadastro e a própria senha. Você aprova e escolhe a função. Ninguém vê a senha de ninguém.') +
    '<div class="card" style="margin-bottom:12px"><h3>Link para a equipe se cadastrar</h3><input readonly value="' + esc(url) + '" onclick="this.select()"><div class="sub" style="margin-top:6px">Técnicos podem usar o link do app: ' + esc(D.appTecnico) + '</div>' +
    '<div class="lin" style="margin-top:8px"><a class="chip" target="_blank" href="https://wa.me/?text=' + encodeURIComponent('Acesse o sistema do ' + D.nome + ', toque em "Criar meu cadastro" e crie a sua senha: ' + url) + '">Mandar pelo WhatsApp</a></div></div>' +
    (pend.length ? '<div class="card" style="margin-bottom:12px;border-color:var(--am)"><h3>Esperando aprovação (' + pend.length + ')</h3>' + tabela([['Nome', function (u) { return '<b>' + esc(u['Nome']) + '</b><div class="sub">' + esc(u['E-mail']) + '</div>'; }], ['Pediu', function (u) { return esc(u['Função']) + '<div class="sub">' + esc(u['Pediu em']) + '</div>'; }], ['', acoes]], pend) + '</div>' : '') +
    '<div class="card"><h3>Equipe</h3>' + tabela([['Nome', function (u) { return '<b>' + esc(u['Nome']) + '</b><div class="sub">' + esc(u['E-mail']) + '</div>'; }],
      ['Função', function (u) { return esc(u['Função']) + (u['Técnico vinculado'] ? '<div class="sub">técnico: ' + esc(u['Técnico vinculado']) + '</div>' : ''); }],
      ['Situação', function (u) { return chipStatus(u['Situação']); }], ['Último acesso', function (u) { return '<span class="sub">' + esc(u['Último acesso'] || '—') + '</span>'; }], ['', acoes]],
      us.filter(function (u) { return u['Situação'] !== 'Aguardando aprovação'; }), 'Ninguém além de você ainda.') +
    '<div class="sub" style="margin-top:10px"><b>O que cada função vê:</b> Gestor: tudo. Administrativo: clientes, OS, estoque, rede e comunicação (sem o financeiro). Atendente: clientes e valores dos planos, OS, estoque, rede, assistente e comunicação. Estoque: estoque e OS. Técnico: só o app dele (material e as OS dele).</div></div>';
};

function aprovarUsuario(l, mudar) {
  var u = (D.usuarios || []).filter(function (x) { return x._linha === l; })[0]; if (!u) return;
  var tecs = D.tecnicos.map(function (t) { return t['Nome']; });
  abrirModal('<h3>' + (mudar ? 'Mudar função de ' : 'Aprovar ') + esc(u['Nome']) + '</h3><div class="sub">' + esc(u['E-mail']) + '</div><label>Função</label><select id="uf">' + ['Gestor', 'Administrativo', 'Atendente', 'Estoque', 'Técnico'].map(function (f) { return '<option' + (f === u['Função'] ? ' selected' : '') + '>' + f + '</option>'; }).join('') + '</select>' +
    '<div id="utx"><label>Qual técnico do estoque é ele?</label><select id="ut"><option value="">Criar um técnico novo com o nome dele</option>' + tecs.map(function (t) { return '<option' + (t === u['Técnico vinculado'] || t.toLowerCase() === String(u['Nome']).toLowerCase() ? ' selected' : '') + '>' + esc(t) + '</option>'; }).join('') + '</select><div class="sub">Ligar ao técnico já cadastrado mantém o material e o histórico dele.</div></div>' +
    '<div class="lin" style="margin-top:14px"><button class="pri" id="ub">' + (mudar ? 'Salvar' : 'Aprovar') + '</button><button onclick="fecharModal()">Cancelar</button></div>');
  var mostra = function () { $('#utx').style.display = $('#uf').value === 'Técnico' ? '' : 'none'; };
  $('#uf').onchange = mostra; mostra();
  $('#ub').onclick = function () { acao(apiT('salvarUsuario', l, mudar ? 'funcao' : 'aprovar', { funcao: $('#uf').value, tecnico: $('#ut').value }).then(function () { fecharModal(); return mudar ? 'Função alterada.' : 'Cadastro aprovado. A pessoa já pode entrar.'; })); };
}

function prodPorBarras(v) {
  var achou = null;
  v.forEach(function (x) { if (achou) return; x = String(x).trim().toUpperCase(); achou = D.estoque.filter(function (e) { return String(e['Código de barras'] || '').trim().toUpperCase() === x || String(e['Código']).trim().toUpperCase() === x; })[0] || null; });
  return achou;
}

function lerNoFormMov() {
  lerCodigoFoto(function (v) {
    var p = prodPorBarras(v);
    if (!p) { toast('Este código não está ligado a nenhum produto. Em Estoque → Editar produto, preencha o "Código de barras".', 7000); return; }
    var sel = document.querySelector('#mc [data-k="codigo"]'), q = document.querySelector('#mc [data-k="quantidade"]');
    var mesmo = sel.value === String(p['Código']);
    sel.value = String(p['Código']); sel.onchange && sel.onchange();
    if (q) q.value = mesmo ? (num(q.value) || 0) + 1 : 1;
    $('#lnm').textContent = ' ' + p['Produto'] + ': ' + (q ? q.value : '') + ' lido(s)';
  });
}

function appTecnicoPin() {
  caixaLogin(marcaLogin('Entrar com nome e PIN') + '<label>Seu nome</label><input id="tn" autocomplete="username"><label>PIN</label><input id="tp" type="password" inputmode="numeric">' +
    '<div class="lin" style="margin-top:14px"><button class="pri" id="tb">Entrar</button><button onclick="telaLogin()">Voltar</button></div><div id="le" style="color:#f87171;margin-top:10px"></div><div class="sub" style="margin-top:12px">Melhor ainda: toque em Voltar e "Criar meu cadastro" para ter seu e-mail e senha.</div>');
  $('#tb').onclick = function () { $('#le').textContent = ''; api('entrarTecnico', $('#tn').value, $('#tp').value).then(function (r) { TT = r.token; try { localStorage.setItem('ttk', TT); localStorage.setItem('tnome', r.nome); } catch (e) {} carregarTec(); }).catch(erroLogin); };
}

function tecPin() {
  tecForm('Meu PIN', '<div class="sub">O PIN é a sua assinatura nas retiradas e devoluções no escritório. Só você sabe.</div><label>' + (TM.conta ? 'Senha da sua conta (para confirmar)' : 'PIN atual') + '</label><input id="tpa" type="password"><label>PIN novo (4 a 6 números)</label><input id="tpn" type="password" inputmode="numeric"><label>Repita o PIN novo</label><input id="tpn2" type="password" inputmode="numeric">',
    function () { if ($('#tpn').value !== $('#tpn2').value) return Promise.reject(new Error('Os PINs não são iguais.')); return api('definirMeuPin', TT, $('#tpa').value, $('#tpn').value); });
}

function enviarLogo() {
  var inp = $('#lgf'); if (!inp.files || !inp.files[0]) return toast('Escolha a imagem primeiro.');
  var img = new Image(), r = new FileReader();
  r.onload = function () {
    img.onload = function () {
      var k = Math.min(1, 400 / img.width), cv = document.createElement('canvas'); cv.width = Math.round(img.width * k); cv.height = Math.round(img.height * k);
      cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
      acao(apiT('salvarLogo', cv.toDataURL('image/png')), 'Logotipo salvo');
    };
    img.src = r.result;
  };
  r.readAsDataURL(inp.files[0]);
}

/* ================= App do técnico no celular (v2.3.3) ================= */
var QUEBRA = String.fromCharCode(10);
var MOTIVOS_PERDA = ['Defeito de fábrica', 'Queimou (raio ou energia)', 'Quebrou na instalação', 'Perdido ou extraviado', 'Roubo ou furto', 'Outro motivo'];
var MOTIVOS_DEVOLVER = ['Cliente ausente', 'Endereço não encontrado', 'Falta material', 'Precisa de escada ou ajudante', 'Chuva ou sem condição de trabalho', 'Problema na rede fora do cliente', 'Outro motivo'];
function solucoesDe(tipo) {
  if (/instala/i.test(tipo || '')) return ['Instalação concluída', 'Fibra lançada e conectorizada', 'ONU configurada', 'Roteador configurado', 'Wi-Fi testado com o cliente', 'Cliente orientado'];
  return ['Troca de conector', 'Fibra rompida emendada', 'Troca de ONU', 'Troca de roteador', 'Roteador reconfigurado', 'Ajuste de sinal', 'Cabo interno trocado', 'Problema era do cliente (energia ou cabo)', 'Mudança de endereço concluída', 'Equipamento retirado'];
}

function tecBotao(ac, o, rot, cls) { return '<button class="' + (cls || '') + '" data-ac="' + ac + '"' + (o ? ' data-os="' + esc(o.numero) + '"' : '') + '>' + rot + '</button>'; }
function tecOSDe(n) { return ((TM && TM.os) || []).concat((TM && TM.osLivres) || []).filter(function (o) { return o.numero === String(n); })[0]; }

function opcoesHtml(id, lista, sel, multi) {
  return '<div class="opcoes" id="' + id + '" data-multi="' + (multi ? 1 : 0) + '">' + lista.map(function (x) {
    var v = typeof x === 'object' ? x.v : x, t = typeof x === 'object' ? x.t : x;
    return '<button type="button" class="op' + (v === sel ? ' sel' : '') + '" data-v="' + esc(v) + '">' + esc(t) + '</button>';
  }).join('') + '</div>';
}
function escolhidos(id) { var r = []; document.querySelectorAll('#' + id + ' .op.sel').forEach(function (b) { r.push(b.getAttribute('data-v')); }); return r; }
function passoHtml(id, v) { return '<div class="passo"><button type="button" data-passo="' + id + '" data-d="-1">-</button><input id="' + id + '" type="number" inputmode="numeric" min="1" value="' + (v || 1) + '"><button type="button" data-passo="' + id + '" data-d="1">+</button></div>'; }
function campoFoto(id, rot, nota) {
  return '<label>' + rot + '</label><input type="file" accept="image/*" capture="environment" id="' + id + '" style="display:none">' +
    '<button type="button" class="fotobtn" data-foto="' + id + '">Tirar foto</button><div class="fotoprev" id="' + id + 'p"></div>' + (nota ? '<div class="sub">' + nota + '</div>' : '');
}
function ativarCampos() {
  var c = $('#mc');
  c.querySelectorAll('[data-foto]').forEach(function (b) {
    var inp = $('#' + b.getAttribute('data-foto'));
    b.onclick = function () { inp.click(); };
    inp.onchange = function () {
      var p = $('#' + inp.id + 'p');
      if (inp.files && inp.files[0]) { p.innerHTML = '<img src="' + URL.createObjectURL(inp.files[0]) + '" alt="">'; b.textContent = 'Trocar foto'; }
    };
  });
  c.querySelectorAll('.opcoes').forEach(function (g) {
    g.onclick = function (e) {
      var b = e.target.closest ? e.target.closest('.op') : null;
      if (!b) return;
      if (g.getAttribute('data-multi') === '1') b.classList.toggle('sel');
      else { g.querySelectorAll('.op').forEach(function (x) { x.classList.remove('sel'); }); b.classList.add('sel'); }
      if (g.onescolha) g.onescolha(b.getAttribute('data-v'));
    };
  });
  c.querySelectorAll('[data-passo]').forEach(function (b) {
    b.onclick = function () { var i = $('#' + b.getAttribute('data-passo')); i.value = Math.max(1, (parseInt(i.value, 10) || 0) + parseInt(b.getAttribute('data-d'), 10)); };
  });
}

function tecForm(titulo, corpo, enviar, rotulo) {
  rotulo = rotulo || 'Enviar';
  abrirModal('<h3>' + titulo + '</h3>' + corpo + '<div id="tr" class="tec-erro"></div><div class="tec-acoes" style="margin-top:14px"><button class="pri lg" id="tbs">' + rotulo + '</button><button class="lg" id="tbc">Cancelar</button></div>');
  ativarCampos();
  $('#tbc').onclick = fecharModal;
  $('#tbs').onclick = function () {
    var b = $('#tbs'); b.disabled = true; b.textContent = 'Enviando...'; $('#tr').textContent = '';
    Promise.resolve().then(enviar).then(function (r) { fecharModal(); toast(r, 6000); carregarTec(true); })
      .catch(function (e) { $('#tr').textContent = e.message || String(e); b.disabled = false; b.textContent = rotulo; });
  };
}

function telaTec() {
  var m = TM, cods = Object.keys(m.itens);
  document.body.classList.add('modo-tec');
  var principal = function (o) {
    if (!o.etapa || o.etapa === 'Pegou a OS' || o.etapa === 'Devolvida') return tecBotao('caminho', o, 'Estou a caminho', 'pri lg');
    if (o.etapa === 'A caminho') return tecBotao('cheguei', o, 'Cheguei no cliente', 'pri lg');
    return tecBotao('concluir', o, 'Dar baixa', 'pri lg');
  };
  var cartao = function (o, livre) {
    var nl = naoLidas(o.numero, 'lt_');
    var mat = livre ? '' : (o.usados && o.usados.length ? '<div class="tec-ok">Material lançado: ' + esc(o.usados.map(function (u) { return u.qtd + ' ' + u.produto; }).join(', ')) + '</div>' : '<div class="tec-av">Nenhum material lançado nesta OS ainda.</div>');
    var fot = livre ? '' : (o.fotoAntes ? '<div class="tec-ok">Foto de antes enviada.</div>' : (o.etapa === 'No cliente' ? '<div class="tec-av">Falta a foto de antes do serviço.</div>' : ''));
    return '<div class="tec-os"><div class="lin" style="justify-content:space-between"><b>OS ' + esc(o.numero) + '</b><span>' + chipStatus(o.prioridade) + (o.etapa ? ' ' + chipStatus(o.etapa) : '') + '</span></div>' +
      '<div class="tec-cli">' + esc(o.cliente) + (o.codigo ? ' <span class="sub">Código <span class="cod-cli">' + esc(o.codigo) + '</span></span>' : '') + '</div>' +
      '<div class="sub">' + esc(o.tipo) + ': ' + esc(o.descricao) + '</div><div class="sub">' + esc(o.endereco || o.bairro) + (o.agendada ? ' - agendada ' + esc(o.agendada) : '') + '</div>' +
      '<div class="lin" style="margin-top:8px">' + ligar(o.fone, 'Ligar') + zap(o.fone, 'Olá! Aqui é o técnico do ' + m.nomeProvedor + ', sobre o seu chamado.', 'WhatsApp') + mapa(o.endereco || o.bairro) + '</div>' + fot + mat +
      '<div class="tec-acoes">' + (livre ? tecBotao('pegar', o, 'Pegar esta OS', 'pri lg') :
        principal(o) + (o.etapa === 'A caminho' ? tecBotao('concluir', o, 'Dar baixa') : '') + tecBotao('fotoantes', o, o.fotoAntes ? 'Trocar foto de antes' : 'Foto de antes') + tecBotao('material', o, 'Lançar material') + tecBotao('etiqueta', o, o.etiquetas && o.etiquetas.length ? 'Etiqueta ' + esc(o.etiquetas.join(', ')) : 'Etiqueta do aparelho') +
        tecBotao('msgs', o, 'Mensagens' + (nl ? ' <span class="bdg">' + nl + '</span>' : '')) + tecBotao('devolver', o, 'Devolver OS')) + '</div></div>';
  };
  var carro = '';
  if ((m.carros || []).length) {
    carro = '<div class="card" style="margin-bottom:12px"><h3>Carro</h3>' + (m.meuCarro ?
      '<div>Você está com o <b>' + esc(m.meuCarro.placa) + '</b>' + (m.meuCarro.apelido ? ' (' + esc(m.meuCarro.apelido) + ')' : '') + '. Saiu com ' + m.meuCarro.km + ' km.</div><div class="tec-acoes">' + tecBotao('volta', null, 'Marcar volta', 'pri lg') + tecBotao('abastecer', null, 'Abasteci', 'lg') + '</div>' :
      '<div class="sub">Antes de sair, marque o carro e a quilometragem do painel.</div><div class="tec-acoes">' + tecBotao('saida', null, 'Saída com o carro', 'pri lg') + tecBotao('abastecer', null, 'Abasteci', 'lg') + '</div>') + '</div>';
  }
  $('#login').innerHTML = (m.logo ? '<div class="logobox"><img src="' + esc(m.logo) + '" alt=""></div>' : '') +
    '<div class="topo"><div><h2>' + esc(m.nome) + '</h2><div class="sub">' + esc(m.nomeProvedor) + ' - material com você: ' + brl(m.valor) + '</div></div><div class="lin">' + tecBotao('atualizar', null, 'Atualizar', 'pq') + tecBotao('sair', null, 'Sair', 'pq') + '</div></div>' +
    (m.foneEscritorio ? '<div class="card lin" style="margin-bottom:12px;justify-content:space-between"><span>Escritório</span><span class="lin">' + ligar(m.foneEscritorio, 'Ligar') + zap(m.foneEscritorio, 'Olá, aqui é o ' + m.nome + ' (técnico). ', 'WhatsApp') + '</span></div>' : '') +
    (!m.temPin ? '<div class="card" style="margin-bottom:12px;border-color:var(--am)">Crie o seu PIN de 4 a 6 números. Ele é a sua assinatura nas retiradas e devoluções.<div class="tec-acoes">' + tecBotao('pin', null, 'Criar meu PIN', 'pri lg') + '</div></div>' : '') +
    carro +
    '<div class="card"><h3>Minhas OS (' + m.os.length + ')</h3>' + (m.os.length ? m.os.map(function (o) { return cartao(o, false); }).join('') : '<div class="vazio">Nenhuma OS com você. Pegue uma abaixo.</div>') + '</div>' +
    '<div class="card" style="margin-top:12px"><h3>OS livres para pegar (' + (m.osLivres || []).length + ')</h3>' + ((m.osLivres || []).length ? m.osLivres.map(function (o) { return cartao(o, true); }).join('') : '<div class="vazio">Nenhuma OS sem técnico agora.</div>') + '</div>' +
    '<div class="card" style="margin-top:12px"><h3>Material</h3><div class="tec-acoes">' + tecBotao('uso', null, 'Lançar material usado', 'pri lg') + tecBotao('pedir', null, 'Pedir material') + tecBotao('perda', null, 'Perda ou defeito') + tecBotao('compra', null, 'Comprei material na loja') + tecBotao('hist', null, 'Meus movimentos', 'lg') + '</div></div>' +
    ((m.compras || []).length ? '<div class="card" style="margin-top:12px"><h3>Minhas compras na loja</h3>' + m.compras.map(function (c) { return '<div style="padding:6px 0;border-bottom:1px solid var(--bd)"><b>' + esc(c.id) + '</b> ' + esc(c.loja) + ' ' + brl(c.valor) + ' — <b>' + esc(c.situacao) + '</b> <span class="sub">' + esc(c.data) + ' ' + esc(c.resposta) + '</span></div>'; }).join('') + '</div>' : '') +
    '<div class="card" style="margin-top:12px"><h3>Meu material</h3>' + (cods.length ? cods.map(function (k) { var it = m.itens[k]; var ss = m.seriais.filter(function (s) { return s.codigo === k; }).map(function (s) { return s.serial; }); return '<div style="padding:8px 0;border-bottom:1px solid var(--bd)"><b>' + it.qtd + ' ' + esc(it.unidade) + '</b> ' + esc(it.produto) + ' <span class="chip ' + (it.dias >= 7 ? 'al' : 'ok') + '">' + it.dias + ' dias</span>' + (ss.length ? '<div class="sub">' + esc(ss.join(', ')) + '</div>' : '') + '</div>'; }).join('') : '<div class="vazio">Nenhum material com você.</div>') + '</div>' +
    '<div class="card" style="margin-top:12px"><h3>Meus pedidos</h3>' + (m.pedidos.length ? m.pedidos.map(function (p) { return '<div style="padding:6px 0;border-bottom:1px solid var(--bd)">' + esc(p['Quantidade']) + ' x ' + esc(p['Produto']) + ' - <b>' + esc(p['Situação']) + '</b> <span class="sub">' + esc(p['Data']) + ' ' + esc(p['Resposta']) + '</span></div>'; }).join('') : '<div class="vazio">Nenhum pedido.</div>') + '</div>' +
    '<div class="tec-acoes" style="margin:14px 0">' + tecBotao('pin', null, 'Meu PIN') + (m.conta ? tecBotao('senha', null, 'Minha senha') : '') + '</div>' +
    '<div class="sub">Dica: no celular, abra o menu do navegador e toque em "Adicionar à tela inicial" para virar um aplicativo.</div>';
  $('#login').onclick = tecClique;
}

function tecClique(e) {
  var b = e.target && e.target.closest ? e.target.closest('[data-ac]') : null;
  if (!b || !TM) return;
  var ac = b.getAttribute('data-ac'), n = b.getAttribute('data-os') || '', o = n ? tecOSDe(n) : null;
  if (ac === 'pegar' || ac === 'caminho') return tecEtapa(n, ac);
  if (ac === 'cheguei') return tecCheguei(n);
  if (ac === 'concluir') return tecConcluir(n);
  if (ac === 'fotoantes') return tecFotoAntes(n);
  if (ac === 'material') return tecUso(n, o ? o.cliente : '');
  if (ac === 'etiqueta') return tecEtiqueta(n);
  if (ac === 'msgs') return chatOS(n, true);
  if (ac === 'devolver') return tecDevolver(n);
  if (ac === 'uso') return tecUso();
  if (ac === 'pedir') return tecPedir();
  if (ac === 'compra') return tecCompra();
  if (ac === 'perda') return tecPerda();
  if (ac === 'hist') return tecHist();
  if (ac === 'pin') return tecPin();
  if (ac === 'senha') return minhaSenha();
  if (ac === 'atualizar') return carregarTec();
  if (ac === 'sair') return sairTec();
  if (ac === 'saida' || ac === 'volta' || ac === 'abastecer') return tecCarroForm(ac);
}

function opcoesMeuMaterial() { return Object.keys(TM.itens).map(function (k) { return '<option value="' + esc(k) + '">' + esc(TM.itens[k].produto) + ' (' + TM.itens[k].qtd + ')</option>'; }).join(''); }
function seriaisDe(k) { return TM.seriais.filter(function (s) { return s.codigo === k; }); }
function blocoSeriais() { return '<div id="tsx"></div>'; }
function marcarLido(v) { var achou = 0; document.querySelectorAll('.tss').forEach(function (e) { if (v.map(function (x) { return x.toUpperCase(); }).indexOf(e.value.toUpperCase()) >= 0) { e.checked = true; achou++; } }); if (!achou) toast('Esse serial não está com você: ' + v.join(', '), 6000); }
function atualizaSeriais() {
  var k = $('#tc').value, ss = seriaisDe(k);
  $('#tsx').innerHTML = ss.length ? '<label>Qual serial? (toque para marcar)</label>' + ss.map(function (s) { return '<label class="tec-ser"><input type="checkbox" class="tss" value="' + esc(s.serial) + '"> ' + esc(s.serial) + '</label>'; }).join('') +
    '<div class="tec-acoes"><button type="button" class="lg" id="tlei">Ler a etiqueta com a câmera</button></div>' : '';
  var w = $('#tqw'); if (w) w.style.display = ss.length ? 'none' : '';
  var l = $('#tlei'); if (l) l.onclick = function () { lerCodigoFoto(marcarLido); };
}
function seriaisMarcados() { var s = []; document.querySelectorAll('.tss:checked').forEach(function (e) { s.push(e.value); }); return s; }

function tecUso(os, cliente) {
  if (!Object.keys(TM.itens).length) { toast('Você não tem material para lançar. Peça ao almoxarifado.', 5000); return; }
  var minhas = TM.os || [], temOS = minhas.some(function (o) { return o.numero === String(os || ''); });
  var opOS = '<option value="">Escolha a OS</option>' + minhas.map(function (o) { return '<option value="' + esc(o.numero) + '"' + (o.numero === String(os || '') ? ' selected' : '') + '>OS ' + esc(o.numero) + ' - ' + esc(o.cliente) + '</option>'; }).join('') +
    '<option value="outra"' + (os && !temOS ? ' selected' : '') + '>Outra OS (digitar)</option>';
  tecForm('Lançar material usado', '<label>OS</label><select id="tos">' + opOS + '</select>' +
    '<div id="tow" style="display:none"><label>Nº da OS</label><input id="to" inputmode="numeric" value="' + esc(os && !temOS ? os : '') + '"><label>Cliente</label><input id="tcl" list="lcl" value="' + esc(os && !temOS ? cliente || '' : '') + '"><datalist id="lcl">' + TM.clientes.map(function (c) { return '<option value="' + esc(c) + '">'; }).join('') + '</datalist></div>' +
    '<label>Material</label><select id="tc">' + opcoesMeuMaterial() + '</select><div id="tqw"><label>Quantidade</label>' + passoHtml('tq', 1) + '</div>' + blocoSeriais() +
    campoFoto('tf', 'Foto do aparelho instalado (mostrando a etiqueta)', TM.exigeFoto ? 'Obrigatória para aparelho com serial. A localização do celular vai junto.' : 'A localização do celular vai junto.'),
    function () {
      var sel = $('#tos').value, outra = sel === 'outra', o = tecOSDe(sel);
      var numero = outra ? $('#to').value.trim() : sel, cli = outra ? $('#tcl').value.trim() : (o ? o.cliente : '');
      if (!numero) throw new Error('Escolha a OS.');
      var ss = seriaisMarcados();
      return Promise.all([lerFoto('#tf'), lerLocal()]).then(function (r) {
        return api('registrarUsoTecnico', TT, { codigo: $('#tc').value, quantidade: ss.length || $('#tq').value, seriais: ss.join(QUEBRA), cliente: cli, os: numero, foto: r[0], local: r[1] });
      });
    }, 'Lançar material');
  $('#tos').onchange = function () { $('#tow').style.display = $('#tos').value === 'outra' ? '' : 'none'; };
  $('#tos').onchange();
  $('#tc').onchange = atualizaSeriais; atualizaSeriais();
}

function tecPerda() {
  if (!Object.keys(TM.itens).length) { toast('Você não tem material.'); return; }
  tecForm('Perda ou defeito', '<label>Material</label><select id="tc">' + opcoesMeuMaterial() + '</select><div id="tqw"><label>Quantidade</label>' + passoHtml('tq', 1) + '</div>' + blocoSeriais() +
    '<label>O que aconteceu?</label>' + opcoesHtml('tmo', MOTIVOS_PERDA, '', false) +
    '<label>Conte um pouco mais</label><textarea id="tx" rows="2" placeholder="Onde e como aconteceu"></textarea>' +
    campoFoto('tf', 'Foto (obrigatória)', 'Do aparelho, do local ou do boletim de ocorrência. O dono é avisado na hora.'),
    function () {
      var mo = escolhidos('tmo')[0], det = $('#tx').value.trim();
      if (!mo) throw new Error('Toque no que aconteceu.');
      var obs = mo + (det ? ': ' + det : '');
      if (obs.length < 10 || (mo === 'Outro motivo' && !det)) throw new Error('Conte um pouco mais do que aconteceu.');
      var ss = seriaisMarcados();
      return lerFoto('#tf').then(function (f) {
        if (!f) throw new Error('Tire a foto.');
        return api('registrarUsoTecnico', TT, { acao: 'perda', codigo: $('#tc').value, quantidade: ss.length || $('#tq').value, seriais: ss.join(QUEBRA), obs: obs, foto: f });
      });
    }, 'Avisar');
  $('#tc').onchange = atualizaSeriais; atualizaSeriais();
}

function tecPedir() {
  var paraQue = '<option>Para ter em mãos</option>' + (TM.os || []).map(function (o) { return '<option>OS ' + esc(o.numero) + ' - ' + esc(o.cliente) + '</option>'; }).join('');
  tecForm('Pedir material', '<label>Para quê?</label><select id="tx">' + paraQue + '</select>' + listaMateriaisHtml(TM.produtos, false),
    function () { return api('pedirMateriais', TT, itensMarcados(), $('#tx').value); }, 'Pedir o material marcado');
  ativarListaMateriais();
}

function tecHist() {
  abrirModal('<h3>Meus últimos movimentos</h3>' + tabela([['Protocolo', function (m) { return esc(m.protocolo) + '<div class="sub">' + esc(m.data) + '</div>'; }], ['O que', function (m) { return esc(m.tipo) + ': ' + esc(m.qtd) + ' ' + esc(m.produto) + (m.cliente ? ' para ' + esc(m.cliente) : '') + '<div class="sub">' + esc(m.serial) + '</div>'; }]], TM.ultimos, 'Nada ainda.') +
    '<div class="tec-acoes" style="margin-top:12px"><button class="lg" id="thf">Fechar</button></div>');
  $('#thf').onclick = fecharModal;
}

function tecEtapa(n, etapa, dados) {
  toast('Enviando...', 15000);
  return Promise.resolve(dados || {}).then(function (d) { return api('tecOS', TT, n, etapa, d); })
    .then(function (m) { toast(m, 4000); return carregarTec(true); }).catch(function (e) { toast(e.message, 7000); });
}

function tecCheguei(n) {
  tecForm('Cheguei no cliente', '<div class="sub">Tire uma foto do equipamento como está, antes de mexer. A localização do celular vai junto.</div>' +
    campoFoto('tfa', 'Foto de antes do serviço', '') + '<div class="tec-acoes"><button type="button" class="lg" id="tsemf">Marcar chegada sem foto agora</button></div>',
    function () {
      return Promise.all([lerFoto('#tfa'), lerLocal()]).then(function (r) {
        if (!r[0]) throw new Error('Tire a foto do equipamento, ou toque em "Marcar chegada sem foto agora".');
        return api('tecOS', TT, n, 'cheguei', { foto: r[0], local: r[1] });
      });
    }, 'Confirmar chegada');
  $('#tsemf').onclick = function () { fecharModal(); lerLocal().then(function (l) { tecEtapa(n, 'cheguei', { local: l }); }); };
}

function tecFotoAntes(n) {
  tecForm('Foto de antes - OS ' + esc(n), campoFoto('tfa', 'Foto do equipamento antes do serviço', ''),
    function () { return lerFoto('#tfa').then(function (f) { if (!f) throw new Error('Tire a foto.'); return api('tecOS', TT, n, 'foto_antes', { foto: f }); }); }, 'Enviar foto');
}

function tecConcluir(n) {
  var o = tecOSDe(n) || {}, us = o.usados || [], inst = /instala/i.test(o.tipo || '');
  var corpo = '<div class="tec-cli">' + esc(o.cliente || '') + '</div>' +
    '<label>O que foi feito? (toque em um ou mais)</label>' + opcoesHtml('tsl', solucoesDe(o.tipo), '', true) +
    '<label>Observação (opcional)</label><textarea id="tsol" rows="2" placeholder="Só se precisar explicar algo"></textarea>' +
    '<label>Material desta OS</label>' + (us.length ?
      '<div class="tec-ok">' + esc(us.map(function (u) { return u.qtd + ' ' + u.produto; }).join(', ')) + '</div><div class="tec-acoes"><button type="button" class="lg" id="tlm">Lançar mais material</button></div>' :
      '<div class="tec-av">Nenhum material lançado nesta OS.</div><div class="tec-acoes"><button type="button" class="pri lg" id="tlm">Lançar material agora</button></div>' +
      (inst ? '<div class="sub">Em instalação, o material é obrigatório.</div>' : opcoesHtml('tsm', ['Não usei material nesta OS'], '', true))) +
    campoFoto('tfd', 'Foto do serviço pronto (depois)', 'A localização do celular vai junto.');
  tecForm('Dar baixa na OS ' + esc(n), corpo, function () {
    var sol = escolhidos('tsl'), obs = $('#tsol').value.trim();
    var texto = sol.join('; ') + (obs ? (sol.length ? '. ' : '') + obs : '');
    if (texto.length < 5) throw new Error('Toque no que foi feito ou escreva uma observação.');
    var sem = !us.length && escolhidos('tsm').length > 0;
    if (!us.length && !sem) throw new Error(inst ? 'Lance o material usado antes de dar baixa.' : 'Lance o material usado ou toque em "Não usei material nesta OS".');
    return Promise.all([lerFoto('#tfd'), lerLocal()]).then(function (r) {
      if (!r[0]) throw new Error('Tire a foto do serviço pronto.');
      return api('tecOS', TT, n, 'concluir', { solucao: texto, foto: r[0], local: r[1], semMaterial: sem });
    });
  }, 'Dar baixa');
  $('#tlm').onclick = function () { fecharModal(); tecUso(n, o.cliente); };
}

function tecDevolver(n) {
  tecForm('Devolver a OS ' + esc(n), '<div class="sub">A OS volta para a lista e o escritório é avisado.</div><label>Por quê?</label>' + opcoesHtml('tdm', MOTIVOS_DEVOLVER, '', false) +
    '<label>Detalhe (opcional)</label><textarea id="tdx" rows="2"></textarea>',
    function () {
      var mo = escolhidos('tdm')[0], det = $('#tdx').value.trim();
      if (!mo) throw new Error('Toque no motivo.');
      if (mo === 'Outro motivo' && det.length < 5) throw new Error('Escreva o motivo.');
      return api('tecOS', TT, n, 'devolver', { motivo: mo + (det ? ': ' + det : '') });
    }, 'Devolver OS');
}

function tecCarroForm(ac) {
  var m = TM, meu = m.meuCarro, todos = m.carros || [];
  var nomeC = function (c) { return c.placa + (c.apelido ? ' (' + c.apelido + ')' : ''); };
  if (ac === 'saida') {
    var livres = todos.filter(function (c) { return !c.comQuem || c.comQuem === m.nome; });
    if (!livres.length) { toast('Nenhum carro livre agora.', 5000); return; }
    tecForm('Saída com o carro', '<label>Qual carro?</label>' + opcoesHtml('tcar', livres.map(function (c) { return { v: c.placa, t: nomeC(c) + ' - ' + c.km + ' km' }; }), livres.length === 1 ? livres[0].placa : '', false) +
      '<label>Quilometragem no painel agora</label><input id="tkm" type="number" inputmode="numeric" placeholder="Ex.: 45210">' + campoFoto('tfk', 'Foto do painel (opcional)', ''),
      function () {
        var p = escolhidos('tcar')[0];
        if (!p) throw new Error('Toque no carro.');
        if (!$('#tkm').value) throw new Error('Digite a quilometragem do painel.');
        return Promise.all([lerFoto('#tfk'), lerLocal()]).then(function (r) { return api('tecCarro', TT, 'saida', { placa: p, km: $('#tkm').value, foto: r[0], local: r[1] }); });
      }, 'Marcar saída');
  } else if (ac === 'volta') {
    if (!meu) { toast('Você não está com nenhum carro.'); return; }
    tecForm('Volta do carro', '<div class="tec-cli">' + esc(nomeC(meu)) + '</div><div class="sub">Saiu com ' + meu.km + ' km.</div>' +
      '<label>Quilometragem no painel agora</label><input id="tkm" type="number" inputmode="numeric">' + campoFoto('tfk', 'Foto do painel (opcional)', ''),
      function () {
        if (!$('#tkm').value) throw new Error('Digite a quilometragem do painel.');
        return Promise.all([lerFoto('#tfk'), lerLocal()]).then(function (r) { return api('tecCarro', TT, 'volta', { placa: meu.placa, km: $('#tkm').value, foto: r[0], local: r[1] }); });
      }, 'Marcar volta');
  } else {
    if (!todos.length) { toast('Nenhum carro cadastrado.'); return; }
    tecForm('Abastecimento', '<label>Qual carro?</label>' + opcoesHtml('tcar', todos.map(function (c) { return { v: c.placa, t: nomeC(c) }; }), meu ? meu.placa : (todos.length === 1 ? todos[0].placa : ''), false) +
      '<label>Valor pago (R$)</label><input id="tvl" inputmode="decimal" placeholder="Ex.: 150,00"><label>Litros (opcional)</label><input id="tlt" inputmode="decimal">' +
      '<label>Quilometragem no painel (opcional)</label><input id="tkm" type="number" inputmode="numeric">' + campoFoto('tfc', 'Foto do cupom do posto (obrigatória)', ''),
      function () {
        var p = escolhidos('tcar')[0];
        if (!p) throw new Error('Toque no carro.');
        if (!$('#tvl').value) throw new Error('Digite o valor pago.');
        return Promise.all([lerFoto('#tfc'), lerLocal()]).then(function (r) {
          if (!r[0]) throw new Error('Tire a foto do cupom.');
          return api('tecCarro', TT, 'abastecer', { placa: p, valor: $('#tvl').value, litros: $('#tlt').value, km: $('#tkm').value, foto: r[0], local: r[1] });
        });
      }, 'Lançar abastecimento');
  }
}


/* ================= Histórico de alterações (v2.3.3, só o gestor) ================= */
var HIST = { f: { de: '', ate: '', pessoa: '', onde: '', texto: '', auto: false }, r: null, quando: 0, carregando: false, erro: '' };
function isoDias(n) { var d = new Date(Date.now() - n * 864e5); return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2); }
function carregarHist() {
  HIST.carregando = true;
  if (PAG === 'historico') PAGINAS.historico();
  return apiT('historico', HIST.f).then(function (r) { HIST.r = r; HIST.erro = ''; }).catch(function (e) { HIST.erro = e.message; })
    .then(function () { HIST.quando = Date.now(); HIST.carregando = false; if (PAG === 'historico') PAGINAS.historico(); });
}
function corAcao(a) {
  if (/^(Apagou|Removeu|Bloqueou|Senha errada|Estorno|Recusou)/.test(a)) return 'er';
  if (/^(Cadastrou|Aprovou|Criou|Pediu|Entrou|Gerou|Primeiro)/.test(a)) return 'ok';
  if (/^(Alterou|Mudou|Trocou|Tirou|Desbloqueou)/.test(a)) return 'al';
  return '';
}
function lerFiltrosHist() {
  HIST.f = { de: $('#hde').value, ate: $('#hate').value, pessoa: $('#hpe').value, onde: $('#hon').value, texto: $('#htx').value.trim(), auto: $('#hau').checked };
}
PAGINAS.historico = function () {
  if (!HIST.quando && !HIST.carregando) { carregarHist(); return; }
  var r = HIST.r || { linhas: [], total: 0, pessoas: [], areas: [], hoje: 0, semana: 0, pessoasSemana: 0, apagadosSemana: 0, limite: 500 }, f = HIST.f;
  var sel = function (id, lista, v, todos) { return '<select id="' + id + '"><option value="">' + todos + '</option>' + lista.map(function (x) { return '<option' + (x === v ? ' selected' : '') + '>' + esc(x) + '</option>'; }).join('') + '</select>'; };
  $('#main').innerHTML = topo('Histórico de alterações', 'Quem fez cada mudança no sistema, o quê e quando. Só o gestor vê esta tela.', '<button id="hat">Atualizar</button>') +
    '<div class="grid g4">' + kpi('Alterações hoje', r.hoje, 'feitas por pessoas') + kpi('Últimos 7 dias', r.semana, 'alterações') + kpi('Pessoas', r.pessoasSemana, 'mexeram nos últimos 7 dias') + kpi('Itens apagados', r.apagadosSemana, 'nos últimos 7 dias', r.apagadosSemana ? '#b91c1c' : '') + '</div>' +
    '<div class="card" style="margin-top:12px"><div class="hfil">' +
    '<div><label>De</label><input id="hde" type="date" value="' + esc(f.de) + '"></div><div><label>Até</label><input id="hate" type="date" value="' + esc(f.ate) + '"></div>' +
    '<div><label>Pessoa</label>' + sel('hpe', r.pessoas, f.pessoa, 'Todas') + '</div><div><label>Área</label>' + sel('hon', r.areas, f.onde, 'Todas') + '</div>' +
    '<div><label>Buscar</label><input id="htx" placeholder="Nome do cliente, nº da OS, produto..." value="' + esc(f.texto) + '"></div></div>' +
    '<div class="lin" style="margin-top:12px"><button class="pri" id="hfi">Filtrar</button><button id="hho">Hoje</button><button id="h7">7 dias</button><button id="h30">30 dias</button><button id="hli">Limpar filtros</button>' +
    '<label class="sub" style="display:flex;align-items:center;gap:6px;margin:0 0 0 8px"><input id="hau" type="checkbox" style="width:auto"' + (f.auto ? ' checked' : '') + '> Mostrar também as ações automáticas do sistema</label></div></div>' +
    '<div class="card" style="margin-top:12px">' + (HIST.carregando ? '<div class="vazio">Carregando o histórico...</div>' : HIST.erro ? '<div class="vazio">' + esc(HIST.erro) + '</div>' :
      '<div class="sub" style="margin-bottom:8px">Mostrando ' + r.linhas.length + ' de ' + r.total + ' alterações' + (r.total > r.linhas.length ? '. Use os filtros para ver as mais antigas.' : '.') + '</div>' +
      tabela([
        ['Data e hora', function (x) { return '<span style="white-space:nowrap">' + esc(x.data) + '</span>'; }],
        ['Quem', function (x) { return '<b>' + esc(x.quem) + '</b><div class="sub">' + esc(x.funcao) + '</div>'; }],
        ['Ação', function (x) { return '<span class="chip ' + corAcao(x.acao) + '">' + esc(x.acao) + '</span>'; }],
        ['Onde', function (x) { return esc(x.onde); }],
        ['Registro', function (x) { return esc(x.registro); }],
        ['O que mudou', function (x) { return '<div class="hmud">' + String(x.mudou || '').split('; ').map(esc).join('<br>') + '</div>'; }]
      ], r.linhas, 'Nenhuma alteração encontrada com esses filtros.')) + '</div>' +
    '<div class="sub" style="margin-top:8px">O histórico começa a contar a partir da versão 2.3.3. A planilha guarda as 15 mil alterações mais recentes na aba "Histórico".</div>';
  var vai = function () { lerFiltrosHist(); carregarHist(); };
  $('#hat').onclick = vai; $('#hfi').onclick = vai; $('#hau').onchange = vai;
  $('#htx').onkeydown = function (e) { if (e.key === 'Enter') vai(); };
  $('#hho').onclick = function () { lerFiltrosHist(); HIST.f.de = isoDias(0); HIST.f.ate = ''; carregarHist(); };
  $('#h7').onclick = function () { lerFiltrosHist(); HIST.f.de = isoDias(6); HIST.f.ate = ''; carregarHist(); };
  $('#h30').onclick = function () { lerFiltrosHist(); HIST.f.de = isoDias(29); HIST.f.ate = ''; carregarHist(); };
  $('#hli').onclick = function () { HIST.f = { de: '', ate: '', pessoa: '', onde: '', texto: '', auto: false }; carregarHist(); };
};

/* ================= Carros (v2.3.3, só o gestor) ================= */
var CARROS = { mes: '', r: null, carregando: false, erro: '' };
function mesHoje() { var d = new Date(); return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2); }
function carregarCarros() {
  CARROS.carregando = true;
  return apiT('relatorioCarros', CARROS.mes).then(function (r) { CARROS.r = r; CARROS.erro = ''; }).catch(function (e) { CARROS.erro = e.message; })
    .then(function () { CARROS.carregando = false; if (PAG === 'carros') PAGINAS.carros(); });
}
PAGINAS.carros = function () {
  if (!CARROS.mes) CARROS.mes = mesHoje();
  var r = CARROS.r;
  var h = topo('Carros', 'Quilometragem e abastecimento de cada carro no mês. O técnico marca no app dele.', '<input id="cmes" type="month" value="' + esc(CARROS.mes) + '" style="width:170px"><button class="pri" id="cnovo">Cadastrar carro</button>');
  if (!r) {
    $('#main').innerHTML = h + '<div class="card vazio">' + (CARROS.erro ? esc(CARROS.erro) : 'Carregando...') + '</div>';
    ligarCarros();
    if (!CARROS.carregando && !CARROS.erro) carregarCarros();
    return;
  }
  var naRua = r.carros.filter(function (c) { return c.comQuem; }).length;
  $('#main').innerHTML = h +
    '<div class="grid g4">' + kpi('Km rodados no mês', Math.round(r.total.km).toLocaleString('pt-BR'), 'todos os carros') + kpi('Gasto com combustível', brl(r.total.valor), 'no mês') +
    kpi('Custo por km', r.total.km ? brl(r.total.valor / r.total.km) : '-', 'combustível / km rodado') + kpi('Carros na rua agora', naRua, 'de ' + r.carros.length) + '</div>' +
    '<div class="card" style="margin-top:12px"><h3>Por carro</h3>' + tabela([
      ['Carro', function (c) { return '<b>' + esc(c.placa) + '</b>' + (c.apelido ? ' ' + esc(c.apelido) : '') + (c.situacao !== 'Ativo' ? ' <span class="chip">' + esc(c.situacao) + '</span>' : ''); }],
      ['Agora', function (c) { return c.comQuem ? '<span class="chip al">Com ' + esc(c.comQuem) + '</span><div class="sub">desde ' + esc(c.saiuEm) + '</div>' : '<span class="chip ok">Na garagem</span><div class="sub">' + Math.round(c.kmAtual) + ' km</div>'; }],
      ['Km no mês', function (c) { return '<b>' + Math.round(c.km) + '</b><div class="sub">' + c.usos + ' saídas</div>'; }],
      ['Abastecimentos', function (c) { return c.abastecimentos + '<div class="sub">' + (c.litros ? c.litros.toFixed(1).replace('.', ',') + ' litros' : '') + '</div>'; }],
      ['Gasto', function (c) { return '<b>' + brl(c.valor) + '</b>'; }],
      ['Custo por km', function (c) { return c.km && c.valor ? brl(c.custoKm) : '-'; }],
      ['Km por litro', function (c) { return c.kmPorLitro ? c.kmPorLitro.toFixed(1).replace('.', ',') : '-'; }],
      ['', function (c) { return c.linha ? '<button class="pq" data-carro="' + c.linha + '">Editar</button>' : ''; }]
    ], r.carros, 'Nenhum carro cadastrado. Toque em "Cadastrar carro".') + '</div>' +
    '<div class="grid g2" style="margin-top:12px"><div class="card"><h3>Por técnico</h3>' + tabela([
      ['Técnico', function (t) { return esc(t.tecnico); }], ['Km rodados', function (t) { return Math.round(t.km); }], ['Abasteceu', function (t) { return brl(t.valor); }]
    ], r.tecnicos, 'Nada no mês.') + '</div>' +
    '<div class="card"><h3>Lançamentos do mês</h3>' + tabela([
      ['Data', function (l) { return esc(l.data) + '<div class="sub">' + esc(l.placa) + '</div>'; }],
      ['Técnico', function (l) { return esc(l.tecnico); }],
      ['O que', function (l) { return esc(l.tipo) + '<div class="sub">' + (l.km ? l.km + ' km' : '') + (l.rodados ? ' - rodou ' + l.rodados + ' km' : '') + (l.valor ? ' - ' + brl(l.valor) : '') + (l.litros ? ' - ' + String(l.litros).replace('.', ',') + ' L' : '') + (l.obs ? ' - ' + esc(l.obs) : '') + '</div>'; }],
      ['', function (l) { return l.foto ? '<a target="_blank" href="' + esc(l.foto) + '">' + (l.tipo === 'Abastecimento' ? 'cupom' : 'foto') + '</a>' : ''; }]
    ], r.lancamentos, 'Nada no mês.') + '</div></div>';
  ligarCarros();
};
function ligarCarros() {
  $('#cmes').onchange = function () { CARROS.mes = $('#cmes').value || mesHoje(); CARROS.r = null; PAGINAS.carros(); };
  $('#cnovo').onclick = function () { formCarro(null); };
  document.querySelectorAll('#main [data-carro]').forEach(function (b) { b.onclick = function () { formCarro(+b.getAttribute('data-carro')); }; });
}
function formCarro(linha) {
  var c = linha ? CARROS.r.carros.filter(function (x) { return x.linha === linha; })[0] : null;
  c = c || { placa: '', apelido: '', kmAtual: '', situacao: 'Ativo', obs: '' };
  abrirModal('<h3>' + (linha ? 'Editar carro' : 'Cadastrar carro') + '</h3><label>Placa</label><input id="kpl" value="' + esc(c.placa) + '" style="text-transform:uppercase">' +
    '<label>Apelido (ex.: Strada branca)</label><input id="kap" value="' + esc(c.apelido) + '"><label>Quilometragem atual</label><input id="kkm" type="number" inputmode="numeric" value="' + esc(c.kmAtual || '') + '">' +
    '<label>Situação</label><select id="ksi"><option' + (c.situacao !== 'Inativo' ? ' selected' : '') + '>Ativo</option><option' + (c.situacao === 'Inativo' ? ' selected' : '') + '>Inativo</option></select>' +
    '<label>Observação</label><input id="kob" value="' + esc(c.obs) + '"><div id="kerr" class="tec-erro"></div>' +
    '<div class="lin" style="margin-top:14px"><button class="pri" id="ksv">Salvar</button><button id="kcx">Cancelar</button></div>');
  $('#kcx').onclick = fecharModal;
  $('#ksv').onclick = function () {
    var b = $('#ksv'); b.disabled = true;
    apiT('salvarCarro', { linha: linha, placa: $('#kpl').value, apelido: $('#kap').value, km: $('#kkm').value, situacao: $('#ksi').value, obs: $('#kob').value })
      .then(function (m) { fecharModal(); toast(m); CARROS.r = null; PAGINAS.carros(); })
      .catch(function (e) { $('#kerr').textContent = e.message; b.disabled = false; });
  };
}

/* ================= Código do cliente e QR único de suporte (v2.3.3) ================= */
function soNumeros(v) { return String(v || '').replace(/[^0-9]/g, ''); }

function linksChamado() {
  abrirModal('<h3>QR Code de suporte</h3><div id="lq" class="vazio">Carregando...</div><div class="lin noprint" style="margin-top:12px"><button id="lqx">Fechar</button></div>');
  $('#lqx').onclick = fecharModal;
  apiT('linksChamado').then(function (r) {
    window.LQ = r;
    return qrComLogo(r.link, D.logo).then(function (img) {
      $('#lq').className = '';
      $('#lq').innerHTML = '<div class="sub">O QR Code é o mesmo para todos os clientes. Na instalação, o técnico cola a etiqueta no aparelho e escreve nela o código do cliente. O cliente lê o QR, digita o código e conta o problema. Por telefone, o atendente acha o cliente pelo código no botão "Cliente pelo código".</div>' +
        '<div class="lin" style="margin:12px 0;align-items:flex-start"><div style="background:#fff;padding:6px;border-radius:8px;width:200px">' + img + '</div><div style="flex:1;min-width:220px"><label>Link do suporte</label><textarea id="lql" rows="2" readonly>' + esc(r.link) + '</textarea>' +
        '<div class="lin" style="margin-top:8px"><button class="pq" id="lqc">Copiar link</button><button class="pq pri" id="lqi">Imprimir etiquetas</button><input id="lqn" type="number" value="24" min="1" max="120" style="width:80px"><span class="sub">etiquetas</span></div></div></div>' +
        '<h3 style="margin-top:14px">Código de cada cliente</h3><input id="lqf" placeholder="Filtrar por nome, bairro ou código"><div id="lqd" style="margin-top:8px"></div>';
      $('#lqc').onclick = function () { $('#lql').select(); document.execCommand('copy'); toast('Link copiado'); };
      $('#lqi').onclick = imprimirEtiquetas;
      var desenha = function () {
        var f = ($('#lqf').value || '').toLowerCase();
        var l = r.lista.filter(function (c) { return !f || (c.nome + ' ' + c.bairro + ' ' + c.codigo).toLowerCase().indexOf(f) >= 0; });
        $('#lqd').innerHTML = l.slice(0, 200).map(function (c) {
          return '<div class="lin" style="justify-content:space-between;padding:6px 0;border-bottom:1px solid var(--bd)"><span><b>' + esc(c.nome) + '</b> <span class="sub">' + esc(c.bairro) + '</span></span><span class="lin"><span class="cod-cli">' + esc(c.codigo) + '</span>' +
            zap(c.whats, 'Olá, ' + c.nome.split(' ')[0] + '! O seu código de cliente é ' + c.codigo + '. Quando precisar de suporte da internet, abra ' + r.link + ' e digite esse código.', 'Mandar código') + '</span></div>';
        }).join('') || '<div class="vazio">Nenhum cliente.</div>';
      };
      $('#lqf').oninput = desenha; desenha();
    });
  }).catch(function (e) { $('#lq').textContent = e.message; });
}



/* ================= Marca SILVERIOTECH (v2.3.3) ================= */
var LOGO_ST_ESCURO = '<svg aria-hidden="true" focusable="false" viewBox="0 0 420 90" xmlns="http://www.w3.org/2000/svg"><path d="M44 6 80 26v40L44 86 8 66V26z" fill="#0096d6"/><path d="M44 6 80 26v40L44 86" fill="#0a2a5c" opacity=".35"/><text x="44" y="58" text-anchor="middle" font-family="Arial,sans-serif" font-size="30" font-weight="800" fill="#fff">ST</text><text x="96" y="58" font-family="Arial,sans-serif" font-size="34" font-weight="800" letter-spacing="1" textLength="310" lengthAdjust="spacingAndGlyphs"><tspan fill="#ffffff">SILVERIO</tspan><tspan fill="#4cc9f5">TECH</tspan></text></svg>';
var LOGO_ST_CLARO = '<svg aria-hidden="true" focusable="false" viewBox="0 0 420 90" xmlns="http://www.w3.org/2000/svg"><path d="M44 6 80 26v40L44 86 8 66V26z" fill="#0096d6"/><path d="M44 6 80 26v40L44 86" fill="#0a2a5c" opacity=".35"/><text x="44" y="58" text-anchor="middle" font-family="Arial,sans-serif" font-size="30" font-weight="800" fill="#fff">ST</text><text x="96" y="58" font-family="Arial,sans-serif" font-size="34" font-weight="800" letter-spacing="1" textLength="310" lengthAdjust="spacingAndGlyphs"><tspan fill="#0a2a5c">SILVERIO</tspan><tspan fill="#0096d6">TECH</tspan></text></svg>';


/* ================= Painel do gestor (v2.3.3) ================= */
function blocoPainelGestor() {
  return '<div id="pgest" class="pgest"><div class="card vazio">Carregando os números do dia...</div></div>';
}
function cartaoPG(rotulo, valor, detalhe, cor, ir_) {
  return '<div class="card pg-card' + (ir_ ? ' pg-ir' : '') + '"' + (ir_ ? ' data-ir="' + ir_ + '"' : '') + '><div class="pg-r">' + rotulo + '</div><div class="pg-n" style="color:' + (cor || 'var(--tx)') + '">' + valor + '</div><div class="sub">' + (detalhe || '') + '</div></div>';
}
function carregarPainelGestor() {
  apiT('painelGestor').then(function (p) {
    var el = $('#pgest'); if (!el) return;
    var comp = '';
    if (p.tempoAnteriorTexto && p.osConcluidas) comp = p.tempoMedio <= p.tempoAnterior ? 'mais rápido que o mês passado (' + esc(p.tempoAnteriorTexto) + ')' : 'mais lento que o mês passado (' + esc(p.tempoAnteriorTexto) + ')';
    var partes = [];
    partes.push('combustível ' + brl(p.combustivel));
    partes.push('material ' + brl(p.material));
    if (p.perdas) partes.push('perdas ' + brl(p.perdas));
    var h = '<div class="grid g4">' +
      cartaoPG('Chamados abertos', p.abertos, p.doCliente + ' abertos pelos clientes · ' + p.semTecnico + ' sem técnico', '', 'os') +
      cartaoPG('Atrasados', p.atrasados, p.atrasados ? 'passaram do prazo' : 'nenhum fora do prazo', p.atrasados ? 'var(--vm)' : 'var(--vd)', 'os') +
      cartaoPG('Tempo médio de atendimento', p.osConcluidas ? esc(p.tempoMedioTexto) : '-', p.osConcluidas ? p.osConcluidas + ' OS concluídas no mês' + (comp ? '<br>' + comp : '') : 'nenhuma OS concluída neste mês', '') +
      cartaoPG('Gasto do mês', brl(p.gasto), partes.join(' · '), '', 'carros') + '</div>';
    if (p.listaAtrasados.length) {
      h += '<div class="card" style="margin-top:12px"><h3>Fora do prazo</h3>' + tabela([
        ['OS', function (a) { return '<b>' + esc(a.numero) + '</b>'; }], ['Cliente', function (a) { return esc(a.cliente); }],
        ['Técnico', function (a) { return a.tecnico ? esc(a.tecnico) : '<span style="color:var(--vm)">sem técnico</span>'; }],
        ['Prioridade', function (a) { return esc(a.prioridade); }], ['Situação', function (a) { return esc(a.motivo); }]
      ], p.listaAtrasados) + (p.atrasados > p.listaAtrasados.length ? '<div class="sub" style="margin-top:6px">Mostrando os 10 mais antigos de ' + p.atrasados + '.</div>' : '') + '</div>';
    }
    h += '<div class="sub" style="margin:8px 2px 0">Prazo usado: ' + esc(p.prazo) + ' Gasto: combustível lançado pelos técnicos e material usado ou perdido no mês, pelo custo unitário do estoque' +
      (p.semCusto ? ' (' + p.semCusto + ' lançamento(s) de material sem custo cadastrado ficaram fora)' : '') + '. Atualizado ' + esc(p.agora) + '.</div>';
    el.innerHTML = h;
    el.onclick = function (ev) { var c = ev.target.closest('[data-ir]'); if (c) location.hash = c.getAttribute('data-ir'); };
  }).catch(function (e) { var el = $('#pgest'); if (el) el.innerHTML = '<div class="card vazio">Não consegui carregar o painel: ' + esc(e.message) + '</div>'; });
}


/* ---------- Início ---------- */
try { TK = sessionStorage.getItem('ptk') || ''; } catch (e) {}
try { TT = localStorage.getItem('ttk') || ''; } catch (e) {}
if (REDEF) telaRedefinir(); else if (TK && MODO !== 'tecnico') iniciar(); else if (TT) carregarTec(); else telaLogin();
</script>
</body>
</html>
`;
}