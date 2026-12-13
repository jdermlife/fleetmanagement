import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const { fetchAutosaveDraft } = vi.hoisted(() => ({
  fetchAutosaveDraft: vi.fn(),
}))
const { authorization } = vi.hoisted(() => ({
  authorization: { isAdmin: true },
}))
const historyApi = vi.hoisted(() => ({
  createProfileHistory: vi.fn(),
  listProfileHistory: vi.fn(),
}))
const { getMySubscription } = vi.hoisted(() => ({
  getMySubscription: vi.fn(),
}))

vi.mock('../src/autosave/draftApi', () => ({
  fetchAutosaveDraft,
}))
vi.mock('../src/hooks/useAuthorization', () => ({
  useAuthorization: () => authorization,
}))
vi.mock('../src/api', () => ({
  ...historyApi,
  getMySubscription,
  getErrorMessage: (error: unknown, fallback: string) => error instanceof Error ? error.message : fallback,
}))
vi.mock('../src/hooks/useSelectedAnalysisEntity', () => ({
  useSelectedAnalysisEntity: () => ({
    selectedApplicationNo: 'APP-001',
    entityKey: 'APP-001',
    isIdentityReady: true,
  }),
}))

import FinancialHealthSummaryPage from '../src/pages/scoring/FinancialHealthSummaryPage'

