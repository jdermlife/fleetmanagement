import type { CSSProperties, ReactNode } from 'react'
import { useEffect, useMemo, useState } from 'react'
import { ArchiveRestore, ChevronDown, X } from 'lucide-react'

import {
  createProfileHistory,
  getErrorMessage,
  listProfileHistory,
} from '../../api'
import { fetchAutosaveDraft } from '../../autosave/draftApi'
import FinancialJourneyGuide, {
  type JourneyStep,
  type JourneyStepId,
} from '../../components/financial-health/FinancialJourneyGuide'
import FinancialHealthJourneyMenu from '../../components/financial-health/FinancialHealthJourneyMenu'
import SelectedProfileIdCard from '../../components/profile/SelectedProfileIdCard'
import { useAuthorization } from '../../hooks/useAuthorization'
import { usePaidScoreCertificationAccess } from '../../hooks/usePaidScoreCertificationAccess'
import { useSelectedAnalysisEntity } from '../../hooks/useSelectedAnalysisEntity'
import {
  hasReachedFinancialHealthAlert,
  notifyFinancialThreshold,
} from '../../native/financialThresholdNotifications'
import {
  calculateAndSaveMonthlyProfile,
  fetchMonthlyProfileSnapshots,
  type MonthlyProfileSnapshotRecord,
} from '../../services/profilemonthlysnapshotcalculator'
import FinancialHealthProposalModal from '../admin/AdminFinancialHealthProposalPage'
import FinancialStatementModal from '../admin/AdminFinancialStatementPage'
import { WatchSync } from '../../native/watchSync'



import {
  buildFinancialHealthGroupRings,
  calculateWeightedContribution,
  getFinancialHealthBand,
} from './financialHealthModel'
import {
  computeFinancialHealthSummary,
} from './financialHealthSummaryEngine'
import {
  buildLiveFinancialHealthInputs,
  publishFinancialHealthSummary,
} from './financialHealthLiveSummary'
import {
  financialHealthIndicatorSources,
  financialHealthMetricSources,
} from './financialHealthComputationSources'
import { FINANCIAL_HEALTH_TOOL_RECOMMENDATIONS } from './financialHealthToolRecommendations'
import FinancialPositionComposite from './FinancialPositionComposite'
import HealthActivityRings from './HealthActivityRings'
import { toFilscore } from './filscoreScale'
import {
  computeNetWorthBuildingScore,
  type NetWorthBuildingDraftInput,
  type NetWorthBuildingScoreResult,
} from './netWorthBuildingEngine'
import { deriveLendingLeafScores, type LendingLeafScores } from './lendingLeafScores'
import {
  computeWealthFoundationScore,
  type WealthFoundationScoreResult,
} from './wealthFoundationEngine'
import { readReplicatedBuildProfile } from './buildProfileReplication'
import {
  computeBudgetHealthScore,
  type BudgetHealthDraftInput,
  type BudgetHealthScoreResult,
} from './budgetHealthEngine'
import type { BillPaymentHealthBiller } from './billPaymentHealthEngine'
import type { LoanMonitoringScoreResult } from './loanMonitoringScoreEngine'
import { computePhilippineIncomeBenchmark, countryCodeFromCitizenship } from './widBenchmarkEngine'
import {
  buildFinancialHealthSnapshotPayload,
  currentReportingMonth,
  formatReportingMonth,
  parseFinancialHealthSnapshot,
  reportingMonthEnd,
  type FinancialHealthSnapshot,
} from './financialHealthSnapshots'





type IndicatorStyle = CSSProperties & {
  '--health-accent': string
  '--health-soft': string
}

type PositionRingRecommendation = {
  summary: string
  actions: string[]
}

type LendingLeafSegment = {
  id: 'credit' | 'psychometric' | 'social' | 'nonStarter'
  label: string
  score: number | null
  filscore: number | null
  path: string
  fill: string
}

type BenchmarkContext = {
  countryCode: string
  currency: string
  monthlyIncome: number
  netWorth: number
  dependents: number
}
type Step8ProfileMetrics = {
  actualNetWorth: number
  netIncome: number
  protectionLevelAmount: number
}

type MonthlySnapshotDrafts = {
  profileData: Record<string, unknown>
  profileId?: string
  netWorth: (NetWorthBuildingDraftInput & {
    suitabilityAnswers?: Record<string, number>
    actualEntries?: Record<string, string | number | undefined>
  }) | null
  budget: BudgetHealthDraftInput
  billReminder: {
    draftBillers?: BillPaymentHealthBiller[]
    savedSetup?: BillPaymentHealthBiller[]
    paymentEntries?: Record<string, Array<{ datePaid?: string; amountPaid?: string | number }>>
  } | null
  loanMonitoring: { publishedScore?: LoanMonitoringScoreResult } | null
}

const snapshotTimestampFormatter = new Intl.DateTimeFormat('en-US', {
  dateStyle: 'medium',
  timeStyle: 'short',
})

function snapshotReference(snapshot: MonthlyProfileSnapshotRecord) {
  const savedAt = new Date(snapshot.created_at)
  if (Number.isNaN(savedAt.getTime())) return `FHS-${snapshot.id}`

  const pad = (value: number) => String(value).padStart(2, '0')
  return `${pad(savedAt.getDate())}/${pad(savedAt.getMonth() + 1)}/${savedAt.getFullYear()} time: ${pad(savedAt.getHours())}/${pad(savedAt.getMinutes())}`
}

function formatSnapshotTimestamp(value: string) {
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? value : snapshotTimestampFormatter.format(date)
}

function formatStoredScore(value: number | null, scale = 100) {
  return value === null ? 'NA' : `${Math.round(value)} / ${scale}`
}

type InvestmentSuitabilityRisk = {
  outsideRiskAppetite: string[]
  profile: 'Risk Averse' | 'Conservative' | 'Moderate' | 'Aggressive' | 'Pending'
}

type VitalGuidance = {
  positive: string
  negative: string
  recommendation: string
}

type VitalProfileExplanation = {
  actual: string
  target: string
}

type RecommendedProduct = {
  name: string
  outcome: string
  marketExamples: string
}

type FinancialHealthTrendPoint = {
  period: string
  healthScore: number
  creditHealth: number
  wealthBuilding: number
}

type FinancialHealthTrendSeries = {
  id: 'healthScore' | 'creditHealth' | 'wealthBuilding'
  label: string
  color: string
  value: (point: FinancialHealthTrendPoint) => number
  plotValue: (point: FinancialHealthTrendPoint) => number
}

type CollapsibleSidebarPanelProps = {
  children: ReactNode
  className: string
  id: string
  kicker: string
  title: ReactNode
}

function CollapsibleSidebarPanel({ children, className, id, kicker, title }: CollapsibleSidebarPanelProps) {
  const [isExpanded, setIsExpanded] = useState(true)

  return (
    <article className={`psychometric-panel ${className}`}>
      <div className="financial-health-side-panel-header">
        <div>
          <span className="psychometric-panel-kicker">{kicker}</span>
          <h2>{title}</h2>
        </div>
        <button
          type="button"
          aria-expanded={isExpanded}
          aria-controls={id}
          aria-label={`${isExpanded ? 'Minimize' : 'Show'} ${kicker}`}
          onClick={() => setIsExpanded((expanded) => !expanded)}
        >
          <ChevronDown aria-hidden="true" />
        </button>
      </div>
      <div id={id} className="financial-health-side-panel-content" hidden={!isExpanded}>
        {children}
      </div>
    </article>
  )
}

const VITAL_GUIDANCE: Record<string, VitalGuidance> = {
  credit: {
    positive: 'Your credit capacity and lending profile are strong.',
    negative: 'Credit capacity or lending-profile gaps may limit approval options.',
    recommendation: 'Pay obligations on time, reduce debt balances, and keep identification and income records current.',
  },
  'cash-flow': {
    positive: 'Your income currently provides a healthy cushion after expenses.',
    negative: 'Your monthly income has limited room after recurring expenses.',
    recommendation: 'Review recurring costs and direct part of each income payment to savings before discretionary spending.',
  },
  wealth: {
    positive: 'Your assets, liquidity, and liabilities form a solid wealth base.',
    negative: 'Your current assets and liabilities leave room to strengthen net worth.',
    recommendation: 'Build liquid savings, reduce high-cost liabilities, and add consistently to long-term assets.',
  },
  budget: {
    positive: 'Your plan and actual spending are aligned with healthy targets.',
    negative: 'Budget gaps or spending variance are weakening financial control.',
    recommendation: 'Set category limits, record actual expenses weekly, and adjust any category that repeatedly exceeds plan.',
  },
  payment: {
    positive: 'Your debt level is manageable relative to your assets.',
    negative: 'Debt leverage is high enough to reduce your financial flexibility.',
    recommendation: 'Prioritize high-interest balances and avoid adding new debt until leverage improves.',
  },
  protection: {
    positive: 'Your insurance coverage provides broad protection against major financial shocks.',
    negative: 'Important insurance coverage gaps may expose your savings and income.',
    recommendation: 'Review life, health, disability, property, and other relevant coverage, starting with the largest uninsured risk.',
  },
  investment: {
    positive: 'Your investments, retirement preparation, and passive income are progressing well.',
    negative: 'Investment and retirement readiness are below the recommended level.',
    recommendation: 'Automate a sustainable monthly contribution and review diversification and retirement targets regularly.',
  },
  goal: {
    positive: 'Your projected progress is on track for your saved financial goal.',
    negative: 'Your current pace may not reach the saved goal by its target date.',
    recommendation: 'Increase the monthly goal contribution, extend the timeline, or revise the target to a realistic amount.',
  },
}

const RECOMMENDED_PRODUCTS: Record<string, RecommendedProduct> = {
  credit: {
    name: 'Credit Health Builder',
    outcome: 'Strengthen credit readiness and improve access to suitable financing options.',
    marketExamples: 'Secured credit card or credit-builder loan',
  },
  'cash-flow': {
    name: 'Cash Flow Planner',
    outcome: 'Create more room for savings and recurring goal contributions.',
    marketExamples: 'High-yield savings account with automatic transfers',
  },
  wealth: {
    name: 'Wealth Builder',
    outcome: 'Grow net worth through a balanced assets, savings, and liabilities plan.',
    marketExamples: 'Low-cost diversified index fund or retirement account',
  },
  budget: {
    name: 'Budget & Expense Tracker',
    outcome: 'Align monthly spending with savings and investment targets.',
    marketExamples: 'Budgeting app or account with spending controls',
  },
  payment: {
    name: 'Debt Optimization',
    outcome: 'Prioritize costly balances and improve payment capacity.',
    marketExamples: 'Debt-consolidation loan or balance-transfer card',
  },
  protection: {
    name: 'Protection Gap Review',
    outcome: 'Identify insurance gaps that could put financial goals at risk.',
    marketExamples: 'Term life, health, disability, property, or vehicle insurance',
  },
  investment: {
    name: 'Investment Readiness Plan',
    outcome: 'Build consistent, risk-aligned contributions toward long-term goals.',
    marketExamples: 'Low-cost diversified fund or regulated retirement plan',
  },
  goal: {
    name: 'Goal Achievement Plan',
    outcome: 'Set a realistic target, contribution amount, and completion timeline.',
    marketExamples: 'High-yield savings account, time deposit, or target-date fund',
  },
}

function indicatorRating(score: number): { label: string; explanation: string } {
  if (score >= 80) return { label: 'Strong', explanation: 'At or above the current 80-point health target.' }
  if (score >= 60) return { label: 'Watch', explanation: 'Below target; steady improvement can reduce this risk.' }
  return { label: 'Priority', explanation: 'Materially below target and should be reviewed first.' }
}

const FINANCIAL_HEALTH_TREND_SERIES: readonly FinancialHealthTrendSeries[] = [
  {
    id: 'healthScore',
    label: 'Financial Health Score',
    color: '#0f766e',
    value: (point) => point.healthScore,
    plotValue: (point) => point.healthScore / 10,
  },
  {
    id: 'creditHealth',
    label: 'Credit Health',
    color: '#5856d6',
    value: (point) => point.creditHealth,
    plotValue: (point) => point.creditHealth,
  },
  {
    id: 'wealthBuilding',
    label: 'Wealth Building Score',
    color: '#d4a017',
    value: (point) => point.wealthBuilding,
    plotValue: (point) => point.wealthBuilding,
  },
]

const TREND_CHART_WIDTH = 720
const TREND_CHART_HEIGHT = 286
const TREND_CHART_LEFT = 52
const TREND_CHART_RIGHT = 694
const TREND_CHART_TOP = 24
const TREND_CHART_BOTTOM = 238
const FINANCIAL_HEALTH_RING_LEGEND = [
  'Liquidity & Credit',
  'Protection & Budget',
  'Goals & Investments',
] as const
const FINANCIAL_HEALTH_RING_STROKES = [
  'url(#financial-health-ring-gold)',
  'url(#financial-health-ring-silver)',
  'url(#financial-health-ring-bronze)',
] as const

function trendChartX(index: number, count: number): number {
  return TREND_CHART_LEFT + (index * (TREND_CHART_RIGHT - TREND_CHART_LEFT)) / Math.max(count - 1, 1)
}

function trendChartY(value: number): number {
  return TREND_CHART_BOTTOM - (clampScore(value) / 100) * (TREND_CHART_BOTTOM - TREND_CHART_TOP)
}

function trendSeriesPath(series: FinancialHealthTrendSeries, points: readonly FinancialHealthTrendPoint[]): string {
  return points.map((point, index) => {
    const command = index === 0 ? 'M' : 'L'
    return `${command}${trendChartX(index, points.length)} ${trendChartY(series.plotValue(point))}`
  }).join(' ')
}

const JOURNEY_MINIMIZED_STORAGE_KEY = 'fms:journey:minimized'
const JOURNEY_DO_NOT_SHOW_STORAGE_KEY = 'fms:journey:do-not-show'
const DEFAULT_FINANCIAL_HEALTH_SUMMARY = computeFinancialHealthSummary()

function safeStorageGet(key: string): string | null {
  if (typeof window === 'undefined') {
    return null
  }

  const storage = window.localStorage as Partial<Storage> | undefined
  if (!storage || typeof storage.getItem !== 'function') {
    return null
  }

  try {
    return storage.getItem(key)
  } catch {
    return null
  }
}

function safeStorageSet(key: string, value: string): void {
  if (typeof window === 'undefined') {
    return
  }

  const storage = window.localStorage as Partial<Storage> | undefined
  if (!storage || typeof storage.setItem !== 'function') {
    return
  }

  try {
    storage.setItem(key, value)
  } catch {
    // Ignore storage write failures.
  }
}

function safeStorageRemove(key: string): void {
  if (typeof window === 'undefined') {
    return
  }

  const storage = window.localStorage as Partial<Storage> | undefined
  if (!storage || typeof storage.removeItem !== 'function') {
    return
  }

  try {
    storage.removeItem(key)
  } catch {
    // Ignore storage removal failures.
  }
}

const healthBands = [
  { label: 'Excellent', range: '840–1000', className: 'financial-health-band-excellent' },
  { label: 'Very Good', range: '760–839', className: 'financial-health-band-healthy' },
  { label: 'Good', range: '680–759', className: 'financial-health-band-good' },
  { label: 'Fair', range: '600–679', className: 'financial-health-band-building' },
  { label: 'Needs Attention', range: 'Below 600', className: 'financial-health-band-attention' },
] as const

function indicatorStyle(accent: string, softAccent: string): IndicatorStyle {
  return {
    '--health-accent': accent,
    '--health-soft': softAccent,
  }
}

