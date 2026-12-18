/**
 * MONITOR DAS RBs - recebe os dados das RBs MikroTik e mostra no painel.
 * 1) Troque a SENHA_PAINEL aqui embaixo.
 * 2) Escolha a função "instalar" no topo e clique em Executar.
 * 3) Implantar > Nova implantação > App da Web (acesso: Qualquer pessoa).
 *
 * NOVO NA VERSÃO 14: relatório INDIVIDUAL de cada RB (PDF só da unidade) e, em todo relatório, a parte
 *   "Links de internet": cada link separado, com tempo no ar, quedas, tempo caído e maior queda.
 *   No Telegram: /relatorio NOME (mês atual) ou /relatorio NOME passado. Todo dia 1º o e-mail leva o geral
 *   e um PDF de cada RB.
 *
 * NOVO NA VERSÃO 13 (mais rigoroso): RB fora do ar detectada em 1 minuto; internet lenta em 3 minutos;
 *   lembrete enquanto o problema continua (15, 30 min, 1, 2, 4, 8, 12 e 24 horas); e aviso quando a RB
 *   está no ar mas parou de mandar o relatório, a lista de clientes ou o registro. Não precisa colar nada de novo na RB.
 *
 * NOVO NA VERSÃO 12: avisa quando um link de internet cai mesmo com a RB no ar pelo link reserva
 *   (ex.: a Vivo caiu e a RB foi para a fibra), mostra qual link está em uso e acompanha os
 *   clientes PPPoE e Hotspot: quem caiu, quem voltou, queda em massa e cliente instável.
 *   Depois de atualizar, copie o código de Adicionar RB de novo e cole em cada RB.
 *
 * ATUALIZANDO? Coloque a sua senha de antes, rode "instalar" de novo (nada é apagado)
 * e vá em Implantar > Gerenciar implantações > lápis > Versão: Nova versão > Implantar.
 */
const SENHA_PAINEL = 'troque-esta-senha';
// No painel, entre com o usuário admin e essa senha.
const VERSAO_CODIGO_RB = 12; // sobe sempre que o código colado na RB muda
const MINUTOS_SEM_CONTATO = 12; // limite para RB com o código antigo (sem o sinal de vida)
const MINUTOS_SEM_SINAL = 1;    // a RB dá sinal de vida a cada 10 segundos; passou disso, está fora
const ENDERECO_APP = '';        // deixe vazio; só preencha (link que termina em /exec) se o painel pedir
const LEMBRETES_MIN = [15, 30, 60, 120, 240, 480, 720, 1440]; // quando lembrar de um problema que continua (minutos)
const DIAS_HISTORICO = 70;      // quantos dias de gráfico ficam guardados

// ===== JÁ VEM PRONTO: cole aqui, rode "instalar" e pronto (pode deixar vazio e fazer pelo painel) =====
const TOKEN_ROBO_COMANDOS = ''; // código do robô de comandos (@comando_rb_bot). Use o NOVO, depois do /revoke
const CHAVE_IA = '';            // chave grátis do assistente de IA (Gemini): aistudio.google.com/apikey
const MODELO_IA = 'gemini-flash-latest'; // se este não existir, o sistema tenta outros sozinho

const MIN = 60000;
const CAB_RB = ['id', 'nome', 'apelido', 'porta da internet', 'último contato', 'situação', 'estado'];
const CAB_EV = ['quando', 'id', 'tipo', 'alvo', 'detalhe', 'duração (min)'];
const CAB_AP = ['mac', 'ip', 'nome na RB', 'rede', 'primeira vez', 'última vez', 'apelido'];
const CAB_CH = ['número', 'aberto em', 'rb', 'evento', 'operadora', 'protocolo', 'situação', 'resolvido em', 'anotações', 'quem'];
const CAB_BK = ['quando', 'id', 'arquivo rsc', 'arquivo backup', 'o que mudou', 'tamanho'];
const CAB_LOG = ['quando', 'id', 'categoria', 'tópicos', 'mensagem'];
const DIAS_REGISTRO = 30;     // quantos dias o registro completo do log fica guardado
const CAB_CLI = ['nome', 'tipo', 'ip', 'mac', 'situação', 'conectado desde', 'última vez online', 'quedas hoje', 'dia', 'avisado'];
const CAB_H = ['quando', 'cpu', 'memória', 'temperatura', 'ping ms', 'perda %', 'download bps', 'upload bps', 'aparelhos'];

/* ===================== INSTALAÇÃO ===================== */
function instalar() {
  if (Session.getActiveUser().getEmail() !== Session.getEffectiveUser().getEmail()) throw new Error('Rode esta função pelo editor do Apps Script.');
  if (SENHA_PAINEL === 'troque-esta-senha' || SENHA_PAINEL.length < 8) {
    throw new Error('Antes de instalar, troque a SENHA_PAINEL no começo do código (mínimo 8 letras/números).');
  }
  const p = PropertiesService.getScriptProperties();
  if (!p.getProperty('PLANILHA')) {
    const nova = SpreadsheetApp.create('Monitor das RBs - dados');
    nova.getSheets()[0].setName('RBs').getRange(1, 1, 1, CAB_RB.length).setValues([CAB_RB]);
    nova.insertSheet('Eventos').getRange(1, 1, 1, CAB_EV.length).setValues([CAB_EV]);
    p.setProperty('PLANILHA', nova.getId());
  }
  aba_(planilha_(), 'Chamados', CAB_CH);
  if (!p.getProperty('CHAVE')) p.setProperty('CHAVE', Utilities.getUuid().replace(/-/g, ''));
  if (!p.getProperty('EMAIL')) p.setProperty('EMAIL', Session.getEffectiveUser().getEmail());
  ScriptApp.getProjectTriggers().forEach(t => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('verificarQuedas').timeBased().everyMinutes(1).create();
  ScriptApp.newTrigger('limparAntigos').timeBased().everyDays(1).atHour(3).create();
  ScriptApp.newTrigger('relatorioMensal').timeBased().onMonthDay(1).atHour(7).create();
  ScriptApp.newTrigger('resumoDiario').timeBased().everyDays(1).atHour(8).create();
  ScriptApp.newTrigger('importarBackups').timeBased().everyMinutes(15).create();
  atualizarVersoes_();
  configRapida_();
  console.log('PRONTO! Se é a primeira vez: Implantar > Nova implantação > App da Web. Se está atualizando: Implantar > Gerenciar implantações > lápis > Nova versão.');
}

/** Aplica o que foi colado no começo do código. Também liga os comandos do robô de avisos. */
function configRapida_() {
  if (TOKEN_ROBO_COMANDOS && TOKEN_ROBO_COMANDOS !== prop_('TGCMD')) try { salvarCmdBot_({ token: TOKEN_ROBO_COMANDOS }); console.log('Robô de comandos ligado.'); } catch (x) { console.error('Robô de comandos: ' + x.message); }
  if (CHAVE_IA) try { salvarIA_({ chave: CHAVE_IA }); console.log('Assistente de IA ligado.'); } catch (x) { console.error('Assistente de IA: ' + x.message); }
  if (prop_('TELEGRAM')) try { ligarComandos_(); } catch (x) { /* ainda sem implantação: liga depois pelo painel */ }
}

function planilha_() {
  const id = PropertiesService.getScriptProperties().getProperty('PLANILHA');
  if (!id) throw new Error('O sistema ainda não foi instalado. Rode a função instalar.');
  return SpreadsheetApp.openById(id);
}

function aba_(ss, nome, cab) {
  let a = ss.getSheetByName(nome);
  if (!a) { a = ss.insertSheet(nome); a.getRange(1, 1, 1, cab.length).setValues([cab]); }
  return a;
}

/* ===================== CONFIGURAÇÕES ===================== */
const PADRAO = {
  empresa: '', emailAtivo: true, emails: '', emailsRelatorio: '', relatorioAtivo: true,
  tgChats: [], whats: [], cmdChats: [], loc: {}, gerUrl: '', gerChave: '', velAtivo: true, doisFatores: false, meta: 99.5, avisarNovo: false, avisarLogin: false, resumoAtivo: true, link: {}, matriz: '', fibra: {}, limites: { cpu: 90, temp: 70, lat: 150, perda: 30 }
};
function prop_(k) { return PropertiesService.getScriptProperties().getProperty(k); }
function gravar_(k, v) { PropertiesService.getScriptProperties().setProperty(k, v); }
function config_() {
  let c = {}; try { c = JSON.parse(prop_('CONFIG') || '{}'); } catch (x) {}
  return Object.assign({}, PADRAO, c, { fibra: Object.assign({}, c.fibra), link: Object.assign({}, c.link), loc: Object.assign({}, c.loc), limites: Object.assign({}, PADRAO.limites, c.limites) });
}

/* ===================== PAINEL ===================== */
function doGet() {
  return HtmlService.createHtmlOutputFromFile('Index')
    .setTitle('Monitor das RBs')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1')
    .addMetaTag('mobile-web-app-capable', 'yes')
    .addMetaTag('apple-mobile-web-app-capable', 'yes');
}

const NIVEL = { ver: 1, tecnico: 2, admin: 3 };

function resumoSenha_(senha, sal) {
  let h = sal + senha;
  for (let i = 0; i < 300; i++) h = Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, sal + h, Utilities.Charset.UTF_8));
  return h;
}
/** Fica na memória rápida: o painel ao vivo consulta os usuários a cada 5 segundos e o Google limita as leituras */
function usuarios_() {
  const c = CacheService.getScriptCache(); let t = c.get('usu');
  if (t == null) { t = prop_('USUARIOS') || '{}'; c.put('usu', t, 21600); }
  try { return JSON.parse(t); } catch (x) { return {}; }
}
function loginLimpo_(u) { return String(u || '').trim().toLowerCase(); }

function entrar(usuario, senha) {
  const c = CacheService.getScriptCache(), u = loginLimpo_(usuario), k = 'erros_' + u.slice(0, 40);
  const erros = Number(c.get(k) || 0);
  if (erros >= 10) throw new Error('Muitas senhas erradas. Espere 10 minutos.');
  const reg = Object.prototype.hasOwnProperty.call(usuarios_(), u) ? usuarios_()[u] : null;
  const certo = u === 'admin' ? SENHA_PAINEL !== 'troque-esta-senha' && String(senha) === SENHA_PAINEL
    : !!reg && resumoSenha_(String(senha), reg.sal) === reg.senha;
  if (!certo) { c.put(k, String(erros + 1), 600); throw new Error('Usuário ou senha errados.'); }
  if (reg && reg.pend) throw new Error('Seu cadastro ainda não foi liberado. Fale com o administrador.');
  c.remove(k);
  const dado = JSON.stringify({ u: u, v: reg ? reg.senha.slice(0, 12) : 'admin' }), cfg = config_();
  const email = u === 'admin' ? (cfg.emails || prop_('EMAIL') || '').split(',')[0].trim() : reg.email;
  if (cfg.doisFatores && (u === 'admin' || reg.papel === 'admin') && email) {
    const t = Utilities.getUuid(), cod = String(parseInt(Utilities.getUuid().replace(/-/g, '').slice(0, 12), 16) % 1000000).padStart(6, '0');
    c.put('e2_' + t, JSON.stringify({ d: dado, c: cod, n: 0 }), 600);
    MailApp.sendEmail(email, 'Monitor das RBs: código de entrada ' + cod, 'Seu código para entrar no painel é ' + cod + '. Ele vale por 10 minutos.\n\nSe não foi você, troque a senha agora.');
    return { etapa2: t, para: email.replace(/^(.).*(.@.*)$/, '$1•••$2') };
  }
  const s = Utilities.getUuid() + Utilities.getUuid();
  c.put('s_' + s, dado, 21600);
  return s;
}

/** Segunda etapa da entrada: o código que chegou por e-mail */
function confirmarCodigo(t, cod) {
  const c = CacheService.getScriptCache(), k = 'e2_' + String(t || '').slice(0, 40);
  let p = null; try { p = JSON.parse(c.get(k)); } catch (x) {}
  if (!p || p.n >= 5) throw new Error('Código vencido. Entre de novo.');
  if (String(cod || '').trim() !== p.c) { p.n++; c.put(k, JSON.stringify(p), 600); throw new Error('Código errado.'); }
  c.remove(k);
  const s = Utilities.getUuid() + Utilities.getUuid();
  c.put('s_' + s, p.d, 21600);
  return s;
}

/** Cadastro feito pela própria pessoa, na tela de entrada. Só entra depois que o administrador liberar. */
function cadastrar(p) {
  p = p || {};
  const c = CacheService.getScriptCache(), n = Number(c.get('cadastros') || 0);
  if (n >= 10) throw new Error('Muitos cadastros agora. Tente daqui a uma hora.');
  const u = loginLimpo_(p.login), nome = String(p.nome || '').trim().slice(0, 60), email = umEmail_(p.email), senha = String(p.senha || '');
  loginValido_(u);
  if (!nome) throw new Error('Escreva o seu nome.');
  senhaValida_(senha);
  if (senha !== String(p.senha2 || '')) throw new Error('As duas senhas estão diferentes.');
  comTrava_(() => {
    const us = usuarios_();
    if (Object.prototype.hasOwnProperty.call(us, u)) throw new Error('Já existe um cadastro com esse usuário.');
    if (Object.keys(us).filter(k => us[k].pend).length >= 15) throw new Error('Há muitos cadastros esperando liberação.');
    const sal = Utilities.getUuid();
    us[u] = { nome: nome, email: email, papel: 'ver', avisos: !!p.avisos, pend: true, sal: sal, senha: resumoSenha_(senha, sal) };
    gravarUsuarios_(us);
  });
  c.put('cadastros', String(n + 1), 3600);
  const adm = config_().emails || prop_('EMAIL');
  if (adm) try { MailApp.sendEmail(adm, 'Monitor das RBs: cadastro para liberar', nome + ' (usuário ' + u + ', ' + email + ') pediu acesso ao painel.\n\nPara liberar, entre no painel e abra Configurações > Usuários. Se você não conhece essa pessoa, recuse.'); } catch (x) { console.error('E-mail não saiu: ' + x); }
  return true;
}

/** Esqueci a senha: manda um código para o e-mail do cadastro. A resposta é igual exista ou não o usuário. */
function pedirCodigo(login) {
  const c = CacheService.getScriptCache(), u = loginLimpo_(login).slice(0, 40), k = 'pedidos_' + u, n = Number(c.get(k) || 0), us = usuarios_();
  if (n >= 3) throw new Error('Já foram 3 pedidos. Espere uma hora.');
  c.put(k, String(n + 1), 3600);
  const r = Object.prototype.hasOwnProperty.call(us, u) ? us[u] : null;
  if (r && r.email && !r.pend) {
    const cod = String(parseInt(Utilities.getUuid().replace(/-/g, '').slice(0, 12), 16) % 1000000).padStart(6, '0');
    c.put('cod_' + u, JSON.stringify({ c: cod, n: 0 }), 900);
    MailApp.sendEmail(r.email, 'Monitor das RBs: código para trocar a senha', 'Seu código é ' + cod + '. Ele vale por 15 minutos.\n\nSe você não pediu, ignore este e-mail.');
  }
  return true;
}

function trocarSenha(p) {
  p = p || {};
  const c = CacheService.getScriptCache(), u = loginLimpo_(p.login).slice(0, 40), k = 'cod_' + u;
  senhaValida_(String(p.senha || ''));
  if (String(p.senha) !== String(p.senha2 || '')) throw new Error('As duas senhas estão diferentes.');
  comTrava_(() => {
    let d = null; try { d = JSON.parse(c.get(k)); } catch (x) {}
    if (!d || d.n >= 5) throw new Error('Código vencido. Peça outro.');
    if (d.c !== String(p.codigo || '').trim()) { d.n++; c.put(k, JSON.stringify(d), 900); throw new Error('Código errado.'); }
    const us = usuarios_(); if (!Object.prototype.hasOwnProperty.call(us, u)) throw new Error('Código vencido. Peça outro.');
    us[u].sal = Utilities.getUuid(); us[u].senha = resumoSenha_(String(p.senha), us[u].sal);
    gravarUsuarios_(us); c.remove(k); c.remove('erros_' + u);
  });
  return true;
}

function loginValido_(u) { if (!/^[a-z0-9._-]{3,30}$/.test(u) || u === 'admin' || u === '__proto__') throw new Error('O usuário precisa ter de 3 a 30 letras ou números, sem espaço e sem acento.'); }
function senhaValida_(s) { if (s.length < 8) throw new Error('A senha precisa ter pelo menos 8 letras ou números.'); }
function umEmail_(e) { e = emails_(e); if (!e || e.indexOf(',') >= 0 || e.length > 100) throw new Error('Escreva um e-mail válido.'); return e; }
function gravarUsuarios_(us) { const t = JSON.stringify(us); if (t.length > 8500) throw new Error('Chegou ao limite de usuários.'); gravar_('USUARIOS', t); CacheService.getScriptCache().put('usu', t, 21600); }

/** Confere a sessão a cada pedido: quem foi removido ou trocou a senha perde o acesso na hora */
function quem_(sessao) {
  const c = CacheService.getScriptCache(), t = sessao ? c.get('s_' + sessao) : null;
  let d = null; try { d = JSON.parse(t); } catch (x) {}
  if (!d || !d.u) throw new Error('SESSAO');
  c.put('s_' + sessao, t, 21600);
  if (d.u === 'admin') return { login: 'admin', nome: 'Administrador', papel: 'admin' };
  const us = usuarios_(), r = Object.prototype.hasOwnProperty.call(us, d.u) ? us[d.u] : null;
  if (!r || r.pend || r.senha.slice(0, 12) !== d.v) throw new Error('SESSAO');
  return { login: d.u, nome: r.nome, papel: r.papel };
}

function api(sessao, acao, dados) {
  const eu = quem_(sessao);
  const acoes = {
    resumo: [resumo_, 1], aovivo: [aoVivo_, 1], historico: [historico_, 1], eventos: [eventos_, 1], relatorio: [relatorio_, 1], aparelhos: [aparelhos_, 1],
    chamados: [chamados_, 1], pdf: [pdf_, 1], salvarChamado: [salvarChamado_, 2], nomearAparelho: [nomearAparelho_, 2],
    ajustar: [ajustar_, 3], remover: [remover_, 3], codigo: [codigoRB_, 3], config: [lerConfig_, 3], salvarConfig: [salvarConfig_, 3],
    salvarTelegram: [salvarTelegram_, 3], conversas: [conversas_, 3], testar: [testar_, 3], salvarUsuario: [salvarUsuario_, 3],
    removerUsuario: [removerUsuario_, 3], buscar: [buscar_, 1], backups: [backups_, 1], baixarBackup: [baixarBackup_, 3], ligarComandos: [ligarComandos_, 3], salvarSmtp: [salvarSmtp_, 3], salvarCmdBot: [salvarCmdBot_, 3], conversasCmd: [conversasCmd_, 3], testarGer: [testarGer_, 3], perguntarIA: [perguntarIA_, 1], registro: [registro_, 2], ordem: [ordem_, 2], ordens: [ordens_, 1], confirmarOrdem: [confirmarOrdem_, 3], cancelarOrdem: [cancelarOrdem_, 2], salvarIA: [salvarIA_, 3], velocidades: [velocidades_, 1], clientes: [clientes_, 1], links: [linksApi_, 1], salvarLogo: [salvarLogo_, 3], enviarRelatorio: [enviarRelatorio_, 3]
  };
  if (!Object.prototype.hasOwnProperty.call(acoes, acao)) throw new Error('Ação desconhecida.');
  if ((NIVEL[eu.papel] || 0) < acoes[acao][1]) throw new Error('Seu usuário não tem permissão para isso.');
  return acoes[acao][0](dados || {}, eu);
}

/* ===================== RECEBE OS DADOS DAS RBs ===================== */
function doPost(e) {
  if (e && e.parameter && e.parameter.tg) { // mensagem mandada para o robô do Telegram
    const s = prop_('TGSEC');
    if (s && e.parameter.tg === s) try { comandoTelegram_(JSON.parse(e.postData.contents)); } catch (x) { console.error('Telegram: ' + x); }
    return texto_('ok');
  }
  const d = interpretar_(e && e.postData ? e.postData.contents : '');
  const c = CacheService.getScriptCache();
  let chave = c.get('chave');
  if (!chave) { chave = prop_('CHAVE'); if (chave) c.put('chave', chave, 21600); }
  if (!chave || d.k !== chave) return texto_('chave errada');
  const id = idRB_(d), agora = Date.now();
  if (d.tipo === 'vivo') { sinalDeVida_(c, id, d, agora); return texto_('ok'); }
  const avisos = [];
  comTrava_(() => {
    if (d.tipo === 'ordem') registrarOrdem_(planilha_(), c, id, d, agora, avisos);
    else if (d.tipo === 'log') registrarTudo_(planilha_(), c, id, d, agora, avisos);
    else if (d.tipo === 'ap') registrarAparelhos_(planilha_(), id, d, agora, avisos);
    else if (d.tipo === 'vel') registrarVelocidade_(planilha_(), id, d, agora, avisos);
    else if (d.tipo === 'cli') registrarClientes_(planilha_(), c, id, d, agora, avisos);
    else registrar_(planilha_(), d, agora, avisos);
  });
  avisar_(avisos);
  return texto_('ok');
}

/** Resumo curto de um texto, para lembrar quais linhas do log já foram vistas sem ocupar espaço */
function hs_(t) { let h = 5381; for (let i = 0; i < t.length; i++) h = (h * 33 + t.charCodeAt(i)) | 0; return (h >>> 0).toString(36); }

function idRB_(d) { return 'rb_' + String(d.id || d.nome || 'sem-nome').replace(/[^A-Za-z0-9-]/g, ''); }

/** Dados ao vivo, de 10 em 10 segundos: ficam só na memória rápida, não pesam na planilha */
function sinalDeVida_(c, id, d, agora) {
  c.put('v_' + id, String(agora), 21600);
  try { if (d.rotas.length) rotasVivo_(c, id, d.rotas, agora); } catch (x) { console.error('Links: ' + x.message); }
  try { if (d.pc !== undefined && d.pc !== '') massaVivo_(c, id, Number(d.pc), agora); } catch (x) { console.error('Clientes: ' + x.message); }
  const m = mapa_(c);
  if (m && m[id] === 'offline' && !c.get('volta_' + id)) c.put('volta_' + id, String(agora), 21600);
  if (!d.portas.length) return;
  let ant = null; try { ant = JSON.parse(c.get('l_' + id)); } catch (x) {}
  const up = segundos_(d.up), antes = {}; let mudou = false;
  if (ant) ant.portas.forEach(p => { antes[p.nome] = p; });
  const seg = ant ? (up > ant.up ? up - ant.up : 0) : 0; // relógio da própria RB: não sofre com atraso da internet
  d.portas.forEach(p => {
    const a = antes[p.nome]; p.down = p.up = null;
    if (a && seg >= 5 && seg < 600 && p.rx >= a.rx && p.tx >= a.tx) { p.down = Math.round((p.rx - a.rx) * 8 / seg); p.up = Math.round((p.tx - a.tx) * 8 / seg); }
    if (a && a.ativa !== p.ativa && p.tipo !== 'bridge') mudou = true;
  });
  const cpu = d.cpu === '' || isNaN(d.cpu) ? '' : Number(d.cpu), lat = ms_(d.lat), r = {};
  d.portas.forEach(p => { if (p.down != null) r[p.nome] = [p.down, p.up]; });
  const hist = (ant && agora - ant.t < 10 * MIN ? ant.hist : []).concat([{ t: agora, cpu: cpu, lat: lat, r: r }]).slice(-80);
  const novo = JSON.stringify({ t: agora, up: up, cpu: cpu, lat: lat, portas: d.portas, hist: hist });
  if (novo.length < 95000) c.put('l_' + id, novo, 21600);
  if (mudou) portasMudaram_(id, d.portas, agora);
  try { linkLento_(c, id, hist, agora); } catch (x) { console.error('Link lento: ' + x.message); }
}

/** Link lento: em 5 minutos, 70% das medidas com ping alto ou sem resposta -> avisa antes de cair. Volta ao normal com 3 minutos bons. */
function linkLento_(c, id, hist, agora) {
  const lim = Number(config_().limites.lat) || 150, ruim = h => h.lat === '' || h.lat == null || h.lat > lim;
  const j5 = hist.filter(h => agora - h.t <= 3 * MIN), j3 = hist.filter(h => agora - h.t <= 3 * MIN), k = 'lento_' + id, on = c.get(k);
  if (!on && j5.length >= 12 && j5.filter(ruim).length / j5.length >= 0.7) {
    const bons = j5.filter(h => !ruim(h)).map(h => h.lat), sem = j5.filter(h => h.lat === '' || h.lat == null).length;
    c.put(k, String(agora), 21600);
    const ss = planilha_(), nome = nomes_(ss)[id] || id, det = (sem ? Math.round(sem / j5.length * 100) + '% das medidas sem resposta' : '') + (sem && bons.length ? ', ' : '') + (j5.some(h => h.lat > lim) ? 'ping chegando a ' + Math.max(...j5.map(h => Number(h.lat) || 0)) + ' ms' : '');
    novoEvento_(ss.getSheetByName('Eventos'), agora, id, 'lento', 'internet', 'Link lento há 3 minutos: ' + det, '');
    avisar_([['🐢 ' + nome + ': internet LENTA', 'Há 3 minutos: ' + det + '. Pode cair a qualquer momento. Veja na tela da RB ou peça à IA: "teste a ' + nome + '".', 'mau']]);
  } else if (on && j3.length >= 12 && j3.filter(h => !ruim(h)).length / j3.length >= 0.8) {
    c.remove(k);
    const ss = planilha_(), nome = nomes_(ss)[id] || id;
    fecharEvento_(ss.getSheetByName('Eventos'), id, 'lento', 'internet', agora, '');
    avisar_([['✅ ' + nome + ': internet normalizou', 'O ping voltou ao normal depois de ' + Math.max(1, Math.round((agora - Number(on)) / MIN)) + ' minutos lento.', 'bom']]);
  }
}

/** Túnel ou cabo caiu ou voltou: registra e avisa na hora, sem esperar o envio de 5 minutos */
function portasMudaram_(id, portas, agora) {
  const avisos = [];
  comTrava_(() => {
    const ss = planilha_(), aba = ss.getSheetByName('RBs'), rb = listar_(aba).find(x => x.id === id);
    if (!rb || !rb.est.portas || rb.situacao === 'offline') return;
    const antes = {}; rb.est.portas.forEach(p => { antes[p.nome] = p; });
    portas.forEach(p => {
      compararPorta_(ss.getSheetByName('Eventos'), id, rb.apelido || rb.nome, antes[p.nome], p, agora, avisos);
      if (antes[p.nome]) { antes[p.nome].ativa = p.ativa; antes[p.nome].desligada = p.desligada; }
    });
    aba.getRange(rb.linha, 7).setValue(JSON.stringify(rb.est));
  });
  avisar_(avisos);
}

function compararPorta_(abaEv, id, titulo, a, p, agora, avisos) {
  if (!a || a.ativa === p.ativa || p.tipo === 'bridge') return;
  const tipo = TUNEL.test(p.tipo) ? 'tunel' : 'porta';
  if (!p.ativa) {
    novoEvento_(abaEv, agora, id, tipo, p.nome, p.desligada ? 'Desativada na configuração' : 'Caiu', '');
    if (tipo === 'tunel') { avisos.push([titulo + ': túnel ' + p.nome + ' CAIU', 'O túnel parou de responder.' + (config_().iaAuto !== false && prop_('TGCMD') ? ' Se não voltar em 2 minutos, o sistema religa sozinho.' : ''), 'mau']); if (!p.desligada) consertoPendente_(id, p.nome, agora, true); }
  } else {
    fecharEvento_(abaEv, id, tipo, p.nome, agora, '');
    if (tipo === 'tunel') { avisos.push([titulo + ': túnel ' + p.nome + ' VOLTOU', 'O túnel está funcionando de novo.', 'bom']); consertoPendente_(id, p.nome, agora, false); }
  }
}

/** O painel chama isto a cada 5 segundos. Não abre a planilha. */
/** Download e upload da porta da internet: [quando, download, upload] */
function serie_(hist, porta) {
  porta = String(porta || '').slice(0, 60);
  return porta ? (hist || []).filter(h => h.r && h.r[porta]).map(h => [h.t, h.r[porta][0], h.r[porta][1]]) : [];
}

function aoVivo_(p) {
  const w = p.wan && typeof p.wan === 'object' ? p.wan : {}, c = CacheService.getScriptCache(), ids = (Array.isArray(p.ids) ? p.ids : []).slice(0, 60).map(String).filter(i => /^rb_[A-Za-z0-9-]*$/.test(i)), o = {};
  const v = ids.length ? c.getAll(ids.map(i => 'v_' + i).concat(ids.map(i => 'l_' + i))) : {};
  ids.forEach(i => {
    let l = null; try { l = JSON.parse(v['l_' + i] || 'null'); } catch (x) {}
    o[i] = { t: Number(v['v_' + i]) || 0 };
    if (l) Object.assign(o[i], { up: l.up, cpu: l.cpu, lat: l.lat, portas: l.portas.map(q => [q.nome, q.ativa, q.desligada, q.down, q.up]), s: serie_(l.hist, w[i]) });
  });
  return { agora: Date.now(), limite: MINUTOS_SEM_SINAL * MIN, rbs: o };
}
function mapa_(c) { try { return JSON.parse(c.get('mapa')); } catch (x) { return null; } }
function marcar_(id, sit) {
  const c = CacheService.getScriptCache(), m = mapa_(c);
  if (m) { m[id] = sit; c.put('mapa', JSON.stringify(m), 21600); }
}

