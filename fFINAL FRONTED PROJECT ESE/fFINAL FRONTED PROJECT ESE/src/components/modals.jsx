import { useId, useState } from 'react';
import {
  ArrowDownRight,
  ArrowUpRight,
  BadgeIndianRupee,
  Briefcase,
  CalendarClock,
  FileText,
  HandCoins,
  Landmark,
  Mail,
  PieChart,
  Receipt,
  Repeat,
  Target,
  UserPlus,
  Users,
  Wallet,
  WifiOff,
} from 'lucide-react';
import { post, put } from '../lib/api.js';
import { useApp } from '../lib/store.js';
import { addDaysToDate, inr, localDate } from '../lib/format.js';
import {
  BUDGET_COLORS,
  FREQUENCIES,
  GOAL_COLORS,
  PAYMENT_METHODS,
  VENDOR_CATEGORIES,
  categoriesFor,
  categoryColor,
} from '../lib/constants.js';
import {
  Banner,
  Button,
  CheckRow,
  Field,
  FormError,
  Input,
  Modal,
  MoneyInput,
  Select,
  Textarea,
} from './ui.jsx';

/* --------------------------------------------------------------------------
   Shared helpers
   -------------------------------------------------------------------------- */

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

function toAmount(value) {
  const text = String(value ?? '').trim();
  if (!text) return NaN;
  const numeric = Number(text);
  if (!Number.isFinite(numeric)) return NaN;
  return Math.round(numeric * 100) / 100;
}