function clampScore(value: number): number {
  return Math.max(0, Math.min(100, value))
}

function blendChannel(start: number, end: number, ratio: number): number {
  return Math.round(start + (end - start) * ratio)
}

function scoreTone(score: number | null, alpha = 1): string {
  if (score === null) {
    return `rgba(134, 239, 172, ${alpha})`
  }

  const normalized = clampScore(score) / 100
  const start = { red: 239, green: 68, blue: 68 }
  const middle = { red: 220, green: 252, blue: 231 }
  const end = { red: 34, green: 197, blue: 94 }

  const from = normalized < 0.5 ? start : middle
  const to = normalized < 0.5 ? middle : end
  const ratio = normalized < 0.5 ? normalized / 0.5 : (normalized - 0.5) / 0.5

  return `rgba(${blendChannel(from.red, to.red, ratio)}, ${blendChannel(from.green, to.green, ratio)}, ${blendChannel(from.blue, to.blue, ratio)}, ${alpha})`
}

function hasMeaningfulValue(value: unknown): boolean {
  if (value === null || value === undefined) {
    return false
  }

  if (typeof value === 'string') {
    return value.trim().length > 0
  }

  if (typeof value === 'number') {
    return Number.isFinite(value) && value !== 0
  }

  if (typeof value === 'boolean') {
    return value
  }

  if (Array.isArray(value)) {
    return value.some((entry) => hasMeaningfulValue(entry))
  }

  if (typeof value === 'object') {
    return Object.values(value as Record<string, unknown>).some((entry) => hasMeaningfulValue(entry))
  }

  return false
}

function averageScore(values: Array<number | null | undefined>): number {
  const validValues = values.filter((value): value is number => typeof value === 'number')
  if (validValues.length === 0) {
    return 0
  }

  return validValues.reduce((sum, value) => sum + value, 0) / validValues.length
}

function resolveStep8ProfileMetrics(values: Record<string, string>): Step8ProfileMetrics {
  const step8Amounts = Object.fromEntries(Object.entries(values)
    .filter(([key, value]) => !key.includes('.') && value.trim() !== ''))
  const score = computeNetWorthBuildingScore({ amounts: step8Amounts })
  const protectionLevelAmount = Object.entries(values)
    .filter(([key]) => key.startsWith('insurance-') && !key.includes('.'))
    .reduce((total, [, value]) => total + Math.max(0, Number(value) || 0), 0)

  return {
    actualNetWorth: score.metrics.netWorth,
    netIncome: score.metrics.monthlyCashFlow,
    protectionLevelAmount,
  }
}

function formatAbsoluteAmount(value: number): string {
  return new Intl.NumberFormat('en-PH', { maximumFractionDigits: 0 }).format(value)
}

function formatCurrency(value: number, currency: string): string {
  return new Intl.NumberFormat('en-PH', {
    style: 'currency',
    currency,
    maximumFractionDigits: 0,
  }).format(value)
}

function resolveInvestmentSuitabilityRisk(
  suitabilityAnswers: Record<string, string>,
  investments: Array<Record<string, string>>,
): InvestmentSuitabilityRisk {
  const answers = Array.from({ length: 8 }, (_, index) => Number(suitabilityAnswers[`suitability-q${index + 1}`]))
  if (answers.some((answer) => answer < 1 || answer > 4)) {
    return { outsideRiskAppetite: [], profile: 'Pending' }
  }

  const score = answers.reduce((sum, answer) => sum + answer, 0)
  const appetite = score <= 8
    ? { level: 1, profile: 'Risk Averse' as const }
    : score <= 16
      ? { level: 2, profile: 'Conservative' as const }
      : score <= 27
        ? { level: 3, profile: 'Moderate' as const }
        : { level: 4, profile: 'Aggressive' as const }
  const typeRiskLevel: Record<string, number> = {
    Bond: 2,
    'Mutual Fund': 3,
    'Equity (Stock)': 3,
    Alternative: 4,
  }

  const outsideRiskAppetite = investments.flatMap((investment) => {
    const typeLevel = typeRiskLevel[investment.investmentType] ?? 0
    const normalizedRating = investment.riskRating?.trim().toLowerCase() ?? ''
    const ratingLevel = /high|aggressive|speculative/.test(normalizedRating)
      ? 4
      : /medium|moderate/.test(normalizedRating)
        ? 3
        : /low|conservative/.test(normalizedRating)
          ? 1
          : 0
    if (Math.max(typeLevel, ratingLevel) <= appetite.level) return []

    return [investment.issuerAsset?.trim() || investment.investmentType?.trim() || 'Unnamed investment']
  })

  return { outsideRiskAppetite, profile: appetite.profile }
}