function texto_(t) { return ContentService.createTextOutput(t); }

function comTrava_(fn) {
  const t = LockService.getScriptLock();
  t.waitLock(25000);
  try { const r = fn(); SpreadsheetApp.flush(); return r; } finally { t.releaseLock(); }
}

function interpretar_(corpo) {
  const d = { rotas: [], cli: [], erros: [], kal: [], portas: [], arp: [], lease: [], fixo: [], vig: [], log: [], uso: [], err: [], sfp: [], pool: [], viz: [] };
  String(corpo).split('\n').forEach(l => {
    l = l.replace(/\r$/, '');
    if (l.indexOf('p|') === 0) {
      const x = l.split('|');
      if (x.length < 8) return;
      const fim = x.slice(-5);
      d.portas.push({
        tipo: x[1], nome: x.slice(2, -5).join('|'),
        ativa: /^(true|yes)$/.test(fim[0]), desligada: /^(true|yes)$/.test(fim[1]),
        rx: Number(fim[2]) || 0, tx: Number(fim[3]) || 0, quedas: Number(fim[4]) || 0
      });
    } else if (l.indexOf('e|') === 0) {
      const x = l.split('|'), t = String(x[1] || '').trim(), msg = x.slice(3).join('|').trim();
      if (msg) d.erros.push({ k: t.slice(-8) + hs_(msg), top: String(x[2] || '').replace(/;/g, ','), msg: msg });
    } else if (l.indexOf('L|') === 0) {
      const x = l.split('|'), msg = x.slice(3).join('|').trim();
      if (msg) (d.tudo || (d.tudo = [])).push({ t: String(x[1] || '').trim(), top: String(x[2] || '').replace(/;/g, ',').trim(), msg: msg });
    } else if (l.indexOf('k|') === 0) {
      const x = l.split('|'); d.kal.push({ nome: (x[1] || '').trim(), k: (x[2] || '').trim() });
    } else if (l.indexOf('g|') === 0) {
      const x = l.split('|'), t = String(x[1] || '').trim(), msg = x.slice(2).join('|').trim();
      if (msg) d.log.push({ k: t.slice(-8) + hs_(msg), msg: msg });
    } else if (/^[xsqn]\|/.test(l)) {
      const x = l.split('|').map(t => t.trim());
      if (x[0] === 'x') d.err.push({ nome: x[1], rx: Number(x[2]) || 0, tx: Number(x[3]) || 0 });
      if (x[0] === 's') d.sfp.push({ nome: x[1], rx: parseFloat(x[2]), tx: parseFloat(x[3]) });
      if (x[0] === 'q') d.pool.push({ nome: x[1], faixas: x[2], usado: Number(x[3]) || 0 });
      if (x[0] === 'n') d.viz.push({ porta: x[1], nome: x[2], ip: x[3], tipo: x[4], modelo: x.slice(5).join(' ') });
    } else if (l.indexOf('r|') === 0) {
      const x = l.split('|'); if (x.length < 6) return;
      d.rotas.push({ ativa: /^(true|yes)$/.test(x[1].trim()), inativa: /^(true|yes)$/.test(x[2].trim()), dist: Number(x[3]) || 0, gw: x[4].trim(), nome: x.slice(5).join('|').trim() });
    } else if (l.indexOf('c|') === 0) {
      const x = l.split('|'); if (x.length < 6) return;
      const nome = x.slice(5).join('|').trim(); if (nome) d.cli.push({ tipo: x[1].trim(), up: x[2].trim(), ip: x[3].trim(), mac: x[4].trim().toUpperCase(), nome: nome.slice(0, 80) });
    } else if (l.indexOf('u|') === 0) {
      const x = l.split('|'); if (x[1] && !isNaN(x[2])) d.uso.push([x[1].trim(), Number(x[2])]);
    } else if (/^[albw]\|/.test(l)) {
      const x = l.split('|').map(t => t.trim()), nome = x.slice(4).join(' ').trim();
      if (x[0] === 'a') d.arp.push({ ip: x[1], mac: x[2], rede: x[3], nome: nome });
      if (x[0] === 'l') d.lease.push({ ip: x[1], mac: x[2], host: x[3], nome: nome });
      if (x[0] === 'b') d.fixo.push({ ip: x[1], mac: x[2], nome: x.slice(3).join(' ').trim() });
      if (x[0] === 'w') d.vig.push({ ip: x[1], rec: Number(x[2]) || 0, nome: x.slice(3).join(' ').trim() || x[1] });
    } else {
      const i = l.indexOf('=');
      if (i > 0) d[l.slice(0, i)] = l.slice(i + 1).trim();
    }
  });
  return d;
}

/** "1w2d03:04:05" ou "1w2d3h4m5s" -> segundos */
function segundos_(t) {
  t = String(t || ''); let s = 0;
  const m = t.match(/(\d+):(\d+):(\d+)/);
  if (m) s += m[1] * 3600 + m[2] * 60 + Number(m[3]);
  const v = { w: 604800, d: 86400, h: 3600, m: 60, s: 1 };
  t.replace(/(\d+)([wdhms])(?!s)/g, (_, n, u) => { s += n * v[u]; return ''; });
  return s;
}

/** Ping médio em ms: aceita "12", "12ms345us" e "00:00:00.012345" */
function ms_(t) {
  t = String(t || '').trim();
  if (!t) return '';
  if (/^\d+(\.\d+)?$/.test(t)) return Number(t);
  let m = t.match(/^(\d+):(\d+):(\d+(?:\.\d+)?)$/);
  if (m) return Math.round((m[1] * 3600 + m[2] * 60 + Number(m[3])) * 10000) / 10;
  m = t.match(/^(?:(\d+)s)?(?:(\d+)ms)?(?:(\d+)us)?$/);
  return m ? Math.round(((m[1] || 0) * 1000 + Number(m[2] || 0) + (m[3] || 0) / 1000) * 10) / 10 : '';
}

function portaInternet_(d) {
  const r = String(d.rota || '');
  const m = r.match(/ via\s+([^;,]+)/) || r.match(/%([^;,]+)/);
  const nome = m ? m[1].trim() : '';
  if (d.portas.some(p => p.nome === nome)) return nome;
  // RouterOS 7 escreve "8.8.4.4 recursive via 187.51.149.217 ether13": a porta é a última palavra que bate
  const pal = r.split(/[\s;,%]+/).reverse().find(w => d.portas.some(p => p.nome === w));
  return pal || '';
}

const TUNEL = /gre|eoip|ipip|^wg|wireguard|l2tp|sstp|ovpn|pptp/;

function registrar_(ss, d, agora, avisos) {
  const nome = d.nome || 'RB sem nome';
  const id = idRB_(d), c = CacheService.getScriptCache(), cfg = config_();
  const aba = ss.getSheetByName('RBs');
  let rb = listar_(aba).find(x => x.id === id);
  const nova = !rb;
  if (nova) rb = { linha: aba.getLastRow() + 1, id: id, apelido: '', wan: '', ultimo: 0, situacao: 'online', est: { inicio: agora } };
  const ant = rb.est, titulo = rb.apelido || nome;
  const abaEv = ss.getSheetByName('Eventos');
  const up = segundos_(d.up), intervalo = agora - rb.ultimo;

  // Voltou de uma queda? O tempo ligada mostra se faltou energia ou se foi só a internet.
  const sumiu = rb.situacao !== 'offline' && intervalo > MINUTOS_SEM_CONTATO * MIN && !c.get('v_' + id);
  if (!nova && (rb.situacao === 'offline' || sumiu)) {
    const de = rb.situacao === 'offline' && ant.caiuEm ? ant.caiuEm : rb.ultimo;
    const ate = Number(c.get('volta_' + id)) || agora;
    const motivo = agora - up * 1000 > de ? 'A RB desligou ou reiniciou (confira a energia)' : 'Ficou sem internet (a RB continuou ligada)';
    const min = Math.max(1, Math.round((ate - de) / MIN));
    if (!fecharEvento_(abaEv, id, 'queda', '', ate, motivo)) novoEvento_(abaEv, de, id, 'queda', '', motivo, min);
    avisos.push([titulo + ' VOLTOU', 'Ficou fora por ' + min + ' minutos. ' + motivo + '.', 'bom']);
    if (false && /energia/.test(motivo) && min >= 3) abrirGer_(titulo, 'Falta de energia na unidade', 'A RB da unidade ' + titulo + ' desligou e ficou ' + min + ' minutos fora. Verificar nobreak, gerador e quadro de energia.');
  } else if (!nova && ant.up && up < ant.up) {
    novoEvento_(abaEv, agora, id, 'reinicio', '', 'A RB reiniciou', '');
  }

  // Portas e túneis: velocidade desde a última leitura e quem caiu ou voltou
  const antes = {}; (ant.portas || []).forEach(p => { antes[p.nome] = p; });
  const seg = intervalo / 1000;
  d.portas.forEach(p => {
    const a = antes[p.nome]; p.down = p.up = null;
    if (a && seg > 30 && seg < 1800 && p.rx >= a.rx && p.tx >= a.tx) {
      p.down = Math.round((p.rx - a.rx) * 8 / seg); p.up = Math.round((p.tx - a.tx) * 8 / seg);
    }
    compararPorta_(abaEv, id, titulo, a, p, agora, avisos);
  });

  // A internet passou a sair por outra porta (link reserva)?
  const auto = portaInternet_(d);
  if (auto && ant.auto && auto !== ant.auto) {
    const txt = 'A internet mudou de ' + ant.auto + ' para ' + auto;
    novoEvento_(abaEv, agora, id, 'link', auto, txt, '');
    avisos.push([titulo + ' trocou de link', txt + '.', 'meio']);
  }

  // Equipamentos vigiados: só avisa depois de 2 leituras seguidas sem resposta
  const vAntes = {}; (ant.vig || []).forEach(v => { vAntes[v.ip] = v; });
  const vig = d.vig.map(v => {
    const a = vAntes[v.ip] || { fora: false, n: 0 }, r = { ip: v.ip, nome: v.nome, fora: a.fora, n: v.rec ? 0 : a.n + 1 };
    if (!a.fora && r.n >= 2) {
      r.fora = true; novoEvento_(abaEv, agora, id, 'equip', v.ip, v.nome + ' parou de responder', '');
      if (false) abrirGer_(titulo, 'Equipamento parado: ' + v.nome, 'O equipamento ' + v.nome + ' (' + v.ip + ') da unidade ' + titulo + ' parou de responder. Verificar energia e cabo.', 'Média');
      avisos.push([titulo + ': ' + v.nome + ' PAROU', 'O equipamento ' + v.ip + ' não responde.', 'mau']);
    } else if (a.fora && v.rec) {
      r.fora = false; fecharEvento_(abaEv, id, 'equip', v.ip, agora, '');
      avisos.push([titulo + ': ' + v.nome + ' VOLTOU', 'O equipamento ' + v.ip + ' está respondendo de novo.', 'bom']);
    }
    delete vAntes[v.ip];
    return r;
  });
  Object.keys(vAntes).forEach(ip => { if (vAntes[ip].fora) fecharEvento_(abaEv, id, 'equip', ip, agora, vAntes[ip].nome + ' saiu da lista de vigiados'); });

  const wan = d.portas.find(p => p.nome === (rb.wan || auto || ant.auto)) || {};
  const mt = Number(d.mt), env = Number(d.ping), num = v => (v === undefined || v === '' || isNaN(v) ? '' : Number(v));
  const est = {
    inicio: ant.inicio, up: up, versao: d.ver || '', modelo: d.mod || '', auto: auto || ant.auto || '',
    cpu: num(d.cpu), mem: mt ? Math.round((1 - Number(d.ml) / mt) * 100) : '', temp: num(d.temp),
    lat: env > 0 ? ms_(d.lat) : '', perda: isNaN(env) ? '' : Math.max(0, 100 - env * 10),
    ap: num(d.arp), dhcp: num(d.dhcp), down: wan.down == null ? '' : wan.down, sobe: wan.up == null ? '' : wan.up,
    portas: d.portas, vig: vig, lim: {}, ips: ant.ips || {}, conf: ant.conf || {}, apDesde: ant.apDesde || 0, apN: ant.apN,
    cv: Number(d.cv) || ant.cv || 0, temCmd: d.cmd === undefined ? ant.temCmd : d.cmd === '1', temOrd: d.ord === undefined ? ant.temOrd : d.ord === '1', temVel: d.vel === undefined ? ant.temVel : d.vel === '1', temBk: d.bk === undefined ? ant.temBk : d.bk === '1',
    kal: d.kal.length ? d.kal : (d.cv ? [] : ant.kal || []), logEk: ant.logEk, apT: ant.apT,
    logk: ant.logk, ultAcesso: ant.ultAcesso, uso: ant.uso, usoT: ant.usoT, hoje: ant.hoje, top: ant.top, base: ant.base, anom: ant.anom || {}, saude: ant.saude, al: ant.al || {}
  };
  // Limites: avisa depois de 3 leituras seguidas (uns 15 minutos) acima do limite
  [['cpu', 'Processador', est.cpu, '%'], ['temp', 'Temperatura', est.temp, ' °C'], ['lat', 'Ping', est.lat, ' ms'], ['perda', 'Perda de pacotes', est.perda, '%']].forEach(q => {
    const lim = Number(cfg.limites[q[0]]) || 0, l = Object.assign({ n: 0, on: false }, (ant.lim || {})[q[0]]);
    const alto = lim > 0 && q[2] !== '' && q[2] >= lim;
    l.n = alto !== l.on ? l.n + 1 : 0;
    if (l.n >= 3 || (l.on && !lim)) {
      l.on = alto; l.n = 0;
      if (alto) { novoEvento_(abaEv, agora, id, 'limite', q[1], 'Chegou a ' + q[2] + q[3] + ' (limite ' + lim + q[3] + ')', ''); avisos.push([titulo + ': ' + q[1] + ' ALTO', 'Está em ' + q[2] + q[3] + '. O limite é ' + lim + q[3] + '.', 'mau']); }
      else { fecharEvento_(abaEv, id, 'limite', q[1], agora, ''); avisos.push([titulo + ': ' + q[1] + ' normalizou', 'Agora está em ' + q[2] + q[3] + '.', 'bom']); }
    }
    est.lim[q[0]] = l;
  });
  registrarLog_(abaEv, id, titulo, est, d.log, agora, avisos, cfg);
  registrarErrosLog_(abaEv, id, titulo, est, d.erros, agora, avisos);
  registrarSaude_(abaEv, id, titulo, est, ant, d, agora, avisos, intervalo);
  preverProblemas_(abaEv, id, titulo, est, agora, avisos);
  aba.getRange(rb.linha, 1, 1, 7).setValues([[id, limpo_(nome), limpo_(rb.apelido), limpo_(rb.wan), agora, 'online', JSON.stringify(est)]]);
  c.remove('volta_' + id); marcar_(id, 'online');

  aba_(ss, 'H_' + id, CAB_H).appendRow([agora, est.cpu, est.mem, est.temp, est.lat, est.perda, est.down, est.sobe, est.ap]);
}

/** Grava sempre como texto: evita que um nome vire fórmula ou que um IP vire número */
function limpo_(s) { s = String(s == null ? '' : s); return s ? "'" + s : ''; }

/* ===================== APARELHOS DA REDE ===================== */
function registrarAparelhos_(ss, id, d, agora, avisos) {
  const abaRB = ss.getSheetByName('RBs'), rb = listar_(abaRB).find(x => x.id === id);
  if (!rb) return;
  const cfg = config_(), est = rb.est, abaEv = ss.getSheetByName('Eventos'), titulo = rb.apelido || rb.nome;
  const a = aba_(ss, 'A_' + id, CAB_AP), n = a.getLastRow() - 1, lista = {};
  const M = m => String(m || '').toUpperCase();
  if (n > 0) a.getRange(2, 1, n, 7).getValues().forEach(l => { lista[l[0]] = l; });
  const nomes = {}, porIp = {}, dono = {};
  d.lease.forEach(x => { nomes[M(x.mac)] = x.nome || x.host; if (x.ip) dono[x.ip] = M(x.mac); });
  d.fixo.forEach(x => { if (x.nome) { if (x.mac) nomes[M(x.mac)] = x.nome; if (x.ip) porIp[x.ip] = x.nome; } });
  const wan = rb.wan || est.auto, pw = (est.portas || []).find(p => p.nome === wan);
  const vistos = d.arp.filter(x => /^([0-9A-F]{2}:){5}[0-9A-F]{2}$/i.test(x.mac) && !(x.rede === wan && pw && pw.tipo !== 'bridge'));
  if (!est.apDesde) est.apDesde = agora;
  const conhecendo = agora - est.apDesde < 1440 * MIN; // no primeiro dia tudo seria "novo"
  const ips = {}, conf = {};
  Object.keys(est.conf || {}).forEach(ip => { if (agora - est.conf[ip] < 1440 * MIN) conf[ip] = est.conf[ip]; });
  vistos.forEach(x => {
    const mac = M(x.mac), nome = x.nome || nomes[mac] || porIp[x.ip] || '';
    const l = lista[mac];
    if (l) { l[1] = x.ip; l[2] = nome || l[2]; l[3] = x.rede; l[5] = agora; }
    else {
      lista[mac] = [mac, x.ip, nome, x.rede, agora, agora, ''];
      // celular com MAC sorteado (2, 6, A ou E na segunda letra) muda sempre: não vira aviso
      if (!conhecendo && !/^.[26AE]/.test(mac)) {
        novoEvento_(abaEv, agora, id, 'novo', x.ip, (nome || 'Sem nome') + ' (' + mac + ')', 1);
        if (cfg.avisarNovo) avisos.push([titulo + ': aparelho novo na rede', (nome || 'Sem nome') + ', IP ' + x.ip + ', MAC ' + mac + '.', 'meio']);
      }
    }
    // Conflito: o IP está emprestado a um aparelho e outro responde por ele, ou o IP fica trocando de dono
    const h = (est.ips || {})[x.ip] || [mac, '', 0];
    let outro = dono[x.ip] && dono[x.ip] !== mac ? dono[x.ip] : '';
    if (h[0] !== mac) { if (h[1] === mac && agora - h[2] < 120 * MIN) outro = h[0]; ips[x.ip] = [mac, h[0], agora]; }
    else if (h[1] && agora - h[2] < 120 * MIN) ips[x.ip] = h; else ips[x.ip] = [mac];
    if (outro && !conf[x.ip]) {
      conf[x.ip] = agora;
      const q = m => (lista[m] && (lista[m][6] || lista[m][2]) ? (lista[m][6] || lista[m][2]) + ' ' : '') + m;
      novoEvento_(abaEv, agora, id, 'conflito', x.ip, 'Dois aparelhos usando o mesmo IP: ' + q(mac) + ' e ' + q(outro), 1);
      avisos.push([titulo + ': CONFLITO DE IP ' + x.ip, 'Dois aparelhos usando o mesmo IP: ' + q(mac) + ' e ' + q(outro) + '.', 'mau']);
    }
  });
  const linhas = Object.keys(lista).map(m => lista[m]);
  if (linhas.length) a.getRange(2, 1, linhas.length, 7).setValues(linhas.map(l => [limpo_(l[0]), limpo_(l[1]), limpo_(l[2]), limpo_(l[3]), l[4], l[5], limpo_(l[6])]));
  est.ips = ips; est.conf = conf; est.apN = vistos.length; est.apT = agora;
  // Consumo por aparelho: diferença dos bytes das conexões abertas desde o envio anterior
  if (d.uso.length) {
    const nomeIp = {}, ant = est.uso || {}, dt = (agora - (est.usoT || 0)) / 1000, cur = {}, taxa = [];
    Object.keys(lista).forEach(m => { const l = lista[m]; nomeIp[l[1]] = l[6] || l[2]; });
    d.uso.forEach(u => { cur[u[0]] = u[1]; const a = ant[u[0]]; if (a != null && dt > 60 && dt < 1800 && u[1] > a) taxa.push([u[0], u[1] - a]); });
    const dia = dh_(agora, 'yyyy-MM-dd');
    if (!est.hoje || est.hoje.d !== dia) est.hoje = { d: dia, m: {} };
    taxa.forEach(t => { const h = est.hoje.m[t[0]] || [0, '']; est.hoje.m[t[0]] = [h[0] + t[1], nomeIp[t[0]] || h[1]]; });
    est.hoje.m = Object.fromEntries(Object.entries(est.hoje.m).sort((a, b) => b[1][0] - a[1][0]).slice(0, 80));
    est.top = taxa.sort((a, b) => b[1] - a[1]).slice(0, 10).map(t => [t[0], nomeIp[t[0]] || '', Math.round(t[1] * 8 / dt)]);
    est.uso = Object.fromEntries(Object.entries(cur).sort((a, b) => b[1] - a[1]).slice(0, 250)); est.usoT = agora;
  }
  abaRB.getRange(rb.linha, 7).setValue(JSON.stringify(est));
}

function aparelhos_(p) {
  const a = planilha_().getSheetByName('A_' + p.id), n = a ? a.getLastRow() - 1 : 0;
  return n < 1 ? [] : a.getRange(2, 1, n, 7).getValues().map(l => ({ mac: l[0], ip: String(l[1]), nome: String(l[6] || l[2]), rede: String(l[3]), desde: l[4], visto: l[5] }));
}

function nomearAparelho_(p) {
  return comTrava_(() => {
    const a = planilha_().getSheetByName('A_' + p.id), n = a ? a.getLastRow() - 1 : 0;
    const i = n > 0 ? a.getRange(2, 1, n, 1).getValues().findIndex(l => l[0] === p.mac) : -1;
    if (i < 0) throw new Error('Aparelho não encontrado.');
    a.getRange(i + 2, 7).setValue(limpo_(String(p.nome || '').trim().slice(0, 60)));
    return true;
  });
}

function listar_(aba) {
  const n = aba.getLastRow() - 1;
  if (n < 1) return [];
  return aba.getRange(2, 1, n, 7).getValues().map((l, i) => {
    let est = {}; try { est = JSON.parse(l[6] || '{}'); } catch (x) {}
    return { linha: i + 2, id: String(l[0]), nome: String(l[1]), apelido: String(l[2]), wan: String(l[3]), ultimo: Number(l[4]) || 0, situacao: l[5], est: est };
  }).filter(r => r.id);
}

/* ===================== QUEDAS E AVISOS ===================== */
function novoEvento_(aba, quando, id, tipo, alvo, detalhe, min) {
  aba.getRange(aba.getLastRow() + 1, 1, 1, 6).setValues([[quando, id, tipo, limpo_(alvo), limpo_(detalhe), min]]);
}

function fecharEvento_(aba, id, tipo, alvo, agora, detalhe) {
  const ult = aba.getLastRow(); if (ult < 2) return false;
  const ini = Math.max(2, ult - 999), v = aba.getRange(ini, 1, ult - ini + 1, 6).getValues();
  for (let i = v.length - 1; i >= 0; i--) {
    if (v[i][1] === id && v[i][2] === tipo && String(v[i][3]) === alvo) {
      if (v[i][5] !== '') return false;
      aba.getRange(ini + i, 5, 1, 2).setValues([[limpo_(detalhe || v[i][4]), Math.max(1, Math.round((agora - v[i][0]) / MIN))]]);
      return true;
    }
  }
  return false;
}

/** Última notícia da RB: usa o sinal de vida; sem ele, vale o último envio completo */
function contato_(r, sinal, agora) {
  const v = Number(sinal) || 0;
  return v ? { t: Math.max(v, r.ultimo), vivo: agora - Math.max(v, r.ultimo) <= MINUTOS_SEM_SINAL * MIN }
    : { t: r.ultimo, vivo: agora - r.ultimo <= MINUTOS_SEM_CONTATO * MIN };
}

/** Roda a cada minuto. Se todas deram sinal, termina sem nem abrir a planilha. */
function verificarQuedas() {
  try { rodarConsertos_(); limparFila_(); } catch (x) { console.error('Ordens: ' + x.message); }
  try { vigiaRigorosa_(); } catch (x) { console.error('Vigia: ' + x.message); }
  const paraGer = [];
  const c = CacheService.getScriptCache(), m = mapa_(c), agora = Date.now();
  if (m) {
    const ids = Object.keys(m), v = c.getAll(ids.map(i => 'v_' + i));
    if (ids.length && ids.every(i => m[i] === 'offline' || agora - (Number(v['v_' + i]) || 0) <= MINUTOS_SEM_SINAL * MIN)) return;
  }
  const avisos = [];
  comTrava_(() => {
    const ss = planilha_(), aba = ss.getSheetByName('RBs'), novo = {};
    listar_(aba).forEach(r => {
      novo[r.id] = r.situacao;
      if (r.situacao === 'offline') return;
      const k = contato_(r, c.get('v_' + r.id), Date.now());
      if (k.vivo) return;
      novo[r.id] = 'offline'; r.est.caiuEm = k.t; c.remove('volta_' + r.id);
      aba.getRange(r.linha, 6, 1, 2).setValues([['offline', JSON.stringify(r.est)]]);
      novoEvento_(ss.getSheetByName('Eventos'), k.t, r.id, 'queda', '', 'Sem contato', '');
      avisos.push([(r.apelido || r.nome) + ' CAIU', 'Sem contato desde ' + dh_(k.t) + '. Pode ser a internet, a energia ou a própria RB.', 'mau']);
      paraGer.push([r.apelido || r.nome, 'RB fora do ar', 'A RB ' + (r.apelido || r.nome) + ' está sem contato desde ' + dh_(k.t) + '. Verificar energia, nobreak e link de internet da unidade.']);
    });
    c.put('mapa', JSON.stringify(novo), 21600);
  });
  avisar_(avisos);
  paraGer.forEach(g => abrirGer_(g[0], g[1], g[2]));
}

function dh_(t, f) { return Utilities.formatDate(new Date(t), Session.getScriptTimeZone(), f || 'dd/MM HH:mm'); }

function avisar_(avisos) {
  if (!avisos.length) return;
  const cfg = config_(), bola = { mau: '🔴', bom: '🟢', meio: '🟡' };
  const txt = avisos.map(a => (bola[a[2]] || '') + ' ' + a[0] + '\n' + a[1]).join('\n\n');
  telegram_(cfg.tgChats, txt); whatsapp_(cfg.whats, txt);
  const us = usuarios_(), extra = Object.keys(us).filter(u => us[u].avisos && us[u].email && !us[u].pend).map(u => us[u].email);
  const para = (cfg.emails || prop_('EMAIL') || '').split(',').concat(extra).map(e => e.trim().toLowerCase()).filter((e, i, l) => e && l.indexOf(e) === i).join(',');
  if (!cfg.emailAtivo || !para) return;
  try {
    MailApp.sendEmail(para, 'RB: ' + avisos.map(a => a[0]).join(' | ').slice(0, 180), avisos.map(a => a[0] + '\n' + a[1]).join('\n\n'));
  } catch (x) { console.error('E-mail não saiu: ' + x); }
}

/* ===================== WHATSAPP (CallMeBot, gratuito para uso pessoal) ===================== */
function whatsapp_(lista, texto) {
  let n = 0;
  (lista || []).forEach(w => {
    try {
      const r = UrlFetchApp.fetch('https://api.callmebot.com/whatsapp.php?phone=' + encodeURIComponent(w.fone) + '&text=' + encodeURIComponent(texto.slice(0, 1500)) + '&apikey=' + encodeURIComponent(w.chave), { muteHttpExceptions: true });
      if (r.getResponseCode() < 300) n++; else console.error('WhatsApp: ' + r.getResponseCode());
    } catch (x) { console.error('WhatsApp: ' + x); }
  });
  return n;
}

/* ===================== TELEGRAM ===================== */
function chamarTelegram_(metodo, corpo) {
  const t = prop_('TELEGRAM'); if (!t) throw new Error('Cole primeiro o código do robô.');
  let r;
  try {
    r = JSON.parse(UrlFetchApp.fetch('https://api.telegram.org/bot' + t + '/' + metodo, {
      method: 'post', contentType: 'application/json', payload: JSON.stringify(corpo || {}), muteHttpExceptions: true
    }).getContentText());
  } catch (x) { throw new Error('Não consegui falar com o Telegram.'); }
  if (!r.ok) throw new Error('O Telegram recusou: ' + (r.description || 'erro'));
  return r.result;
}

function telegram_(chats, texto) {
  if (!chats || !chats.length || !prop_('TELEGRAM')) return 0;
  let n = 0;
  chats.forEach(c => { try { chamarTelegram_('sendMessage', { chat_id: c.id, text: texto.slice(0, 4000) }); n++; } catch (x) { console.error('Telegram: ' + x.message); } });
  return n;
}

