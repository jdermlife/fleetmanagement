import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { NumericFormat } from 'react-number-format';
import { useNavigate } from 'react-router-dom';

import { useAutosaveDraft } from '../../autosave';
import { fetchAutosaveDraft, saveAutosaveDraftRemote } from '../../autosave/draftApi';
import { saveLoanApplicationBudget } from '../../api/loan';
import FinancialJourneyGuideLauncher from '../../components/financial-health/FinancialJourneyGuideLauncher';
import FinancialHealthJourneyMenu from '../../components/financial-health/FinancialHealthJourneyMenu';
import SelectedProfileIdCard from '../../components/profile/SelectedProfileIdCard';
import WorkflowVoiceGuidedEntry from '../../components/profile/WorkflowVoiceGuidedEntry';
import { useLoanApplicationsMetrics } from '../../hooks/useLoanApplicationsMetrics';
import { useSelectedAnalysisEntity } from '../../hooks/useSelectedAnalysisEntity';
import {
  getReachedBudgetAlertThresholds,
  notifyFinancialThreshold,
} from '../../native/financialThresholdNotifications';
import {
  isReceiptScannerAvailable,
  scanReceipt,
} from '../../native/receiptScanner';
import { usePublishBudgetUtilizationHero } from '../../services/inAGlanceHeroMirrors';
import { postToStep8Account } from './budgetJournal';
import {
  cacheReplicatedBuildProfile,
  readReplicatedBuildProfile,
  type ReplicatedBuildProfile,
} from './buildProfileReplication';
import { buildBudgetExpenseTrackerSnapshot } from './liveTrackerMetrics';
import { NET_WORTH_STATEMENT_ENTRIES } from './NetWorthPositioningPage';
import {
  buildCashBasisCalendar,
  calculateCashBasisTotals,
  normalizeMonth,
  type CashBasisDayEntry,
} from './cashBasisCalendar';

type WorkflowStep = 1 | 2 | 3 | 4;
type IncomeKey = 'salary' | 'business' | 'investment' | 'pension';

const DEFAULT_WORKFLOW_STEP: WorkflowStep = 4;
const HOUSE_AMORTIZATION_KEY = 'expense-house-amortization';
const LOAN_AMORTIZATION_KEY = 'expense-loan-amortization';

interface WorkflowLineItem {
  id: string;
  label: string;
  setupAmount: number;
  type: 'income' | 'expense';
}

interface JournalEntry {
  id: string;
  accountId?: string;
  debitAccountId: string;
  creditAccountId: string;
  debitAmount: string;
  creditAmount: string;
}

interface ReceiptExpenseEntry {
  id: string;
  merchant: string;
  purchaseDate: string;
  amount: number;
  categoryId: string;
  scannedAt: string;
}

interface ReceiptExpenseReview {
  merchant: string;
  purchaseDate: string;
  amount: string;
  categoryId: string;
  pageCount: number;
}

interface BudgetExpenseTrackerDraft {
  step: WorkflowStep;
  periodStart: string;
  periodEnd: string;
  incomeDraft: Record<IncomeKey, string>;
  expenseDraft: Record<string, string>;
  expenseAllocationDraft: Record<string, string>;
  savedSetup: WorkflowLineItem[];
  actualEntries: Record<string, string>;
  receiptExpenses?: ReceiptExpenseEntry[];
  journalEntries: JournalEntry[];
  varianceNotes: Record<string, string>;
  actionsToBeTaken: string;
  cashBasisMonth?: string;
  cashBasisEntries?: Record<string, CashBasisDayEntry>;
}

const DEFAULT_BUDGET_EXPENSE_TRACKER_DRAFT: BudgetExpenseTrackerDraft = {
  step: DEFAULT_WORKFLOW_STEP,
  periodStart: '',
  periodEnd: '',
  incomeDraft: {
    salary: '',
    business: '',
    investment: '',
    pension: '',
  },
  expenseDraft: {},
  expenseAllocationDraft: {},
  savedSetup: [],
  actualEntries: {},
  receiptExpenses: [],
  journalEntries: [],
  varianceNotes: {},
  actionsToBeTaken: '',
  cashBasisMonth: normalizeMonth(undefined),
  cashBasisEntries: {},
};

function formatCurrency(amount: number) {
  return new Intl.NumberFormat(undefined, {
    style: 'currency',
    currency: 'PHP',
    maximumFractionDigits: 0,
  }).format(amount);
}

function formatSignedCurrency(amount: number) {
  const absoluteAmount = formatCurrency(Math.abs(amount));
  if (amount > 0) {
    return `+${absoluteAmount}`;
  }
  if (amount < 0) {
    return `-${absoluteAmount}`;
  }
  return absoluteAmount;
}

function toInputAmount(value: number) {
  if (!Number.isFinite(value) || value <= 0) {
    return '';
  }
  return Math.round(value).toString();
}

function toSafeNumber(rawValue: string) {
  const parsed = Number(rawValue);
  if (!Number.isFinite(parsed) || parsed < 0) {
    return 0;
  }
  return parsed;
}

function isBlank(rawValue: string | undefined) {
  return (rawValue ?? '').trim() === '';
}

function formatPercentInput(value: number) {
  if (!Number.isFinite(value) || value <= 0) {
    return '';
  }

  return value.toFixed(2).replace(/\.00$/, '');
}

function buildVarianceExplanation(itemType: 'income' | 'expense', variance: number) {
  if (variance === 0) {
    return 'On target versus setup';
  }

  if (itemType === 'income') {
    return variance > 0
      ? 'Higher realized income than setup'
      : 'Lower realized income than setup';
  }

  return variance > 0
    ? 'Spending is above setup and needs attention'
    : 'Spending is below setup and can improve savings';
}