function useSubmit(onClose) {
  const { toast, refresh } = useApp();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const run = async (action, successMessage) => {
    if (busy) return;
    setError('');
    setBusy(true);
    try {
      const result = await action();
      if (successMessage) {
        toast(typeof successMessage === 'function' ? successMessage(result) : successMessage, 'success');
      }
      await refresh();
      onClose?.();
    } catch (err) {
      setError(err?.message || 'Something went wrong. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  return { error, setError, busy, run };
}

function todayOf(workspace) {
  return workspace?.today || localDate();
}

function FormModal({
  title,
  subtitle,
  icon,
  tone,
  size,
  onClose,
  onSubmit,
  busy,
  error,
  submitLabel = 'Save',
  cancelLabel = 'Cancel',
  submitDisabled = false,
  footNote,
  children,
}) {
  const formId = useId();
  return (
    <Modal
      open
      onClose={busy ? () => {} : onClose}
      title={title}
      subtitle={subtitle}
      icon={icon}
      tone={tone}
      size={size}
      footer={
        <>
          {footNote ? <span className="foot-note">{footNote}</span> : null}
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            {cancelLabel}
          </Button>
          <Button type="submit" form={formId} loading={busy} disabled={submitDisabled}>
            {submitLabel}
          </Button>
        </>
      }
    >
      <form id={formId} className="stack-sm" style={{ gap: 14 }} onSubmit={onSubmit} noValidate>
        {error ? <FormError>{error}</FormError> : null}
        {children}
      </form>
    </Modal>
  );
}

function ColorSwatches({ colors, value, onChange, label = 'Colour' }) {
  return (
    <div className="color-swatches" role="group" aria-label={label}>
      {colors.map(color => (
        <button
          key={color}
          type="button"
          className={`color-swatch${value.toLowerCase() === color.toLowerCase() ? ' active' : ''}`}
          style={{ background: color }}
          aria-label={`Colour ${color}`}
          aria-pressed={value.toLowerCase() === color.toLowerCase()}
          onClick={() => onChange(color)}
        />
      ))}
    </div>
  );
}

/* --------------------------------------------------------------------------
   Transactions & income
   -------------------------------------------------------------------------- */

export function TransactionModal({ onClose, initial }) {
  const { mode, workspace } = useApp();
  const today = todayOf(workspace);
  const editing = Boolean(initial?.id);
  const [type, setType] = useState(initial?.type || 'expense');
  const categories = categoriesFor(mode, type);
  const [category, setCategory] = useState(() => {
    if (initial?.category && categories.some(item => item.name === initial.category)) return initial.category;
    return categories[0].name;
  });
  const [amount, setAmount] = useState(
    initial?.amount !== undefined && initial?.amount !== null ? String(initial.amount) : ''
  );
  const [description, setDescription] = useState(initial?.description || '');
  const [date, setDate] = useState(initial?.date || today);
  const [paymentMethod, setPaymentMethod] = useState(
    initial?.paymentMethod || (mode === 'business' ? 'Bank Transfer' : 'UPI')
  );
  const [reference, setReference] = useState(initial?.reference || '');
  const [notes, setNotes] = useState(initial?.notes || '');
  const { error, setError, busy, run } = useSubmit(onClose);

  const changeType = next => {
    if (next === type) return;
    setType(next);
    const nextCategories = categoriesFor(mode, next);
    setCategory(prev => (nextCategories.some(item => item.name === prev) ? prev : nextCategories[0].name));
  };

  const submit = event => {
    event.preventDefault();
    const value = toAmount(amount);
    if (!(value > 0)) return setError('Enter an amount greater than zero.');
    if (!description.trim()) return setError('Add a short description so you can recognise this entry later.');
    if (!date) return setError('Choose a date for this transaction.');
    const payload = {
      mode,
      type,
      amount: value,
      category,
      description: description.trim(),
      date,
      paymentMethod,
      reference: reference.trim() || null,
      notes: notes.trim(),
    };
    run(
      () => (editing ? put(`/api/transactions/${initial.id}`, payload) : post('/api/transactions', payload)),
      editing ? 'Transaction updated.' : 'Transaction added.'
    );
  };

  return (
    <FormModal
      title={editing ? 'Edit transaction' : 'Add transaction'}
      subtitle={
        mode === 'business'
          ? 'Record revenue or an operating expense in your business ledger.'
          : 'Record money coming in or going out of your personal budget.'
      }
      icon={editing ? FileText : ArrowDownRight}
      tone={type === 'income' ? 'tone-green' : 'tone-amber'}
      onClose={onClose}
      onSubmit={submit}
      busy={busy}
      error={error}
      submitLabel={editing ? 'Save changes' : 'Add transaction'}
    >
      <Field label="Type" htmlFor="tx-type">
        <div className="segmented" role="group" aria-label="Transaction type" id="tx-type">
          <button
            type="button"
            className={type === 'expense' ? 'active' : ''}
            aria-pressed={type === 'expense'}
            onClick={() => changeType('expense')}
          >
            <ArrowDownRight size={14} /> {mode === 'business' ? 'Expense' : 'Money out'}
          </button>
          <button
            type="button"
            className={type === 'income' ? 'active' : ''}
            aria-pressed={type === 'income'}
            onClick={() => changeType('income')}
          >
            <ArrowUpRight size={14} /> {mode === 'business' ? 'Revenue' : 'Money in'}
          </button>
        </div>
      </Field>

      <div className="form-grid">
        <Field label="Amount" htmlFor="tx-amount">
          <MoneyInput id="tx-amount" value={amount} onChange={setAmount} placeholder="0" autoFocus />
        </Field>
        <Field label="Category" htmlFor="tx-category">
          <Select id="tx-category" value={category} onChange={event => setCategory(event.target.value)}>
            {categories.map(item => (
              <option key={item.name} value={item.name}>
                {item.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Description" htmlFor="tx-description" className="span-2">
          <Input
            id="tx-description"
            type="text"
            maxLength={200}
            placeholder={type === 'income' ? 'e.g. Freelance design project' : 'e.g. Grocery run at BigBasket'}
            value={description}
            onChange={event => setDescription(event.target.value)}
          />
        </Field>
        <Field label="Date" htmlFor="tx-date">
          <Input id="tx-date" type="date" value={date} onChange={event => setDate(event.target.value)} />
        </Field>
        <Field label="Payment method" htmlFor="tx-method">
          <Select id="tx-method" value={paymentMethod} onChange={event => setPaymentMethod(event.target.value)}>
            {PAYMENT_METHODS.map(method => (
              <option key={method} value={method}>
                {method}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Reference" htmlFor="tx-reference" optional className="span-2">
          <Input
            id="tx-reference"
            type="text"
            maxLength={140}
            placeholder="UTR, UPI ref or receipt number"
            value={reference}
            onChange={event => setReference(event.target.value)}
          />
        </Field>
        <Field label="Notes" htmlFor="tx-notes" optional className="span-2">
          <Textarea
            id="tx-notes"
            maxLength={500}
            rows={2}
            placeholder="Anything worth remembering about this entry"
            value={notes}
            onChange={event => setNotes(event.target.value)}
          />
        </Field>
      </div>
    </FormModal>
  );
}

export function IncomeModal({ onClose, initial }) {
  const { workspace } = useApp();
  const editing = Boolean(initial?.id);
  const categories = categoriesFor('personal', 'income');
  const [name, setName] = useState(initial?.name || '');
  const [category, setCategory] = useState(initial?.category || 'Salary');
  const [amount, setAmount] = useState(initial ? String(initial.amount) : '');
  const [creditDay, setCreditDay] = useState(String(initial?.creditDay || 1));
  const { error, setError, busy, run } = useSubmit(onClose);

  const submit = event => {
    event.preventDefault();
    if (name.trim().length < 2) return setError('Give this income source a name (at least 2 characters).');
    const value = toAmount(amount);
    if (!(value > 0)) return setError('Enter the expected monthly amount.');
    const day = Number(creditDay);
    if (!Number.isInteger(day) || day < 1 || day > 31) return setError('Credit day must be between 1 and 31.');
    const payload = { name: name.trim(), category, amount: value, creditDay: day };
    run(
      () => (editing ? put(`/api/income/${initial.id}`, payload) : post('/api/income', payload)),
      editing ? 'Income source updated.' : 'Income source added.'
    );
  };

  return (
    <FormModal
      title={editing ? 'Edit income source' : 'Add income source'}
      subtitle="Planned income is counted each month from the month you add it. Daily allowances update automatically."
      icon={Landmark}
      tone="tone-green"
      onClose={onClose}
      onSubmit={submit}
      busy={busy}
      error={error}
      submitLabel={editing ? 'Save changes' : 'Add income source'}
    >
      <div className="form-grid">
        <Field label="Source name" htmlFor="income-name" className="span-2">
          <Input
            id="income-name"
            type="text"
            maxLength={120}
            placeholder="e.g. TechNova salary, Freelance clients"
            autoFocus
            value={name}
            onChange={event => setName(event.target.value)}
          />
        </Field>
        <Field label="Category" htmlFor="income-category">
          <Select id="income-category" value={category} onChange={event => setCategory(event.target.value)}>
            {categories.map(item => (
              <option key={item.name} value={item.name}>
                {item.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Monthly amount" htmlFor="income-amount">
          <MoneyInput id="income-amount" value={amount} onChange={setAmount} placeholder="0" />
        </Field>
        <Field
          label="Expected credit day"
          htmlFor="income-day"
          hint="Used as a reminder of when this income usually arrives. Day 29–31 rolls with shorter months."
        >
          <Select id="income-day" value={creditDay} onChange={event => setCreditDay(event.target.value)}>
            {Array.from({ length: 31 }, (_, index) => index + 1).map(day => (
              <option key={day} value={day}>
                Day {day} of the month
              </option>
            ))}
          </Select>
        </Field>
      </div>
      {!editing && workspace?.personal?.incomeSources?.length === 0 ? (
        <Banner tone="info" icon={PieChart}>
          Your first salary source becomes your planned monthly income. Extra one-off income can be added from
          Income &amp; Expenses without double counting salary.
        </Banner>
      ) : null}
    </FormModal>
  );
}

/* --------------------------------------------------------------------------
   Budgets, goals & recurring bills
   -------------------------------------------------------------------------- */

export function BudgetModal({ onClose, initial }) {
  const { mode } = useApp();
  const editing = Boolean(initial?.id);
  const categories = categoriesFor(mode, 'expense');
  const [category, setCategory] = useState(initial?.category || categories[0].name);
  const [monthlyLimit, setMonthlyLimit] = useState(
    initial && initial.monthlyLimit ? String(initial.monthlyLimit) : ''
  );
  const [isFixed, setIsFixed] = useState(Boolean(initial?.isFixed));
  const [color, setColor] = useState(initial?.color || categoryColor(initial?.category || categories[0].name));
  const { error, setError, busy, run } = useSubmit(onClose);

  const changeCategory = next => {
    setCategory(next);
    if (!editing) setColor(categoryColor(next));
  };

  const submit = event => {
    event.preventDefault();
    const value = Number(String(monthlyLimit || '0').trim() || 0);
    if (!Number.isFinite(value) || value < 0) return setError('Enter a valid monthly limit (zero is allowed).');
    const payload = {
      mode,
      category,
      monthlyLimit: Math.round(value * 100) / 100,
      isFixed,
      color,
    };
    run(() => put('/api/budgets', payload), editing ? 'Budget updated.' : 'Budget saved.');
  };

  return (
    <FormModal
      title={editing ? 'Edit budget' : 'Set category budget'}
      subtitle={
        mode === 'personal'
          ? 'Budgets cap monthly spending by category and feed the “watch” alerts.'
          : 'Budgets track operating spend against a monthly limit for each expense category.'
      }
      icon={PieChart}
      tone="tone-violet"
      onClose={onClose}
      onSubmit={submit}
      busy={busy}
      error={error}
      submitLabel={editing ? 'Save budget' : 'Save budget'}
    >
      <div className="form-grid">
        <Field label="Category" htmlFor="budget-category" hint={editing ? 'Category is fixed for an existing budget.' : undefined}>
          <Select
            id="budget-category"
            value={category}
            disabled={editing}
            onChange={event => changeCategory(event.target.value)}
          >
            {categories.map(item => (
              <option key={item.name} value={item.name}>
                {item.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Monthly limit" htmlFor="budget-limit">
          <MoneyInput id="budget-limit" value={monthlyLimit} onChange={setMonthlyLimit} placeholder="0" autoFocus />
        </Field>
        <Field label="Colour" className="span-2">
          <ColorSwatches colors={BUDGET_COLORS} value={color} onChange={setColor} label="Budget colour" />
        </Field>
      </div>
      <div>
        <CheckRow checked={isFixed} onChange={setIsFixed}>
          <b>Fixed / committed expense</b>
          <div className="hint" style={{ marginTop: 2 }}>
            In Personal Mode, fixed categories (rent, electricity, education…) are treated as mandatory obligations
            and excluded from daily flexible spending. Leave unticked for flexible categories like food or shopping.
          </div>
        </CheckRow>
      </div>
    </FormModal>
  );
}

export function GoalModal({ onClose, initial }) {
  const { workspace } = useApp();
  const today = todayOf(workspace);
  const editing = Boolean(initial?.id);
  const [name, setName] = useState(initial?.name || '');
  const [targetAmount, setTargetAmount] = useState(initial ? String(initial.targetAmount) : '');
  const [savedAmount, setSavedAmount] = useState(initial ? String(initial.savedAmount || 0) : '0');
  const [monthlyContribution, setMonthlyContribution] = useState(
    initial && initial.monthlyContribution ? String(initial.monthlyContribution) : ''
  );
  const [targetDate, setTargetDate] = useState(initial?.targetDate || '');
  const [color, setColor] = useState(initial?.color || GOAL_COLORS[0]);
  const { error, setError, busy, run } = useSubmit(onClose);

  const submit = event => {
    event.preventDefault();
    if (name.trim().length < 2) return setError('Name your savings goal (at least 2 characters).');
    const target = toAmount(targetAmount);
    if (!(target > 0)) return setError('Enter a target amount greater than zero.');
    const saved = Number(String(savedAmount || '0').trim() || 0);
    if (!Number.isFinite(saved) || saved < 0) return setError('Amount already saved cannot be negative.');
    const monthly = Number(String(monthlyContribution || '0').trim() || 0);
    if (!Number.isFinite(monthly) || monthly < 0) return setError('Monthly contribution cannot be negative.');
    if (targetDate && targetDate < today) return setError('Target date cannot be in the past.');
    const payload = {
      name: name.trim(),
      targetAmount: target,
      savedAmount: Math.round(saved * 100) / 100,
      monthlyContribution: Math.round(monthly * 100) / 100,
      targetDate: targetDate || null,
      color,
    };
    run(
      () => (editing ? put(`/api/goals/${initial.id}`, payload) : post('/api/goals', payload)),
      editing ? 'Goal updated.' : 'Savings goal created.'
    );
  };

  return (
    <FormModal
      title={editing ? 'Edit savings goal' : 'New savings goal'}
      subtitle="Monthly contributions are ring-fenced from your flexible spending budget."
      icon={Target}
      tone="tone-green"
      onClose={onClose}
      onSubmit={submit}
      busy={busy}
      error={error}
      submitLabel={editing ? 'Save goal' : 'Create goal'}
    >
      <div className="form-grid">
        <Field label="Goal name" htmlFor="goal-name" className="span-2">
          <Input
            id="goal-name"
            type="text"
            maxLength={120}
            placeholder="e.g. Emergency fund, Laptop upgrade, Goa trip"
            autoFocus
            value={name}
            onChange={event => setName(event.target.value)}
          />
        </Field>
        <Field label="Target amount" htmlFor="goal-target">
          <MoneyInput id="goal-target" value={targetAmount} onChange={setTargetAmount} placeholder="0" />
        </Field>
        <Field label="Already saved" htmlFor="goal-saved">
          <MoneyInput id="goal-saved" value={savedAmount} onChange={setSavedAmount} placeholder="0" />
        </Field>
        <Field label="Monthly contribution" htmlFor="goal-monthly" hint="Set zero if you only add funds manually.">
          <MoneyInput id="goal-monthly" value={monthlyContribution} onChange={setMonthlyContribution} placeholder="0" />
        </Field>
        <Field label="Target date" htmlFor="goal-date" optional hint="Leave empty for an open-ended goal.">
          <Input
            id="goal-date"
            type="date"
            min={today}
            value={targetDate}
            onChange={event => setTargetDate(event.target.value)}
          />
        </Field>
        <Field label="Colour" className="span-2">
          <ColorSwatches colors={GOAL_COLORS} value={color} onChange={setColor} label="Goal colour" />
        </Field>
      </div>
    </FormModal>
  );
}

export function FundsModal({ onClose, goal }) {
  const [amount, setAmount] = useState('');
  const { error, setError, busy, run } = useSubmit(onClose);
  const remaining = Math.max(0, Number(goal.targetAmount) - Number(goal.savedAmount || 0));

  const submit = event => {
    event.preventDefault();
    const value = toAmount(amount);
    if (!(value > 0)) return setError('Enter an amount greater than zero.');
    run(() => post(`/api/goals/${goal.id}/funds`, { amount: value }), `Added ${inr(value)} to ${goal.name}.`);
  };

  return (
    <FormModal
      title={`Add funds to ${goal.name}`}
      subtitle={`${inr(goal.savedAmount)} saved of ${inr(goal.targetAmount)}${remaining > 0 ? ` — ${inr(remaining)} remaining` : ' — goal achieved'}`}
      icon={BadgeIndianRupee}
      tone="tone-green"
      onClose={onClose}
      onSubmit={submit}
      busy={busy}
      error={error}
      submitLabel="Add funds"
      size="sm"
    >
      <Field label="Amount to add" htmlFor="funds-amount" hint="Any amount above zero is welcome; there is no upper cap beyond your own plan.">
        <MoneyInput id="funds-amount" value={amount} onChange={setAmount} placeholder="0" autoFocus />
      </Field>
    </FormModal>
  );
}

export function BillModal({ onClose, initial }) {
  const { mode, workspace } = useApp();
  const today = todayOf(workspace);
  const editing = Boolean(initial?.id);
  const categories = categoriesFor(mode, 'expense');
  const [name, setName] = useState(initial?.name || '');
  const [amount, setAmount] = useState(initial ? String(initial.amount) : '');
  const [category, setCategory] = useState(
    initial?.category && categories.some(item => item.name === initial.category)
      ? initial.category
      : mode === 'business'
        ? 'Utilities'
        : 'Electricity'
  );
  const [nextDueDate, setNextDueDate] = useState(initial?.nextDueDate || today);
  const [frequency, setFrequency] = useState(initial?.frequency || 'monthly');
  const [autoPay, setAutoPay] = useState(Boolean(initial?.autoPay));
  const { error, setError, busy, run } = useSubmit(onClose);

  const submit = event => {
    event.preventDefault();
    if (name.trim().length < 2) return setError('Give this bill a name (at least 2 characters).');
    const value = toAmount(amount);
    if (!(value > 0)) return setError('Enter the bill amount.');
    if (!nextDueDate) return setError('Choose the next due date.');
    const payload = {
      mode,
      name: name.trim(),
      amount: value,
      category,
      nextDueDate,
      frequency,
      autoPay,
    };
    run(
      () => (editing ? put(`/api/bills/${initial.id}`, payload) : post('/api/bills', payload)),
      editing ? 'Bill updated.' : 'Recurring bill added.'
    );
  };

  return (
    <FormModal
      title={editing ? 'Edit recurring bill' : 'Add recurring bill'}
      subtitle="Bills appear in upcoming obligations and trigger reminders before their due date."
      icon={Repeat}
      tone="tone-amber"
      onClose={onClose}
      onSubmit={submit}
      busy={busy}
      error={error}
      submitLabel={editing ? 'Save bill' : 'Add bill'}
    >
      <div className="form-grid">
        <Field label="Bill name" htmlFor="bill-name" className="span-2">
          <Input
            id="bill-name"
            type="text"
            maxLength={120}
            placeholder="e.g. Electricity bill, Office internet"
            autoFocus
            value={name}
            onChange={event => setName(event.target.value)}
          />
        </Field>
        <Field label="Amount" htmlFor="bill-amount">
          <MoneyInput id="bill-amount" value={amount} onChange={setAmount} placeholder="0" />
        </Field>
        <Field label="Category" htmlFor="bill-category">
          <Select id="bill-category" value={category} onChange={event => setCategory(event.target.value)}>
            {categories.map(item => (
              <option key={item.name} value={item.name}>
                {item.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Next due date" htmlFor="bill-due">
          <Input
            id="bill-due"
            type="date"
            value={nextDueDate}
            onChange={event => setNextDueDate(event.target.value)}
          />
        </Field>
        <Field label="Repeats" htmlFor="bill-frequency">
          <Select id="bill-frequency" value={frequency} onChange={event => setFrequency(event.target.value)}>
            {FREQUENCIES.map(item => (
              <option key={item.value} value={item.value}>
                {item.label}
              </option>
            ))}
          </Select>
        </Field>
      </div>
      <CheckRow checked={autoPay} onChange={setAutoPay}>
        <b>Auto-pay enabled</b>
        <div className="hint" style={{ marginTop: 2 }}>
          When you mark this bill paid, the generated transaction uses <b>Auto Debit</b> as its payment method.
        </div>
      </CheckRow>
    </FormModal>
  );
}

/* --------------------------------------------------------------------------
   Business: clients, vendors, invoices, vendor bills
   -------------------------------------------------------------------------- */

export function ClientModal({ onClose, initial }) {
  const editing = Boolean(initial?.id);
  const [name, setName] = useState(initial?.name || '');
  const [company, setCompany] = useState(initial?.company || '');
  const [email, setEmail] = useState(initial?.email || '');
  const [phone, setPhone] = useState(initial?.phone || '');
  const [notes, setNotes] = useState(initial?.notes || '');
  const { error, setError, busy, run } = useSubmit(onClose);

  const submit = event => {
    event.preventDefault();
    if (name.trim().length < 2) return setError('Enter the client name (at least 2 characters).');
    if (email.trim() && !EMAIL_RE.test(email.trim())) return setError('Enter a valid email address or leave it blank.');
    const payload = {
      name: name.trim(),
      company: company.trim(),
      email: email.trim(),
      phone: phone.trim(),
      notes: notes.trim(),
    };
    run(
      () => (editing ? put(`/api/clients/${initial.id}`, payload) : post('/api/clients', payload)),
      editing ? 'Client updated.' : 'Client added.'
    );
  };

  return (
    <FormModal
      title={editing ? 'Edit client' : 'Add client'}
      subtitle="Clients hold your invoices, payment history and outstanding balance."
      icon={UserPlus}
      tone="tone-violet"
      onClose={onClose}
      onSubmit={submit}
      busy={busy}
      error={error}
      submitLabel={editing ? 'Save client' : 'Add client'}
    >
      <div className="form-grid">
        <Field label="Contact name" htmlFor="client-name">
          <Input
            id="client-name"
            type="text"
            maxLength={120}
            placeholder="e.g. Ananya Mehta"
            autoFocus
            value={name}
            onChange={event => setName(event.target.value)}
          />
        </Field>
        <Field label="Company" htmlFor="client-company" optional>
          <Input
            id="client-company"
            type="text"
            maxLength={140}
            placeholder="e.g. Nexa Retail LLP"
            value={company}
            onChange={event => setCompany(event.target.value)}
          />
        </Field>
        <Field label="Email" htmlFor="client-email" optional>
          <Input
            id="client-email"
            type="email"
            maxLength={160}
            placeholder="billing@client.com"
            value={email}
            onChange={event => setEmail(event.target.value)}
          />
        </Field>
        <Field label="Phone" htmlFor="client-phone" optional>
          <Input
            id="client-phone"
            type="tel"
            maxLength={40}
            placeholder="+91 98765 43210"
            value={phone}
            onChange={event => setPhone(event.target.value)}
          />
        </Field>
        <Field label="Notes" htmlFor="client-notes" optional className="span-2">
          <Textarea
            id="client-notes"
            rows={2}
            maxLength={1000}
            placeholder="Billing terms, GST details, point of contact…"
            value={notes}
            onChange={event => setNotes(event.target.value)}
          />
        </Field>
      </div>
    </FormModal>
  );
}

export function VendorModal({ onClose, initial }) {
  const editing = Boolean(initial?.id);
  const [name, setName] = useState(initial?.name || '');
  const [category, setCategory] = useState(initial?.category || 'General');
  const [email, setEmail] = useState(initial?.email || '');
  const [phone, setPhone] = useState(initial?.phone || '');
  const [notes, setNotes] = useState(initial?.notes || '');
  const { error, setError, busy, run } = useSubmit(onClose);

  const submit = event => {
    event.preventDefault();
    if (name.trim().length < 2) return setError('Enter the vendor name (at least 2 characters).');
    if (email.trim() && !EMAIL_RE.test(email.trim())) return setError('Enter a valid email address or leave it blank.');
    const payload = {
      name: name.trim(),
      category,
      email: email.trim(),
      phone: phone.trim(),
      notes: notes.trim(),
    };
    run(
      () => (editing ? put(`/api/vendors/${initial.id}`, payload) : post('/api/vendors', payload)),
      editing ? 'Vendor updated.' : 'Vendor added.'
    );
  };

  return (
    <FormModal
      title={editing ? 'Edit vendor' : 'Add vendor'}
      subtitle="Vendors are the suppliers you raise bills and pay advances to."
      icon={Briefcase}
      tone="tone-blue"
      onClose={onClose}
      onSubmit={submit}
      busy={busy}
      error={error}
      submitLabel={editing ? 'Save vendor' : 'Add vendor'}
    >
      <div className="form-grid">
        <Field label="Vendor name" htmlFor="vendor-name">
          <Input
            id="vendor-name"
            type="text"
            maxLength={120}
            placeholder="e.g. Shree Traders"
            autoFocus
            value={name}
            onChange={event => setName(event.target.value)}
          />
        </Field>
        <Field label="Vendor type" htmlFor="vendor-category">
          <Select id="vendor-category" value={category} onChange={event => setCategory(event.target.value)}>
            {VENDOR_CATEGORIES.map(item => (
              <option key={item} value={item}>
                {item}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Email" htmlFor="vendor-email" optional>
          <Input
            id="vendor-email"
            type="email"
            maxLength={160}
            placeholder="accounts@vendor.com"
            value={email}
            onChange={event => setEmail(event.target.value)}
          />
        </Field>
        <Field label="Phone" htmlFor="vendor-phone" optional>
          <Input
            id="vendor-phone"
            type="tel"
            maxLength={40}
            placeholder="+91 98765 43210"
            value={phone}
            onChange={event => setPhone(event.target.value)}
          />
        </Field>
        <Field label="Notes" htmlFor="vendor-notes" optional className="span-2">
          <Textarea
            id="vendor-notes"
            rows={2}
            maxLength={1000}
            placeholder="Payment terms, account details, contact person…"
            value={notes}
            onChange={event => setNotes(event.target.value)}
          />
        </Field>
      </div>
    </FormModal>
  );
}

export function InvoiceModal({ onClose, initial, clients = [], defaultClientId }) {
  const { workspace } = useApp();
  const today = todayOf(workspace);
  const editing = Boolean(initial?.id);
  const [clientId, setClientId] = useState(
    initial?.clientId || defaultClientId || clients[0]?.id || ''
  );
  const [invoiceNumber, setInvoiceNumber] = useState(initial?.invoiceNumber || '');
  const [amount, setAmount] = useState(initial ? String(initial.amount) : '');
  const [issueDate, setIssueDate] = useState(initial?.issueDate || today);
  const [dueDate, setDueDate] = useState(initial?.dueDate || addDaysToDate(today, 14));
  const [notes, setNotes] = useState(initial?.notes || '');
  const { error, setError, busy, run } = useSubmit(onClose);
  const noClients = !editing && clients.length === 0;

  const changeIssueDate = value => {
    setIssueDate(value);
    if (value && dueDate && dueDate < value) setDueDate(addDaysToDate(value, 14));
  };

  const submit = event => {
    event.preventDefault();
    if (!editing && !clientId) return setError('Choose a client. Add one from the Clients page first.');
    const value = toAmount(amount);
    if (!(value > 0)) return setError('Enter an invoice amount greater than zero.');
    if (!issueDate || !dueDate) return setError('Choose both the issue date and due date.');
    if (dueDate < issueDate) return setError('Due date cannot be before the issue date.');
    const number = invoiceNumber.trim();
    const notesValue = notes.trim();
    const action = editing
      ? () =>
          put(`/api/invoices/${initial.id}`, {
            invoiceNumber: number || initial.invoiceNumber,
            amount: value,
            issueDate,
            dueDate,
            notes: notesValue,
          })
      : () =>
          post('/api/invoices', {
            clientId,
            ...(number ? { invoiceNumber: number } : {}),
            amount: value,
            issueDate,
            dueDate,
            notes: notesValue,
          });
    run(action, editing ? 'Invoice updated.' : 'Invoice created.');
  };

  return (
    <FormModal
      title={editing ? `Edit invoice ${initial.invoiceNumber}` : 'New invoice'}
      subtitle={
        editing
          ? 'Update the amount, dates or notes. Recorded payments are never deleted by an edit.'
          : 'Leave the invoice number blank to let FinSight generate the next number automatically.'
      }
      icon={FileText}
      tone="tone-green"
      onClose={onClose}
      onSubmit={submit}
      busy={busy}
      error={error}
      submitLabel={editing ? 'Save invoice' : 'Create invoice'}
      submitDisabled={noClients}
    >
      {noClients ? (
        <Banner tone="warning">
          You need at least one client before raising an invoice. Close this dialog and add a client from the Clients
          page first.
        </Banner>
      ) : null}
      <div className="form-grid">
        <Field label="Client" htmlFor="invoice-client" hint={editing ? 'The client cannot be changed after creation.' : undefined}>
          <Select
            id="invoice-client"
            value={clientId}
            disabled={editing || noClients}
            onChange={event => setClientId(event.target.value)}
          >
            {editing ? (
              <option value={initial.clientId}>{initial.clientName || initial.clientId}</option>
            ) : (
              <>
                {clients.length === 0 ? <option value="">No clients yet</option> : null}
                {clients.map(client => (
                  <option key={client.id} value={client.id}>
                    {client.company ? `${client.name} · ${client.company}` : client.name}
                  </option>
                ))}
              </>
            )}
          </Select>
        </Field>
        <Field label="Invoice number" htmlFor="invoice-number" optional={!editing} hint={editing ? 'Must stay unique.' : 'Auto-generated when left blank.'}>
          <Input
            id="invoice-number"
            type="text"
            maxLength={40}
            placeholder="e.g. INV-2026-014"
            value={invoiceNumber}
            onChange={event => setInvoiceNumber(event.target.value)}
          />
        </Field>
        <Field label="Amount" htmlFor="invoice-amount">
          <MoneyInput id="invoice-amount" value={amount} onChange={setAmount} placeholder="0" autoFocus={!noClients} />
        </Field>
        <Field label="Issue date" htmlFor="invoice-issue">
          <Input
            id="invoice-issue"
            type="date"
            value={issueDate}
            onChange={event => changeIssueDate(event.target.value)}
          />
        </Field>
        <Field label="Due date" htmlFor="invoice-due">
          <Input
            id="invoice-due"
            type="date"
            min={issueDate || undefined}
            value={dueDate}
            onChange={event => setDueDate(event.target.value)}
          />
        </Field>
        <Field label="Notes" htmlFor="invoice-notes" optional className="span-2">
          <Textarea
            id="invoice-notes"
            rows={2}
            maxLength={1000}
            placeholder="Scope of work, payment terms, PO number…"
            value={notes}
            onChange={event => setNotes(event.target.value)}
          />
        </Field>
      </div>
    </FormModal>
  );
}

export function VendorBillModal({ onClose, initial, vendors = [] }) {
  const { workspace } = useApp();
  const today = todayOf(workspace);
  const editing = Boolean(initial?.id);
  const categories = categoriesFor('business', 'expense');
  const [vendorId, setVendorId] = useState(initial?.vendorId || vendors[0]?.id || '');
  const [billNumber, setBillNumber] = useState(initial?.billNumber || '');
  const [category, setCategory] = useState(
    initial?.category && categories.some(item => item.name === initial.category)
      ? initial.category
      : 'Vendor Payments'
  );
  const [amount, setAmount] = useState(initial ? String(initial.amount) : '');
  const [issueDate, setIssueDate] = useState(initial?.issueDate || today);
  const [dueDate, setDueDate] = useState(initial?.dueDate || addDaysToDate(today, 14));
  const [notes, setNotes] = useState(initial?.notes || '');
  const { error, setError, busy, run } = useSubmit(onClose);
  const noVendors = !editing && vendors.length === 0;

  const changeIssueDate = value => {
    setIssueDate(value);
    if (value && dueDate && dueDate < value) setDueDate(addDaysToDate(value, 14));
  };

  const submit = event => {
    event.preventDefault();
    if (!editing && !vendorId) return setError('Choose a vendor. Add one from the Vendor Bills page first.');
    const value = toAmount(amount);
    if (!(value > 0)) return setError('Enter a bill amount greater than zero.');
    if (!issueDate || !dueDate) return setError('Choose both the issue date and due date.');
    if (dueDate < issueDate) return setError('Due date cannot be before the issue date.');
    const number = billNumber.trim();
    const notesValue = notes.trim();
    const action = editing
      ? () =>
          put(`/api/vendor-bills/${initial.id}`, {
            billNumber: number || initial.billNumber,
            category,
            amount: value,
            issueDate,
            dueDate,
            notes: notesValue,
          })
      : () =>
          post('/api/vendor-bills', {
            vendorId,
            ...(number ? { billNumber: number } : {}),
            category,
            amount: value,
            issueDate,
            dueDate,
            notes: notesValue,
          });
    run(action, editing ? 'Vendor bill updated.' : 'Vendor bill recorded.');
  };

  return (
    <FormModal
      title={editing ? `Edit vendor bill ${initial.billNumber}` : 'New vendor bill'}
      subtitle={
        editing
          ? 'Update the bill details. Recorded payments are kept for your audit trail.'
          : 'Track what you owe a vendor. Leave the bill number blank to auto-generate one.'
      }
      icon={Receipt}
      tone="tone-blue"
      onClose={onClose}
      onSubmit={submit}
      busy={busy}
      error={error}
      submitLabel={editing ? 'Save bill' : 'Record vendor bill'}
      submitDisabled={noVendors}
    >
      {noVendors ? (
        <Banner tone="warning">
          You need at least one vendor before recording a vendor bill. Close this dialog and add a vendor from the
          Vendor Bills page first.
        </Banner>
      ) : null}
      <div className="form-grid">
        <Field label="Vendor" htmlFor="bill-vendor" hint={editing ? 'The vendor cannot be changed after creation.' : undefined}>
          <Select
            id="bill-vendor"
            value={vendorId}
            disabled={editing || noVendors}
            onChange={event => setVendorId(event.target.value)}
          >
            {editing ? (
              <option value={initial.vendorId}>{initial.vendorName || initial.vendorId}</option>
            ) : (
              <>
                {vendors.length === 0 ? <option value="">No vendors yet</option> : null}
                {vendors.map(vendor => (
                  <option key={vendor.id} value={vendor.id}>
                    {vendor.name}
                  </option>
                ))}
              </>
            )}
          </Select>
        </Field>
        <Field label="Bill number" htmlFor="bill-number" optional={!editing} hint={editing ? 'Must stay unique.' : 'Auto-generated when left blank.'}>
          <Input
            id="bill-number"
            type="text"
            maxLength={40}
            placeholder="e.g. BILL-2026-014"
            value={billNumber}
            onChange={event => setBillNumber(event.target.value)}
          />
        </Field>
        <Field label="Category" htmlFor="bill-category">
          <Select id="bill-category" value={category} onChange={event => setCategory(event.target.value)}>
            {categories.map(item => (
              <option key={item.name} value={item.name}>
                {item.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Amount" htmlFor="vendor-bill-amount">
          <MoneyInput
            id="vendor-bill-amount"
            value={amount}
            onChange={setAmount}
            placeholder="0"
            autoFocus={!noVendors}
          />
        </Field>
        <Field label="Issue date" htmlFor="vendor-bill-issue">
          <Input
            id="vendor-bill-issue"
            type="date"
            value={issueDate}
            onChange={event => changeIssueDate(event.target.value)}
          />
        </Field>
        <Field label="Due date" htmlFor="vendor-bill-due">
          <Input
            id="vendor-bill-due"
            type="date"
            min={issueDate || undefined}
            value={dueDate}
            onChange={event => setDueDate(event.target.value)}
          />
        </Field>
        <Field label="Notes" htmlFor="vendor-bill-notes" optional className="span-2">
          <Textarea
            id="vendor-bill-notes"
            rows={2}
            maxLength={1000}
            placeholder="PO number, goods received note, credit terms…"
            value={notes}
            onChange={event => setNotes(event.target.value)}
          />
        </Field>
      </div>
    </FormModal>
  );
}

/* --------------------------------------------------------------------------
   Payments against invoices / vendor bills
   -------------------------------------------------------------------------- */

function PaymentModalBase({ kind, document: doc, onClose }) {
  const { workspace } = useApp();
  const today = todayOf(workspace);
  const isInvoice = kind === 'invoice';
  const number = isInvoice ? doc.invoiceNumber : doc.billNumber;
  const party = isInvoice ? doc.clientName || 'Client' : doc.vendorName || 'Vendor';
  const remaining = Number(doc.remainingAmount) || 0;
  const [amount, setAmount] = useState(String(remaining));
  const [paymentDate, setPaymentDate] = useState(today);
  const [method, setMethod] = useState('Bank Transfer');
  const [reference, setReference] = useState('');
  const [paymentKind, setPaymentKind] = useState('regular');
  const [expectedSettlementDate, setExpectedSettlementDate] = useState(addDaysToDate(today, 30));
  const [notes, setNotes] = useState('');
  const { error, setError, busy, run } = useSubmit(onClose);

  const submit = event => {
    event.preventDefault();
    const value = toAmount(amount);
    if (!(value > 0)) return setError('Enter a payment amount greater than zero.');
    if (value > remaining + 0.005) {
      return setError(
        `Payment cannot exceed the remaining balance of ${inr(remaining)}. Lower the amount to ${inr(remaining)} or less.`
      );
    }
    if (!paymentDate) return setError('Choose the payment date.');
    const payload = {
      amount: value,
      paymentDate,
      method,
      reference: reference.trim() || null,
      notes: notes.trim(),
    };
    if (paymentKind === 'advance') {
      payload.kind = 'advance';
      payload.expectedSettlementDate = expectedSettlementDate || null;
    }
    run(
      () =>
        post(isInvoice ? `/api/invoices/${doc.id}/payments` : `/api/vendor-bills/${doc.id}/payments`, payload),
      result => {
        if (result?.advanceId) return `Advance recorded against ${number}.`;
        if (result?.fullyPaid) {
          return isInvoice ? `${number} is now fully paid.` : `${number} is now settled in full.`;
        }
        return `Payment recorded. ${inr(result?.remainingAmount ?? Math.max(0, remaining - value))} remains on ${number}.`;
      }
    );
  };

  return (
    <FormModal
      title={isInvoice ? 'Record payment received' : 'Record vendor payment'}
      subtitle={`${isInvoice ? 'Invoice' : 'Bill'} ${number} · ${party} · ${inr(remaining)} outstanding`}
      icon={isInvoice ? BadgeIndianRupee : Wallet}
      tone={isInvoice ? 'tone-green' : 'tone-blue'}
      onClose={onClose}
      onSubmit={submit}
      busy={busy}
      error={error}
      submitLabel={isInvoice ? 'Record payment' : 'Record payment'}
    >
      <div className="form-grid">
        <Field label="Amount" htmlFor="pay-amount" hint={`Maximum ${inr(remaining)}.`}>
          <MoneyInput id="pay-amount" value={amount} onChange={setAmount} placeholder="0" autoFocus />
        </Field>
        <Field label="Payment date" htmlFor="pay-date">
          <Input
            id="pay-date"
            type="date"
            value={paymentDate}
            onChange={event => setPaymentDate(event.target.value)}
          />
        </Field>
        <Field label="Method" htmlFor="pay-method">
          <Select id="pay-method" value={method} onChange={event => setMethod(event.target.value)}>
            {PAYMENT_METHODS.map(item => (
              <option key={item} value={item}>
                {item}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Payment type" htmlFor="pay-kind">
          <Select id="pay-kind" value={paymentKind} onChange={event => setPaymentKind(event.target.value)}>
            <option value="regular">
              {paymentKind === 'regular' && isInvoice ? 'Payment received' : 'Payment'}{' '}
              {isInvoice ? '(partial or final)' : '(part payment or full)'}
            </option>
            <option value="advance">{isInvoice ? 'Advance received' : 'Advance paid'}</option>
          </Select>
        </Field>
        {paymentKind === 'advance' ? (
          <Field
            label="Expected settlement date"
            htmlFor="pay-settlement"
            optional
            hint="When you expect the remaining balance to be settled. Defaults to the due date."
            className="span-2"
          >
            <Input
              id="pay-settlement"
              type="date"
              value={expectedSettlementDate}
              onChange={event => setExpectedSettlementDate(event.target.value)}
            />
          </Field>
        ) : (
          <Field label="Reference" htmlFor="pay-reference" optional className="span-2">
            <Input
              id="pay-reference"
              type="text"
              maxLength={140}
              placeholder="UTR, cheque number or gateway reference"
              value={reference}
              onChange={event => setReference(event.target.value)}
            />
          </Field>
        )}
        {paymentKind === 'advance' ? (
          <Field label="Reference" htmlFor="pay-reference-advance" optional className="span-2">
            <Input
              id="pay-reference-advance"
              type="text"
              maxLength={140}
              placeholder="UTR, cheque number or gateway reference"
              value={reference}
              onChange={event => setReference(event.target.value)}
            />
          </Field>
        ) : null}
        <Field label="Notes" htmlFor="pay-notes" optional className="span-2">
          <Textarea
            id="pay-notes"
            rows={2}
            maxLength={500}
            placeholder="Anything to remember about this payment"
            value={notes}
            onChange={event => setNotes(event.target.value)}
          />
        </Field>
      </div>
      {paymentKind === 'advance' ? (
        <Banner tone="info">
          This payment is tagged as an advance. The full amount is adjusted against {number} now, and any excess beyond
          the remaining balance stays unavailable until you apply it from the Advances page.
        </Banner>
      ) : null}
    </FormModal>
  );
}

export function InvoicePaymentModal({ onClose, invoice }) {
  return <PaymentModalBase kind="invoice" document={invoice} onClose={onClose} />;
}

export function BillPaymentModal({ onClose, bill }) {
  return <PaymentModalBase kind="bill" document={bill} onClose={onClose} />;
}

/* --------------------------------------------------------------------------
   Advances
   -------------------------------------------------------------------------- */

export function AdvanceModal({
  onClose,
  clients = [],
  vendors = [],
  invoices = [],
  bills = [],
  defaultPartyId = '',
  defaultDirection = 'received',
}) {
  const { workspace } = useApp();
  const today = todayOf(workspace);
  const [direction, setDirection] = useState(defaultDirection === 'paid' ? 'paid' : 'received');
  const [partyId, setPartyId] = useState(defaultPartyId || '');
  const [docId, setDocId] = useState('');
  const [amount, setAmount] = useState('');
  const [paymentDate, setPaymentDate] = useState(today);
  const [method, setMethod] = useState('Bank Transfer');
  const [reference, setReference] = useState('');
  const [expectedSettlementDate, setExpectedSettlementDate] = useState(addDaysToDate(today, 30));
  const [notes, setNotes] = useState('');
  const { error, setError, busy, run } = useSubmit(onClose);

  const isReceived = direction === 'received';
  const parties = isReceived ? clients : vendors;
  const openDocs = isReceived
    ? invoices.filter(row => row.clientId === partyId && row.remainingAmount > 0)
    : bills.filter(row => row.vendorId === partyId && row.remainingAmount > 0);
  const selectedDoc = openDocs.find(row => row.id === docId) || null;

  const changeDirection = next => {
    setDirection(next);
    setPartyId('');
    setDocId('');
  };

  const changeParty = next => {
    setPartyId(next);
    setDocId('');
  };

  const submit = event => {
    event.preventDefault();
    if (!partyId) {
      return setError(isReceived ? 'Choose the client who paid the advance.' : 'Choose the vendor you paid the advance to.');
    }
    const value = toAmount(amount);
    if (!(value > 0)) return setError('Enter an advance amount greater than zero.');
    if (!paymentDate) return setError('Choose the payment date.');
    if (selectedDoc && value > selectedDoc.remainingAmount + 0.005) {
      return setError(
        `The linked document only has ${inr(selectedDoc.remainingAmount)} outstanding. Lower the amount, or leave the document unlinked to keep the extra as an open advance.`
      );
    }
    const payload = {
      direction,
      partyId,
      amount: value,
      paymentDate,
      method,
      reference: reference.trim() || null,
      expectedSettlementDate: expectedSettlementDate || null,
      notes: notes.trim(),
    };
    if (selectedDoc) {
      if (isReceived) payload.invoiceId = selectedDoc.id;
      else payload.billId = selectedDoc.id;
    }
    run(
      () => post('/api/advances', payload),
      selectedDoc
        ? `Advance recorded and applied to ${isReceived ? selectedDoc.invoiceNumber : selectedDoc.billNumber}.`
        : 'Advance recorded. Apply it to a document whenever you are ready.'
    );
  };

  return (
    <FormModal
      title="Record an advance"
      subtitle="Advances are payments made before or alongside an invoice or vendor bill. Link a document to apply it now, or leave it open to apply later."
      icon={HandCoins}
      tone="tone-violet"
      onClose={onClose}
      onSubmit={submit}
      busy={busy}
      error={error}
      submitLabel={selectedDoc ? 'Record & apply advance' : 'Record advance'}
      submitDisabled={parties.length === 0}
    >
      <Field label="Direction" htmlFor="advance-direction">
        <div className="segmented" role="group" aria-label="Advance direction" id="advance-direction">
          <button
            type="button"
            className={isReceived ? 'active' : ''}
            aria-pressed={isReceived}
            onClick={() => changeDirection('received')}
          >
            <ArrowDownRight size={14} /> Received from client
          </button>
          <button
            type="button"
            className={!isReceived ? 'active' : ''}
            aria-pressed={!isReceived}
            onClick={() => changeDirection('paid')}
          >
            <ArrowUpRight size={14} /> Paid to vendor
          </button>
        </div>
      </Field>

      {parties.length === 0 ? (
        <Banner tone="warning">
          {isReceived
            ? 'Add a client first from the Clients page to record an advance received.'
            : 'Add a vendor first from the Vendor Bills page to record an advance paid.'}
        </Banner>
      ) : null}

      <div className="form-grid">
        <Field label={isReceived ? 'Client' : 'Vendor'} htmlFor="advance-party">
          <Select id="advance-party" value={partyId} disabled={parties.length === 0} onChange={event => changeParty(event.target.value)}>
            <option value="">{isReceived ? 'Select a client…' : 'Select a vendor…'}</option>
            {parties.map(party => (
              <option key={party.id} value={party.id}>
                {party.company ? `${party.name} · ${party.company}` : party.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Amount" htmlFor="advance-amount">
          <MoneyInput id="advance-amount" value={amount} onChange={setAmount} placeholder="0" />
        </Field>
        <Field
          label={isReceived ? 'Apply to invoice' : 'Apply to vendor bill'}
          htmlFor="advance-doc"
          optional
          hint={
            partyId && openDocs.length === 0
              ? 'No open documents for this party — the advance will stay open.'
              : 'Choose a document to apply the advance immediately.'
          }
          className="span-2"
        >
          <Select
            id="advance-doc"
            value={docId}
            disabled={!partyId || openDocs.length === 0}
            onChange={event => setDocId(event.target.value)}
          >
            <option value="">Keep as an open advance</option>
            {openDocs.map(row => (
              <option key={row.id} value={row.id}>
                {isReceived ? row.invoiceNumber : row.billNumber} · {inr(row.remainingAmount)} outstanding
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Payment date" htmlFor="advance-date">
          <Input
            id="advance-date"
            type="date"
            value={paymentDate}
            onChange={event => setPaymentDate(event.target.value)}
          />
        </Field>
        <Field label="Method" htmlFor="advance-method">
          <Select id="advance-method" value={method} onChange={event => setMethod(event.target.value)}>
            {PAYMENT_METHODS.map(item => (
              <option key={item} value={item}>
                {item}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Reference" htmlFor="advance-reference" optional>
          <Input
            id="advance-reference"
            type="text"
            maxLength={140}
            placeholder="UTR, cheque or receipt reference"
            value={reference}
            onChange={event => setReference(event.target.value)}
          />
        </Field>
        <Field
          label="Expected settlement date"
          htmlFor="advance-settlement"
          optional
          hint="When the advance is expected to be adjusted."
        >
          <Input
            id="advance-settlement"
            type="date"
            value={expectedSettlementDate}
            onChange={event => setExpectedSettlementDate(event.target.value)}
          />
        </Field>
      </div>

      {selectedDoc ? (
        <Banner tone="info">
          {inr(amount || 0)} will be applied immediately to {isReceived ? selectedDoc.invoiceNumber : selectedDoc.billNumber}{' '}
          ({inr(selectedDoc.remainingAmount)} outstanding). The advance is marked settled automatically.
        </Banner>
      ) : (
        <Banner tone="neutral">
          An open advance is recorded as {isReceived ? 'income' : 'an expense'} now. You can apply it to any open
          {isReceived ? ' invoice for this client' : ' vendor bill for this vendor'} from the Advances page.
        </Banner>
      )}
    </FormModal>
  );
}

export function ApplyAdvanceModal({ onClose, advance, invoices = [], bills = [] }) {
  const isReceived = advance.direction === 'received';
  const candidates = isReceived
    ? invoices.filter(
        row =>
          row.clientId === advance.partyId &&
          row.remainingAmount > 0 &&
          (!advance.linkedInvoiceId || row.id === advance.linkedInvoiceId)
      )
    : bills.filter(
        row =>
          row.vendorId === advance.partyId &&
          row.remainingAmount > 0 &&
          (!advance.linkedBillId || row.id === advance.linkedBillId)
      );

  const initialDoc = candidates[0] || null;
  const initialAmount = initialDoc
    ? Math.min(Number(advance.remainingAmount) || 0, Number(initialDoc.remainingAmount) || 0)
    : 0;
  const [docId, setDocId] = useState(initialDoc?.id || '');
  const [amount, setAmount] = useState(initialDoc ? String(Math.round(initialAmount * 100) / 100) : '');
  const { error, setError, busy, run } = useSubmit(onClose);

  const selected = candidates.find(row => row.id === docId) || null;
  const maxApply = selected
    ? Math.min(Number(advance.remainingAmount) || 0, Number(selected.remainingAmount) || 0)
    : 0;

  const changeDoc = next => {
    setDocId(next);
    const doc = candidates.find(row => row.id === next);
    if (doc) {
      const nextMax = Math.min(Number(advance.remainingAmount) || 0, Number(doc.remainingAmount) || 0);
      setAmount(String(Math.round(nextMax * 100) / 100));
    } else {
      setAmount('');
    }
  };

  const submit = event => {
    event.preventDefault();
    if (!selected) return setError(isReceived ? 'Choose an invoice to apply this advance to.' : 'Choose a vendor bill to apply this advance to.');
    const value = toAmount(amount);
    if (!(value > 0)) return setError('Enter an amount greater than zero.');
    if (value > maxApply + 0.005) {
      return setError(`You can apply at most ${inr(maxApply)} to this document.`);
    }
    const payload = { amount: value };
    if (isReceived) payload.invoiceId = selected.id;
    else payload.billId = selected.id;
    run(() => post(`/api/advances/${advance.id}/apply`, payload), 'Advance applied.');
  };

  if (candidates.length === 0) {
    return (
      <Modal
        open
        onClose={onClose}
        title="Nothing to apply this advance to"
        subtitle={`${advance.partyName} · ${inr(advance.remainingAmount)} available`}
        icon={HandCoins}
        tone="tone-amber"
        footer={
          <Button variant="secondary" onClick={onClose}>
            Close
          </Button>
        }
      >
        <Banner tone="warning">
          {isReceived
            ? 'This client has no open invoice that can take this advance right now. Raise an invoice first, then apply the advance.'
            : 'This vendor has no open bill that can take this advance right now. Record a vendor bill first, then apply the advance.'}
        </Banner>
      </Modal>
    );
  }

  return (
    <FormModal
      title="Apply advance"
      subtitle={`${advance.partyName} · ${inr(advance.remainingAmount)} available to apply`}
      icon={HandCoins}
      tone="tone-violet"
      onClose={onClose}
      onSubmit={submit}
      busy={busy}
      error={error}
      submitLabel="Apply advance"
    >
      <div className="form-grid">
        <Field label={isReceived ? 'Invoice' : 'Vendor bill'} htmlFor="apply-doc" className="span-2">
          <Select id="apply-doc" value={docId} onChange={event => changeDoc(event.target.value)}>
            {candidates.map(row => (
              <option key={row.id} value={row.id}>
                {isReceived ? row.invoiceNumber : row.billNumber} · {inr(row.remainingAmount)} outstanding
              </option>
            ))}
          </Select>
        </Field>
        <Field
          label="Amount to apply"
          htmlFor="apply-amount"
          hint={selected ? `Up to ${inr(maxApply)} can be applied to this document.` : undefined}
          className="span-2"
        >
          <MoneyInput id="apply-amount" value={amount} onChange={setAmount} placeholder="0" autoFocus />
        </Field>
      </div>
      <Banner tone="info" icon={CalendarClock}>
        Applying moves value from the advance onto {selected ? (isReceived ? selected.invoiceNumber : selected.billNumber) : 'the document'}.
        Any unapplied balance stays available on the advance.
      </Banner>
    </FormModal>
  );
}

/* --------------------------------------------------------------------------
   Gmail disconnect
   -------------------------------------------------------------------------- */

export function GmailDisconnectModal({ onClose, gmail }) {
  const { mode } = useApp();
  const [deleteData, setDeleteData] = useState(true);
  const [deleteImported, setDeleteImported] = useState(false);
  const { error, busy, run } = useSubmit(onClose);

  const submit = event => {
    event.preventDefault();
    run(
      () => post('/api/gmail/disconnect', { mode, deleteData, deleteImported }),
      result => {
        const bits = ['Gmail disconnected.'];
        if (result?.deletedMail) bits.push(`${result.deletedMail} synced email record(s) deleted.`);
        if (result?.deletedTransactions) bits.push(`${result.deletedTransactions} imported transaction(s) deleted.`);
        return bits.join(' ');
      }
    );
  };

  return (
    <FormModal
      title="Disconnect Gmail?"
      subtitle={gmail?.email ? `Connected as ${gmail.email}` : 'Remove the Gmail connection for this workspace.'}
      icon={WifiOff}
      tone="tone-amber"
      onClose={onClose}
      onSubmit={submit}
      busy={busy}
      error={error}
      submitLabel="Disconnect Gmail"
      cancelLabel="Keep connected"
    >
      <Banner tone="warning">
        We will revoke the stored token and stop syncing this workspace. Only facts extracted from emails are stored —
        never full mailboxes.
      </Banner>
      <div className="stack-sm">
        <CheckRow checked={deleteData} onChange={setDeleteData}>
          <b>Delete Gmail-synced email records</b>
          <div className="hint" style={{ marginTop: 2 }}>
            Removes the extracted email facts and review queue for this workspace. Imported transactions are kept
            unless you tick the next option.
          </div>
        </CheckRow>
        <CheckRow checked={deleteImported} onChange={setDeleteImported}>
          <b>Also delete transactions imported from Gmail</b>
          <div className="hint" style={{ marginTop: 2 }}>
            Permanently removes ledger transactions whose source is Gmail. This cannot be undone.
          </div>
        </CheckRow>
      </div>
    </FormModal>
  );
}
