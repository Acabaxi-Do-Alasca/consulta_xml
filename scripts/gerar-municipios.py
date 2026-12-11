# Gera src/VisualizadorXml/wwwroot/municipios.js a partir do Anexo A da NFS-e nacional (planilha .xlsx do gov.br/nfse).
# Uso: python -I scripts/gerar-municipios.py <anexo-a.xlsx> src/VisualizadorXml/wwwroot/municipios.js   (requer openpyxl)
import sys, json, re, openpyxl

wb = openpyxl.load_workbook(sys.argv[1], read_only=True)
m = {}
for r in wb['TAB.MUN_IBGE'].iter_rows(min_row=2, values_only=True):
    cod, nome = str(r[3] or '').strip(), str(r[2] or '').strip()
    if re.fullmatch(r'\d{7}', cod) and nome:
        m[cod] = nome
p = {}
for r in wb.worksheets[1].iter_rows(min_row=2, values_only=True):
    if r[0] and r[1] and re.fullmatch(r'[A-Z]{2}', str(r[0]).strip()):
        p[str(r[0]).strip()] = str(r[1]).strip()

cab = ("'use strict';\n"
       "// Municípios (código IBGE -> nome) e países (ISO 2), do Anexo A da documentação oficial da NFS-e nacional"
       " (v1.00, 10/12/2025).\n")
with open(sys.argv[2], 'w', encoding='utf-8', newline='\n') as f:
    f.write(cab)
    f.write('window.MUNICIPIOS_IBGE = ' + json.dumps(m, ensure_ascii=False, separators=(',', ':')) + ';\n')
    f.write('window.PAISES_ISO2 = ' + json.dumps(p, ensure_ascii=False, separators=(',', ':')) + ';\n')
print(len(m), 'municipios,', len(p), 'paises |', m.get('3550308'), '|', m.get('3106200'), '|', p.get('BR'))
