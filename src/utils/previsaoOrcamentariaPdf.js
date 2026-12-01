// src/utils/previsaoOrcamentariaPdf.js
// Motor de cálculo automático da Previsão Orçamentária Anual (2027) por residencial
// e gerador de Relatório Executivo em PDF pronto para Assembleia Geral Ordinária (AGO).

import { jsPDF } from 'jspdf'
import autoTable from 'jspdf-autotable'

export const GRUPOS_ORCAMENTARIOS_PADRAO = [
  {
    id: 'pessoal',
    nome: 'Pessoal, Folha & Encargos',
    chaveReajuste: 'pessoal',
    reajustePadrao: 6.5,
    keywords: [
      'pessoal', 'salár', 'salar', 'folha', 'inss', 'fgts', 'férias', 'ferias',
      '13º', '13o', 'decimo', 'décimo', 'vale', 'porteiro', 'zelador', 'faxin',
      'funcionár', 'funcionar', 'rh', 'encargo', 'sindicato', 'rescis', 'holerite',
      'benefício', 'beneficio', 'estagiár', 'estagiar', 'trabalh'
    ]
  },
  {
    id: 'concessionarias',
    nome: 'Concessionárias (Água, Energia & Gás)',
    chaveReajuste: 'concessionarias',
    reajustePadrao: 6.0,
    keywords: [
      'água', 'agua', 'cagepa', 'luz', 'energisa', 'energia', 'elétric', 'eletric',
      'gás', 'gas', 'internet', 'telef', 'consumo', 'esgoto', 'saneamento', 'coelba', 'celpe'
    ]
  },
  {
    id: 'manutencao',
    nome: 'Manutenção, Elevadores & Conservação',
    chaveReajuste: 'manutencao',
    reajustePadrao: 5.5,
    keywords: [
      'manuten', 'elevador', 'bomba', 'jardim', 'jardin', 'piscina', 'limpeza',
      'material', 'suprimento', 'pintura', 'hidráulic', 'hidraulic', 'dedetiz',
      'reforma', 'obra', 'conserto', 'reparo', 'portão', 'portao', 'interfone',
      'cftv', 'câmera', 'camera', 'extintor', 'para-raio', 'gerador', 'conserva'
    ]
  },
  {
    id: 'contratos',
    nome: 'Contratos Terceirizados & Seguros',
    chaveReajuste: 'contratos',
    reajustePadrao: 5.0,
    keywords: [
      'contrato', 'terceiriz', 'portaria remota', 'monitoramento', 'segurança',
      'seguranca', 'seguro', 'apólice', 'apolice', 'vigilância', 'vigilancia',
      'prestador', 'serviço', 'servico', 'assessoria', 'consultoria', 'ronda'
    ]
  },
  {
    id: 'administrativo',
    nome: 'Despesas Administrativas & Taxas',
    chaveReajuste: 'administrativo',
    reajustePadrao: 5.0,
    keywords: [
      'honorár', 'honorar', 'administ', 'contab', 'bancár', 'bancar', 'tarifa',
      'boleto', 'correio', 'cartório', 'cartorio', 'jurídic', 'juridic', 'advogad',
      'assembleia', 'taxa', 'imposto', 'tributo', 'iss', 'pis', 'cofins', 'irrf',
      'escritório', 'escritorio', 'papelaria', 'software', 'sistema', 'alpha'
    ]
  },
  {
    id: 'outros',
    nome: 'Outras Despesas Operacionais',
    chaveReajuste: 'outros',
    reajustePadrao: 5.0,
    keywords: []
  }
]

export const PREMISSAS_PADRAO_2027 = {
  reajustePessoal: 6.5,
  reajusteConcessionarias: 6.0,
  reajusteManutencao: 5.5,
  reajusteContratos: 5.0,
  reajusteAdmin: 5.0,
  reajusteOutros: 5.0,
  fundoReservaPerc: 10,
  fundoObrasMensal: 0,
  inadimplenciaPerc: 5,
  receitasAcessoriasMensal: 0,
  incluirProvisao13Ferias: false,
  criterioDivisaoMeses: 'meses_com_dados', // 'meses_com_dados' | '12_meses'
  tipoRateio: 'Cota Igual' // 'Cota Igual' | 'Fração Ideal'
}