function salvarTelegram_(p) {
  const t = String(p.token || '').trim();
  if (!t) { PropertiesService.getScriptProperties().deleteProperty('TELEGRAM'); return { robo: '' }; }
  if (!/^\d+:[A-Za-z0-9_-]{30,}$/.test(t)) throw new Error('Esse código não parece o do robô. Ele é assim: números, dois-pontos e letras.');
  const antes = prop_('TELEGRAM'); gravar_('TELEGRAM', t);
  try { return { robo: chamarTelegram_('getMe').username }; }
  catch (x) { if (antes) gravar_('TELEGRAM', antes); else PropertiesService.getScriptProperties().deleteProperty('TELEGRAM'); throw x; }
}

/** Quem mandou mensagem para o robô nas últimas horas (pessoas e grupos) */
function conversas_() {
  const m = {};
  chamarTelegram_('getUpdates').forEach(u => {
    const c = (u.message || u.my_chat_member || u.channel_post || {}).chat;
    if (c) m[c.id] = { id: c.id, nome: c.title || [c.first_name, c.last_name].filter(Boolean).join(' ') || String(c.id) };
  });
  return Object.keys(m).map(k => m[k]);
}

function testar_() {
  const cfg = config_(), n = telegram_(cfg.tgChats, '🟢 Teste do Monitor das RBs\nOs avisos vão chegar aqui.');
  let mail = false; const para = cfg.emails || prop_('EMAIL');
  if (cfg.emailAtivo && para) { MailApp.sendEmail(para, 'Teste do Monitor das RBs', 'Os avisos vão chegar neste e-mail.'); mail = true; }
  return { telegram: n, email: mail, whats: whatsapp_(cfg.whats, '🟢 Teste do Monitor das RBs: os avisos vão chegar aqui.') };
}

/* ===================== TELA DE CONFIGURAÇÕES ===================== */
function lerConfig_() {
  const us = usuarios_();
  return {
    cfg: (c0 => Object.assign(c0, { cmdChats: chatsCmd_(c0) }))(config_()), ia: !!chaveIA_(), telegram: !!prop_('TELEGRAM'), smtp: smtp_().e || '', cmdBot: prop_('TGCMD_NOME') || '', cmdLigado: !!prop_('TGCMD'), email: prop_('EMAIL') || '', logo: logo_(),
    usuarios: Object.keys(us).map(u => ({ login: u, nome: us[u].nome, papel: us[u].papel, email: us[u].email || '', avisos: !!us[u].avisos, pend: !!us[u].pend }))
      .sort((a, b) => b.pend - a.pend || a.nome.localeCompare(b.nome))
  };
}

function emails_(t) {
  const l = String(t || '').split(/[,;\s]+/).filter(Boolean);
  l.forEach(e => { if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e)) throw new Error('E-mail inválido: ' + e); });
  return l.join(',');
}

function salvarConfig_(p) {
  return comTrava_(() => {
    const c = config_(), n = (v, a, b) => Math.max(a, Math.min(b, Number(v) || 0));
    if ('empresa' in p) c.empresa = String(p.empresa).trim().slice(0, 80);
    if ('emails' in p) c.emails = emails_(p.emails);
    if ('emailsRelatorio' in p) c.emailsRelatorio = emails_(p.emailsRelatorio);
    ['emailAtivo', 'relatorioAtivo', 'avisarNovo', 'avisarLogin', 'resumoAtivo', 'doisFatores', 'iaAuto', 'semanalAtivo'].forEach(k => { if (k in p) c[k] = !!p[k]; });
    if ('matriz' in p) c.matriz = String(p.matriz);
    if (Array.isArray(p.cmdChats)) c.cmdChats = p.cmdChats.slice(0, 8).map(x => ({ id: String(x.id).replace(/[^-0-9]/g, ''), nome: String(x.nome).slice(0, 60) })).filter(x => x.id);
    if ('velAtivo' in p) c.velAtivo = !!p.velAtivo;
    if ('gerUrl' in p) { const u = String(p.gerUrl || '').trim(); if (u && !/^https:\/\/script\.google\.com\/.+\/exec$/.test(u)) throw new Error('O link do GER·CONTROL tem que ser o da implantação, que termina em /exec.'); c.gerUrl = u; }
    if ('gerChave' in p) c.gerChave = String(p.gerChave || '').trim().slice(0, 80);
    if (Array.isArray(p.whats)) c.whats = p.whats.slice(0, 5).map(w => {
      const f = String(w.fone || '').replace(/\D/g, ''), k = String(w.chave || '').trim();
      if (f.length < 10 || f.length > 15 || !/^[A-Za-z0-9]{3,20}$/.test(k)) throw new Error('Confira o número (com DDI e DDD) e a chave do WhatsApp.');
      return { fone: '+' + f, chave: k };
    });
    if (Array.isArray(p.tgChats)) c.tgChats = p.tgChats.slice(0, 10).map(x => ({ id: x.id, nome: String(x.nome).slice(0, 60) }));
    if ('meta' in p) c.meta = Math.max(90, Math.min(100, Number(String(p.meta).replace(',', '.')) || 99.5));
    if (p.limites) c.limites = { cpu: n(p.limites.cpu, 0, 100), temp: n(p.limites.temp, 0, 120), lat: n(p.limites.lat, 0, 5000), perda: n(p.limites.perda, 0, 100) };
    gravar_('CONFIG', JSON.stringify(c));
    return true;
  });
}

function salvarUsuario_(p) {
  return comTrava_(() => {
    const u = loginLimpo_(p.login), us = usuarios_(), existe = Object.prototype.hasOwnProperty.call(us, u);
    loginValido_(u);
    if (!Object.prototype.hasOwnProperty.call(NIVEL, p.papel)) throw new Error('Escolha o que a pessoa pode fazer.');
    const senha = String(p.senha || ''), r = existe ? us[u] : {};
    if (!existe || senha) senhaValida_(senha);
    r.nome = String(p.nome || u).trim().slice(0, 60); r.papel = p.papel; r.email = umEmail_(p.email); r.avisos = !!p.avisos;
    delete r.pend; // salvar pelo administrador também libera o cadastro
    if (senha) { r.sal = Utilities.getUuid(); r.senha = resumoSenha_(senha, r.sal); }
    us[u] = r; gravarUsuarios_(us);
    return true;
  });
}

function removerUsuario_(p) {
  return comTrava_(() => { const us = usuarios_(); delete us[loginLimpo_(p.login)]; gravarUsuarios_(us); return true; });
}

function logo_() { const a = planilha_().getSheetByName('Logo'); const v = a ? String(a.getRange(1, 1).getValues()[0][0]) : ''; return /^data:image\/(png|jpeg);base64,[A-Za-z0-9+\/=]+$/.test(v) ? v : ''; }
function salvarLogo_(p) {
  const v = String(p.logo || '');
  if (v && (v.length > 48000 || !/^data:image\/(png|jpeg);base64,[A-Za-z0-9+\/=]+$/.test(v))) throw new Error('Não consegui usar essa imagem. Tente outra menor, em PNG ou JPG.');
  const ss = planilha_(); (ss.getSheetByName('Logo') || ss.insertSheet('Logo')).getRange(1, 1).setValue(v);
  return true;
}

/* ===================== CHAMADOS DA OPERADORA ===================== */
function chamados_() {
  const ss = planilha_(), a = aba_(ss, 'Chamados', CAB_CH), n = a.getLastRow() - 1, nomes = nomes_(ss);
  return n < 1 ? [] : a.getRange(2, 1, n, 10).getValues().map(l => ({
    n: l[0], aberto: l[1], id: l[2], rb: nomes[l[2]] || 'RB removida', ev: String(l[3]), operadora: String(l[4]), protocolo: String(l[5]),
    situacao: l[6], resolvido: l[7], obs: String(l[8]), quem: String(l[9])
  })).reverse();
}

function salvarChamado_(p, eu) {
  return comTrava_(() => {
    const ss = planilha_(), a = aba_(ss, 'Chamados', CAB_CH), ult = a.getLastRow();
    const v = ult > 1 ? a.getRange(2, 1, ult - 1, 10).getValues() : [];
    const i = p.n ? v.findIndex(l => l[0] === Number(p.n)) : -1;
    if (p.n && i < 0) throw new Error('Chamado não encontrado.');
    const ant = i >= 0 ? v[i] : [v.reduce((m, l) => Math.max(m, Number(l[0]) || 0), 0) + 1, Date.now(), String(p.id || ''), String(p.ev || ''), '', '', '', '', '', ''];
    if (i < 0 && !nomes_(ss)[ant[2]]) throw new Error('Escolha a RB.');
    const sit = p.situacao === 'Resolvido' ? 'Resolvido' : 'Aberto';
    a.getRange(i >= 0 ? i + 2 : ult + 1, 1, 1, 10).setValues([[ant[0], ant[1], ant[2], limpo_(ant[3]), limpo_(String(p.operadora || 'Vivo').slice(0, 40)),
      limpo_(String(p.protocolo || '').slice(0, 60)), sit, sit === 'Resolvido' ? ant[7] || Date.now() : '', limpo_(String(p.obs || '').slice(0, 1000)), limpo_(eu.nome)]]);
    return true;
  });
}

/* ===================== RELATÓRIO EM PDF ===================== */
const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
function h_(t) { return String(t == null ? '' : t).replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';'); }
function dur_(m) { m = Math.round(m); if (m < 60) return m + ' min'; const d = Math.floor(m / 1440), h = Math.floor(m % 1440 / 60); return d ? d + 'd ' + h + 'h' : h + 'h ' + m % 60 + 'min'; }
function num_(v, c) { return Number(v).toFixed(c || 0).replace('.', ','); }

function montarPdf_(mes, quem, so) {
  const m = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(mes || ''); if (!m) throw new Error('Mês inválido.');
  const ini = new Date(Number(m[1]), m[2] - 1, 1).getTime(), fim = new Date(Number(m[1]), Number(m[2]), 1).getTime();
  const cfg = config_(), ss = planilha_(), nomes = nomes_(ss), rel = relatorio_({ mes: mes }).filter(r => !so || r.id === so), logo = logo_(), titulo = MESES[m[2] - 1] + ' de ' + m[1], agora = Date.now();
  const a = ss.getSheetByName('Eventos'), n = a.getLastRow() - 1;
  const ev = (n > 0 ? a.getRange(2, 1, n, 6).getValues() : []).filter(l => nomes[l[1]] && (!so || l[1] === so) && l[0] >= ini && l[0] < fim && /^(queda|linkcaiu|tunel|link|reinicio|equip|conflito|limite|velocidade|pool|fibra|cabo|anomalia|lento)$/.test(l[2])).sort((x, y) => x[0] - y[0]);
  const ch = chamados_().filter(c => (!so || c.id === so) && c.aberto >= ini && c.aberto < fim);
  if (so && !rel.length) throw new Error('RB não encontrada.');
  const unid = so ? rel[0].nome : '', lk = linksRel_(ss, rel, ini, fim, agora);
  const T = { linkcaiu: 'Link de internet caiu', queda: 'RB fora do ar', tunel: 'Túnel caiu', link: 'Troca de link', reinicio: 'Reinício da RB', equip: 'Equipamento parado', conflito: 'Conflito de IP', limite: 'Limite passado', velocidade: 'Velocidade baixa', pool: 'DHCP quase cheio', fibra: 'Fibra fraca', cabo: 'Erros no cabo', anomalia: 'Fora do normal', lento: 'Internet lenta' };
  const com = rel.filter(r => !r.sem), media = com.length ? com.reduce((s, r) => s + r.disp, 0) / com.length : 0, quedas = com.reduce((s, r) => s + r.quedas, 0), fora = com.reduce((s, r) => s + r.fora, 0), naMeta = com.filter(r => r.disp >= cfg.meta).length;
  const comLat = com.filter(r => r.lat != null), latMed = comLat.length ? Math.round(comLat.reduce((s, r) => s + r.lat, 0) / comLat.length) : null;
  const comPd = com.filter(r => r.perda != null), pdMed = comPd.length ? Math.round(comPd.reduce((s, r) => s + r.perda, 0) / comPd.length * 10) / 10 : null;
  const hash = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, JSON.stringify([mes, rel]), Utilities.Charset.UTF_8).map(b => ('0' + ((b + 256) % 256).toString(16)).slice(-2)).join('').toUpperCase();
  const doc = 'RT-' + m[1] + m[2] + '-' + hash.slice(0, 6);
  const C = { tinta: '#0f1b2a', sub: '#5a6a7e', linha: '#d6dde6', azul: '#1f6fd6', verde: '#0e9f5f', vermelho: '#d7303f', ambar: '#c07400', fundo: '#f3f6fa' };
  const tab = (cab, linhas, larg) => '<table class="t"><tr>' + cab.map((c, k) => '<th' + (larg && larg[k] ? ' style="width:' + larg[k] + '"' : '') + '>' + c + '</th>').join('') + '</tr>' + linhas.map((l, k) => '<tr' + (k % 2 ? ' class="z"' : '') + '>' + l.map(c => '<td>' + c + '</td>').join('') + '</tr>').join('') + '</table>';
  const barra = (pct, cor) => '<table class="b"><tr><td style="width:' + Math.max(1, Math.min(100, pct)).toFixed(1) + '%;border-top:7pt solid ' + cor + '"></td><td style="border-top:7pt solid #e3e8ef"></td></tr></table>';
  const kpi = (v, t, cor) => '<td class="k"><div class="kv" style="color:' + (cor || C.tinta) + '">' + v + '</div><div class="kt">' + t + '</div></td>';
  const sec = (nr, t) => '<h2><span class="nr">' + nr + '</span>' + t + '</h2>';
  const cor3 = (v, bom, ruim) => v == null ? '' : v <= bom ? C.verde : v >= ruim ? C.vermelho : C.ambar;
  const pinta = (v, txt, bom, ruim) => v == null ? '–' : '<span style="color:' + cor3(v, bom, ruim) + ';font-weight:bold">' + txt + '</span>';
  const nota = r => { let p = 100; p -= Math.min(40, Math.max(0, cfg.meta - r.disp) * 40); p -= Math.min(20, r.quedas * 2); p -= Math.min(15, (r.perda || 0) * 3); p -= r.lat > 150 ? 10 : r.lat > 80 ? 5 : 0; p -= Math.min(10, r.lentos * 2); p -= Math.min(10, r.reinicios * 3); return Math.max(0, Math.min(r.disp < cfg.meta ? 85 : 100, Math.round(p))); };
  const sit = v => v >= 90 ? ['Estável', C.verde] : v >= 70 ? ['Atenção', C.ambar] : ['Instável', C.vermelho];
  // ---------- recomendações técnicas, a partir dos números ----------
  const rec = [];
  com.forEach(r => {
    const pl = cfg.link[r.id] || {}, op = pl.operadora ? ' (' + h_(pl.operadora) + ')' : '';
    if (r.disp < cfg.meta) rec.push([1, '<b>' + h_(r.nome) + '</b>: disponibilidade de ' + num_(r.disp, 2) + '%, abaixo da meta. Levantar com a operadora' + op + ' as ' + r.quedas + ' queda(s) e avaliar link de contingência.']);
    if (r.perda != null && r.perda >= 2) rec.push([2, '<b>' + h_(r.nome) + '</b>: perda média de ' + num_(r.perda, 1) + '% de pacotes. Verificar cabeamento, modem/ONU e abrir chamado de qualidade na operadora' + op + '.']);
    if (r.lat95 != null && r.lat95 > 150) rec.push([2, '<b>' + h_(r.nome) + '</b>: em 5% do tempo o ping passou de ' + r.lat95 + ' ms. Avaliar congestionamento do link nos horários de pico.']);
    if (r.vel && pl.plano && r.vel / 1e6 < pl.plano * 0.7) rec.push([2, '<b>' + h_(r.nome) + '</b>: velocidade média medida de ' + num_(r.vel / 1e6, 1) + ' Mb/s, ' + Math.round(r.vel / 1e4 / pl.plano) + '% do contratado (' + pl.plano + ' Mb/s). Cobrar a operadora' + op + '.']);
    if (r.reinicios >= 2) rec.push([2, '<b>' + h_(r.nome) + '</b>: a RB reiniciou ' + r.reinicios + ' vezes. Verificar energia, nobreak e fonte.']);
    if (r.tuneis >= 3) rec.push([3, '<b>' + h_(r.nome) + '</b>: túnel caiu ' + r.tuneis + ' vezes. Revisar estabilidade do link e o keepalive do túnel.']);
    if (r.lentos >= 3) rec.push([3, '<b>' + h_(r.nome) + '</b>: ' + r.lentos + ' períodos de internet lenta. Acompanhar o consumo de banda e o link.']);
    if (r.tempMax != null && r.tempMax >= 70) rec.push([2, '<b>' + h_(r.nome) + '</b>: temperatura chegou a ' + r.tempMax + ' °C. Melhorar a ventilação do rack.']);
    if (r.cpuMax != null && r.cpuMax >= 90) rec.push([3, '<b>' + h_(r.nome) + '</b>: processador chegou a ' + r.cpuMax + '%. Avaliar regras de firewall/filas ou troca de equipamento.']);
  });
  rec.sort((x, y) => x[0] - y[0]);
  let ia = ''; if (chaveIA_()) try { ia = perguntarIA_({ pergunta: 'Escreva a ANÁLISE TÉCNICA do mês para um relatório técnico de rede, em 4 a 6 frases corridas, sem tópicos, tom profissional e objetivo, focando estabilidade e qualidade da conexão. Dados do mês por unidade: ' + JSON.stringify(com.map(r => ({ unidade: r.nome, disponibilidade: Math.round(r.disp * 100) / 100, quedas: r.quedas, minutosFora: r.fora, maiorQuedaMin: r.maior, pingMedio: r.lat, ping95: r.lat95, perdaMedia: r.perda, tuneisCaidos: r.tuneis, trocasDeLink: r.trocas, reinicios: r.reinicios, periodosLentos: r.lentos, velocidadeMediaMbps: r.vel ? Math.round(r.vel / 1e5) / 10 : null }))) + '. Meta: ' + cfg.meta + '%.' }, {}).resposta; } catch (x) {}
  const html = '<html><head><meta charset="utf-8"><style>' +
    'body{font-family:Arial,Helvetica,sans-serif;font-size:10pt;color:' + C.tinta + ';margin:0}' +
    '.capa{border-top:10pt solid ' + C.azul + ';padding:26pt 4pt 10pt}.capa h1{font-size:26pt;margin:18pt 0 4pt;letter-spacing:-.3pt}.capa .per{font-size:14pt;color:' + C.sub + '}' +
    '.meta{width:100%;border-collapse:collapse;margin-top:22pt}.meta td{padding:6pt 8pt;border:.6pt solid ' + C.linha + ';font-size:9.5pt}.meta td.l{background:' + C.fundo + ';color:' + C.sub + ';width:32%}' +
    'h2{font-size:13pt;margin:22pt 0 8pt;padding-bottom:4pt;border-bottom:1.2pt solid ' + C.tinta + '}.nr{display:inline-block;color:' + C.azul + ';border:1.2pt solid ' + C.azul + ';padding:0 5pt;margin-right:8pt;font-size:10pt}' +
    '.ks{width:100%;border-collapse:separate;border-spacing:6pt 0;margin:4pt -6pt}.k{border:.6pt solid ' + C.linha + ';background:' + C.fundo + ';padding:8pt 10pt;vertical-align:top;width:20%}.kv{font-size:18pt;font-weight:bold}.kt{font-size:8.5pt;color:' + C.sub + ';margin-top:2pt}' +
    '.bl{page-break-inside:avoid}.t tr{page-break-inside:avoid}.t{width:100%;border-collapse:collapse;margin-top:4pt}.t th{text-align:left;font-size:8pt;text-transform:uppercase;letter-spacing:.4pt;color:' + C.tinta + ';background:' + C.fundo + ';border-top:1.2pt solid ' + C.tinta + ';border-bottom:1.2pt solid ' + C.tinta + ';padding:5pt}.t td{border-bottom:.5pt solid ' + C.linha + ';padding:4.5pt 5pt;font-size:9pt;vertical-align:top}.t tr.z td{background:' + C.fundo + '}' +
    '.b{width:100%;border-collapse:collapse}.b td{height:0;padding:0;font-size:1pt;line-height:0}' +
    '.s{color:' + C.sub + ';font-size:8.5pt}.quebra{page-break-before:always}.rec td{padding:5pt 6pt;border-bottom:.5pt solid ' + C.linha + ';font-size:9.5pt;vertical-align:top}' +
    '.ia{border-left:3pt solid ' + C.azul + ';background:' + C.fundo + ';padding:8pt 10pt;margin-top:8pt;font-size:10pt;line-height:1.45}' +
    '.ass{width:100%;margin-top:40pt;border-collapse:collapse}.ass td{width:50%;padding:0 14pt;text-align:center;font-size:9pt;color:' + C.sub + '}.ass .ln{border-top:.8pt solid ' + C.tinta + ';padding-top:4pt}' +
    '</style></head><body>' +
    // ---------- capa ----------
    '<div class="capa">' + (logo ? '<img src="' + logo + '" style="max-height:70px">' : '<div style="font-size:12pt;font-weight:bold;color:' + C.azul + '">' + h_(cfg.empresa || 'MONITOR DAS RBs') + '</div>') +
    '<h1>' + (so ? 'Relatório Técnico · ' + h_(unid) : 'Relatório Técnico da Rede') + '</h1><div class="per">Estabilidade e qualidade da conexão · ' + h_(cfg.empresa || 'Rede corporativa') + ' · ' + titulo + '</div>' +
    '<table class="meta"><tr><td class="l">Documento nº</td><td><b>' + doc + '</b></td></tr><tr><td class="l">Período analisado</td><td>' + dh_(ini, 'dd/MM/yyyy') + ' a ' + dh_(Math.min(fim, agora) - 1, 'dd/MM/yyyy') + '</td></tr>' +
    '<tr><td class="l">Unidades monitoradas</td><td>' + rel.length + ' roteadores MikroTik (' + com.length + ' com dados no período)</td></tr><tr><td class="l">Meta de disponibilidade</td><td>' + num_(cfg.meta, 2) + '% por unidade</td></tr>' +
    '<tr><td class="l">Emitido em</td><td>' + dh_(agora, 'dd/MM/yyyy HH:mm') + '</td></tr><tr><td class="l">Emitido por</td><td>' + h_(quem || 'Envio automático do sistema') + '</td></tr></table></div>' +
    // ---------- 1 resumo ----------
    sec(1, 'Resumo técnico') +
    (com.length ? '<table class="ks"><tr>' + kpi(num_(media, 2) + '%', 'disponibilidade média', media >= cfg.meta ? C.verde : C.vermelho) + kpi(naMeta + ' de ' + com.length, 'unidades dentro da meta', naMeta === com.length ? C.verde : C.ambar) + kpi(quedas, 'quedas no mês', quedas ? C.ambar : C.verde) + kpi(latMed == null ? '–' : latMed + ' ms', 'ping médio', cor3(latMed, 60, 150)) + kpi(pdMed == null ? '–' : num_(pdMed, 1) + '%', 'perda média de pacotes', cor3(pdMed, 0.5, 2)) + '</tr></table>' +
      (ia ? '<div class="ia"><b>Análise técnica.</b> ' + h_(ia).replace(/\n+/g, ' ') + '</div>' : '<p style="margin-top:10pt">' + (naMeta === com.length ? 'Todas as unidades cumpriram a meta de disponibilidade.' : (com.length - naMeta) + ' unidade(s) ficaram abaixo da meta.') + ' Tempo total fora do ar, somando as unidades: ' + dur_(fora) + '.</p>')
      : '<p>Sem dados no período.</p>') +
    // ---------- 2 estabilidade ----------
    sec(2, 'Estabilidade por unidade') +
    tab(['Unidade', 'Situação', 'Disponibilidade', '', 'Quedas', 'Tempo fora', 'Maior queda', 'Túneis', 'Trocas de link', 'Reinícios'], rel.map(r => { if (r.sem) return [h_(r.nome), 'sem dados', '', '', '', '', '', '', '', '']; const nt = nota(r), st = sit(nt);
      return ['<b>' + h_(r.nome) + '</b>', '<span style="color:' + st[1] + ';font-weight:bold">' + st[0] + '</span><br><span class="s">nota ' + nt + '</span>', '<span style="color:' + (r.disp >= cfg.meta ? C.verde : C.vermelho) + ';font-weight:bold">' + num_(r.disp, 2) + '%</span>', barra(r.disp >= 90 ? (r.disp - 90) * 10 : 1, r.disp >= cfg.meta ? C.verde : C.vermelho), r.quedas, dur_(r.fora), r.maior ? dur_(r.maior) : '–', r.tuneis, r.trocas, r.reinicios]; }),
      ['16%', '10%', '11%', '15%', '7%', '10%', '10%', '7%', '7%', '7%']) +
    '<p class="s" style="margin-top:4pt">Nota de estabilidade de 0 a 100: começa em 100 e perde pontos por ficar abaixo da meta, quedas, perda de pacotes, ping alto, períodos lentos e reinícios. Estável: 90 ou mais · Atenção: 70 a 89 · Instável: abaixo de 70.</p>' +
    // ---------- links de internet, cada um separado ----------
    '<div class="bl">' + sec('2B', 'Links de internet (cada link separado)') +
    (lk.length ? tab(['Unidade', 'Link', 'Agora', 'Tempo no ar', '', 'Quedas', 'Tempo caído', 'Maior queda', 'Assumiu a internet'], lk.map(x => ['<b>' + h_(x.rb) + '</b>', h_(x.link), x.agora,
      '<span style="color:' + (x.disp >= cfg.meta ? C.verde : C.vermelho) + ';font-weight:bold">' + num_(x.disp, 2) + '%</span>', barra(x.disp >= 90 ? (x.disp - 90) * 10 : 1, x.disp >= cfg.meta ? C.verde : C.vermelho),
      x.quedas, x.fora ? dur_(x.fora) : '–', x.maior ? dur_(x.maior) : '–', x.assumiu ? x.assumiu + ' vez(es)' : '–']), ['15%', '20%', '9%', '10%', '12%', '7%', '10%', '9%', '8%']) +
      '<p class="s" style="margin-top:4pt">Cada link é uma rota padrão da RB (o nome vem do comentário da rota). "Tempo no ar" conta só o tempo em que o próprio link funcionou, mesmo que a unidade tenha continuado no ar pelo outro link.</p>'
      : '<p>Ainda sem dados dos links. Cole o código novo (versão ' + VERSAO_CODIGO_RB + ') nas RBs.</p>') + '</div>' +
    // ---------- 3 qualidade da conexão ----------
    '<div class="bl">' + sec(3, 'Qualidade da conexão') +
    tab(['Unidade', 'Operadora / plano', 'Ping médio', 'Ping (95%)', 'Perda média', 'Perda máx.', 'Velocidade medida', 'Uso médio / pico', 'Períodos lentos'], com.map(r => { const pl = cfg.link[r.id] || {};
      return ['<b>' + h_(r.nome) + '</b>', h_(pl.operadora || '–') + (pl.plano ? '<br><span class="s">' + pl.plano + ' Mb/s</span>' : ''), pinta(r.lat, r.lat + ' ms', 60, 150), pinta(r.lat95, r.lat95 + ' ms', 100, 200), pinta(r.perda, num_(r.perda, 1) + '%', 0.5, 2), r.perdaMax == null ? '–' : num_(r.perdaMax, 0) + '%',
        r.vel ? '<b>' + num_(r.vel / 1e6, 1) + ' Mb/s</b>' + (pl.plano ? '<br><span class="s">' + Math.round(r.vel / 1e4 / pl.plano) + '% do contratado · ' + r.velN + ' testes</span>' : '<br><span class="s">' + r.velN + ' testes</span>') : '–',
        r.media == null ? '–' : num_(r.media / 1e6, 1) + ' / ' + num_(r.pico / 1e6, 1) + ' Mb/s', pinta(r.lentos, String(r.lentos), 0, 3)]; }), ['14%', '13%', '9%', '9%', '9%', '8%', '14%', '13%', '11%']) +
    '<p class="s" style="margin-top:4pt">Ping e perda medidos contra 8.8.8.8 a cada 10 segundos (ao vivo) e a cada 5 minutos (histórico). "Ping (95%)" é o valor que o ping não passou em 95% do tempo. Velocidade medida por download de teste a cada 6 horas.</p></div>' +
    // ---------- 4 saúde ----------
    '<div class="bl">' + sec(4, 'Saúde dos equipamentos') +
    tab(['Unidade', 'Processador médio / máx.', 'Memória média', 'Temperatura média / máx.'], com.map(r => ['<b>' + h_(r.nome) + '</b>', r.cpu == null ? '–' : num_(r.cpu, 0) + '% / ' + pinta(r.cpuMax, r.cpuMax + '%', 60, 90), r.mem == null ? '–' : num_(r.mem, 0) + '%', r.temp == null ? '–' : num_(r.temp, 0) + ' °C / ' + pinta(r.tempMax, r.tempMax + ' °C', 55, 70)]), ['28%', '24%', '20%', '28%']) + '</div>' +
    // ---------- 5 recomendações ----------
    sec(5, 'Recomendações técnicas') +
    (rec.length ? '<table class="rec" style="width:100%;border-collapse:collapse">' + rec.slice(0, 20).map((x, k) => '<tr><td style="width:22pt;color:' + [C.vermelho, C.vermelho, C.ambar, C.azul][x[0]] + ';font-weight:bold">' + (k + 1) + '.</td><td>' + x[1] + '</td><td style="width:60pt" class="s">' + ['', 'prioridade alta', 'prioridade média', 'acompanhar'][x[0]] + '</td></tr>').join('') + '</table>' : '<p>Nenhuma ação necessária: a rede ficou estável no período.</p>') +
    // ---------- 6 ocorrências ----------
    '<div class="quebra"></div>' + sec(6, 'Ocorrências técnicas do mês') +
    (ev.length ? tab(['Data e hora', 'Unidade', 'Ocorrência', 'Detalhe', 'Duração'], ev.slice(0, 250).map(l => [dh_(l[0], 'dd/MM HH:mm'), h_(nomes[l[1]]), (T[l[2]] || l[2]) + (l[3] && /tunel|equip|conflito/.test(l[2]) ? ' ' + h_(l[3]) : ''), h_(l[4]), /link|conflito|reinicio/.test(l[2]) ? '–' : l[5] === '' ? '<span style="color:' + C.vermelho + ';font-weight:bold">em aberto</span>' : dur_(l[5])]), ['13%', '15%', '20%', '40%', '12%']) +
      (ev.length > 250 ? '<p class="s">Mostrando 250 de ' + ev.length + '. O registro completo está no sistema.</p>' : '') : '<p>Nenhuma ocorrência técnica no período.</p>') +
    // ---------- 7 chamados ----------
    sec(7, 'Chamados abertos na operadora') +
    (ch.length ? tab(['Aberto em', 'Unidade', 'Operadora', 'Protocolo', 'Situação', 'Anotações'], ch.map(c => [dh_(c.aberto), h_(c.rb), h_(c.operadora), h_(c.protocolo), c.situacao + (c.resolvido ? '<br><span class="s">em ' + dh_(c.resolvido) + '</span>' : ''), h_(c.obs)])) : '<p>Nenhum chamado registrado no período.</p>') +
    // ---------- 8 metodologia ----------
    sec(8, 'Metodologia') +
    '<p>Cada roteador envia sinal de vida a cada 10 segundos e um relatório completo a cada 5 minutos ao sistema de monitoramento, por HTTPS. A unidade é considerada <b>fora do ar</b> quando fica mais de ' + MINUTOS_SEM_SINAL + ' minutos sem sinal. Disponibilidade é o tempo no ar dividido pelo tempo monitorado no mês. Um período de <b>internet lenta</b> é registrado quando, em 5 minutos, 70% das medições têm ping acima de ' + (Number(cfg.limites.lat) || 150) + ' ms ou ficam sem resposta.</p>' +
    '<table class="ass"><tr><td><div class="ln">Responsável técnico</div></td><td><div class="ln">Data</div></td></tr></table>' +
    '<p class="s" style="margin-top:18pt">Documento ' + doc + ' · gerado pelo Monitor das RBs a partir das medições do sistema.</p>' +
    '</body></html>';
  return { html: html, nome: (so ? 'Relatorio ' + unid.replace(/[^\w .-]/g, '') + ' ' : 'Relatorio tecnico da rede ') + mes + '.pdf', titulo: titulo, doc: doc, unid: unid };
}