export default function FinancialHealthSummaryPage() {
  const { isAdmin } = useAuthorization()
  const { hasPaidScoreAccess, isScoreAccessLoading } = usePaidScoreCertificationAccess(isAdmin, 'STATEMENTS')
  const { selectedApplicationNo, entityKey, isIdentityReady } = useSelectedAnalysisEntity()
  const [netWorthBuildingScore, setNetWorthBuildingScore] = useState<NetWorthBuildingScoreResult | null>(null)
  const [wealthFoundationScore, setWealthFoundationScore] = useState<WealthFoundationScoreResult | null>(null)
  const [budgetHealthScore, setBudgetHealthScore] = useState<BudgetHealthScoreResult | null>(null)
  const [lendingLeafScores, setLendingLeafScores] = useState<LendingLeafScores | null>(null)
  const [publishedSummary, setPublishedSummary] = useState(DEFAULT_FINANCIAL_HEALTH_SUMMARY)
  const [summaryInputsLoaded, setSummaryInputsLoaded] = useState(false)
  const [summaryComputedAt, setSummaryComputedAt] = useState<Date | null>(null)
  const [refreshRequestVersion, setRefreshRequestVersion] = useState(0)
  const [isRefreshingSummary, setIsRefreshingSummary] = useState(false)
  const maxAllowedMonth = currentReportingMonth().slice(0, 7)
  const [snapshotMonth, setSnapshotMonth] = useState(() => maxAllowedMonth)
  const [financialHealthSnapshots, setFinancialHealthSnapshots] = useState<FinancialHealthSnapshot[]>([])
  const [currentComparisonMonth, setCurrentComparisonMonth] = useState('')
  const [baselineComparisonMonth, setBaselineComparisonMonth] = useState('')
  const [snapshotMessage, setSnapshotMessage] = useState('')
  const [isSavingSnapshot, setIsSavingSnapshot] = useState(false)
  const [isFinancialStatementOpen, setIsFinancialStatementOpen] = useState(false)
  const [isFinancialHealthProposalOpen, setIsFinancialHealthProposalOpen] = useState(false)
  const [monthlySnapshotDrafts, setMonthlySnapshotDrafts] = useState<MonthlySnapshotDrafts | null>(null)
  const [monthlyProfileResult, setMonthlyProfileResult] = useState<Awaited<ReturnType<typeof calculateAndSaveMonthlyProfile>> | null>(null)
  const [isSaveConfirmationOpen, setIsSaveConfirmationOpen] = useState(false)
  const [savedSnapshotReceipt, setSavedSnapshotReceipt] = useState<MonthlyProfileSnapshotRecord | null>(null)
  const [isSnapshotLibraryOpen, setIsSnapshotLibraryOpen] = useState(false)
  const [savedProfileSnapshots, setSavedProfileSnapshots] = useState<MonthlyProfileSnapshotRecord[]>([])
  const [selectedSavedSnapshot, setSelectedSavedSnapshot] = useState<MonthlyProfileSnapshotRecord | null>(null)
  const [isLoadingSavedSnapshots, setIsLoadingSavedSnapshots] = useState(false)
  const [savedSnapshotsMessage, setSavedSnapshotsMessage] = useState('')
  const [activeVitalId, setActiveVitalId] = useState<string | null>(null)
  const [activePositionRingId, setActivePositionRingId] = useState<string | null>(null)
  const [activeChartIndicatorId, setActiveChartIndicatorId] = useState<string | null>(null)
  const [benchmarkContext, setBenchmarkContext] = useState<BenchmarkContext>({
    countryCode: 'PH',
    currency: 'PHP',
    monthlyIncome: 0,
    netWorth: 0,
    dependents: 0,
  })
  const [step8ProfileMetrics, setStep8ProfileMetrics] = useState<Step8ProfileMetrics>({
    actualNetWorth: 0,
    netIncome: 0,
    protectionLevelAmount: 0,
  })
  const [investmentSuitabilityRisk, setInvestmentSuitabilityRisk] = useState<InvestmentSuitabilityRisk>({
    outsideRiskAppetite: [],
    profile: 'Pending',
  })
  const [journeyStepCompletion, setJourneyStepCompletion] = useState<Record<JourneyStepId, boolean>>({
    createProfile: false,
    creditHealth: false,
    wealthBuilder: false,
    budgetTargets: false,
    billsLoans: false,
    billManager: false,
  })
  const [isJourneyMinimized, setIsJourneyMinimized] = useState<boolean>(() => {
    return safeStorageGet(JOURNEY_MINIMIZED_STORAGE_KEY) === '1'
  })
  const [doNotShowJourneyAgain, setDoNotShowJourneyAgain] = useState<boolean>(() => {
    return safeStorageGet(JOURNEY_DO_NOT_SHOW_STORAGE_KEY) === '1'
  })
  const [isJourneyDismissed, setIsJourneyDismissed] = useState<boolean>(() => {
    return safeStorageGet(JOURNEY_DO_NOT_SHOW_STORAGE_KEY) === '1'
  })

  useEffect(() => {
    if (isJourneyMinimized || isJourneyDismissed) return

    const autoCloseTimer = window.setTimeout(() => {
      setIsJourneyMinimized(true)
    }, 2000)

    return () => window.clearTimeout(autoCloseTimer)
  }, [isJourneyDismissed, isJourneyMinimized])

  useEffect(() => {
    let disposed = false

    const loadNetWorthDraft = async () => {
      if (!isIdentityReady) return

      setSummaryInputsLoaded(false)
      setSummaryComputedAt(null)
      setMonthlyProfileResult(null)

      const analysisEntityKey = entityKey || 'identity-pending'
      const lendingEntityKey = selectedApplicationNo || 'new'
      const creditEntityKey = selectedApplicationNo || 'primary'
      const isSampleProfile = analysisEntityKey.toUpperCase() === 'APP-SAMPLE'
      try {
        const netWorthDraftRequest = isSampleProfile ? Promise.resolve(null) : fetchAutosaveDraft<NetWorthBuildingDraftInput>(
          'net-worth-positioning',
          analysisEntityKey,
        ).catch(() => null)
        const lendingDraftRequest = isSampleProfile ? Promise.resolve(null) : fetchAutosaveDraft<unknown>(
          'loan-application',
          lendingEntityKey,
        ).catch(() => null)
        const budgetDraftRequest = isSampleProfile ? Promise.resolve(null) : fetchAutosaveDraft<BudgetHealthDraftInput>(
          'budget-expense-tracker',
          analysisEntityKey,
        ).catch(() => null)
        const billReminderDraftRequest = isSampleProfile ? Promise.resolve(null) : fetchAutosaveDraft<unknown>(
          'bill-reminder',
          analysisEntityKey,
        ).catch(() => null)
        const creditHealthDraftRequest = isSampleProfile ? Promise.resolve(null) : fetchAutosaveDraft<unknown>(
          'credit-scoring',
          creditEntityKey,
        ).catch(() => null)
        const loanMonitoringDraftRequest = isSampleProfile ? Promise.resolve(null) : fetchAutosaveDraft<{ publishedScore?: LoanMonitoringScoreResult }>(
          'loan-monitoring',
          analysisEntityKey,
        ).catch(() => null)

        void netWorthDraftRequest.then((draft) => {
          if (disposed) return
          const payload = draft?.payload
          setNetWorthBuildingScore(payload ? computeNetWorthBuildingScore(payload) : null)
          setWealthFoundationScore(payload ? computeWealthFoundationScore(payload) : null)
          setJourneyStepCompletion((current) => ({ ...current, wealthBuilder: hasMeaningfulValue(payload) }))
        })
        void lendingDraftRequest.then((draft) => {
          if (disposed) return
          setLendingLeafScores(draft?.payload ? deriveLendingLeafScores(draft.payload) : null)
          setJourneyStepCompletion((current) => ({
            ...current,
            billsLoans: current.billManager || hasMeaningfulValue(draft?.payload),
            creditHealth: hasMeaningfulValue(draft?.payload),
          }))
        })
        void budgetDraftRequest.then((draft) => {
          if (disposed) return
          setBudgetHealthScore(draft?.payload ? computeBudgetHealthScore(draft.payload) : null)
          setJourneyStepCompletion((current) => ({ ...current, budgetTargets: hasMeaningfulValue(draft?.payload) }))
        })
        void billReminderDraftRequest.then((draft) => {
          if (disposed) return
          const hasBillData = hasMeaningfulValue(draft?.payload)
          setJourneyStepCompletion((current) => ({
            ...current,
            billManager: hasBillData,
            billsLoans: current.billsLoans || hasBillData,
          }))
        })
        void creditHealthDraftRequest.then((draft) => {
          if (disposed || !hasMeaningfulValue(draft?.payload)) return
          setJourneyStepCompletion((current) => ({ ...current, creditHealth: true }))
        })

        const [
          netWorthDraft,
          lendingDraft,
          budgetDraft,
          billReminderDraft,
          creditHealthDraft,
          loanMonitoringDraft,
        ] = await Promise.all([
          netWorthDraftRequest,
          lendingDraftRequest,
          budgetDraftRequest,
          billReminderDraftRequest,
          creditHealthDraftRequest,
          loanMonitoringDraftRequest,
        ])

        if (disposed || !netWorthDraft?.payload) {
          setNetWorthBuildingScore(null)
          setWealthFoundationScore(null)
        } else {
          setNetWorthBuildingScore(computeNetWorthBuildingScore(netWorthDraft.payload))
          setWealthFoundationScore(computeWealthFoundationScore(netWorthDraft.payload))
        }

        if (!disposed) {
          const lendingPayload = lendingDraft?.payload
          const billPayload = billReminderDraft?.payload
          const budgetPayload = budgetDraft?.payload
          const creditPayload = creditHealthDraft?.payload
          const wealthPayload = netWorthDraft?.payload
          const buildProfileDraft = readReplicatedBuildProfile()

          setMonthlySnapshotDrafts({
            profileData: buildProfileDraft ? { ...buildProfileDraft } : {},
            profileId: buildProfileDraft?.profileId,
            netWorth: netWorthDraft?.payload ?? null,
            budget: budgetPayload as BudgetHealthDraftInput ?? {},
            billReminder: billPayload as MonthlySnapshotDrafts['billReminder'],
            loanMonitoring: loanMonitoringDraft?.payload ?? null,
          })

          setStep8ProfileMetrics(resolveStep8ProfileMetrics(buildProfileDraft?.values ?? {}))
          setInvestmentSuitabilityRisk(resolveInvestmentSuitabilityRisk(
            buildProfileDraft?.suitabilityAnswers ?? {},
            buildProfileDraft?.financialInvestments ?? [],
          ))

          const buildProfileActualEntries = Object.fromEntries(Object.entries(buildProfileDraft?.values ?? {})
            .filter(([key, value]) => key.startsWith('wealthActual.') && value.trim() !== '')
            .map(([key, value]) => [key.slice('wealthActual.'.length), value]))
          const buildProfileSetupEntries = Object.fromEntries(Object.entries(buildProfileDraft?.values ?? {})
            .filter(([key, value]) => !key.includes('.') && value.trim() !== '')
            .map(([key, value]) => [key, value]))
          const buildProfileBenchmarkEntries = {
            ...buildProfileSetupEntries,
            ...buildProfileActualEntries,
          }
          const buildProfileBenchmarkScore = Object.keys(buildProfileBenchmarkEntries).length > 0
            ? computeNetWorthBuildingScore({ amounts: buildProfileBenchmarkEntries })
            : null
          const benchmarkWealthPayload = wealthPayload ?? (Object.keys(buildProfileActualEntries).length > 0
            ? { amounts: {}, actualEntries: buildProfileActualEntries }
            : null)

          if (!netWorthDraft?.payload && benchmarkWealthPayload) {
            setNetWorthBuildingScore(computeNetWorthBuildingScore(benchmarkWealthPayload))
            setWealthFoundationScore(computeWealthFoundationScore(benchmarkWealthPayload))
          }
          setBenchmarkContext({
            countryCode: countryCodeFromCitizenship(buildProfileDraft?.values.citizenship),
            currency: buildProfileDraft?.values.wealthCurrency
              || (wealthPayload as (NetWorthBuildingDraftInput & { currency?: string; currencyCode?: string }) | undefined)?.currency
              || (wealthPayload as (NetWorthBuildingDraftInput & { currencyCode?: string }) | undefined)?.currencyCode
              || 'PHP',
            monthlyIncome: buildProfileBenchmarkScore?.metrics.monthlyIncome ?? 0,
            netWorth: buildProfileBenchmarkScore?.metrics.netWorth ?? 0,
            dependents: Math.max(
              0,
              Number(buildProfileDraft?.values.dependents) || buildProfileDraft?.dependents?.length || 0,
            ),
          })

          setLendingLeafScores(lendingPayload ? deriveLendingLeafScores(lendingPayload) : null)
          setBudgetHealthScore(budgetPayload ? computeBudgetHealthScore(budgetPayload) : null)

          setJourneyStepCompletion({
            createProfile: hasMeaningfulValue(buildProfileDraft),
            creditHealth: hasMeaningfulValue(creditPayload) || hasMeaningfulValue(lendingPayload),
            wealthBuilder: hasMeaningfulValue(wealthPayload),
            budgetTargets: hasMeaningfulValue(budgetPayload),
            billsLoans: hasMeaningfulValue(billPayload) || hasMeaningfulValue(lendingPayload),
            billManager: hasMeaningfulValue(billPayload),
          })
        }
      } catch {
        if (!disposed) {
          setNetWorthBuildingScore(null)
          setWealthFoundationScore(null)
          setBudgetHealthScore(null)
          setLendingLeafScores(null)
          setMonthlySnapshotDrafts(null)
          setJourneyStepCompletion((current) => ({
            ...current,
            billManager: false,
          }))
        }
      } finally {
        if (!disposed) {
          setSummaryInputsLoaded(true)
        }
      }
    }

    void loadNetWorthDraft()

    return () => {
      disposed = true
    }
  }, [entityKey, isIdentityReady, refreshRequestVersion, selectedApplicationNo])

  useEffect(() => {
    let disposed = false
    if (!selectedApplicationNo) {
      setFinancialHealthSnapshots([])
      setCurrentComparisonMonth('')
      setBaselineComparisonMonth('')
      return
    }

    void listProfileHistory(selectedApplicationNo, 'financial_health_score', 100)
      .then((history) => {
        if (disposed) return
        const snapshots = history.items
          .map(parseFinancialHealthSnapshot)
          .filter((snapshot): snapshot is FinancialHealthSnapshot => snapshot !== null)
          .sort((left, right) => left.payload.reportingMonth.localeCompare(right.payload.reportingMonth))
          .slice(-12)
        setFinancialHealthSnapshots(snapshots)
        const latest = snapshots[snapshots.length - 1]?.payload.reportingMonth ?? ''
        const previous = snapshots[snapshots.length - 2]?.payload.reportingMonth ?? ''
        setCurrentComparisonMonth(latest)
        setBaselineComparisonMonth(previous)
      })
      .catch((error) => {
        if (!disposed) setSnapshotMessage(getErrorMessage(error, 'Unable to load financial health snapshots.'))
      })

    return () => {
      disposed = true
    }
  }, [selectedApplicationNo])

  useEffect(() => {
    if (!snapshotMessage.startsWith('Snapshot saved')) return
    const timeoutId = window.setTimeout(() => setSnapshotMessage(''), 5000)
    return () => window.clearTimeout(timeoutId)
  }, [snapshotMessage])

  const latestSummaryInputs = useMemo(() => buildLiveFinancialHealthInputs({
    netWorthBuildingScore,
    budgetHealthScore,
    lendingLeafScores,
  }), [budgetHealthScore, lendingLeafScores, netWorthBuildingScore])
  const financialHealthIndicators = publishedSummary.indicators
  const recommendedProducts = [...financialHealthIndicators]
    .sort((left, right) => left.score - right.score)
    .slice(0, 3)
    .map((indicator) => ({
      ...RECOMMENDED_PRODUCTS[indicator.id],
      indicatorId: indicator.id,
      indicatorLabel: indicator.label,
      score: indicator.score,
    }))
  const groupRings = useMemo(
    () => buildFinancialHealthGroupRings(financialHealthIndicators),
    [financialHealthIndicators],
  )
  const goldRingScore = Number(groupRings[0]?.value ?? 0)
  const silverRingScore = Number(groupRings[1]?.value ?? 0)
  const bronzeRingScore = Number(groupRings[2]?.value ?? 0)
  const index = publishedSummary.index

  useEffect(() => {
    if (!summaryInputsLoaded || (summaryComputedAt && !isRefreshingSummary)) return

    setPublishedSummary(computeFinancialHealthSummary(latestSummaryInputs))
    setSummaryComputedAt(new Date())
    setIsRefreshingSummary(false)
  }, [isRefreshingSummary, latestSummaryInputs, summaryComputedAt, summaryInputsLoaded])

  useEffect(() => {
    if (!summaryInputsLoaded || !summaryComputedAt) return

    void publishFinancialHealthSummary(
      entityKey,
      publishedSummary,
      summaryComputedAt.toISOString(),
    ).catch(() => undefined)
  }, [entityKey, publishedSummary, summaryComputedAt, summaryInputsLoaded])

  useEffect(() => {
    if (
      !summaryInputsLoaded
      || !summaryComputedAt
      || !hasReachedFinancialHealthAlert(publishedSummary.score)
    ) {
      return
    }

    const percentage = Math.round(publishedSummary.score / 10)
    void notifyFinancialThreshold({
      dedupeKey: `financial-health:${entityKey || 'current'}:${snapshotMonth}:90`,
      title: 'Financial Health milestone reached',
      body: `Your overall Financial Health ring reached ${percentage}% (${publishedSummary.score} out of 1000).`,
    }).catch((error) => {
      console.error('[FinancialThresholdNotifications] Financial Health alert failed', error)
    })
  }, [
    entityKey,
    publishedSummary.score,
    snapshotMonth,
    summaryComputedAt,
    summaryInputsLoaded,
  ])


useEffect(() => {
  if (!summaryInputsLoaded || !summaryComputedAt) return

  
const wealthComponents = netWorthBuildingScore?.componentScores
const watchNetWorthMetrics = netWorthBuildingScore?.metrics

const snapshot = {
  updatedAt: summaryComputedAt.toISOString(),
  

  financialHealth: {
    value: publishedSummary.score,
    trend: [
      ...financialHealthSnapshots.map(
        (item) => item.payload.score,
      ),
      publishedSummary.score,
    ],
  },
  goldRingScore,
  silverRingScore: silverRingScore,
  bronzeRingScore,
  creditHealth: {
    value: lendingLeafScores?.creditScore ?? null,

    creditScore:
      lendingLeafScores?.creditScore ?? null,

    psychometricScore:
      lendingLeafScores?.psychometricScore ?? null,

    socialScore:
      lendingLeafScores?.socialScore ?? null,

    nonStarterScore:
      lendingLeafScores?.nonStarterScore ?? null,

    trend: financialHealthSnapshots
      .map(
        (item) =>
          item.payload.indicators.find(
            (indicator) => indicator.id === 'credit',
          )?.score ?? null,
      )
      .filter(
        (value): value is number =>
          value !== null,
      ),
  },

 wealthBuilding: {
  value:
    netWorthBuildingScore?.normalizedScore ??
    groupRings[2]?.value ??
    null,

    grade:
      netWorthBuildingScore?.grade ?? null,

    rating:
      netWorthBuildingScore?.rating ?? null,

    netWorthStrength:
      wealthComponents?.netWorthStrength ?? null,

    liquidityBuffer:
      wealthComponents?.liquidityBuffer ?? null,

    cashFlowStrength:
      wealthComponents?.cashFlowStrength ?? null,

    leverageControl:
      wealthComponents?.leverageControl ?? null,

    emergencyReadiness:
      wealthComponents?.emergencyReadiness ?? null,

    investmentReadiness:
      wealthComponents?.investmentReadiness ?? null,

    retirementReadiness:
      wealthComponents?.retirementReadiness ?? null,

    financialIndependence:
      wealthComponents?.financialIndependence ?? null,

    goalMomentum:
      wealthComponents?.goalMomentum ?? null,

    protectionCoverage:
      wealthComponents?.protectionCoverage ?? null,

    trend: financialHealthSnapshots
      .map(
        (item) =>
          item.payload.indicators.find(
            (indicator) => indicator.id === 'wealth',
          )?.score ?? null,
      )
      .filter(
        (value): value is number =>
          value !== null,
      ),
  },

  netWorth: {
    actual:
      watchNetWorthMetrics?.netWorth ??
      step8ProfileMetrics.actualNetWorth ??
      null,

    projected:
      watchNetWorthMetrics?.projectedNetWorthAtGoalDate ??
      null,

    target: null,

    trend: [],
  },

  budget: {
    score:
      budgetHealthScore?.score ?? null,

    income:
      watchNetWorthMetrics?.monthlyIncome ??
      lendingLeafScores?.monthlyIncome ??
      null,

    expenses:
      watchNetWorthMetrics?.monthlyExpenses ??
      null,

    net:
      watchNetWorthMetrics?.monthlyCashFlow ??
      null,

    variance: null,

    performanceBand: null,

    trend:
      budgetHealthScore?.score != null
        ? [budgetHealthScore.score]
        : [],
  },

  loanMonitoring: {
    score:
      monthlySnapshotDrafts?.loanMonitoring
        ?.publishedScore?.score ??
      null,

    status: null,

    trend: [],
  },

  bills: {
    total: null,
    paid: null,
    outstanding: null,
    trend: [],
  },
}

console.log('[WatchSync] Scores being sent:', {
  financialHealth: snapshot.financialHealth.value,
  goldRingScore: snapshot.goldRingScore,
  silverRingScore: snapshot.silverRingScore,
  bronzeRingScore: snapshot.bronzeRingScore,
  creditHealth: snapshot.creditHealth.creditScore,
  wealthBuilding: snapshot.wealthBuilding.value,
})


  void WatchSync.updateSnapshot({ snapshot })
    .then((result) => {
      console.log('[WatchSync] Snapshot sent to Watch', result)
    })
    .catch((error) => {
      console.error('[WatchSync] Failed to send snapshot', error)
    })
}, [
  summaryInputsLoaded,
  summaryComputedAt,
  publishedSummary,
  netWorthBuildingScore,
  budgetHealthScore,
  lendingLeafScores,
  monthlySnapshotDrafts,
  financialHealthSnapshots,
  step8ProfileMetrics,
  groupRings,
  goldRingScore,
  silverRingScore,
  bronzeRingScore,
])




const currentSnapshotProfileId =
  monthlySnapshotDrafts?.profileId?.trim() || null

const currentSnapshotProfileLabel =
  currentSnapshotProfileId || selectedApplicationNo || 'Current profile'

// Retrieve saved monthly profile snapshots.
const openSavedSnapshots = async (): Promise<void> => {
  setIsSnapshotLibraryOpen(true)
  setIsLoadingSavedSnapshots(true)
  setSavedSnapshotsMessage('')
  setSelectedSavedSnapshot(null)

  try {
    const snapshots = await fetchMonthlyProfileSnapshots()

    const profileSnapshots = snapshots.filter((snapshot) =>
      currentSnapshotProfileId
        ? snapshot.source_profile_id === currentSnapshotProfileId
        : snapshot.source_profile_id == null
    )

    setSavedProfileSnapshots(profileSnapshots)
    setSelectedSavedSnapshot(profileSnapshots[0] ?? null)
  } catch (error) {
    console.error(
      '[Snapshot Library] Failed to retrieve snapshots',
      error
    )

    setSavedSnapshotsMessage(
      getErrorMessage(error, 'Unable to retrieve saved snapshots.')
    )
  } finally {
    setIsLoadingSavedSnapshots(false)
  }
}

// Save the monthly profile snapshot and Financial Health history



 // Save the monthly profile snapshot and Financial Health history.
const saveFinancialHealthSnapshot = async (): Promise<void> => {
  console.log('[Snapshot Save] Function started')

  console.log('[Snapshot Save] Input check', {
    selectedApplicationNo,
    summaryComputedAt,
    snapshotMonth,
    profileId: monthlySnapshotDrafts?.profileId,
    hasNetWorth: Boolean(monthlySnapshotDrafts?.netWorth),
    hasLoanMonitoringScore:
      monthlySnapshotDrafts?.loanMonitoring?.publishedScore != null,
  })

  // 1. Validate profile selection.
  if (!selectedApplicationNo) {
    setSnapshotMessage(
      'Cannot save: no application or profile is selected.'
    )
    console.error('[Snapshot Save] Stopped: no profile selected')
    return
  }

  // 2. Validate that the summary has been refreshed.
  if (!summaryComputedAt) {
    setSnapshotMessage(
      'Cannot save: refresh Financial Health first.'
    )
    return
  }

  // 3. Prevent saving a future reporting month.
  if (snapshotMonth > maxAllowedMonth) {
    setSnapshotMessage(
      'Cannot save a snapshot for a future month.'
    )
    return
  }

  // 4. Resolve optional source data. Missing modules are calculated as zero and persisted as NULL.
  const netWorth = monthlySnapshotDrafts?.netWorth

  const actualEntries = Object.values(
    netWorth?.actualEntries ?? {}
  )

  const completedActualEntries = actualEntries.filter(
    (value) => String(value ?? '').trim() !== ''
  )

  const suitabilityValues = Object.values(
    netWorth?.suitabilityAnswers ?? {}
  )

  const hasNetWorthData = hasMeaningfulValue(netWorth)

  // 5. Resolve optional Loan Monitoring data.
  const loanScore =
    monthlySnapshotDrafts?.loanMonitoring?.publishedScore

  const hasLoanMonitoringScore =
    loanScore !== undefined && Number.isFinite(loanScore.score)

  console.log('[Snapshot Save] Prerequisites passed', {
    hasNetWorthData,
    completedActualEntries: completedActualEntries.length,
    suitabilityAnswers: suitabilityValues.length,
    loanScore,
    profileId: monthlySnapshotDrafts?.profileId,
  })

  setIsSavingSnapshot(true)
  setSnapshotMessage('Saving monthly snapshot...')

  try {
    // 6. Prepare bill-payment information.
    const billReminder = monthlySnapshotDrafts?.billReminder

    const scoreBillers = billReminder?.savedSetup?.length
      ? billReminder.savedSetup
      : billReminder?.draftBillers ?? []

    const wealthBehaviourScore =
      suitabilityValues.length > 0
        ? Math.round(
            (averageScore(suitabilityValues) / 4) * 100
          )
        : 0

    const wealthAuthenticityScore =
      actualEntries.length > 0
        ? Math.round(
            (completedActualEntries.length /
              actualEntries.length) * 100
          )
        : 0

    // 7. Call the monthly snapshot API.
    console.log('[Snapshot Save] Calling monthly snapshot API', {
      snapshotMonth,
      selectedApplicationNo,
      sourceProfileId: monthlySnapshotDrafts?.profileId,
    })

    const monthlyResult = await calculateAndSaveMonthlyProfile({
      snapshotMonth,
      profileData: monthlySnapshotDrafts?.profileData ?? {},
      sourceProfileId: monthlySnapshotDrafts?.profileId,
      sourceApplicationNo: selectedApplicationNo,

      financialHealth: latestSummaryInputs,

      creditHealth: lendingLeafScores
        ? {
            score: averageScore([
              lendingLeafScores.creditScore,
              lendingLeafScores.psychometricScore,
              lendingLeafScores.socialScore,
              lendingLeafScores.nonStarterScore,
            ]),
            summary: { ...lendingLeafScores },
          }
        : undefined,

      netWorth: netWorth ?? {},
      budget: monthlySnapshotDrafts?.budget ?? {},
      loanMonitoring: loanScore,

      billPayment: {
        monthlyIncome:
          lendingLeafScores?.monthlyIncome ?? 0,
        referenceDate: reportingMonthEnd(
          snapshotMonth
        ).slice(0, 10),

        billers: scoreBillers.map((biller) => ({
          ...biller,
          payments:
            billReminder?.paymentEntries?.[biller.id] ?? [],
        })),
      },

      wealthComposite: {
        wealthBehaviourScore,
        wealthAuthenticityScore,
      },

      widBenchmark: {
        netWorth: benchmarkContext.netWorth,
        annualIncome: benchmarkContext.monthlyIncome * 12,
        countryCode: benchmarkContext.countryCode,
        currency: benchmarkContext.currency,
      },
      availability: {
        financialHealth: Object.values(latestSummaryInputs).some((value) => value !== null),
        creditHealth: lendingLeafScores !== null,
        netWorth: hasNetWorthData,
        budget: hasMeaningfulValue(monthlySnapshotDrafts?.budget),
        loanMonitoring: hasLoanMonitoringScore,
        billPayment: scoreBillers.length > 0,
      },
    })

    console.log(
      '[Snapshot Save] Monthly API returned',
      monthlyResult
    )

    // 8. Do not report success if the API returned no snapshot.
    if (!monthlyResult?.snapshot) {
      throw new Error(
        'The monthly snapshot API returned no snapshot. Check the backend response and database transaction.'
      )
    }

    const savedSnapshot = monthlyResult.snapshot

    if (savedSnapshot.id == null) {
      throw new Error(
        'The API response has no snapshot ID. Persistence has not been verified.'
      )
    }

    console.log('[Snapshot Save] Snapshot response verified', {
      id: savedSnapshot.id,
      snapshotMonth: savedSnapshot.snapshot_month,
    })

    // 9. Update monthly snapshot UI state after API confirmation.
    setMonthlyProfileResult(monthlyResult)
    setSavedSnapshotReceipt(savedSnapshot)

    setSavedProfileSnapshots((current) => [
      savedSnapshot,
      ...current.filter(
        (snapshot) => snapshot.id !== savedSnapshot.id
      ),
    ])

    // 10. Save Financial Health comparison history.
    const netWorthMetrics = netWorthBuildingScore?.metrics

    const record = await createProfileHistory(
      selectedApplicationNo,
      {
        category: 'financial_health_score',
        observed_at: reportingMonthEnd(snapshotMonth),

        payload: buildFinancialHealthSnapshotPayload(
          snapshotMonth,
          publishedSummary,
          {
            netWorth:
              netWorthMetrics?.netWorth ??
              step8ProfileMetrics.actualNetWorth,

            netIncome: step8ProfileMetrics.netIncome,

            monthlyCashFlow:
              netWorthMetrics?.monthlyCashFlow ?? 0,

            totalAssets:
              netWorthMetrics?.totalAssets ?? 0,

            totalLiabilities:
              netWorthMetrics?.totalLiabilities ?? 0,
          }
        ),
      }
    )

    const saved = parseFinancialHealthSnapshot(record)

    if (saved) {
      const snapshots = [
        ...financialHealthSnapshots,
        saved,
      ]
        .sort((left, right) =>
          left.payload.reportingMonth.localeCompare(
            right.payload.reportingMonth
          )
        )
        .slice(-12)

      setFinancialHealthSnapshots(snapshots)

      setCurrentComparisonMonth(
        saved.payload.reportingMonth
      )

      setBaselineComparisonMonth(
        snapshots[snapshots.length - 2]?.payload
          .reportingMonth ?? ''
      )
    }

    // 11. Both API operations completed.
    setSnapshotMessage(
      `Monthly snapshot saved for ${formatReportingMonth(snapshotMonth)}. Snapshot ID: ${savedSnapshot.id}. Financial Health history was also saved.`
    )

    console.log('[Snapshot Save] Completed', {
      snapshotId: savedSnapshot.id,
      snapshotMonth,
    })
  } catch (error) {
    console.error('[Snapshot Save] Failed', error)

    setSnapshotMessage(
      getErrorMessage(
        error,
        'Unable to save the snapshot. Check the API and backend logs.'
      )
    )
  } finally {
    setIsSaveConfirmationOpen(false)
    setIsSavingSnapshot(false)
  }
}
  
   





  const minimizeJourney = () => {
    if (doNotShowJourneyAgain) {
      safeStorageSet(JOURNEY_DO_NOT_SHOW_STORAGE_KEY, '1')
      safeStorageRemove(JOURNEY_MINIMIZED_STORAGE_KEY)
      setIsJourneyDismissed(true)
      setIsJourneyMinimized(true)
      return
    }

    setIsJourneyMinimized(true)
    safeStorageSet(JOURNEY_MINIMIZED_STORAGE_KEY, '1')
  }

  const launchJourneyStep = (step: JourneyStep) => {
    if (typeof window !== 'undefined') {
      const selectedQuery = selectedApplicationNo
        ? `?applicationNo=${encodeURIComponent(selectedApplicationNo)}`
        : ''
      window.location.assign(`${step.route}${selectedQuery}`)
    }
  }

  const score = publishedSummary.score
  const band = getFinancialHealthBand(score)
  const currentComparisonSnapshot = financialHealthSnapshots.find(
    (snapshot) => snapshot.payload.reportingMonth === currentComparisonMonth,
  ) ?? null
  const baselineComparisonSnapshot = financialHealthSnapshots.find(
    (snapshot) => snapshot.payload.reportingMonth === baselineComparisonMonth,
  ) ?? null
  const hasDistinctComparisonPeriods = currentComparisonMonth !== baselineComparisonMonth
  const snapshotMonthExists = financialHealthSnapshots.some(
    (snapshot) => snapshot.payload.reportingMonth === snapshotMonth,
  )
  const currentFinancialHealthScore = currentComparisonSnapshot?.payload.score ?? score
  const baselineFinancialHealthScore = baselineComparisonSnapshot && hasDistinctComparisonPeriods
    ? baselineComparisonSnapshot.payload.score
    : 0
  const financialHealthChange = currentFinancialHealthScore - baselineFinancialHealthScore
  const philippineIncomeBenchmark = computePhilippineIncomeBenchmark(benchmarkContext.monthlyIncome * 12)
  const stableMonths = budgetHealthScore?.metrics.stableMonths ?? 0
  const momentumLabel = !budgetHealthScore
    ? 'Pending'
    : stableMonths >= 10
      ? 'Improving'
      : stableMonths >= 6
        ? 'Stable'
        : 'Declining'
  const resilienceMonths = wealthFoundationScore?.metrics.emergencyFundMonths
    ?? netWorthBuildingScore?.metrics.emergencyFundMonths
    ?? 0
  const riskIndicators = financialHealthIndicators.filter((indicator) => indicator.score < 80)
  const baselineIndicatorById = new Map(
    baselineComparisonSnapshot?.payload.indicators.map((indicator) => [indicator.id, indicator]) ?? [],
  )
  const currentComparisonIndicators = currentComparisonSnapshot?.payload.indicators ?? []
  const changeContributors = currentComparisonIndicators
    .map((indicator) => ({
      label: indicator.label,
      change: indicator.score - (baselineIndicatorById.get(indicator.id)?.score ?? 0),
      weightedImpact: (indicator.score - (baselineIndicatorById.get(indicator.id)?.score ?? 0)) * indicator.weight,
    }))
    .filter((indicator) => (financialHealthChange ?? 0) > 0 ? indicator.change > 0 : indicator.change < 0)
    .sort((left, right) => Math.abs(right.weightedImpact) - Math.abs(left.weightedImpact))
    .slice(0, 3)
  const comparisonLabel = currentComparisonSnapshot && baselineComparisonSnapshot && hasDistinctComparisonPeriods
    ? `${formatReportingMonth(currentComparisonSnapshot.payload.reportingMonth)} vs ${formatReportingMonth(baselineComparisonSnapshot.payload.reportingMonth)}`
    : `Zero baseline to ${new Intl.DateTimeFormat('en-US', { dateStyle: 'medium' }).format(new Date())}`
  const changeNarration = financialHealthChange === 0
    ? 'No change in your financial health yet.'
    : financialHealthChange > 0
      ? `Your financial health improved. The biggest gains came from ${changeContributors.map((indicator) => indicator.label).join(', ') || 'your latest financial inputs'}.`
      : `Your financial health declined. The biggest decreases came from ${changeContributors.map((indicator) => indicator.label).join(', ') || 'your latest financial inputs'}.`
  const financialHealthTrend = financialHealthSnapshots.map((snapshot) => ({
    period: new Intl.DateTimeFormat('en', { month: 'short', year: '2-digit', timeZone: 'UTC' })
      .format(new Date(`${snapshot.payload.reportingMonth}-01T00:00:00Z`)),
    healthScore: snapshot.payload.score,
    creditHealth: snapshot.payload.indicators.find((indicator) => indicator.id === 'credit')?.score ?? 0,
    wealthBuilding: snapshot.payload.indicators.find((indicator) => indicator.id === 'wealth')?.score ?? 0,
  }))
  const momentumNarration = !budgetHealthScore
    ? 'Add your monthly budget activity to see your financial momentum.'
    : momentumLabel === 'Improving'
      ? `Improving for the last ${stableMonths} months. Keep it up.`
      : momentumLabel === 'Stable'
        ? `Consistent for the last ${stableMonths} months. Maintain it, then look for your next improvement.`
        : `Declining over the tracked ${stableMonths} months. Review your budget and work on improving the next month.`
  const resilienceNarration = resilienceMonths === null
    ? 'Add your emergency fund and monthly expenses to check your resilience.'
    : resilienceMonths >= 6
      ? `Your emergency fund can cover ${resilienceMonths.toFixed(1)} months of expenses. You are in a resilient position.`
      : resilienceMonths >= 3
        ? `Your emergency fund can cover ${resilienceMonths.toFixed(1)} months of expenses. Keep saving to strengthen it.`
        : `Your emergency fund covers only ${resilienceMonths.toFixed(1)} months of expenses. Prioritize building it up over the next few months.`
  const opportunityIndicators = [...riskIndicators]
    .sort((left, right) => left.score - right.score)
    .slice(0, 3)
  const totalLiabilities = netWorthBuildingScore?.metrics.totalLiabilities ?? 0
  const investmentRiskAlertCount = investmentSuitabilityRisk.outsideRiskAppetite.length
  const riskNarration = riskIndicators.length === 0
    ? 'Well positioned. No alerts right now.'
    : `${riskIndicators.map((indicator) => indicator.label).join(', ')} ${riskIndicators.length === 1 ? 'is' : 'are'} below the 80-point target and may hold back your overall financial health.`
  const investmentRiskNarration = investmentSuitabilityRisk.profile === 'Pending'
    ? 'Complete Build Profile Step 11 Suitability Assessment to evaluate investments against your risk appetite.'
    : investmentRiskAlertCount > 0
      ? `${investmentSuitabilityRisk.outsideRiskAppetite.join(', ')} ${investmentRiskAlertCount === 1 ? 'is' : 'are'} outside your ${investmentSuitabilityRisk.profile} risk appetite based on the Step 11 Suitability Assessment.`
      : `All recorded investments are within your ${investmentSuitabilityRisk.profile} risk appetite based on the Step 11 Suitability Assessment.`
  const opportunityNarration = totalLiabilities > 0
    ? `You have ${new Intl.NumberFormat('en-PH', { style: 'currency', currency: benchmarkContext.currency, maximumFractionDigits: 0 }).format(totalLiabilities)} in liabilities. Review interest rates and consider whether debt consolidation could lower your cost. Then focus on rebuilding ${opportunityIndicators.map((indicator) => indicator.label).join(', ') || 'your financial buffer'}.`
    : opportunityIndicators.length > 0
      ? `Focus on rebuilding ${opportunityIndicators.map((indicator) => indicator.label).join(', ')}. Small, consistent improvements can lift your overall score.`
      : 'Keep building on your current habits and review your goals regularly.'
  const strongestIndicator = financialHealthIndicators.reduce((strongest, indicator) =>
    indicator.score > strongest.score ? indicator : strongest,
  )
  const priorityIndicator = financialHealthIndicators.reduce((priority, indicator) =>
    indicator.score < priority.score ? indicator : priority,
  )
  const netWorthMetrics = netWorthBuildingScore?.metrics
  const goalTargetAmount = Math.max(0, Number(monthlySnapshotDrafts?.netWorth?.targetAmount) || 0)
  const goalTargetMonths = Math.max(0, Math.floor(Number(monthlySnapshotDrafts?.netWorth?.targetMonths) || 0))
  const goalFundingTarget = goalTargetAmount * 1.1
  const goalFundingGap = Math.max(
    0,
    goalFundingTarget - (netWorthMetrics?.projectedNetWorthAtGoalDate ?? 0),
  )
  const creditDebtRatio = lendingLeafScores && lendingLeafScores.monthlyIncome > 0
    ? (lendingLeafScores.monthlyDebtCommitments / lendingLeafScores.monthlyIncome) * 100
    : null
  const creditMaximumDebt = (lendingLeafScores?.monthlyIncome ?? 0) * 0.3
  const creditDebtReduction = Math.max(
    0,
    (lendingLeafScores?.monthlyDebtCommitments ?? 0) - creditMaximumDebt,
  )
  const cashFlowSavingsTarget = (netWorthMetrics?.monthlyIncome ?? 0) * 0.35
  const cashFlowSavingsGap = Math.max(
    0,
    cashFlowSavingsTarget - Math.max(netWorthMetrics?.monthlyCashFlow ?? 0, 0),
  )
  const paymentLiabilityTarget = (netWorthMetrics?.totalAssets ?? 0) * 0.1
  const paymentReductionGap = Math.max(
    0,
    (netWorthMetrics?.totalLiabilities ?? 0) - paymentLiabilityTarget,
  )
  const coveredProtectionCategories = Math.min(
    9,
    Math.round(((netWorthMetrics?.protectionCoveragePercent ?? 0) / 100) * 9),
  )
  const vitalProfileExplanations: Record<string, VitalProfileExplanation> = {
    credit: lendingLeafScores
      ? {
          actual: `Monthly income is ${formatCurrency(lendingLeafScores.monthlyIncome, benchmarkContext.currency)} and monthly debt commitments are ${formatCurrency(lendingLeafScores.monthlyDebtCommitments, benchmarkContext.currency)}${creditDebtRatio === null ? '' : `, producing a ${creditDebtRatio.toFixed(1)}% debt-service ratio`}. The score also checks government ID, other income, collateral coverage, and loan purpose.`,
          target: `Keep monthly debt commitments below 30% of income, currently ${formatCurrency(creditMaximumDebt, benchmarkContext.currency)}, requiring a reduction of ${formatCurrency(creditDebtReduction, benchmarkContext.currency)} if all else is unchanged. Complete all five credit factors. The current five-factor formula has a maximum of 88/100, so reaching a displayed 100 also requires a future scoring-model expansion.`,
        }
      : {
          actual: 'No saved lending profile is available to calculate the Credit Health figures.',
          target: 'Complete the lending profile, including income, debts, government ID, other income, collateral, and loan purpose.',
        },
    'cash-flow': netWorthMetrics
      ? {
          actual: `Monthly income is ${formatCurrency(netWorthMetrics.monthlyIncome, benchmarkContext.currency)}, expenses are ${formatCurrency(netWorthMetrics.monthlyExpenses, benchmarkContext.currency)}, and retained cash flow is ${formatCurrency(netWorthMetrics.monthlyCashFlow, benchmarkContext.currency)} or ${netWorthMetrics.savingsRatePercent.toFixed(1)}% of income.`,
          target: `A 100/100 Cash Flow score requires retaining at least 35% of monthly income: ${formatCurrency(cashFlowSavingsTarget, benchmarkContext.currency)} per month. The current monthly savings gap is ${formatCurrency(cashFlowSavingsGap, benchmarkContext.currency)}.`,
        }
      : {
          actual: 'No saved income and expense profile is available to calculate Cash Flow Health.',
          target: 'Record recurring income and expenses. The 100/100 target is a monthly savings rate of at least 35%.',
        },
    wealth: netWorthMetrics
      ? {
          actual: `Net worth is ${formatCurrency(netWorthMetrics.netWorth, benchmarkContext.currency)} from ${formatCurrency(netWorthMetrics.totalAssets, benchmarkContext.currency)} in assets less ${formatCurrency(netWorthMetrics.totalLiabilities, benchmarkContext.currency)} in liabilities. Liquid assets are ${formatCurrency(netWorthMetrics.liquidAssets, benchmarkContext.currency)}.`,
          target: `Wealth Health reaches 100/100 only when all ten components reach 100: net worth at least 85% of assets, liquid assets 45% of assets, savings 35%, liabilities no more than 10% of assets, 12 months of emergency reserves, investments 35%, retirement coverage 15 years, passive income 100% of expenses, goal funding 110%, and all 9 protection categories.`,
        }
      : {
          actual: 'No saved asset, liability, income, and expense profile is available to calculate Wealth Health.',
          target: 'Complete Net Worth Positioning so every Wealth Health component can be measured against its 100/100 threshold.',
        },
    budget: budgetHealthScore
      ? {
          actual: `Budget variance is ${budgetHealthScore.metrics.variancePercent === null ? 'not yet measurable' : `${budgetHealthScore.metrics.variancePercent.toFixed(1)}%`}, savings rate is ${budgetHealthScore.metrics.savingsRatePercent === null ? 'not yet measurable' : `${budgetHealthScore.metrics.savingsRatePercent.toFixed(1)}%`}, allocations total ${budgetHealthScore.metrics.allocationTotalPercent.toFixed(1)}%, and ${budgetHealthScore.metrics.stableMonths} stable month${budgetHealthScore.metrics.stableMonths === 1 ? '' : 's'} are recorded.`,
          target: 'A 100/100 Budget score requires a complete plan totaling 100%, spending variance of 5% or less, savings above 30%, all six allocation limits satisfied, and 12 consecutive stable months without negative adjustments.',
        }
      : {
          actual: 'No saved budget profile is available to explain the Budget Health score.',
          target: 'Create a complete budget, record actual activity, and build 12 stable months to calculate progress toward 100/100.',
        },
    payment: netWorthMetrics
      ? {
          actual: `Liabilities are ${formatCurrency(netWorthMetrics.totalLiabilities, benchmarkContext.currency)} against ${formatCurrency(netWorthMetrics.totalAssets, benchmarkContext.currency)} in assets, producing a ${netWorthMetrics.debtToAssetRatioPercent.toFixed(1)}% debt-to-asset ratio.`,
          target: `A 100/100 Payment Health score requires liabilities at or below 10% of assets: ${formatCurrency(paymentLiabilityTarget, benchmarkContext.currency)} with current assets unchanged. The current liability reduction needed is ${formatCurrency(paymentReductionGap, benchmarkContext.currency)}.`,
        }
      : {
          actual: 'No saved asset and liability profile is available to calculate Payment Health.',
          target: 'Record assets and liabilities. The 100/100 target is a debt-to-asset ratio of 10% or less.',
        },
    protection: netWorthMetrics
      ? {
          actual: `${coveredProtectionCategories} of 9 protection categories are recorded, equal to ${netWorthMetrics.protectionCoveragePercent.toFixed(1)}% category coverage.`,
          target: `A 100/100 Protection Health score requires at least 90% coverage. Because there are 9 categories, all 9 must have a recorded amount; ${9 - coveredProtectionCategories} categor${9 - coveredProtectionCategories === 1 ? 'y' : 'ies'} remain${9 - coveredProtectionCategories === 1 ? 's' : ''}.`,
        }
      : {
          actual: 'No saved protection profile is available to calculate category coverage.',
          target: 'Record an amount in all 9 protection categories to meet the 100/100 category-coverage threshold.',
        },
    investment: netWorthMetrics
      ? {
          actual: `Investment and retirement assets are ${netWorthMetrics.investmentReadinessPercent.toFixed(1)}% of total assets, retirement assets cover ${netWorthMetrics.retirementCoverageYears.toFixed(1)} years of expenses, and passive income covers ${netWorthMetrics.financialIndependencePercent.toFixed(1)}% of monthly expenses.`,
          target: 'A 100/100 Investment Health score requires all three components at 100: investment and retirement assets at least 35% of total assets, retirement coverage of at least 15 years of expenses, and passive income equal to 100% of monthly expenses.',
        }
      : {
          actual: 'No saved investment, retirement, income, and expense profile is available to calculate Investment Health.',
          target: 'Record investments, retirement assets, passive income, and expenses so the three 100/100 thresholds can be calculated.',
        },
    goal: netWorthMetrics
      ? {
          actual: `Projected net worth at the goal date is ${formatCurrency(netWorthMetrics.projectedNetWorthAtGoalDate, benchmarkContext.currency)}, equal to ${netWorthMetrics.goalProgressPercent.toFixed(1)}% of the saved goal${goalTargetMonths > 0 ? ` over ${goalTargetMonths} month${goalTargetMonths === 1 ? '' : 's'}` : ''}.`,
          target: goalTargetAmount > 0 && goalTargetMonths > 0
            ? `A 100/100 Goal Health score requires projected net worth of 110% of the ${formatCurrency(goalTargetAmount, benchmarkContext.currency)} goal: ${formatCurrency(goalFundingTarget, benchmarkContext.currency)}. The additional projected funding needed is ${formatCurrency(goalFundingGap, benchmarkContext.currency)}.`
            : 'Set both a goal amount and target timeline. The 100/100 threshold is projected net worth equal to at least 110% of that goal.',
        }
      : {
          actual: 'No saved net-worth goal profile is available to calculate Goal Health.',
          target: 'Record a goal amount and target timeline. The 100/100 threshold is projected net worth equal to at least 110% of the goal.',
        },
  }
  const positionRecommendations: Record<string, PositionRingRecommendation> = {
    'cash-flow': netWorthMetrics
      ? {
          summary: netWorthMetrics.monthlyCashFlow >= 0
            ? `Your saved monthly surplus is ${formatCurrency(netWorthMetrics.monthlyCashFlow, benchmarkContext.currency)}, or ${netWorthMetrics.savingsRatePercent.toFixed(1)}% of income.`
            : `Your saved monthly expenses exceed income by ${formatCurrency(Math.abs(netWorthMetrics.monthlyCashFlow), benchmarkContext.currency)}.`,
          actions: netWorthMetrics.monthlyIncome <= 0
            ? ['Add your recurring income and expense records.', 'Review these amounts monthly so the guidance stays current.']
            : netWorthMetrics.monthlyCashFlow <= 0
              ? ['Reduce recurring expenses until monthly cash flow is positive.', 'Direct new or irregular income toward a dependable monthly reserve.']
              : ['Increase the amount retained each month by trimming recurring costs or growing reliable income.', 'Automate transfers from each income payment into savings and investments.'],
        }
      : {
          summary: 'No saved cash-flow details are available yet.',
          actions: ['Add recurring income and expenses in Net Worth Positioning.', 'Refresh Financial Health after saving your information.'],
        },
    credit: lendingLeafScores
      ? {
          summary: `Your saved profile shows ${formatCurrency(lendingLeafScores.monthlyIncome, benchmarkContext.currency)} in monthly income and ${formatCurrency(lendingLeafScores.monthlyDebtCommitments, benchmarkContext.currency)} in monthly debt commitments.`,
          actions: [
            'Pay every obligation on time and reduce revolving or high-cost balances.',
            lendingLeafScores.totalDocumentCount > 0 && lendingLeafScores.parsedDocumentCount < lendingLeafScores.totalDocumentCount
              ? `Complete verification for ${lendingLeafScores.totalDocumentCount - lendingLeafScores.parsedDocumentCount} outstanding document${lendingLeafScores.totalDocumentCount - lendingLeafScores.parsedDocumentCount === 1 ? '' : 's'}.`
              : 'Keep identification, address, employment, income, and banking records current.',
          ],
        }
      : {
          summary: 'No saved credit application details are available yet.',
          actions: ['Complete your loan and credit profile.', 'Add current income, debt, identity, address, employment, and supporting documents.'],
        },
    goal: netWorthMetrics
      ? {
          summary: `Your saved net worth is ${formatCurrency(netWorthMetrics.netWorth, benchmarkContext.currency)}, with projected goal-date net worth of ${formatCurrency(netWorthMetrics.projectedNetWorthAtGoalDate, benchmarkContext.currency)}.`,
          actions: netWorthMetrics.goalProgressPercent > 0
            ? ['Increase monthly contributions toward your saved net-worth goal.', 'Reduce liabilities and add consistently to assets that support long-term growth.']
            : ['Add a target amount and target date to your saved net-worth goal.', 'Build monthly surplus, reduce liabilities, and contribute consistently to long-term assets.'],
        }
      : {
          summary: 'No saved net-worth goal details are available yet.',
          actions: ['Record your assets and liabilities.', 'Add a net-worth target, target date, and regular contribution plan.'],
        },
  }
  const positionRings = [
    {
      id: 'cash-flow',
      label: 'Cash Flow Position',
      description: 'Monthly income, expenses, and savings strength',
      accent: '#32ade6',
      softAccent: '#e8f7fd',
    },
    {
      id: 'credit',
      label: 'Credit Health',
      description: 'Current credit capacity and lending profile',
      accent: '#5856d6',
      softAccent: '#efeffb',
    },
    {
      id: 'goal',
      label: 'Net Worth Growth',
      description: 'Progress toward your saved net-worth goal',
      accent: '#30b85c',
      softAccent: '#e9f8ee',
    },
  ].map((ring) => ({
    ...ring,
    score: financialHealthIndicators.find((indicator) => indicator.id === ring.id)?.score ?? 0,
    recommendation: positionRecommendations[ring.id],
  }))
  const leafSegments: LendingLeafSegment[] = [
    {
      id: 'credit',
      label: 'Credit Score',
      score: lendingLeafScores?.creditScore ?? null,
      filscore: toFilscore(lendingLeafScores?.creditScore ?? null),
      path: 'M27 24H130C118 78 143 139 128 200C117 244 138 276 130 296H27Z',
      fill: scoreTone(lendingLeafScores?.creditScore ?? null),
    },
    {
      id: 'psychometric',
      label: 'Behaviour / Psychometric Score',
      score: lendingLeafScores?.psychometricScore ?? null,
      filscore: toFilscore(lendingLeafScores?.psychometricScore ?? null),
      path: 'M130 24H233V118C205 104 174 135 134 116C140 82 123 52 130 24Z',
      fill: scoreTone(lendingLeafScores?.psychometricScore ?? null),
    },
    {
      id: 'social',
      label: 'Social Score',
      score: lendingLeafScores?.socialScore ?? null,
      filscore: toFilscore(lendingLeafScores?.socialScore ?? null),
      path: 'M134 116C174 135 205 104 233 118V205C204 190 171 221 128 200C134 170 140 145 134 116Z',
      fill: scoreTone(lendingLeafScores?.socialScore ?? null),
    },
    {
      id: 'nonStarter',
      label: 'Non-Starter Score',
      score: lendingLeafScores?.nonStarterScore ?? null,
      filscore: toFilscore(lendingLeafScores?.nonStarterScore ?? null),
      path: 'M128 200C171 221 204 190 233 205V296H130C138 276 117 244 128 200Z',
      fill: scoreTone(lendingLeafScores?.nonStarterScore ?? null),
    },
  ]
  const hasLendingLeafScores = leafSegments.some((segment) => segment.score !== null)
  const leafAriaLabel = hasLendingLeafScores
    ? leafSegments
        .map((segment) => `${segment.label} ${segment.score ?? 'Pending'} out of 100`)
        .join(', ')
    : 'Leaf graph awaiting saved lending scores'
 
  const refreshFinancialHealth = () => {
    setIsRefreshingSummary(true)
    setRefreshRequestVersion((version) => version + 1)
  }

  return (
    <div className="psychometric-page financial-health-page">
      {isFinancialStatementOpen ? <FinancialStatementModal
        onClose={() => setIsFinancialStatementOpen(false)}
        financialHealthSummary={publishedSummary}
        creditScores={{
          credit: toFilscore(lendingLeafScores?.creditScore ?? null),
          creditBureau: null,
          nonStarter: toFilscore(lendingLeafScores?.nonStarterScore ?? null),
          social: toFilscore(lendingLeafScores?.socialScore ?? null),
          psychometric: toFilscore(lendingLeafScores?.psychometricScore ?? null),
        }}
      /> : null}
      {isFinancialHealthProposalOpen ? <FinancialHealthProposalModal
        onClose={() => setIsFinancialHealthProposalOpen(false)}
        financialHealthSummary={publishedSummary}
      /> : null}
      <FinancialJourneyGuide
        completion={journeyStepCompletion}
        doNotShowAgain={doNotShowJourneyAgain}
        isOpen={!isJourneyMinimized && !isJourneyDismissed}
        onDoNotShowAgainChange={(shouldHide) => {
          setDoNotShowJourneyAgain(shouldHide)
          if (shouldHide) {
            safeStorageSet(JOURNEY_DO_NOT_SHOW_STORAGE_KEY, '1')
          } else {
            safeStorageRemove(JOURNEY_DO_NOT_SHOW_STORAGE_KEY)
            setIsJourneyDismissed(false)
          }
        }}
        onLaunchStep={launchJourneyStep}
        onMinimize={minimizeJourney}
      />

      <section className="psychometric-hero financial-health-hero psychometric-hero-with-journey-menu" aria-labelledby="financial-health-title">
        <div className="psychometric-hero-copy financial-health-hero-copy">
          <span className="psychometric-eyebrow">FILSCORE Financial Vital Signs</span>
          <h1 id="financial-health-title">Financial Health</h1>
          <p hidden>
            One clear view of your financial stability, control, and future progress—calculated
            from eight weighted health indicators.
          </p>

          <dl className="financial-health-group-guide">
            <div>
              <dt>Credit, Cash Flow, and Payment Position</dt>
              <dd>Foundation, stability &amp; reliability</dd>
            </div>
            <div>
              <dt>Budget, Wealth, and Protection Status</dt>
              <dd>Control &amp; resilience</dd>
            </div>
            <div>
              <dt>Investment and Goal Status</dt>
              <dd>Future progress</dd>
            </div>
          </dl>

          <div className="financial-health-status-row">
            <span className="financial-health-status-dot" aria-hidden="true" />
            <strong>{band}</strong>
            <span>Top health band</span>
          </div>
        </div>

        <FinancialHealthJourneyMenu className="financial-health-journey-menu-in-hero" />

        <figure
          className="financial-health-ring-figure"
          aria-label={`Financial Health score ${score} out of 1000, rated ${band}`}
        >
          <div className="financial-health-ring-visual">
            <svg viewBox="0 0 184 184" aria-hidden="true">
              <defs>
                <linearGradient id="financial-health-ring-gold" x1="22" y1="20" x2="162" y2="164" gradientUnits="userSpaceOnUse">
                  <stop offset="0" stopColor="#7b5008" />
                  <stop offset="0.24" stopColor="#f4c54f" />
                  <stop offset="0.43" stopColor="#ffe99a" />
                  <stop offset="0.68" stopColor="#d69a1e" />
                  <stop offset="1" stopColor="#845508" />
                </linearGradient>
                <linearGradient id="financial-health-ring-silver" x1="22" y1="20" x2="162" y2="164" gradientUnits="userSpaceOnUse">
                  <stop offset="0" stopColor="#656b73" />
                  <stop offset="0.24" stopColor="#d5d9de" />
                  <stop offset="0.43" stopColor="#f7f8f9" />
                  <stop offset="0.68" stopColor="#adb3ba" />
                  <stop offset="1" stopColor="#686e76" />
                </linearGradient>
                <linearGradient id="financial-health-ring-bronze" x1="22" y1="20" x2="162" y2="164" gradientUnits="userSpaceOnUse">
                  <stop offset="0" stopColor="#663213" />
                  <stop offset="0.24" stopColor="#c67a3b" />
                  <stop offset="0.43" stopColor="#f0ad70" />
                  <stop offset="0.68" stopColor="#a95726" />
                  <stop offset="1" stopColor="#653012" />
                </linearGradient>
              </defs>
              {groupRings.map((ring, index) => (
                <g key={ring.label} transform="rotate(-90 92 92)">
                  <circle
                    className="financial-health-ring-track"
                    cx="92"
                    cy="92"
                    r={ring.radius}
                    pathLength="100"
                  />
                  <circle
                    className="financial-health-ring-progress"
                    cx="92"
                    cy="92"
                    r={ring.radius}
                    pathLength="100"
                    stroke={FINANCIAL_HEALTH_RING_STROKES[index]}
                    strokeDasharray={`${ring.value} ${100 - ring.value}`}
                  />
                </g>
              ))}
            </svg>
            <div className="financial-health-ring-score">
              <strong>{score}</strong>
              <span>/ 1000</span>
            </div>
          </div>
          <figcaption className="financial-health-ring-legend">
            {groupRings.map((ring, index) => (
              <span key={ring.label}>
                <i
                  style={{
                    background: ring.color,
                    boxShadow: `0 0 8px ${ring.color}`,
                  }}
                  aria-hidden="true"
                />
                {FINANCIAL_HEALTH_RING_LEGEND[index]}
              </span>
            ))}
          </figcaption>
        </figure>
      </section>

      <section className="financial-health-compute-bar" aria-label="Financial Health computation controls">
        <div className="financial-health-compute-status">
          <strong>{summaryComputedAt ? 'Latest saved inputs published' : 'Default Financial Health displayed. '}</strong>
          <span>
            {summaryComputedAt
              ? `Computed ${summaryComputedAt.toLocaleString()}`
              : summaryInputsLoaded
                ? 'Please refresh to compute the latest financial health.'
                : 'Checking saved inputs...'}
          </span>
        </div>

        
        <button
          type="button"
          className="financial-health-journey-main-fab"
          aria-label="Refresh Financial Health"
          onClick={refreshFinancialHealth}
          disabled={!summaryInputsLoaded || isRefreshingSummary}
        >
          {isRefreshingSummary ? 'Refreshing...' : 'Refresh'}
        </button>

        <div className="financial-health-snapshot-save">
       <label htmlFor="financial-health-snapshot-month">
         <span>Snapshot as of</span>
         <input
           id="financial-health-snapshot-month"
           type="month"
           value={snapshotMonth}
           max={maxAllowedMonth} // Use the normalized YYYY-MM variable
           onChange={(event) => setSnapshotMonth(event.target.value)}
         />
       </label>
       <button
         type="button"
         className="financial-health-journey-main-fab"
         aria-label="Save Snapshot"
         onClick={() => setIsSaveConfirmationOpen(true)}
         disabled={
           !summaryComputedAt || 
           !selectedApplicationNo || 
           isSavingSnapshot || 
           !snapshotMonth || 
           snapshotMonthExists ||
           snapshotMonth > maxAllowedMonth // Disable if a future month is selected
         }
       >
            {isSavingSnapshot ? 'Saving...' : 'Save Snapshot'}
          </button>
          <button
            type="button"
            className="financial-health-journey-main-fab financial-health-snapshot-retrieve"
            onClick={() => void openSavedSnapshots()}
          >
            <ArchiveRestore aria-hidden="true" />
            Retrieve 
          </button>
          {snapshotMonthExists ? <span>A snapshot already exists for this month.</span> : null}
        </div>

        {isJourneyMinimized && !isJourneyDismissed ? (
          <button
            type="button"
            className="financial-health-journey-main-fab"
            onClick={() => window.location.assign('/build-profile')}
          >
            Update Profile
          </button>
          
          
        ) : null}
        <button
          type="button"
          className="financial-health-journey-main-fab"
          aria-label="Financial Journey Guide"
          onClick={() => window.location.assign('/financial-health-journey')}
        >
          User Guide
        </button>
     
        
      </section>

      {snapshotMessage ? (
        <div
          className={`financial-health-snapshot-notice ${snapshotMessage.startsWith('Snapshot saved') ? 'is-success' : 'is-error'}`}
          role={snapshotMessage.startsWith('Snapshot saved') ? 'status' : 'alert'}
          aria-live="polite"
        >
          <strong>{snapshotMessage.startsWith('Snapshot saved') ? 'Snapshot saved' : 'Snapshot notice'}</strong>
          <span>{snapshotMessage}</span>
        </div>
      ) : null}

      {isSaveConfirmationOpen ? (
        <div className="financial-health-snapshot-modal-backdrop" role="presentation">
          <section
            className="financial-health-snapshot-modal financial-health-snapshot-confirmation"
            role="dialog"
            aria-modal="true"
            aria-labelledby="snapshot-confirmation-title"
          >
            <button
              type="button"
              className="financial-health-snapshot-modal-close"
              aria-label="Close save confirmation"
              onClick={() => setIsSaveConfirmationOpen(false)}
            >
              <X aria-hidden="true" />
            </button>
            <span className="financial-health-snapshot-modal-kicker">Confirm snapshot</span>
            <h2 id="snapshot-confirmation-title">Save this financial health snapshot?</h2>
            <dl className="financial-health-snapshot-metadata">
              <div><dt>Profile</dt><dd>{currentSnapshotProfileLabel}</dd></div>
              <div><dt>Snapshot month</dt><dd>{formatReportingMonth(snapshotMonth)}</dd></div>
            </dl>
            <p>The current page results and supporting summaries will be saved as they appear now.</p>
            <div className="financial-health-snapshot-modal-actions">
              <button type="button" onClick={() => setIsSaveConfirmationOpen(false)}>Cancel</button>
              <button
                type="button"
                className="loan-inline-button loan-inline-button-primary"
                disabled={isSavingSnapshot}
                onClick={() => void saveFinancialHealthSnapshot()}
              >
                {isSavingSnapshot ? 'Saving...' : 'Confirm and Save'}
              </button>
            </div>
          </section>
        </div>
      ) : null}

      {savedSnapshotReceipt ? (
        <div className="financial-health-snapshot-modal-backdrop" role="presentation">
          <section
            className="financial-health-snapshot-modal financial-health-snapshot-receipt"
            role="dialog"
            aria-modal="true"
            aria-labelledby="snapshot-receipt-title"
          >
            <button
              type="button"
              className="financial-health-snapshot-modal-close"
              aria-label="Close saved snapshot receipt"
              onClick={() => setSavedSnapshotReceipt(null)}
            >
              <X aria-hidden="true" />
            </button>
            <span className="financial-health-snapshot-modal-kicker">Snapshot saved</span>
            <h2 id="snapshot-receipt-title">Save reference</h2>
            <dl className="financial-health-snapshot-metadata">
              <div><dt>Reference</dt><dd>{snapshotReference(savedSnapshotReceipt)}</dd></div>
              <div><dt>Profile</dt><dd>{savedSnapshotReceipt.source_profile_id || currentSnapshotProfileLabel}</dd></div>
              <div><dt>Snapshot month</dt><dd>{formatReportingMonth(savedSnapshotReceipt.snapshot_month.slice(0, 7))}</dd></div>
              <div><dt>Saved at</dt><dd>{formatSnapshotTimestamp(savedSnapshotReceipt.updated_at)}</dd></div>
            </dl>
            <div className="financial-health-snapshot-modal-actions">
              <button type="button" onClick={() => setSavedSnapshotReceipt(null)}>Close</button>
              <button
                type="button"
                className="loan-inline-button loan-inline-button-primary"
                onClick={() => {
                  setSavedSnapshotReceipt(null)
                  void openSavedSnapshots()
                }}
              >
                Retrieve Saved Snapshots
              </button>
            </div>
          </section>
        </div>
      ) : null}

      {isSnapshotLibraryOpen ? (
        <div className="financial-health-snapshot-modal-backdrop" role="presentation">
          <section
            className="financial-health-snapshot-modal financial-health-snapshot-library"
            role="dialog"
            aria-modal="true"
            aria-labelledby="snapshot-library-title"
          >
            <button
              type="button"
              className="financial-health-snapshot-modal-close"
              aria-label="Close saved snapshots"
              onClick={() => setIsSnapshotLibraryOpen(false)}
            >
              <X aria-hidden="true" />
            </button>
            <span className="financial-health-snapshot-modal-kicker">Saved records</span>
            <h2 id="snapshot-library-title">Saved snapshots</h2>
            <p>Profile: <strong>{currentSnapshotProfileLabel}</strong></p>
            {isLoadingSavedSnapshots ? <p className="status-message" role="status">Retrieving snapshots...</p> : null}
            {savedSnapshotsMessage ? <p className="status-message error" role="alert">{savedSnapshotsMessage}</p> : null}
            {!isLoadingSavedSnapshots && !savedSnapshotsMessage && savedProfileSnapshots.length === 0 ? (
              <p className="status-message">No saved snapshots were found for this profile.</p>
            ) : null}
            {savedProfileSnapshots.length > 0 ? (
              <div className="financial-health-snapshot-library-layout">
                <div className="financial-health-snapshot-record-list" aria-label="Saved snapshot references">
                  {savedProfileSnapshots.map((snapshot) => (
                    <button
                      key={snapshot.id}
                      type="button"
                      className={selectedSavedSnapshot?.id === snapshot.id ? 'is-selected' : undefined}
                      onClick={() => setSelectedSavedSnapshot(snapshot)}
                    >
                      <strong>{snapshotReference(snapshot)}</strong>
                      <span>{formatReportingMonth(snapshot.snapshot_month.slice(0, 7))}</span>
                      <small>{formatSnapshotTimestamp(snapshot.updated_at)}</small>
                    </button>
                  ))}
                </div>
                {selectedSavedSnapshot ? (
                  <article className="financial-health-snapshot-record-detail">
                    <h3>{snapshotReference(selectedSavedSnapshot)}</h3>
                    <dl className="financial-health-snapshot-metadata">
                      <div><dt>Financial Health</dt><dd>{formatStoredScore(selectedSavedSnapshot.financial_health_score, 1000)}</dd></div>
                      <div><dt>Credit Health</dt><dd>{formatStoredScore(selectedSavedSnapshot.credit_health_score)}</dd></div>
                      <div><dt>Wealth Building</dt><dd>{formatStoredScore(selectedSavedSnapshot.net_worth_positioning_score)}</dd></div>
                      <div><dt>Budget Tracking</dt><dd>{formatStoredScore(selectedSavedSnapshot.budget_tracking_score)}</dd></div>
                      <div><dt>Resource Optimizer</dt><dd>{formatStoredScore(selectedSavedSnapshot.loan_monitoring_score)}</dd></div>
                      <div><dt>Bill Manager</dt><dd>{formatStoredScore(selectedSavedSnapshot.bill_reminder_score)}</dd></div>
                      <div><dt>Saved at</dt><dd>{formatSnapshotTimestamp(selectedSavedSnapshot.updated_at)}</dd></div>
                    </dl>
                  </article>
                ) : null}
              </div>
            ) : null}
          </section>
        </div>
      ) : null}

      <section className="financial-health-profile-line" aria-label="Selected financial health profile">
        <SelectedProfileIdCard className="financial-health-summary-tile financial-health-summary-tile-primary" compactId label="Record ID" nameFirst />
        <article className="financial-health-summary-tile">
          <span>Actual Net Worth</span>
          <strong>{formatAbsoluteAmount(step8ProfileMetrics.actualNetWorth)}</strong>
          <small>Build Profile Step 8 current net worth</small>
        </article>
        <article className="financial-health-summary-tile">
          <span>Net Income</span>
          <strong>{formatAbsoluteAmount(step8ProfileMetrics.netIncome)}</strong>
          <small>Build Profile Step 8 monthly net income</small>
        </article>
        <article className="financial-health-summary-tile">
          <span>Protection Level Amount</span>
          <strong>{formatAbsoluteAmount(step8ProfileMetrics.protectionLevelAmount)}</strong>
          <small>Build Profile Step 8 insurance protection</small>
        </article>
      </section>


      <section className="financial-health-insight-grid" aria-label="Financial Health change, benchmarking, momentum, resilience, risks, and opportunities">
        <article className="financial-health-insight-card">
          <span>1. Financial Health Change</span>
          <strong>{`${financialHealthChange >= 0 ? '+' : ''}${financialHealthChange}`}</strong>
          {comparisonLabel ? <small>{comparisonLabel}</small> : null}
          <small>{changeNarration}</small>
        </article>
        <article className="financial-health-insight-card">
          <span>2. Benchmarking</span>
          <strong>World Inequality Database Result: {philippineIncomeBenchmark.globalRank}</strong>
          <small hidden>Your household income is currently in the {philippineIncomeBenchmark.nationalRank} in the Philippines.</small>
          <small>{philippineIncomeBenchmark.interpretation} · Monthly household income {new Intl.NumberFormat('en-PH', { style: 'currency', currency: benchmarkContext.currency, maximumFractionDigits: 0 }).format(philippineIncomeBenchmark.monthlyIncome)} · Annual household income {new Intl.NumberFormat('en-PH', { style: 'currency', currency: benchmarkContext.currency, maximumFractionDigits: 0 }).format(philippineIncomeBenchmark.annualIncome)} · Dependents {benchmarkContext.dependents} · Net worth {new Intl.NumberFormat('en-PH', { style: 'currency', currency: benchmarkContext.currency, maximumFractionDigits: 0 }).format(benchmarkContext.netWorth)}</small>
        </article>
        <article className="financial-health-insight-card">
          <span>3. Financial Momentum</span>
          <strong>{momentumLabel}</strong>
          <small>{momentumNarration}</small>
        </article>
        <article className="financial-health-insight-card">
          <span>4. Financial Resilience</span>
          <strong>{`${resilienceMonths.toFixed(1)} months`}</strong>
          <small>{resilienceNarration}</small>
        </article>
        <article className="financial-health-insight-card financial-health-insight-card-alert">
          <span>5. Risk Alerts</span>
          <strong>{riskIndicators.length + investmentRiskAlertCount}</strong>
          <small>{riskNarration}</small>
          <small>{investmentRiskNarration}</small>
        </article>
        <article className="financial-health-insight-card financial-health-insight-card-opportunity">
          <span>6. Opportunities</span>
          <strong>{opportunityIndicators.length}</strong>
          <small>{opportunityNarration}</small>
        </article>
      </section>

      <section className="financial-health-improvement-comparison" aria-labelledby="financial-health-improvement-title">
        <div className="financial-health-improvement-header">
          <div>
            <span>Improvement guide</span>
            <h2 id="financial-health-improvement-title">Risk Alerts, Opportunities and Recommended Tools</h2>
          </div>
          <p></p>
        </div>
        
        <div className="financial-health-improvement-table-wrap">
          <table className="financial-health-improvement-table">
            <thead>
              <tr>
                <th scope="col">Health Area</th>
                <th scope="col">Rating Explanation</th>
                <th scope="col">Risk Alert</th>
                <th scope="col">Opportunity</th>
                <th scope="col">FILSCORE Tools</th>
                <th scope="col">Generic Products</th>
              </tr>
            </thead>
            <tbody>
              {recommendedProducts.map((product) => {
                const guidance = VITAL_GUIDANCE[product.indicatorId]
                const rating = indicatorRating(product.score)
                const tools = FINANCIAL_HEALTH_TOOL_RECOMMENDATIONS[product.indicatorId] ?? []
                return (
                  <tr key={product.indicatorLabel}>
                    <th scope="row" data-label="Health Area">{product.indicatorLabel}<strong>{product.score}/100 · {rating.label}</strong></th>
                    <td data-label="Rating Explanation">{rating.explanation}</td>
                    <td data-label="Risk Alert">{product.score < 80 ? guidance?.negative : 'No current alert; maintain healthy habits.'}</td>
                    <td data-label="Opportunity">{guidance?.recommendation ?? product.outcome}</td>
                    <td data-label="FILSCORE Tools">
                      <div className="financial-health-tool-recommendations">
                        {tools.map((tool) => {
                          const hasActivity = journeyStepCompletion[tool.statusKey]
                          const status = !hasActivity ? 'Not started' : product.score < 80 ? 'In progress' : 'Updated'
                          const selectedQuery = selectedApplicationNo
                            ? `?applicationNo=${encodeURIComponent(selectedApplicationNo)}`
                            : ''
                          return (
                            <div className="financial-health-tool-recommendation" key={tool.route}>
                              <strong>{tool.name}</strong>
                              <span>{tool.reason}</span>
                              <div>
                                <span className={`financial-health-tool-status is-${status.toLowerCase().replace(' ', '-')}`}>{status}</span>
                                <a href={`${tool.route}${selectedQuery}`}>Open tool</a>
                              </div>
                            </div>
                          )
                        })}
                      </div>
                    </td>
                    <td data-label="Generic Products"><strong>{product.marketExamples}</strong><span>{product.outcome}</span></td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>


      </section>
  <div className="financial-health-improvement-actions" aria-label="Recommended financial health actions">
          <div className="financial-health-improvement-action">
            <div>
              <strong>Improve Resource Optimization</strong>
              <span>Review loan balances, repayment performance, and options for extra payments or refinancing.</span>
            </div>
            <a href={`/loan-monitoring${selectedApplicationNo ? `?applicationNo=${encodeURIComponent(selectedApplicationNo)}` : ''}`}>
              Open Loan Monitoring
            </a>
          </div>
          <div className="financial-health-improvement-action">
            <div>
              <strong>Strengthen Budget and Expense Control</strong>
              <span>Compare planned and actual spending, address overruns, and improve monthly cash flow.</span>
            </div>
            <a href={`/budget-expense-tracker${selectedApplicationNo ? `?applicationNo=${encodeURIComponent(selectedApplicationNo)}` : ''}`}>
              Open Budget and Expense Tracker
            </a>
          </div>
          <div className="financial-health-improvement-action">
            <div>
              <strong>Improve Bill Payment Consistency</strong>
              <span>Track due dates and recurring obligations to reduce missed or late payments.</span>
            </div>
            <a href={`/bill-reminder${selectedApplicationNo ? `?applicationNo=${encodeURIComponent(selectedApplicationNo)}` : ''}`}>
              Open Bill Reminder
            </a>
          </div>
        </div>


      <section className="financial-health-summary-grid financial-health-primary-summary" aria-label="Financial Health highlights">
        <article className="financial-health-summary-tile financial-health-summary-tile-primary">
          <span>Credit, Cash flow, and Payment</span>
          <strong>{groupRings[0].displayValue}</strong>
          <strong >Foundation, Stability and Reliability </strong>
           </article>
        <article className="financial-health-summary-tile">
          <span>Control & resilience</span>
          <strong>{groupRings[1].displayValue}</strong>
          <small>Budget, wealth, and protection</small>
        </article>
        <article className="financial-health-summary-tile">
          <span>Future progress</span>
          <strong>{groupRings[2].displayValue}</strong>
          <small>Investment and goal health</small>
        </article>
        <article className="financial-health-summary-tile">
          <span>Strongest vital</span>
          <strong>{strongestIndicator.score}</strong>
          <small>{strongestIndicator.label}</small>
        </article>
      </section>

      <section className="psychometric-panel financial-health-position-panel" aria-labelledby="financial-position-rings-title">
        <div className="psychometric-panel-header">
          <div>
            <span className="psychometric-panel-kicker">Core positions</span>
            <h2 id="financial-position-rings-title">Financial Position Rings</h2>
            <p className="financial-health-panel-intro">
              A quick view of cash flow, credit health, and progress toward your net-worth goal.
            </p>
          </div>
          <span className="financial-health-target-chip">Target 80+</span>
        </div>
        <FinancialPositionComposite
          cashFlowScore={positionRings[0].score}
          creditHealthScore={positionRings[1].score}
          netWorthGrowthScore={positionRings[2].score}
        />
        <div className="financial-health-position-rings">
          {positionRings.map((ring) => (
            <article
              key={ring.id}
              className="financial-health-position-ring-card"
              style={indicatorStyle(ring.accent, ring.softAccent)}
            >
              <div
                className="financial-health-position-ring financial-health-position-ring-trigger"
                role="progressbar"
                tabIndex={0}
                aria-label={`${ring.label} Ring: ${ring.score} out of 100`}
                aria-describedby={activePositionRingId === ring.id ? `financial-position-${ring.id}-recommendation` : undefined}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={ring.score}
                onMouseEnter={() => setActivePositionRingId(ring.id)}
                onMouseLeave={() => setActivePositionRingId(null)}
                onFocus={() => setActivePositionRingId(ring.id)}
                onBlur={() => setActivePositionRingId(null)}
              >
                <svg viewBox="0 0 100 100" aria-hidden="true">
                  <circle className="financial-health-mini-track" cx="50" cy="50" r="42" pathLength="100" />
                  <circle
                    className="financial-health-mini-progress"
                    cx="50"
                    cy="50"
                    r="42"
                    pathLength="100"
                    strokeDasharray={`${ring.score} ${100 - ring.score}`}
                  />
                </svg>
                <strong>{ring.score}</strong>
                <span>/ 100</span>
              </div>
              {activePositionRingId === ring.id ? (
                <aside
                  id={`financial-position-${ring.id}-recommendation`}
                  className="financial-health-position-popover"
                  role="tooltip"
                >
                  <strong>{ring.label}: {ring.score}/100</strong>
                  <p>{ring.recommendation.summary}</p>
                  <b>To move toward 100/100:</b>
                  <ul>
                    {ring.recommendation.actions.map((action) => <li key={action}>{action}</li>)}
                  </ul>
                </aside>
              ) : null}
              <div className="financial-health-position-ring-copy">
                <h3>{ring.label}</h3>
                <p>{ring.description}</p>
                <strong>{ring.score >= 80 ? 'On track' : 'Needs attention'}</strong>
              </div>
            </article>
          ))}
        </div>
      </section>

      <section className="psychometric-panel financial-health-vitals-panel" aria-labelledby="health-vitals-title">
        <div className="psychometric-panel-header">
          <div>
            <span className="psychometric-panel-kicker">Health indicators</span>
            <h2 id="health-vitals-title">Your financial vital signs</h2>
            <p className="financial-health-panel-intro">
              Each ring is measured on a 0–100 scale. Scores at 80 or above are in the excellent zone.
            </p>
          </div>
          <span className="financial-health-target-chip">Target 80+</span>
        </div>

        <div className="financial-health-vitals-grid">
          {financialHealthIndicators.map((indicator) => {
            const guidance = VITAL_GUIDANCE[indicator.id]
            const profileExplanation = vitalProfileExplanations[indicator.id]
            const isPositive = indicator.score >= 80
            const popoverId = `financial-health-vital-${indicator.id}-guidance`

            return (
              <article
                key={indicator.id}
                className="financial-health-vital-card"
                style={indicatorStyle(indicator.accent, indicator.softAccent)}
              >
                <div
                  className="financial-health-mini-ring financial-health-vital-trigger"
                  role="progressbar"
                  tabIndex={0}
                  aria-label={`${indicator.label}: ${indicator.score} out of 100`}
                  aria-describedby={activeVitalId === indicator.id ? popoverId : undefined}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={indicator.score}
                  onMouseEnter={() => setActiveVitalId(indicator.id)}
                  onMouseLeave={() => setActiveVitalId(null)}
                  onFocus={() => setActiveVitalId(indicator.id)}
                  onBlur={() => setActiveVitalId(null)}
                >
                  <svg viewBox="0 0 52 52" aria-hidden="true">
                    <circle className="financial-health-mini-track" cx="26" cy="26" r="21" pathLength="100" />
                    <circle
                      className="financial-health-mini-progress"
                      cx="26"
                      cy="26"
                      r="21"
                      pathLength="100"
                      strokeDasharray={`${indicator.score} ${100 - indicator.score}`}
                    />
                  </svg>
                  <strong>{indicator.score}</strong>
                </div>

                {activeVitalId === indicator.id ? (
                  <div
                    id={popoverId}
                    className={`financial-health-vital-popover ${isPositive ? 'is-positive' : 'is-negative'}`}
                    role="tooltip"
                  >
                    <strong>{isPositive ? 'Positive' : 'Needs improvement'}: {indicator.score}/100</strong>
                    <p>{isPositive ? guidance.positive : guidance.negative}</p>
                    <span className="financial-health-vital-numbers">
                      <b>Why this score:</b> {profileExplanation.actual}
                    </span>
                    <span className="financial-health-vital-target">
                      <b>What is needed for 100/100:</b> {profileExplanation.target}
                    </span>
                    <span><b>Recommendation:</b> {guidance.recommendation}</span>
                  </div>
                ) : null}

                <div className="financial-health-vital-copy">
                  <h3>{indicator.label}</h3>
                  <span>{isPositive ? 'Excellent zone' : 'Build next'}</span>
                </div>
              </article>
            )
          })}
        </div>
      </section>

      {isAdmin ? (
      <section className="psychometric-panel financial-health-source-panel" aria-labelledby="financial-health-source-title">
        <div className="psychometric-panel-header">
          <div>
            <span className="psychometric-panel-kicker">Calculation transparency</span>
            <h2 id="financial-health-source-title">Computation Sources</h2>
            <p className="financial-health-panel-intro">
              Each displayed metric and indicator is traced to its saved workflow data and calculation rule.
              {summaryComputedAt
                ? ' The current values were published from the latest available saved inputs.'
                : ' Default model values remain displayed until Compute Latest Financial Health is selected.'}
            </p>
          </div>
        </div>

        <h3 className="financial-health-source-subtitle">Summary metrics</h3>
        <div className="financial-health-source-grid">
          {financialHealthMetricSources.map((metric) => (
            <article key={metric.label}>
              <strong>{metric.label}</strong>
              <span>{metric.source}</span>
              <code>{metric.formula}</code>
            </article>
          ))}
        </div>

        <section
          className="financial-health-product-recommendations"
          aria-labelledby="financial-health-recommended-products-title"
        >
          <div className="financial-health-product-recommendations-header">
            <div>
              <span>Profile priorities</span>
              <h3 id="financial-health-recommended-products-title">Recommended Products for this Profile</h3>
            </div>
            <small>Based on the three health indicators with the most room to reach the 80-point goal.</small>
          </div>
          <div className="financial-health-product-grid">
            {recommendedProducts.map((product) => (
              <article key={product.indicatorLabel}>
                <div>
                  <span>{product.indicatorLabel}</span>
                  <strong>{product.score}/100</strong>
                </div>
                <h4>{product.name}</h4>
                <p>{product.outcome}</p>
                <small>Goal: raise {product.indicatorLabel} to 80 or above.</small>
              </article>
            ))}
          </div>
        </section>

        <h3 className="financial-health-source-subtitle">Health indicators</h3>
        <div className="calculation-reference-table-wrap">
          <table className="calculation-reference-table financial-health-source-table">
            <thead>
              <tr>
                <th scope="col">Indicator</th>
                <th scope="col">Current</th>
                <th scope="col">Weight</th>
                <th scope="col">Source and basis</th>
                <th scope="col">Formula and scoring</th>
              </tr>
            </thead>
            <tbody>
              {financialHealthIndicatorSources.map((reference) => {
                const indicator = financialHealthIndicators.find((candidate) => candidate.id === reference.id)
                if (!indicator) return null

                return (
                  <tr key={reference.id}>
                    <th scope="row">{indicator.label}</th>
                    <td><strong>{indicator.score}</strong></td>
                    <td><strong>{indicator.weight}%</strong></td>
                    <td>
                      <strong>{reference.source}</strong>
                      <span>{reference.basis}</span>
                    </td>
                    <td>
                      <code>{reference.formula}</code>
                      <span>{reference.scoring}</span>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </section>
      ) : null}

      <section className="financial-health-detail-layout">
        <div className="financial-health-main-stack">
          <article className="psychometric-panel financial-health-trend-panel" aria-labelledby="financial-health-trend-title">
            <div className="psychometric-panel-header">
              <div>
                <span className="psychometric-panel-kicker">Up to 12 monthly snapshots</span>
                <h2 id="financial-health-trend-title">Monthly Financial Health Trend</h2>
                <p className="financial-health-panel-intro">
                  Published monthly history for overall health, credit health, and wealth building.
                </p>
              </div>
              <span className="financial-health-sample-chip">Saved snapshots</span>
            </div>

            <figure
              className="financial-health-trend-figure"
              role="img"
              aria-label="Monthly snapshot trend for Financial Health Score, Credit Health, and Wealth Building Score"
            >
              <div className="financial-health-trend-scroll">
                {financialHealthTrend.length === 0 ? (
                  <p className="status-message">Save a monthly snapshot to begin the trend.</p>
                ) : (
                <svg viewBox={`0 0 ${TREND_CHART_WIDTH} ${TREND_CHART_HEIGHT}`} aria-hidden="true">
                  {[0, 20, 40, 60, 80, 100].map((tick) => {
                    const y = trendChartY(tick)
                    return (
                      <g key={tick}>
                        <line
                          className={tick === 80 ? 'financial-health-trend-target' : 'financial-health-trend-grid-line'}
                          x1={TREND_CHART_LEFT}
                          x2={TREND_CHART_RIGHT}
                          y1={y}
                          y2={y}
                        />
                        <text className="financial-health-trend-axis-label" x="40" y={y + 4} textAnchor="end">{tick}</text>
                      </g>
                    )
                  })}

                  {FINANCIAL_HEALTH_TREND_SERIES.map((series) => (
                    <g key={series.id} data-trend-series={series.id}>
                      <path
                        className="financial-health-trend-line"
                        d={trendSeriesPath(series, financialHealthTrend)}
                        stroke={series.color}
                      />
                      {financialHealthTrend.map((point, index) => (
                        <g key={point.period}>
                          <circle
                            className="financial-health-trend-point"
                            data-trend-point={point.period}
                            cx={trendChartX(index, financialHealthTrend.length)}
                            cy={trendChartY(series.plotValue(point))}
                            r="5"
                            stroke={series.color}
                          />
                          <text
                            className="financial-health-trend-value"
                            x={trendChartX(index, financialHealthTrend.length)}
                            y={trendChartY(series.plotValue(point)) - 10}
                            textAnchor="middle"
                            fill={series.color}
                          >
                            {series.value(point)}
                          </text>
                        </g>
                      ))}
                    </g>
                  ))}

                  {financialHealthTrend.map((point, index) => (
                    <text
                      key={point.period}
                      className="financial-health-trend-period"
                      x={trendChartX(index, financialHealthTrend.length)}
                      y="270"
                      textAnchor="middle"
                    >
                      {point.period}
                    </text>
                  ))}
                </svg>
                )}
              </div>

              <figcaption className="financial-health-trend-legend">
                {FINANCIAL_HEALTH_TREND_SERIES.map((series) => (
                  <span key={series.id}>
                    <i style={{ background: series.color }} aria-hidden="true" />
                    {series.label}
                  </span>
                ))}
                <small>Financial Health uses the 1000-point score; lines share a normalized 0–100 plot.</small>
              </figcaption>
            </figure>
          </article>

          <article className="psychometric-panel financial-health-leaf-panel" aria-labelledby="lending-leaf-title">
          <div className="psychometric-panel-header">
            <div>
              <span className="psychometric-panel-kicker">Leaf graph</span>
              <h2 id="lending-leaf-title">Credit Health</h2>
              <p className="financial-health-panel-intro">
                The leaf darkens toward green as each score improves. Credit Score owns the left half.
                The right half is split across Behaviour or Psychometric, Social, and Non-Starter scores.
              </p>
            </div>
          </div>

          <div className="financial-health-leaf-layout">
            <figure className="financial-health-leaf-figure" role="img" aria-label={leafAriaLabel}>
              <svg className="financial-health-leaf-svg" viewBox="0 0 260 320" aria-hidden="true">
                <defs>
                  <clipPath id="financial-health-leaf-clip">
                    <path d="M130 16C80 20 44 64 36 126C28 185 52 248 108 294C117 302 126 308 130 312C134 308 143 302 152 294C208 248 232 185 224 126C216 64 180 20 130 16Z" />
                  </clipPath>
                  {leafSegments.map((segment) => (
                    <linearGradient key={segment.id} id={`financial-health-leaf-${segment.id}-gradient`} x1="0" y1="0" x2="1" y2="1">
                      <stop offset="0%" stopColor="#ffffff" stopOpacity="0.72" />
                      <stop offset="48%" stopColor={segment.fill} stopOpacity="0.88" />
                      <stop offset="100%" stopColor={segment.fill} />
                    </linearGradient>
                  ))}
                  <linearGradient id="financial-health-leaf-sheen" x1="0" y1="0" x2="1" y2="1">
                    <stop offset="0%" stopColor="rgba(255,255,255,0.55)" />
                    <stop offset="45%" stopColor="rgba(255,255,255,0.08)" />
                    <stop offset="100%" stopColor="rgba(15,23,42,0.08)" />
                  </linearGradient>
                </defs>

                <g clipPath="url(#financial-health-leaf-clip)">
                  <rect x="27" y="24" width="206" height="272" fill="#f8fafc" />
                  {leafSegments.map((segment) => (
                    <path
                      key={segment.id}
                      className="financial-health-leaf-score-region"
                      data-score-region={segment.id}
                      d={segment.path}
                      fill={`url(#financial-health-leaf-${segment.id}-gradient)`}
                    />
                  ))}
                  <rect x="27" y="24" width="206" height="272" fill="url(#financial-health-leaf-sheen)" />
                  <path className="financial-health-leaf-score-boundary" d="M130 24C118 78 143 139 128 200C117 244 138 276 130 296" />
                  <path className="financial-health-leaf-score-boundary" d="M134 116C174 135 205 104 233 118" />
                  <path className="financial-health-leaf-score-boundary" d="M128 200C171 221 204 190 233 205" />
                </g>

                <path className="financial-health-leaf-outline" d="M130 16C80 20 44 64 36 126C28 185 52 248 108 294C117 302 126 308 130 312C134 308 143 302 152 294C208 248 232 185 224 126C216 64 180 20 130 16Z" />
                <path className="financial-health-leaf-vein" d="M130 30V286" />
                <path className="financial-health-leaf-vein" d="M130 122C112 110 90 104 66 102" />
                <path className="financial-health-leaf-vein" d="M130 170C108 162 88 160 62 165" />
                <path className="financial-health-leaf-vein" d="M130 122C148 110 170 104 194 102" />
                <path className="financial-health-leaf-vein" d="M130 170C152 162 172 160 198 165" />
                <path className="financial-health-leaf-stem" d="M130 284C130 298 128 309 121 319" />
              </svg>
            </figure>

            <div className="financial-health-leaf-legend" role="list" aria-label="Leaf graph score legend">
              {leafSegments.map((segment) => (
                <article key={segment.id} className="financial-health-leaf-legend-item" role="listitem">
                  <span className="financial-health-leaf-swatch" style={{ background: segment.fill }} aria-hidden="true" />
                  <div>
                    <strong>{segment.label}</strong>
                    <span>
                      {segment.score === null
                        ? 'Pending score'
                        : `${segment.score}/100${segment.filscore === null ? '' : ` • FILScore ${segment.filscore}`}`}
                    </span>
                  </div>
                </article>
              ))}
            </div>
          </div>

          {!hasLendingLeafScores ? (
            <p className="financial-health-leaf-empty">
              Awaiting a saved loan application draft to paint the leaf with live lending scores.
            </p>
          ) : null}
          </article>

          <article className="psychometric-panel financial-health-chart-panel" aria-labelledby="health-profile-title">
            <div className="psychometric-panel-header">
              <div>
                <span className="psychometric-panel-kicker">Comparative graph</span>
                <h2 id="health-profile-title">Health profile and weighted contribution</h2>
                <p className="financial-health-panel-intro">
                  Bar length shows the indicator score. The marker shows the recommended 80-point target.
                </p>
              </div>
            </div>

            <div className="financial-health-chart-head" aria-hidden="true">
              <span>Indicator</span>
              <span>Score profile</span>
              <span>Score</span>
              <span>Weight</span>
              <span>Points</span>
            </div>

            <div className="financial-health-chart" role="list" aria-label="Indicator score comparison">
              {financialHealthIndicators.map((indicator) => (
                <div
                  key={indicator.id}
                  className="financial-health-chart-row"
                  role="listitem"
                  tabIndex={0}
                  aria-describedby={activeChartIndicatorId === indicator.id
                    ? `financial-health-chart-${indicator.id}-recommendation`
                    : undefined}
                  style={indicatorStyle(indicator.accent, indicator.softAccent)}
                  onMouseEnter={() => setActiveChartIndicatorId(indicator.id)}
                  onMouseLeave={() => setActiveChartIndicatorId(null)}
                  onFocus={() => setActiveChartIndicatorId(indicator.id)}
                  onBlur={() => setActiveChartIndicatorId(null)}
                >
                  <strong className="financial-health-chart-label">{indicator.label}</strong>
                  <div
                    className="financial-health-bar-track"
                    role="progressbar"
                    aria-label={`${indicator.label} score`}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={indicator.score}
                  >
                    <span className="financial-health-target-line" aria-hidden="true" />
                    <span className="financial-health-bar-fill" style={{ width: `${indicator.score}%` }} />
                  </div>
                  <strong className="financial-health-chart-value">{indicator.score}</strong>
                  <span className="financial-health-chart-weight">{indicator.weight}%</span>
                  <span className="financial-health-chart-points">
                    {calculateWeightedContribution(indicator).toFixed(2)}
                  </span>
                  {activeChartIndicatorId === indicator.id ? (
                    <div
                      id={`financial-health-chart-${indicator.id}-recommendation`}
                      className={`financial-health-chart-popover ${indicator.score >= 80 ? 'is-positive' : 'is-negative'}`}
                      role="tooltip"
                    >
                      <strong>{indicator.label}: {indicator.score}/100</strong>
                      <p>
                        {indicator.score >= 80
                          ? VITAL_GUIDANCE[indicator.id].positive
                          : VITAL_GUIDANCE[indicator.id].negative}
                      </p>
                      <span><b>Overall recommendation:</b> {VITAL_GUIDANCE[indicator.id].recommendation}</span>
                    </div>
                  ) : null}
                </div>
              ))}
            </div>

            <HealthActivityRings
              scores={Object.fromEntries(financialHealthIndicators.map((indicator) => [indicator.id, indicator.score]))}
            />
          </article>
        </div>

        <aside className="financial-health-side-stack">


          <CollapsibleSidebarPanel
            className="financial-health-band-panel"
            id="financial-health-interpretation-content"
            kicker="Interpretation"
            title="Health bands"
          >
            <ul className="financial-health-band-list">
              {healthBands.map((healthBand) => (
                <li
                  key={healthBand.label}
                  className={healthBand.label === band ? 'financial-health-band-current' : undefined}
                >
                  <i className={healthBand.className} aria-hidden="true" />
                  <span>{healthBand.label}</span>
                  <strong>{healthBand.range}</strong>
                </li>
              ))}
            </ul>
          </CollapsibleSidebarPanel>

          <div className={`financial-health-statement-action${!isScoreAccessLoading && !hasPaidScoreAccess ? ' is-locked' : ''}`}>
            <button
              type="button"
              className="loan-inline-button loan-inline-button-primary"
              onClick={() => setIsFinancialStatementOpen(true)}
              disabled={isScoreAccessLoading || !hasPaidScoreAccess}
              aria-describedby={!isScoreAccessLoading && !hasPaidScoreAccess ? 'financial-health-statement-access-note' : undefined}
            >
              Open Statement of Assets and Liabilities
            </button>
            <button
              type="button"
              className="financial-health-proposal-link"
              onClick={() => setIsFinancialHealthProposalOpen(true)}
              disabled={isScoreAccessLoading || !hasPaidScoreAccess}
              aria-describedby={!isScoreAccessLoading && !hasPaidScoreAccess ? 'financial-health-statement-access-note' : undefined}
            >
              Open Financial Health Analysis
            </button>
            {!isScoreAccessLoading && !hasPaidScoreAccess ? (
              <span id="financial-health-statement-access-note">Available for paid accounts only.</span>
            ) : null}
          </div>

          <CollapsibleSidebarPanel
            className="financial-health-focus-panel"
            id="financial-health-focus-content"
            kicker="Focus next"
            title={priorityIndicator.label}
          >
            <div className="financial-health-focus-score">
              <strong>{priorityIndicator.score}</strong>
              <span>/ 100</span>
            </div>
            <p>
              Build investment consistency first, then strengthen Protection Health at 76. These are
              the clearest opportunities to lift Future Progress and resilience.
            </p>
          </CollapsibleSidebarPanel>

          <CollapsibleSidebarPanel
            className="financial-health-graph-guide"
            id="financial-health-monitoring-content"
            kicker="Health Monitoring Style"
            title="Financial Health Ring system"
          >
            <ul>
              <li><strong>Activity rings</strong> for the overall glance.</li>
              <li><strong>Vital cards</strong> for the eight current readings.</li>
              <li><strong>Horizontal bars</strong> for accurate comparison and weights.</li>
              <li><strong>Trend lines</strong> once three or more reporting periods exist.</li>
            </ul>
          </CollapsibleSidebarPanel>

          <CollapsibleSidebarPanel
            className="financial-health-formula-panel"
            id="financial-health-formula-content"
            kicker="Health Score Formula"
            title="Transparent weighted index"
          >
            <p>
              Give more influence to recurring liquidity, payment behavior, and goal progress while
              keeping every financial vital represented.
            </p>
            <div className="financial-health-equation">
              <span>Σ (indicator score × weight)</span>
              <strong>{index.toFixed(1)} × 10 = {score}</strong>
              <small>Weights total 100%</small>
            </div>
            <p className="financial-health-method-note">
              Recommended as a transparent wellness index. Calibrate weights against real outcomes
              before using it for credit decisions. Algo is intended for guidance only.
            </p>
          </CollapsibleSidebarPanel>

          <CollapsibleSidebarPanel
            className="financial-health-formula-panel"
            id="financial-health-glance-content"
            kicker="In a Glance"
            title="Monthly Profile Scores"
          >
            <p>
              {monthlyProfileResult
                ? `Calculated and saved for ${formatReportingMonth(monthlyProfileResult.snapshot.snapshot_month.slice(0, 7))}.`
                : 'Save a monthly snapshot to calculate and display the monthly profile scores.'}
            </p>
            <div className="financial-health-equation">
              {monthlyProfileResult ? (
                <ul className="financial-health-score-summary" aria-label="Saved monthly profile scores">
                  <li><strong>Financial Health:</strong><span>{formatStoredScore(monthlyProfileResult.snapshot.financial_health_score, 1000)}</span></li>
                  <li><strong>Credit Health:</strong><span>{formatStoredScore(monthlyProfileResult.snapshot.credit_health_score)}</span></li>
                  <li><strong>Net Worth:</strong><span>{formatStoredScore(monthlyProfileResult.snapshot.net_worth_positioning_score)}</span></li>
                  <li><strong>Budget Tracking:</strong><span>{formatStoredScore(monthlyProfileResult.snapshot.budget_tracking_score)}</span></li>
                  <li><strong>Loan Monitoring:</strong><span>{formatStoredScore(monthlyProfileResult.snapshot.loan_monitoring_score)}</span></li>
                  <li><strong>Bill Reminder:</strong><span>{formatStoredScore(monthlyProfileResult.snapshot.bill_reminder_score)}</span></li>
                </ul>
              ) : (
                <span>No monthly profile result is available yet.</span>
              )}
              <small>Financial Health uses a 1000-point scale; component scores use a 100-point scale.</small>
            </div>
            <p className="financial-health-method-note">
              Recommended as a transparent wellness index. Calibrate weights against real outcomes
              before using it for credit decisions. Algo is intended for guidance only.
            </p>
          </CollapsibleSidebarPanel>



        </aside>
      </section>

    </div>
  )
}