export default function BudgetExpenseTrackerPage() {
  const navigate = useNavigate();
  const { selectedApplicationNo, entityKey, isIdentityReady } = useSelectedAnalysisEntity();
  const { applications, error, lastUpdated, loading, reload } = useLoanApplicationsMetrics({
    applicationNo: selectedApplicationNo,
  });
  const snapshot = useMemo(
    () => buildBudgetExpenseTrackerSnapshot(applications),
    [applications],
  );
  const expenseSetupItems = useMemo(() => {
    const buildProfile = readReplicatedBuildProfile(selectedApplicationNo || undefined);
    const entries = NET_WORTH_STATEMENT_ENTRIES.filter(
      (entry) => entry.section === 'monthly-expenses' && !entry.autoGenerated,
    );
    const amounts = entries.map((entry) => toSafeNumber(buildProfile?.values[entry.id] ?? ''));
    const total = amounts.reduce((sum, amount) => sum + amount, 0);
    const fallbackShare = entries.length > 0 ? 100 / entries.length : 0;

    return entries.map((entry, index) => ({
      id: entry.id,
      label: entry.label,
      amount: amounts[index],
      share: total > 0 ? (amounts[index] / total) * 100 : fallbackShare,
      note: `Build Profile Step 8 ${entry.category}`,
    }));
  }, [selectedApplicationNo]);
  const defaultExpenseDraft = useMemo(() => Object.fromEntries(
    expenseSetupItems.map((item) => [item.id, item.amount.toFixed(2)]),
  ), [expenseSetupItems]);
  const defaultExpenseAllocationDraft = useMemo(() => {
    let allocated = 0;
    return expenseSetupItems.reduce<Record<string, string>>((defaults, item, index) => {
      const allocation = index === expenseSetupItems.length - 1
        ? Math.max(0, 100 - allocated)
        : Number(item.share.toFixed(2));
      allocated += allocation;
      defaults[item.id] = formatPercentInput(allocation);
      return defaults;
    }, {});
  }, [expenseSetupItems]);
  const [step, setStep] = useState<WorkflowStep>(DEFAULT_WORKFLOW_STEP);
  const [periodStart, setPeriodStart] = useState('');
  const [periodEnd, setPeriodEnd] = useState('');
  const [incomeDraft, setIncomeDraft] = useState<Record<IncomeKey, string>>({
    salary: '',
    business: '',
    investment: '',
    pension: '',
  });
  const [expenseDraft, setExpenseDraft] = useState<Record<string, string>>({});
  const [expenseAllocationDraft, setExpenseAllocationDraft] = useState<Record<string, string>>({});
  const [savedSetup, setSavedSetup] = useState<WorkflowLineItem[]>([]);
  const [actualEntries, setActualEntries] = useState<Record<string, string>>({});
  const [receiptExpenses, setReceiptExpenses] = useState<ReceiptExpenseEntry[]>([]);
  const [receiptReview, setReceiptReview] = useState<ReceiptExpenseReview | null>(null);
  const [receiptStatus, setReceiptStatus] = useState('');
  const [isScanningReceipt, setIsScanningReceipt] = useState(false);
  const [journalEntries, setJournalEntries] = useState<JournalEntry[]>([]);
  const [debitAccountId, setDebitAccountId] = useState('');
  const [creditAccountId, setCreditAccountId] = useState('');
  const [debitEntryDraft, setDebitEntryDraft] = useState('');
  const [creditEntryDraft, setCreditEntryDraft] = useState('');
  const [isPostingJournalEntry, setIsPostingJournalEntry] = useState(false);
  const [varianceNotes, setVarianceNotes] = useState<Record<string, string>>({});
  const [actionsToBeTaken, setActionsToBeTaken] = useState('');
  const [cashBasisMonth, setCashBasisMonth] = useState(() => normalizeMonth(undefined));
  const [cashBasisEntries, setCashBasisEntries] = useState<Record<string, CashBasisDayEntry>>({});
  const [setupStatusMessage, setSetupStatusMessage] = useState('');
  const [isAiRecommendationsOpen, setIsAiRecommendationsOpen] = useState(false);
  const [isStepThreeSaving, setIsStepThreeSaving] = useState(false);
  const sourceSnapshotAppliedRef = useRef(false);

  const autosaveValue = useMemo<BudgetExpenseTrackerDraft>(() => ({
    step,
    periodStart,
    periodEnd,
    incomeDraft,
    expenseDraft,
    expenseAllocationDraft,
    savedSetup,
    actualEntries,
    receiptExpenses,
    journalEntries,
    varianceNotes,
    actionsToBeTaken,
    cashBasisMonth,
    cashBasisEntries,
  }), [
    actualEntries,
    actionsToBeTaken,
    cashBasisEntries,
    cashBasisMonth,
    expenseAllocationDraft,
    expenseDraft,
    incomeDraft,
    journalEntries,
    periodEnd,
    periodStart,
    receiptExpenses,
    savedSetup,
    step,
    varianceNotes,
  ]);

  const handleAutosaveHydrate = useCallback((draft: BudgetExpenseTrackerDraft) => {
    const hydratedExpenseDraft = { ...draft.expenseDraft };
    const hydratedAllocationDraft = { ...(draft.expenseAllocationDraft ?? {}) };
    expenseSetupItems.forEach((item) => {
      if (isBlank(hydratedExpenseDraft[item.id])) {
        hydratedExpenseDraft[item.id] = defaultExpenseDraft[item.id];
      }
      if (isBlank(hydratedAllocationDraft[item.id])) {
        hydratedAllocationDraft[item.id] = defaultExpenseAllocationDraft[item.id];
      }
    });

    setStep(DEFAULT_WORKFLOW_STEP);
    setPeriodStart(draft.periodStart);
    setPeriodEnd(draft.periodEnd);
    setIncomeDraft(draft.incomeDraft);
    setExpenseDraft(hydratedExpenseDraft);
    setExpenseAllocationDraft(hydratedAllocationDraft);
    setSavedSetup(draft.savedSetup);
    setActualEntries(draft.actualEntries);
    setReceiptExpenses(draft.receiptExpenses ?? []);
    setJournalEntries((draft.journalEntries ?? []).map((entry) => ({
      ...entry,
      debitAccountId: entry.debitAccountId || entry.accountId || '',
      creditAccountId: entry.creditAccountId || entry.accountId || '',
    })));
    setVarianceNotes(draft.varianceNotes);
    setActionsToBeTaken(draft.actionsToBeTaken ?? '');
    setCashBasisMonth(normalizeMonth(draft.cashBasisMonth ?? draft.periodStart?.slice(0, 7)));
    setCashBasisEntries(draft.cashBasisEntries ?? {});
  }, [defaultExpenseAllocationDraft, defaultExpenseDraft, expenseSetupItems]);

  const { isHydrated } = useAutosaveDraft({
    scope: 'budget-expense-tracker',
    entityKey: entityKey || 'identity-pending',
    value: autosaveValue,
    defaults: DEFAULT_BUDGET_EXPENSE_TRACKER_DRAFT,
    onHydrate: handleAutosaveHydrate,
    enabled: isIdentityReady,
  });

  const incomeSourceReminder = useMemo(() => {
    const buildProfile = readReplicatedBuildProfile(selectedApplicationNo || undefined);
    const amount = (key: string) => toSafeNumber(buildProfile?.values[key] ?? '');
    const step8TotalIncome = NET_WORTH_STATEMENT_ENTRIES
      .filter((entry) => entry.section === 'monthly-income' && !entry.autoGenerated)
      .reduce((total, entry) => total + amount(entry.id), 0);

    return {
      borrowerIncome: amount('monthlyIncome') + amount('otherIncome'),
      spouseIncome: amount('spouseGrossMonthlyIncome') + amount('spouseOtherIncomeSources'),
      step8TotalIncome,
      borrowerDebt: amount('debtObligations'),
      spouseDebt: amount('spouseMonthlyExpenses'),
    };
  }, [selectedApplicationNo]);

  useEffect(() => {
    if (!isAiRecommendationsOpen) {
      return;
    }

    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setIsAiRecommendationsOpen(false);
      }
    };

    window.addEventListener('keydown', closeOnEscape);
    return () => window.removeEventListener('keydown', closeOnEscape);
  }, [isAiRecommendationsOpen]);

  useEffect(() => {
    if (!isHydrated || loading || sourceSnapshotAppliedRef.current) {
      return;
    }

    sourceSnapshotAppliedRef.current = true;
    const hasRestoredWorkflow = step !== 1
      || periodStart !== ''
      || periodEnd !== ''
      || Object.values(incomeDraft).some((value) => value !== '')
      || Object.values(expenseDraft).some((value) => value !== '')
      || Object.values(expenseAllocationDraft).some((value) => value !== '')
      || savedSetup.length > 0
      || Object.values(actualEntries).some((value) => value !== '')
      || journalEntries.length > 0
      || Object.values(varianceNotes).some((value) => value !== '')
      || actionsToBeTaken !== '';

    if (hasRestoredWorkflow) {
      return;
    }

    const findIncomeValue = (keywords: string[]) => {
      const matched = snapshot.incomeItems.find((item) => {
        const text = `${item.id} ${item.label}`.toLowerCase();
        return keywords.some((keyword) => text.includes(keyword));
      });
      return matched?.amount ?? 0;
    };

    const buildProfile = readReplicatedBuildProfile(selectedApplicationNo || undefined);
    const step8IncomeEntries = NET_WORTH_STATEMENT_ENTRIES.filter(
      (entry) => entry.section === 'monthly-income' && !entry.autoGenerated,
    );
    const hasStep8Income = Boolean(buildProfile && step8IncomeEntries.some(
      (entry) => !isBlank(buildProfile.values[entry.id]),
    ));
    const step8Income = (entryId: string) => toSafeNumber(buildProfile?.values[entryId] ?? '');
    const salaryIncome = step8Income('income-salary');
    const businessIncome = step8Income('income-business');
    const dividendIncome = step8Income('income-dividend');
    const hasPrimaryMonthlyIncome = Boolean(buildProfile && (
      !isBlank(buildProfile.values.monthlyIncome)
      || !isBlank(buildProfile.values.spouseGrossMonthlyIncome)
    ));
    const householdPrimaryMonthlyIncome = toSafeNumber(buildProfile?.values.monthlyIncome ?? '')
      + toSafeNumber(buildProfile?.values.spouseGrossMonthlyIncome ?? '');
    const totalStep8Income = step8IncomeEntries.reduce(
      (total, entry) => total + step8Income(entry.id),
      0,
    );
    setIncomeDraft({
      salary: toInputAmount(hasPrimaryMonthlyIncome
        ? householdPrimaryMonthlyIncome
        : hasStep8Income
          ? salaryIncome
          : findIncomeValue(['salary', 'gross monthly', 'employment'])),
      business: toInputAmount(hasStep8Income ? businessIncome : findIncomeValue(['business'])),
      investment: toInputAmount(hasStep8Income ? dividendIncome : findIncomeValue(['investment'])),
      pension: toInputAmount(hasStep8Income
        ? Math.max(0, totalStep8Income - salaryIncome - businessIncome - dividendIncome)
        : findIncomeValue(['all other', 'other income'])),
    });

    setExpenseDraft(defaultExpenseDraft);
    setExpenseAllocationDraft(defaultExpenseAllocationDraft);
  }, [
    actualEntries,
    expenseAllocationDraft,
    expenseDraft,
    incomeDraft,
    isHydrated,
    journalEntries,
    loading,
    periodEnd,
    periodStart,
    savedSetup,
    selectedApplicationNo,
    expenseSetupItems,
    snapshot.incomeItems,
    step,
    actionsToBeTaken,
    defaultExpenseAllocationDraft,
    defaultExpenseDraft,
    varianceNotes,
  ]);

  const workflowSteps: Array<{ id: WorkflowStep; label: string; description: string }> = [
    {
      id: 1,
      label: 'Choose Period Covered',
      description: 'Select covered dates for this workflow.',
    },
    {
      id: 2,
      label: 'Set Up Baseline',
      description: 'Enter setup values before saving.',
    },
    {
      id: 3,
      label: 'Actual vs Setup Variance',
      description: 'Enter actual values and review variance.',
    },
    {
      id: 4,
      label: 'Cash Basis Expense Monitoring',
      description: 'Track daily cash income and expenses by month.',
    },
  ];

  const currentStepLabel = workflowSteps.find((item) => item.id === step)?.label ?? 'Budget Workflow';
  const completionPercent = Math.round((step / workflowSteps.length) * 100);

  const stepCompletionById = useMemo<Record<WorkflowStep, number>>(() => {
    const clamp = (value: number) => Math.max(0, Math.min(100, Math.round(value)));

    const periodFieldsCompleted = [periodStart, periodEnd].filter((value) => !isBlank(value)).length;
    const step1Percent = clamp((periodFieldsCompleted / 2) * 100);

    const incomeProvided = Object.values(incomeDraft).some((value) => !isBlank(value));
    const hasCategoryExpense = expenseSetupItems.some((item) => !isBlank(expenseDraft[item.id]));
    const hasFixedAmortizationExpense = !isBlank(expenseDraft[HOUSE_AMORTIZATION_KEY]) || !isBlank(expenseDraft[LOAN_AMORTIZATION_KEY]);
    const expenseProvided = hasCategoryExpense || hasFixedAmortizationExpense;
    const allocationProvided = expenseSetupItems.some((item) => !isBlank(expenseAllocationDraft[item.id]));
    const allocationTotal = expenseSetupItems.reduce((total, item) => {
      return total + toSafeNumber(expenseAllocationDraft[item.id] ?? '');
    }, 0);
    const allocationBalanced = allocationProvided && Math.abs(100 - allocationTotal) < 0.01;
    const setupSaved = savedSetup.length > 0;
    const step2Checks = [incomeProvided, expenseProvided, allocationProvided, allocationBalanced, setupSaved].filter(Boolean).length;
    const step2Percent = setupSaved ? 100 : clamp((step2Checks / 5) * 100);

    const setupCount = savedSetup.length;
    const actualCompleted = setupCount > 0
      ? savedSetup.filter((line) => !isBlank(actualEntries[line.id])).length / setupCount
      : 0;
    const notesCompleted = setupCount > 0
      ? savedSetup.filter((line) => !isBlank(varianceNotes[line.id])).length / setupCount
      : 0;
    const hasActions = !isBlank(actionsToBeTaken);
    const step3Percent = setupCount === 0
      ? 0
      : clamp(((actualCompleted * 0.7) + (notesCompleted * 0.2) + (hasActions ? 0.1 : 0)) * 100);
    const cashBasisDays = buildCashBasisCalendar(cashBasisMonth);
    const daysWithEntries = cashBasisDays.filter((day) => {
      const entry = cashBasisEntries[day.dateKey];
      return !isBlank(entry?.income) || !isBlank(entry?.expenses);
    }).length;
    const step4Percent = clamp((daysWithEntries / cashBasisDays.length) * 100);

    return {
      1: step1Percent,
      2: step2Percent,
      3: step3Percent,
      4: step4Percent,
    };
  }, [
    actionsToBeTaken,
    actualEntries,
    cashBasisEntries,
    cashBasisMonth,
    expenseAllocationDraft,
    expenseDraft,
    incomeDraft,
    periodEnd,
    periodStart,
    savedSetup,
    expenseSetupItems,
    varianceNotes,
  ]);

  const cashBasisDays = useMemo(() => buildCashBasisCalendar(cashBasisMonth), [cashBasisMonth]);
  const cashBasisTotals = useMemo(
    () => calculateCashBasisTotals(cashBasisDays, cashBasisEntries),
    [cashBasisDays, cashBasisEntries],
  );

  const updateCashBasisEntry = (dateKey: string, field: keyof CashBasisDayEntry, value: string) => {
    setCashBasisEntries((previous) => ({
      ...previous,
      [dateKey]: {
        income: previous[dateKey]?.income ?? '',
        expenses: previous[dateKey]?.expenses ?? '',
        [field]: value,
      },
    }));
  };

  const budgetSetupTotals = useMemo(() => {
    const incomeTotal = toSafeNumber(incomeDraft.salary)
      + toSafeNumber(incomeDraft.business)
      + toSafeNumber(incomeDraft.investment)
      + toSafeNumber(incomeDraft.pension);

    const expenseTotal = expenseSetupItems.reduce((total, item) => {
      return total + toSafeNumber(expenseDraft[item.id] ?? '');
    }, 0)
      + toSafeNumber(expenseDraft[HOUSE_AMORTIZATION_KEY] ?? '')
      + toSafeNumber(expenseDraft[LOAN_AMORTIZATION_KEY] ?? '');

    return {
      incomeTotal,
      expenseTotal,
      net: incomeTotal - expenseTotal,
    };
  }, [incomeDraft, expenseDraft, expenseSetupItems]);

  const budgetAiSummary = useMemo(() => {
    const net = budgetSetupTotals.net;
    const fixedObligationsTotal = toSafeNumber(expenseDraft[HOUSE_AMORTIZATION_KEY] ?? '')
      + toSafeNumber(expenseDraft[LOAN_AMORTIZATION_KEY] ?? '');
    const fixedObligationsCopy = fixedObligationsTotal > 0
      ? ` Fixed obligations (House + Loan Amortization): ${formatCurrency(fixedObligationsTotal)}.`
      : ' Fixed obligations (House + Loan Amortization) are not set yet.';

    if (net > 0) {
      return {
        status: 'surplus' as const,
        headline: 'Income exceeds expenses',
        recommendation: `AI recommendation: Move ${formatCurrency(net)} to savings while prioritizing fixed obligations coverage.${fixedObligationsCopy}`,
        detail: `The current setup produces a positive monthly surplus, so the excess should be retained as savings after fixed obligations are protected.${fixedObligationsCopy}`,
      };
    }

    if (net < 0) {
      return {
        status: 'deficit' as const,
        headline: 'Expenses exceed income',
        recommendation: `AI recommendation: Reduce savings by ${formatCurrency(Math.abs(net))} or cut expenses to restore balance, starting with non-fixed categories.${fixedObligationsCopy}`,
        detail: `The current setup is running at a deficit, so savings would need to absorb the shortfall unless expenses are reduced or income increases. Protect fixed obligations first.${fixedObligationsCopy}`,
      };
    }

    return {
      status: 'balanced' as const,
      headline: 'Income matches expenses',
      recommendation: `AI recommendation: No additional savings movement is required based on the current setup.${fixedObligationsCopy}`,
      detail: `The budget is exactly balanced, so there is no surplus to save and no deficit to fund from savings.${fixedObligationsCopy}`,
    };
  }, [budgetSetupTotals.net, expenseDraft]);

  const allocationSummary = useMemo(() => {
    const totalAllocation = expenseSetupItems.reduce((total, item) => {
      return total + toSafeNumber(expenseAllocationDraft[item.id] ?? '');
    }, 0);

    const varianceToTarget = Number((100 - totalAllocation).toFixed(2));

    return {
      totalAllocation: Number(totalAllocation.toFixed(2)),
      varianceToTarget,
      isBalanced: Math.abs(varianceToTarget) < 0.01,
    };
  }, [expenseAllocationDraft, expenseSetupItems]);

  const handleNormalizeExpenseAllocation = () => {
    const currentTotal = expenseSetupItems.reduce((total, item) => {
      return total + toSafeNumber(expenseAllocationDraft[item.id] ?? '');
    }, 0);

    if (currentTotal <= 0) {
      setSetupStatusMessage('Enter expense allocation percentages first before normalizing to 100%.');
      return;
    }

    let runningTotal = 0;
    const normalizedDraft = expenseSetupItems.reduce<Record<string, string>>((accumulator, item, index) => {
      if (index === expenseSetupItems.length - 1) {
        accumulator[item.id] = formatPercentInput(Math.max(0, 100 - runningTotal));
        return accumulator;
      }

      const nextValue = Number(((toSafeNumber(expenseAllocationDraft[item.id] ?? '') / currentTotal) * 100).toFixed(2));
      runningTotal += nextValue;
      accumulator[item.id] = formatPercentInput(nextValue);
      return accumulator;
    }, {});

    setExpenseAllocationDraft(normalizedDraft);
    setSetupStatusMessage('Expense allocation percentages were normalized to 100%.');
  };

  const handleApplyExpenseAllocation = () => {
    if (!allocationSummary.isBalanced) {
      setSetupStatusMessage(
        `Expense allocation must total 100%. Current variance is ${allocationSummary.varianceToTarget.toFixed(2)}%.`,
      );
      return;
    }

    const currentExpenseBudget = expenseSetupItems.reduce((total, item) => {
      return total + toSafeNumber(expenseDraft[item.id] ?? '');
    }, 0);
    const baselineExpenseBudget = currentExpenseBudget > 0
      ? currentExpenseBudget
      : expenseSetupItems.reduce((total, item) => total + item.amount, 0);

    if (baselineExpenseBudget <= 0) {
      setSetupStatusMessage('Provide setup expense amounts first so revised allocation percentages can be applied.');
      return;
    }

    let allocatedTotal = 0;
    const nextExpenseDraft = expenseSetupItems.reduce<Record<string, string>>((accumulator, item, index) => {
      if (index === expenseSetupItems.length - 1) {
        accumulator[item.id] = (baselineExpenseBudget - allocatedTotal).toFixed(2);
        return accumulator;
      }

      const nextAmount = Number(((baselineExpenseBudget * toSafeNumber(expenseAllocationDraft[item.id] ?? '')) / 100).toFixed(2));
      allocatedTotal += nextAmount;
      accumulator[item.id] = nextAmount.toFixed(2);
      return accumulator;
    }, {});

    setExpenseDraft((previous) => ({
      ...previous,
      ...nextExpenseDraft,
    }));
    setSetupStatusMessage('Expense setup amounts were recalculated using the revised allocation percentages.');
  };

  const handleSaveSetup = async () => {
    if (!periodStart || !periodEnd) {
      setSetupStatusMessage('Please complete the period covered before saving the budget setup.');
      setStep(1);
      return;
    }

    if (!allocationSummary.isBalanced) {
      setSetupStatusMessage(
        `Expense allocation must stay at 100% before saving Step 2. Current variance is ${allocationSummary.varianceToTarget.toFixed(2)}%.`,
      );
      return;
    }

    const setupLines: WorkflowLineItem[] = [
      {
        id: 'income-salary',
        label: 'Income from Salary',
        setupAmount: toSafeNumber(incomeDraft.salary),
        type: 'income',
      },
      {
        id: 'income-business',
        label: 'Income from Business',
        setupAmount: toSafeNumber(incomeDraft.business),
        type: 'income',
      },
      {
        id: 'income-investment',
        label: 'Income from Investment',
        setupAmount: toSafeNumber(incomeDraft.investment),
        type: 'income',
      },
      {
        id: 'income-pension',
        label: 'All other income',
        setupAmount: toSafeNumber(incomeDraft.pension),
        type: 'income',
      },
      {
        id: HOUSE_AMORTIZATION_KEY,
        label: 'Expense - House Amortization',
        setupAmount: toSafeNumber(expenseDraft[HOUSE_AMORTIZATION_KEY] ?? ''),
        type: 'expense',
      },
      {
        id: LOAN_AMORTIZATION_KEY,
        label: 'Expense - Loan Amortization',
        setupAmount: toSafeNumber(expenseDraft[LOAN_AMORTIZATION_KEY] ?? ''),
        type: 'expense',
      },
      ...expenseSetupItems.map((item) => ({
        id: item.id,
        label: `Expense - ${item.label}`,
        setupAmount: toSafeNumber(expenseDraft[item.id] ?? ''),
        type: 'expense' as const,
      })),
    ];

    setSavedSetup(setupLines);
    setActualEntries({});
    setReceiptExpenses([]);
    setReceiptReview(null);
    setReceiptStatus('');
    setVarianceNotes({});
    setActionsToBeTaken('');
    setSetupStatusMessage('Setup saved. Continue with Step 3 to enter actual values and monitor variance.');
    setStep(3);
    if (selectedApplicationNo) {
      try {
        await saveLoanApplicationBudget(selectedApplicationNo, setupLines.map((item) => ({
          budget_month: periodStart,
          category: item.label.slice(0, 100),
          budget_amount: item.setupAmount,
          actual_amount: 0,
          variance: 0,
        })));
        setSetupStatusMessage('Setup saved to the selected Profile ID budget record. Continue with Step 3.');
      } catch {
        setSetupStatusMessage('Setup remains in autosave, but the selected Profile ID budget record could not be updated. Please retry.');
      }
    }
  };

  const receiptExpenseCategories = savedSetup.filter((item) => item.type === 'expense');
  const receiptScannerAvailable = isReceiptScannerAvailable();

  const handleScanReceipt = async () => {
    if (receiptExpenseCategories.length === 0) {
      setReceiptStatus('Save at least one expense category in Step 2 before scanning a receipt.');
      return;
    }

    setIsScanningReceipt(true);
    setReceiptStatus('');

    try {
      const result = await scanReceipt();
      if (result.cancelled) {
        setReceiptStatus('Receipt scan cancelled. No expense was changed.');
        return;
      }

      setReceiptReview({
        merchant: result.merchant?.trim() ?? '',
        purchaseDate: result.date ?? '',
        amount: typeof result.amount === 'number' && result.amount > 0
          ? result.amount.toFixed(2)
          : '',
        categoryId: receiptExpenseCategories[0].id,
        pageCount: result.pageCount ?? 1,
      });
      setReceiptStatus('Receipt scanned on this device. Review the extracted details before adding the expense.');
    } catch (error) {
      setReceiptStatus(error instanceof Error ? error.message : 'Unable to scan the receipt.');
    } finally {
      setIsScanningReceipt(false);
    }
  };

  const handleConfirmReceiptExpense = () => {
    if (!receiptReview) {
      return;
    }

    const amount = toSafeNumber(receiptReview.amount);
    const category = receiptExpenseCategories.find(
      (item) => item.id === receiptReview.categoryId,
    );

    if (!category || amount <= 0) {
      setReceiptStatus('Enter a valid amount and select an expense category.');
      return;
    }

    const expense: ReceiptExpenseEntry = {
      id: typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `receipt-${Date.now()}`,
      merchant: receiptReview.merchant.trim() || 'Unknown merchant',
      purchaseDate: receiptReview.purchaseDate,
      amount,
      categoryId: category.id,
      scannedAt: new Date().toISOString(),
    };

    setActualEntries((previous) => ({
      ...previous,
      [category.id]: (toSafeNumber(previous[category.id] ?? '') + amount).toFixed(2),
    }));
    setReceiptExpenses((previous) => [...previous, expense]);
    setReceiptReview(null);
    setReceiptStatus(`${formatCurrency(amount)} added to ${category.label}.`);
  };

  const handleSaveOrFinishStepThree = async () => {
    if (!selectedApplicationNo || !periodStart) {
      setSetupStatusMessage('Step 3 saved in the draft. Select an APP Profile ID to save the database budget record.');
      setIsAiRecommendationsOpen(true);
      return;
    }

    setIsStepThreeSaving(true);
    setIsAiRecommendationsOpen(true);
    try {
      await saveLoanApplicationBudget(selectedApplicationNo, savedSetup.map((item) => {
        const actualAmount = toSafeNumber(actualEntries[item.id] ?? '');
        return {
          budget_month: periodStart,
          category: item.label.slice(0, 100),
          budget_amount: item.setupAmount,
          actual_amount: actualAmount,
          variance: actualAmount - item.setupAmount,
        };
      }));
      setSetupStatusMessage('Step 3 and actions saved to the selected Profile ID budget record.');
    } catch {
      setIsAiRecommendationsOpen(false);
      setSetupStatusMessage('Step 3 remains in autosave, but the selected Profile ID budget record could not be updated. Please retry.');
    } finally {
      setIsStepThreeSaving(false);
    }
  };

  const varianceRows = useMemo(() => {
    return savedSetup.map((item) => {
      const rawActual = actualEntries[item.id] ?? '';
      const hasActual = !isBlank(rawActual);
      const actualAmount = hasActual ? toSafeNumber(rawActual) : 0;
      const variance = hasActual ? actualAmount - item.setupAmount : 0;

      return {
        ...item,
        hasActual,
        actualAmount,
        variance,
      };
    });
  }, [savedSetup, actualEntries]);

  const setupVsActualSummary = useMemo(() => {
    const setupIncomeTotal = varianceRows
      .filter((item) => item.type === 'income')
      .reduce((total, item) => total + item.setupAmount, 0);
    const setupExpenseTotal = varianceRows
      .filter((item) => item.type === 'expense')
      .reduce((total, item) => total + item.setupAmount, 0);
    const actualIncomeTotal = varianceRows
      .filter((item) => item.type === 'income' && item.hasActual)
      .reduce((total, item) => total + item.actualAmount, 0);
    const actualExpenseTotal = varianceRows
      .filter((item) => item.type === 'expense' && item.hasActual)
      .reduce((total, item) => total + item.actualAmount, 0);

    return {
      setupIncomeTotal,
      setupExpenseTotal,
      setupNet: setupIncomeTotal - setupExpenseTotal,
      actualIncomeTotal,
      actualExpenseTotal,
      actualNet: actualIncomeTotal - actualExpenseTotal,
    };
  }, [varianceRows]);

  const budgetUtilization = useMemo(() => {
    const savedExpenseRows = varianceRows.filter((item) => item.type === 'expense');
    const actualExpenseRows = savedExpenseRows.filter((item) => item.hasActual);
    const hasActualExpenses = actualExpenseRows.length > 0;
    const hasSavedExpenseBudget = savedExpenseRows.length > 0;
    const budgetAmount = hasActualExpenses
      ? actualExpenseRows.reduce((total, item) => total + item.setupAmount, 0)
      : hasSavedExpenseBudget
        ? savedExpenseRows.reduce((total, item) => total + item.setupAmount, 0)
        : snapshot.totalExpenseBudget;
    const utilizedAmount = hasActualExpenses
      ? actualExpenseRows.reduce((total, item) => total + item.actualAmount, 0)
      : hasSavedExpenseBudget
        ? 0
        : snapshot.totalKnownExpenses;
    const utilizationPercent = budgetAmount > 0 ? (utilizedAmount / budgetAmount) * 100 : 0;

    return {
      budgetAmount,
      utilizedAmount,
      utilizationPercent,
      progressPercent: Math.min(100, utilizationPercent),
      overflowPercent: Math.min(100, Math.max(0, utilizationPercent - 100)),
      remainingAmount: Math.max(0, budgetAmount - utilizedAmount),
      overBudgetAmount: Math.max(0, utilizedAmount - budgetAmount),
      sourceLabel: hasActualExpenses
        ? 'from entered actuals'
        : hasSavedExpenseBudget
          ? 'awaiting actual expenses'
          : 'from current financial data',
    };
  }, [snapshot.totalExpenseBudget, snapshot.totalKnownExpenses, varianceRows]);
  usePublishBudgetUtilizationHero(
    entityKey || 'identity-pending',
    budgetUtilization,
    isHydrated,
  );

  useEffect(() => {
    if (!isHydrated || budgetUtilization.budgetAmount <= 0) {
      return;
    }

    const thresholds = getReachedBudgetAlertThresholds(budgetUtilization.utilizationPercent);
    if (thresholds.length === 0) {
      return;
    }

    const periodKey = periodStart && periodEnd
      ? `${periodStart}:${periodEnd}`
      : cashBasisMonth;
    const utilization = Math.round(budgetUtilization.utilizationPercent * 10) / 10;

    thresholds.forEach((threshold) => {
      void notifyFinancialThreshold({
        dedupeKey: `budget:${entityKey || 'current'}:${periodKey}:${threshold}`,
        title: `Budget alert: ${threshold}% reached`,
        body: `Overall expenses have reached ${utilization}% of your budget for this period.`,
      }).catch((error) => {
        console.error('[FinancialThresholdNotifications] Budget alert failed', error);
      });
    });
  }, [
    budgetUtilization.budgetAmount,
    budgetUtilization.utilizationPercent,
    cashBasisMonth,
    entityKey,
    isHydrated,
    periodEnd,
    periodStart,
  ]);

  const step8Accounts = useMemo(() => NET_WORTH_STATEMENT_ENTRIES.filter((entry) =>
    !entry.autoGenerated
    && ['assets', 'liabilities', 'monthly-income', 'monthly-expenses'].includes(entry.section)), []);
  const journalTotals = useMemo(() => journalEntries.reduce((totals, entry) => ({
    debit: totals.debit + toSafeNumber(entry.debitAmount),
    credit: totals.credit + toSafeNumber(entry.creditAmount),
  }), { debit: 0, credit: 0 }), [journalEntries]);
  const journalDifference = journalTotals.debit - journalTotals.credit;

  const openBuildProfileStep8 = () => {
    const query = selectedApplicationNo
      ? `?applicationNo=${encodeURIComponent(selectedApplicationNo)}&step=8`
      : '?step=8';
    navigate(`/build-profile${query}#build-profile-step-8-income-expenses`);
  };

  const addJournalEntry = async () => {
    const debitAccount = step8Accounts.find((candidate) => candidate.id === debitAccountId);
    const creditAccount = step8Accounts.find((candidate) => candidate.id === creditAccountId);
    const debitAmount = toSafeNumber(debitEntryDraft);
    const creditAmount = toSafeNumber(creditEntryDraft);
    if (!debitAccount || !creditAccount || (debitAmount === 0 && creditAmount === 0)) {
      setSetupStatusMessage('Select both Step 8 accounts and enter a debit or credit amount.');
      return;
    }

    setIsPostingJournalEntry(true);
    try {
      const localProfile = readReplicatedBuildProfile(selectedApplicationNo || undefined);
      const remoteDraft = await fetchAutosaveDraft<ReplicatedBuildProfile>('build-profile', 'current').catch(() => null);
      const remoteProfileMatches = remoteDraft?.payload
        && (!selectedApplicationNo
          || remoteDraft.payload.profileId === selectedApplicationNo
          || remoteDraft.payload.selectedApplicationNo === selectedApplicationNo);
      const sourceProfile = remoteProfileMatches ? remoteDraft.payload : localProfile;
      if (!sourceProfile) {
        setSetupStatusMessage('Open Build Profile Step 8 first so the selected profile can receive this entry.');
        return;
      }
      const debitedProfile = postToStep8Account(
        sourceProfile,
        debitAccount.id,
        debitAccount.section as 'assets' | 'liabilities' | 'monthly-income' | 'monthly-expenses',
        debitAmount,
        0,
      );
      const updatedProfile = postToStep8Account(
        debitedProfile,
        creditAccount.id,
        creditAccount.section as 'assets' | 'liabilities' | 'monthly-income' | 'monthly-expenses',
        0,
        creditAmount,
      );
      cacheReplicatedBuildProfile(updatedProfile);
      if (remoteProfileMatches) {
        await saveAutosaveDraftRemote('build-profile', 'current', {
          payload: updatedProfile,
          expectedRevision: remoteDraft.revision,
        });
      }
      setJournalEntries((current) => [...current, {
        id: `${Date.now()}-${current.length + 1}`,
        debitAccountId,
        creditAccountId,
        debitAmount: debitEntryDraft,
        creditAmount: creditEntryDraft,
      }]);
      setDebitAccountId('');
      setCreditAccountId('');
      setDebitEntryDraft('');
      setCreditEntryDraft('');
      setSetupStatusMessage(`${debitAccount.label} and ${creditAccount.label} were updated in Build Profile Step 8${remoteProfileMatches ? ' and synchronized' : ' on this device'}.`);
    } catch {
      setSetupStatusMessage('The Step 8 amount could not be updated. Please retry.');
    } finally {
      setIsPostingJournalEntry(false);
    }
  };

  const topVarianceRows = useMemo(() => {
    return varianceRows
      .filter((item) => item.hasActual)
      .map((item) => ({
        ...item,
        magnitude: Math.abs(item.variance),
      }))
      .sort((left, right) => right.magnitude - left.magnitude)
      .slice(0, 5);
  }, [varianceRows]);

  const maxVarianceMagnitude = useMemo(() => {
    return topVarianceRows.reduce((largest, item) => Math.max(largest, item.magnitude), 0);
  }, [topVarianceRows]);

  const scoreVarianceImpact = useMemo(() => {
    const hasActuals = varianceRows.some((item) => item.hasActual);
    const incomeVariance = setupVsActualSummary.actualIncomeTotal - setupVsActualSummary.setupIncomeTotal;
    const expenseVariance = setupVsActualSummary.actualExpenseTotal - setupVsActualSummary.setupExpenseTotal;
    const netVariance = setupVsActualSummary.actualNet - setupVsActualSummary.setupNet;

    if (!hasActuals) {
      return {
        status: 'Awaiting actuals',
        incomeVariance,
        expenseVariance,
        netVariance,
        creditHealthImpact: 'Enter actual income and expenses to assess repayment-capacity impact.',
        wealthBuildingImpact: 'Enter actual income and expenses to assess savings and wealth impact.',
      };
    }

    if (netVariance > 0) {
      return {
        status: 'Favorable impact',
        incomeVariance,
        expenseVariance,
        netVariance,
        creditHealthImpact: 'Stronger-than-target net cashflow supports repayment capacity and credit health.',
        wealthBuildingImpact: 'Additional net cashflow increases the amount available for savings and wealth building.',
      };
    }

    if (netVariance < 0) {
      return {
        status: 'Adverse impact',
        incomeVariance,
        expenseVariance,
        netVariance,
        creditHealthImpact: 'Weaker-than-target net cashflow can reduce repayment capacity and pressure credit health.',
        wealthBuildingImpact: 'The net shortfall reduces funds available for saving, investing, and wealth building.',
      };
    }

    return {
      status: 'Neutral impact',
      incomeVariance,
      expenseVariance,
      netVariance,
      creditHealthImpact: 'Net cashflow is on target, with no directional repayment-capacity impact indicated.',
      wealthBuildingImpact: 'Net cashflow is on target, so the planned savings and wealth capacity is maintained.',
    };
  }, [setupVsActualSummary, varianceRows]);

  const aiRecommendations = useMemo(() => {
    const fixedObligationsTotal = toSafeNumber(expenseDraft[HOUSE_AMORTIZATION_KEY] ?? '')
      + toSafeNumber(expenseDraft[LOAN_AMORTIZATION_KEY] ?? '');
    const fixedObligationsGuidance = fixedObligationsTotal > 0
      ? `Fixed obligations (House + Loan Amortization) are currently ${formatCurrency(fixedObligationsTotal)}.`
      : 'Set House and Loan Amortization values to improve fixed-obligation forecasting.';

    if (varianceRows.length === 0) {
      return [
        `Save your setup to generate tailored recommendations for this budget period. ${fixedObligationsGuidance}`,
      ];
    }

    const hasAnyActual = varianceRows.some((item) => item.hasActual);
    if (!hasAnyActual) {
      return [
        `Start entering actual values in Step 3. AI recommendations will update as soon as variances are available. ${fixedObligationsGuidance}`,
      ];
    }

    const priorityRows = varianceRows
      .filter((item) => item.hasActual)
      .map((item) => {
        const riskMagnitude = item.type === 'expense'
          ? Math.max(item.variance, 0)
          : Math.max(-item.variance, 0);
        return {
          ...item,
          riskMagnitude,
        };
      })
      .sort((left, right) => right.riskMagnitude - left.riskMagnitude)
      .slice(0, 3)
      .filter((item) => item.riskMagnitude > 0);

    const recommendations = priorityRows.map((item) => {
      if (item.type === 'expense') {
        return `${item.label} is above setup by ${formatCurrency(item.variance)}. Consider setting a weekly spend cap and moving this category to watchlist.`;
      }
      return `${item.label} is below setup by ${formatCurrency(Math.abs(item.variance))}. Review expected inflow timing and prepare contingency cashflow.`;
    });

    if (recommendations.length === 0) {
      recommendations.push('Actuals are within setup targets. Continue tracking and keep variance explanations updated for audit readiness.');
    }

    recommendations.push(
      `Projected net cashflow is ${formatSignedCurrency(setupVsActualSummary.actualNet || setupVsActualSummary.setupNet)}. ${fixedObligationsGuidance} Keep at least one month of fixed obligations in reserve.`,
    );

    return recommendations.slice(0, 4);
  }, [expenseDraft, varianceRows, setupVsActualSummary.actualNet, setupVsActualSummary.setupNet]);

  return (
    <div className="psychometric-page budget-dashboard-page">
      {isAiRecommendationsOpen ? (
        <section
          className="financial-health-journey-overlay"
          role="dialog"
          aria-modal="true"
          aria-labelledby="budget-ai-recommendations-title"
          aria-busy={isStepThreeSaving}
        >
          <article className="financial-health-journey-modal budget-ai-recommendations-modal">
            <button
              type="button"
              className="financial-health-journey-minimize"
              onClick={() => setIsAiRecommendationsOpen(false)}
              aria-label="Close FILSCORE AI Recommendations"
            >
              Close
            </button>

            {isStepThreeSaving ? (
              <div className="budget-ai-recommendations-skeleton" role="status" aria-live="polite">
                <h2 id="budget-ai-recommendations-title" className="sr-only">
                  Saving Step 3 and preparing recommendations
                </h2>
                <div className="budget-ai-skeleton-line budget-ai-skeleton-kicker" aria-hidden="true" />
                <div className="budget-ai-skeleton-line budget-ai-skeleton-title" aria-hidden="true" />
                <div className="budget-ai-skeleton-line budget-ai-skeleton-copy" aria-hidden="true" />
                <div className="budget-workflow-ai-grid" aria-hidden="true">
                  {[0, 1, 2, 3].map((placeholder) => (
                    <div key={placeholder} className="budget-ai-skeleton-card">
                      <div className="budget-ai-skeleton-line budget-ai-skeleton-heading" />
                      <div className="budget-ai-skeleton-line" />
                      <div className="budget-ai-skeleton-line budget-ai-skeleton-line-short" />
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              <>
                <p className="financial-health-journey-kicker">FILSCORE AI Recommendations</p>
                <h2 id="budget-ai-recommendations-title">Your Budget Variance Review</h2>
                <p>
                  Step 3 is saved. Review how target-versus-actual income and expense performance affects
                  cashflow, credit health, and wealth-building capacity.
                </p>

                <div className="budget-workflow-ai-grid">
                  <article className="budget-workflow-ai-card">
                    <h3>Recommended Actions</h3>
                    <ul className="psychometric-breakdown-list">
                      {aiRecommendations.map((recommendation) => (
                        <li key={`popout-${recommendation}`}>
                          <span>{recommendation}</span>
                        </li>
                      ))}
                    </ul>
                  </article>

                  <article className="budget-workflow-ai-card">
                    <h3>Target vs Actual Summary</h3>
                    <ul className="psychometric-breakdown-list">
                      <li>
                        <span>Target Net Cashflow</span>
                        <strong>{formatSignedCurrency(setupVsActualSummary.setupNet)}</strong>
                      </li>
                      <li>
                        <span>Actual Net Cashflow</span>
                        <strong>{formatSignedCurrency(setupVsActualSummary.actualNet)}</strong>
                      </li>
                      <li>
                        <span>Net Cashflow Variance</span>
                        <strong>{formatSignedCurrency(scoreVarianceImpact.netVariance)}</strong>
                      </li>
                      <li>
                        <span>Overall Direction</span>
                        <strong>{scoreVarianceImpact.status}</strong>
                      </li>
                    </ul>
                  </article>

                  <article className="budget-workflow-ai-card">
                    <h3>Credit Health Score Impact</h3>
                    <p className="psychometric-section-note">{scoreVarianceImpact.creditHealthImpact}</p>
                  </article>

                  <article className="budget-workflow-ai-card">
                    <h3>Wealth Building Score Impact</h3>
                    <p className="psychometric-section-note">{scoreVarianceImpact.wealthBuildingImpact}</p>
                  </article>
                </div>

                <button
                  type="button"
                  className="psychometric-reset-button budget-ai-recommendations-done"
                  onClick={() => setIsAiRecommendationsOpen(false)}
                >
                  Done Reviewing Recommendations
                </button>
              </>
            )}
          </article>
        </section>
      ) : null}

      <section className="psychometric-hero budget-dashboard-hero psychometric-hero-with-journey-menu">
        <div className="psychometric-hero-copy">
          <span className="psychometric-eyebrow">Budget Workflow Controls</span>
          <h1>Budget and Expense Tracker</h1>
          <p>
            As of covering period:{' '}
            <strong>
              {periodStart && periodEnd ? `${periodStart} to ${periodEnd}` : snapshot.periodLabel}
            </strong>
          </p>
          <p>
            Navigate a guided workflow to set period coverage, build the budget setup, then monitor actual
            versus setup variances with AI guidance.
          </p>
            <p>                <a
          href="https://wid.world/income-comparator/"
          target="_blank"
          rel="noreferrer"
          className="auth-link-button"
        >
          Always Reassess Your Income.
        </a>
          </p>
        </div>

        <FinancialHealthJourneyMenu className="financial-health-journey-menu-in-hero" />

        <div className="budget-utilization-graph" aria-labelledby="budget-utilization-title">
          <div className="budget-utilization-heading">
            <div>
              <span>Budget Performance</span>
              <h2 id="budget-utilization-title">Budget Utilization</h2>
            </div>
            <strong>{budgetUtilization.utilizationPercent.toFixed(1)}%</strong>
          </div>
          <div
            className="budget-utilization-track"
            role="progressbar"
            aria-label="Budget utilization"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(budgetUtilization.progressPercent)}
            aria-valuetext={`${budgetUtilization.utilizationPercent.toFixed(1)}% utilized, ${formatCurrency(budgetUtilization.utilizedAmount)} of ${formatCurrency(budgetUtilization.budgetAmount)} budget`}
          >
            <div className="budget-utilization-budget-shadow" />
            <div
              className="budget-utilization-progress"
              style={{ width: `${budgetUtilization.progressPercent}%` }}
            />
          </div>
          {budgetUtilization.overflowPercent > 0 ? (
            <div className="budget-utilization-overflow" aria-label={`${budgetUtilization.overflowPercent.toFixed(1)}% over budget`}>
              <span style={{ width: `${budgetUtilization.overflowPercent}%` }} />
            </div>
          ) : null}
          <div className="budget-utilization-legend">
            <span><i className="budget-utilization-swatch budget-utilization-swatch-used" />Utilized {formatCurrency(budgetUtilization.utilizedAmount)}</span>
            <span><i className="budget-utilization-swatch budget-utilization-swatch-budget" />Budget {formatCurrency(budgetUtilization.budgetAmount)}</span>
          </div>
          <small>
            {budgetUtilization.utilizationPercent > 100
              ? `${formatCurrency(budgetUtilization.overBudgetAmount)} over budget`
              : `${formatCurrency(budgetUtilization.remainingAmount)} remaining`}
            {` ${budgetUtilization.sourceLabel}`}
          </small>
        </div>
      </section>

      <FinancialJourneyGuideLauncher applicationNo={selectedApplicationNo} currentStep="budgetTargets" />

      <section className="psychometric-summary-grid budget-dashboard-summary-grid dashboard-five-card-summary">
        <SelectedProfileIdCard compactId label="Record ID" nameFirst />
        <article className="psychometric-summary-card psychometric-summary-card-highlight">
          <span>Progress</span>
          <strong>{completionPercent}%</strong>
          <small>{currentStepLabel}</small>
        </article>

        <article className="psychometric-summary-card">
          <span>Planned Income</span>
          <strong>{formatCurrency(budgetSetupTotals.incomeTotal)}</strong>
          <small>Salary, business, investment, all other income</small>
        </article>

        <article className="psychometric-summary-card">
          <span>Planned Expenses</span>
          <strong>{formatCurrency(budgetSetupTotals.expenseTotal)}</strong>
          <small>All itemized expense categories</small>
        </article>

        <article className="psychometric-summary-card">
          <span>Planned Net</span>
          <strong>{formatSignedCurrency(budgetSetupTotals.net)}</strong>
          <small>{snapshot.performanceBand}</small>
        </article>
      </section>

      <section className="budget-dashboard-layout">
        <div className="budget-dashboard-main">
          <article className="psychometric-panel workflow-horizontal-panel">
            <div className="psychometric-panel-header">
              <div>
                <span className="psychometric-panel-kicker">Workflow Steps</span>
                <h2>Navigate Workflow Steps</h2>
              </div>
            </div>
            <div className="budget-workflow-step-list workflow-horizontal-step-list">
              {workflowSteps.map((workflowStep) => {
                const isActive = step === workflowStep.id;
                const isCompleted = step > workflowStep.id;
                const stepPercent = stepCompletionById[workflowStep.id];
                const statusLabel = `${stepPercent}% Info Inputs`;

                return (
                  <button
                    key={workflowStep.id}
                    type="button"
                    onClick={() => setStep(workflowStep.id)}
                    className={`loan-stepper-button budget-workflow-step-button ${isActive ? 'loan-stepper-button-active' : 'loan-stepper-button-idle'}`}
                    aria-current={isActive ? 'step' : undefined}
                  >
                    <div className={`budget-workflow-step-index ${isActive || isCompleted ? 'budget-workflow-step-index-active' : ''}`}>
                      {workflowStep.id}
                    </div>
                    <div className="budget-workflow-step-copy">
                      <strong>{workflowStep.label}</strong>
                      <span>{statusLabel}</span>
                      <div className="lending-step-information-track" aria-hidden="true">
                        <div
                          className={`lending-step-information-bar${stepPercent < 30 ? ' lending-step-information-bar-low' : ''}`}
                          style={{ width: `${stepPercent}%` }}
                        />
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
            <WorkflowVoiceGuidedEntry
              ariaLabel="Voice-guided budget and expense entry"
              currentStep={step}
              rootSelector=".budget-expense-voice-form .budget-workflow-step-block"
              subjectLabel="budget and expense"
            />
          </article>

          <article className="psychometric-panel budget-expense-voice-form">
            <div className="psychometric-panel-header">
              <div>
                <span className="psychometric-panel-kicker">Workflow Form </span>
                <h2>{`Step ${step}: ${currentStepLabel}`}</h2>
              </div>
              
               <button
                type="button"
                className="psychometric-reset-button"
                onClick={reload}
                disabled={loading}
              >
                {loading ? 'Refreshing...' : 'Refresh Data'}
              </button>
            </div>

            {error ? (
              <p className="psychometric-section-note" role="alert">
                {error}
              </p>
            ) : null}

            <p className="psychometric-section-note">
              {snapshot.sourceLabel} | {snapshot.sourceApplicationNo}
              {lastUpdated ? ` | Updated ${lastUpdated.toLocaleString()}` : ''}
            </p>

            {setupStatusMessage ? (
              <div className="budget-workflow-status-banner" role="status">
                {setupStatusMessage}
              </div>
            ) : null}

            {step === 1 ? (
              <div className="budget-workflow-step-block">
                <h3 className="workflow-duplicate-step-title">Step 1: Choose Period Covered</h3>
                <p className="psychometric-section-note">
                  Select the coverage period for this budget workflow. This period will be tied to your saved setup.
                </p>
                <div className="budget-workflow-grid-two">
                  <label>
                    Period Start
                    <input
                      type="date"
                      value={periodStart}
                      onChange={(event) => setPeriodStart(event.target.value)}
                    />
                  </label>
                  <label>
                    Period End
                    <input
                      type="date"
                      value={periodEnd}
                      onChange={(event) => setPeriodEnd(event.target.value)}
                    />
                  </label>
                </div>
                <div className="budget-workflow-inline-actions">
                  <button type="button" className="psychometric-reset-button" onClick={() => setStep(2)}>
                    Continue to Step 2
                  </button>
                </div>
              </div>
            ) : null}

            {step === 2 ? (
              <div className="budget-workflow-step-block">
                <h3 className="workflow-duplicate-step-title">Step 2: Set Up Baseline</h3>
                <p className="psychometric-section-note">
                  Enter your monthly income setup and itemized expenses, then click save to publish this setup to Step 3.
                </p>

                <div className="budget-dashboard-category-summary">
                  <div className="budget-dashboard-category-summary-card">
                    <span>Setup Income</span>
                    <strong>{formatCurrency(budgetSetupTotals.incomeTotal)}</strong>
                  </div>
                  <div className="budget-dashboard-category-summary-card">
                    <span>Setup Expenses</span>
                    <strong>{formatCurrency(budgetSetupTotals.expenseTotal)}</strong>
                  </div>
                  <div className="budget-dashboard-category-summary-card">
                    <span>Setup Net</span>
                    <strong>{formatSignedCurrency(budgetSetupTotals.net)}</strong>
                  </div>
                </div>

                <div
                  className={`rounded-lg border p-4 ${
                    budgetAiSummary.status === 'surplus'
                      ? 'border-emerald-200 bg-emerald-50'
                      : budgetAiSummary.status === 'deficit'
                        ? 'border-rose-200 bg-rose-50'
                        : 'border-slate-200 bg-slate-50'
                  }`}
                >
                  <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
                    <div>
                      <p className="text-xs font-semibold uppercase tracking-[0.14em] text-slate-500">
                        Full Summary Box
                      </p>
                      <h4 className="mt-1 text-base font-bold text-slate-900">{budgetAiSummary.headline}</h4>
                      <p className="mt-2 text-sm text-slate-700">{budgetAiSummary.detail}</p>
                    </div>
                    <div className="grid gap-2 text-sm md:min-w-[220px]">
                      <div className="rounded-md bg-white/80 px-3 py-2">
                        <span className="block text-xs font-semibold uppercase tracking-wide text-slate-500">Total Income</span>
                        <strong className="text-slate-900">{formatCurrency(budgetSetupTotals.incomeTotal)}</strong>
                      </div>
                      <div className="rounded-md bg-white/80 px-3 py-2">
                        <span className="block text-xs font-semibold uppercase tracking-wide text-slate-500">Total Expenses</span>
                        <strong className="text-slate-900">{formatCurrency(budgetSetupTotals.expenseTotal)}</strong>
                      </div>
                      <div className="rounded-md bg-white/80 px-3 py-2">
                        <span className="block text-xs font-semibold uppercase tracking-wide text-slate-500">Savings Impact</span>
                        <strong className={budgetSetupTotals.net > 0 ? 'text-emerald-700' : budgetSetupTotals.net < 0 ? 'text-rose-700' : 'text-slate-900'}>
                          {formatSignedCurrency(budgetSetupTotals.net)}
                        </strong>
                      </div>
                    </div>
                  </div>

                  <div className="mt-4 rounded-md border border-white/70 bg-white/80 px-4 py-3">
                    <p className="text-xs font-semibold uppercase tracking-[0.14em] text-slate-500">AI Recommendation</p>
                    <p className="mt-1 text-sm font-semibold text-slate-800">{budgetAiSummary.recommendation}</p>
                  </div>
                </div>

                <div className="budget-workflow-income-grid">
                  <label>
                    Income from Salary
                    <NumericFormat
                      value={incomeDraft.salary}
                      valueIsNumericString
                      thousandSeparator="," decimalScale={2} fixedDecimalScale
                      inputMode="decimal" allowNegative={false}
                      onValueChange={({ value }) => {
                        setIncomeDraft((previous) => ({
                          ...previous,
                          salary: value,
                        }));
                      }}
                    />
                  </label>
                  <label>
                    Income from Business
                    <NumericFormat
                      value={incomeDraft.business}
                      valueIsNumericString
                      thousandSeparator="," decimalScale={2} fixedDecimalScale
                      inputMode="decimal" allowNegative={false}
                      onValueChange={({ value }) => {
                        setIncomeDraft((previous) => ({
                          ...previous,
                          business: value,
                        }));
                      }}
                    />
                  </label>
                  <label>
                    Income from Investment
                    <NumericFormat
                      value={incomeDraft.investment}
                      valueIsNumericString
                      thousandSeparator="," decimalScale={2} fixedDecimalScale
                      inputMode="decimal" allowNegative={false}
                      onValueChange={({ value }) => {
                        setIncomeDraft((previous) => ({
                          ...previous,
                          investment: value,
                        }));
                      }}
                    />
                  </label>
                  <label>
                    All other income
                    <NumericFormat
                      value={incomeDraft.pension}
                      valueIsNumericString
                      thousandSeparator="," decimalScale={2} fixedDecimalScale
                      inputMode="decimal" allowNegative={false}
                      onValueChange={({ value }) => {
                        setIncomeDraft((previous) => ({
                          ...previous,
                          pension: value,
                        }));
                      }}
                    />
                  </label>
                </div>

                <aside className="budget-source-reminder" aria-labelledby="budget-income-source-reminder-title">
                  <h4 id="budget-income-source-reminder-title">Reminder</h4>
                  <ol type="a">
                    <li>Total Income per Step 3: Total Borrower Income - <strong>{formatCurrency(incomeSourceReminder.borrowerIncome)}</strong></li>
                    <li>Spouse Primary and Other Income from Build Profile Step 3 - <strong>{formatCurrency(incomeSourceReminder.spouseIncome)}</strong></li>
                    <li>Total Income from Build Profile Step 8 - <strong>{formatCurrency(incomeSourceReminder.step8TotalIncome)}</strong></li>
                  </ol>
                </aside>

                <h4 className="budget-workflow-subtitle">Fixed Amortization Expenses</h4>
                <div className="budget-workflow-grid-two">
                  <label>
                    House Amortization
                    <NumericFormat
                      value={expenseDraft[HOUSE_AMORTIZATION_KEY] ?? ''}
                      valueIsNumericString
                      thousandSeparator="," decimalScale={2} fixedDecimalScale
                      inputMode="decimal" allowNegative={false}
                      onValueChange={({ value }) => {
                        setExpenseDraft((previous) => ({
                          ...previous,
                          [HOUSE_AMORTIZATION_KEY]: value,
                        }));
                      }}
                      className="budget-dashboard-category-input"
                      placeholder="0"
                      aria-label="House amortization setup amount"
                    />
                  </label>
                  <label>
                    Loan Amortization
                    <NumericFormat
                      value={expenseDraft[LOAN_AMORTIZATION_KEY] ?? ''}
                      valueIsNumericString
                      thousandSeparator="," decimalScale={2} fixedDecimalScale
                      inputMode="decimal" allowNegative={false}
                      onValueChange={({ value }) => {
                        setExpenseDraft((previous) => ({
                          ...previous,
                          [LOAN_AMORTIZATION_KEY]: value,
                        }));
                      }}
                      className="budget-dashboard-category-input"
                      placeholder="0"
                      aria-label="Loan amortization setup amount"
                    />
                  </label>
                </div>

                <aside className="budget-source-reminder" aria-labelledby="budget-debt-source-reminder-title">
                  <h4 id="budget-debt-source-reminder-title">Reminder</h4>
                  <ol type="a">
                    <li>Borrower Debt Obligation from Build Profile Step 3 Existing Monthly Debt Obligations - <strong>{formatCurrency(incomeSourceReminder.borrowerDebt)}</strong></li>
                    <li>Spouse Debt Obligation from Build Profile Step 3 Spouse Existing Monthly Debt Obligations - <strong>{formatCurrency(incomeSourceReminder.spouseDebt)}</strong></li>
                  </ol>
                </aside>

                <h4 className="budget-workflow-subtitle">Itemized Expense Setup</h4>
                <div className="budget-dashboard-category-summary">
                  <div className="budget-dashboard-category-summary-card">
                    <span>Total Allocation</span>
                    <strong>{allocationSummary.totalAllocation.toFixed(2)}%</strong>
                  </div>
                  <div className="budget-dashboard-category-summary-card">
                    <span>Variance to 100%</span>
                    <strong>{allocationSummary.varianceToTarget.toFixed(2)}%</strong>
                  </div>
                  <div className="budget-dashboard-category-summary-card">
                    <span>Status</span>
                    <strong>{allocationSummary.isBalanced ? 'Balanced' : 'Needs Reconciliation'}</strong>
                  </div>
                </div>
                <p className="psychometric-section-note">
                  Revise the budget allocation percentage per expense, then apply or normalize it. The allocation must remain at 100% before Step 2 can be saved.
                </p>
                <div className="budget-expense-setup-table-wrap">
                  <table className="budget-expense-setup-table">
                    <thead>
                      <tr>
                        <th scope="col">Expense Account</th>
                        <th scope="col">Budget Allocation %</th>
                        <th scope="col">Setup Amount</th>
                        <th scope="col">Suggested Baseline</th>
                      </tr>
                    </thead>
                    <tbody>
                      {expenseSetupItems.map((item) => (
                        <tr key={item.id}>
                          <th scope="row">{item.label}</th>
                          <td>
                            <input
                              type="number"
                              min={0}
                              max={100}
                              step="0.01"
                              value={expenseAllocationDraft[item.id] ?? ''}
                              onChange={(event) => {
                                setExpenseAllocationDraft((previous) => ({
                                  ...previous,
                                  [item.id]: event.target.value,
                                }));
                              }}
                              className="budget-dashboard-category-input"
                              aria-label={`${item.label} budget allocation percentage`}
                            />
                          </td>
                          <td>
                            <NumericFormat
                              value={expenseDraft[item.id] ?? ''}
                              valueIsNumericString
                              thousandSeparator="," decimalScale={2} fixedDecimalScale
                              inputMode="decimal" allowNegative={false}
                              onValueChange={({ value }) => {
                                setExpenseDraft((previous) => ({
                                  ...previous,
                                  [item.id]: value,
                                }));
                              }}
                              className={`budget-dashboard-category-input${toSafeNumber(expenseDraft[item.id] ?? '') === item.amount ? ' is-default-value' : ''}`}
                              aria-label={`${item.label} setup amount`}
                            />
                          </td>
                          <td className="budget-expense-setup-suggested">
                            <strong>{formatCurrency(item.amount)}</strong>
                            <small>{formatPercentInput(item.share)}% suggested</small>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <div className="budget-workflow-inline-actions">
                  <button type="button" className="budget-dashboard-category-reset" onClick={() => setStep(1)}>
                    Back to Step 1
                  </button>
                  <button type="button" className="budget-dashboard-category-reset" onClick={handleNormalizeExpenseAllocation}>
                    Normalize to 100%
                  </button>
                  <button type="button" className="budget-dashboard-category-reset" onClick={handleApplyExpenseAllocation}>
                    Apply Revised % Allocation
                  </button>
                  <button type="button" className="psychometric-reset-button" onClick={handleSaveSetup}>
                    Save Setup and Continue to Step 3
                  </button>
                </div>
              </div>
            ) : null}

            {step === 3 ? (
              <div className="budget-workflow-step-block">
                <h3 className="workflow-duplicate-step-title">Step 3: Actual vs Setup Variance</h3>
                <p className="psychometric-section-note">
                  First column shows the saved setup. Second column is intentionally blank for user actuals. Third column shows variance and fourth column provides small-text variance explanation.
                </p>

                <section className="budget-journal-entry-panel" aria-labelledby="budget-journal-entry-title">
                  <div className="psychometric-panel-header">
                    <div>
                      <span className="psychometric-panel-kicker">Step 8 Accounts</span>
                      <h3 id="budget-journal-entry-title">Debit and Credit Entries</h3>
                    </div>
                    <button type="button" className="budget-dashboard-category-reset" onClick={openBuildProfileStep8}>
                      Open Build Profile Step 8
                    </button>
                  </div>
                  <p className="psychometric-section-note">
                    Select an account from the Step 8 Balance Sheet or Income Statement, then enter its debit or credit amount.
                  </p>
                  <div className="budget-journal-entry-form">
                    <div className="budget-journal-entry-column">
                      <label>Step 8 Account
                        <select aria-label="Use On Step 8 account" value={debitAccountId} onChange={(event) => setDebitAccountId(event.target.value)}>
                          <option value="">Select account</option>
                          {step8Accounts.map((account) => <option key={account.id} value={account.id}>{account.label} - {account.category}</option>)}
                        </select>
                      </label>
                      <label>Use On (*Debit)
                        <NumericFormat value={debitEntryDraft} valueIsNumericString thousandSeparator="," decimalScale={2} fixedDecimalScale inputMode="decimal" allowNegative={false} placeholder="0.00" aria-label="Use On Debit amount" onValueChange={({ value }) => setDebitEntryDraft(value)} />
                      </label>
                    </div>
                    <div className="budget-journal-entry-column">
                      <label>Step 8 Account
                        <select aria-label="Use with Step 8 account" value={creditAccountId} onChange={(event) => setCreditAccountId(event.target.value)}>
                          <option value="">Select account</option>
                          {step8Accounts.map((account) => <option key={account.id} value={account.id}>{account.label} - {account.category}</option>)}
                        </select>
                      </label>
                      <label>Use with (Credit)
                        <NumericFormat value={creditEntryDraft} valueIsNumericString thousandSeparator="," decimalScale={2} fixedDecimalScale inputMode="decimal" allowNegative={false} placeholder="0.00" aria-label="Use with Credit amount" onValueChange={({ value }) => setCreditEntryDraft(value)} />
                      </label>
                    </div>
                    <button type="button" className="psychometric-reset-button" onClick={() => void addJournalEntry()} disabled={isPostingJournalEntry} aria-busy={isPostingJournalEntry}>{isPostingJournalEntry ? 'Posting...' : 'Add Entry'}</button>
                  </div>

                  {journalEntries.length > 0 ? <div className="psychometric-scale-table-wrap">
                    <table className="psychometric-scale-table budget-journal-entry-table">
                      <thead><tr><th>Use On Account</th><th>Debit</th><th>Use with Account</th><th>Credit</th><th>Action</th></tr></thead>
                      <tbody>
                        {journalEntries.map((entry) => {
                          const debitAccount = step8Accounts.find((candidate) => candidate.id === entry.debitAccountId);
                          const creditAccount = step8Accounts.find((candidate) => candidate.id === entry.creditAccountId);
                          return <tr key={entry.id}>
                            <td data-label="Use On Account"><strong>{debitAccount?.label ?? entry.debitAccountId}</strong><small>{debitAccount?.category ?? 'Step 8 account'}</small></td>
                            <td data-label="Debit">{formatCurrency(toSafeNumber(entry.debitAmount))}</td>
                            <td data-label="Use with Account"><strong>{creditAccount?.label ?? entry.creditAccountId}</strong><small>{creditAccount?.category ?? 'Step 8 account'}</small></td>
                            <td data-label="Credit">{formatCurrency(toSafeNumber(entry.creditAmount))}</td>
                            <td data-label="Action"><button type="button" className="budget-dashboard-category-reset" onClick={() => setJournalEntries((current) => current.filter((item) => item.id !== entry.id))}>Remove</button></td>
                          </tr>;
                        })}
                      </tbody>
                      <tfoot><tr><th>Totals</th><th>{formatCurrency(journalTotals.debit)}</th><th /><th>{formatCurrency(journalTotals.credit)}</th><th>{journalDifference === 0 ? 'Balanced' : `${formatCurrency(Math.abs(journalDifference))} difference`}</th></tr></tfoot>
                    </table>
                  </div> : <p className="build-profile-applicability-note">No debit or credit entries added yet.</p>}
                </section>

                {savedSetup.length === 0 ? (
                  <p className="psychometric-section-note">
                    No saved setup yet. Complete Step 2 and click save setup first.
                  </p>
                ) : (
                  <>
                    <section className="receipt-scanner-panel" aria-labelledby="receipt-scanner-title">
                      <div>
                        <h4 id="receipt-scanner-title">Scan Receipt Expense</h4>
                        <p>
                          Scan with the iPhone camera, review the detected details, then add the
                          amount to an expense category. Receipt images are processed on-device
                          and are not uploaded or retained.
                        </p>
                      </div>

                      {receiptScannerAvailable ? (
                        <button
                          type="button"
                          className="psychometric-reset-button"
                          onClick={() => void handleScanReceipt()}
                          disabled={isScanningReceipt}
                          aria-busy={isScanningReceipt}
                        >
                          {isScanningReceipt ? 'Reading Receipt...' : 'Scan Receipt'}
                        </button>
                      ) : (
                        <p className="receipt-scanner-availability">
                          Receipt scanning is available in the native iOS app.
                        </p>
                      )}

                      {receiptStatus ? (
                        <p className="receipt-scanner-status" role="status">{receiptStatus}</p>
                      ) : null}

                      {receiptReview ? (
                        <div className="receipt-review-form">
                          <p>
                            Review details extracted from {receiptReview.pageCount}{' '}
                            {receiptReview.pageCount === 1 ? 'page' : 'pages'}.
                          </p>
                          <label>
                            Merchant
                            <input
                              type="text"
                              value={receiptReview.merchant}
                              onChange={(event) => setReceiptReview((current) => current ? ({
                                ...current,
                                merchant: event.target.value,
                              }) : current)}
                            />
                          </label>
                          <label>
                            Purchase date
                            <input
                              type="date"
                              value={receiptReview.purchaseDate}
                              onChange={(event) => setReceiptReview((current) => current ? ({
                                ...current,
                                purchaseDate: event.target.value,
                              }) : current)}
                            />
                          </label>
                          <label>
                            Amount
                            <NumericFormat
                              value={receiptReview.amount}
                              valueIsNumericString
                              thousandSeparator=","
                              decimalScale={2}
                              fixedDecimalScale
                              inputMode="decimal"
                              allowNegative={false}
                              onValueChange={({ value }) => setReceiptReview((current) => current ? ({
                                ...current,
                                amount: value,
                              }) : current)}
                              aria-label="Scanned receipt amount"
                            />
                          </label>
                          <label>
                            Expense category
                            <select
                              value={receiptReview.categoryId}
                              onChange={(event) => setReceiptReview((current) => current ? ({
                                ...current,
                                categoryId: event.target.value,
                              }) : current)}
                            >
                              {receiptExpenseCategories.map((category) => (
                                <option key={category.id} value={category.id}>{category.label}</option>
                              ))}
                            </select>
                          </label>
                          <div className="budget-workflow-inline-actions">
                            <button
                              type="button"
                              className="psychometric-reset-button"
                              onClick={handleConfirmReceiptExpense}
                            >
                              Add Expense
                            </button>
                            <button
                              type="button"
                              className="budget-dashboard-category-reset"
                              onClick={() => {
                                setReceiptReview(null);
                                setReceiptStatus('Scanned receipt discarded. No expense was changed.');
                              }}
                            >
                              Discard
                            </button>
                          </div>
                        </div>
                      ) : null}

                      {receiptExpenses.length > 0 ? (
                        <div className="receipt-expense-log">
                          <h5>Scanned expense log</h5>
                          <ul>
                            {receiptExpenses.map((expense) => {
                              const category = savedSetup.find((item) => item.id === expense.categoryId);
                              return (
                                <li key={expense.id}>
                                  <span>
                                    <strong>{expense.merchant}</strong>
                                    {expense.purchaseDate ? ` · ${expense.purchaseDate}` : ''}
                                    {` · ${category?.label ?? 'Expense'}`}
                                  </span>
                                  <strong>{formatCurrency(expense.amount)}</strong>
                                </li>
                              );
                            })}
                          </ul>
                        </div>
                      ) : null}
                    </section>

                    <div className="psychometric-scale-table-wrap">
                      <table className="psychometric-scale-table budget-workflow-variance-table">
                      <colgroup>
                        <col />
                        <col />
                        <col />
                        <col />
                      </colgroup>
                      <thead>
                        <tr>
                          <th>Budget Setup</th>
                          <th>Actual (User Input)</th>
                          <th>Variance</th>
                          <th>Variance Explanation</th>
                        </tr>
                      </thead>
                      <tbody>
                        {varianceRows.map((item) => (
                          <tr key={item.id}>
                            <td data-label="Budget Setup">
                              <strong>{item.label}</strong>
                              <div>{formatCurrency(item.setupAmount)}</div>
                            </td>
                            <td data-label="Actual (User Input)">
                              <NumericFormat
                                value={actualEntries[item.id] ?? ''}
                                valueIsNumericString
                                thousandSeparator="," decimalScale={2} fixedDecimalScale
                                inputMode="decimal" allowNegative={false}
                                onValueChange={({ value }) => {
                                  setActualEntries((previous) => ({
                                    ...previous,
                                    [item.id]: value,
                                  }));
                                }}
                                placeholder="Enter actual amount"
                                aria-label={`${item.label} actual amount`}
                              />
                            </td>
                            <td data-label="Variance">
                              {item.hasActual ? formatSignedCurrency(item.variance) : 'Pending input'}
                            </td>
                            <td data-label="Variance Explanation">
                              <small className="budget-workflow-variance-copy">
                                {item.hasActual
                                  ? (varianceNotes[item.id]?.trim() || buildVarianceExplanation(item.type, item.variance))
                                  : 'Awaiting actual value from user.'}
                              </small>
                              {item.hasActual ? (
                                <input
                                  type="text"
                                  value={varianceNotes[item.id] ?? ''}
                                  onChange={(event) => {
                                    setVarianceNotes((previous) => ({
                                      ...previous,
                                      [item.id]: event.target.value,
                                    }));
                                  }}
                                  placeholder="Optional explanation"
                                  aria-label={`${item.label} variance explanation`}
                                />
                              ) : null}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                      </table>
                    </div>
                  </>
                )}

                <div className="budget-workflow-inline-actions">
                  <button type="button" className="budget-dashboard-category-reset" onClick={() => setStep(2)}>
                    Back to Step 2
                  </button>
                  <button type="button" className="budget-dashboard-category-reset" onClick={() => setStep(4)}>
                    Continue to Step 4
                  </button>
                </div>

                <div className="budget-workflow-actions-block">
                  <label htmlFor="budget-actions-to-be-taken" className="budget-workflow-actions-label">
                    Actions to be taken
                  </label>
                  <textarea
                    id="budget-actions-to-be-taken"
                    value={actionsToBeTaken}
                    onChange={(event) => setActionsToBeTaken(event.target.value)}
                    placeholder="Enter actions to be taken based on the variance review"
                    rows={4}
                    className="budget-workflow-actions-textarea"
                  />
                  <div className="budget-workflow-inline-actions">
                    <button
                      type="button"
                      className="psychometric-reset-button"
                      onClick={handleSaveOrFinishStepThree}
                      disabled={isStepThreeSaving}
                      aria-busy={isStepThreeSaving}
                    >
                      {isStepThreeSaving ? 'Saving...' : 'Save / Finish'}
                    </button>
                  </div>
                </div>
              </div>
            ) : null}

            {step === 4 ? (
              <div className="budget-workflow-step-block cash-basis-monitoring">
                <h3 className="workflow-duplicate-step-title">Step 4: Cash Basis Expense Monitoring</h3>
                <p className="psychometric-section-note">
                  Select a month and record cash income and expenses on the day each amount is received or paid.
                </p>

                <div className="cash-basis-toolbar">
                  <label>
                    Month
                    <input
                      type="month"
                      value={cashBasisMonth}
                      onChange={(event) => setCashBasisMonth(normalizeMonth(event.target.value))}
                    />
                  </label>
                  <div className="cash-basis-running-totals" aria-live="polite">
                    <article>
                      <span>Running Income</span>
                      <strong>{formatCurrency(cashBasisTotals.income)}</strong>
                    </article>
                    <article>
                      <span>Running Expenses</span>
                      <strong>{formatCurrency(cashBasisTotals.expenses)}</strong>
                    </article>
                    <article className={cashBasisTotals.net < 0 ? 'is-negative' : 'is-positive'}>
                      <span>Net Difference</span>
                      <strong>{formatSignedCurrency(cashBasisTotals.net)}</strong>
                    </article>
                  </div>
                </div>

                <div className="cash-basis-calendar" aria-label={`Cash basis entries for ${cashBasisMonth}`}>
                  {['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'].map((weekday) => (
                    <div key={weekday} className="cash-basis-weekday">{weekday.slice(0, 3)}</div>
                  ))}
                  {Array.from({ length: cashBasisDays[0]?.weekday ?? 0 }, (_, index) => (
                    <div key={`empty-${index}`} className="cash-basis-calendar-empty" aria-hidden="true" />
                  ))}
                  {cashBasisDays.map((day) => (
                    <article key={day.dateKey} className="cash-basis-day">
                      <time dateTime={day.dateKey}>{day.day}</time>
                      <label>
                        <span>Income</span>
                        <NumericFormat
                          value={cashBasisEntries[day.dateKey]?.income ?? ''}
                          valueIsNumericString
                          thousandSeparator="," decimalScale={2} fixedDecimalScale
                          inputMode="decimal" allowNegative={false}
                          placeholder="0.00"
                          aria-label={`${day.dateKey} income`}
                          onValueChange={({ value }) => updateCashBasisEntry(day.dateKey, 'income', value)}
                        />
                      </label>
                      <label>
                        <span>Expenses</span>
                        <NumericFormat
                          value={cashBasisEntries[day.dateKey]?.expenses ?? ''}
                          valueIsNumericString
                          thousandSeparator="," decimalScale={2} fixedDecimalScale
                          inputMode="decimal" allowNegative={false}
                          placeholder="0.00"
                          aria-label={`${day.dateKey} expenses`}
                          onValueChange={({ value }) => updateCashBasisEntry(day.dateKey, 'expenses', value)}
                        />
                      </label>
                    </article>
                  ))}
                </div>

                <div className="budget-workflow-inline-actions">
                  <button type="button" className="budget-dashboard-category-reset" onClick={() => setStep(3)}>
                    Back to Step 3
                  </button>
                </div>
              </div>
            ) : null}
          </article>

          {step === 3 ? (
            <article className="psychometric-panel">
              <div className="psychometric-panel-header">
                <div>
                  <span className="psychometric-panel-kicker">FILSCORE AI Recommendations</span>
                  <h2>Variance coaching and trend visuals</h2>
                </div>
              </div>

              <div className="budget-workflow-ai-grid">
                <article className="budget-workflow-ai-card">
                  <h3>Recommendations</h3>
                  <ul className="psychometric-breakdown-list">
                    {aiRecommendations.map((recommendation) => (
                      <li key={recommendation}>
                        <span>{recommendation}</span>
                      </li>
                    ))}
                  </ul>
                </article>

                <article className="budget-workflow-ai-card">
                  <h3>Income vs Expense Graph</h3>
                  <div className="budget-workflow-graph-row">
                    <span>Setup Income</span>
                    <div className="budget-workflow-graph-track">
                      <div
                        className="budget-workflow-graph-bar budget-workflow-graph-bar-setup"
                        style={{
                          width: `${Math.min(
                            100,
                            setupVsActualSummary.setupIncomeTotal > 0
                              ? (setupVsActualSummary.setupIncomeTotal / Math.max(setupVsActualSummary.setupIncomeTotal, setupVsActualSummary.actualIncomeTotal, 1)) * 100
                              : 0,
                          )}%`,
                        }}
                      />
                    </div>
                    <strong>{formatCurrency(setupVsActualSummary.setupIncomeTotal)}</strong>
                  </div>
                  <div className="budget-workflow-graph-row">
                    <span>Actual Income</span>
                    <div className="budget-workflow-graph-track">
                      <div
                        className="budget-workflow-graph-bar budget-workflow-graph-bar-actual"
                        style={{
                          width: `${Math.min(
                            100,
                            setupVsActualSummary.actualIncomeTotal > 0
                              ? (setupVsActualSummary.actualIncomeTotal / Math.max(setupVsActualSummary.setupIncomeTotal, setupVsActualSummary.actualIncomeTotal, 1)) * 100
                              : 0,
                          )}%`,
                        }}
                      />
                    </div>
                    <strong>{formatCurrency(setupVsActualSummary.actualIncomeTotal)}</strong>
                  </div>
                  <div className="budget-workflow-graph-row">
                    <span>Setup Expenses</span>
                    <div className="budget-workflow-graph-track">
                      <div
                        className="budget-workflow-graph-bar budget-workflow-graph-bar-alert"
                        style={{
                          width: `${Math.min(
                            100,
                            setupVsActualSummary.setupExpenseTotal > 0
                              ? (setupVsActualSummary.setupExpenseTotal / Math.max(setupVsActualSummary.setupExpenseTotal, setupVsActualSummary.actualExpenseTotal, 1)) * 100
                              : 0,
                          )}%`,
                        }}
                      />
                    </div>
                    <strong>{formatCurrency(setupVsActualSummary.setupExpenseTotal)}</strong>
                  </div>
                  <div className="budget-workflow-graph-row">
                    <span>Actual Expenses</span>
                    <div className="budget-workflow-graph-track">
                      <div
                        className="budget-workflow-graph-bar budget-workflow-graph-bar-warning"
                        style={{
                          width: `${Math.min(
                            100,
                            setupVsActualSummary.actualExpenseTotal > 0
                              ? (setupVsActualSummary.actualExpenseTotal / Math.max(setupVsActualSummary.setupExpenseTotal, setupVsActualSummary.actualExpenseTotal, 1)) * 100
                              : 0,
                          )}%`,
                        }}
                      />
                    </div>
                    <strong>{formatCurrency(setupVsActualSummary.actualExpenseTotal)}</strong>
                  </div>
                </article>

                <article className="budget-workflow-ai-card">
                  <h3>Top Variance Graph</h3>
                  {topVarianceRows.length === 0 ? (
                    <p className="psychometric-section-note">Enter actual values to visualize top variances.</p>
                  ) : (
                    <div className="budget-workflow-variance-chart">
                      {topVarianceRows.map((item) => (
                        <div key={item.id} className="budget-workflow-variance-row">
                          <span>{item.label}</span>
                          <div className="budget-workflow-graph-track">
                            <div
                              className={`budget-workflow-graph-bar ${item.variance >= 0 ? 'budget-workflow-graph-bar-warning' : 'budget-workflow-graph-bar-setup'}`}
                              style={{
                                width: `${maxVarianceMagnitude > 0 ? (item.magnitude / maxVarianceMagnitude) * 100 : 0}%`,
                              }}
                            />
                          </div>
                          <strong>{formatSignedCurrency(item.variance)}</strong>
                        </div>
                      ))}
                    </div>
                  )}
                </article>

                <article className="budget-workflow-ai-card">
                  <h3>Impact of Income and Expense Variance</h3>
                  <p className="psychometric-section-note">
                    Target versus actual impact on Credit Health Score and Wealth Building Score.
                  </p>
                  <ul className="psychometric-breakdown-list">
                    <li>
                      <span>Income Variance</span>
                      <strong>{formatSignedCurrency(scoreVarianceImpact.incomeVariance)}</strong>
                    </li>
                    <li>
                      <span>Expense Variance</span>
                      <strong>{formatSignedCurrency(scoreVarianceImpact.expenseVariance)}</strong>
                    </li>
                    <li>
                      <span>Net Cashflow Variance</span>
                      <strong>{formatSignedCurrency(scoreVarianceImpact.netVariance)}</strong>
                    </li>
                    <li>
                      <span>Overall Direction</span>
                      <strong>{scoreVarianceImpact.status}</strong>
                    </li>
                  </ul>
                  <div>
                    <strong>Credit Health Score</strong>
                    <p className="psychometric-section-note">{scoreVarianceImpact.creditHealthImpact}</p>
                  </div>
                  <div>
                    <strong>Wealth Building Score</strong>
                    <p className="psychometric-section-note">{scoreVarianceImpact.wealthBuildingImpact}</p>
                  </div>
                </article>
              </div>
            </article>
          ) : null}
        </div>

        <aside className="budget-dashboard-side">
          <article className="psychometric-panel psychometric-sticky-panel">
            <span className="psychometric-panel-kicker">Setup Snapshot</span>
            <h2>{savedSetup.length > 0 ? 'Saved Setup' : 'Draft Setup'}</h2>
            <ul className="psychometric-breakdown-list">
              <li>
                <span>Period Covered</span>
                <strong>{periodStart && periodEnd ? `${periodStart} to ${periodEnd}` : 'Not set'}</strong>
              </li>
              <li>
                <span>Income Setup</span>
                <strong>{formatCurrency(budgetSetupTotals.incomeTotal)}</strong>
              </li>
              <li>
                <span>Expense Setup</span>
                <strong>{formatCurrency(budgetSetupTotals.expenseTotal)}</strong>
              </li>
            </ul>
          </article>

          <article className="psychometric-panel psychometric-sticky-panel">
            <span className="psychometric-panel-kicker">Variance Control</span>
            <h2>{savedSetup.length > 0 ? 'Ready for Tracking' : 'Waiting for Save Setup'}</h2>
            <p className="psychometric-section-note">
              Enter actual values in Step 3 to activate variance analytics, explanation notes, AI recommendations,
              and graphs.
            </p>
          </article>
        </aside>
      </section>
    </div>
  );
}