function arquivoPdf_(r) { return Utilities.newBlob(r.html, 'text/html', 'r.html').getAs('application/pdf').setName(r.nome); }
function pdf_(p, eu) { const r = montarPdf_(p.mes, eu && eu.nome ? eu.nome + ' (' + eu.login + ')' : '', p.id || ''); return { nome: r.nome, b64: Utilities.base64Encode(arquivoPdf_(r).getBytes()) }; }
function enviarRelatorio_(p, eu) {
  const cfg = config_(), para = cfg.emailsRelatorio || cfg.emails || prop_('EMAIL'), quem = eu && eu.nome ? eu.nome + ' (' + eu.login + ')' : '', r = montarPdf_(p.mes, quem, p.id || '');
  if (!para) throw new Error('Coloque um e-mail em Configurações.');
  const anexos = [arquivoPdf_(r)];
  if (!p.id) { const ids = listar_(planilha_().getSheetByName('RBs')).map(x => x.id); if (ids.length > 1) ids.slice(0, 20).forEach(i => { try { anexos.push(arquivoPdf_(montarPdf_(p.mes, quem, i))); } catch (x) { console.error('PDF ' + i + ': ' + x.message); } }); }
  MailApp.sendEmail(para, 'Relatório técnico ' + (p.id ? 'da ' + r.unid : 'da rede') + ': ' + r.titulo + ' (' + r.doc + ')', 'Segue em anexo o relatório técnico ' + (p.id ? 'da unidade ' + r.unid : 'da rede') + ' de ' + r.titulo + ': estabilidade, links de internet, qualidade da conexão, saúde dos equipamentos e recomendações.' + (anexos.length > 1 ? '\n\nO primeiro PDF é o geral; os outros são o relatório individual de cada RB.' : '') + '\n\nDocumento ' + r.doc, { attachments: anexos });
  return { para: para };
}
/** Todo dia 1º manda o relatório do mês que terminou */
function relatorioMensal() {
  if (!config_().relatorioAtivo) return;
  const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - 1);
  const mes = d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2);
  if (prop_('RELATORIO_ENVIADO') === mes) return; // só uma vez por mês
  enviarRelatorio_({ mes: mes }); gravar_('RELATORIO_ENVIADO', mes);
}

function limparAntigos() {
  atualizarVersoes_();
  comTrava_(() => {
    const ss = planilha_(), corte = Date.now() - DIAS_HISTORICO * 1440 * MIN;
    const lg = ss.getSheetByName('Log');
    if (lg && lg.getLastRow() > 2) { const n = lg.getLastRow() - 1, t = lg.getRange(2, 1, Math.min(n, 60000), 1).getValues(), c2 = Date.now() - DIAS_REGISTRO * 1440 * MIN;
      let k = 0; while (k < t.length && t[k][0] < c2) k++; if (n - k > 150000) k = n - 150000; if (k) lg.deleteRows(2, k); }
    ss.getSheets().forEach(a => {
      const n = a.getLastRow() - 1;
      if (a.getName().indexOf('C_') === 0 && n > 0) { // tira cliente desconectado há mais de 30 dias
        const l = a.getRange(2, 1, n, 7).getValues();
        for (let i = n - 1; i >= 0; i--) if (l[i][4] !== 'online' && Number(l[i][6]) < Date.now() - 30 * 1440 * MIN) a.deleteRow(i + 2);
        return;
      }
      if (a.getName().indexOf('A_') === 0 && n > 0) { // tira aparelho sem apelido que sumiu há 60 dias
        const l = a.getRange(2, 1, n, 7).getValues();
        for (let i = n - 1; i >= 0; i--) if (!l[i][6] && l[i][5] < Date.now() - 60 * 1440 * MIN) a.deleteRow(i + 2);
        return;
      }
      if (a.getName().indexOf('H_') !== 0 || n < 2) return;
      const t = a.getRange(2, 1, n, 1).getValues();
      let k = 0; while (k < n - 1 && t[k][0] < corte) k++;
      if (k) a.deleteRows(2, k);
    });
  });
}

/* ===================== TESTE DE VELOCIDADE ===================== */
/** "00:00:04.123", "4s123ms" ou "4" -> segundos */
function durS_(t) {
  t = String(t || '').trim(); let m;
  if ((m = /^(\d+):(\d+):(\d+(?:\.\d+)?)$/.exec(t))) return m[1] * 3600 + m[2] * 60 + Number(m[3]);
  if (/^\d+(\.\d+)?$/.test(t)) return Number(t);
  let s = 0; t.replace(/(\d+(?:\.\d+)?)(ms|us|[hms])/g, (_, n, u) => { s += n * ({ h: 3600, m: 60, s: 1, ms: .001, us: 1e-6 })[u]; return ''; });
  return s;
}
function registrarVelocidade_(ss, id, d, agora, avisos) {
  const abaRB = ss.getSheetByName('RBs'), rb = listar_(abaRB).find(x => x.id === id); if (!rb) return;
  const seg = durS_(d.dur), kb = Number(d.kb) || 0;
  if (!(seg > 0.3) || kb < 1000) return; // teste falhou ou foi curto demais para medir
  const bps = Math.round(kb * 1024 * 8 / seg), cfg = config_(), L = cfg.link[id], titulo = rb.apelido || rb.nome, est = rb.est;
  aba_(ss, 'Velocidade', ['quando', 'id', 'download bps', 'segundos']).appendRow([agora, id, bps, Math.round(seg * 100) / 100]);
  const pct = L && L.plano ? Math.round(bps / (L.plano * 1e4)) : null;
  est.vel = { t: agora, bps: bps, pct: pct, baixos: pct != null && pct < 50 ? (est.vel && est.vel.baixos || 0) + 1 : 0 };
  if (est.vel.baixos === 2) {
    const txt = 'Entregou ' + num_(bps / 1e6, 1) + ' Mb/s, ' + pct + '% dos ' + L.plano + ' Mb/s contratados, em 2 testes seguidos';
    novoEvento_(ss.getSheetByName('Eventos'), agora, id, 'velocidade', '', txt, 1);
    avisos.push([titulo + ': internet abaixo do contratado', txt + '. Vale abrir chamado na operadora.', 'meio']);
  }
  abaRB.getRange(rb.linha, 7).setValue(JSON.stringify(est));
}
function velocidades_(p) {
  const a = planilha_().getSheetByName('Velocidade'), n = a ? a.getLastRow() - 1 : 0;
  return n < 1 ? [] : a.getRange(Math.max(2, n - 1998), 1, Math.min(n, 2000), 3).getValues().filter(l => l[1] === p.id).slice(-28).map(l => [l[0], l[2]]);
}

/* ===================== GER·CONTROL ===================== */
/** Abre uma ordem no GER·CONTROL (no máximo uma por assunto e unidade a cada 6 horas) */
/** Chamado no GER·CONTROL: só quando a RB cai (queda de link). Os outros problemas vão só pelo Telegram. */
function abrirGer_(unidade, assunto, texto, prioridade) {
  const cfg = config_(); if (!cfg.gerUrl) return false;
  const c = CacheService.getScriptCache(), k = 'ger_' + hs_(unidade + assunto);
  if (c.get(k)) return false;
  try {
    const r = UrlFetchApp.fetch(cfg.gerUrl, { method: 'post', contentType: 'application/json', muteHttpExceptions: true, followRedirects: true,
      payload: JSON.stringify({ origem: 'monitor-rb', chave: cfg.gerChave, unidade: unidade, categoria: 'Rede / TI', prioridade: prioridade || 'Alta', titulo: assunto + ' - ' + unidade, descricao: texto, quando: dh_(Date.now(), 'dd/MM/yyyy HH:mm') }) });
    c.put(k, '1', 21600);
    return r.getResponseCode() < 400;
  } catch (x) { console.error('GER·CONTROL: ' + x); return false; }
}
function testarGer_() {
  if (!config_().gerUrl) throw new Error('Coloque primeiro o link do GER·CONTROL.');
  CacheService.getScriptCache().remove('ger_' + hs_('Teste' + 'Teste do Monitor das RBs'));
  return { ok: abrirGer_('Teste', 'Teste do Monitor das RBs', 'Ordem de teste aberta pelo Monitor das RBs. Pode encerrar.', 'Baixa') };
}

/* ===================== ROBÔ DE COMANDOS (as RBs leem direto do Telegram) ===================== */
/** Quem pode mandar ordens. Se ninguém foi escolhido, vale quem já recebe os avisos (só conversa direta, nunca grupo). */
function chatsCmd_(cfg) {
  if ((cfg.cmdChats || []).length) return cfg.cmdChats;
  return (cfg.tgChats || []).filter(x => Number(x.id) > 0).slice(0, 8).map(x => ({ id: String(x.id), nome: String(x.nome) }));
}
function chaveRB_(nome) { return String(nome || '').toLowerCase().replace(/[^a-z0-9]/g, ''); } // igual à RB, que só troca A-Z
function tgCmd_(metodo, token) {
  let r; try { r = JSON.parse(UrlFetchApp.fetch('https://api.telegram.org/bot' + token + '/' + metodo, { muteHttpExceptions: true }).getContentText()); } catch (x) { throw new Error('Não consegui falar com o Telegram.'); }
  if (!r.ok) throw new Error('O Telegram recusou: ' + (r.description || 'erro'));
  return r.result;
}
function salvarCmdBot_(p) {
  const t = String(p.token || '').trim(), P = PropertiesService.getScriptProperties();
  if (!t) { P.deleteProperty('TGCMD'); P.deleteProperty('TGCMD_NOME'); return { robo: '' }; }
  if (!/^\d+:[A-Za-z0-9_-]{30,}$/.test(t)) throw new Error('Esse código não parece o do robô.');
  if (t === prop_('TELEGRAM')) throw new Error('Use um robô diferente do robô dos avisos.');
  const me = tgCmd_('getMe', t);
  try { tgCmd_('deleteWebhook', t); } catch (x) {}
  gravar_('TGCMD', t); gravar_('TGCMD_NOME', me.username);
  return { robo: me.username };
}
function conversasCmd_() {
  const t = prop_('TGCMD'); if (!t) throw new Error('Cole primeiro o código do robô de comandos.');
  const m = {};
  tgCmd_('getUpdates', t).forEach(u => { const c = (u.message || {}).chat; if (c && c.type === 'private') m[c.id] = { id: String(c.id), nome: [c.first_name, c.last_name].filter(Boolean).join(' ') || String(c.id) }; });
  return Object.keys(m).map(k => m[k]);
}

/* ===================== SAÚDE DA RB ===================== */
/** Tamanho de um pool: "10.0.0.10-10.0.0.254;10.0.1.0/24" */
function tamPool_(f) {
  const n = ip => ip.split('.').reduce((s, k) => s * 256 + Number(k), 0);
  return String(f).split(/[;,]/).reduce((s, p) => {
    p = p.trim(); let m;
    if ((m = /^([\d.]+)-([\d.]+)$/.exec(p))) return s + Math.max(0, n(m[2]) - n(m[1]) + 1);
    if ((m = /^[\d.]+\/(\d+)$/.exec(p))) return s + Math.max(1, Math.pow(2, 32 - m[1]) - 2);
    if (/^[\d.]+$/.test(p)) return s + 1;
    return s;
  }, 0);
}
/** Avisa uma vez quando entra no problema e uma vez quando sai */
function alternar_(abaEv, id, titulo, est, chave, ruim, agora, tipo, alvo, txtRuim, txtBom, avisos) {
  const antes = !!est.al[chave];
  if (ruim && !antes) { est.al[chave] = agora; novoEvento_(abaEv, agora, id, tipo, alvo, txtRuim, ''); avisos.push([titulo + ': ' + txtRuim, txtRuim + '.', 'mau']); }
  if (!ruim && antes) { delete est.al[chave]; fecharEvento_(abaEv, id, tipo, alvo, agora, ''); avisos.push([titulo + ': ' + txtBom, txtBom + '.', 'bom']); }
}
function registrarSaude_(abaEv, id, titulo, est, ant, d, agora, avisos, intervalo) {
  if (!d.pool.length && !d.err.length && !d.sfp.length && !d.viz.length && d.volt === undefined) return; // RB com código antigo
  const a = ant.saude || {}, eAnt = {}; (a.err || []).forEach(e => { eAnt[e.nome] = e; });
  const err = d.err.map(e => { const p = eAnt[e.nome], dt = p && e.rx >= p.rx && e.tx >= p.tx && intervalo < 1800000 ? e.rx - p.rx + e.tx - p.tx : null; return { nome: e.nome, rx: e.rx, tx: e.tx, novos: dt }; });
  const pools = d.pool.map(p => { const t = tamPool_(p.faixas); return { nome: p.nome, tam: t, usado: p.usado, pct: t ? Math.round(p.usado / t * 100) : null }; });
  const num = v => v === undefined || v === '' || isNaN(parseFloat(v)) ? null : parseFloat(v);
  est.saude = { volt: num(d.volt), hs: num(d.hs), vpn: num(d.vpn), err: err, pools: pools, sfp: d.sfp.filter(s => !isNaN(s.rx)), viz: d.viz.slice(0, 60) };
  pools.forEach(p => alternar_(abaEv, id, titulo, est, 'pool_' + p.nome, p.pct != null && (est.al['pool_' + p.nome] ? p.pct >= 85 : p.pct >= 90), agora, 'pool', p.nome,
    'DHCP ' + p.nome + ' quase cheio (' + p.usado + ' de ' + p.tam + ')', 'DHCP ' + p.nome + ' voltou ao normal', avisos));
  est.saude.sfp.forEach(s => alternar_(abaEv, id, titulo, est, 'sfp_' + s.nome, est.al['sfp_' + s.nome] ? s.rx < -23 : s.rx < -25, agora, 'fibra', s.nome,
    'sinal da fibra fraco em ' + s.nome + ' (' + s.rx + ' dBm)', 'sinal da fibra normal em ' + s.nome, avisos));
  err.forEach(e => alternar_(abaEv, id, titulo, est, 'err_' + e.nome, e.novos != null && (est.al['err_' + e.nome] ? e.novos > 10 : e.novos > 100), agora, 'cabo', e.nome,
    'erros no cabo da ' + e.nome, 'cabo da ' + e.nome + ' sem erros', avisos));
}

/* ===================== PREVER PROBLEMAS ===================== */
/** Aprende o normal de cada hora do dia (ping e CPU) e avisa quando foge muito disso por 15 minutos seguidos */
function preverProblemas_(abaEv, id, titulo, est, agora, avisos) {
  const h = Number(dh_(agora, 'HH')), b = est.base || (est.base = {});
  [['lat', 'Ping', est.lat, ' ms', 15], ['cpu', 'Processador', est.cpu, '%', 20]].forEach(q => {
    const v = q[2]; if (v === '' || v == null || isNaN(v)) return;
    const s = b[q[0]] || (b[q[0]] = Array.from({ length: 24 }, () => [0, 0, 0])), c = s[h], [m, va, n] = c, dp = Math.sqrt(va);
    const fora = n >= 36 && v > m + 4 * Math.max(dp, 1) && v > m * 1.8 && v - m > q[4];
    const k = est.anom[q[0]] || { n: 0, on: false };
    k.n = fora !== k.on ? k.n + 1 : 0;
    if (k.n >= 3) {
      k.on = fora; k.n = 0;
      if (fora) { novoEvento_(abaEv, agora, id, 'anomalia', q[1], q[1] + ' fora do normal: ' + Math.round(v) + q[3] + ' (o normal neste horário é ' + Math.round(m) + q[3] + ')', ''); avisos.push([titulo + ': ' + q[1].toLowerCase() + ' fora do normal', 'Está em ' + Math.round(v) + q[3] + '. O normal neste horário é ' + Math.round(m) + q[3] + '. Pode ser sinal de problema chegando.', 'meio']); }
      else fecharEvento_(abaEv, id, 'anomalia', q[1], agora, '');
    }
    est.anom[q[0]] = k;
    if (!fora) { const al = n < 36 ? 1 / (n + 1) : 0.03, dlt = v - m; c[0] = m + al * dlt; c[1] = (1 - al) * (va + al * dlt * dlt); c[2] = n + 1; }
  });
}

/* ===================== ERROS QUE A PRÓPRIA RB REGISTRA ===================== */
/** Registra cada erro novo do log da RB; avisa na hora os críticos, conflitos e laços de rede */
function registrarErrosLog_(abaEv, id, titulo, est, linhas, agora, avisos) {
  if (!linhas.length) return;
  const antes = est.logEk, visto = {}; (antes || []).forEach(k => { visto[k] = 1; });
  const novos = linhas.filter(l => !visto[l.k] && (visto[l.k] = 1));
  est.logEk = (antes || []).concat(novos.map(l => l.k)).slice(-200);
  if (!antes) return; // primeira leitura: só aprende o que já estava no log
  const graves = [];
  novos.slice(-15).forEach(l => {
    novoEvento_(abaEv, agora, id, 'log', l.top.split(',')[0], l.msg.slice(0, 300), 1);
    if (/critical/.test(l.top) || /conflict|loop detected/i.test(l.msg)) graves.push(l.msg.slice(0, 160));
  });
  if (graves.length) avisos.push([titulo + ': erro registrado na RB', graves.slice(0, 3).join('\n'), 'mau']);
}

/* ===================== REGISTRO COMPLETO: TUDO QUE A RB ANOTA NO LOG ===================== */
const MES3 = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11 };
/** Hora do log da RB: "23:10:05", "dec/14 23:10:05", "dec/14/2026 23:10:05", "12-14 23:10:05" ou "2026-12-14 23:10:05" */
function quandoLog_(t, agora) {
  t = String(t || '').trim(); const hm = /(\d{1,2}):(\d{2}):(\d{2})/.exec(t); if (!hm) return agora;
  const hoje = new Date(agora), tz = Session.getScriptTimeZone();
  const ymd = Utilities.formatDate(hoje, tz, 'yyyy-MM-dd').split('-').map(Number);
  let a = ymd[0], m = ymd[1] - 1, d = ymd[2], so = true, k;
  if ((k = /([a-z]{3})\/(\d{1,2})(?:\/(\d{4}))?/i.exec(t))) { m = MES3[k[1].toLowerCase()]; d = Number(k[2]); if (k[3]) a = Number(k[3]); so = false; }
  else if ((k = /(\d{4})-(\d{2})-(\d{2})/.exec(t))) { a = Number(k[1]); m = Number(k[2]) - 1; d = Number(k[3]); so = false; }
  else if ((k = /^(\d{2})-(\d{2})\s/.exec(t))) { m = Number(k[1]) - 1; d = Number(k[2]); so = false; }
  if (m == null || isNaN(m)) return agora;
  const lh = Utilities.formatDate(hoje, tz, 'HH:mm').split(':').map(Number), desloc = Math.round(((Date.UTC(ymd[0], ymd[1] - 1, ymd[2], lh[0], lh[1]) - agora) / MIN) / 15) * 15; // fuso em minutos
  let q = Date.UTC(a, m, d, Number(hm[1]), Number(hm[2]), Number(hm[3])) - desloc * MIN;
  if (q > agora + 10 * MIN) q -= so ? 1440 * MIN : 0;
  if (q > agora + 10 * MIN) q = Date.UTC(a - 1, m, d, Number(hm[1]), Number(hm[2]), Number(hm[3])) - desloc * MIN; // virada do ano
  return q;
}
/** Em qual grupo cada linha do log entra */
function categoriaLog_(top, msg) {
  const t = String(top).toLowerCase(), m = String(msg).toLowerCase();
  if (/account/.test(t) || /logged (in|out)|login failure|authentication failed|user .* (from|via)/.test(m)) return 'acesso';
  if (/critical|error/.test(t)) return 'falha';
  if (/link (up|down)/.test(m) || /interface/.test(t)) return 'interface';
  if (/dhcp/.test(t)) return 'dhcp';
  if (/ppp|pppoe|l2tp|sstp|ovpn|ipsec|wireguard|pptp|gre|eoip/.test(t)) return 'vpn';
  if (/firewall/.test(t)) return 'firewall';
  if (/warning/.test(t) || /fail|timeout|lost|conflict|loop|denied|unreach|refused/.test(m)) return 'aviso';
  return 'sistema';
}
function registrarTudo_(ss, c, id, d, agora, avisos) {
  const l = d.tudo || []; c.put('lt_' + id, String(agora), 21600); if (!l.length) return;
  const k = 'lgk_' + id; let vistos = []; try { vistos = JSON.parse(c.get(k) || '[]'); } catch (x) {}
  const ja = {}; vistos.forEach(h => { ja[h] = 1; });
  const novos = [];
  l.forEach(x => { const q = quandoLog_(x.t, agora), h = hs_(Math.floor(q / 1000) + x.msg); if (ja[h]) return; ja[h] = 1; vistos.push(h); novos.push([q, id, categoriaLog_(x.top, x.msg), x.top.slice(0, 80), limpo_(x.msg.slice(0, 500))]); });
  c.put(k, JSON.stringify(vistos.slice(-900)), 21600);
  if (!novos.length) return;
  novos.sort((a, b) => a[0] - b[0]);
  const a = aba_(ss, 'Log', CAB_LOG); a.getRange(a.getLastRow() + 1, 1, novos.length, CAB_LOG.length).setValues(novos);
  try { ataqueSenha_(ss, c, id, novos, agora, avisos || []); } catch (x) { console.error('Ataque: ' + x.message); }
}
/** Muitas senhas erradas do mesmo IP em 10 minutos: avisa e a IA pede o sim para bloquear o IP por 7 dias */
function ataqueSenha_(ss, c, id, novos, agora, avisos) {
  const falhas = {};
  novos.forEach(l => { const m = /login failure for user (\S+) from ([0-9.]+)/i.exec(l[4]); if (m) (falhas[m[2]] = falhas[m[2]] || []).push(m[1]); });
  Object.keys(falhas).forEach(ip => {
    const k = 'bf_' + id + '_' + ip, l = (JSON.parse(c.get(k) || '[]')).filter(t => agora - t < 10 * MIN).concat(falhas[ip].map(() => agora));
    c.put(k, JSON.stringify(l.slice(-50)), 1800);
    if (l.length < 5 || c.get('bfa_' + id + ip)) return;
    c.put('bfa_' + id + ip, '1', 6 * 3600);
    const nome = nomes_(ss)[id] || id, users = [...new Set(falhas[ip])].slice(0, 4).join(', ');
    let pedido = ''; try { const p = pedirConfirmacao_(id, 'bloquear_ataque', ip, 'Defesa automática'); pedido = ' Para bloquear esse IP por 7 dias responda: sim ' + p.cid + ' (ou confirme no painel, na tela da RB).'; } catch (x) { pedido = ' (Bloqueio automático indisponível: ' + x.message + ')'; }
    novoEvento_(ss.getSheetByName('Eventos'), agora, id, 'ataque', ip, l.length + ' senhas erradas em 10 minutos (usuários: ' + users + ')', 1);
    avisos.push(['🚨 ' + nome + ': tentativa de invasão', l.length + ' senhas erradas em 10 minutos vindas do IP ' + ip + ' (usuários tentados: ' + users + ').' + pedido, 'mau']);
  });
}
/** Consulta do registro: filtra por RB, grupo e texto; mais novo primeiro */
function registro_(p) {
  const ss = planilha_(), a = ss.getSheetByName('Log'); if (!a) return { linhas: [], total: 0, cont: {} };
  const ult = a.getLastRow(); if (ult < 2) return { linhas: [], total: 0, cont: {} };
  const ini = Math.max(2, ult - 29999), nomes = nomes_(ss), desde = Date.now() - Math.min(30, Number(p.dias) || 7) * 1440 * MIN, q = String(p.q || '').toLowerCase().trim();
  const cont = {}, out = [];
  const v = a.getRange(ini, 1, ult - ini + 1, 5).getValues();
  for (let i = v.length - 1; i >= 0; i--) {
    const l = v[i]; if (l[0] < desde) continue; if (p.id && l[1] !== p.id) continue; if (!nomes[l[1]]) continue;
    if (q && (String(l[4]) + ' ' + l[3] + ' ' + nomes[l[1]]).toLowerCase().indexOf(q) < 0) continue;
    cont[l[2]] = (cont[l[2]] || 0) + 1;
    if (p.cat && l[2] !== p.cat) continue;
    if (out.length < 600) out.push({ t: l[0], id: l[1], rb: nomes[l[1]], cat: l[2], top: l[3], msg: String(l[4]) });
  }
  return { linhas: out, total: Object.keys(cont).reduce((s, k) => s + cont[k], 0), cont: cont };
}

/* ===================== COBERTURA: O QUE ESTÁ E O QUE NÃO ESTÁ SENDO MONITORADO ===================== */
function cobertura_(r, e, cfg, vivo, ultBk, agora) {
  const o = [], H = 3600000, vig = (e.vig || []).length, tun = (e.portas || []).filter(p => TUNEL.test(p.tipo) && !p.desligada);
  const semK = (e.kal || []).filter(k => !k.k || /^(none|$)/i.test(k.k)).map(k => k.nome);
  o.push(['Código da RB', (e.cv || 0) >= VERSAO_CODIGO_RB, (e.cv ? 'versão ' + e.cv + ' de ' : 'antigo, versão nova é ') + VERSAO_CODIGO_RB, 'Copie o código de Adicionar RB e cole nesta RB.']);
  o.push(['Dados ao vivo (10 s)', vivo, vivo ? 'chegando' : 'parado', 'O monitor-vivo não está mandando. Cole o código de novo.']);
  o.push(['Aparelhos da rede', !!e.apT && agora - e.apT < 0.5 * H, e.apT ? (e.apN || 0) + ' na rede' : 'sem dados', 'A lista de aparelhos não chegou. Cole o código de novo.']);
  o.push(['Saúde da RB', !!e.saude, e.saude ? 'chegando' : 'sem dados', 'Precisa do código novo.']);
  { const lt = Number(CacheService.getScriptCache().get('lt_' + r.id) || 0); o.push(['Registro completo do log', !!lt && agora - lt < 0.25 * H, lt ? 'chegando a cada minuto' : 'sem dados', 'Precisa do código novo (versão ' + VERSAO_CODIGO_RB + ').']); }
  if (cfg.velAtivo !== false) o.push(['Teste de velocidade', !!e.vel && agora - e.vel.t < 8 * H, e.vel ? 'último ' + dh_(e.vel.t) : 'nenhum teste', e.temVel ? 'Rode na RB: /system script run monitor-velocidade' : 'Precisa do código novo.']);
  o.push(['Backup diário', !!ultBk && agora - ultBk < 30 * H, ultBk ? 'último ' + dh_(ultBk) : 'nenhum backup', e.temBk ? 'A RB não consegue mandar e-mail: salve o Gmail das RBs em Configurações e cole o código de novo.' : 'Precisa do código novo.']);
  if (prop_('TGCMD') && chatsCmd_(cfg).length) o.push(['Comandos pelo Telegram', !!e.temCmd, e.temCmd ? 'ligado' : 'desligado', 'Cole o código de novo nesta RB.']);
  o.push(['Equipamentos vigiados', vig > 0, vig ? vig + ' vigiados' : 'nenhum', 'Abra Ver aparelhos e marque DVR, alarme, PABX e antenas.']);
  if (tun.length) o.push(['Queda de túnel detectada', !semK.length, semK.length ? 'sem keepalive: ' + semK.join(', ') : 'keepalive ligado', 'Sem keepalive o túnel parece ligado mesmo caído. Rode na RB: /interface gre set [find] keepalive=10s,10']);
  if (!(cfg.link[r.id] || {}).plano) o.push(['Velocidade contratada', false, 'não informada', 'Coloque nos Ajustes para comparar o que a operadora entrega.']);
  return o.map(x => ({ nome: x[0], ok: x[1], txt: x[2], fazer: x[3] }));
}