describe('FinancialHealthSummaryPage', () => {
  afterEach(() => {
    cleanup()
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })
  beforeEach(() => {
    authorization.isAdmin = true
    fetchAutosaveDraft.mockReset()
    fetchAutosaveDraft.mockResolvedValue(null)
    historyApi.createProfileHistory.mockReset()
    historyApi.listProfileHistory.mockReset()
    historyApi.listProfileHistory.mockResolvedValue({ items: [], total: 0 })
    getMySubscription.mockReset()
    getMySubscription.mockResolvedValue({ status: 'ACTIVE', subscription_type: 'PAID' })
    const values = new Map<string, string>()
    vi.stubGlobal('localStorage', {
      clear: () => values.clear(),
      getItem: (key: string) => values.get(key) ?? null,
      key: (index: number) => Array.from(values.keys())[index] ?? null,
      get length() { return values.size },
      removeItem: (key: string) => values.delete(key),
      setItem: (key: string, value: string) => values.set(key, value),
    })
  })

  it('starts the Financial Health Journey with Create Profile before Credit Health', () => {
    render(<FinancialHealthSummaryPage />)

    const checklist = screen.getByRole('list', { name: 'Financial Health journey checklist' })
    const journeyItems = within(checklist).getAllByRole('listitem')

    expect(within(checklist).getByText('Financial Health', { selector: '.financial-health-journey-hub span' })).toBeTruthy()
    expect(within(journeyItems[0]).getByRole('heading', { name: '1.Personalize' })).toBeTruthy()
    expect(within(journeyItems[0]).getByRole('button', { name: 'Create / Update Profile' })).toBeTruthy()
    expect(within(journeyItems[1]).getByRole('heading', { name: '2. Loan & Wealth Ready?' })).toBeTruthy()
    expect(within(journeyItems[1]).getByRole('button', { name: 'Launch Credit Health' })).toBeTruthy()
  })

  it('automatically closes the Financial Health Journey after two seconds', () => {
    vi.useFakeTimers()
    render(
      <MemoryRouter>
        <FinancialHealthSummaryPage />
      </MemoryRouter>,
    )

    const dialogName = 'Welcome to Your Financial Health Journey!'
    expect(screen.getByRole('dialog', { name: dialogName })).toBeTruthy()

    act(() => vi.advanceTimersByTime(1999))
    expect(screen.getByRole('dialog', { name: dialogName })).toBeTruthy()

    act(() => vi.advanceTimersByTime(1))
    expect(screen.queryByRole('dialog', { name: dialogName })).toBeNull()
  })

  it('summarizes all eight Financial Health score sources at a glance', () => {
    render(<FinancialHealthSummaryPage />)

    const summary = screen.getByRole('heading', { name: 'Summary Score' }).closest('article')
    expect(summary).toBeTruthy()

    const sources = within(summary as HTMLElement).getByRole('list', { name: 'Financial Health score sources' })
    expect(within(sources).getAllByRole('listitem')).toHaveLength(8)
    expect(within(sources).getByText('Credit:')).toBeTruthy()
    expect(within(sources).getByText('lending credit score')).toBeTruthy()
    expect(within(sources).getByText('Cash flow:')).toBeTruthy()
    expect(within(sources).getByText('cash-flow strength')).toBeTruthy()
    expect(within(sources).getByText('Wealth:')).toBeTruthy()
    expect(within(sources).getByText('normalized net-worth score')).toBeTruthy()
    expect(within(sources).getByText('Budget:')).toBeTruthy()
    expect(within(sources).getByText('budget-health score')).toBeTruthy()
    expect(within(sources).getByText('Payment:')).toBeTruthy()
    expect(within(sources).getByText('leverage-control score')).toBeTruthy()
    expect(within(sources).getByText('Protection:')).toBeTruthy()
    expect(within(sources).getByText('protection-coverage score')).toBeTruthy()
    expect(within(sources).getByText('Investment:')).toBeTruthy()
    expect(within(sources).getByText('average of investment, retirement, and financial-independence readiness')).toBeTruthy()
    expect(within(sources).getByText('Goal:')).toBeTruthy()
    expect(within(sources).getByText('goal-momentum score')).toBeTruthy()
    expect(within(summary as HTMLElement).getByText('Weights total 100%')).toBeTruthy()
  })

  it('opens the Build Profile financial statement with live cover scores for non-admin users', async () => {
    authorization.isAdmin = false
    fetchAutosaveDraft.mockImplementation((scope: string) => Promise.resolve(
      scope === 'loan-application'
        ? {
            payload: {
              formData: {
                borrower: { govId: 'ID-123' },
                employment: { monthlyIncome: 100000, debtObligations: 5000 },
                loan: { amount: 120000, interestRate: 0, termMonths: 12 },
                documents: [{ status: 'Parsed' }, { status: 'Pending' }],
              },
            },
          }
        : null,
    ))
    window.localStorage.setItem('fms:build-profile', JSON.stringify({
      profileId: 'PROFILE-USER-1',
      selectedApplicationNo: 'APP-001',
      values: {
        wealthCurrency: 'PHP',
        financialGoal: 'Emergency Fund',
        targetAmount: '60000',
        targetMonths: '6',
        'asset-cash-on-hand': '10000',
        'liability-home-mortgage': '80000',
        'income-salary': '50000',
        'expense-housing': '15000',
        'goal-emergency-fund': '10000',
        'insurance-life': '500000',
      },
      documents: [],
      suitabilityAnswers: { riskCapacity: '4', investmentDiscipline: '4' },
      coBorrowers: [],
      guarantors: [],
      additionalCollaterals: [],
    }))

    render(
      <MemoryRouter>
        <FinancialHealthSummaryPage />
      </MemoryRouter>,
    )

    await waitFor(() => {
      expect(document.querySelector('.financial-health-ring-score strong')?.textContent).toBe('820')
    })

    const openButton = screen.getByRole('button', { name: 'Open Statement of Assets and Liabilities' }) as HTMLButtonElement
    await waitFor(() => expect(openButton.disabled).toBe(false))
    const interpretation = screen.getByText('Interpretation', { selector: '.psychometric-panel-kicker' }).closest('article')
    const focusNext = screen.getByText('Focus next', { selector: '.psychometric-panel-kicker' }).closest('article')
    expect(interpretation).toBeTruthy()
    expect(focusNext).toBeTruthy()
    expect(interpretation!.compareDocumentPosition(openButton) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(openButton.compareDocumentPosition(focusNext!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()

    fireEvent.click(openButton)
    const statement = screen.getByRole('dialog', { name: 'Statement of Assets and Liabilities' })
    expect(within(statement).getAllByText('Profile ID: PROFILE-USER-1')).toHaveLength(4)
    expect(statement.querySelectorAll('.admin-statement-sheet')).toHaveLength(4)
    expect(statement.querySelector('.admin-cover-ring-score strong')?.textContent).toBe('820')
    expect(statement.querySelector('.admin-cover-health-band strong')?.textContent).toBe('Very Good')
    expect(statement.querySelector('.admin-cover-credit')?.textContent).toContain('732')
    const wealthBehaviour = [...statement.querySelectorAll('.wealth-balance-radar-indicator')]
      .find((indicator) => indicator.textContent?.includes('Wealth Behaviour'))
    expect(wealthBehaviour?.querySelector('strong')?.textContent).toBe('100')
    expect(within(statement).getAllByText('₱10,000').length).toBeGreaterThan(0)
    expect(within(statement).getByRole('heading', { name: 'Current Net Worth' })).toBeTruthy()
    expect(within(statement).getAllByText('Home Mortgage').length).toBeGreaterThan(0)
    expect(within(statement).getAllByText('₱80,000').length).toBeGreaterThan(0)
    expect(within(statement).getByRole('heading', { name: 'Actual / Current Personal Income and Expenses with Goals and Protection' })).toBeTruthy()
    expect(within(statement).getByText('Life Insurance')).toBeTruthy()
    expect(within(statement).getAllByText('₱500,000').length).toBeGreaterThan(0)

    fireEvent.click(within(statement).getByRole('button', { name: 'Close financial statement' }))
    expect(screen.queryByRole('dialog', { name: 'Statement of Assets and Liabilities' })).toBeNull()
  })

  it('dims and disables the financial statement for non-paid accounts', async () => {
    authorization.isAdmin = false
    getMySubscription.mockResolvedValue({ status: 'ACTIVE', subscription_type: 'FREE' })

    render(
      <MemoryRouter>
        <FinancialHealthSummaryPage />
      </MemoryRouter>,
    )

    const openButton = await screen.findByRole('button', { name: 'Open Statement of Assets and Liabilities' }) as HTMLButtonElement
    await waitFor(() => expect(openButton.disabled).toBe(true))
    expect(screen.getByText('Available for paid accounts only.')).toBeTruthy()
    expect(openButton.closest('.financial-health-statement-action')?.classList.contains('is-locked')).toBe(true)

    fireEvent.click(openButton)
    expect(screen.queryByRole('dialog', { name: 'Statement of Assets and Liabilities' })).toBeNull()
  })

  it('reveals journey guidance when outer and central circles are hovered or focused', () => {
    render(<FinancialHealthSummaryPage />)

    const checklist = screen.getByRole('list', { name: 'Financial Health journey checklist' })
    const journeyItems = within(checklist).getAllByRole('listitem')
    fireEvent.mouseEnter(journeyItems[0])
    expect(screen.getByRole('tooltip').textContent).toContain('Complete the 12-step workflow form')
    fireEvent.mouseLeave(journeyItems[0])
    expect(screen.queryByRole('tooltip')).toBeNull()

    const financialHealthCircle = within(checklist).getByText('Financial Health', {
      selector: '.financial-health-journey-hub span',
    }).parentElement
    expect(financialHealthCircle).toBeTruthy()
    fireEvent.focus(financialHealthCircle as HTMLElement)
    expect(screen.getByRole('tooltip').textContent).toContain('overall assessment of financial stability and resilience')
    expect(screen.getByRole('tooltip').textContent).toContain('risks and opportunities that lie ahead')
    fireEvent.blur(financialHealthCircle as HTMLElement)
    expect(screen.queryByRole('tooltip')).toBeNull()
  })

  it('places the minimized journey opener between the model note and compute button', () => {
    window.localStorage.setItem('fms:journey:minimized', '1')
    render(<FinancialHealthSummaryPage />)

    const computeBar = screen.getByRole('region', { name: 'Financial Health computation controls' })
    const modelNote = within(computeBar).getByText(/Default Financial Health displayed/)
    const journeyButton = within(computeBar).getByRole('button', { name: 'Financial Journey Guide' })
    const computeButton = within(computeBar).getByRole('button', { name: 'Refresh Financial Health' })

    expect(modelNote.compareDocumentPosition(journeyButton) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(computeButton.compareDocumentPosition(journeyButton) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('reloads all financial sources before publishing a refreshed score', async () => {
    render(<FinancialHealthSummaryPage />)

    const refresh = screen.getByRole('button', { name: 'Refresh Financial Health' })
    await waitFor(() => expect((refresh as HTMLButtonElement).disabled).toBe(false))
    expect(fetchAutosaveDraft).toHaveBeenCalledTimes(6)

    fireEvent.click(refresh)

    expect(screen.getByRole('button', { name: 'Refresh Financial Health' }).textContent).toBe('Refreshing...')
    await waitFor(() => expect(fetchAutosaveDraft).toHaveBeenCalledTimes(12))
    expect(await screen.findByText(/Computed/)).toBeTruthy()
  })

  it('shows APP identity and full Step 8 financial amounts', async () => {
    window.localStorage.setItem('fms:build-profile', JSON.stringify({
      profileId: 'PRO-USER',
      values: {
        fullName: 'Jane Doe',
        'asset-cash-on-hand': '1500000',
        'liability-personal-loan': '250000',
        'income-salary': '120000',
        'expense-housing': '20000',
        'insurance-life': '500000',
        'insurance-health': '250000',
        'wealthActual.asset-cash-on-hand': '9999999',
      },
      documents: [],
      suitabilityAnswers: {},
      coBorrowers: [],
      guarantors: [],
      additionalCollaterals: [],
    }))

    render(<FinancialHealthSummaryPage />)

    const profileLine = screen.getByRole('region', { name: 'Selected financial health profile' })
    expect(within(profileLine).getByText('Record ID')).toBeTruthy()
    expect(within(profileLine).getByText('Jane Doe')).toBeTruthy()
    expect(await within(profileLine).findByText('1,250,000')).toBeTruthy()
    expect(within(profileLine).getByText('100,000')).toBeTruthy()
    expect(within(profileLine).getByText('750,000')).toBeTruthy()
  })

  it('shows saved-data recommendations for each Financial Position ring', async () => {
    fetchAutosaveDraft.mockImplementation((scope: string) => Promise.resolve(
      scope === 'net-worth-positioning'
        ? {
            payload: {
              amounts: {
                'asset-savings-account': 500000,
                'liability-personal-loan': 100000,
                'income-salary': 100000,
                'expense-housing': 60000,
              },
              selectedFinancialGoal: 'Grow net worth',
              targetAmount: 1000000,
              targetMonths: 12,
            },
          }
        : scope === 'loan-application'
          ? {
              payload: {
                formData: {
                  borrower: { govId: 'ID-123' },
                  employment: { monthlyIncome: 100000, debtObligations: 5000 },
                  loan: { amount: 120000, interestRate: 0, termMonths: 12 },
                  documents: [{ status: 'Parsed' }, { status: 'Pending' }],
                },
              },
            }
          : null,
    ))

    render(<FinancialHealthSummaryPage />)

    const rings = await screen.findByRole('region', { name: 'Financial Position Rings' })
    const cashFlowRing = within(rings).getByRole('progressbar', { name: /Cash Flow Position Ring/ })
    fireEvent.mouseEnter(cashFlowRing)
    expect(screen.getByRole('tooltip').textContent).toContain('saved monthly surplus is ₱40,000')
    expect(screen.getByRole('tooltip').textContent).toContain('40.0% of income')
    fireEvent.mouseLeave(cashFlowRing)

    const creditRing = within(rings).getByRole('progressbar', { name: /Credit Health Ring/ })
    fireEvent.focus(creditRing)
    expect(screen.getByRole('tooltip').textContent).toContain('₱100,000 in monthly income')
    expect(screen.getByRole('tooltip').textContent).toContain('₱15,000 in monthly debt commitments')
    expect(screen.getByRole('tooltip').textContent).toContain('Complete verification for 1 outstanding document')
    fireEvent.blur(creditRing)

    const netWorthRing = within(rings).getByRole('progressbar', { name: /Net Worth Growth Ring/ })
    fireEvent.mouseEnter(netWorthRing)
    const recommendation = screen.getByRole('tooltip')
    expect(recommendation.textContent).toContain('saved net worth is ₱400,000')
    expect(recommendation.textContent).toContain('projected goal-date net worth of ₱880,000')
    expect(recommendation.textContent).not.toMatch(/formula|threshold|weight|scoring rule/i)
  })

  it('places profile product recommendations between summary metrics and health indicators', () => {
    render(<FinancialHealthSummaryPage />)

    const computationSources = screen.getByRole('region', { name: 'Computation Sources' })
    const recommendedProducts = within(computationSources).getByRole('region', {
      name: 'Recommended Products for this Profile',
    })
    expect(within(recommendedProducts).getByText('Investment Readiness Plan')).toBeTruthy()
    expect(within(recommendedProducts).getByText('Protection Gap Review')).toBeTruthy()
    expect(within(recommendedProducts).getByText('Wealth Builder')).toBeTruthy()
    expect(within(recommendedProducts).getByText('71/100')).toBeTruthy()

    const summaryMetrics = within(computationSources).getByText('Summary metrics')
    const healthIndicators = within(computationSources).getByText('Health indicators')
    expect(summaryMetrics.compareDocumentPosition(recommendedProducts) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(recommendedProducts.compareDocumentPosition(healthIndicators) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('shows the score, band, indicators, and transparent formula', () => {
    render(<FinancialHealthSummaryPage />)

    expect(screen.getByRole('heading', { name: 'Financial Health' })).toBeTruthy()
    expect(screen.getByText('842', { selector: '.financial-health-ring-score strong' })).toBeTruthy()
    expect(screen.getAllByText('Excellent').length).toBeGreaterThan(0)
    expect(screen.getByText('84.2 × 10 = 842')).toBeTruthy()
    expect(screen.getAllByRole('heading', { name: 'Credit Health' })).toHaveLength(3)
    expect(screen.getByText('Awaiting a saved loan application draft to paint the leaf with live lending scores.')).toBeTruthy()
    const trendGraph = screen.getByRole('img', {
      name: 'Monthly snapshot trend for Financial Health Score, Credit Health, and Wealth Building Score',
    })
    const trendPanel = screen.getByRole('heading', { name: 'Monthly Financial Health Trend' }).closest('article')
    expect(trendPanel).toBeTruthy()
    expect(within(trendPanel as HTMLElement).getByText('Saved snapshots')).toBeTruthy()
    expect(trendGraph.querySelectorAll('[data-trend-series]')).toHaveLength(0)
    expect(within(trendGraph).getByText('Save a monthly snapshot to begin the trend.')).toBeTruthy()
    expect(within(trendGraph).getByText('Financial Health Score')).toBeTruthy()
    expect(within(trendGraph).getByText('Credit Health')).toBeTruthy()
    expect(within(trendGraph).getByText('Wealth Building Score')).toBeTruthy()
    const leafGraph = screen.getByRole('img', { name: 'Leaf graph awaiting saved lending scores' })
    expect(leafGraph.querySelectorAll('path[data-score-region]')).toHaveLength(4)
    expect(leafGraph.querySelectorAll('.financial-health-leaf-score-boundary')).toHaveLength(3)
    expect(leafGraph.querySelectorAll('linearGradient[id^="financial-health-leaf-"]')).toHaveLength(5)

    expect(screen.getByRole('progressbar', { name: 'Credit Health: 91 out of 100' })).toBeTruthy()
    expect(screen.getByRole('progressbar', { name: 'Goal Health: 82 out of 100' })).toBeTruthy()
    const creditVital = screen.getByRole('progressbar', { name: 'Credit Health: 91 out of 100' })
    fireEvent.mouseEnter(creditVital)
    expect(screen.getByRole('tooltip').textContent).toContain('Positive: 91/100')
    expect(screen.getByRole('tooltip').textContent).toContain('Your credit capacity and lending profile are strong.')
    expect(screen.getByRole('tooltip').textContent).toContain('Pay obligations on time, reduce debt balances')
    fireEvent.mouseLeave(creditVital)
    expect(screen.queryByRole('tooltip')).toBeNull()

    const protectionVital = screen.getByRole('progressbar', { name: 'Protection Health: 76 out of 100' })
    fireEvent.focus(protectionVital)
    expect(screen.getByRole('tooltip').textContent).toContain('Needs improvement: 76/100')
    expect(screen.getByRole('tooltip').textContent).toContain('Important insurance coverage gaps')
    expect(screen.getByRole('tooltip').textContent).toContain('Review life, health, disability, property')
    fireEvent.blur(protectionVital)
    const positionRings = screen.getByRole('region', { name: 'Financial Position Rings' })
    expect(within(positionRings).getByRole('progressbar', { name: 'Cash Flow Position Ring: 88 out of 100' })).toBeTruthy()
    expect(within(positionRings).getByRole('progressbar', { name: 'Credit Health Ring: 91 out of 100' })).toBeTruthy()
    expect(within(positionRings).getByRole('progressbar', { name: 'Net Worth Growth Ring: 82 out of 100' })).toBeTruthy()
    expect(within(positionRings).getByText('Progress toward your saved net-worth goal')).toBeTruthy()
    const computationSources = screen.getByRole('region', { name: 'Computation Sources' })
    expect(within(computationSources).getByText('Overall Financial Health')).toBeTruthy()
    expect(within(computationSources).getByText('Budget & Expense Tracker draft')).toBeTruthy()
    expect(within(computationSources).getByText('Index = sum(indicator score x weight) / 100; score = round(index x 10)')).toBeTruthy()
    expect(within(computationSources).getAllByRole('row')).toHaveLength(9)
    const comparisonChart = screen.getByRole('list', { name: 'Indicator score comparison' })
    const investmentRow = within(comparisonChart).getByText('Investment Health').closest('[role="listitem"]')
    expect(investmentRow).toBeTruthy()
    fireEvent.mouseEnter(investmentRow as HTMLElement)
    expect(screen.getByRole('tooltip').textContent).toContain('Investment Health: 71/100')
    expect(screen.getByRole('tooltip').textContent).toContain('Overall recommendation:')
    expect(screen.getByRole('tooltip').textContent).toContain('Automate a sustainable monthly contribution')
    fireEvent.mouseLeave(investmentRow as HTMLElement)
    expect(screen.queryByRole('tooltip')).toBeNull()
    expect(screen.getByText('91.0', { selector: '.financial-health-summary-tile strong' })).toBeTruthy()
    expect(screen.getByText('80.5', { selector: '.financial-health-summary-tile strong' })).toBeTruthy()
    expect(screen.getByText('77.3', { selector: '.financial-health-summary-tile strong' })).toBeTruthy()
    expect(screen.queryByRole('heading', { name: 'Financial Health Summary Engine' })).toBeNull()
    expect(screen.queryByText('(91 x 15 + 88 x 14 + 94 x 14) / 43 = 91.0')).toBeNull()
    expect(screen.queryByText('Key Indicators')).toBeNull()
    expect(screen.queryByRole('heading', { name: 'Stability and Capability' })).toBeNull()
    expect(screen.queryByText('Wealth Foundation Engine')).toBeNull()
    expect(screen.queryByRole('heading', { name: 'Wealth Foundation Score' })).toBeNull()
    expect(screen.getAllByRole('progressbar')).toHaveLength(19)

    const insights = screen.getByRole('region', { name: 'Financial Health change, financial outcome, benchmarking, momentum, resilience, risks, and opportunities' })
    expect(within(insights).getByText('1. Financial Health Change')).toBeTruthy()
    expect(within(insights).getAllByText('Pending').length).toBeGreaterThanOrEqual(2)
    expect(within(insights).getByText('Save at least two monthly snapshots to compare financial health.')).toBeTruthy()
    expect(within(insights).getByText('2. Financial Outcome')).toBeTruthy()
    expect(within(insights).queryByText(/PSA Household Income Classification/)).toBeNull()
    expect(within(insights).getByText('World Inequality Database Result: Bottom 60%', { selector: 'strong' })).toBeTruthy()
    expect(within(insights).getByText('Your household income is currently in the Bottom 50% in the Philippines.')).toBeTruthy()
    expect(within(insights).getByText('Add your monthly budget activity to see your financial momentum.')).toBeTruthy()
    expect(within(insights).getByText('Add your emergency fund and monthly expenses to check your resilience.')).toBeTruthy()
    expect(within(insights).getByText(/Wealth Health, Protection Health, Investment Health are below the 80-point target/)).toBeTruthy()
    expect(within(insights).getByText(/Focus on rebuilding Investment Health, Protection Health/)).toBeTruthy()
    expect(within(insights).getByText('4. Financial Momentum')).toBeTruthy()
    expect(within(insights).getByText('5. Financial Resilience')).toBeTruthy()
    expect(within(insights).getByText('6. Risk Alerts')).toBeTruthy()
    expect(within(insights).getByText('7. Opportunities')).toBeTruthy()

    const comparisonControls = screen.getByRole('region', { name: 'Financial Health comparison periods' })
    expect(within(comparisonControls).getByText('Months being compared')).toBeTruthy()
    expect(within(comparisonControls).getByText('None - please save snapshot')).toBeTruthy()

    const improvementTable = screen.getByRole('region', { name: 'Risk Alerts, Opportunities and Typical Market Products' })
    expect(insights.compareDocumentPosition(improvementTable) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(within(improvementTable).getByText('Investment Health')).toBeTruthy()
    expect(within(improvementTable).getByText('71/100 · Watch')).toBeTruthy()
    expect(within(improvementTable).getByText('Low-cost diversified fund or regulated retirement plan')).toBeTruthy()
    expect(within(improvementTable).getByText(/examples only/)).toBeTruthy()
  })

  it('derives Philippine household benchmarks from Build Profile actuals', async () => {
    window.localStorage.setItem('fms:build-profile', JSON.stringify({
      profileId: 'PRO-BENCHMARK',
      values: {
        citizenship: 'Filipino',
        wealthCurrency: 'PHP',
        dependents: '3',
        'wealthActual.income-salary': '120000',
        'wealthActual.asset-savings-account': '1500000',
        'wealthActual.liability-personal-loan': '250000',
      },
      documents: [],
      suitabilityAnswers: {},
      coBorrowers: [],
      guarantors: [],
      additionalCollaterals: [],
      dependents: [],
    }))

    render(<FinancialHealthSummaryPage />)

    const insights = await screen.findByRole('region', { name: 'Financial Health change, financial outcome, benchmarking, momentum, resilience, risks, and opportunities' })
  expect(within(insights).queryByText(/PSA Household Income Classification/)).toBeNull()
  expect(await within(insights).findByText('World Inequality Database Result: Top 20%', { selector: 'strong' })).toBeTruthy()
    expect(within(insights).getByText('Your household income is currently in the Top 10% in the Philippines.')).toBeTruthy()
    expect(within(insights).getByText(/Monthly household income ₱120,000/)).toBeTruthy()
    expect(within(insights).getByText(/Dependents 3/)).toBeTruthy()
    expect(within(insights).getByText(/Net worth ₱1,250,000/)).toBeTruthy()
  })

  it('reports investments outside the Step 11 risk appetite', async () => {
    window.localStorage.setItem('fms:build-profile', JSON.stringify({
      profileId: 'PRO-CONSERVATIVE',
      values: {},
      documents: [],
      suitabilityAnswers: Object.fromEntries(Array.from({ length: 8 }, (_, index) => [`suitability-q${index + 1}`, '2'])),
      coBorrowers: [],
      guarantors: [],
      additionalCollaterals: [],
      financialInvestments: [
        { investmentType: 'Bond', issuerAsset: 'Treasury Bond', riskRating: 'Low' },
        { investmentType: 'Equity (Stock)', issuerAsset: 'Growth Equity Fund', riskRating: 'High' },
      ],
    }))

    render(<FinancialHealthSummaryPage />)

    const riskAlerts = (await screen.findByText('6. Risk Alerts')).closest('article')!
    expect(within(riskAlerts).getByText(/Growth Equity Fund is outside your Conservative risk appetite/)).toBeTruthy()
    expect(within(riskAlerts).queryByText(/Treasury Bond is outside/)).toBeNull()
  })

  it('confirms recorded investments are within the Step 11 risk appetite', async () => {
    window.localStorage.setItem('fms:build-profile', JSON.stringify({
      profileId: 'PRO-AGGRESSIVE',
      values: {},
      documents: [],
      suitabilityAnswers: Object.fromEntries(Array.from({ length: 8 }, (_, index) => [`suitability-q${index + 1}`, '4'])),
      coBorrowers: [],
      guarantors: [],
      additionalCollaterals: [],
      financialInvestments: [
        { investmentType: 'Alternative', issuerAsset: 'Private Markets Fund', riskRating: 'High' },
      ],
    }))

    render(<FinancialHealthSummaryPage />)

    const riskAlerts = (await screen.findByText('6. Risk Alerts')).closest('article')!
    expect(within(riskAlerts).getByText('All recorded investments are within your Aggressive risk appetite based on the Step 11 Suitability Assessment.')).toBeTruthy()
  })

  it('hides Calculation Transparency from non-admin users', () => {
    authorization.isAdmin = false

    render(<FinancialHealthSummaryPage />)

    expect(screen.queryByRole('region', { name: 'Computation Sources' })).toBeNull()
    expect(screen.getByRole('heading', { name: 'Financial Health' })).toBeTruthy()
  })

  it('publishes saved workflow figures only after the compute button is clicked', async () => {
    const netWorthDraft = {
      payload: {
        amounts: {
          'asset-cash-on-hand': 250000,
          'asset-savings-account': 350000,
          'asset-stocks': 250000,
          'asset-retirement-fund': 450000,
          'liability-home-mortgage': 0,
          'income-salary': 120000,
          'income-passive': 30000,
          'expense-housing': 18000,
          'expense-groceries': 9000,
          'expense-investments': 7000,
          'insurance-life': 1,
          'insurance-health': 1,
          'insurance-hmo': 1,
          'insurance-critical-illness': 1,
          'insurance-accident': 1,
          'insurance-disability': 1,
          'insurance-property': 1,
          'insurance-vehicle': 1,
          'insurance-business': 1,
        },
        selectedFinancialGoal: 'Grow an Investment Portfolio',
        targetAmount: 1000000,
        targetMonths: 12,
      },
    }
    const budgetDraft = {
      payload: {
        periodStart: '2026-01-01',
        periodEnd: '2026-12-31',
        incomeDraft: { salary: '100000' },
        expenseDraft: { housing: '30000', food: '15000', savings: '30000' },
        expenseAllocationDraft: {
          housing: '30',
          'food-dining': '15',
          transport: '10',
          insurance: '5',
          'savings-core': '30',
          entertainment: '10',
        },
        savedSetup: [
          { id: 'income-salary', setupAmount: 100000, type: 'income' },
          { id: 'expense-housing', setupAmount: 30000, type: 'expense' },
          { id: 'expense-food', setupAmount: 15000, type: 'expense' },
          { id: 'expense-savings', setupAmount: 30000, type: 'expense' },
        ],
        actualEntries: {
          'income-salary': '100000',
          'expense-housing': '30000',
          'expense-food': '15000',
          'expense-savings': '30000',
        },
        cashFlowHistory: Array.from({ length: 12 }, () => ({
          income: 100000,
          expenses: 75000,
          budgetVariancePercent: 2,
          budgetCompleted: true,
        })),
      },
    }
    const loanMonitoringDraft = {
      payload: {
        publishedScore: {
          score: 88,
          grade: 'B+',
          interpretation: 'Very Good',
          components: {
            paymentPerformance: 28,
            balanceManagement: 12,
            debtServiceCapacity: 17,
            loanUtilization: 8,
            collateralQuality: 10,
            portfolioHealth: 9,
            aiAdjustment: 4,
          },
        },
      },
    }
    fetchAutosaveDraft.mockImplementation((scope: string) => Promise.resolve(
      scope === 'budget-expense-tracker'
        ? budgetDraft
        : scope === 'loan-monitoring'
          ? loanMonitoringDraft
          : netWorthDraft,
    ))

    render(<FinancialHealthSummaryPage />)

    expect(await screen.findByText('Please refresh to compute the latest financial health.')).toBeTruthy()
    expect(screen.getByText('842', { selector: '.financial-health-ring-score strong' })).toBeTruthy()
    expect(screen.getByText('91.0', { selector: '.financial-health-summary-tile strong' })).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Refresh Financial Health' }))

    expect(await screen.findByText('962', { selector: '.financial-health-ring-score strong' })).toBeTruthy()
    expect(screen.getByText('96.9', { selector: '.financial-health-summary-tile strong' })).toBeTruthy()
    expect(screen.getByText('98.2', { selector: '.financial-health-summary-tile strong' })).toBeTruthy()
    expect(screen.getByText('92.7', { selector: '.financial-health-summary-tile strong' })).toBeTruthy()
    expect(screen.getByRole('progressbar', { name: 'Cash Flow Position Ring: 100 out of 100' })).toBeTruthy()
    expect(screen.getByRole('progressbar', { name: 'Net Worth Growth Ring: 100 out of 100' })).toBeTruthy()
    expect(screen.queryByRole('heading', { name: 'Financial Health Summary Engine' })).toBeNull()
    expect(screen.queryByText('Wealth Foundation Engine')).toBeNull()

    const insights = screen.getByRole('region', { name: 'Financial Health change, financial outcome, benchmarking, momentum, resilience, risks, and opportunities' })
    expect(within(insights).getByText('Save at least two monthly snapshots to compare financial health.')).toBeTruthy()
    expect(within(insights).getByText('Improving')).toBeTruthy()
    expect(within(insights).getByText('Improving for the last 12 months. Keep it up.')).toBeTruthy()
    expect(within(insights).getByText('17.6 months')).toBeTruthy()
    expect(within(insights).getByText('Your emergency fund can cover 17.6 months of expenses. You are in a resilient position.')).toBeTruthy()
  })

  it('compares persisted monthly snapshots and plots their actual values', async () => {
    const snapshot = (id: number, reportingMonth: string, score: number, credit: number, wealth: number, netWorth: number) => ({
      id,
      application_no: 'APP-001',
      category: 'financial_health_score',
      observed_at: `${reportingMonth}-28T23:59:59Z`,
      created_at: `${reportingMonth}-28T23:59:59Z`,
      payload: {
        schemaVersion: 1,
        modelVersion: 'financial-health-v1',
        reportingMonth,
        score,
        index: score / 10,
        indicators: [
          { id: 'credit', label: 'Credit Health', score: credit, weight: 15 },
          { id: 'wealth', label: 'Wealth Health', score: wealth, weight: 13 },
        ],
        amounts: {
          netWorth,
          netIncome: reportingMonth === '2026-09' ? 110000 : 100000,
          monthlyCashFlow: reportingMonth === '2026-09' ? 35000 : 25000,
          totalAssets: netWorth + 200000,
          totalLiabilities: 200000,
        },
      },
    })
    historyApi.listProfileHistory.mockResolvedValue({
      items: [
        snapshot(2, '2026-09', 880, 90, 84, 1300000),
        snapshot(1, '2026-08', 840, 82, 78, 1200000),
      ],
      total: 2,
    })

    render(<FinancialHealthSummaryPage />)

    const comparisonControls = await screen.findByRole('region', { name: 'Financial Health comparison periods' })
    expect(within(comparisonControls).getByText('Compare Monthly Snapshots')).toBeTruthy()
    expect(within(comparisonControls).getByText('Select Months')).toBeTruthy()
    expect((within(comparisonControls).getByRole('combobox', { name: 'Current Month' }) as HTMLSelectElement).value).toBe('2026-09')
    expect((within(comparisonControls).getByRole('combobox', { name: 'Comparison Month' }) as HTMLSelectElement).value).toBe('2026-08')
    expect(within(comparisonControls).getByText('Months being compared')).toBeTruthy()
    expect(within(comparisonControls).getByText('September 2026 vs August 2026')).toBeTruthy()

    const insights = await screen.findByRole('region', {
      name: 'Financial Health change, financial outcome, benchmarking, momentum, resilience, risks, and opportunities',
    })
    expect(within(insights).getByText('+40')).toBeTruthy()
    expect(within(insights).getByText('September 2026 vs August 2026')).toBeTruthy()
    expect(within(insights).getByText('+₱100,000')).toBeTruthy()
    expect(within(insights).getByText(/Net income \+₱10,000 · Monthly cash flow \+₱10,000/)).toBeTruthy()

    const trend = screen.getByRole('img', {
      name: 'Monthly snapshot trend for Financial Health Score, Credit Health, and Wealth Building Score',
    })
    await waitFor(() => expect(trend.querySelectorAll('[data-trend-series]')).toHaveLength(3))
    expect(trend.querySelectorAll('[data-trend-point]')).toHaveLength(6)
    expect(within(trend).getByText('Aug 26')).toBeTruthy()
    expect(within(trend).getByText('Sep 26')).toBeTruthy()
  })

  it('saves the computed result as a typed monthly snapshot', async () => {
    historyApi.createProfileHistory.mockImplementation(async (_applicationNo, request) => ({
      id: 10,
      application_no: 'APP-001',
      category: request.category,
      observed_at: request.observed_at,
      payload: request.payload,
      created_at: '2026-08-31T12:00:00Z',
    }))
    render(<FinancialHealthSummaryPage />)

    const refresh = screen.getByRole('button', { name: 'Refresh Financial Health' })
    await waitFor(() => expect((refresh as HTMLButtonElement).disabled).toBe(false))
    fireEvent.click(refresh)
    await waitFor(() => expect((refresh as HTMLButtonElement).disabled).toBe(false))
    fireEvent.change(screen.getByLabelText('Snapshot as of'), { target: { value: '2026-08' } })
    const save = screen.getByRole('button', { name: 'Save Snapshot' })
    expect((save as HTMLButtonElement).disabled).toBe(false)
    fireEvent.click(save)

    await waitFor(() => expect(historyApi.createProfileHistory).toHaveBeenCalledTimes(1))
    expect(historyApi.createProfileHistory).toHaveBeenCalledWith(
      'APP-001',
      expect.objectContaining({
        category: 'financial_health_score',
        observed_at: '2026-08-31T23:59:59.999Z',
        payload: expect.objectContaining({
          schemaVersion: 1,
          modelVersion: 'financial-health-v1',
          reportingMonth: '2026-08',
          score: 842,
        }),
      }),
    )
    const notice = await screen.findByRole('status')
    expect(within(notice).getByText('Snapshot saved')).toBeTruthy()
    expect(within(notice).getByText('Snapshot saved as of August 2026.')).toBeTruthy()
  })
})
