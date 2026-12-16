/**
 * GER·CONTROL — Módulo de Abastecimento de Veículos
 *
 * O motorista fotografa a nota/cupom fiscal no celular, o Google Drive faz o OCR,
 * o sistema preenche os campos, o motorista confere, informa o km e salva.
 *
 * Requisitos:
 *  - Serviço avançado "Drive API" (v3) ativado no projeto (identificador: Drive).
 *  - Abas "Abastecimentos" e "Veiculos" na planilha GER·CONTROL.
 */

const AB_PLANILHA_ID = '1Y7Zq1Voipeh-crRaNXml9YbT2fgO3zYEkm3GHSSdfuo';
const AB_ABA = 'Abastecimentos';
const AB_ABA_VEICULOS = 'Veiculos';
const AB_PASTA_FOTOS = 'GER-CONTROL - Notas de Abastecimento';
const AB_FUSO = 'America/Sao_Paulo';

// Colunas da aba Abastecimentos (1 = A)
const AB_COL = {
  ID: 1, DATA: 2, VEICULO: 3, PLACA: 4, MOTORISTA: 5, UNIDADE: 6, COMBUSTIVEL: 7,
  LITROS: 8, PRECO: 9, /* 10 = Valor total (fórmula) */ KM: 11, /* 12 = Km rodados, 13 = Consumo (fórmulas) */
  POSTO: 14, NOTA: 15, FOTO: 16, OBS: 17, REG_POR: 18, REG_EM: 19,
};

/* ------------------------------------------------------------------ */
/* Página                                                              */
/* ------------------------------------------------------------------ */

/**
 * Devolve a tela de abastecimento. Chame a partir do doGet do app, por exemplo:
 *   if (e && e.parameter && e.parameter.page === 'abastecimento') return abastecimentoPage();
 * Ou, se este for um projeto separado, renomeie para doGet.
 */
function abastecimentoPage() {
  return HtmlService.createHtmlOutputFromFile('Abastecimento')
    .setTitle('Abastecimento · GER·CONTROL')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}

/* ------------------------------------------------------------------ */
/* Dados auxiliares                                                    */
/* ------------------------------------------------------------------ */

function abPlanilha_() {
  return SpreadsheetApp.openById(AB_PLANILHA_ID);
}

/** Lista os veículos ativos da aba Veiculos (Placa, Veículo, Unidade, Combustível padrão, Ativo). */
function abListarVeiculos() {
  const sh = abPlanilha_().getSheetByName(AB_ABA_VEICULOS);
  if (!sh || sh.getLastRow() < 2) return [];
  const kms = abKmMaximos_();
  return sh.getRange(2, 1, sh.getLastRow() - 1, 5).getValues()
    .filter(r => String(r[0]).trim() && String(r[4]).trim().toUpperCase() !== 'NÃO')
    .map(r => {
      const placa = String(r[0]).trim().toUpperCase();
      return {
        placa: placa,
        veiculo: String(r[1]).trim(),
        unidade: String(r[2]).trim(),
        combustivel: String(r[3]).trim(),
        ultimoKm: kms[placa] !== undefined ? kms[placa] : null,
      };
    });
}

/** Maior km já lançado por placa: { 'ABC1D23': 123456, ... } */
function abKmMaximos_() {
  const sh = abPlanilha_().getSheetByName(AB_ABA);
  const n = abUltimaLinha_(sh) - 1;
  const max = {};
  if (n < 1) return max;
  const dados = sh.getRange(2, AB_COL.PLACA, n, AB_COL.KM - AB_COL.PLACA + 1).getValues();
  dados.forEach(r => {
    const placa = String(r[0]).trim().toUpperCase();
    const km = Number(r[AB_COL.KM - AB_COL.PLACA]);
    if (placa && r[AB_COL.KM - AB_COL.PLACA] !== '' && !isNaN(km) && (max[placa] === undefined || km > max[placa])) max[placa] = km;
  });
  return max;
}

function abUltimoKm_(placa) {
  const v = abKmMaximos_()[placa];
  return v === undefined ? null : v;
}

/**
 * Última linha com ID preenchido. Não usar getLastRow(): a coluna "Km rodados"
 * tem fórmula até a linha 1000, o que faria o appendRow cair no fim da aba.
 */
function abUltimaLinha_(sh) {
  const ids = sh.getRange(1, AB_COL.ID, sh.getMaxRows(), 1).getValues();
  for (let i = ids.length - 1; i >= 0; i--) {
    if (String(ids[i][0]).trim()) return i + 1;
  }
  return 1;
}

function abPasta_() {
  const it = DriveApp.getFoldersByName(AB_PASTA_FOTOS);
  return it.hasNext() ? it.next() : DriveApp.createFolder(AB_PASTA_FOTOS);
}

/* ------------------------------------------------------------------ */
/* Leitura da nota (OCR)                                               */
/* ------------------------------------------------------------------ */

/**
 * Recebe a foto (base64) do celular, guarda no Drive, faz OCR e tenta extrair os campos.
 * @return {{fotoUrl, data, posto, combustivel, litros, preco, total, nota, km, textoLido, avisos}}
 */