/* ===================== ACESSOS NA RB ===================== */
function registrarLog_(abaEv, id, titulo, est, linhas, agora, avisos, cfg) {
  if (!linhas.length) return;
  const antes = est.logk, visto = {}; (antes || []).forEach(k => { visto[k] = 1; });
  const novos = linhas.filter(l => !visto[l.k] && (visto[l.k] = 1));
  est.logk = (antes || []).concat(novos.map(l => l.k)).slice(-300);
  if (!antes) return; // primeira leitura: só aprende o que já estava no log
  const falhas = {}; let nf = 0;
  novos.forEach(l => {
    const m = /user (\S+) logged in(?: from (\S+))?(?: via (\S+))?/.exec(l.msg), f = /login failure for user (\S+)(?: from (\S+))?/.exec(l.msg);
    if (m) {
      const txt = 'Entrou' + (m[2] ? ' de ' + m[2] : '') + (m[3] ? ' pelo ' + m[3] : '');
      novoEvento_(abaEv, agora, id, 'acesso', m[1], txt, 1);
      est.ultAcesso = { u: m[1], de: m[2] || '', via: m[3] || '', t: agora };
      if (cfg.avisarLogin) avisos.push([titulo + ': ' + m[1] + ' entrou na RB', txt + '.', 'meio']);
    } else if (f) { nf++; const o = (f[2] || '?') + ' tentando ' + f[1]; falhas[o] = (falhas[o] || 0) + 1; }
  });
  if (!nf) return;
  const lista = Object.keys(falhas).sort((a, b) => falhas[b] - falhas[a]).slice(0, 4).map(k => k + ' (' + falhas[k] + 'x)').join(', ');
  novoEvento_(abaEv, agora, id, 'senha', '', nf + ' tentativas com senha errada: ' + lista, 1);
  if (nf >= 5) avisos.push([titulo + ': ' + nf + ' senhas erradas', 'Alguém está tentando entrar na RB. ' + lista + '.', 'mau']);
}

/* ===================== BACKUPS (e-mail da RB > Google Drive) ===================== */
function pasta_() {
  let id = prop_('PASTA');
  try { if (id) return DriveApp.getFolderById(id); } catch (x) {}
  const p = DriveApp.createFolder('Monitor das RBs - backups'); gravar_('PASTA', p.getId()); return p;
}

/** Roda a cada 15 minutos: pega os e-mails de backup das RBs, guarda no Drive e compara com o anterior */
function importarBackups() {
  const th = GmailApp.search('subject:"[RB-BACKUP]" has:attachment -label:rb-backup-ok newer_than:10d', 0, 30);
  if (!th.length) return;
  const rot = GmailApp.getUserLabelByName('rb-backup-ok') || GmailApp.createLabel('rb-backup-ok'), avisos = [];
  comTrava_(() => {
    const ss = planilha_(), rbs = listar_(ss.getSheetByName('RBs')), aba = aba_(ss, 'Backups', CAB_BK), abaEv = ss.getSheetByName('Eventos');
    const msgs = [];
    th.forEach(t => t.getMessages().forEach(m => msgs.push(m)));
    msgs.sort((a, b) => a.getDate() - b.getDate()).forEach(m => {
      const x = /\[RB-BACKUP\]\s+(.+?)\s+\|/.exec(m.getSubject()); if (!x) return;
      const id = 'rb_' + x[1].replace(/[^A-Za-z0-9-]/g, ''), rb = rbs.find(k => k.id === id); if (!rb) return;
      let rsc = null, bk = null;
      m.getAttachments().forEach(a => { if (/\.rsc$/i.test(a.getName())) rsc = a; else if (/\.backup$/i.test(a.getName())) bk = a; });
      if (!rsc && !bk) return;
      const t = m.getDate().getTime(), nome = (rb.apelido || rb.nome).replace(/[^\w .-]/g, '') + ' ' + dh_(t, 'yyyy-MM-dd HHmm'), pasta = pasta_();
      const f1 = rsc ? pasta.createFile(rsc.copyBlob().setName(nome + '.rsc')) : null, f2 = bk ? pasta.createFile(bk.copyBlob().setName(nome + '.backup')) : null;
      let dif = '';
      if (rsc) {
        const ant = ultimoRsc_(aba, id);
        if (ant != null) dif = diferenca_(ant, rsc.getDataAsString());
        if (dif) {
          const mais = (dif.match(/^\+ /gm) || []).length, menos = (dif.match(/^- /gm) || []).length;
          novoEvento_(abaEv, t, id, 'config', '', mais + ' linhas novas e ' + menos + ' apagadas (veja em Backups)', 1);
          avisos.push([(rb.apelido || rb.nome) + ': a configuração mudou', mais + ' linhas novas e ' + menos + ' apagadas desde o backup anterior.', 'meio']);
        }
      }
      aba.appendRow([t, id, f1 ? f1.getId() : '', f2 ? f2.getId() : '', limpo_(dif.slice(0, 40000)), (rsc ? rsc.getSize() : 0) + (bk ? bk.getSize() : 0)]);
    });
  });
  th.forEach(t => { t.addLabel(rot); t.moveToArchive(); });
  avisar_(avisos);
}

function ultimoRsc_(aba, id) {
  const n = aba.getLastRow() - 1; if (n < 1) return null;
  const v = aba.getRange(2, 1, n, 3).getValues();
  for (let i = v.length - 1; i >= 0; i--) if (v[i][1] === id && v[i][2]) { try { return DriveApp.getFileById(v[i][2]).getBlob().getDataAsString(); } catch (x) { return null; } }
  return null;
}

/** Compara dois exports: junta as linhas quebradas e põe o nome da seção na frente de cada comando */
function linhasExport_(t) {
  let sec = ''; const o = [];
  String(t).replace(/\\\r?\n\s*/g, '').split(/\r?\n/).forEach(l => {
    l = l.trim(); if (!l || l[0] === '#') return;
    if (/^\/[a-z0-9 \/-]+$/i.test(l)) { sec = l; return; }
    o.push(sec + ' ' + l);
  });
  return o;
}
function diferenca_(a, b) {
  const A = linhasExport_(a), B = linhasExport_(b), sa = {}, sb = {};
  A.forEach(l => { sa[l] = 1; }); B.forEach(l => { sb[l] = 1; });
  return A.filter(l => !sb[l]).map(l => '- ' + l).concat(B.filter(l => !sa[l]).map(l => '+ ' + l)).slice(0, 400).join('\n');
}