export function normalizarNomeCondo(str) {
  return String(str || '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
}

export function parseValorSeguro(v) {
  if (typeof v === 'number' && Number.isFinite(v)) return v
  if (!v) return 0
  const s = String(v).trim()
  if (!s) return 0
  // Se tiver vírgula como decimal (formato PT-BR)
  if (s.includes(',')) {
    const clean = s.replace(/[R$\s.]/g, '').replace(',', '.')
    const n = parseFloat(clean)
    return Number.isFinite(n) ? n : 0
  }
  const clean = s.replace(/[R$\s]/g, '')
  const n = parseFloat(clean)
  return Number.isFinite(n) ? n : 0
}

export function fmtMoeda(val) {
  const n = parseValorSeguro(val)
  return `R$ ${n.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
}

export function fmtPerc(val) {
  const n = Number(val || 0)
  return `${n.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 2 })}%`
}

function extrairAnoMes(item) {
  const candidatos = [
    item?.data,
    item?.data_pagamento,
    item?.data_vencimento,
    item?.vencimento,
    item?.competencia
  ]

  for (const raw of candidatos) {
    if (!raw) continue
    const str = String(raw).trim()
    // YYYY-MM-DD ou YYYY-MM
    const isoMatch = str.match(/^(\d{4})-(\d{2})/)
    if (isoMatch) {
      return { ano: parseInt(isoMatch[1], 10), mes: parseInt(isoMatch[2], 10) }
    }
    // DD/MM/YYYY
    const brMatch = str.match(/^(\d{2})\/(\d{2})\/(\d{4})/)
    if (brMatch) {
      return { ano: parseInt(brMatch[3], 10), mes: parseInt(brMatch[2], 10) }
    }
    // MM/YYYY
    const compMatch = str.match(/^(\d{2})\/(\d{4})$/)
    if (compMatch) {
      return { ano: parseInt(compMatch[2], 10), mes: parseInt(compMatch[1], 10) }
    }
  }

  // Fallback para _createdAt timestamp
  const ts = item?._createdAt || item?.createdAt
  if (ts) {
    try {
      const d = typeof ts === 'object' && ts.toDate ? ts.toDate() : new Date(ts)
      if (!isNaN(d.getTime())) {
        return { ano: d.getFullYear(), mes: d.getMonth() + 1 }
      }
    } catch {
      // ignora
    }
  }

  return null
}

function classificarDespesaEmGrupo(item) {
  const texto = normalizarNomeCondo(`${item?.categoria || ''} ${item?.descricao || ''} ${item?.subcategoria || ''}`)
  for (const grupo of GRUPOS_ORCAMENTARIOS_PADRAO) {
    if (grupo.id === 'outros') continue
    if (grupo.keywords.some(kw => texto.includes(normalizarNomeCondo(kw)))) {
      return grupo.id
    }
  }
  return 'outros'
}

/**
 * Calcula automaticamente a Previsão Orçamentária de um único condomínio,
 * com isolamento estrito (nunca mistura lançamentos, boletos ou unidades de outros residenciais).
 */
export function calcularPrevisaoAutomaticaCondominio({
  condominioObj,
  lancamentos = [],
  despesasLegadas = [],
  boletos = [],
  moradores = [],
  anoBase = 2026,
  anoAlvo = 2027,
  premissas = PREMISSAS_PADRAO_2027,
  ajustesManuais = null // { [grupoId]: { previstoMensalManual?: number, reajusteManual?: number } }
}) {
  const nomeCondo = condominioObj?.nome || ''
  const condoNorm = normalizarNomeCondo(nomeCondo)

  const pertenceAoCondo = (item) => {
    if (!condoNorm) return false
    const c = normalizarNomeCondo(item?.condominio || item?.condominioNome || '')
    return Boolean(c) && c === condoNorm
  }

  // 1. Filtra lançamentos estritamente do condomínio no ano-base
  const lancsDoCondo = lancamentos.filter(pertenceAoCondo)
  const despesasDoAno = lancsDoCondo.filter(l => {
    const tipo = normalizarNomeCondo(l.tipo)
    if (tipo !== 'despesa') return false
    const dt = extrairAnoMes(l)
    return dt && dt.ano === Number(anoBase)
  })

  // Fallback seguro: se não houver lançamentos em financeiro_lancamentos, consulta despesasLegadas
  const despesasBase = despesasDoAno.length > 0
    ? despesasDoAno
    : despesasLegadas.filter(d => {
        if (!pertenceAoCondo(d)) return false
        const dt = extrairAnoMes(d)
        return dt && dt.ano === Number(anoBase)
      })

  const receitasDoAno = lancsDoCondo.filter(l => {
    const tipo = normalizarNomeCondo(l.tipo)
    if (tipo !== 'receita') return false
    const dt = extrairAnoMes(l)
    return dt && dt.ano === Number(anoBase)
  })

  // Meses distintos com movimentação de despesa em anoBase
  const mesesDespesaSet = new Set()
  despesasBase.forEach(d => {
    const dt = extrairAnoMes(d)
    if (dt?.mes) mesesDespesaSet.add(dt.mes)
  })
  const mesesApurados = mesesDespesaSet.size
  const divisorMeses = premissas.criterioDivisaoMeses === '12_meses'
    ? 12
    : Math.max(1, mesesApurados || 12)

  // 2. Agrupa despesas por grupo orçamentário + detalhamento por categoria original
  const mapaReajuste = {
    pessoal: Number(premissas.reajustePessoal ?? 6.5),
    concessionarias: Number(premissas.reajusteConcessionarias ?? 6.0),
    manutencao: Number(premissas.reajusteManutencao ?? 5.5),
    contratos: Number(premissas.reajusteContratos ?? 5.0),
    administrativo: Number(premissas.reajusteAdmin ?? 5.0),
    outros: Number(premissas.reajusteOutros ?? 5.0)
  }

  const gruposMap = {}
  GRUPOS_ORCAMENTARIOS_PADRAO.forEach(g => {
    gruposMap[g.id] = {
      id: g.id,
      nome: g.nome,
      realizadoAnualBase: 0,
      qtdLancamentos: 0,
      subcategorias: {}
    }
  })

  despesasBase.forEach(d => {
    const val = parseValorSeguro(d.valor)
    if (val <= 0) return
    const gId = classificarDespesaEmGrupo(d)
    const grupo = gruposMap[gId]
    grupo.realizadoAnualBase += val
    grupo.qtdLancamentos += 1
    const subNome = (d.categoria || d.descricao || 'Geral').trim()
    grupo.subcategorias[subNome] = (grupo.subcategorias[subNome] || 0) + val
  })

  // Se o condomínio tem honorários cadastrados e zero lançado em administrativo, podemos informar como referência
  const honorariosCadastrados = parseValorSeguro(condominioObj?.honorariosAdm)

  // Monta as linhas orçamentárias calculadas
  const linhasGrupos = GRUPOS_ORCAMENTARIOS_PADRAO.map(g => {
    const dados = gruposMap[g.id]
    const realizadoAnual = dados.realizadoAnualBase
    const mediaMensalBase = mesesApurados > 0 ? realizadoAnual / divisorMeses : 0

    // Se anualizado com base nos meses apurados, projeta equivalente de 12 meses de 2026
    const anualizadoBase = mediaMensalBase * 12

    const ajuste = ajustesManuais?.[g.id] || {}
    const reajustePerc = ajuste.reajusteManual !== undefined && ajuste.reajusteManual !== ''
      ? Number(ajuste.reajusteManual)
      : (mapaReajuste[g.id] ?? 5.0)

    let previstoMensal = mediaMensalBase * (1 + reajustePerc / 100)

    // Caso o usuário tenha sobrescrito o valor mensal previsto manualmente
    if (ajuste.previstoMensalManual !== undefined && ajuste.previstoMensalManual !== '' && ajuste.previstoMensalManual !== null) {
      previstoMensal = parseValorSeguro(ajuste.previstoMensalManual)
    }

    const previstoAnual = previstoMensal * 12
    const variacaoPerc = mediaMensalBase > 0
      ? ((previstoMensal - mediaMensalBase) / mediaMensalBase) * 100
      : (previstoMensal > 0 ? 100 : 0)

    const topSubcategorias = Object.entries(dados.subcategorias)
      .map(([nome, total]) => ({ nome, total, mediaMensal: total / divisorMeses }))
      .sort((a, b) => b.total - a.total)

    return {
      id: g.id,
      nome: g.nome,
      qtdLancamentos: dados.qtdLancamentos,
      realizadoAnualBase: realizadoAnual,
      anualizadoBase,
      mediaMensalBase,
      reajustePerc,
      previstoMensal,
      previstoAnual,
      variacaoPerc,
      editadoManual: ajuste.previstoMensalManual !== undefined && ajuste.previstoMensalManual !== '' && ajuste.previstoMensalManual !== null,
      subcategorias: topSubcategorias
    }
  })

  // 3. Provisão opcional de 13º Salário e Férias (1/12 + 1/3 férias ≈ 11,11% a 16,67% sobre Pessoal)
  const linhaPessoal = linhasGrupos.find(l => l.id === 'pessoal')
  const provisao13FeriasMensal = premissas.incluirProvisao13Ferias && linhaPessoal
    ? linhaPessoal.previstoMensal * 0.1667
    : 0

  // 4. Totais de Despesas Ordinárias
  const totalRealizadoBaseAnual = linhasGrupos.reduce((acc, l) => acc + l.realizadoAnualBase, 0)
  const totalMediaMensalBase = linhasGrupos.reduce((acc, l) => acc + l.mediaMensalBase, 0)
  const totalDespesasOrdinariasMensal = linhasGrupos.reduce((acc, l) => acc + l.previstoMensal, 0) + provisao13FeriasMensal
  const totalDespesasOrdinariasAnual = totalDespesasOrdinariasMensal * 12

  // Participação percentual de cada grupo
  linhasGrupos.forEach(l => {
    l.participacaoPerc = totalDespesasOrdinariasMensal > 0
      ? (l.previstoMensal / totalDespesasOrdinariasMensal) * 100
      : 0
  })

  // 5. Receitas acessórias, Inadimplência, Fundo de Reserva e Fundo de Obras
  const receitasAcessoriasMensal = parseValorSeguro(premissas.receitasAcessoriasMensal)
  const baseLiquidaMensal = Math.max(0, totalDespesasOrdinariasMensal - receitasAcessoriasMensal)

  const inadimplenciaPerc = Math.min(50, Math.max(0, Number(premissas.inadimplenciaPerc || 0)))
  const fatorInadimplencia = inadimplenciaPerc > 0 ? (baseLiquidaMensal / (1 - inadimplenciaPerc / 100)) - baseLiquidaMensal : 0
  const metaOrdinariaComInadimplenciaMensal = baseLiquidaMensal + fatorInadimplencia

  const fundoReservaPerc = Math.max(0, Number(premissas.fundoReservaPerc || 0))
  const fundoReservaMensal = metaOrdinariaComInadimplenciaMensal * (fundoReservaPerc / 100)

  const fundoObrasMensal = parseValorSeguro(premissas.fundoObrasMensal)

  const totalArrecadacaoMensal = metaOrdinariaComInadimplenciaMensal + fundoReservaMensal + fundoObrasMensal
  const totalArrecadacaoAnual = totalArrecadacaoMensal * 12

  // 6. Análise de Boletos e Inadimplência Histórica do anoBase (estrito ao condomínio)
  const boletosDoCondoAno = boletos.filter(b => {
    if (!pertenceAoCondo(b)) return false
    const dt = extrairAnoMes(b)
    return dt && dt.ano === Number(anoBase)
  })
  const boletosPagosAno = boletosDoCondoAno.filter(b => normalizarNomeCondo(b.status) === 'pago')
  const boletosPendentesAno = boletosDoCondoAno.filter(b => {
    const st = normalizarNomeCondo(b.status)
    return st === 'pendente' || st === 'atrasado' || st === 'vencido'
  })
  const totalBoletosEmitidosVal = boletosDoCondoAno.reduce((a, b) => a + parseValorSeguro(b.valor), 0)
  const totalBoletosAbertoVal = boletosPendentesAno.reduce((a, b) => a + parseValorSeguro(b.valor), 0)
  const inadimplenciaHistoricaPerc = totalBoletosEmitidosVal > 0
    ? (totalBoletosAbertoVal / totalBoletosEmitidosVal) * 100
    : 0

  // 7. Unidades do condomínio (estrito ao condomínio)
  const moradoresDoCondo = moradores.filter(pertenceAoCondo)
  const unidadesMap = {}
  moradoresDoCondo.forEach(m => {
    const apt = String(m.apt || m.unidade || '').trim()
    if (!apt) return
    const key = `${m.bloco ? `${m.bloco} - ` : ''}Apt ${apt}`
    if (!unidadesMap[key]) {
      unidadesMap[key] = {
        key,
        apt,
        bloco: m.bloco || '',
        titular: m.nome || 'Condômino',
        fracao: parseValorSeguro(m.fracaoIdeal || m.fracao) || null
      }
    }
  })
  const listaUnidades = Object.values(unidadesMap).sort((a, b) => a.key.localeCompare(b.key, 'pt-BR', { numeric: true }))

  const qtdUnidadesCadastradasCondo = parseInt(condominioObj?.unidades, 10) || 0
  const totalUnidades = Math.max(qtdUnidadesCadastradasCondo, listaUnidades.length, 1)

  // Cota atual 2026 (da configuração do condomínio ou média dos boletos de 2026)
  let cotaAtualBase = parseValorSeguro(condominioObj?.cotaPadrao)
  if (cotaAtualBase <= 0 && boletosDoCondoAno.length > 0) {
    cotaAtualBase = totalBoletosEmitidosVal / boletosDoCondoAno.length
  }

  const cotaOrdinariaUnitaria = metaOrdinariaComInadimplenciaMensal / totalUnidades
  const cotaFundoReservaUnitaria = fundoReservaMensal / totalUnidades
  const cotaFundoObrasUnitaria = fundoObrasMensal / totalUnidades
  const cotaTotalPrevista2027 = totalArrecadacaoMensal / totalUnidades
  const diferencaCotaValor = cotaAtualBase > 0 ? cotaTotalPrevista2027 - cotaAtualBase : 0
  const diferencaCotaPerc = cotaAtualBase > 0 ? ((cotaTotalPrevista2027 - cotaAtualBase) / cotaAtualBase) * 100 : 0

  // 8. Projeção Mensal (Jan a Dez / anoAlvo)
  const MESES_LABEL = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez']
  const projecaoMensal = MESES_LABEL.map((mesLabel, idx) => ({
    mesNumero: idx + 1,
    mesLabel: `${mesLabel}/${String(anoAlvo).slice(-2)}`,
    ordinarias: totalDespesasOrdinariasMensal,
    fundoReserva: fundoReservaMensal,
    fundoObras: fundoObrasMensal,
    margemInadimplencia: fatorInadimplencia,
    arrecadacaoTotal: totalArrecadacaoMensal
  }))

  const totalReceitasBaseAnual = receitasDoAno.reduce((a, r) => a + parseValorSeguro(r.valor), 0)

  return {
    condominio: {
      id: condominioObj?.id || '',
      nome: nomeCondo,
      cnpj: condominioObj?.cnpj || '',
      endereco: condominioObj?.endereco || '',
      sindico: condominioObj?.sindico || '',
      unidadesCadastradas: qtdUnidadesCadastradasCondo,
      honorariosAdm: honorariosCadastrados,
      cotaPadrao: parseValorSeguro(condominioObj?.cotaPadrao)
    },
    anoBase: Number(anoBase),
    anoAlvo: Number(anoAlvo),
    mesesApurados,
    divisorMeses,
    qtdLancamentosDespesaBase: despesasBase.length,
    totalReceitasBaseAnual,
    inadimplenciaHistoricaPerc,
    boletosPagosCount: boletosPagosAno.length,
    boletosTotalCount: boletosDoCondoAno.length,
    premissas: { ...premissas },
    linhasGrupos,
    provisao13FeriasMensal,
    resumo: {
      totalRealizadoBaseAnual,
      totalMediaMensalBase,
      totalDespesasOrdinariasMensal,
      totalDespesasOrdinariasAnual,
      receitasAcessoriasMensal,
      fatorInadimplenciaMensal: fatorInadimplencia,
      metaOrdinariaComInadimplenciaMensal,
      fundoReservaMensal,
      fundoReservaAnual: fundoReservaMensal * 12,
      fundoObrasMensal,
      fundoObrasAnual: fundoObrasMensal * 12,
      totalArrecadacaoMensal,
      totalArrecadacaoAnual,
      variacaoGlobalPerc: totalMediaMensalBase > 0
        ? ((totalDespesasOrdinariasMensal - totalMediaMensalBase) / totalMediaMensalBase) * 100
        : 0
    },
    rateio: {
      totalUnidades,
      listaUnidades,
      cotaAtualBase,
      cotaOrdinariaUnitaria,
      cotaFundoReservaUnitaria,
      cotaFundoObrasUnitaria,
      cotaTotalPrevista2027,
      diferencaCotaValor,
      diferencaCotaPerc
    },
    projecaoMensal
  }
}

async function carregarLogoBase64() {
  try {
    const res = await fetch('/logo-alpha.png')
    if (!res.ok) return null
    const blob = await res.blob()
    return await new Promise((resolve) => {
      const reader = new FileReader()
      reader.onloadend = () => resolve(reader.result)
      reader.onerror = () => resolve(null)
      reader.readAsDataURL(blob)
    })
  } catch {
    return null
  }
}

/**
 * Gera o Relatório Executivo de Previsão Orçamentária em PDF pronto para Assembleia (AGO),
 * exclusivo para o condomínio selecionado.
 */
export async function gerarPdfPrevisaoOrcamentaria(dados, {
  usuarioEmissor = 'Administração Alpha',
  observacoes = ''
} = {}) {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' })
  const pageWidth = doc.internal.pageSize.getWidth()
  const pageHeight = doc.internal.pageSize.getHeight()

  // Paleta oficial Alpha Soluções Condominiais
  const NAVY = [35, 48, 68]       // #233044
  const SAGE_DARK = [110, 139, 133] // #6E8B85
  const SAGE_LIGHT = [220, 232, 227] // #DCE8E3
  const OFF_WHITE = [247, 247, 242]  // #F7F7F2
  const TEXT_DARK = [30, 41, 59]
  const TEXT_MUTED = [100, 116, 139]

  const logoDataUrl = await carregarLogoBase64()
  const dataEmissao = new Date().toLocaleDateString('pt-BR')
  const horaEmissao = new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })

  const desenharCabecalho = (subtitulo = '') => {
    doc.setFillColor(...NAVY)
    doc.rect(0, 0, pageWidth, 34, 'F')

    // Faixa sutil verde-sálvia abaixo do header
    doc.setFillColor(...SAGE_DARK)
    doc.rect(0, 34, pageWidth, 1.8, 'F')

    if (logoDataUrl) {
      try {
        doc.addImage(logoDataUrl, 'PNG', 12, 6, 22, 22)
      } catch {
        // segue sem logo se falhar
      }
    }

    const leftX = logoDataUrl ? 39 : 14
    doc.setTextColor(255, 255, 255)
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(15)
    doc.text(`PREVISÃO ORÇAMENTÁRIA ${dados.anoAlvo}`, leftX, 14)

    doc.setFont('helvetica', 'normal')
    doc.setFontSize(9.5)
    doc.setTextColor(220, 232, 227)
    doc.text(subtitulo || `Proposta Orçamentária Anual • ${dados.condominio.nome}`, leftX, 20.5)

    doc.setFontSize(8)
    doc.setTextColor(180, 198, 204)
    doc.text('ALPHA SOLUÇÕES CONDOMINIAIS  |  GESTÃO TRANSPARENTE E GOVERNANÇA', leftX, 27.5)

    // Badge Exercício à direita
    doc.setFillColor(48, 66, 92)
    doc.roundedRect(pageWidth - 40, 8, 28, 17, 2, 2, 'F')
    doc.setTextColor(220, 232, 227)
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(7)
    doc.text('EXERCÍCIO', pageWidth - 26, 13.5, { align: 'center' })
    doc.setTextColor(255, 255, 255)
    doc.setFontSize(14)
    doc.text(String(dados.anoAlvo), pageWidth - 26, 21.5, { align: 'center' })
  }

  const desenharRodape = (paginaAtual, totalPaginas) => {
    doc.setDrawColor(210, 220, 220)
    doc.setLineWidth(0.3)
    doc.line(12, pageHeight - 15, pageWidth - 12, pageHeight - 15)

    doc.setFont('helvetica', 'normal')
    doc.setFontSize(7.2)
    doc.setTextColor(...TEXT_MUTED)
    doc.text(
      `Alpha Soluções Condominiais • ${dados.condominio.nome} • Emitido em ${dataEmissao} às ${horaEmissao} por ${usuarioEmissor}`,
      12,
      pageHeight - 10
    )
    doc.text(
      `Página ${paginaAtual} de ${totalPaginas}`,
      pageWidth - 12,
      pageHeight - 10,
      { align: 'right' }
    )
    doc.setFontSize(6.5)
    doc.text(
      'Nota: Projeção orçamentária elaborada com base no histórico financeiro apurado e boas práticas de governança, sujeita à aprovação em Assembleia Geral.',
      12,
      pageHeight - 6
    )
  }

  // =========================================================================
  // PÁGINA 1: IDENTIFICAÇÃO, RESUMO EXECUTIVO E QUADRO ORÇAMENTÁRIO POR GRUPO
  // =========================================================================
  desenharCabecalho(`Residencial: ${dados.condominio.nome}`)

  let y = 41

  // Cartão de Identificação do Residencial
  doc.setFillColor(...OFF_WHITE)
  doc.setDrawColor(215, 224, 222)
  doc.roundedRect(12, y, pageWidth - 24, 21, 2, 2, 'FD')

  doc.setFont('helvetica', 'bold')
  doc.setFontSize(9.5)
  doc.setTextColor(...NAVY)
  doc.text(dados.condominio.nome.toUpperCase(), 16, y + 6.5)

  doc.setFont('helvetica', 'normal')
  doc.setFontSize(8)
  doc.setTextColor(...TEXT_DARK)
  const linhaInfo1 = [
    dados.condominio.cnpj ? `CNPJ: ${dados.condominio.cnpj}` : null,
    `Unidades consideradas: ${dados.rateio.totalUnidades}`,
    dados.condominio.sindico ? `Síndico(a): ${dados.condominio.sindico}` : null
  ].filter(Boolean).join('   |   ')
  doc.text(linhaInfo1, 16, y + 12.5)

  const baseInfo = dados.mesesApurados > 0
    ? `Base histórica apurada em ${dados.anoBase}: ${dados.qtdLancamentosDespesaBase} lançamentos distribuídos em ${dados.mesesApurados} mês(es) (divisor: ${dados.divisorMeses} meses).`
    : `Base histórica ${dados.anoBase}: sem despesas lançadas no período — valores definidos manualmente / estimativa inicial.`
  doc.setTextColor(...TEXT_MUTED)
  doc.setFontSize(7.6)
  doc.text(baseInfo, 16, y + 17.8)

  y += 26

  // 4 Cards KPI Executivos
  const cardW = (pageWidth - 24 - 9) / 4
  const kpis = [
    {
      label: `MÉDIA MENSAL ${dados.anoBase}`,
      valor: fmtMoeda(dados.resumo.totalMediaMensalBase),
      sub: `Apurado: ${fmtMoeda(dados.resumo.totalRealizadoBaseAnual)}`,
      destaque: false
    },
    {
      label: `ORÇAMENTO MENSAL ${dados.anoAlvo}`,
      valor: fmtMoeda(dados.resumo.totalArrecadacaoMensal),
      sub: `Ordinárias: ${fmtMoeda(dados.resumo.totalDespesasOrdinariasMensal)}`,
      destaque: false
    },
    {
      label: `ORÇAMENTO ANUAL ${dados.anoAlvo}`,
      valor: fmtMoeda(dados.resumo.totalArrecadacaoAnual),
      sub: `12 competências projetadas`,
      destaque: false
    },
    {
      label: `COTA MÉDIA ${dados.anoAlvo}`,
      valor: fmtMoeda(dados.rateio.cotaTotalPrevista2027),
      sub: dados.rateio.cotaAtualBase > 0
        ? `Atual: ${fmtMoeda(dados.rateio.cotaAtualBase)} (${dados.rateio.diferencaCotaPerc >= 0 ? '+' : ''}${dados.rateio.diferencaCotaPerc.toFixed(1)}%)`
        : `${dados.rateio.totalUnidades} unid. • ${dados.premissas.tipoRateio}`,
      destaque: true
    }
  ]

  kpis.forEach((k, idx) => {
    const cx = 12 + idx * (cardW + 3)
    if (k.destaque) {
      doc.setFillColor(...NAVY)
      doc.roundedRect(cx, y, cardW, 22, 2, 2, 'F')
      doc.setTextColor(...SAGE_LIGHT)
    } else {
      doc.setFillColor(255, 255, 255)
      doc.setDrawColor(215, 224, 222)
      doc.roundedRect(cx, y, cardW, 22, 2, 2, 'FD')
      doc.setTextColor(...SAGE_DARK)
    }

    doc.setFont('helvetica', 'bold')
    doc.setFontSize(6.6)
    doc.text(k.label, cx + 3, y + 5.5)

    doc.setFontSize(10.5)
    doc.setTextColor(...(k.destaque ? [255, 255, 255] : NAVY))
    doc.text(k.valor, cx + 3, y + 13)

    doc.setFont('helvetica', 'normal')
    doc.setFontSize(6.5)
    doc.setTextColor(...(k.destaque ? SAGE_LIGHT : TEXT_MUTED))
    doc.text(k.sub, cx + 3, y + 18.5, { maxWidth: cardW - 6 })
  })

  y += 28

  // Seção 1: Quadro Orçamentário Comparativo por Grupo
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(10.5)
  doc.setTextColor(...NAVY)
  doc.text(`1. Demonstrativo Orçamentário por Grupo de Despesas (${dados.anoBase} × ${dados.anoAlvo})`, 12, y)

  const linhasTabela = dados.linhasGrupos.map(g => [
    g.nome,
    fmtMoeda(g.mediaMensalBase),
    `${g.reajustePerc >= 0 ? '+' : ''}${Number(g.reajustePerc).toFixed(1)}%`,
    fmtMoeda(g.previstoMensal),
    fmtMoeda(g.previstoAnual),
    fmtPerc(g.participacaoPerc)
  ])

  if (dados.provisao13FeriasMensal > 0) {
    linhasTabela.push([
      'Provisão Mensal 13º Salário & Férias (1/12)',
      fmtMoeda(0),
      'Provisão',
      fmtMoeda(dados.provisao13FeriasMensal),
      fmtMoeda(dados.provisao13FeriasMensal * 12),
      fmtPerc((dados.provisao13FeriasMensal / (dados.resumo.totalDespesasOrdinariasMensal || 1)) * 100)
    ])
  }

  // Subtotal Ordinárias
  linhasTabela.push([
    'SUBTOTAL DESPESAS ORDINÁRIAS PREVISTAS',
    fmtMoeda(dados.resumo.totalMediaMensalBase),
    `${dados.resumo.variacaoGlobalPerc >= 0 ? '+' : ''}${dados.resumo.variacaoGlobalPerc.toFixed(1)}%`,
    fmtMoeda(dados.resumo.totalDespesasOrdinariasMensal),
    fmtMoeda(dados.resumo.totalDespesasOrdinariasAnual),
    '100,0%'
  ])

  if (dados.resumo.receitasAcessoriasMensal > 0) {
    linhasTabela.push([
      '(-) Receitas Acessórias / Abatimentos',
      '—',
      'Abat.',
      `- ${fmtMoeda(dados.resumo.receitasAcessoriasMensal)}`,
      `- ${fmtMoeda(dados.resumo.receitasAcessoriasMensal * 12)}`,
      '—'
    ])
  }

  if (dados.resumo.fatorInadimplenciaMensal > 0) {
    linhasTabela.push([
      `(+) Margem de Segurança p/ Inadimplência (${fmtPerc(dados.premissas.inadimplenciaPerc)})`,
      '—',
      fmtPerc(dados.premissas.inadimplenciaPerc),
      fmtMoeda(dados.resumo.fatorInadimplenciaMensal),
      fmtMoeda(dados.resumo.fatorInadimplenciaMensal * 12),
      '—'
    ])
  }

  if (dados.resumo.fundoReservaMensal > 0) {
    linhasTabela.push([
      `(+) Fundo de Reserva Obrigatório (${fmtPerc(dados.premissas.fundoReservaPerc)})`,
      '—',
      fmtPerc(dados.premissas.fundoReservaPerc),
      fmtMoeda(dados.resumo.fundoReservaMensal),
      fmtMoeda(dados.resumo.fundoReservaAnual),
      '—'
    ])
  }

  if (dados.resumo.fundoObrasMensal > 0) {
    linhasTabela.push([
      '(+) Fundo de Obras / Melhorias Programadas',
      '—',
      'Extra',
      fmtMoeda(dados.resumo.fundoObrasMensal),
      fmtMoeda(dados.resumo.fundoObrasAnual),
      '—'
    ])
  }

  linhasTabela.push([
    `TOTAL GERAL DE ARRECADAÇÃO PREVISTA (${dados.anoAlvo})`,
    fmtMoeda(dados.resumo.totalMediaMensalBase),
    '—',
    fmtMoeda(dados.resumo.totalArrecadacaoMensal),
    fmtMoeda(dados.resumo.totalArrecadacaoAnual),
    '—'
  ])

  autoTable(doc, {
    startY: y + 3.5,
    margin: { left: 12, right: 12 },
    head: [[
      'Grupo Orçamentário',
      `Média/Mês ${dados.anoBase}`,
      'Reajuste',
      `Previsto/Mês ${dados.anoAlvo}`,
      `Previsto Anual ${dados.anoAlvo}`,
      'Part. %'
    ]],
    body: linhasTabela,
    theme: 'grid',
    headStyles: {
      fillColor: NAVY,
      textColor: [255, 255, 255],
      fontStyle: 'bold',
      fontSize: 7.8,
      halign: 'center'
    },
    styles: {
      fontSize: 7.8,
      cellPadding: 2.6,
      textColor: TEXT_DARK,
      lineColor: [222, 230, 228]
    },
    columnStyles: {
      0: { halign: 'left', cellWidth: 68 },
      1: { halign: 'right' },
      2: { halign: 'center' },
      3: { halign: 'right', fontStyle: 'bold' },
      4: { halign: 'right' },
      5: { halign: 'center' }
    },
    didParseCell: (hookData) => {
      if (hookData.section === 'body') {
        const label = String(hookData.row.raw[0] || '')
        if (label.startsWith('SUBTOTAL')) {
          hookData.cell.styles.fillColor = SAGE_LIGHT
          hookData.cell.styles.fontStyle = 'bold'
          hookData.cell.styles.textColor = NAVY
        } else if (label.startsWith('TOTAL GERAL')) {
          hookData.cell.styles.fillColor = NAVY
          hookData.cell.styles.fontStyle = 'bold'
          hookData.cell.styles.textColor = [255, 255, 255]
        }
      }
    }
  })

  y = (doc.lastAutoTable?.finalY || y + 90) + 8

  // Seção 2: Composição da Cota Condominial (2026 x 2027)
  if (y > pageHeight - 62) {
    doc.addPage()
    desenharCabecalho(`Composição da Taxa e Fluxo ${dados.anoAlvo} • ${dados.condominio.nome}`)
    y = 43
  }

  doc.setFont('helvetica', 'bold')
  doc.setFontSize(10.5)
  doc.setTextColor(...NAVY)
  doc.text(`2. Composição da Cota Condominial Estimada (${dados.rateio.totalUnidades} unidades)`, 12, y)

  const corpoCota = [
    [
      'Cota Ordinária (Manutenção da Operação + Margem Inadimplência)',
      fmtMoeda(dados.resumo.metaOrdinariaComInadimplenciaMensal),
      fmtMoeda(dados.rateio.cotaOrdinariaUnitaria)
    ],
    [
      `Fundo de Reserva (${fmtPerc(dados.premissas.fundoReservaPerc)})`,
      fmtMoeda(dados.resumo.fundoReservaMensal),
      fmtMoeda(dados.rateio.cotaFundoReservaUnitaria)
    ]
  ]

  if (dados.resumo.fundoObrasMensal > 0) {
    corpoCota.push([
      'Fundo de Obras / Melhorias Programadas',
      fmtMoeda(dados.resumo.fundoObrasMensal),
      fmtMoeda(dados.rateio.cotaFundoObrasUnitaria)
    ])
  }

  corpoCota.push([
    `TOTAL MENSAL ESTIMADO DA COTA (${dados.anoAlvo})`,
    fmtMoeda(dados.resumo.totalArrecadacaoMensal),
    fmtMoeda(dados.rateio.cotaTotalPrevista2027)
  ])

  if (dados.rateio.cotaAtualBase > 0) {
    corpoCota.push([
      `Referência Cota Atual (${dados.anoBase})  |  Variação: ${dados.rateio.diferencaCotaValor >= 0 ? '+' : ''}${fmtMoeda(dados.rateio.diferencaCotaValor)} (${dados.rateio.diferencaCotaPerc >= 0 ? '+' : ''}${dados.rateio.diferencaCotaPerc.toFixed(1)}%)`,
      fmtMoeda(dados.rateio.cotaAtualBase * dados.rateio.totalUnidades),
      fmtMoeda(dados.rateio.cotaAtualBase)
    ])
  }

  autoTable(doc, {
    startY: y + 3.5,
    margin: { left: 12, right: 12 },
    head: [['Componente da Taxa Condominial', 'Total Mensal do Condomínio', 'Valor Médio por Unidade']],
    body: corpoCota,
    theme: 'grid',
    headStyles: { fillColor: SAGE_DARK, textColor: [255, 255, 255], fontStyle: 'bold', fontSize: 8 },
    styles: { fontSize: 8, cellPadding: 2.6, textColor: TEXT_DARK },
    columnStyles: {
      0: { halign: 'left' },
      1: { halign: 'right' },
      2: { halign: 'right', fontStyle: 'bold' }
    },
    didParseCell: (hookData) => {
      if (hookData.section === 'body') {
        const label = String(hookData.row.raw[0] || '')
        if (label.startsWith('TOTAL MENSAL')) {
          hookData.cell.styles.fillColor = SAGE_LIGHT
          hookData.cell.styles.fontStyle = 'bold'
          hookData.cell.styles.textColor = NAVY
        } else if (label.startsWith('Referência Cota Atual')) {
          hookData.cell.styles.fillColor = OFF_WHITE
          hookData.cell.styles.textColor = TEXT_MUTED
          hookData.cell.styles.fontStyle = 'italic'
        }
      }
    }
  })

  // =========================================================================
  // PÁGINA 2: FLUXO MENSAL 2027, PREMISSAS, DETALHAMENTO E ASSINATURAS AGO
  // =========================================================================
  doc.addPage()
  desenharCabecalho(`Fluxo Mensal, Premissas e Aprovação • ${dados.condominio.nome}`)
  y = 43

  // Seção 3: Fluxo Mensal Previsto (Jan a Dez)
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(10.5)
  doc.setTextColor(...NAVY)
  doc.text(`3. Cronograma de Arrecadação Mensal Previsto — Janeiro a Dezembro de ${dados.anoAlvo}`, 12, y)

  const meses1Sem = dados.projecaoMensal.slice(0, 6)
  const meses2Sem = dados.projecaoMensal.slice(6, 12)

  autoTable(doc, {
    startY: y + 3.5,
    margin: { left: 12, right: 12 },
    head: [
      ['1º Semestre', ...meses1Sem.map(m => m.mesLabel)]
    ],
    body: [
      ['Desp. Ordinárias', ...meses1Sem.map(m => fmtMoeda(m.ordinarias))],
      ['Fundo Reserva/Extras', ...meses1Sem.map(m => fmtMoeda(m.fundoReserva + m.fundoObras + m.margemInadimplencia))],
      ['Total a Arrecadar', ...meses1Sem.map(m => fmtMoeda(m.arrecadacaoTotal))]
    ],
    theme: 'grid',
    headStyles: { fillColor: NAVY, textColor: [255, 255, 255], fontSize: 7.5, halign: 'center' },
    styles: { fontSize: 7.3, cellPadding: 2.2, halign: 'right' },
    columnStyles: { 0: { halign: 'left', fontStyle: 'bold', cellWidth: 34 } },
    didParseCell: (hookData) => {
      if (hookData.section === 'body' && hookData.row.index === 2) {
        hookData.cell.styles.fillColor = SAGE_LIGHT
        hookData.cell.styles.fontStyle = 'bold'
        hookData.cell.styles.textColor = NAVY
      }
    }
  })

  y = (doc.lastAutoTable?.finalY || y + 30) + 4

  autoTable(doc, {
    startY: y,
    margin: { left: 12, right: 12 },
    head: [
      ['2º Semestre', ...meses2Sem.map(m => m.mesLabel)]
    ],
    body: [
      ['Desp. Ordinárias', ...meses2Sem.map(m => fmtMoeda(m.ordinarias))],
      ['Fundo Reserva/Extras', ...meses2Sem.map(m => fmtMoeda(m.fundoReserva + m.fundoObras + m.margemInadimplencia))],
      ['Total a Arrecadar', ...meses2Sem.map(m => fmtMoeda(m.arrecadacaoTotal))]
    ],
    theme: 'grid',
    headStyles: { fillColor: NAVY, textColor: [255, 255, 255], fontSize: 7.5, halign: 'center' },
    styles: { fontSize: 7.3, cellPadding: 2.2, halign: 'right' },
    columnStyles: { 0: { halign: 'left', fontStyle: 'bold', cellWidth: 34 } },
    didParseCell: (hookData) => {
      if (hookData.section === 'body' && hookData.row.index === 2) {
        hookData.cell.styles.fillColor = SAGE_LIGHT
        hookData.cell.styles.fontStyle = 'bold'
        hookData.cell.styles.textColor = NAVY
      }
    }
  })

  y = (doc.lastAutoTable?.finalY || y + 30) + 8

  // Seção 4: Premissas Técnicas Adotadas
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(10.5)
  doc.setTextColor(...NAVY)
  doc.text('4. Premissas Técnicas e Índices de Projeção Adotados', 12, y)

  autoTable(doc, {
    startY: y + 3.5,
    margin: { left: 12, right: 12 },
    head: [['Parâmetro / Premissa', 'Valor Adotado', 'Parâmetro / Premissa', 'Valor Adotado']],
    body: [
      [
        'Reajuste Pessoal / Folha', fmtPerc(dados.premissas.reajustePessoal),
        'Fundo de Reserva', fmtPerc(dados.premissas.fundoReservaPerc)
      ],
      [
        'Reajuste Concessionárias', fmtPerc(dados.premissas.reajusteConcessionarias),
        'Margem de Inadimplência', fmtPerc(dados.premissas.inadimplenciaPerc)
      ],
      [
        'Reajuste Manutenção', fmtPerc(dados.premissas.reajusteManutencao),
        'Fundo de Obras (Mensal)', fmtMoeda(dados.premissas.fundoObrasMensal)
      ],
      [
        'Reajuste Contratos / Admin', `${fmtPerc(dados.premissas.reajusteContratos)} / ${fmtPerc(dados.premissas.reajusteAdmin)}`,
        'Critério de Rateio', dados.premissas.tipoRateio || 'Cota Igual'
      ]
    ],
    theme: 'grid',
    headStyles: { fillColor: SAGE_DARK, textColor: [255, 255, 255], fontSize: 7.6 },
    styles: { fontSize: 7.6, cellPadding: 2.3, textColor: TEXT_DARK },
    columnStyles: {
      0: { fontStyle: 'bold' },
      2: { fontStyle: 'bold' }
    }
  })

  y = (doc.lastAutoTable?.finalY || y + 40) + 8

  // Principais despesas apuradas em 2026 (se houver)
  const topDespesasDetalhe = []
  dados.linhasGrupos.forEach(g => {
    (g.subcategorias || []).slice(0, 3).forEach(s => {
      topDespesasDetalhe.push([g.nome, s.nome, fmtMoeda(s.total), fmtMoeda(s.mediaMensal)])
    })
  })

  if (topDespesasDetalhe.length > 0 && y < pageHeight - 85) {
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(10.5)
    doc.setTextColor(...NAVY)
    doc.text(`5. Principais Despesas Apuradas na Base Histórica (${dados.anoBase})`, 12, y)

    autoTable(doc, {
      startY: y + 3.5,
      margin: { left: 12, right: 12 },
      head: [['Grupo', 'Categoria / Descrição na Base', `Total ${dados.anoBase}`, `Média Mensal`]],
      body: topDespesasDetalhe.slice(0, 10),
      theme: 'striped',
      headStyles: { fillColor: NAVY, textColor: [255, 255, 255], fontSize: 7.5 },
      styles: { fontSize: 7.3, cellPadding: 2.1, textColor: TEXT_DARK },
      columnStyles: {
        2: { halign: 'right' },
        3: { halign: 'right', fontStyle: 'bold' }
      }
    })
    y = (doc.lastAutoTable?.finalY || y + 40) + 8
  }

  // Observações da Administração
  if (observacoes && observacoes.trim()) {
    if (y > pageHeight - 55) {
      doc.addPage()
      desenharCabecalho(`Observações e Aprovação • ${dados.condominio.nome}`)
      y = 43
    }
    doc.setFillColor(...OFF_WHITE)
    doc.setDrawColor(215, 224, 222)
    const obsLines = doc.splitTextToSize(observacoes.trim(), pageWidth - 32)
    const boxH = Math.max(16, obsLines.length * 4.2 + 10)
    doc.roundedRect(12, y, pageWidth - 24, boxH, 2, 2, 'FD')
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(8.2)
    doc.setTextColor(...NAVY)
    doc.text('Observações e Recomendações da Administração:', 16, y + 6)
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(7.8)
    doc.setTextColor(...TEXT_DARK)
    doc.text(obsLines, 16, y + 11.5)
    y += boxH + 8
  }

  // Bloco Formal de Aprovação em Assembleia Geral Ordinária (AGO)
  if (y > pageHeight - 48) {
    doc.addPage()
    desenharCabecalho(`Termo de Aprovação em Assembleia • ${dados.condominio.nome}`)
    y = 43
  }

  doc.setFillColor(255, 255, 255)
  doc.setDrawColor(...SAGE_DARK)
  doc.setLineWidth(0.4)
  doc.roundedRect(12, y, pageWidth - 24, 34, 2, 2, 'FD')

  doc.setFont('helvetica', 'bold')
  doc.setFontSize(8.5)
  doc.setTextColor(...NAVY)
  doc.text(`APROVAÇÃO EM ASSEMBLEIA GERAL ORDINÁRIA — EXERCÍCIO ${dados.anoAlvo}`, pageWidth / 2, y + 6.5, { align: 'center' })

  doc.setFont('helvetica', 'normal')
  doc.setFontSize(7.5)
  doc.setTextColor(...TEXT_MUTED)
  doc.text(
    `Proposta orçamentária submetida à deliberação dos condôminos do ${dados.condominio.nome} em ____/____/________.`,
    pageWidth / 2,
    y + 12,
    { align: 'center' }
  )

  // Linhas de assinatura
  const colAssin = (pageWidth - 36) / 3
  const labelsAssin = ['Síndico(a)', 'Conselho Fiscal', 'Alpha Soluções Condominiais']
  labelsAssin.forEach((lbl, i) => {
    const ax = 18 + i * colAssin
    doc.setDrawColor(130, 145, 160)
    doc.line(ax, y + 25, ax + colAssin - 8, y + 25)
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(7.5)
    doc.setTextColor(...NAVY)
    doc.text(lbl, ax + (colAssin - 8) / 2, y + 29.5, { align: 'center' })
  })

  // Rodapé em todas as páginas
  const totalPaginas = doc.internal.getNumberOfPages()
  for (let p = 1; p <= totalPaginas; p++) {
    doc.setPage(p)
    desenharRodape(p, totalPaginas)
  }

  const nomeArquivoLimpo = normalizarNomeCondo(dados.condominio.nome)
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_|_$/g, '') || 'condominio'

  doc.save(`Previsao_Orcamentaria_${dados.anoAlvo}_${nomeArquivoLimpo}.pdf`)
  return true
}