function abLerNota(base64, mimeType, placa) {
  const agora = Utilities.formatDate(new Date(), AB_FUSO, 'yyyyMMdd-HHmmss');
  const nome = 'nota-' + (placa || 'sem-placa') + '-' + agora + '.jpg';
  const blob = Utilities.newBlob(Utilities.base64Decode(base64), mimeType || 'image/jpeg', nome);
  const foto = abPasta_().createFile(blob);

  let texto = '';
  const avisos = [];
  try {
    // Converter a imagem em Google Docs faz o Drive rodar o OCR.
    const doc = Drive.Files.create(
      { name: 'ocr-tmp-' + agora, mimeType: 'application/vnd.google-apps.document' },
      blob,
      { ocrLanguage: 'pt' }
    );
    texto = DocumentApp.openById(doc.id).getBody().getText();
    DriveApp.getFileById(doc.id).setTrashed(true);
  } catch (err) {
    avisos.push('Não consegui ler a foto automaticamente (' + err.message + '). Preencha os campos à mão.');
  }

  const dados = abInterpretarNota_(texto);
  dados.fotoUrl = foto.getUrl();
  dados.textoLido = texto.slice(0, 4000);
  dados.avisos = avisos.concat(dados.avisos || []);
  return dados;
}

/** Converte "1.234,56" / "25,431" / "6.19" em número. */
function abNum_(s) {
  if (s === null || s === undefined) return null;
  s = String(s).trim();
  if (/,\d+$/.test(s)) s = s.replace(/\./g, '').replace(',', '.');
  const n = parseFloat(s);
  return isNaN(n) ? null : n;
}