/** Gmail que as RBs usam para mandar o backup. A senha nunca volta para a tela: só entra no código da RB, que só o admin vê. */
function smtp_() { try { return JSON.parse(prop_('SMTP') || '{}'); } catch (x) { return {}; } }
function salvarSmtp_(p) {
  const e = String(p.email || '').trim(), s = String(p.senha || '').replace(/\s/g, '');
  if (!e && !s) { PropertiesService.getScriptProperties().deleteProperty('SMTP'); return true; }
  umEmail_(e);
  if (/["\\$]/.test(e)) throw new Error('Esse e-mail não serve.');
  const ant = smtp_(), senha = s || (ant.e === e ? ant.s : '');
  if (!senha) throw new Error('Cole a senha de app.');
  if (senha.length < 8 || senha.length > 64) throw new Error('A senha de app tem 16 letras. Confira.');
  gravar_('SMTP', JSON.stringify({ e: e, s: senha }));
  return true;
}

function backups_(p) {
  const a = planilha_().getSheetByName('Backups'), n = a ? a.getLastRow() - 1 : 0;
  return n < 1 ? [] : a.getRange(2, 1, n, 6).getValues().filter(l => l[1] === p.id).reverse().slice(0, 15)
    .map(l => ({ t: l[0], rsc: String(l[2]), bk: String(l[3]), dif: String(l[4]), tam: l[5] }));
}
function baixarBackup_(p) {
  const a = planilha_().getSheetByName('Backups'), n = a ? a.getLastRow() - 1 : 0, f = String(p.f || '');
  if (!f || n < 1 || !a.getRange(2, 3, n, 2).getValues().some(l => l[0] === f || l[1] === f)) throw new Error('Backup não encontrado.');
  const b = DriveApp.getFileById(f).getBlob();
  return { nome: DriveApp.getFileById(f).getName(), b64: Utilities.base64Encode(b.getBytes()) };
}

/* ===================== BUSCA EM TODAS AS RBs ===================== */
function norm_(t) { return String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase(); }
function buscar_(p) {
  const q = norm_(p.q).trim(), qc = q.replace(/[:\-.\s]/g, '');
  if (q.length < 2) throw new Error('Escreva pelo menos 2 letras.');
  const ss = planilha_(), o = [];
  listar_(ss.getSheetByName('RBs')).forEach(r => {
    const a = ss.getSheetByName('A_' + r.id), n = a ? a.getLastRow() - 1 : 0; if (n < 1) return;
    a.getRange(2, 1, n, 7).getValues().forEach(l => {
      const t = norm_(l.slice(0, 4).join(' ') + ' ' + l[6]);
      if (t.indexOf(q) >= 0 || (qc.length >= 4 && t.replace(/[:\-]/g, '').indexOf(qc) >= 0))
        o.push({ id: r.id, rb: r.apelido || r.nome, mac: String(l[0]), ip: String(l[1]), nome: String(l[6] || l[2]), rede: String(l[3]), visto: l[5] });
    });
  });
  listar_(ss.getSheetByName('RBs')).forEach(r => {
    const a = ss.getSheetByName('C_' + r.id), n = a ? a.getLastRow() - 1 : 0; if (n < 1) return;
    a.getRange(2, 1, n, 7).getValues().forEach(l => {
      const t = norm_(l.slice(0, 4).join(' '));
      if (t.indexOf(q) >= 0 || (qc.length >= 4 && t.replace(/[:\-]/g, '').indexOf(qc) >= 0))
        o.push({ id: r.id, rb: r.apelido || r.nome, mac: String(l[3]), ip: String(l[2]), nome: String(l[0]), rede: 'cliente ' + l[1] + (l[4] === 'online' ? ' (online)' : ' (OFFLINE)'), visto: Number(l[6]) || 0 });
    });
  });
  return o.sort((a, b) => b.visto - a.visto).slice(0, 60);
}

/* ===================== VERSÃO DO ROUTEROS ===================== */
function atualizarVersoes_() {
  const v = {};
  [['6', 'NEWEST6.stable'], ['7', 'NEWESTa7.stable']].forEach(x => {
    try { const m = /^(\d+\.\d+(?:\.\d+)?)/.exec(UrlFetchApp.fetch('https://upgrade.mikrotik.com/routeros/' + x[1], { muteHttpExceptions: true }).getContentText().trim()); if (m) v[x[0]] = m[1]; } catch (e) {}
  });
  if (Object.keys(v).length) { gravar_('VERSOES', JSON.stringify(v)); CacheService.getScriptCache().remove('ver'); }
}
function versoes_() {
  const c = CacheService.getScriptCache(); let t = c.get('ver');
  if (t == null) { t = prop_('VERSOES') || '{}'; c.put('ver', t, 21600); }
  try { return JSON.parse(t); } catch (x) { return {}; }
}
function versaoNova_(atual, v) {
  const m = /^(\d+)\.(\d+)(?:\.(\d+))?/.exec(String(atual || '')); if (!m || !v[m[1]]) return '';
  const a = [m[1], m[2], m[3] || 0].map(Number), b = v[m[1]].split('.').map(Number).concat(0, 0);
  for (let i = 0; i < 3; i++) if (b[i] !== a[i]) return b[i] > a[i] ? v[m[1]] : '';
  return '';
}

/* ===================== RESUMO DO DIA E COMANDOS DO TELEGRAM ===================== */
function hojeTop_(h, agora) {
  if (!h || h.d !== dh_(agora, 'yyyy-MM-dd')) return [];
  return Object.keys(h.m).map(ip => [ip, h.m[ip][1], h.m[ip][0]]).sort((a, b) => b[2] - a[2]).slice(0, 8);
}
function velT_(v) { return v === '' || v == null ? '–' : v >= 1e6 ? num_(v / 1e6, 1) + ' Mb/s' : num_(v / 1e3) + ' kb/s'; }

function textoStatus_() {
  const r = resumo_({}, {}), linhas = r.rbs.map(x => {
    if (!x.online) return '🔴 ' + x.nome + ': fora há ' + dur_((r.agora - x.ultimo) / MIN);
    const p = x.portas.filter(k => k.tunel && !k.ativa && !k.desligada).map(k => 'túnel ' + k.nome).concat(x.vig.filter(v => v.fora).map(v => v.nome + ' parado'));
    return (p.length ? '🟡 ' : '🟢 ') + x.nome + ': ' + velT_(x.down) + ', ping ' + (x.lat === '' ? '–' : x.lat + ' ms') + (p.length ? '\n    ' + p.join(', ') : '');
  });
  return linhas.join('\n') || 'Nenhuma RB cadastrada.';
}

function comandoTelegram_(u) {
  const m = u && u.message; if (!m || !m.text || !m.chat) return;
  const c = CacheService.getScriptCache(); if (c.get('tgu_' + u.update_id)) return; c.put('tgu_' + u.update_id, '1', 21600);
  const env = t => chamarTelegram_('sendMessage', { chat_id: m.chat.id, text: t.slice(0, 4000) });
  if (!config_().tgChats.some(x => String(x.id) === String(m.chat.id))) return env('Este chat ainda não está liberado. O administrador libera em Configurações > Avisos no Telegram.');
  const p = m.text.trim().split(/\s+/), cmd = p[0].replace(/@.*/, '').toLowerCase(), arg = p.slice(1).join(' ');
  const sim = /^(sim|não|nao)\s+(\d+)$/i.exec(m.text.trim());
  if (sim) {
    if (Number(m.chat.id) < 0) return env('Confirmação só vale em conversa direta com o robô, não em grupo.');
    const nome = (m.from && (m.from.first_name || m.from.username)) || 'Telegram';
    if (/^n/i.test(sim[1])) { cancelarOrdem_({ cid: sim[2] }); return env('Cancelado. Nada foi feito na RB.'); }
    try { const r = confirmarOrdem_({ cid: sim[2] }, { nome: nome + ' (Telegram)', tg: true }); return env('✅ ' + r.nome + ' na ' + r.rb + ': ' + r.res); } catch (x) { return env(x.message); }
  }
  if (cmd === '/status') return env('Situação agora (' + dh_(Date.now(), 'HH:mm') + ')\n\n' + textoStatus_());
  if (cmd === '/quedas') {
    const l = eventos_({}).slice(0, 10);
    return env(l.length ? l.map(e => dh_(e.t) + ' · ' + e.rb + ' · ' + e.detalhe + (e.min === '' && /queda|tunel|equip/.test(e.tipo) ? ' (ainda fora)' : '')).join('\n') : 'Nenhuma queda registrada.');
  }
  if (cmd === '/cliente') {
    if (!arg) return env('Mande assim: /cliente joao   ou   /cliente 10.9.0.25');
    const l = acharCliente_(arg).slice(0, 10);
    return env(l.length ? l.map(textoCliente_).join('\n\n') : 'Nenhum cliente encontrado com "' + arg + '".');
  }
  if (cmd === '/offline') {
    const l = clientesOffline_(24).slice(0, 30);
    return env(l.length ? 'Clientes que caíram nas últimas 24 horas e ainda não voltaram:\n\n' + l.map(c => '🔴 ' + c.nome + ' · ' + c.rb + ' · desde ' + dh_(c.ultimo)).join('\n') : 'Todos os clientes que estavam conectados voltaram. 👍');
  }
  if (cmd === '/relatorio') {
    const l = listar_(planilha_().getSheetByName('RBs'));
    const passado = /passad|anterior/i.test(arg), mm = /(\d{4})-(\d{2})|(\d{1,2})\/(\d{4})/.exec(arg), q = chaveRB_(arg.replace(/passad\w*|anterior|\d{4}-\d{2}|\d{1,2}\/\d{4}/gi, ''));
    let mes = dh_(Date.now(), 'yyyy-MM'); if (passado) { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - 1); mes = dh_(d.getTime(), 'yyyy-MM'); }
    if (mm) mes = mm[1] ? mm[1] + '-' + mm[2] : mm[4] + '-' + ('0' + mm[3]).slice(-2);
    const rb = q ? l.find(r => chaveRB_(r.apelido || r.nome) === q) || l.find(r => chaveRB_(r.apelido || r.nome).indexOf(q) >= 0 || chaveRB_(r.nome).indexOf(q) >= 0) : null;
    if (q && !rb) return env('Não achei a RB "' + arg + '". As RBs são: ' + l.map(r => chaveRB_(r.apelido || r.nome)).join(', '));
    if (!q && !/geral|todas/i.test(arg)) return env('Mande assim:\n/relatorio ' + (l[0] ? chaveRB_(l[0].apelido || l[0].nome) : 'nome') + '   (mês atual, só dessa RB)\n/relatorio ' + (l[0] ? chaveRB_(l[0].apelido || l[0].nome) : 'nome') + ' passado   (mês passado)\n/relatorio geral   (todas as RBs)\n\nRBs: ' + l.map(r => chaveRB_(r.apelido || r.nome)).join(', '));
    env('Montando o relatório' + (rb ? ' da ' + (rb.apelido || rb.nome) : ' geral') + '... leva uns segundos.');
    const r = montarPdf_(mes, ((m.from && (m.from.first_name || m.from.username)) || 'Telegram') + ' (Telegram)', rb ? rb.id : '');
    const res = UrlFetchApp.fetch('https://api.telegram.org/bot' + prop_('TELEGRAM') + '/sendDocument', { method: 'post', muteHttpExceptions: true, payload: { chat_id: String(m.chat.id), caption: 'Relatório ' + (rb ? 'da ' + r.unid : 'geral') + ', ' + r.titulo + ' (' + r.doc + ')', document: arquivoPdf_(r) } });
    if (res.getResponseCode() >= 300) env('Não consegui mandar o PDF pelo Telegram. Peça pelo painel ou por e-mail.');
    return;
  }
  if (cmd === '/links') return env('Links de internet agora:\n\n' + textoLinks_());
  if (cmd === '/buscar') {
    if (!arg) return env('Mande assim: /buscar impressora   ou   /buscar 10.9.0.25');
    const l = buscar_({ q: arg }).slice(0, 10);
    return env(l.length ? l.map(a => a.rb + ': ' + (a.nome || 'sem nome') + ' · ' + a.ip + ' · ' + a.mac + ' · visto ' + dh_(a.visto)).join('\n') : 'Nada encontrado.');
  }
  if (chaveIA_() && (cmd === '/ia' || cmd.charAt(0) !== '/')) {
    const q = cmd === '/ia' ? arg : m.text.trim();
    if (q) { try { const r = perguntarIA_({ pergunta: q }, { tg: true, nome: (m.from && (m.from.first_name || m.from.username)) || 'Telegram' }); return env('🤖 ' + r.resposta + ((r.confirmar || []).length ? '\n\n' + r.confirmar.map(c => 'Para ' + c.texto + ' responda: sim ' + c.cid + '   (ou: não ' + c.cid + ')').join('\n') : '')); } catch (x) { return env('O assistente não respondeu agora: ' + x.message); } }
  }
  env('Comandos do Monitor das RBs:\n/status  situação de todas as RBs\n/quedas  últimas quedas e avisos\n/buscar texto  procura um aparelho por nome, IP ou MAC\n/cliente nome  mostra se o cliente está online\n/offline  clientes que caíram e não voltaram\n/links  qual link de internet cada RB está usando\n/relatorio nome  PDF só daquela RB (ou: /relatorio geral)' + (chaveIA_() ? '\n\nOu escreva qualquer pergunta, que o assistente de IA responde. Ex.: por que a Cotia 2 está lenta?' : ''));
}

function ligarComandos_() {
  const s = Utilities.getUuid().replace(/-/g, ''); gravar_('TGSEC', s);
  chamarTelegram_('setWebhook', { url: urlApp_() + '?tg=' + s, allowed_updates: ['message'] });
  return true;
}

/** Todo dia às 8h: como foi a noite em todas as RBs */
function resumoDiario() {
  const cfg = config_(), hoje = dh_(Date.now(), 'yyyy-MM-dd');
  if (!cfg.resumoAtivo || prop_('RESUMO_DIA') === hoje) return;
  gravar_('RESUMO_DIA', hoje);
  const desde = Date.now() - 1440 * MIN, ev = eventos_({}).filter(e => e.t >= desde), cont = {};
  ev.forEach(e => { const k = cont[e.rb] || (cont[e.rb] = {}); k[e.tipo] = (k[e.tipo] || 0) + 1; });
  const N = { queda: 'queda', tunel: 'queda de túnel', equip: 'equipamento parado', conflito: 'conflito de IP', senha: 'senha errada', config: 'mudança de configuração', link: 'troca de link', limite: 'limite passado' };
  const fatos = Object.keys(cont).map(rb => rb + ': ' + Object.keys(cont[rb]).filter(t => N[t]).map(t => cont[rb][t] + ' ' + N[t]).join(', ')).filter(l => !/: $/.test(l));
  let txt = '☀️ Resumo da rede, ' + dh_(Date.now(), 'dd/MM') + '\n\nAgora:\n' + textoStatus_() + '\n\nÚltimas 24 horas:\n' + (fatos.join('\n') || 'Nenhum problema. 👍');
  if (chaveIA_()) try { txt += '\n\n🤖 Análise do assistente:\n' + perguntarIA_({ pergunta: 'Faça a análise do dia: o que mais preocupa na rede agora e nas últimas 24 horas, e o que fazer primeiro. No máximo 6 linhas.' }, {}).resposta; } catch (x) {}
  try { if (new Date().getDay() === 1) relatorioSemanal_(cfg); } catch (x) { console.error('Semanal: ' + x.message); }
  if (telegram_(cfg.tgChats, txt)) return;
  const para = cfg.emails || prop_('EMAIL'); if (para) MailApp.sendEmail(para, 'Resumo da rede ' + dh_(Date.now(), 'dd/MM'), txt);
}
/** Segunda-feira: a IA analisa a semana e manda por e-mail e Telegram */
function relatorioSemanal_(cfg) {
  if (cfg.semanalAtivo === false || !chaveIA_()) return;
  const desde = Date.now() - 7 * 1440 * MIN, ev = eventos_({}).filter(e => e.t >= desde), cont = {};
  ev.forEach(e => { const k = cont[e.rb] || (cont[e.rb] = {}); k[e.tipo] = (k[e.tipo] || 0) + 1; });
  const r = perguntarIA_({ pergunta: 'Faça o relatório da SEMANA (últimos 7 dias) para o gestor. Contagem de acontecimentos por RB: ' + JSON.stringify(cont) + '. Diga em tópicos curtos: 1) como foi a semana em uma frase; 2) o que piorou; 3) o que melhorou; 4) as 3 coisas para fazer esta semana, da mais importante para a menos. No máximo 20 linhas.' }, {});
  const txt = '📊 Relatório da semana, ' + dh_(desde, 'dd/MM') + ' a ' + dh_(Date.now(), 'dd/MM') + '\n\n' + r.resposta;
  telegram_(cfg.tgChats, txt);
  const para = cfg.emailsRelatorio || cfg.emails || prop_('EMAIL'); if (para) MailApp.sendEmail(para, 'Relatório da semana da rede (assistente de IA)', txt);
}

/* ===================== CONSULTAS DO PAINEL ===================== */
function leituras_(ss, id, desde, maximo) {
  const a = ss.getSheetByName('H_' + id); if (!a) return [];
  const ult = a.getLastRow(); if (ult < 2) return [];
  const ini = Math.max(2, ult - maximo + 1);
  return a.getRange(ini, 1, ult - ini + 1, 9).getValues().filter(l => l[0] >= desde);
}

function resumo_(p, eu) {
  const versoes = versoes_(), ss = planilha_(), cfg = config_(), c = CacheService.getScriptCache(), agora = Date.now(), passo = 30 * MIN, t0 = agora - 48 * passo;
  const aEv = ss.getSheetByName('Eventos'), nEv = aEv.getLastRow() - 1, d30 = agora - 30 * 1440 * MIN;
  const quedas = nEv > 0 ? aEv.getRange(Math.max(2, nEv - 2998), 1, Math.min(nEv, 3000), 6).getValues().filter(l => l[2] === 'queda') : [];
  const aBk = ss.getSheetByName('Backups'), nBk = aBk ? aBk.getLastRow() - 1 : 0, ultBk = {};
  if (nBk > 0) aBk.getRange(Math.max(2, nBk - 498), 1, Math.min(nBk, 500), 2).getValues().forEach(l => { if (l[0] > (ultBk[l[1]] || 0)) ultBk[l[1]] = l[0]; });
  const rbs = listar_(ss.getSheetByName('RBs')).map(r => {
    const de = Math.max(d30, r.est.inicio || d30);
    let fora = 0; quedas.forEach(l => { if (l[1] === r.id) { const a = Math.max(l[0], de), b = Math.min(agora, l[5] === '' ? agora : l[0] + l[5] * MIN); if (b > a) fora += b - a; } });
    const disp = agora - de > 3600000 ? Math.max(0, 100 - fora / (agora - de) * 100) : null;
    const n = Array(48).fill(0);
    leituras_(ss, r.id, t0, 330).forEach(l => { n[Math.min(47, Math.floor((l[0] - t0) / passo))]++; });
    const e = r.est;
    const faixa = n.map((q, i) => t0 + i * passo < e.inicio ? -1 : q >= 4 ? 2 : q ? 1 : 0); // -1 sem dados, 0 fora, 1 falhou, 2 ok
    const k = contato_(r, c.get('v_' + r.id), agora), fb = cfg.fibra[r.id];
    return {
      id: r.id, nome: r.apelido || r.nome, original: r.nome, wan: r.wan, ultimo: k.t, online: k.vivo, vig: (e.vig || []).map(v => ({ ip: v.ip, nome: v.nome, fora: v.fora })), fibra: fb || null,
      altos: Object.keys(e.lim || {}).filter(q => e.lim[q].on), faixa: faixa,
      disp: disp, dias: Math.round((agora - de) / (1440 * MIN)), top: (e.top || []).slice(0, 8), hoje: hojeTop_(e.hoje, agora), link: cfg.link[r.id] || null, loc: cfg.loc[r.id] || null, vel: e.vel || null, chave: chaveRB_(r.nome), nova: versaoNova_(e.versao, versoes), ultAcesso: e.ultAcesso || null, saude: e.saude || null, links: linksDe_(r.id), clientes: resumoClientes_(ss, r.id), cob: cobertura_(r, e, cfg, k.vivo && !!c.get('l_' + r.id), ultBk[r.id] || 0, agora), cv: e.cv || 0, anom: Object.keys(e.anom || {}).filter(k => e.anom[k].on),
      alertas: Object.keys(e.al || {}).map(k => k.split('_')[0]),
      up: e.up, versao: e.versao, modelo: e.modelo, auto: e.auto, cpu: e.cpu, mem: e.mem, temp: e.temp, lat: e.lat, perda: e.perda,
      ap: e.apN == null ? e.ap : e.apN, dhcp: e.dhcp, down: e.down, sobe: e.sobe, portas: (e.portas || []).map(p => ({
        nome: p.nome, tipo: p.tipo, ativa: p.ativa, desligada: p.desligada, quedas: p.quedas, down: p.down, up: p.up, tunel: TUNEL.test(p.tipo)
      }))
    };
  });
  return { agora: agora, rbs: rbs, eu: eu, matriz: cfg.matriz, empresa: cfg.empresa, meta: cfg.meta, cmdBot: prop_('TGCMD') ? prop_('TGCMD_NOME') : '' };
}

function historico_(p) {
  const per = { '24h': [10, 144], '7d': [60, 168], '30d': [240, 180] }[p.periodo] || [10, 144];
  const passo = per[0] * MIN, n = per[1], t0 = Date.now() - n * passo;
  const campos = ['cpu', 'mem', 'temp', 'lat', 'perda', 'down', 'up', 'ap'];
  const soma = campos.map(() => Array(n).fill(0)), qtd = campos.map(() => Array(n).fill(0));
  leituras_(planilha_(), String(p.id), t0, n * per[0] / 5 + 100).forEach(l => {
    const i = Math.min(n - 1, Math.floor((l[0] - t0) / passo));
    campos.forEach((_, c) => { const v = l[c + 1]; if (v !== '') { soma[c][i] += Number(v); qtd[c][i]++; } });
  });
  const r = { t0: t0, passo: passo, n: n };
  campos.forEach((c, k) => { r[c] = soma[k].map((s, i) => qtd[k][i] ? Math.round(s / qtd[k][i] * 10) / 10 : null); });
  return r;
}

function nomes_(ss) { const m = {}; listar_(ss.getSheetByName('RBs')).forEach(r => { m[r.id] = r.apelido || r.nome; }); return m; }

function eventos_(p) {
  const ss = planilha_(), a = ss.getSheetByName('Eventos'), ult = a.getLastRow();
  if (ult < 2) return [];
  const ini = Math.max(2, ult - 2999), nomes = nomes_(ss);
  return a.getRange(ini, 1, ult - ini + 1, 6).getValues()
    .filter(l => nomes[l[1]] && (!p.id || l[1] === p.id) && (p.portas || !/^(porta|novo|acesso|log|acao|cliente)$/.test(l[2])))
    .sort((x, y) => y[0] - x[0]).slice(0, 150)
    .map(l => ({ t: l[0], id: l[1], rb: nomes[l[1]], tipo: l[2], alvo: String(l[3]), detalhe: String(l[4]), min: l[5] }));
}

function relatorio_(p) {
  const ss = planilha_(), agora = Date.now(), m = /^(\d{4})-(\d{2})$/.exec(p.mes || '');
  const ano = m ? Number(m[1]) : new Date().getFullYear(), mes = m ? Number(m[2]) - 1 : new Date().getMonth();
  const ini = new Date(ano, mes, 1).getTime(), fim = Math.min(agora, new Date(ano, mes + 1, 1).getTime());
  const a = ss.getSheetByName('Eventos'), n = a.getLastRow() - 1;
  const ev = n > 0 ? a.getRange(2, 1, n, 6).getValues() : [];
  return listar_(ss.getSheetByName('RBs')).map(r => {
    const de = Math.max(ini, r.est.inicio || ini), r0 = { id: r.id, nome: r.apelido || r.nome, sem: fim <= de };
    if (r0.sem) return r0;
    let linksCaidos = 0, quedas = 0, fora = 0, tuneis = 0, trocas = 0, reinicios = 0, lentos = 0, maior = 0;
    ev.forEach(l => {
      if (l[1] !== r.id) return;
      const t = l[0], ate = l[5] === '' ? agora : t + l[5] * MIN, dentro = t >= ini && t < fim;
      if (dentro && l[2] === 'lento') lentos++;
      if (l[2] === 'queda') { const s = Math.min(ate, fim) - Math.max(t, de); if (s > 0) { quedas++; fora += s; maior = Math.max(maior, s); } }
      if (dentro && l[2] === 'tunel') tuneis++;
      if (dentro && l[2] === 'link') trocas++;
      if (dentro && l[2] === 'linkcaiu') linksCaidos++;
      if (dentro && l[2] === 'reinicio') reinicios++;
    });
    let sl = 0, nl = 0, pico = 0, sd = 0, nd = 0; const L = [], Pd = [], C = [], M = [], Tp = [];
    leituras_(ss, r.id, ini, 25000).forEach(l => {
      if (l[0] >= fim) return;
      if (l[4] !== '') { sl += l[4]; nl++; L.push(Number(l[4])); }
      if (l[6] !== '') { pico = Math.max(pico, l[6]); sd += l[6]; nd++; }
      if (l[5] !== '') Pd.push(Number(l[5])); if (l[1] !== '') C.push(Number(l[1])); if (l[2] !== '') M.push(Number(l[2])); if (l[3] !== '') Tp.push(Number(l[3]));
    });
    const med = v => v.length ? Math.round(v.reduce((a, b) => a + b, 0) / v.length * 10) / 10 : null, mx = v => v.length ? Math.max(...v) : null;
    const p95 = v => { if (!v.length) return null; const o = v.slice().sort((a, b) => a - b); return o[Math.min(o.length - 1, Math.floor(o.length * 0.95))]; };
    const vs = (() => { const a = ss.getSheetByName('Velocidade'); if (!a || a.getLastRow() < 2) return []; const n2 = a.getLastRow() - 1; return a.getRange(Math.max(2, n2 - 3998), 1, Math.min(n2, 4000), 3).getValues().filter(l => l[1] === r.id && l[0] >= ini && l[0] < fim).map(l => Number(l[2])).filter(v => v > 0); })();
    return Object.assign(r0, {
      meta: config_().meta, disp: Math.max(0, 100 - fora / (fim - de) * 100), quedas: quedas, fora: Math.round(fora / MIN), tuneis: tuneis, trocas: trocas,
      reinicios: reinicios, linksCaidos: linksCaidos, lat: nl ? Math.round(sl / nl) : null, pico: nd ? pico : null, media: nd ? Math.round(sd / nd) : null,
      lat95: p95(L), perda: med(Pd), perdaMax: mx(Pd), cpu: med(C), cpuMax: mx(C), mem: med(M), temp: med(Tp), tempMax: mx(Tp), lentos: lentos, maior: Math.round(maior / MIN),
      vel: vs.length ? Math.round(vs.reduce((a, b) => a + b, 0) / vs.length) : null, velMin: vs.length ? Math.min(...vs) : null, velN: vs.length
    });
  });
}

function ajustar_(p) {
  return comTrava_(() => {
    const aba = planilha_().getSheetByName('RBs'), r = listar_(aba).find(x => x.id === p.id);
    if (!r) throw new Error('RB não encontrada.');
    aba.getRange(r.linha, 3, 1, 2).setValues([[limpo_(String(p.apelido || '').trim().slice(0, 60)), limpo_(String(p.wan || ''))]]);
    const c = config_();
    c.matriz = p.matriz ? r.id : c.matriz === r.id ? '' : c.matriz;
    if ('endereco' in p) {
      const e = String(p.endereco || '').trim().slice(0, 200);
      if (!e) delete c.loc[r.id];
      else if (!c.loc[r.id] || c.loc[r.id].end !== e) {
        let g = null; try { g = Maps.newGeocoder().setRegion('br').setLanguage('pt-BR').geocode(e); } catch (x) {}
        const res = g && g.results && g.results[0];
        if (!res) throw new Error('Não achei esse endereço no mapa. Coloque rua, número e cidade.');
        c.loc[r.id] = { end: e, lat: res.geometry.location.lat, lng: res.geometry.location.lng };
      }
    }
    if (p.link) {
      const l = p.link, t = (v, n) => String(v || '').trim().slice(0, n), pl = Math.max(0, Math.min(100000, Number(l.plano) || 0)), ve = Math.max(0, Math.min(31, Math.round(Number(l.vence) || 0)));
      const o = { plano: pl, operadora: t(l.operadora, 40), valor: t(l.valor, 20), vence: ve || '', suporte: t(l.suporte, 40) };
      if (o.plano || o.operadora || o.valor || o.vence || o.suporte) c.link[r.id] = o; else delete c.link[r.id];
    }
    if (p.fibraCom && p.fibraCom !== r.id && p.fibraPorta) c.fibra[r.id] = { com: String(p.fibraCom), porta: String(p.fibraPorta) }; else delete c.fibra[r.id];
    gravar_('CONFIG', JSON.stringify(c));
    return true;
  });
}

function remover_(p) {
  return comTrava_(() => {
    const ss = planilha_(), aba = ss.getSheetByName('RBs'), r = listar_(aba).find(x => x.id === p.id);
    if (!r) return false;
    aba.deleteRow(r.linha);
    const c = config_(); delete c.link[r.id]; delete c.fibra[r.id]; gravar_('CONFIG', JSON.stringify(c));
    ['H_', 'A_', 'C_'].forEach(x => { const h = ss.getSheetByName(x + r.id); if (h) ss.deleteSheet(h); });
    CacheService.getScriptCache().remove('mapa');
    return true;
  });
}

/* ===================== CÓDIGO PARA COLAR NA RB ===================== */
const SCRIPT_RB = String.raw`# Monitor das RBs - so le informacoes, nao muda nada na RB
:local alvo "__URL__"
:local n "\n"
:local cpu [/system resource get cpu-load]
:local idn [/system identity get name]
:local ser $idn
:do {:set ser [/system routerboard get serial-number]} on-error={}
:if ([:len $ser] = 0) do={:set ser $idn}
:local tmp ""
:do {:local f [:parse ":return [/system health get temperature]"]; :set tmp [$f]} on-error={}
:if ([:len $tmp] = 0) do={:do {:local f [:parse ":return [/system health get [find name=\"temperature\"] value]"]; :set tmp [$f]} on-error={}}
:if ([:len $tmp] = 0) do={:do {:local f [:parse ":return [/system health get [find name=\"cpu-temperature\"] value]"]; :set tmp [$f]} on-error={}}
:local rec 0
:do {:set rec [/ping 8.8.8.8 count=10 interval=200ms]} on-error={}
:local lat ""
:if ($rec > 0) do={:do {:local f [:parse ":local m \"\"; /tool flood-ping 8.8.8.8 count=10 do={:if (\$sent = 10) do={:set m \$\"avg-rtt\"}}; :return \$m"]; :set lat [$f]} on-error={}}
:local rota ""
:do {:local f [:parse ":return [/ip route get [:pick [/ip route find dst-address=0.0.0.0/0 active=yes] 0] gateway-status]"]; :set rota [$f]} on-error={}
:if ([:len $rota] = 0) do={:do {:local f [:parse ":return [/ip route get [:pick [/ip route find dst-address=0.0.0.0/0 active=yes] 0] immediate-gw]"]; :set rota [$f]} on-error={}}
:local arp ""
:do {:set arp [:len [/ip arp find complete=yes]]} on-error={}
:local dh ""
:do {:set dh [:len [/ip dhcp-server lease find status=bound]]} on-error={}
:local d ("k=__CHAVE__" . $n . "id=" . $ser . $n . "nome=" . $idn . $n . "cpu=" . $cpu . $n)
:set d ($d . "ver=" . [/system resource get version] . $n . "mod=" . [/system resource get board-name] . $n)
:set d ($d . "up=" . [/system resource get uptime] . $n . "ml=" . [/system resource get free-memory] . $n . "mt=" . [/system resource get total-memory] . $n)
:set d ($d . "temp=" . $tmp . $n . "ping=" . $rec . $n . "lat=" . $lat . $n . "rota=" . $rota . $n . "arp=" . $arp . $n . "dhcp=" . $dh . $n)
:do {
:local lg [/log find where topics~"account"]
:local nl [:len $lg]
:local i0 0
:if ($nl > 40) do={:set i0 ($nl - 40)}
:if ($nl > 0) do={:for i from=$i0 to=($nl - 1) do={:do {:local x [:pick $lg $i]; :set d ($d . "g|" . [/log get $x time] . "|" . [/log get $x message] . $n)} on-error={}}}
} on-error={}
:foreach a in=[/ip firewall address-list find list="monitor-vigiar" disabled=no] do={
:do {
:local ip [/ip firewall address-list get $a address]
:local r 0
:do {:set r [/ping $ip count=3 interval=300ms]} on-error={}
:set d ($d . "w|" . $ip . "|" . $r . "|" . [/ip firewall address-list get $a comment] . $n)
} on-error={}
}
:foreach i in=[/interface find] do={
:do {
:local tp [/interface get $i type]
:if ($tp ~ "^(ether|bridge|vlan|bond|lte|wg|gre|eoip|ipip|pppoe-out|l2tp-out|sstp-out|ovpn-out|pptp-out)") do={
:local q 0
:do {:set q [/interface get $i link-downs]} on-error={}
:set d ($d . "p|" . $tp . "|" . [/interface get $i name] . "|" . [/interface get $i running] . "|" . [/interface get $i disabled] . "|" . [/interface get $i rx-byte] . "|" . [/interface get $i tx-byte] . "|" . $q . $n)
:if ($tp ~ "^ether") do={:do {:set d ($d . "x|" . [/interface get $i name] . "|" . [/interface get $i rx-error] . "|" . [/interface get $i tx-error] . $n)} on-error={}}
}
} on-error={}
}
:do {:local f [:parse ":return [/system health get voltage]"]; :set d ($d . "volt=" . [$f] . $n)} on-error={:do {:local f [:parse ":return [/system health get [find name=\"voltage\"] value]"]; :set d ($d . "volt=" . [$f] . $n)} on-error={}}
:do {:set d ($d . "hs=" . [:len [/ip hotspot active find]] . $n)} on-error={}
:set d ($d . "cv=__CV__" . $n . "cmd=" . [:len [/system scheduler find name="monitor-comandos"]] . $n . "ord=" . [:len [/system scheduler find name="monitor-ordens"]] . $n . "vel=" . [:len [/system scheduler find name="monitor-velocidade"]] . $n . "bk=" . [:len [/system scheduler find name="monitor-backup"]] . $n)
:foreach r in=[/ip route find where dst-address=0.0.0.0/0 disabled=no] do={:do {:local ina "false"; :do {:set ina [/ip route get $r inactive]} on-error={}; :set d ($d . "r|" . [/ip route get $r active] . "|" . $ina . "|" . [/ip route get $r distance] . "|" . [:tostr [/ip route get $r gateway]] . "|" . [/ip route get $r comment] . $n)} on-error={}}
:foreach i in=[/interface gre find] do={:do {:set d ($d . "k|" . [/interface gre get $i name] . "|" . [/interface gre get $i keepalive] . $n)} on-error={}}
:do {
:local lg [/log find where (topics~"critical" || topics~"error" || message~"conflict" || message~"loop detected")]
:local nl [:len $lg]
:local i0 0
:if ($nl > 30) do={:set i0 ($nl - 30)}
:if ($nl > 0) do={:for i from=$i0 to=($nl - 1) do={:do {:local x [:pick $lg $i]; :set d ($d . "e|" . [/log get $x time] . "|" . [:tostr [/log get $x topics]] . "|" . [/log get $x message] . $n)} on-error={}}}
} on-error={}
:do {:set d ($d . "vpn=" . [:len [/ppp active find]] . $n)} on-error={}
:foreach p in=[/ip pool find] do={:do {:local pn [/ip pool get $p name]; :set d ($d . "q|" . $pn . "|" . [:tostr [/ip pool get $p ranges]] . "|" . [:len [/ip pool used find pool=$pn]] . $n)} on-error={}}
:foreach i in=[/interface ethernet find where name~"sfp"] do={:do {:local nm [/interface ethernet get $i name]; :local f [:parse (":local r \"\"; /interface ethernet monitor [find name=\"" . $nm . "\"] once do={:set r (\$\"sfp-rx-power\" . \"|\" . \$\"sfp-tx-power\")}; :return \$r")]; :local v [$f]; :if ([:len $v] > 1) do={:set d ($d . "s|" . $nm . "|" . $v . $n)}} on-error={}}
:foreach v in=[/ip neighbor find] do={:if ([:len $d] < 50000) do={:do {:set d ($d . "n|" . [/ip neighbor get $v interface] . "|" . [/ip neighbor get $v identity] . "|" . [/ip neighbor get $v address] . "|" . [/ip neighbor get $v platform] . "|" . [/ip neighbor get $v board] . $n)} on-error={}}}
:do {/tool fetch url=$alvo mode=https http-method=post http-header-field="Content-Type: text/plain" http-data=$d output=none} on-error={}
:local e ("k=__CHAVE__" . $n . "id=" . $ser . $n . "tipo=ap" . $n)
:foreach a in=[/ip arp find complete=yes] do={:if ([:len $e] < 40000) do={:do {:set e ($e . "a|" . [/ip arp get $a address] . "|" . [/ip arp get $a mac-address] . "|" . [/ip arp get $a interface] . "|" . [/ip arp get $a comment] . $n)} on-error={}}}
:foreach a in=[/ip dhcp-server lease find status=bound] do={:if ([:len $e] < 40000) do={:do {:set e ($e . "l|" . [/ip dhcp-server lease get $a active-address] . "|" . [/ip dhcp-server lease get $a active-mac-address] . "|" . [/ip dhcp-server lease get $a host-name] . "|" . [/ip dhcp-server lease get $a comment] . $n)} on-error={}}}
:local m ({})
:local nc 0
:do {:set nc [/ip firewall connection print count-only]} on-error={}
:if ($nc > 0 && $nc < 6000) do={:do {:foreach c in=[/ip firewall connection print as-value] do={
:local s [:tostr ($c->"src-address")]
:local p [:find $s ":"]
:if ([:typeof $p] = "num") do={:set s [:pick $s 0 $p]}
:if ($s ~ "^(10\\.|192\\.168\\.|172\\.(1[6-9]|2[0-9]|3[01])\\.)") do={
:local b1 [:tonum ($c->"orig-bytes")]
:local b2 [:tonum ($c->"repl-bytes")]
:if ([:typeof $b1] != "num") do={:set b1 0}
:if ([:typeof $b2] != "num") do={:set b2 0}
:local o ($m->$s)
:if ([:typeof $o] != "num") do={:set o 0}
:set ($m->$s) ($o + $b1 + $b2)
}
}} on-error={}}
:foreach k,v in=$m do={:if ([:len $e] < 60000) do={:set e ($e . "u|" . $k . "|" . $v . $n)}}
:do {:local f [:parse ":local o \"\"; :foreach a in=[/ip hotspot ip-binding find] do={:if ([:len \$o] < 15000) do={:set o (\$o . \"b|\" . [/ip hotspot ip-binding get \$a address] . \"|\" . [/ip hotspot ip-binding get \$a mac-address] . \"|\" . [/ip hotspot ip-binding get \$a comment] . \"\\n\")}}; :return \$o"]; :set e ($e . [$f])} on-error={}
:do {/tool fetch url=$alvo mode=https http-method=post http-header-field="Content-Type: text/plain" http-data=$e output=none} on-error={}
:local cl ("k=__CHAVE__" . $n . "id=" . $ser . $n . "tipo=cli" . $n)
:do {:foreach a in=[/ppp active find] do={:if ([:len $cl] < 60000) do={:do {:set cl ($cl . "c|pppoe|" . [/ppp active get $a uptime] . "|" . [/ppp active get $a address] . "|" . [/ppp active get $a caller-id] . "|" . [/ppp active get $a name] . $n)} on-error={}}}} on-error={}
:do {:foreach a in=[/ip hotspot active find] do={:if ([:len $cl] < 60000) do={:do {:set cl ($cl . "c|hotspot|" . [/ip hotspot active get $a uptime] . "|" . [/ip hotspot active get $a address] . "|" . [/ip hotspot active get $a mac-address] . "|" . [/ip hotspot active get $a user] . $n)} on-error={}}}} on-error={}
:do {/tool fetch url=$alvo mode=https http-method=post http-header-field="Content-Type: text/plain" http-data=$cl output=none} on-error={}
`;

const SCRIPT_VIVO = String.raw`# Ao vivo: manda CPU, ping e velocidade das portas a cada 10 segundos
:local n "\n"
:local cpu [/system resource get cpu-load]
:local ser [/system identity get name]
:do {:local x [/system routerboard get serial-number]; :if ([:len $x] > 0) do={:set ser $x}} on-error={}
:local lat ""
:do {:local f [:parse ":local m \"\"; /tool flood-ping 8.8.8.8 count=3 do={:if (\$sent = 3) do={:set m \$\"avg-rtt\"}}; :return \$m"]; :set lat [$f]} on-error={}
:local d ""
:foreach i in=[/interface find] do={
:do {
:local tp [/interface get $i type]
:if ($tp ~ "^(ether|bridge|vlan|bond|lte|wg|gre|eoip|ipip|pppoe-out|l2tp-out|sstp-out|ovpn-out|pptp-out)") do={
:set d ($d . "p|" . $tp . "|" . [/interface get $i name] . "|" . [/interface get $i running] . "|" . [/interface get $i disabled] . "|" . [/interface get $i rx-byte] . "|" . [/interface get $i tx-byte] . "|0" . $n)
}
} on-error={}
}
:local rt ""
:foreach r in=[/ip route find where dst-address=0.0.0.0/0 disabled=no] do={:do {:local ina "false"; :do {:set ina [/ip route get $r inactive]} on-error={}; :set rt ($rt . "r|" . [/ip route get $r active] . "|" . $ina . "|" . [/ip route get $r distance] . "|" . [:tostr [/ip route get $r gateway]] . "|" . [/ip route get $r comment] . $n)} on-error={}}
:local pc ""
:do {:set pc [:len [/ppp active find]]} on-error={}
:set d ("k=__CHAVE__" . $n . "id=" . $ser . $n . "tipo=vivo" . $n . "up=" . [/system resource get uptime] . $n . "cpu=" . $cpu . $n . "lat=" . $lat . $n . "pc=" . $pc . $n . $rt . $d)
:do {/tool fetch url="__URL__" mode=https http-method=post http-header-field="Content-Type: text/plain" http-data=$d output=none} on-error={}
`;

const SCRIPT_BACKUP = String.raw`# Backup diario: manda a configuracao por e-mail e o painel guarda no Google Drive
:local idn [/system identity get name]
:local ser $idn
:do {:local x [/system routerboard get serial-number]; :if ([:len $x] > 0) do={:set ser $x}} on-error={}
:local nm0 ("monitor-bk-" . $ser)
:do {/file remove [find name=($nm0 . ".rsc")]; /file remove [find name=($nm0 . ".backup")]} on-error={}
# Guarda 10 backups na RB: um por dia, e o do dia 1, 11, 21 escreve por cima do mais antigo
:local dt [/system clock get date]
:local dia [:tonum [:pick $dt 4 6]]
:if ([:pick $dt 4 5] = "-") do={:set dia [:tonum [:pick $dt 8 10]]}
:if ([:typeof $dia] != "num") do={:set dia 0}
:local nm ($nm0 . "-" . ($dia % 10))
:do {/export file=$nm} on-error={}
:do {:local f [:parse ("/system backup save name=" . $nm . " dont-encrypt=yes")]; $f} on-error={:do {/system backup save name=$nm} on-error={}}
:delay 10s
:do {/tool e-mail send to="__EMAIL__" subject=("[RB-BACKUP] " . $ser . " | " . $idn) body="Backup automatico do Monitor das RBs" file=[:toarray ($nm . ".rsc," . $nm . ".backup")]} on-error={:log warning "monitor-backup: nao consegui mandar o e-mail"}
`;

const SCRIPT_LOG = String.raw`# Registro completo: a cada minuto manda tudo que a RB anotou no log (acessos, falhas, portas, DHCP, VPN, sistema)
:local ser [/system identity get name]
:do {:local x [/system routerboard get serial-number]; :if ([:len $x] > 0) do={:set ser $x}} on-error={}
:local n "\n"
:local d ("k=__CHAVE__" . $n . "id=" . $ser . $n . "tipo=log" . $n)
:local lg [/log find]
:local nl [:len $lg]
:local i0 0
:if ($nl > 150) do={:set i0 ($nl - 150)}
:if ($nl > 0) do={:for i from=$i0 to=($nl - 1) do={:if ([:len $d] < 60000) do={:do {:local x [:pick $lg $i]; :set d ($d . "L|" . [/log get $x time] . "|" . [:tostr [/log get $x topics]] . "|" . [/log get $x message] . $n)} on-error={}}}}
:do {/tool fetch url="__URL__" mode=https http-method=post http-header-field="Content-Type: text/plain" http-data=$d output=none} on-error={}
`;

const SCRIPT_ORD = String.raw`# Acoes do painel e da IA: a cada 15 s le a fila no robo de comandos e faz so as ordens desta RB
:local api "https://api.telegram.org/bot__TGCMD__"
:local alvo "__URL__"
:local n "\n"
:local idn [/system identity get name]
:local ser $idn
:do {:local x [/system routerboard get serial-number]; :if ([:len $x] > 0) do={:set ser $x}} on-error={}
:local me ""
:for i from=0 to=([:len $ser] - 1) do={:local c [:pick $ser $i]; :if ($c ~ "[A-Za-z0-9-]") do={:set me ($me . $c)}}
:local ult 0
:do {:set ult [:tonum [/system scheduler get [find name="monitor-ordens"] comment]]} on-error={}
:if ([:typeof $ult] != "num") do={:set ult 0}
:local r ""
:do {:set r ([/tool fetch url=($api . "/getMyDescription\3Flanguage_code=zu") output=user as-value]->"data")} on-error={}
:local p [:find $r "\"description\":\""]
:if ([:typeof $p] = "num") do={
:local t [:pick $r ($p + 15) [:find $r "\"" ($p + 15)]]
:while ([:len $t] > 0) do={
:local q [:find $t ";"]
:local e $t
:if ([:typeof $q] = "num") do={:set e [:pick $t 0 $q]; :set t [:pick $t ($q + 1) [:len $t]]} else={:set t ""}
:local o [:toarray $e]
:if ([:len $o] >= 4) do={
:local oid [:tonum ($o->1)]
:if (([:tostr ($o->0)] = "O") && ([:tostr ($o->2)] = $me) && ([:typeof $oid] = "num")) do={:if ($oid > $ult) do={
:set ult $oid
:do {/system scheduler set [find name="monitor-ordens"] comment=[:tostr $oid]} on-error={}
:local ac [:tostr ($o->3)]
:local a1 ""
:if ([:len $o] >= 5) do={:set a1 [:tostr ($o->4)]}
:local m ""
:local ok "1"
:if ($ac = "status") do={:local rec 0; :do {:set rec [/ping 8.8.8.8 count=3]} on-error={}; :set m ("no ar ha " . [/system resource get uptime] . ", CPU " . [/system resource get cpu-load] . "%, RouterOS " . [/system resource get version] . ", internet respondeu " . $rec . " de 3")}
:if ($ac = "ping") do={:local rec 0; :do {:set rec [/ping [:toip $a1] count=5]} on-error={}; :set m ("ping em " . $a1 . " respondeu " . $rec . " de 5"); :if ($rec = 0) do={:set ok "0"}}
:if ($ac = "velocidade") do={:do {/system script run monitor-velocidade; :set m "teste de velocidade feito, o resultado aparece no painel"} on-error={:set m "nao consegui rodar o teste de velocidade"; :set ok "0"}}
:if ($ac = "backup") do={:do {/system script run monitor-backup; :set m "backup feito e enviado por e-mail"} on-error={:set m "nao consegui fazer o backup"; :set ok "0"}}
:if ($ac = "tunel") do={:if ([:len [/interface find name=$a1]] = 0) do={:set m ("nao achei " . $a1); :set ok "0"} else={/interface disable [find name=$a1]; :delay 3s; /interface enable [find name=$a1]; :delay 8s; :if ([/interface get [find name=$a1] running]) do={:set m ($a1 . " religado, funcionando de novo")} else={:set m ($a1 . " religado, mas ainda sem resposta"); :set ok "0"}}}
:if ($ac = "porta_off") do={:if ([:len [/interface find name=$a1]] = 0) do={:set m ("nao achei " . $a1); :set ok "0"} else={/interface disable [find name=$a1]; :set m ($a1 . " desligada")}}
:if ($ac = "porta_on") do={:if ([:len [/interface find name=$a1]] = 0) do={:set m ("nao achei " . $a1); :set ok "0"} else={/interface enable [find name=$a1]; :set m ($a1 . " ligada")}}
:if ($ac = "bloquear") do={:if ([:len [/ip firewall filter find comment="monitor-bloqueio"]] = 0) do={:local f [/ip firewall filter find]; :if ([:len $f] > 0) do={/ip firewall filter add chain=forward src-address-list=monitor-bloqueados action=drop comment="monitor-bloqueio" place-before=[:pick $f 0]} else={/ip firewall filter add chain=forward src-address-list=monitor-bloqueados action=drop comment="monitor-bloqueio"}}; :if ([:len [/ip firewall address-list find list=monitor-bloqueados address=$a1]] = 0) do={/ip firewall address-list add list=monitor-bloqueados address=$a1 comment="bloqueado pelo painel"}; :set m ($a1 . " bloqueado, sem internet")}
:if ($ac = "desbloquear") do={/ip firewall address-list remove [find list=monitor-bloqueados address=$a1]; :do {/ip firewall address-list remove [find list=monitor-ataque address=$a1]} on-error={}; :set m ($a1 . " liberado")}
:if ($ac = "bloquear_ataque") do={:if ([:len [/ip firewall filter find comment="monitor-ataque"]] = 0) do={:local f [/ip firewall filter find]; :if ([:len $f] > 0) do={/ip firewall filter add chain=input src-address-list=monitor-ataque action=drop comment="monitor-ataque" place-before=[:pick $f 0]} else={/ip firewall filter add chain=input src-address-list=monitor-ataque action=drop comment="monitor-ataque"}}; :if ([:len [/ip firewall address-list find list=monitor-ataque address=$a1]] = 0) do={/ip firewall address-list add list=monitor-ataque address=$a1 timeout=7d comment="ataque de senha"}; :set m ($a1 . " bloqueado por 7 dias")}
:if ($ac = "reiniciar") do={:set m "reiniciando agora, volta em 1 a 2 minutos"}
:if ([:len $m] = 0) do={:set m ("nao conheco a acao " . $ac); :set ok "0"}
:do {/tool fetch url=$alvo mode=https http-method=post http-header-field="Content-Type: text/plain" http-data=("k=__CHAVE__" . $n . "id=" . $ser . $n . "tipo=ordem" . $n . "oid=" . $oid . $n . "ok=" . $ok . $n . "res=" . $m) output=none} on-error={}
:if ($ac = "reiniciar") do={:delay 3s; /system reboot}
}}}}}
`;

const SCRIPT_VEL = String.raw`# Teste de velocidade: baixa 50 MB da Cloudflare e manda o tempo para o painel
:local ser [/system identity get name]
:do {:local x [/system routerboard get serial-number]; :if ([:len $x] > 0) do={:set ser $x}} on-error={}
:local dur ""
:local kb ""
:do {:local r [/tool fetch url="https://speed.cloudflare.com/__down\3Fbytes=50000000" output=none as-value]; :set dur ($r->"duration"); :set kb ($r->"downloaded")} on-error={}
:do {/tool fetch url="__URL__" mode=https http-method=post http-header-field="Content-Type: text/plain" http-data=("k=__CHAVE__\nid=" . $ser . "\ntipo=vel\ndur=" . $dur . "\nkb=" . $kb) output=none} on-error={}
`;

const SCRIPT_CMD = String.raw`# Comandos pelo Telegram: le a ultima mensagem do robo e faz so as ordens conhecidas, so de quem foi liberado
:global monCmdUlt
:local api "https://api.telegram.org/bot__TGCMD__"
:local liberados ",__TGCHATS__,"
:local low do={:local o ""; :local A "ABCDEFGHIJKLMNOPQRSTUVWXYZ"; :local a "abcdefghijklmnopqrstuvwxyz"; :for i from=0 to=([:len $1] - 1) do={:local c [:pick $1 $i]; :local k [:find $A $c]; :if ([:typeof $k] = "num") do={:set c [:pick $a $k]}; :set o ($o . $c)}; :return $o}
:local env do={:do {/tool fetch url=($1 . "/sendMessage") http-method=post http-header-field="Content-Type: application/json" http-data=("{\"chat_id\":" . $2 . ",\"text\":\"" . $3 . "\"}") output=none} on-error={}}
:local r ""
:do {:set r ([/tool fetch url=($api . "/getUpdates\3Foffset=-1&limit=1") output=user as-value]->"data")} on-error={}
:local p [:find $r "\"update_id\":"]
:if ([:typeof $p] = "num") do={
:local uid [:pick $r ($p + 12) [:find $r "," $p]]
:if ([:typeof $monCmdUlt] = "nothing") do={:set monCmdUlt $uid} else={
:if ($uid != $monCmdUlt) do={
:set monCmdUlt $uid
:local pc [:find $r "\"chat\":\7B\"id\":"]
:local pt [:find $r "\"text\":\""]
:if (([:typeof $pc] = "num") && ([:typeof $pt] = "num")) do={
:local chat [:pick $r ($pc + 13) [:find $r "," $pc]]
:local txt [:pick $r ($pt + 8) [:find $r "\"" ($pt + 8)]]
:if ([:typeof [:find $liberados ("," . $chat . ",")]] = "num") do={
:local w [:toarray ""]
:local cur ""
:for i from=0 to=([:len $txt] - 1) do={:local c [:pick $txt $i]; :if ($c = " ") do={:if ([:len $cur] > 0) do={:set w ($w, $cur); :set cur ""}} else={:set cur ($cur . $c)}}
:if ([:len $cur] > 0) do={:set w ($w, $cur)}
:local idn [/system identity get name]
:local me ""
:local il [$low $idn]
:for i from=0 to=([:len $il] - 1) do={:local c [:pick $il $i]; :if ($c ~ "[a-z0-9]") do={:set me ($me . $c)}}
:if ([:len $w] >= 2) do={
:local c0 [$low ($w->0)]
:local alvo [$low ($w->1)]
:local ac ""
:local a1 ""
:local a2 ""
:if ([:len $w] >= 3) do={:set ac [$low ($w->2)]}
:if ([:len $w] >= 4) do={:set a1 ($w->3)}
:if ([:len $w] >= 5) do={:set a2 [$low ($w->4)]}
:if (($c0 = "/rb") && (($alvo = $me) || ($alvo = "todas"))) do={
:local m ""
:local so ($alvo = $me)
:if ($ac = "status") do={:local rec 0; :do {:set rec [/ping 8.8.8.8 count=3]} on-error={}; :set m ($idn . ": no ar ha " . [/system resource get uptime] . ", CPU " . [/system resource get cpu-load] . "%, versao " . [/system resource get version] . ", internet " . $rec . "/3 respostas")}
:if ($ac = "ping") do={:if ([:typeof [:toip $a1]] = "ip") do={:local rec 0; :do {:set rec [/ping [:toip $a1] count=5]} on-error={}; :set m ($idn . ": ping em " . $a1 . " respondeu " . $rec . " de 5")} else={:set m "Use assim: /rb nome ping 8.8.8.8"}}
:if ($so && ($ac = "reiniciar")) do={:if ($a1 = "confirmo") do={[$env $api $chat ($idn . ": reiniciando agora. Volta em 1 a 2 minutos.")]; :delay 3s; /system reboot} else={:set m ("Para reiniciar mande: /rb " . $me . " reiniciar confirmo")}}
:if ($so && ($ac = "porta")) do={:if ([:len [/interface find name=$a1]] = 0) do={:set m ($idn . ": nao achei a porta " . $a1)} else={:if ($a2 = "desligar") do={/interface disable [find name=$a1]; :set m ($idn . ": porta " . $a1 . " desligada")}; :if ($a2 = "ligar") do={/interface enable [find name=$a1]; :set m ($idn . ": porta " . $a1 . " ligada")}; :if ([:len $m] = 0) do={:set m ("Use assim: /rb " . $me . " porta ether5 ligar  ou  desligar")}}}
:if ($so && ($ac = "tunel")) do={:if ([:len [/interface find name=$a1]] = 0) do={:set m ($idn . ": nao achei o tunel " . $a1)} else={/interface disable [find name=$a1]; :delay 3s; /interface enable [find name=$a1]; :set m ($idn . ": tunel " . $a1 . " reiniciado")}}
:if ($so && ($ac = "bloquear")) do={:if ([:typeof [:toip $a1]] = "ip") do={:if ([:len [/ip firewall filter find comment="monitor-bloqueio"]] = 0) do={:local f [/ip firewall filter find]; :if ([:len $f] > 0) do={/ip firewall filter add chain=forward src-address-list=monitor-bloqueados action=drop comment="monitor-bloqueio" place-before=[:pick $f 0]} else={/ip firewall filter add chain=forward src-address-list=monitor-bloqueados action=drop comment="monitor-bloqueio"}}; :if ([:len [/ip firewall address-list find list=monitor-bloqueados address=$a1]] = 0) do={/ip firewall address-list add list=monitor-bloqueados address=$a1 comment="bloqueado pelo Telegram"}; :set m ($idn . ": " . $a1 . " bloqueado (sem internet)")} else={:set m "Use assim: /rb nome bloquear 10.9.0.50"}}
:if ($so && ($ac = "desbloquear")) do={/ip firewall address-list remove [find list=monitor-bloqueados address=$a1]; :set m ($idn . ": " . $a1 . " liberado")}
:if ($so && ($ac = "backup")) do={:do {/system script run monitor-backup; :set m ($idn . ": backup enviado, aparece no painel em uns 15 minutos")} on-error={:set m ($idn . ": nao consegui fazer o backup")}}
:if (($so || ($ac = "")) && ([:len $m] = 0)) do={:set m ($idn . " entende: status, ping IP, reiniciar confirmo, porta NOME ligar ou desligar, tunel NOME, bloquear IP, desbloquear IP, backup. Exemplo: /rb " . $me . " status")}
:if ([:len $m] > 0) do={[$env $api $chat $m]}
}
}
}
}
}
}
}
`;

function codigoRB_() {
  const p = PropertiesService.getScriptProperties();
  return montarCodigo_(urlApp_(), p.getProperty('CHAVE'), p.getProperty('EMAIL'), p.getProperty('TGCMD'), config_());
}
function urlApp_() {
  const url = (ENDERECO_APP || ScriptApp.getService().getUrl() || '').replace(/\/a\/(macros\/)?[^/]+\/(macros\/)?s\//, '/macros/s/');
  if (!/\/exec$/.test(url)) throw new Error('Abra o painel pelo link da implantação (que termina em /exec) ou preencha ENDERECO_APP no código.');
  return url;
}

/** Escreve o script no mesmo formato que a RB usa no export, para colar no terminal */
function montarCodigo_(url, chave, email, tgcmd, cfg) {
  cfg = cfg || {}; const chats = chatsCmd_(cfg).map(c => c.id).join(',');
  const f = t => t.split('__CV__').join(String(VERSAO_CODIGO_RB)).split('__URL__').join(url).split('__CHAVE__').join(chave).split('__EMAIL__').join(email || '').split('__TGCMD__').join(tgcmd || '').split('__TGCHATS__').join(chats).trim().split('\n')
    .map(l => l.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\$/g, '\\$')).join('\\r\\n\\\n    ');
  const pol = 'policy=ftp,read,write,test', pbk = 'policy=ftp,read,write,policy,test,sensitive', o = [];
  [['monitor-rb', SCRIPT_RB, '5m', 'startup', pol], ['monitor-vivo', SCRIPT_VIVO, '10s', 'startup', pol], ['monitor-log', SCRIPT_LOG, '1m', 'startup', pol], ['monitor-backup', SCRIPT_BACKUP, '1d', '03:30:00', pbk], ['monitor-velocidade', SCRIPT_VEL, cfg.velAtivo === false ? '' : '6h', '04:10:00', pol],
    ['monitor-comandos', SCRIPT_CMD, tgcmd && chats ? '15s' : '', 'startup', 'policy=ftp,reboot,read,write,policy,test,sensitive'],
    ['monitor-ordens', SCRIPT_ORD, tgcmd ? '15s' : '', 'startup', 'policy=ftp,reboot,read,write,policy,test,sensitive']].forEach(x => x[2] ? o.push(
    '/system scheduler remove [find name="' + x[0] + '"]', '/system script remove [find name="' + x[0] + '"]',
    '/system script add name="' + x[0] + '" ' + x[4] + ' source="' + f(x[1]) + '"',
    '/system scheduler add name="' + x[0] + '" interval=' + x[2] + ' start-time=' + x[3] + ' ' + x[4] + ' on-event="/system script run ' + x[0] + '"') : o.push('/system scheduler remove [find name="' + x[0] + '"]', '/system script remove [find name="' + x[0] + '"]'));
  const m = smtp_(), q = v => String(v).replace(/[\\"$]/g, c => '\\' + c), ini = [];
  ini.push('# Preparo da RB: relogio certo (hora do Brasil) e mais espaco no log, para o registro completo nao perder nada',
    ':do {/system clock set time-zone-autodetect=no time-zone-name=America/Sao_Paulo} on-error={:do {/system clock set time-zone-name=America/Sao_Paulo} on-error={}}',
    ':do {:local f [:parse "/system ntp client set enabled=yes servers=a.ntp.br,b.ntp.br"]; $f} on-error={:do {:local f [:parse "/system ntp client set enabled=yes primary-ntp=200.160.0.8 secondary-ntp=200.189.40.8"]; $f} on-error={}}',
    ':do {/system logging action set [find name="memory"] memory-lines=2000} on-error={}',
    '# Mostra no mapa os UniFi, APs e switches ligados na rede interna (so se a RB tiver a lista LAN)',
    ':do {:if ([:len [/interface list find name="LAN"]] > 0) do={/ip neighbor discovery-settings set discover-interface-list=LAN}} on-error={}');
  if (m.e && m.s) ini.push('# E-mail que a RB usa para mandar o backup',
    ':do {:local f [:parse "/tool e-mail set server=smtp.gmail.com port=587 tls=starttls"]; $f} on-error={:do {:local f [:parse "/tool e-mail set address=[:resolve smtp.gmail.com] port=587 start-tls=yes"]; $f} on-error={}}',
    '/tool e-mail set from="' + q(m.e) + '" user="' + q(m.e) + '" password="' + q(m.s) + '"');
  return ini.concat(o, '/system script run monitor-rb', m.e && m.s ? '/system script run monitor-backup' : '', '').join('\n');
}

/* ===================== AÇÕES NA RB: o painel e a IA mandam, a RB busca e faz ===================== */
// A RB busca as ordens a cada 15 segundos numa fila guardada no próprio robô de comandos do Telegram
// (descrição escondida, idioma "zu"), porque o Google não deixa a RB ler a resposta do sistema direto.
const ACOES = {
  status: { nome: 'Ver como está', seguro: true },
  ping: { nome: 'Testar ping', seguro: true, arg: 'ip' },
  velocidade: { nome: 'Teste de velocidade', seguro: true },
  backup: { nome: 'Backup agora', seguro: true },
  tunel: { nome: 'Religar túnel', seguro: true, arg: 'porta' },
  porta_off: { nome: 'Desligar porta', seguro: false, arg: 'porta' },
  porta_on: { nome: 'Ligar porta', seguro: false, arg: 'porta' },
  bloquear: { nome: 'Bloquear aparelho', seguro: false, arg: 'ip' },
  desbloquear: { nome: 'Desbloquear aparelho', seguro: false, arg: 'ip' },
  bloquear_ataque: { nome: 'Bloquear IP atacante (7 dias)', seguro: false, arg: 'ip' },
  reiniciar: { nome: 'Reiniciar a RB', seguro: false }
};
const CAB_ORD = ['ordem', 'criada', 'id', 'ação', 'detalhe', 'quem', 'origem', 'situação', 'resultado', 'terminou'];
const jprop_ = (k, def) => { try { return JSON.parse(prop_(k) || '') || def; } catch (x) { return def; } };
/** Confere e limpa o pedido. Devolve a RB e o argumento prontos, ou dá erro em português. */
function validarOrdem_(rbId, acao, arg) {
  const a = ACOES[acao]; if (!a) throw new Error('Ação desconhecida: ' + acao);
  const ss = planilha_(), rb = listar_(ss.getSheetByName('RBs')).find(r => r.id === rbId || chaveRB_(r.apelido || r.nome) === String(rbId).toLowerCase() || String(r.apelido || r.nome).toLowerCase() === String(rbId).toLowerCase());
  if (!rb) throw new Error('Não achei a RB "' + rbId + '".');
  arg = String(arg || '').trim();
  if (a.arg === 'ip' && !/^\d{1,3}(\.\d{1,3}){3}$/.test(arg)) throw new Error('Diga o IP, por exemplo 8.8.8.8.');
  if (a.arg === 'porta') { if (!/^[A-Za-z0-9._\/-]{1,40}$/.test(arg)) throw new Error('Diga o nome da porta ou do túnel, por exemplo ether5.');
    if (!((rb.est || {}).portas || []).some(p => p.nome === arg)) throw new Error('A RB ' + (rb.apelido || rb.nome) + ' não tem a porta "' + arg + '".'); }
  if (!a.arg) arg = '';
  if (!prop_('TGCMD')) throw new Error('Para mandar ações para a RB, ligue antes o robô de comandos em Configurações.');
  if (!(rb.est || {}).temOrd) throw new Error('A RB ' + (rb.apelido || rb.nome) + ' ainda não recebe ações. Cole nela o código novo (versão ' + VERSAO_CODIGO_RB + ').');
  return { rb: rb, arg: arg, a: a };
}
/** Coloca a ordem na fila. Quem decide se pode é quem chama. */
function criarOrdem_(rbId, acao, arg, quem, origem) {
  const v = validarOrdem_(rbId, acao, arg);
  return comTrava_(() => {
    const oid = (Number(prop_('OID')) || 0) + 1; gravar_('OID', String(oid));
    const fila = jprop_('FILA', []); fila.push({ oid: oid, rb: v.rb.id.replace(/^rb_/, ''), id: v.rb.id, acao: acao, arg: v.arg, t: Date.now() });
    gravar_('FILA', JSON.stringify(fila));
    aba_(planilha_(), 'Ordens', CAB_ORD).appendRow([oid, Date.now(), v.rb.id, acao, limpo_(v.arg), limpo_(quem), origem, 'enviada', '', '']);
    publicarFila_(fila);
    return { oid: oid, rb: v.rb.apelido || v.rb.nome, nome: v.a.nome };
  });
}
function publicarFila_(fila) {
  const t = prop_('TGCMD'); if (!t) return;
  const agora = Date.now(); let txt = '';
  fila.filter(o => agora - o.t < 3 * MIN).slice().reverse().forEach(o => { const e = ['O', o.oid, o.rb, o.acao, o.arg].join(','); if ((txt + ';' + e).length < 500) txt = txt ? e + ';' + txt : e; });
  try { UrlFetchApp.fetch('https://api.telegram.org/bot' + t + '/setMyDescription', { method: 'post', contentType: 'application/json', payload: JSON.stringify({ description: txt, language_code: 'zu' }), muteHttpExceptions: true }); }
  catch (x) { console.error('Fila: ' + x.message); }
}
function limparFila_() {
  const fila = jprop_('FILA', []), agora = Date.now(), velhas = fila.filter(o => agora - o.t >= 3 * MIN); if (!velhas.length) return;
  comTrava_(() => {
    const f2 = jprop_('FILA', []).filter(o => agora - o.t < 3 * MIN); gravar_('FILA', JSON.stringify(f2)); publicarFila_(f2);
    velhas.forEach(o => atualizarOrdem_(o.oid, 'sem resposta', 'A RB não buscou a ordem em 3 minutos (fora do ar ou sem o código novo).'));
  });
}
function atualizarOrdem_(oid, sit, res) {
  const a = planilha_().getSheetByName('Ordens'); if (!a || a.getLastRow() < 2) return null;
  const n = a.getLastRow() - 1, ini = Math.max(0, n - 500), v = a.getRange(2 + ini, 1, n - ini, 1).getValues();
  for (let i = v.length - 1; i >= 0; i--) if (Number(v[i][0]) === Number(oid)) { const lin = 2 + ini + i; a.getRange(lin, 8, 1, 3).setValues([[sit, limpo_(String(res).slice(0, 500)), Date.now()]]); return a.getRange(lin, 1, 1, 10).getValues()[0]; }
  return null;
}
/** A RB respondeu: guarda o resultado, tira da fila e avisa */
function registrarOrdem_(ss, c, id, d, agora, avisos) {
  const oid = Number(d.oid); if (!oid) return;
  const fila = jprop_('FILA', []), o = fila.find(x => x.oid === oid); if (!o || o.id !== id) return;
  const f2 = fila.filter(x => x.oid !== oid); gravar_('FILA', JSON.stringify(f2)); publicarFila_(f2);
  const res = String(d.res || 'feito').slice(0, 400), ok = d.ok !== '0';
  c.put('ores_' + oid, JSON.stringify({ ok: ok, res: res }), 3600);
  const l = atualizarOrdem_(oid, ok ? 'feita' : 'erro', res);
  const nome = nomes_(ss)[id] || id, ac = (ACOES[o.acao] || {}).nome || o.acao;
  novoEvento_(ss.getSheetByName('Eventos'), agora, id, 'acao', ac + (o.arg ? ' ' + o.arg : ''), (l ? String(l[5]).replace(/^'/, '') + ': ' : '') + res, 1);
  if (l && /^(auto|ia-telegram)$/.test(l[6])) avisos.push([(l[6] === 'auto' ? '🛠️ Conserto automático em ' : '🤖 ') + nome, ac + (o.arg ? ' ' + o.arg : '') + ': ' + res, ok ? 'bom' : 'mau']);
}
function esperarOrdem_(oid, seg) {
  const c = CacheService.getScriptCache();
  for (let i = 0; i <= Math.ceil(seg / 2); i++) { const v = c.get('ores_' + oid); if (v) return JSON.parse(v); if (i < Math.ceil(seg / 2)) Utilities.sleep(2000); }
  return null;
}
/** Pedido pelo painel: ação segura sai na hora (técnico); perigosa só o admin, confirmando */
function ordem_(p, eu) {
  const a = ACOES[p.acao]; if (!a) throw new Error('Ação desconhecida.');
  if (!a.seguro && (NIVEL[eu.papel] || 0) < 3) throw new Error('Só o administrador pode ' + a.nome.toLowerCase() + '.');
  if (!a.seguro && !p.confirmo) throw new Error('Confirme antes de ' + a.nome.toLowerCase() + '.');
  const r = criarOrdem_(p.id, p.acao, p.arg, (eu.nome || eu.login || 'painel') + ' (painel)', 'painel');
  const fim = esperarOrdem_(r.oid, 25);
  return Object.assign(r, fim ? { feito: true, ok: fim.ok, res: fim.res } : { feito: false, res: 'Enviado. A RB faz em até 15 segundos; o resultado aparece no histórico.' });
}
/** Histórico de ações de uma RB e o que espera confirmação */
function ordens_(p) {
  const a = planilha_().getSheetByName('Ordens'), out = [];
  if (a && a.getLastRow() > 1) { const n = a.getLastRow() - 1, ini = Math.max(0, n - 400), v = a.getRange(2 + ini, 1, n - ini, 10).getValues();
    for (let i = v.length - 1; i >= 0 && out.length < 25; i--) if (!p.id || v[i][2] === p.id) out.push({ oid: v[i][0], t: v[i][1], id: v[i][2], acao: v[i][3], nome: (ACOES[v[i][3]] || {}).nome || v[i][3], arg: String(v[i][4]).replace(/^'/, ''), quem: String(v[i][5]).replace(/^'/, ''), origem: v[i][6], sit: v[i][7], res: String(v[i][8]).replace(/^'/, '') }); }
  const conf = jprop_('CONF', []).filter(c => Date.now() - c.t < 30 * MIN && (!p.id || c.id === p.id));
  return { lista: out, conf: conf, acoes: Object.keys(ACOES).map(k => ({ k: k, nome: ACOES[k].nome, seguro: ACOES[k].seguro, arg: ACOES[k].arg || '' })) };
}
/** A IA pediu algo perigoso: fica esperando o "sim" de alguém */
function pedirConfirmacao_(rbId, acao, arg, quem) {
  const v = validarOrdem_(rbId, acao, arg), conf = jprop_('CONF', []).filter(c => Date.now() - c.t < 30 * MIN);
  const cid = (Number(prop_('CID')) || 0) + 1; gravar_('CID', String(cid));
  const c = { cid: cid, id: v.rb.id, rb: v.rb.apelido || v.rb.nome, acao: acao, arg: v.arg, nome: v.a.nome, quem: quem, t: Date.now() };
  conf.push(c); gravar_('CONF', JSON.stringify(conf.slice(-20))); return c;
}
function confirmarOrdem_(p, eu) {
  const conf = jprop_('CONF', []), c = conf.find(x => x.cid === Number(p.cid) && Date.now() - x.t < 30 * MIN); if (!c) throw new Error('Esse pedido já foi feito, cancelado ou passou de 30 minutos.');
  gravar_('CONF', JSON.stringify(conf.filter(x => x.cid !== c.cid)));
  const r = criarOrdem_(c.id, c.acao, c.arg, (eu.nome || eu.login || 'admin') + ' confirmou pedido da IA', eu.tg ? 'ia-telegram' : 'ia');
  const fim = esperarOrdem_(r.oid, eu.tg ? 20 : 25);
  return Object.assign(r, fim ? { feito: true, ok: fim.ok, res: fim.res } : { feito: false, res: 'Enviado. A RB faz em até 15 segundos.' });
}
function cancelarOrdem_(p) { gravar_('CONF', JSON.stringify(jprop_('CONF', []).filter(x => x.cid !== Number(p.cid)))); return { ok: true }; }
/** Conserto automático: túnel caído há 2 minutos com a internet da RB funcionando -> religa sozinho (no máximo 1 vez a cada 30 min) */
function consertoPendente_(id, nome, agora, caiu) {
  const l = jprop_('CONSERTOS', []).filter(x => !(x.id === id && x.nome === nome));
  if (caiu) l.push({ id: id, nome: nome, t: agora }); gravar_('CONSERTOS', JSON.stringify(l.slice(-30)));
}
function rodarConsertos_() {
  const l = jprop_('CONSERTOS', []); if (!l.length) return;
  const cfg = config_(), agora = Date.now(), c = CacheService.getScriptCache(), fica = [], avisos = [];
  l.forEach(x => {
    if (agora - x.t < 2 * MIN) return fica.push(x);
    if (agora - x.t > 40 * MIN) return; // desistiu: o aviso de túnel caído continua valendo
    fica.push(x);
    if (cfg.iaAuto === false || c.get('fx_' + x.id + x.nome)) return;
    if (agora - (Number(c.get('v_' + x.id)) || 0) > MINUTOS_SEM_SINAL * MIN) return; // a RB inteira está fora: não adianta
    try { criarOrdem_(x.id, 'tunel', x.nome, 'Conserto automático', 'auto'); c.put('fx_' + x.id + x.nome, '1', 1800); } catch (e) { c.put('fx_' + x.id + x.nome, '1', 1800); console.error('Conserto: ' + e.message); }
  });
  gravar_('CONSERTOS', JSON.stringify(fica));
}

/* ===================== ASSISTENTE DE IA ===================== */
function chaveIA_() { return prop_('IA') || CHAVE_IA || ''; }
function salvarIA_(p) {
  const k = String(p.chave || '').replace(/\s+/g, '').replace(/^["']+|["']+$/g, '');
  if (!k) { PropertiesService.getScriptProperties().deleteProperty('IA'); return { ok: false }; }
  if (k.length < 20 || k.length > 300 || /[<>{}]/.test(k)) throw new Error('Isso não parece uma chave. Copie de novo em aistudio.google.com/apikey (botão de copiar ao lado da chave).');
  chamarIA_(k, 'Responda apenas: ok', [{ role: 'user', parts: [{ text: 'teste' }] }]);
  gravar_('IA', k);
  return { ok: true };
}
function chamarIA_(chave, sistema, conversa, tools) {
  const modelos = [prop_('IA_MODELO'), MODELO_IA, 'gemini-flash-latest', 'gemini-2.5-flash', 'gemini-2.0-flash', 'gemini-flash-lite-latest'].filter((m, i, a) => m && a.indexOf(m) === i);
  let erro;
  for (let i = 0; i < modelos.length; i++) {
    try { const t = chamarModelo_(modelos[i], chave, sistema, conversa, tools); if (prop_('IA_MODELO') !== modelos[i]) gravar_('IA_MODELO', modelos[i]); return t; }
    catch (x) { erro = x; if (!x.modelo) throw x; }
  }
  throw new Error('Nenhum modelo do Gemini respondeu: ' + erro.message);
}
/** Roda no editor para ver o erro exato: escolha testarIA e clique em Executar */
function testarIA() {
  const k = chaveIA_(); if (!k) throw new Error('Não tem chave salva. Cole em CHAVE_IA no começo do código ou ligue pelo painel.');
  console.log('Chave com ' + k.length + ' letras. Resposta: ' + chamarIA_(k, 'Responda em português.', [{ role: 'user', parts: [{ text: 'Diga: assistente funcionando' }] }]) + ' (modelo ' + prop_('IA_MODELO') + ')');
}
function chamarModelo_(modelo, chave, sistema, conversa, tools) {
  let r;
  const corpo = JSON.stringify(Object.assign({ system_instruction: { parts: [{ text: sistema }] }, contents: conversa, generationConfig: { temperature: 0.3, maxOutputTokens: 1200 } }, tools ? { tools: tools } : {}));
  const ir = noUrl => UrlFetchApp.fetch('https://generativelanguage.googleapis.com/v1beta/models/' + modelo + ':generateContent' + (noUrl ? '?key=' + encodeURIComponent(chave) : ''), {
    method: 'post', contentType: 'application/json', muteHttpExceptions: true, headers: noUrl ? {} : { 'x-goog-api-key': chave }, payload: corpo });
  try {
    r = ir(prop_('IA_JEITO') === 'url');
    if ([400, 401, 403].indexOf(r.getResponseCode()) >= 0 && /API.?key|credential|unauthenticated|permission/i.test(r.getContentText())) { // alguns tipos de chave só funcionam no endereço
      const r2 = ir(prop_('IA_JEITO') !== 'url'); if (r2.getResponseCode() < 400) gravar_('IA_JEITO', prop_('IA_JEITO') === 'url' ? 'cab' : 'url'); r = r2.getResponseCode() < 400 ? r2 : r;
    }
  } catch (x) { throw new Error('Não consegui falar com o assistente de IA (' + x.message + ').'); }
  let j = {}; try { j = JSON.parse(r.getContentText()); } catch (x) {}
  if (r.getResponseCode() >= 400) {
    const m = (j.error && j.error.message) || '';
    if (r.getResponseCode() === 404 || /not found|not supported|deprecated/i.test(m)) { const e = new Error(modelo + ': ' + (m || 'não existe')); e.modelo = true; throw e; }
    if (r.getResponseCode() === 403) throw new Error('O Google bloqueou a chave (' + (m || '403').slice(0, 200) + '). Crie outra em aistudio.google.com/apikey.');
    throw new Error(r.getResponseCode() === 429 ? 'O limite grátis do assistente acabou por agora. Tente daqui a pouco.' : /API.?key|credential|unauthenticated/i.test(m) ? 'A chave do assistente não foi aceita pelo Google (' + m.slice(0, 160) + '). Crie outra em aistudio.google.com/apikey e cole em Configurações.' : 'O assistente recusou: ' + (m || r.getResponseCode()));
  }
  const t = (((j.candidates || [])[0] || {}).content || {}).parts || [];
  if (tools) return t;
  return t.map(x => x.text || '').join('').trim() || 'Não tenho resposta para isso agora.';
}
/** O que o assistente sabe da rede: situação de cada RB agora + últimos acontecimentos */
function contextoIA_() {
  const r = resumo_({}, {}), ag = r.agora, n = v => v === '' || v == null ? null : v;
  const rbs = r.rbs.map(x => ({
    nome: x.nome, nomeNosComandos: x.chave, noAr: x.online, linksDeInternet: (x.links || []).map(l => l.nome + (l.ativa ? ' (em uso)' : '') + (l.up ? '' : ' CAÍDO')), clientes: x.clientes, foraHaMinutos: x.online ? 0 : Math.round((ag - x.ultimo) / MIN),
    modelo: x.modelo, routeros: x.versao, temAtualizacao: x.nova || null, ligadaHa: x.up || null,
    cpuPct: n(x.cpu), memoriaPct: n(x.mem), temperaturaC: n(x.temp), pingMs: n(x.lat), perdaPct: n(x.perda),
    downloadMbps: x.down == null || x.down === '' ? null : Math.round(x.down / 1e5) / 10, uploadMbps: x.sobe == null || x.sobe === '' ? null : Math.round(x.sobe / 1e5) / 10,
    aparelhos: n(x.ap), tempoNoAr30dias: x.disp == null ? null : Math.round(x.disp * 100) / 100 + '%',
    linkPrincipal: x.wan, usandoAgora: x.auto, contrato: x.link, ultimoTesteVelocidade: x.vel ? { quando: dh_(x.vel.t), mbps: Math.round(x.vel.bps / 1e5) / 10, pctDoContratado: x.vel.pct } : null,
    acimaDoLimite: x.altos, foraDoNormalParaOHorario: x.anom, alertasDeSaude: x.alertas,
    tuneisCaidos: x.portas.filter(p => p.tunel && !p.ativa && !p.desligada).map(p => p.nome),
    portasSemCabo: x.portas.filter(p => !p.tunel && !p.ativa && !p.desligada).map(p => p.nome).slice(0, 12),
    equipamentosVigiados: x.vig, quemMaisUsaHoje: (x.hoje || []).slice(0, 5),
    faltaMonitorar: (x.cob || []).filter(k => !k.ok).map(k => k.nome + ': ' + k.fazer),
    saude: x.saude ? { pools: x.saude.pools, fibra: x.saude.sfp, cabosComErro: (x.saude.err || []).filter(e => e.novos > 0) } : null
  }));
  const ev = eventos_({}).slice(0, 60).map(e => dh_(e.t) + ' | ' + e.rb + ' | ' + e.tipo + ' | ' + e.detalhe + (e.min === '' ? ' (ainda acontecendo)' : e.min ? ' (' + e.min + ' min)' : ''));
  return 'Agora: ' + dh_(ag, 'dd/MM/yyyy HH:mm') + '. Meta de tempo no ar: ' + r.meta + '%. Empresa: ' + (r.empresa || '-') + '. Matriz: ' + (r.matriz || '-') +
    '\n\nRBs (JSON):\n' + JSON.stringify(rbs) + '\n\nÚltimos acontecimentos (mais novo primeiro):\n' + (ev.join('\n') || 'nenhum');
}
function perguntarIA_(p, eu) {
  const k = chaveIA_(); if (!k) throw new Error('O assistente ainda não foi ligado. O admin coloca a chave em Configurações > Assistente de IA.');
  const pergunta = String(p.pergunta || '').trim().slice(0, 1500); if (!pergunta) throw new Error('Escreva a pergunta.');
  const c = CacheService.getScriptCache(), lim = 'ia_' + (eu && eu.login || 'tg') + '_' + Math.floor(Date.now() / 3600000), q = Number(c.get(lim) || 0);
  if (q >= 60) throw new Error('Muitas perguntas nesta hora. Tente daqui a pouco.'); c.put(lim, String(q + 1), 3700);
  const sistema = 'Você é o assistente do Monitor das RBs, um sistema que monitora roteadores MikroTik (RBs) de uma empresa. Responda SEMPRE em português do Brasil, simples e direto, para quem não é técnico. ' +
    'Use só os dados abaixo; se não estiver neles, diga que o sistema não tem essa informação. Nunca invente números. Quando sugerir algo para fazer na RB, dê o passo a passo curto e, se for comando de terminal RouterOS, mostre o comando exato. ' +
    (prop_('TGCMD') && eu && (eu.tg || (NIVEL[eu.papel] || 0) >= 2) ? 'Você PODE agir nas RBs com a ferramenta executar_acao. Use quando o usuário pedir uma ação ou quando for o jeito óbvio de responder (ex.: "como está a Cotia 2 agora" -> status; "a internet do EG está ruim" -> ping 8.8.8.8). Ações seguras (status, ping, velocidade, backup, tunel) acontecem na hora; as perigosas (reiniciar, porta_off, porta_on, bloquear, desbloquear) ficam esperando o sim de um administrador: avise isso. Nunca mande ação para mais de 3 RBs de uma vez. ' : '') +
    'Cada RB traz linksDeInternet (qual está em uso e quais caíram) e clientes (PPPoE/Hotspot online, caídos nas últimas 24 h e instáveis). Para um cliente específico, oriente a usar /cliente NOME no Telegram ou a busca do painel. ' +
    'Para ações à distância, lembre que existe o robô de comandos do Telegram: /rb NOME status | ping IP | reiniciar confirmo | tunel NOME | porta NOME desligar/ligar | bloquear IP | desbloquear IP | backup (NOME = nomeNosComandos, ou "todas" no status). ' +
    'Nunca peça nem repita senhas ou códigos de robô. Respostas curtas: no máximo 12 linhas, a não ser que peçam mais. Sem tabelas.\n\n' + contextoIA_();
  const hist = (Array.isArray(p.historico) ? p.historico : []).slice(-6).filter(h => h && h.t).map(h => ({ role: h.ia ? 'model' : 'user', parts: [{ text: String(h.t).slice(0, 2000) }] }));
  const conversa = hist.concat([{ role: 'user', parts: [{ text: pergunta }] }]);
  if (!prop_('TGCMD') || !(eu && (eu.tg || (NIVEL[eu.papel] || 0) >= 2))) return { resposta: chamarIA_(k, sistema, conversa) };
  const tools = [{ function_declarations: [{ name: 'executar_acao', description: 'Manda uma RB fazer uma ação agora e devolve o resultado.',
    parameters: { type: 'OBJECT', properties: { rb: { type: 'STRING', description: 'nomeNosComandos da RB (ou o nome)' }, acao: { type: 'STRING', enum: Object.keys(ACOES) }, detalhe: { type: 'STRING', description: 'IP para ping/bloquear/desbloquear, nome da porta ou túnel para tunel/porta_off/porta_on; vazio nas outras' } }, required: ['rb', 'acao'] } }] }];
  let partes = chamarIA_(k, sistema, conversa, tools);
  const chamadas = partes.filter(x => x.functionCall).slice(0, 3), conf = [], respostas = [];
  if (!chamadas.length) return { resposta: partes.map(x => x.text || '').join('').trim() || 'Não tenho resposta para isso agora.' };
  const quem = (eu && (eu.nome || eu.login)) || 'Telegram';
  chamadas.forEach(cx => {
    const a = cx.functionCall.args || {}, ac = String(a.acao || ''); let r;
    try {
      if (!ACOES[ac]) throw new Error('ação desconhecida');
      if (ACOES[ac].seguro) { const o = criarOrdem_(a.rb, ac, a.detalhe, 'IA, pedido de ' + quem, eu && eu.tg ? 'ia-telegram' : 'ia'), f = esperarOrdem_(o.oid, chamadas.length > 1 ? 15 : 25); r = { rb: o.rb, acao: o.nome, feito: !!f, ok: f ? f.ok : null, resultado: f ? f.res : 'enviado, a RB ainda não respondeu (faz em até 15 s)' }; }
      else { const c = pedirConfirmacao_(a.rb, ac, a.detalhe, quem); conf.push(c); r = { rb: c.rb, acao: c.nome, esperando_confirmacao: true, numero: c.cid }; }
    } catch (x) { r = { erro: x.message }; }
    respostas.push({ functionResponse: { name: 'executar_acao', response: r } });
  });
  let txt = '';
  try { const p2 = chamarIA_(k, sistema + '\n\nExplique o resultado em poucas linhas. Se algo ficou esperando confirmação, diga que precisa do sim de um administrador' + (eu && eu.tg ? ' respondendo "sim NÚMERO" aqui.' : ' no botão Confirmar.'), conversa.concat([{ role: 'model', parts: chamadas }, { role: 'user', parts: respostas }]), tools);
    txt = p2.map(x => x.text || '').join('').trim(); } catch (x) {}
  if (!txt) txt = respostas.map(r => { const v = r.functionResponse.response; return v.erro ? 'Não deu: ' + v.erro : v.esperando_confirmacao ? v.acao + ' na ' + v.rb + ': precisa do sim de um administrador (pedido ' + v.numero + ').' : v.acao + ' na ' + v.rb + ': ' + v.resultado; }).join('\n');
  return { resposta: txt, confirmar: conf.map(c => ({ cid: c.cid, texto: c.nome + (c.arg ? ' ' + c.arg : '') + ' na ' + c.rb })) };
}

/* ===================== LINKS DE INTERNET (Vivo, fibra, rádio...) ===================== */
/** Cada rota padrão ligada é um link. Nome = comentário da rota (ex.: "FIBRA: Vivo 1"); sem comentário, o gateway. */
function linksDaRota_(rotas) {
  const vistos = {}, o = [];
  rotas.forEach(r => {
    let nome = String(r.nome || '').trim() || 'rota via ' + r.gw, k = nome, i = 2;
    while (vistos[k]) k = nome + ' (' + i++ + ')';
    vistos[k] = 1; o.push({ nome: k, up: !r.inativa, ativa: r.ativa, dist: r.dist });
  });
  const at = o.filter(l => l.ativa).sort((a, b) => a.dist - b.dist)[0];
  o.forEach(l => { l.ativa = !!at && l === at; });
  return o.sort((a, b) => a.dist - b.dist);
}
function linksDe_(id) {
  const c = CacheService.getScriptCache(); let t = c.get('rt_' + id) || prop_('RT_' + id);
  try { return (JSON.parse(t) || {}).links || []; } catch (x) { return []; }
}
function linksApi_(p) { return linksDe_(String(p.id || '')); }

/** Chega a cada 10 s. Só avisa depois de 2 leituras iguais seguidas (20 s), para não avisar piscada. */
function rotasVivo_(c, id, rotas, agora) {
  const novos = linksDaRota_(rotas), sig = JSON.stringify(novos.map(l => [l.nome, l.up, l.ativa]));
  let st = null; try { st = JSON.parse(c.get('rt_' + id) || prop_('RT_' + id) || 'null'); } catch (x) {}
  if (!st) { st = { sig: sig, links: novos }; gravar_('RT_' + id, JSON.stringify(st)); c.put('rt_' + id, JSON.stringify(st), 21600); return; }
  if (st.sig === sig) { if (st.pend) { delete st.pend; c.put('rt_' + id, JSON.stringify(st), 21600); } return; }
  st.pend = st.pend && st.pend.sig === sig ? { sig: sig, n: st.pend.n + 1 } : { sig: sig, n: 1 };
  if (st.pend.n < 2) { c.put('rt_' + id, JSON.stringify(st), 21600); return; }
  const antes = {}; st.links.forEach(l => { antes[l.nome] = l; });
  const ativaAntes = st.links.find(l => l.ativa), ativaAgora = novos.find(l => l.ativa), avisos = [];
  const novo = { sig: sig, links: novos }; gravar_('RT_' + id, JSON.stringify(novo)); c.put('rt_' + id, JSON.stringify(novo), 21600);
  comTrava_(() => {
    const ss = planilha_(), ev = ss.getSheetByName('Eventos'), titulo = nomes_(ss)[id] || id;
    const usando = ativaAgora ? ' A internet está saindo pelo ' + ativaAgora.nome + '.' : ' Nenhum outro link assumiu.';
    novos.forEach(l => {
      const a = antes[l.nome]; if (!a || a.up === l.up) return;
      if (!l.up) { novoEvento_(ev, agora, id, 'linkcaiu', l.nome, 'O link ' + l.nome + ' caiu.' + usando, ''); avisos.push(['🔴 ' + titulo + ': link ' + l.nome + ' CAIU', 'O link ' + l.nome + ' parou de funcionar.' + usando + (ativaAgora ? ' A RB continua no ar, mas sem reserva se este cair também.' : ''), 'mau']); }
      else { fecharEvento_(ev, id, 'linkcaiu', l.nome, agora, ''); avisos.push(['🟢 ' + titulo + ': link ' + l.nome + ' VOLTOU', 'O link ' + l.nome + ' está funcionando de novo.', 'bom']); }
    });
    if (ativaAntes && ativaAgora && ativaAntes.nome !== ativaAgora.nome) {
      const txt = 'A internet saiu do ' + ativaAntes.nome + ' e foi para o ' + ativaAgora.nome;
      novoEvento_(ev, agora, id, 'link', ativaAgora.nome, txt, '');
      avisos.push(['🟡 ' + titulo + ' trocou de link', txt + '.', 'meio']);
    }
  });
  avisar_(avisos);
}
function textoLinks_() {
  const ss = planilha_(), l = listar_(ss.getSheetByName('RBs')).map(r => {
    const k = linksDe_(r.id);
    return (r.apelido || r.nome) + ':\n' + (k.length ? k.map(x => '   ' + (x.up ? (x.ativa ? '🟢 ' : '⚪ ') : '🔴 ') + x.nome + (x.ativa ? ' (em uso)' : x.up ? ' (reserva, ok)' : ' (CAÍDO)')).join('\n') : '   sem dados (cole o código novo na RB)');
  });
  return l.join('\n') || 'Nenhuma RB cadastrada.';
}

/* ===================== CLIENTES (PPPoE e Hotspot) ===================== */
/** A cada 10 s: se muitos clientes PPPoE caem de uma vez, avisa na hora (falha de OLT, rádio, energia no POP...) */
function massaVivo_(c, id, n, agora) {
  if (isNaN(n)) return;
  let h = []; try { h = JSON.parse(c.get('pch_' + id) || '[]'); } catch (x) {}
  h = h.filter(x => agora - x[0] < 3 * MIN).concat([[agora, n]]); c.put('pch_' + id, JSON.stringify(h.slice(-20)), 21600);
  const max = Math.max(...h.map(x => x[1]));
  if (max >= 5 && max - n >= Math.max(5, Math.ceil(max * 0.3)) && !c.get('massa_' + id)) {
    c.put('massa_' + id, String(agora), 900);
    const ss = planilha_(), titulo = nomes_(ss)[id] || id, txt = (max - n) + ' clientes PPPoE caíram de uma vez (de ' + max + ' para ' + n + ' conectados)';
    comTrava_(() => novoEvento_(ss.getSheetByName('Eventos'), agora, id, 'massa', 'clientes', txt, 1));
    avisar_([['🚨 ' + titulo + ': QUEDA EM MASSA de clientes', txt + '. Pode ser OLT, rádio, switch ou energia no POP. Veja quem caiu com /offline no Telegram.', 'mau']]);
  }
}
/** A cada 5 minutos: lista completa. Marca quem caiu, quem voltou e quem está instável. */
function registrarClientes_(ss, c, id, d, agora, avisos) {
  const rb = listar_(ss.getSheetByName('RBs')).find(x => x.id === id); if (!rb) return;
  const titulo = rb.apelido || rb.nome, nova = !ss.getSheetByName('C_' + id), a = aba_(ss, 'C_' + id, CAB_CLI), n = a.getLastRow() - 1;
  const linhas = n > 0 ? a.getRange(2, 1, n, CAB_CLI.length).getValues() : [], idx = {}, dia = dh_(agora, 'yyyy-MM-dd'), ev = ss.getSheetByName('Eventos');
  linhas.forEach((l, i) => { idx[l[1] + '|' + l[0]] = i; });
  const agoraOn = {}; let caiu = 0, onAntes = 0;
  linhas.forEach(l => { if (l[4] === 'online') onAntes++; });
  d.cli.forEach(x => {
    const k = x.tipo + '|' + x.nome; agoraOn[k] = 1;
    const desde = agora - segundos_(x.up) * 1000;
    if (idx[k] == null) { idx[k] = linhas.length; linhas.push([x.nome, x.tipo, x.ip, x.mac, 'online', desde, agora, 0, dia, '']); if (!nova) novoEvento_(ev, agora, id, 'cliente', x.nome, 'Cliente novo conectou (' + x.tipo + ', IP ' + x.ip + ')', 1); return; }
    const l = linhas[idx[k]];
    if (l[8] !== dia) { l[7] = 0; l[8] = dia; l[9] = ''; }
    if (l[4] !== 'online') fecharEvento_(ev, id, 'cliente', x.nome, agora, '');
    else if (Number(l[5]) && desde > Number(l[5]) + 60000) { // reconectou entre duas leituras: também é uma queda
      l[7] = Number(l[7]) + 1; novoEvento_(ev, Number(l[6]) || agora, id, 'cliente', x.nome, 'Caiu e voltou sozinho', Math.max(1, Math.round((desde - (Number(l[6]) || desde)) / MIN)));
    }
    l[2] = x.ip; l[3] = x.mac; l[4] = 'online'; l[5] = desde; l[6] = agora;
  });
  linhas.forEach(l => {
    if (agoraOn[l[1] + '|' + l[0]] || l[4] !== 'online') return;
    l[4] = 'offline'; caiu++;
    if (l[8] !== dia) { l[7] = 0; l[8] = dia; l[9] = ''; }
    l[7] = Number(l[7]) + 1;
    novoEvento_(ev, Number(l[6]) || agora, id, 'cliente', String(l[0]), 'Desconectou (' + l[1] + ', IP ' + l[2] + ')', '');
  });
  // Cliente instável: 5 quedas no dia, avisa uma vez
  const inst = linhas.filter(l => l[8] === dia && Number(l[7]) >= 5 && l[9] !== dia);
  inst.forEach(l => { l[9] = dia; });
  if (inst.length) avisos.push(['🟡 ' + titulo + ': ' + (inst.length === 1 ? 'cliente instável' : inst.length + ' clientes instáveis'), inst.slice(0, 10).map(l => l[0] + ' caiu ' + l[7] + ' vezes hoje').join('\n') + '. Pode ser cabo, ONU, rádio ou roteador do cliente.', 'meio']);
  // Queda em massa (para quem não tem o sinal de 10 s ou é Hotspot)
  if (!nova && onAntes >= 5 && caiu >= Math.max(5, Math.ceil(onAntes * 0.3)) && !c.get('massa_' + id)) {
    c.put('massa_' + id, String(agora), 900);
    novoEvento_(ev, agora, id, 'massa', 'clientes', caiu + ' clientes caíram ao mesmo tempo (eram ' + onAntes + ' conectados)', 1);
    avisos.push(['🚨 ' + titulo + ': QUEDA EM MASSA de clientes', caiu + ' de ' + onAntes + ' clientes caíram ao mesmo tempo. Pode ser OLT, rádio, switch ou energia no POP.', 'mau']);
  }
  if (linhas.length) a.getRange(2, 1, linhas.length, CAB_CLI.length).setValues(linhas.map(l => [limpo_(l[0]), l[1], limpo_(l[2]), limpo_(l[3]), l[4], l[5], l[6], l[7], l[8], l[9]]));
  c.put('cliT_' + id, String(agora), 21600);
}
function lerClientes_(ss, id) {
  const a = ss.getSheetByName('C_' + id), n = a ? a.getLastRow() - 1 : 0;
  return n < 1 ? [] : a.getRange(2, 1, n, CAB_CLI.length).getValues().map(l => ({ nome: String(l[0]), tipo: l[1], ip: String(l[2]), mac: String(l[3]), online: l[4] === 'online', desde: Number(l[5]) || 0, ultimo: Number(l[6]) || 0, quedasHoje: l[8] === dh_(Date.now(), 'yyyy-MM-dd') ? Number(l[7]) || 0 : 0 }));
}
function clientes_(p) { return lerClientes_(planilha_(), String(p.id || '')).sort((a, b) => a.online - b.online || b.quedasHoje - a.quedasHoje || a.nome.localeCompare(b.nome)); }
function resumoClientes_(ss, id) {
  const l = lerClientes_(ss, id); if (!l.length) return null;
  const off = l.filter(x => !x.online && Date.now() - x.ultimo < 1440 * MIN);
  return { online: l.filter(x => x.online).length, total: l.length, caidos24h: off.length, caidos: off.slice(0, 15).map(x => x.nome), instaveis: l.filter(x => x.quedasHoje >= 3).sort((a, b) => b.quedasHoje - a.quedasHoje).slice(0, 10).map(x => x.nome + ' (' + x.quedasHoje + ' quedas hoje)') };
}
function acharCliente_(q) {
  const t = norm_(q).trim(), ss = planilha_(), o = [];
  if (t.length < 2) return o;
  listar_(ss.getSheetByName('RBs')).forEach(r => lerClientes_(ss, r.id).forEach(x => {
    if (norm_(x.nome + ' ' + x.ip + ' ' + x.mac).indexOf(t) >= 0) o.push(Object.assign(x, { rb: r.apelido || r.nome }));
  }));
  return o.sort((a, b) => b.ultimo - a.ultimo);
}
function textoCliente_(x) {
  return (x.online ? '🟢 ' : '🔴 ') + x.nome + ' (' + x.tipo + ') · ' + x.rb + '\n' +
    (x.online ? 'Online há ' + dur_((Date.now() - x.desde) / MIN) + ' · IP ' + x.ip : 'OFFLINE desde ' + dh_(x.ultimo) + ' · último IP ' + x.ip) +
    (x.mac ? ' · ' + x.mac : '') + (x.quedasHoje ? '\nCaiu ' + x.quedasHoje + ' vez(es) hoje' : '');
}
function clientesOffline_(horas) {
  const ss = planilha_(), o = [], de = Date.now() - horas * 60 * MIN;
  listar_(ss.getSheetByName('RBs')).forEach(r => lerClientes_(ss, r.id).forEach(x => { if (!x.online && x.ultimo >= de) o.push(Object.assign(x, { rb: r.apelido || r.nome })); }));
  return o.sort((a, b) => b.ultimo - a.ultimo);
}


/* ===================== VIGIA RIGOROSA (a cada 5 minutos) ===================== */
function vigiaRigorosa_() {
  const c = CacheService.getScriptCache(); if (c.get('vigia_t')) return; c.put('vigia_t', '1', 280);
  const ss = planilha_(), avisos = [];
  lembretes_(ss, c, avisos);
  enviosParados_(ss, c, avisos);
  avisar_(avisos);
}
/** Problema que continua aberto: lembra em 15 e 30 minutos, 1, 2, 4, 8, 12 e 24 horas */
function lembretes_(ss, c, avisos) {
  const a = ss.getSheetByName('Eventos'), ult = a.getLastRow(); if (ult < 2) return;
  const ini = Math.max(2, ult - 1999), v = a.getRange(ini, 1, ult - ini + 1, 6).getValues(), nomes = nomes_(ss), agora = Date.now();
  const N = { queda: ['🔴', 'continua FORA DO AR'], linkcaiu: ['🔴', 'continua caído'], tunel: ['🔴', 'continua caído'], equip: ['🔴', 'continua parado'], lento: ['🐢', 'internet continua lenta'], limite: ['🟡', 'continua acima do limite'] };
  v.forEach(l => {
    const t = N[l[2]]; if (!t || l[5] !== '' || !nomes[l[1]]) return;
    const min = Math.floor((agora - Number(l[0])) / MIN); if (min < LEMBRETES_MIN[0] || min > LEMBRETES_MIN[LEMBRETES_MIN.length - 1] + 60) return;
    const k = 'lem_' + hs_(String(l[0]) + l[1] + l[2] + l[3]), feito = Number(c.get(k) || 0), marco = LEMBRETES_MIN.filter(m => m <= min).pop();
    c.put(k, String(Math.max(feito, marco)), 21600); // renova sempre, para não repetir o mesmo lembrete
    if (marco <= feito) return;
    const alvo = String(l[3]).replace(/^'/, ''), quem = l[2] === 'queda' ? '' : (l[2] === 'tunel' ? 'túnel ' : l[2] === 'linkcaiu' ? 'link ' : '') + alvo + ' ';
    avisos.push([t[0] + ' ' + nomes[l[1]] + ': ' + quem + t[1] + ' há ' + dur_(min), String(l[4]).replace(/^'/, '') + (l[2] === 'queda' ? (/[.!]$/.test(String(l[4])) ? '' : '.') + ' Ninguém resolveu ainda: verifique energia, nobreak e o link da unidade.' : ''), 'mau']);
  });
}
/** A RB está no ar (sinal de 10 s chegando), mas uma das outras partes parou de chegar */
function enviosParados_(ss, c, avisos) {
  const agora = Date.now();
  listar_(ss.getSheetByName('RBs')).forEach(r => {
    if (agora - (Number(c.get('v_' + r.id)) || 0) > MINUTOS_SEM_SINAL * MIN) return; // fora do ar: já tem aviso próprio
    const titulo = r.apelido || r.nome, cliT = Number(c.get('cliT_' + r.id) || 0), lt = Number(c.get('lt_' + r.id) || 0);
    [['rel', r.ultimo && agora - r.ultimo > 15 * MIN, 'parou de mandar o relatório completo (CPU, portas, aparelhos) há ' + dur_((agora - r.ultimo) / MIN), 'Na RB, rode: /system script run monitor-rb   e veja se aparece erro. Se não resolver, cole o código de Adicionar RB de novo.'],
     ['cli', cliT && agora - cliT > 15 * MIN, 'parou de mandar a lista de clientes há ' + dur_((agora - cliT) / MIN), 'Na RB, rode: /system script run monitor-rb'],
     ['log', lt && agora - lt > 10 * MIN, 'parou de mandar o registro (log) há ' + dur_((agora - lt) / MIN), 'Na RB, rode: /system script run monitor-log']].forEach(x => {
      const k = 'parou_' + x[0] + '_' + r.id;
      if (!x[1]) { c.remove(k); return; }
      if (c.get(k)) return; c.put(k, '1', 21600);
      avisos.push(['🟡 ' + titulo + ': ' + x[2].split(' há ')[0].replace('parou', 'PAROU'), 'A RB está no ar, mas ' + x[2] + '. Enquanto isso, essa parte não está sendo vigiada. ' + x[3], 'meio']);
    });
  });
}


/* ===================== RELATÓRIO: CADA LINK DE INTERNET SEPARADO ===================== */
function linksRel_(ss, rel, ini, fim, agora) {
  const a = ss.getSheetByName('Eventos'), n = a.getLastRow() - 1, ev = n > 0 ? a.getRange(2, 1, n, 6).getValues() : [], ate = Math.min(fim, agora), o = [];
  rel.forEach(r => {
    const atual = {}; linksDe_(r.id).forEach(l => { atual[l.nome] = l; });
    const nomes = Object.keys(atual);
    ev.forEach(l => { const k = String(l[3]).replace(/^'/, ''); if (l[1] === r.id && (l[2] === 'linkcaiu' || l[2] === 'link') && k && nomes.indexOf(k) < 0) nomes.push(k); });
    nomes.forEach(nome => {
      let quedas = 0, fora = 0, maior = 0, assumiu = 0;
      ev.forEach(l => {
        if (l[1] !== r.id || String(l[3]).replace(/^'/, '') !== nome) return;
        const t = Number(l[0]);
        if (l[2] === 'link' && t >= ini && t < fim) assumiu++;
        if (l[2] !== 'linkcaiu') return;
        const s0 = Math.max(t, ini), s1 = Math.min(l[5] === '' ? agora : t + l[5] * MIN, ate);
        if (s1 > s0) { quedas++; fora += s1 - s0; maior = Math.max(maior, s1 - s0); }
      });
      const x = atual[nome], tot = Math.max(1, ate - ini);
      o.push({ rb: r.nome, link: nome, disp: Math.max(0, 100 - fora / tot * 100), quedas: quedas, fora: Math.round(fora / MIN), maior: Math.round(maior / MIN), assumiu: assumiu,
        agora: !x ? '<span class="s">sem dados</span>' : !x.up ? '<span style="color:#d7303f;font-weight:bold">caído</span>' : x.ativa ? '<span style="color:#0e9f5f;font-weight:bold">em uso</span>' : 'reserva' });
    });
  });
  return o;
}
