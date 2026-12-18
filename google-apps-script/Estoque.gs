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