/** Extrai os campos do texto de uma NFC-e / cupom de posto. Exposto para testes. */
function abInterpretarNota_(texto) {
  const t = String(texto || '').replace(/\r/g, '');
  const T = t.toUpperCase();
  const linhas = t.split('\n').map(l => l.trim()).filter(Boolean);
  const out = { data: null, posto: null, combustivel: null, litros: null, preco: null, total: null, nota: null, km: null, avisos: [] };
  if (!t.trim()) return out;

  // Data de emissão
  const mData = T.match(/(?:EMISS[AÃ]O|DATA)[^\d]{0,15}(\d{2}\/\d{2}\/\d{4})/) || T.match(/(\d{2}\/\d{2}\/\d{4})/);
  if (mData) {
    const [d, m, a] = mData[1].split('/');
    out.data = a + '-' + m + '-' + d; // formato do <input type="date">
  }

  // Posto: primeira linha "de texto" do cabeçalho
  out.posto = linhas.slice(0, 6).find(l =>
    /[A-ZÀ-Ú]{3,}/i.test(l) && !/CNPJ|CPF|DOCUMENTO|NFC|CUPOM|DANFE|ENDERE|RUA|AV\.|IE[: ]/i.test(l)
  ) || null;

  // Combustível (ordem importa: S10 antes de Diesel, Etanol/Álcool antes de Gasolina aditivada etc.)
  const combs = [
    [/DIESEL\s*S-?10/, 'Diesel S10'],
    [/DIESEL/, 'Diesel'],
    [/ETANOL|[AÁ]LCOOL|HIDRATADO/, 'Etanol'],
    [/GNV|G[AÁ]S\s*NATURAL/, 'GNV'],
    [/GASOLINA|GAS\.?\s*(COMUM|ADIT|C\b)/, 'Gasolina'],
  ];
  for (const [re, nome] of combs) { if (re.test(T)) { out.combustivel = nome; break; } }

  // Litros: "25,431 L" / "25,431 LT" / "QTDE 25,431"
  const mLitros = T.match(/(\d{1,3}[.,]\d{2,3})\s*(?:L\b|LT\b|LTS\b|LITROS?\b)/)
    || T.match(/QT[DE]{0,2}\.?\s*:?\s*(\d{1,3}[.,]\d{2,3})/);
  if (mLitros) out.litros = abNum_(mLitros[1]);

  // Preço por litro: "X 6,199" / "VL UNIT 6,199" / "PREÇO 6,199"
  const mPreco = T.match(/\bX\s*R?\$?\s*(\d{1,2}[.,]\d{2,3})/)
    || T.match(/(?:VL\.?\s*UNIT\.?|VALOR\s*UNIT[AÁ]RIO|PRE[CÇ]O(?:\s*\/\s*L)?)\s*:?\s*R?\$?\s*(\d{1,2}[.,]\d{2,3})/);
  if (mPreco) out.preco = abNum_(mPreco[1]);

  // Valor total pago
  const mTotal = T.match(/VALOR\s*(?:A\s*PAGAR|TOTAL|PAGO)\s*(?:R\$)?\s*:?\s*(\d{1,3}(?:\.\d{3})*,\d{2}|\d+[.,]\d{2})/)
    || T.match(/TOTAL\s*(?:R\$)?\s*:?\s*(\d{1,3}(?:\.\d{3})*,\d{2}|\d+[.,]\d{2})/);
  if (mTotal) out.total = abNum_(mTotal[1]);

  // Número da NFC-e / cupom
  const mNota = T.match(/NFC-?E[ \t]*N[º°O.]*[ \t]*:?[ \t]*(\d{1,9})/)
    || T.match(/(?:\bCOO|N[º°][ \t]*DO[ \t]*CUPOM|CUPOM[ \t]*N[º°O.]*)[ \t]*:?[ \t]*(\d{3,9})/);
  if (mNota) out.nota = mNota[1].replace(/^0+/, '') || mNota[1];

  // Alguns postos imprimem o km informado
  const mKm = T.match(/\bK(?:M|ILOMETRAGEM)\b\s*:?\s*(\d{3,7})/);
  if (mKm) out.km = parseInt(mKm[1], 10);

  // Completa o que faltar a partir dos outros dois valores
  if (out.litros && out.total && !out.preco) out.preco = Math.round(out.total / out.litros * 1000) / 1000;
  if (out.preco && out.total && !out.litros) out.litros = Math.round(out.total / out.preco * 1000) / 1000;
  if (out.litros && out.preco && !out.total) out.total = Math.round(out.litros * out.preco * 100) / 100;

  // Conferência: litros × preço deve bater com o total (tolerância de 2%)
  if (out.litros && out.preco && out.total) {
    const calc = out.litros * out.preco;
    if (Math.abs(calc - out.total) / out.total > 0.02) {
      out.avisos.push('Litros × preço (R$ ' + calc.toFixed(2) + ') não bate com o total lido (R$ ' + out.total.toFixed(2) + '). Confira.');
    }
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Gravação                                                            */
/* ------------------------------------------------------------------ */

/**
 * Grava um abastecimento. Campos esperados em d:
 * placa, data (yyyy-mm-dd), motorista, combustivel, litros, preco, km, posto, nota, fotoUrl, obs
 */
function abSalvar(d) {
  d = d || {};
  const placa = String(d.placa || '').trim().toUpperCase();
  const litros = abNum_(d.litros);
  const preco = abNum_(d.preco);
  const km = parseInt(String(d.km || '').replace(/\D/g, ''), 10);
  const motorista = String(d.motorista || '').trim();

  const faltando = [];
  if (!placa) faltando.push('veículo');
  if (!d.data) faltando.push('data');
  if (!motorista) faltando.push('motorista');
  if (!litros || litros <= 0) faltando.push('litros');
  if (!preco || preco <= 0) faltando.push('preço por litro');
  if (!km || km <= 0) faltando.push('km');
  if (faltando.length) throw new Error('Preencha: ' + faltando.join(', ') + '.');

  const veiculo = abListarVeiculos().find(v => v.placa === placa) || { veiculo: '', unidade: '' };

  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const ultimoKm = abUltimoKm_(placa);
    if (ultimoKm !== null && km < ultimoKm && !d.confirmarKmMenor) {
      throw new Error('KM_MENOR:' + ultimoKm);
    }

    const sh = abPlanilha_().getSheetByName(AB_ABA);
    const linha = abUltimaLinha_(sh) + 1;
    if (linha > sh.getMaxRows()) sh.insertRowsAfter(sh.getMaxRows(), 100);

    const agora = new Date();
    const id = 'AB-' + Utilities.formatDate(agora, AB_FUSO, 'yyMMddHHmmss') + '-' + Math.floor(100 + Math.random() * 900);
    const [a, m, dia] = String(d.data).split('-').map(Number);
    const registradoPor = Session.getActiveUser().getEmail() || motorista;

    // A:I (sem tocar na coluna J, que é fórmula)
    sh.getRange(linha, AB_COL.ID, 1, 9).setValues([[
      id, new Date(a, m - 1, dia), veiculo.veiculo, placa, motorista, veiculo.unidade,
      d.combustivel || veiculo.combustivel || '', litros, preco,
    ]]);
    // K (km) — L e M são fórmulas
    sh.getRange(linha, AB_COL.KM).setValue(km);
    // N:S
    sh.getRange(linha, AB_COL.POSTO, 1, 6).setValues([[
      d.posto || '', d.nota || '', d.fotoUrl || '', d.obs || '', registradoPor, agora,
    ]]);
    SpreadsheetApp.flush();

    return { id: id, linha: linha, total: Math.round(litros * preco * 100) / 100, kmRodados: ultimoKm !== null ? km - ultimoKm : null };
  } finally {
    lock.releaseLock();
  }
}

/* ------------------------------------------------------------------ */
/* Teste rápido do leitor (rode no editor e veja o log)                */
/* ------------------------------------------------------------------ */

function abTestarLeitor() {
  const exemplo = [
    'AUTO POSTO EXEMPLO LTDA',
    'CNPJ: 00.000.000/0001-00',
    'Documento Auxiliar da Nota Fiscal de Consumidor Eletrônica',
    '001 GASOLINA COMUM 25,431 LT X 6,190 157,42',
    'Qtd. total de itens 1',
    'Valor a pagar R$ 157,42',
    'NFC-e nº 000123456 Série 001 Emissão 16/12/2026 14:22:10',
  ].join('\n');
  Logger.log(JSON.stringify(abInterpretarNota_(exemplo), null, 2));
}
