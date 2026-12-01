// src/components/PrevisaoOrcamentaria2027.jsx
// Módulo isolado de Previsão Orçamentária 2027 Automática por Residencial
// com salvamento no Firestore (coleção 'orcamentos') e geração de Relatório PDF para Assembleia (AGO).

import React, { useState, useMemo, useEffect } from 'react'
import {
  Sparkles, FileDown, Save, RotateCcw, Building2, CheckCircle2,
  AlertCircle, TrendingUp, Percent, Calculator, Layers, ChevronDown,
  ChevronUp, Loader2, Shield, Wallet, Users, FileSpreadsheet
} from 'lucide-react'
import { collection, addDoc, updateDoc, doc, serverTimestamp } from 'firebase/firestore'
import { db } from '../firebase'
import { useFirestore } from '../hooks/useFirestore'
import { useAuth } from '../context/AuthContext'
import {
  PREMISSAS_PADRAO_2027,
  normalizarNomeCondo,
  fmtMoeda,
  fmtPerc,
  calcularPrevisaoAutomaticaCondominio,
  gerarPdfPrevisaoOrcamentaria
} from '../utils/previsaoOrcamentariaPdf'

export default function PrevisaoOrcamentaria2027({
  condominiosList = [],
  moradoresList = [],
  despesasLegadas = [],
  condominioSelecionadoExterno = ''
}) {
  const { user } = useAuth()
  const { items: allLancamentos = [] } = useFirestore('financeiro_lancamentos')
  const { items: allBoletos = [] } = useFirestore('boletos')
  const { items: allOrcamentos = [] } = useFirestore('orcamentos')

  const isAdmin = user?.role === 'Administrador'

  // Lista estrita de residenciais ativos (isolamento total)
  const condominiosAtivos = useMemo(() => {
    const ativos = (condominiosList || []).filter(c => c?.nome && c.status !== 'Inativo')
    if (!isAdmin && user?.condominio) {
      const uNorm = normalizarNomeCondo(user.condominio)
      return ativos.filter(c => normalizarNomeCondo(c.nome) === uNorm)
    }
    return ativos.sort((a, b) => (a.nome || '').localeCompare(b.nome || '', 'pt-BR'))
  }, [condominiosList, isAdmin, user?.condominio])

  const [condoNome, setCondoNome] = useState('')
  const [anoBase, setAnoBase] = useState(2026)
  const [anoAlvo, setAnoAlvo] = useState(2027)
  const [premissas, setPremissas] = useState({ ...PREMISSAS_PADRAO_2027 })
  const [ajustesManuais, setAjustesManuais] = useState({})
  const [unidadesOverride, setUnidadesOverride] = useState('')
  const [observacoes, setObservacoes] = useState('')
  const [indiceUnicoRapido, setIndiceUnicoRapido] = useState('5.5')

  const [grupoExpandido, setGrupoExpandido] = useState(null)
  const [salvando, setSalvando] = useState(false)
  const [gerandoPdf, setGerandoPdf] = useState(false)
  const [gerandoTodos, setGerandoTodos] = useState(false)
  const [progressoTodos, setProgressoTodos] = useState('')
  const [feedbackMsg, setFeedbackMsg] = useState(null)

  // Sincroniza seleção inicial com o condomínio válido
  useEffect(() => {
    if (condominiosAtivos.length === 0) return

    if (!isAdmin && user?.condominio) {
      const matchUser = condominiosAtivos.find(c => normalizarNomeCondo(c.nome) === normalizarNomeCondo(user.condominio))
      if (matchUser) {
        setCondoNome(matchUser.nome)
        return
      }
    }

    if (condominioSelecionadoExterno && condominioSelecionadoExterno !== 'Todos' && condominioSelecionadoExterno !== 'Alpha Soluções') {
      const matchExt = condominiosAtivos.find(c => normalizarNomeCondo(c.nome) === normalizarNomeCondo(condominioSelecionadoExterno))
      if (matchExt) {
        setCondoNome(matchExt.nome)
        return
      }
    }

    if (!condoNome || !condominiosAtivos.some(c => c.nome === condoNome)) {
      setCondoNome(condominiosAtivos[0].nome)
    }
  }, [condominiosAtivos, condominioSelecionadoExterno, isAdmin, user?.condominio])

  const condominioAtualObj = useMemo(() => {
    return condominiosAtivos.find(c => c.nome === condoNome) || null
  }, [condominiosAtivos, condoNome])

  // Procura previsão salva no Firestore para o condomínio + anoAlvo selecionados
  const previsaoSalvaAtual = useMemo(() => {
    if (!condoNome) return null
    const cNorm = normalizarNomeCondo(condoNome)
    return (allOrcamentos || []).find(o =>
      o.tipoRegistro === 'previsao_orcamentaria' &&
      normalizarNomeCondo(o.condominio) === cNorm &&
      Number(o.anoAlvo) === Number(anoAlvo)
    ) || null
  }, [allOrcamentos, condoNome, anoAlvo])

  // Carrega dados salvos ao trocar de condomínio ou anoAlvo
  useEffect(() => {
    if (previsaoSalvaAtual) {
      setPremissas({ ...PREMISSAS_PADRAO_2027, ...(previsaoSalvaAtual.premissas || {}) })
      setAjustesManuais(previsaoSalvaAtual.ajustesManuais || {})
      setObservacoes(previsaoSalvaAtual.observacoes || '')
      setUnidadesOverride(previsaoSalvaAtual.unidadesOverride ? String(previsaoSalvaAtual.unidadesOverride) : '')
      if (previsaoSalvaAtual.anoBase) setAnoBase(Number(previsaoSalvaAtual.anoBase))
    } else {
      setPremissas({ ...PREMISSAS_PADRAO_2027 })
      setAjustesManuais({})
      setObservacoes('')
      setUnidadesOverride('')
    }
    setFeedbackMsg(null)
    setGrupoExpandido(null)
  }, [condoNome, anoAlvo, previsaoSalvaAtual?.id])

  // Objeto do condomínio com override opcional de unidades
  const condominioEfetivo = useMemo(() => {
    if (!condominioAtualObj) return null
    const qtdManual = parseInt(unidadesOverride, 10)
    if (qtdManual > 0) {
      return { ...condominioAtualObj, unidades: qtdManual }
    }
    return condominioAtualObj
  }, [condominioAtualObj, unidadesOverride])

  // Cálculo automático em tempo real para o residencial selecionado
  const dadosPrevisao = useMemo(() => {
    if (!condominioEfetivo) return null
    return calcularPrevisaoAutomaticaCondominio({
      condominioObj: condominioEfetivo,
      lancamentos: allLancamentos,
      despesasLegadas,
      boletos: allBoletos,
      moradores: moradoresList,
      anoBase,
      anoAlvo,
      premissas,
      ajustesManuais
    })
  }, [condominioEfetivo, allLancamentos, despesasLegadas, allBoletos, moradoresList, anoBase, anoAlvo, premissas, ajustesManuais])

  // Resumo de todos os residenciais (somente para Admin) — cada um calculado separadamente!
  const resumoTodosResidenciais = useMemo(() => {
    if (!isAdmin) return []
    return condominiosAtivos.map(condo => {
      const cNorm = normalizarNomeCondo(condo.nome)
      const salva = (allOrcamentos || []).find(o =>
        o.tipoRegistro === 'previsao_orcamentaria' &&
        normalizarNomeCondo(o.condominio) === cNorm &&
        Number(o.anoAlvo) === Number(anoAlvo)
      )
      const condoComUnidades = salva?.unidadesOverride > 0
        ? { ...condo, unidades: Number(salva.unidadesOverride) }
        : condo

      const calc = calcularPrevisaoAutomaticaCondominio({
        condominioObj: condoComUnidades,
        lancamentos: allLancamentos,
        despesasLegadas,
        boletos: allBoletos,
        moradores: moradoresList,
        anoBase: salva?.anoBase || anoBase,
        anoAlvo,
        premissas: salva?.premissas ? { ...PREMISSAS_PADRAO_2027, ...salva.premissas } : PREMISSAS_PADRAO_2027,
        ajustesManuais: salva?.ajustesManuais || null
      })

      return {
        condo,
        salva,
        dados: calc
      }
    })
  }, [isAdmin, condominiosAtivos, allOrcamentos, allLancamentos, despesasLegadas, allBoletos, moradoresList, anoBase, anoAlvo])

  const atualizarPremissa = (campo, valor) => {
    setPremissas(prev => ({ ...prev, [campo]: valor }))
  }

  const aplicarIndiceUnico = () => {
    const idx = parseFloat(indiceUnicoRapido)
    if (isNaN(idx)) return
    setPremissas(prev => ({
      ...prev,
      reajustePessoal: idx,
      reajusteConcessionarias: idx,
      reajusteManutencao: idx,
      reajusteContratos: idx,
      reajusteAdmin: idx,
      reajusteOutros: idx
    }))
    // Limpa reajustes individuais manuais para refletir o índice único
    setAjustesManuais(prev => {
      const novo = {}
      Object.entries(prev || {}).forEach(([k, v]) => {
        if (v?.previstoMensalManual !== undefined && v?.previstoMensalManual !== '') {
          novo[k] = { previstoMensalManual: v.previstoMensalManual }
        }
      })
      return novo
    })
    setFeedbackMsg({ tipo: 'info', texto: `Índice de ${idx.toFixed(1)}% aplicado a todos os grupos orçamentários.` })
  }

  const handleValorMensalManual = (grupoId, valorStr) => {
    setAjustesManuais(prev => ({
      ...prev,
      [grupoId]: {
        ...(prev[grupoId] || {}),
        previstoMensalManual: valorStr === '' ? '' : valorStr
      }
    }))
  }

  const handleReajusteGrupoManual = (grupoId, valorStr) => {
    setAjustesManuais(prev => ({
      ...prev,
      [grupoId]: {
        ...(prev[grupoId] || {}),
        reajusteManual: valorStr,
        previstoMensalManual: '' // limpa override de valor para recalcular pelo novo %
      }
    }))
  }

  const handleRecalcularAutomatico = () => {
    setPremissas({ ...PREMISSAS_PADRAO_2027 })
    setAjustesManuais({})
    setUnidadesOverride('')
    setFeedbackMsg({ tipo: 'info', texto: `Valores recalculados automaticamente com base nos lançamentos de ${anoBase} do ${condoNome}.` })
  }

  const handleSalvarPrevisao = async () => {
    if (!dadosPrevisao || !condominioAtualObj) return
    setSalvando(true)
    setFeedbackMsg(null)
    try {
      const payload = {
        tipoRegistro: 'previsao_orcamentaria',
        condominio: condominioAtualObj.nome,
        condominioId: condominioAtualObj.id || '',
        anoBase: Number(anoBase),
        anoAlvo: Number(anoAlvo),
        premissas,
        ajustesManuais,
        unidadesOverride: parseInt(unidadesOverride, 10) || 0,
        observacoes: observacoes || '',
        resumo: dadosPrevisao.resumo,
        rateioResumo: {
          totalUnidades: dadosPrevisao.rateio.totalUnidades,
          cotaAtualBase: dadosPrevisao.rateio.cotaAtualBase,
          cotaTotalPrevista2027: dadosPrevisao.rateio.cotaTotalPrevista2027,
          diferencaCotaPerc: dadosPrevisao.rateio.diferencaCotaPerc
        },
        linhasResumo: dadosPrevisao.linhasGrupos.map(l => ({
          id: l.id,
          nome: l.nome,
          mediaMensalBase: l.mediaMensalBase,
          reajustePerc: l.reajustePerc,
          previstoMensal: l.previstoMensal,
          previstoAnual: l.previstoAnual
        })),
        autorNome: user?.nome || 'Administração Alpha',
        autorEmail: user?.email || '',
        atualizadoEm: new Date().toISOString(),
        _updatedAt: serverTimestamp()
      }

      if (previsaoSalvaAtual?.id) {
        await updateDoc(doc(db, 'orcamentos', previsaoSalvaAtual.id), payload)
      } else {
        await addDoc(collection(db, 'orcamentos'), {
          ...payload,
          criadoEm: new Date().toISOString(),
          _createdAt: serverTimestamp()
        })
      }

      setFeedbackMsg({
        tipo: 'sucesso',
        texto: `Previsão Orçamentária ${anoAlvo} do ${condominioAtualObj.nome} salva com sucesso!`
      })
    } catch (err) {
      console.error('Erro ao salvar previsão orçamentária:', err)
      setFeedbackMsg({
        tipo: 'erro',
        texto: `Não foi possível salvar no banco de dados: ${err?.message || 'erro desconhecido'}`
      })
    } finally {
      setSalvando(false)
    }
  }

  const handleGerarPdfIndividual = async (dadosAlvo = dadosPrevisao, obsAlvo = observacoes) => {
    if (!dadosAlvo) return
    setGerandoPdf(true)
    try {
      await gerarPdfPrevisaoOrcamentaria(dadosAlvo, {
        usuarioEmissor: user?.nome || user?.email || 'Administração Alpha',
        observacoes: obsAlvo
      })
      setFeedbackMsg({
        tipo: 'sucesso',
        texto: `Relatório PDF da Previsão ${dadosAlvo.anoAlvo} gerado para ${dadosAlvo.condominio.nome}!`
      })
    } catch (err) {
      console.error('Erro ao gerar PDF de previsão:', err)
      setFeedbackMsg({
        tipo: 'erro',
        texto: `Erro ao gerar PDF: ${err?.message || 'tente novamente.'}`
      })
    } finally {
      setGerandoPdf(false)
    }
  }

  const handleGerarTodosPdfsSeparados = async () => {
    if (resumoTodosResidenciais.length === 0) return
    if (!window.confirm(`Deseja baixar ${resumoTodosResidenciais.length} relatórios PDF individuais (um arquivo separado para cada residencial)?`)) {
      return
    }
    setGerandoTodos(true)
    try {
      for (let i = 0; i < resumoTodosResidenciais.length; i++) {
        const item = resumoTodosResidenciais[i]
        setProgressoTodos(`Gerando ${i + 1}/${resumoTodosResidenciais.length}: ${item.condo.nome}...`)
        await gerarPdfPrevisaoOrcamentaria(item.dados, {
          usuarioEmissor: user?.nome || user?.email || 'Administração Alpha',
          observacoes: item.salva?.observacoes || ''
        })
        // Pequena pausa para o navegador processar cada download separadamente sem bloquear
        await new Promise(r => setTimeout(r, 450))
      }
      setFeedbackMsg({
        tipo: 'sucesso',
        texto: `${resumoTodosResidenciais.length} relatórios individuais de Previsão ${anoAlvo} foram gerados separadamente!`
      })
    } catch (err) {
      console.error('Erro ao gerar lote de PDFs:', err)
      setFeedbackMsg({ tipo: 'erro', texto: `Erro durante a geração: ${err?.message || ''}` })
    } finally {
      setGerandoTodos(false)
      setProgressoTodos('')
    }
  }

  if (condominiosAtivos.length === 0) {
    return (
      <div className="bg-white rounded-2xl shadow-sm border border-cream-200 p-10 text-center">
        <Building2 size={36} className="mx-auto text-gray-300 mb-3" />
        <h3 className="text-base font-bold text-gray-700">Nenhum residencial ativo encontrado</h3>
        <p className="text-sm text-gray-500 mt-1">
          Cadastre um condomínio em <strong>Gestão &gt; Condomínios &amp; Unidades</strong> para gerar a Previsão Orçamentária 2027 automática.
        </p>
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-6 animate-fade-in">
      {/* Cabeçalho e Seletor Estrito de Residencial */}
      <div className="bg-white rounded-2xl shadow-sm border border-cream-200 p-5 lg:p-6">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-5 border-b border-cream-200">
          <div>
            <div className="flex items-center gap-2">
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                <Sparkles size={13} /> Projeção Automática por Residencial
              </span>
              {previsaoSalvaAtual && (
                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-bold bg-blue-50 text-blue-700 border border-blue-200">
                  <CheckCircle2 size={13} /> Salva no Sistema
                </span>
              )}
            </div>
            <h2 className="text-xl font-bold text-[#233044] mt-2">
              Previsão Orçamentária {anoAlvo} — {condoNome}
            </h2>
            <p className="text-xs text-gray-500 mt-1">
              Calculada automaticamente a partir do histórico real de <strong>{anoBase}</strong> exclusivamente deste residencial, pronta para apresentação em Assembleia (AGO).
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <div className="flex flex-col">
              <label className="text-[10px] font-bold text-gray-400 uppercase tracking-wider mb-0.5">Residencial</label>
              <select
                className="input py-2 px-3 text-sm font-bold text-[#233044] min-w-[230px]"
                value={condoNome}
                onChange={e => setCondoNome(e.target.value)}
                disabled={!isAdmin && condominiosAtivos.length <= 1}
              >
                {condominiosAtivos.map(c => (
                  <option key={c.id || c.nome} value={c.nome}>{c.nome}</option>
                ))}
              </select>
            </div>

            <div className="flex flex-col">
              <label className="text-[10px] font-bold text-gray-400 uppercase tracking-wider mb-0.5">Base</label>
              <select
                className="input py-2 px-3 text-sm font-semibold w-24"
                value={anoBase}
                onChange={e => setAnoBase(Number(e.target.value))}
              >
                {[2024, 2025, 2026].map(a => <option key={a} value={a}>{a}</option>)}
              </select>
            </div>

            <div className="flex flex-col">
              <label className="text-[10px] font-bold text-gray-400 uppercase tracking-wider mb-0.5">Exercício</label>
              <select
                className="input py-2 px-3 text-sm font-bold text-brand-700 w-24"
                value={anoAlvo}
                onChange={e => setAnoAlvo(Number(e.target.value))}
              >
                {[2027, 2028].map(a => <option key={a} value={a}>{a}</option>)}
              </select>
            </div>
          </div>
        </div>

        {/* Barra de Status da Base Histórica + Botões de Ação */}
        {dadosPrevisao && (
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 pt-4">
            <div className="text-xs text-gray-600 flex flex-wrap items-center gap-3">
              {dadosPrevisao.mesesApurados > 0 ? (
                <span className="inline-flex items-center gap-1.5 bg-slate-100 px-3 py-1.5 rounded-lg font-medium text-slate-700">
                  <Layers size={14} className="text-brand-600" />
                  Base {anoBase}: <strong>{dadosPrevisao.qtdLancamentosDespesaBase} lançamentos</strong> em <strong>{dadosPrevisao.mesesApurados} mês(es)</strong>
                </span>
              ) : (
                <span className="inline-flex items-center gap-1.5 bg-amber-50 border border-amber-200 px-3 py-1.5 rounded-lg font-medium text-amber-800">
                  <AlertCircle size={14} className="text-amber-600" />
                  Sem despesas lançadas em {anoBase} para este residencial — você pode preencher os valores mensais previstos diretamente na tabela abaixo.
                </span>
              )}

              {dadosPrevisao.boletosTotalCount > 0 && (
                <span className="inline-flex items-center gap-1.5 bg-slate-100 px-3 py-1.5 rounded-lg font-medium text-slate-700">
                  Inadimplência apurada ({anoBase}): <strong>{fmtPerc(dadosPrevisao.inadimplenciaHistoricaPerc)}</strong>
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleRecalcularAutomatico}
                className="btn-secondary text-xs py-2 px-3 flex items-center gap-1.5"
                title="Restaurar índices padrão e recalcular com base nos lançamentos"
              >
                <RotateCcw size={14} /> Recalcular Base
              </button>

              <button
                type="button"
                onClick={handleSalvarPrevisao}
                disabled={salvando}
                className="btn-secondary text-xs py-2 px-3.5 flex items-center gap-1.5 border-brand-300 text-brand-700 hover:bg-brand-50 font-bold"
              >
                {salvando ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
                {salvando ? 'Salvando...' : 'Salvar Previsão'}
              </button>

              <button
                type="button"
                onClick={() => handleGerarPdfIndividual()}
                disabled={gerandoPdf}
                className="btn-primary text-xs py-2 px-4 flex items-center gap-1.5 bg-[#233044] hover:bg-[#1a2434]"
              >
                {gerandoPdf ? <Loader2 size={14} className="animate-spin" /> : <FileDown size={15} />}
                {gerandoPdf ? 'Gerando PDF...' : `Gerar Relatório PDF (${anoAlvo})`}
              </button>
            </div>
          </div>
        )}

        {feedbackMsg && (
          <div className={`mt-4 px-4 py-2.5 rounded-xl text-xs font-semibold flex items-center gap-2 border ${
            feedbackMsg.tipo === 'sucesso' ? 'bg-emerald-50 border-emerald-200 text-emerald-800' :
            feedbackMsg.tipo === 'erro' ? 'bg-red-50 border-red-200 text-red-800' :
            'bg-blue-50 border-blue-200 text-blue-800'
          }`}>
            {feedbackMsg.tipo === 'sucesso' ? <CheckCircle2 size={15} /> : <AlertCircle size={15} />}
            <span>{feedbackMsg.texto}</span>
          </div>
        )}
      </div>

      {/* 4 Cards KPI Executivos */}
      {dadosPrevisao && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-white rounded-2xl p-5 border border-cream-200 shadow-sm">
            <p className="text-[11px] font-bold text-gray-400 uppercase tracking-wider">Média Mensal Real ({anoBase})</p>
            <p className="text-2xl font-extrabold text-gray-800 mt-1.5">{fmtMoeda(dadosPrevisao.resumo.totalMediaMensalBase)}</p>
            <p className="text-xs text-gray-500 mt-1">
              Total apurado: {fmtMoeda(dadosPrevisao.resumo.totalRealizadoBaseAnual)}
            </p>
          </div>

          <div className="bg-white rounded-2xl p-5 border border-cream-200 shadow-sm">
            <p className="text-[11px] font-bold text-gray-400 uppercase tracking-wider">Arrecadação Mensal ({anoAlvo})</p>
            <p className="text-2xl font-extrabold text-[#233044] mt-1.5">{fmtMoeda(dadosPrevisao.resumo.totalArrecadacaoMensal)}</p>
            <p className="text-xs text-gray-500 mt-1">
              Desp. Ordinárias: {fmtMoeda(dadosPrevisao.resumo.totalDespesasOrdinariasMensal)}
            </p>
          </div>

          <div className="bg-white rounded-2xl p-5 border border-cream-200 shadow-sm">
            <p className="text-[11px] font-bold text-gray-400 uppercase tracking-wider">Orçamento Anual ({anoAlvo})</p>
            <p className="text-2xl font-extrabold text-emerald-700 mt-1.5">{fmtMoeda(dadosPrevisao.resumo.totalArrecadacaoAnual)}</p>
            <p className="text-xs text-gray-500 mt-1">
              Fundo Reserva/Ano: {fmtMoeda(dadosPrevisao.resumo.fundoReservaAnual)}
            </p>
          </div>

          <div className="bg-[#233044] text-white rounded-2xl p-5 shadow-md">
            <p className="text-[11px] font-bold text-[#DCE8E3] uppercase tracking-wider">Cota Média Estimada ({anoAlvo})</p>
            <p className="text-2xl font-extrabold text-white mt-1.5">{fmtMoeda(dadosPrevisao.rateio.cotaTotalPrevista2027)}</p>
            <p className="text-xs text-[#DCE8E3] mt-1">
              {dadosPrevisao.rateio.cotaAtualBase > 0 ? (
                <>
                  Atual: {fmtMoeda(dadosPrevisao.rateio.cotaAtualBase)}{' '}
                  <span className="font-bold">
                    ({dadosPrevisao.rateio.diferencaCotaPerc >= 0 ? '+' : ''}{dadosPrevisao.rateio.diferencaCotaPerc.toFixed(1)}%)
                  </span>
                </>
              ) : (
                `${dadosPrevisao.rateio.totalUnidades} unidades consideradas`
              )}
            </p>
          </div>
        </div>
      )}

      {/* Painel de Premissas de Projeção */}
      {dadosPrevisao && (
        <div className="bg-white rounded-2xl shadow-sm border border-cream-200 p-5 lg:p-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
            <h3 className="text-base font-bold text-[#233044] flex items-center gap-2">
              <Calculator size={18} className="text-[#6E8B85]" /> Premissas da Projeção {anoAlvo}
            </h3>

            <div className="flex items-center gap-2 bg-slate-50 p-1.5 rounded-xl border border-slate-200">
              <span className="text-xs font-semibold text-gray-600 pl-2">Reajuste único (%):</span>
              <input
                type="number"
                step="0.1"
                value={indiceUnicoRapido}
                onChange={e => setIndiceUnicoRapido(e.target.value)}
                className="w-16 px-2 py-1 text-xs font-bold text-center border border-slate-300 rounded-lg bg-white"
              />
              <button
                type="button"
                onClick={aplicarIndiceUnico}
                className="px-3 py-1 rounded-lg bg-[#233044] text-white text-xs font-bold hover:bg-[#1a2434] transition-colors"
              >
                Aplicar a todos
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {/* Bloco A: Fundos e Segurança */}
            <div className="bg-[#F7F7F2] rounded-xl p-4 border border-cream-200 flex flex-col gap-3">
              <h4 className="text-xs font-bold text-[#233044] uppercase tracking-wider flex items-center gap-1.5">
                <Shield size={14} className="text-[#6E8B85]" /> Fundos e Segurança
              </h4>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-[11px] font-bold text-gray-500">Fundo Reserva (%)</label>
                  <input
                    type="number"
                    step="0.5"
                    className="input bg-white py-1.5 text-sm mt-1"
                    value={premissas.fundoReservaPerc}
                    onChange={e => atualizarPremissa('fundoReservaPerc', e.target.value)}
                  />
                </div>
                <div>
                  <label className="text-[11px] font-bold text-gray-500">Inadimplência (%)</label>
                  <input
                    type="number"
                    step="0.5"
                    className="input bg-white py-1.5 text-sm mt-1"
                    value={premissas.inadimplenciaPerc}
                    onChange={e => atualizarPremissa('inadimplenciaPerc', e.target.value)}
                  />
                </div>
              </div>
              <div>
                <label className="text-[11px] font-bold text-gray-500">Fundo de Obras / Melhorias (R$/mês)</label>
                <input
                  type="number"
                  step="50"
                  className="input bg-white py-1.5 text-sm mt-1"
                  value={premissas.fundoObrasMensal}
                  onChange={e => atualizarPremissa('fundoObrasMensal', e.target.value)}
                />
              </div>
            </div>

            {/* Bloco B: Base de Cálculo e Unidades */}
            <div className="bg-[#F7F7F2] rounded-xl p-4 border border-cream-200 flex flex-col gap-3">
              <h4 className="text-xs font-bold text-[#233044] uppercase tracking-wider flex items-center gap-1.5">
                <Users size={14} className="text-[#6E8B85]" /> Base e Rateio
              </h4>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-[11px] font-bold text-gray-500">Nº de Unidades</label>
                  <input
                    type="number"
                    min="1"
                    placeholder={String(dadosPrevisao.rateio.totalUnidades)}
                    className="input bg-white py-1.5 text-sm mt-1 font-bold"
                    value={unidadesOverride}
                    onChange={e => setUnidadesOverride(e.target.value)}
                  />
                </div>
                <div>
                  <label className="text-[11px] font-bold text-gray-500">Receitas Acessórias (R$/mês)</label>
                  <input
                    type="number"
                    step="50"
                    className="input bg-white py-1.5 text-sm mt-1"
                    value={premissas.receitasAcessoriasMensal}
                    onChange={e => atualizarPremissa('receitasAcessoriasMensal', e.target.value)}
                  />
                </div>
              </div>
              <div>
                <label className="text-[11px] font-bold text-gray-500">Cálculo da Média Histórica ({anoBase})</label>
                <select
                  className="input bg-white py-1.5 text-xs font-semibold mt-1"
                  value={premissas.criterioDivisaoMeses}
                  onChange={e => atualizarPremissa('criterioDivisaoMeses', e.target.value)}
                >
                  <option value="meses_com_dados">Dividir pelos meses com movimentação ({dadosPrevisao.mesesApurados || 12} meses)</option>
                  <option value="12_meses">Dividir fixo por 12 meses</option>
                </select>
              </div>
            </div>

            {/* Bloco C: Provisões & Critério */}
            <div className="bg-[#F7F7F2] rounded-xl p-4 border border-cream-200 flex flex-col gap-3">
              <h4 className="text-xs font-bold text-[#233044] uppercase tracking-wider flex items-center gap-1.5">
                <Wallet size={14} className="text-[#6E8B85]" /> Opções Complementares
              </h4>
              <div>
                <label className="text-[11px] font-bold text-gray-500">Tipo de Rateio no Relatório</label>
                <select
                  className="input bg-white py-1.5 text-xs font-semibold mt-1"
                  value={premissas.tipoRateio}
                  onChange={e => atualizarPremissa('tipoRateio', e.target.value)}
                >
                  <option value="Cota Igual">Cota Igualitária</option>
                  <option value="Fração Ideal">Fração Ideal</option>
                </select>
              </div>

              <label className="flex items-start gap-2.5 p-2.5 rounded-lg bg-white border border-cream-200 cursor-pointer mt-1">
                <input
                  type="checkbox"
                  checked={Boolean(premissas.incluirProvisao13Ferias)}
                  onChange={e => atualizarPremissa('incluirProvisao13Ferias', e.target.checked)}
                  className="w-4 h-4 mt-0.5 rounded text-brand-600"
                />
                <div className="text-xs">
                  <span className="font-bold text-gray-700 block">Provisão 13º Salário e Férias</span>
                  <span className="text-[11px] text-gray-500">Acrescenta 16,67%/mês sobre o grupo Pessoal (caso não esteja diluído).</span>
                </div>
              </label>
            </div>
          </div>
        </div>
      )}

      {/* Tabela Interativa: Realizado 2026 x Previsto 2027 */}
      {dadosPrevisao && (
        <div className="bg-white rounded-2xl shadow-sm border border-cream-200 overflow-hidden">
          <div className="p-5 border-b border-cream-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h3 className="text-base font-bold text-[#233044] flex items-center gap-2">
                <TrendingUp size={18} className="text-[#6E8B85]" /> Quadro Orçamentário {anoAlvo} (Editável)
              </h3>
              <p className="text-xs text-gray-500">
                Você pode ajustar o percentual de reajuste ou digitar diretamente o valor mensal previsto em qualquer linha. Clique no grupo para ver o detalhamento de {anoBase}.
              </p>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-[#233044] text-white text-[11px] uppercase tracking-wider">
                  <th className="p-3.5 font-bold">Grupo de Despesas</th>
                  <th className="p-3.5 font-bold text-right">Total {anoBase}</th>
                  <th className="p-3.5 font-bold text-right">Média/Mês {anoBase}</th>
                  <th className="p-3.5 font-bold text-center">Reajuste (%)</th>
                  <th className="p-3.5 font-bold text-right">Previsto/Mês {anoAlvo}</th>
                  <th className="p-3.5 font-bold text-right">Previsto Anual {anoAlvo}</th>
                  <th className="p-3.5 font-bold text-center">Part. %</th>
                </tr>
              </thead>
              <tbody className="text-sm">
                {dadosPrevisao.linhasGrupos.map(g => {
                  const isExp = grupoExpandido === g.id
                  const valManualStr = ajustesManuais?.[g.id]?.previstoMensalManual
                  return (
                    <React.Fragment key={g.id}>
                      <tr className="border-b border-cream-100 hover:bg-slate-50/70 transition-colors">
                        <td className="p-3.5">
                          <button
                            type="button"
                            onClick={() => setGrupoExpandido(isExp ? null : g.id)}
                            className="flex items-center gap-2 text-left font-semibold text-gray-800 hover:text-brand-700"
                          >
                            {g.subcategorias.length > 0 ? (
                              isExp ? <ChevronUp size={15} className="text-gray-400" /> : <ChevronDown size={15} className="text-gray-400" />
                            ) : (
                              <span className="w-3.5" />
                            )}
                            <span>{g.nome}</span>
                            {g.qtdLancamentos > 0 && (
                              <span className="text-[10px] font-bold bg-slate-100 text-slate-500 px-1.5 py-0.5 rounded">
                                {g.qtdLancamentos} lanç.
                              </span>
                            )}
                          </button>
                        </td>
                        <td className="p-3.5 text-right text-gray-500">{fmtMoeda(g.realizadoAnualBase)}</td>
                        <td className="p-3.5 text-right font-medium text-gray-700">{fmtMoeda(g.mediaMensalBase)}</td>
                        <td className="p-3.5 text-center">
                          <div className="inline-flex items-center gap-1">
                            <input
                              type="number"
                              step="0.5"
                              className="w-16 px-2 py-1 text-center text-xs font-bold border border-slate-200 rounded-lg bg-white"
                              value={ajustesManuais?.[g.id]?.reajusteManual ?? g.reajustePerc}
                              onChange={e => handleReajusteGrupoManual(g.id, e.target.value)}
                            />
                            <span className="text-xs text-gray-400">%</span>
                          </div>
                        </td>
                        <td className="p-3.5 text-right">
                          <input
                            type="number"
                            step="10"
                            placeholder={g.previstoMensal.toFixed(2)}
                            value={valManualStr !== undefined && valManualStr !== '' ? valManualStr : g.previstoMensal.toFixed(2)}
                            onChange={e => handleValorMensalManual(g.id, e.target.value)}
                            className={`w-32 px-2.5 py-1 text-right text-sm font-bold border rounded-lg ${
                              g.editadoManual
                                ? 'border-amber-400 bg-amber-50/50 text-amber-900'
                                : 'border-slate-200 bg-white text-[#233044]'
                            }`}
                          />
                        </td>
                        <td className="p-3.5 text-right font-semibold text-gray-800">{fmtMoeda(g.previstoAnual)}</td>
                        <td className="p-3.5 text-center text-xs font-bold text-slate-500">{fmtPerc(g.participacaoPerc)}</td>
                      </tr>

                      {isExp && g.subcategorias.length > 0 && (
                        <tr className="bg-slate-50/80 border-b border-cream-200">
                          <td colSpan="7" className="px-8 py-3">
                            <p className="text-[11px] font-bold text-slate-500 uppercase mb-2">
                              Composição apurada em {anoBase} neste grupo:
                            </p>
                            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                              {g.subcategorias.slice(0, 9).map((s, idx) => (
                                <div key={idx} className="flex items-center justify-between bg-white px-3 py-1.5 rounded-lg border border-slate-200 text-xs">
                                  <span className="text-slate-700 truncate pr-2" title={s.nome}>{s.nome}</span>
                                  <span className="font-bold text-slate-800 whitespace-nowrap">{fmtMoeda(s.mediaMensal)}/mês</span>
                                </div>
                              ))}
                            </div>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  )
                })}

                {dadosPrevisao.provisao13FeriasMensal > 0 && (
                  <tr className="border-b border-cream-100 bg-blue-50/30">
                    <td className="p-3.5 font-semibold text-blue-900">Provisão Mensal 13º Salário &amp; Férias (16,67% s/ Pessoal)</td>
                    <td className="p-3.5 text-right text-gray-400">—</td>
                    <td className="p-3.5 text-right text-gray-400">—</td>
                    <td className="p-3.5 text-center text-xs font-bold text-blue-700">Provisão</td>
                    <td className="p-3.5 text-right font-bold text-blue-900">{fmtMoeda(dadosPrevisao.provisao13FeriasMensal)}</td>
                    <td className="p-3.5 text-right font-semibold text-blue-900">{fmtMoeda(dadosPrevisao.provisao13FeriasMensal * 12)}</td>
                    <td className="p-3.5 text-center text-xs text-blue-700">—</td>
                  </tr>
                )}

                {/* Subtotal Ordinárias */}
                <tr className="bg-[#DCE8E3]/70 font-bold text-[#233044] border-b border-slate-300">
                  <td className="p-3.5">SUBTOTAL DESPESAS ORDINÁRIAS</td>
                  <td className="p-3.5 text-right">{fmtMoeda(dadosPrevisao.resumo.totalRealizadoBaseAnual)}</td>
                  <td className="p-3.5 text-right">{fmtMoeda(dadosPrevisao.resumo.totalMediaMensalBase)}</td>
                  <td className="p-3.5 text-center">
                    {dadosPrevisao.resumo.variacaoGlobalPerc >= 0 ? '+' : ''}{dadosPrevisao.resumo.variacaoGlobalPerc.toFixed(1)}%
                  </td>
                  <td className="p-3.5 text-right text-base">{fmtMoeda(dadosPrevisao.resumo.totalDespesasOrdinariasMensal)}</td>
                  <td className="p-3.5 text-right">{fmtMoeda(dadosPrevisao.resumo.totalDespesasOrdinariasAnual)}</td>
                  <td className="p-3.5 text-center">100%</td>
                </tr>

                {/* Extras: Inadimplência, Fundo Reserva, Fundo Obras */}
                {dadosPrevisao.resumo.receitasAcessoriasMensal > 0 && (
                  <tr className="border-b border-cream-100 text-emerald-700">
                    <td className="p-3 pl-6 font-medium">(-) Receitas Acessórias / Abatimentos</td>
                    <td colSpan="3" />
                    <td className="p-3 text-right font-semibold">- {fmtMoeda(dadosPrevisao.resumo.receitasAcessoriasMensal)}</td>
                    <td className="p-3 text-right">- {fmtMoeda(dadosPrevisao.resumo.receitasAcessoriasMensal * 12)}</td>
                    <td />
                  </tr>
                )}
                {dadosPrevisao.resumo.fatorInadimplenciaMensal > 0 && (
                  <tr className="border-b border-cream-100 text-slate-600">
                    <td className="p-3 pl-6 font-medium">(+) Margem de Segurança p/ Inadimplência ({fmtPerc(premissas.inadimplenciaPerc)})</td>
                    <td colSpan="3" />
                    <td className="p-3 text-right font-semibold">{fmtMoeda(dadosPrevisao.resumo.fatorInadimplenciaMensal)}</td>
                    <td className="p-3 text-right">{fmtMoeda(dadosPrevisao.resumo.fatorInadimplenciaMensal * 12)}</td>
                    <td />
                  </tr>
                )}
                {dadosPrevisao.resumo.fundoReservaMensal > 0 && (
                  <tr className="border-b border-cream-100 text-slate-600">
                    <td className="p-3 pl-6 font-medium">(+) Fundo de Reserva Obrigatório ({fmtPerc(premissas.fundoReservaPerc)})</td>
                    <td colSpan="3" />
                    <td className="p-3 text-right font-semibold">{fmtMoeda(dadosPrevisao.resumo.fundoReservaMensal)}</td>
                    <td className="p-3 text-right">{fmtMoeda(dadosPrevisao.resumo.fundoReservaAnual)}</td>
                    <td />
                  </tr>
                )}
                {dadosPrevisao.resumo.fundoObrasMensal > 0 && (
                  <tr className="border-b border-cream-100 text-slate-600">
                    <td className="p-3 pl-6 font-medium">(+) Fundo de Obras / Melhorias Programadas</td>
                    <td colSpan="3" />
                    <td className="p-3 text-right font-semibold">{fmtMoeda(dadosPrevisao.resumo.fundoObrasMensal)}</td>
                    <td className="p-3 text-right">{fmtMoeda(dadosPrevisao.resumo.fundoObrasAnual)}</td>
                    <td />
                  </tr>
                )}

                {/* Total Geral */}
                <tr className="bg-[#233044] text-white font-extrabold">
                  <td className="p-4 text-sm">TOTAL GERAL A ARRECADAR ({anoAlvo})</td>
                  <td colSpan="3" className="p-4 text-right text-xs text-[#DCE8E3] font-normal">
                    Cota média ({dadosPrevisao.rateio.totalUnidades} unid.): <strong className="text-white">{fmtMoeda(dadosPrevisao.rateio.cotaTotalPrevista2027)}</strong>
                  </td>
                  <td className="p-4 text-right text-base text-emerald-300">{fmtMoeda(dadosPrevisao.resumo.totalArrecadacaoMensal)}</td>
                  <td className="p-4 text-right text-base">{fmtMoeda(dadosPrevisao.resumo.totalArrecadacaoAnual)}</td>
                  <td />
                </tr>
              </tbody>
            </table>
          </div>

          {/* Observações para constar no PDF */}
          <div className="p-5 bg-[#F7F7F2] border-t border-cream-200">
            <label className="text-xs font-bold text-[#233044] uppercase tracking-wider block mb-1.5">
              Observações e Justificativas para constar no Relatório da Assembleia (Opcional)
            </label>
            <textarea
              rows={2}
              className="input bg-white text-sm resize-none"
              value={observacoes}
              onChange={e => setObservacoes(e.target.value)}
              placeholder="Ex.: Previsão contempla reajuste salarial da categoria, manutenção preventiva dos elevadores e recomposição do fundo de reserva..."
            />
          </div>
        </div>
      )}

      {/* Visão Geral de Todos os Residenciais Separadamente (Exclusivo Admin) */}
      {isAdmin && resumoTodosResidenciais.length > 1 && (
        <div className="bg-white rounded-2xl shadow-sm border border-cream-200 overflow-hidden">
          <div className="p-5 border-b border-cream-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h3 className="text-base font-bold text-[#233044] flex items-center gap-2">
                <FileSpreadsheet size={18} className="text-[#6E8B85]" /> Emissão Individual por Residencial ({resumoTodosResidenciais.length} condomínios)
              </h3>
              <p className="text-xs text-gray-500">
                Cada residencial possui sua própria previsão isolada e seu próprio relatório PDF exclusivo para assembleia.
              </p>
            </div>

            <button
              type="button"
              onClick={handleGerarTodosPdfsSeparados}
              disabled={gerandoTodos}
              className="btn-secondary text-xs py-2 px-4 font-bold border-[#233044] text-[#233044] hover:bg-slate-100 flex items-center gap-1.5"
            >
              {gerandoTodos ? <Loader2 size={14} className="animate-spin" /> : <FileDown size={14} />}
              {gerandoTodos ? progressoTodos : `Baixar PDFs de Todos Separadamente`}
            </button>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="bg-slate-50 border-b border-cream-200 text-[11px] uppercase text-gray-500">
                  <th className="p-3.5 font-bold">Residencial</th>
                  <th className="p-3.5 font-bold text-center">Base {anoBase}</th>
                  <th className="p-3.5 font-bold text-right">Média/Mês {anoBase}</th>
                  <th className="p-3.5 font-bold text-right">Previsto/Mês {anoAlvo}</th>
                  <th className="p-3.5 font-bold text-right">Cota Média {anoAlvo}</th>
                  <th className="p-3.5 font-bold text-center">Status</th>
                  <th className="p-3.5 font-bold text-right">Ações</th>
                </tr>
              </thead>
              <tbody>
                {resumoTodosResidenciais.map(item => (
                  <tr
                    key={item.condo.id || item.condo.nome}
                    className={`border-b border-cream-100 hover:bg-slate-50/70 transition-colors ${
                      item.condo.nome === condoNome ? 'bg-emerald-50/40' : ''
                    }`}
                  >
                    <td className="p-3.5 font-bold text-[#233044]">
                      {item.condo.nome}
                      <span className="block text-[11px] font-normal text-gray-400">
                        {item.dados.rateio.totalUnidades} unid.
                      </span>
                    </td>
                    <td className="p-3.5 text-center text-xs text-gray-500">
                      {item.dados.mesesApurados > 0 ? `${item.dados.mesesApurados} meses` : 'Sem lanç.'}
                    </td>
                    <td className="p-3.5 text-right text-gray-600">{fmtMoeda(item.dados.resumo.totalMediaMensalBase)}</td>
                    <td className="p-3.5 text-right font-bold text-[#233044]">{fmtMoeda(item.dados.resumo.totalArrecadacaoMensal)}</td>
                    <td className="p-3.5 text-right font-bold text-emerald-700">{fmtMoeda(item.dados.rateio.cotaTotalPrevista2027)}</td>
                    <td className="p-3.5 text-center">
                      {item.salva ? (
                        <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-emerald-100 text-emerald-700">Salva</span>
                      ) : (
                        <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-slate-100 text-slate-600">Automática</span>
                      )}
                    </td>
                    <td className="p-3.5 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            setCondoNome(item.condo.nome)
                            window.scrollTo({ top: 0, behavior: 'smooth' })
                          }}
                          className="px-2.5 py-1 rounded-lg border border-slate-200 text-xs font-semibold text-gray-700 hover:bg-slate-100"
                        >
                          Revisar
                        </button>
                        <button
                          type="button"
                          onClick={() => handleGerarPdfIndividual(item.dados, item.salva?.observacoes || '')}
                          className="px-2.5 py-1 rounded-lg bg-[#233044] text-white text-xs font-bold hover:bg-[#1a2434] inline-flex items-center gap-1"
                        >
                          <FileDown size={13} /> PDF
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  )
}
