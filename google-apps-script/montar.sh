#!/bin/sh
# Junta Codigo.gs + Estoque.gs + Index.html num arquivo só (para colar no Apps Script).
cd "$(dirname "$0")"
{ cat COMO-INSTALAR.txt; cat Codigo.gs; printf '\n'; cat Estoque.gs; printf '\n/* ============================== Tela (gerada de Index.html) ============================== */\nfunction paginaHtml_() {\n  return `'; sed 's/\\/\\\\/g' Index.html; printf '`;\n}\n'; } > ProvedorIA-completo.gs
