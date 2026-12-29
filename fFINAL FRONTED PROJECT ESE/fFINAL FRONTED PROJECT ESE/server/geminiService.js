import { GoogleGenAI, Type } from '@google/genai';
import { buildCashflowForecast } from './finance/forecast.js';
let aiClient = null;
function getGenAI() {
  if (!aiClient) {
    const apiKey = process.env.GEMINI_API_KEY;
    if (apiKey) {
      aiClient = new GoogleGenAI({
        apiKey,
        httpOptions: {
          headers: {
            'User-Agent': 'aistudio-build'
          }
        }
      });
    }
  }
  return aiClient;
}
// Dual-model fallback wrapper for high resilience
async function generateContentWithFallback(params) {
  const ai = getGenAI();
  if (!ai) throw new Error('GEMINI_API_KEY not configured');
  // Try gemini-2.5-flash first for rapid, highly available response
  try {
    return await ai.models.generateContent({
      model: 'gemini-2.5-flash',
      contents: params.contents,
      config: params.config
    });
  } catch (err) {
    console.warn('Primary model error, retrying with gemini-2.5-flash-lite:', err?.message || err);
    return await ai.models.generateContent({
      model: 'gemini-2.5-flash-lite',
      contents: params.contents,
      config: params.config
    });
  }
}
function localDateKey(date) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: process.env.APP_TIME_ZONE || 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const value = type => parts.find(part => part.type === type)?.value;
  return `${value('year')}-${value('month')}-${value('day')}`;
}

function heuristicParse(text, today) {
  // Prefer explicit currency markers, then common transaction verbs. This avoids
  // mistaking dates such as "2 days ago" for the transaction amount.
  const currencyMatch = text.match(/(?:₹|rs\.?|inr|\$|usd)\s*([0-9][0-9,]*(?:\.[0-9]{1,2})?)|([0-9][0-9,]*(?:\.[0-9]{1,2})?)\s*(?:rupees?|rs\.?|inr|dollars?)/i);
  const verbMatch = text.match(/\b(?:spent|paid|received|earned|salary|cost|worth)\s+(?:of\s+)?(?:₹|rs\.?|inr|\$|usd)?\s*([0-9][0-9,]*(?:\.[0-9]{1,2})?)/i);
  const amountText = currencyMatch?.[1] || currencyMatch?.[2] || verbMatch?.[1] || '';
  const amount = amountText ? Number(amountText.replace(/,/g, '')) : 0;
  const isIncome = /(salary|paycheck|income|dividend|deposit|bonus|freelance)/i.test(text);
  let category = isIncome ? 'Salary & Income' : 'Food & Dining';
  if (/grocery|groceries|supermarket|trader joe|whole foods|costco|safeway|aldi/i.test(text)) {
    category = 'Groceries';
  } else if (/rent|mortgage|apartment|landlord/i.test(text)) {
    category = 'Housing';
  } else if (/uber|lyft|gas|fuel|chevron|shell|subway|metro|parking|train/i.test(text)) {
    category = 'Transportation';
  } else if (/electric|water|power|wifi|internet|att|verizon|tmobile/i.test(text)) {
    category = 'Utilities';
  } else if (/netflix|spotify|hulu|disney|cinema|movie|game|steam/i.test(text)) {
    category = 'Entertainment';
  } else if (/gym|fitness|doctor|dentist|pharmacy|cvs|walgreens|health/i.test(text)) {
    category = 'Health & Fitness';
  } else if (/amazon|clothes|shoes|target|shopping|store|retail/i.test(text)) {
    category = 'Shopping';
  } else if (/flight|airline|hotel|airbnb|vacation|trip/i.test(text)) {
    category = 'Travel';
  }
  let date = today;
  if (/yesterday/i.test(text)) {
    const d = new Date();
    d.setDate(d.getDate() - 1);
    date = localDateKey(d);
  }
  let desc = text.replace(/(?:paid|spent|bought|received|got|for|\$?\d+(?:\.\d{1,2})?|yesterday|today)/gi, ' ').replace(/\s+/g, ' ').trim();
  if (!desc || desc.length < 3) {
    desc = text.trim();
  }
  desc = desc.charAt(0).toUpperCase() + desc.slice(1);
  return {
    description: desc || (isIncome ? 'Income deposit' : 'Expense payment'),
    amount,
    type: isIncome ? 'income' : 'expense',
    category,
    date,
    paymentMethod: 'Credit Card',
    notes: 'Parsed from user entry',
    tags: [category.toLowerCase().replace(/[^a-z0-9]/g, '')],
    confidence: amount > 0 ? 0.85 : 0.35,
    reasoning: amount > 0
      ? `Extracted ₹${amount.toFixed(2)} for ${category} based on context.`
      : 'The amount was not clear. Please review the transaction and enter the correct amount before saving.'
  };
}
export async function parseExpenseInput(text, image) {
  const ai = getGenAI();
  const today = localDateKey(new Date());
  if (!ai) {
    return heuristicParse(text, today);
  }
  const prompt = `You are an expert financial expense parser. Extract the transaction details from the user's input (text and/or receipt image).
Current Date: ${today}.
If a relative date like "yesterday", "last Friday", or "2 days ago" is mentioned, calculate the exact YYYY-MM-DD date based on Current Date. If no date is given, use ${today}.
Identify:
1. Short concise description (e.g., "Trader Joe's Groceries" or "Dinner at Olive Garden")
2. Amount (numeric value only, positive float)
3. Type: either "income" or "expense"
4. Category: Must be exactly one of: "Housing", "Food & Dining", "Groceries", "Transportation", "Utilities", "Entertainment", "Shopping", "Health & Fitness", "Personal Care", "Education", "Travel", "Salary & Income", "Investments", "Other"
5. Payment Method: e.g. "Credit Card", "Apple Pay", "Debit Card", "Bank Transfer", "Cash"
6. Tags: 1-3 lowercase keywords (e.g. ["groceries", "organic"])
7. Confidence: number between 0.0 and 1.0
8. Reasoning: brief explanation of why this was categorized and amount extracted`;
  const parts = [];
  if (image && image.base64) {
    parts.push({
      inlineData: {
        mimeType: image.mimeType || 'image/jpeg',
        data: image.base64
      }
    });
  }
  parts.push({
    text: `${prompt}\n\nUser Input: "${text}"`
  });
  try {
    const response = await generateContentWithFallback({
      contents: parts.length === 1 ? parts[0].text : {
        parts
      },
      config: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            description: {
              type: Type.STRING
            },
            amount: {
              type: Type.NUMBER
            },
            type: {
              type: Type.STRING,
              enum: ['income', 'expense']
            },
            category: {
              type: Type.STRING,
              enum: ['Housing', 'Food & Dining', 'Groceries', 'Transportation', 'Utilities', 'Entertainment', 'Shopping', 'Health & Fitness', 'Personal Care', 'Education', 'Travel', 'Salary & Income', 'Investments', 'Other']
            },
            date: {
              type: Type.STRING
            },
            paymentMethod: {
              type: Type.STRING
            },
            notes: {
              type: Type.STRING
            },
            tags: {
              type: Type.ARRAY,
              items: {
                type: Type.STRING
              }
            },
            confidence: {
              type: Type.NUMBER
            },
            reasoning: {
              type: Type.STRING
            }
          },
          required: ['description', 'amount', 'type', 'category', 'date', 'confidence']
        }
      }
    });
    const parsed = JSON.parse(response.text || '{}');
    return {
      description: parsed.description || 'Transaction',
      amount: Math.abs(Number(parsed.amount) || 0),
      type: parsed.type === 'income' ? 'income' : 'expense',
      category: parsed.category || 'Other',
      date: parsed.date || today,
      paymentMethod: parsed.paymentMethod || 'Credit Card',
      notes: parsed.notes || '',
      tags: parsed.tags || [],
      confidence: parsed.confidence || 0.9,
      reasoning: parsed.reasoning || ''
    };
  } catch (error) {
    console.error('Gemini parseExpense error:', error);
    return heuristicParse(text, today);
  }
}
export async function generateSpendingInsights(transactions, budgets, goals, recurring) {
  const ai = getGenAI();
  const currentMonth = localDateKey(new Date()).slice(0, 7);
  const monthTransactions = transactions.filter(transaction =>
    typeof transaction.date === 'string' && transaction.date.startsWith(currentMonth)
  );
  const totalIncome = monthTransactions
    .filter(transaction => transaction.type === 'income')
    .reduce((sum, transaction) => sum + transaction.amount, 0);
  const totalExpense = monthTransactions
    .filter(transaction => transaction.type === 'expense')
    .reduce((sum, transaction) => sum + transaction.amount, 0);
  const netSavings = totalIncome - totalExpense;
  const savingsRate = totalIncome > 0 ? Math.round((netSavings / totalIncome) * 100) : 0;
  const estimatedHealthScore = totalIncome > 0
    ? Math.max(0, Math.min(100, Math.round(50 + savingsRate / 2)))
    : totalExpense > 0 ? 10 : 0;

  if (monthTransactions.length === 0) {
    return {
      healthScore: null,
      summary: 'There is not enough activity this month to estimate your financial health. Add your income and expenses to build a useful picture.',
      insights: [],
      alerts: [],
    };
  }

  // Useful deterministic fallback when Gemini is not configured or unavailable.
  if (!ai) {
    const recurringTotal = recurring.reduce((sum, bill) => sum + bill.amount, 0);
    return {
      healthScore: estimatedHealthScore,
      summary: `This month you recorded ₹${totalIncome.toFixed(2)} in income and ₹${totalExpense.toFixed(2)} in expenses, leaving a net balance of ₹${netSavings.toFixed(2)}. Your recorded savings rate is ${savingsRate}%.`,
      insights: [
        {
          id: 'ins-cashflow',
          title: netSavings >= 0 ? 'Positive monthly cash flow' : 'Monthly spending is above income',
          description: `Your current month's net cash flow is ₹${netSavings.toFixed(2)}.`,
          type: netSavings >= 0 ? 'success' : 'warning',
          impact: 'high',
          actionableStep: netSavings >= 0
            ? 'Review your planned savings target and set aside the amount you can maintain consistently.'
            : 'Review non-essential expenses and adjust your plan before making additional purchases.',
        },
        ...(recurring.length > 0 ? [{
          id: 'ins-recurring',
          title: 'Review recurring commitments',
          description: `You have ${recurring.length} recurring bills totalling ₹${recurringTotal.toFixed(2)} per billing cycle.`,
          type: 'tip',
          impact: 'medium',
          actionableStep: 'Review each recurring bill and remove services you no longer use.',
        }] : []),
      ],
      alerts: totalExpense > totalIncome && totalIncome > 0
        ? ['Your recorded expenses are higher than your income this month.']
        : [],
    };
  }

  const categorySpent = {};
  for (const transaction of monthTransactions) {
    if (transaction.type === 'expense') {
      categorySpent[transaction.category] = (categorySpent[transaction.category] || 0) + transaction.amount;
    }
  }

  const prompt = `You are a careful personal financial planner. Analyze the user's current-month financial activity.

Current month: ${currentMonth}
Financial Overview:
- Total Income: ₹${totalIncome.toFixed(2)}
- Total Expenses: ₹${totalExpense.toFixed(2)}
- Net Cash Flow: ₹${netSavings.toFixed(2)}
- Savings Rate: ${savingsRate}%
- Category spending against monthly limits:
${budgets.map(budget => `  * ${budget.category}: Spent ₹${(categorySpent[budget.category] || 0).toFixed(2)} / Limit ₹${budget.monthlyLimit.toFixed(2)}`).join('\n')}
- Savings Goals:
${goals.map(goal => `  * ${goal.name}: ₹${goal.currentAmount} / ₹${goal.targetAmount} due ${goal.targetDate || 'not set'}`).join('\n')}
- Recurring Bills:
${recurring.map(bill => `  * ${bill.name}: ₹${bill.amount} (${bill.frequency})`).join('\n')}
- Recent Transactions:
${monthTransactions.slice(0, 10).map(transaction => `  * [${transaction.date}] ${transaction.description} (₹${transaction.amount} ${transaction.type} - ${transaction.category})`).join('\n')}

Generate:
1. A financial health score (integer 1-100) based on the actual information available.
2. An executive summary of 2-3 concise sentences.
3. Three to five useful recommendations grounded in the supplied data. Do not invent savings amounts.
4. Alerts for categories at or above 90% of their monthly limit, or meaningful overspending risk.
If there is insufficient data, say so instead of guessing.`;

  try {
    const response = await generateContentWithFallback({
      contents: prompt,
      config: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            healthScore: { type: Type.INTEGER },
            summary: { type: Type.STRING },
            insights: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  title: { type: Type.STRING },
                  description: { type: Type.STRING },
                  type: { type: Type.STRING, enum: ['warning', 'tip', 'success', 'anomaly'] },
                  impact: { type: Type.STRING, enum: ['high', 'medium', 'low'] },
                  potentialSavings: { type: Type.NUMBER },
                  actionableStep: { type: Type.STRING },
                },
                required: ['title', 'description', 'type', 'impact', 'actionableStep'],
              },
            },
            alerts: { type: Type.ARRAY, items: { type: Type.STRING } },
          },
          required: ['healthScore', 'summary', 'insights', 'alerts'],
        },
      },
    });
    const parsed = JSON.parse(response.text || '{}');
    const score = Number(parsed.healthScore);
    return {
      healthScore: Number.isFinite(score) ? Math.max(0, Math.min(100, Math.round(score))) : estimatedHealthScore,
      summary: parsed.summary || 'The current-month financial review is complete.',
      insights: Array.isArray(parsed.insights)
        ? parsed.insights.map((insight, index) => ({ ...insight, id: `ai-ins-${index + 1}` }))
        : [],
      alerts: Array.isArray(parsed.alerts) ? parsed.alerts : [],
    };
  } catch (error) {
    console.error('Gemini spending insights error:', error);
    return {
      healthScore: estimatedHealthScore,
      summary: `This month your net cash flow is ₹${netSavings.toFixed(2)} and your recorded savings rate is ${savingsRate}%. The AI service was unavailable, so this is a basic calculation rather than a personalized AI audit.`,
      insights: [],
      alerts: totalExpense > totalIncome && totalIncome > 0
        ? ['Your recorded expenses are higher than your income this month.']
        : [],
    };
  }
}
export async function askFinancialAdvisor(userQuery, history, contextData) {
  const ai = getGenAI();
  const totalIncome = contextData.transactions.filter(t => t.type === 'income').reduce((sum, t) => sum + t.amount, 0);
  const totalExpense = contextData.transactions.filter(t => t.type === 'expense').reduce((sum, t) => sum + t.amount, 0);
  const netSavings = totalIncome - totalExpense;
  const categoryTotals = {};
  const currentMonth = localDateKey(new Date()).slice(0, 7);
  const currentMonthTransactions = contextData.transactions.filter(transaction => transaction.date?.startsWith(currentMonth));
  const monthIncome = currentMonthTransactions
    .filter(transaction => transaction.type === 'income')
    .reduce((sum, transaction) => sum + transaction.amount, 0);
  const monthExpense = currentMonthTransactions
    .filter(transaction => transaction.type === 'expense')
    .reduce((sum, transaction) => sum + transaction.amount, 0);
  const monthFlexibleSpent = currentMonthTransactions
    .filter(transaction => transaction.type === 'expense' && !transaction.isFixedExpense)
    .reduce((sum, transaction) => sum + transaction.amount, 0);
  contextData.transactions
    .filter(transaction => transaction.type === 'expense' && transaction.date?.startsWith(currentMonth))
    .forEach(transaction => {
      categoryTotals[transaction.category] = (categoryTotals[transaction.category] || 0) + transaction.amount;
    });
  const salaryPlan = contextData.salaryPlan || {};
  const fixedExpenses = Array.isArray(salaryPlan.fixed_expenses) ? salaryPlan.fixed_expenses : [];
  const fixedExpenseTotal = fixedExpenses.reduce((sum, expense) => sum + (Number(expense.amount) || 0), 0);
  const flexibleBudget = Math.max(0, (Number(salaryPlan.monthly_salary) || 0) - fixedExpenseTotal - (Number(salaryPlan.savings_target) || 0));
  const remainingFlexibleBudget = Math.max(0, flexibleBudget - monthFlexibleSpent);
  if (!ai) {
    const rankedCategories = Object.entries(categoryTotals).sort((a, b) => b[1] - a[1]);
    const largestCategory = rankedCategories[0];
    const activitySummary = currentMonthTransactions.length
      ? `This month you recorded ₹${monthIncome.toFixed(2)} in income and ₹${monthExpense.toFixed(2)} in expenses.`
      : 'You have not recorded any transactions this month yet.';
    const categorySummary = largestCategory
      ? `Your largest recorded expense category this month is ${largestCategory[0]} at ₹${largestCategory[1].toFixed(2)}.`
      : 'There is not enough category activity to identify a leading expense category.';

    return {
      answer: `${activitySummary}\n\n${categorySummary}\n\nAcross all loaded records, income is ₹${totalIncome.toFixed(2)}, expenses are ₹${totalExpense.toFixed(2)} and net cash flow is ₹${netSavings.toFixed(2)}. Your current-month flexible budget remaining is ₹${remainingFlexibleBudget.toFixed(2)}. Add GEMINI_API_KEY to enable conversational AI recommendations.`,
      suggestedQuestions: ['How much of my flexible budget is left?', 'Which expense category is highest this month?', 'How do my recurring bills affect my budget?']
    };
  }
  const systemInstruction = `You are the "AI Finance Tracker Advisor", an elite personal financial advisor and wealth strategist embedded directly inside the user's budget tracking software.
You have real-time, authoritative access to the user's exact ledger:
- Current Total Recorded Income: ₹${totalIncome.toFixed(2)}
- Current Total Recorded Expenses: ₹${totalExpense.toFixed(2)}
- Net Savings: ₹${netSavings.toFixed(2)}
- Current-month income: ₹${monthIncome.toFixed(2)}
- Current-month expenses: ₹${monthExpense.toFixed(2)}
- Monthly Salary Plan: ₹${Number(salaryPlan.monthly_salary) || 0} take-home, ₹${fixedExpenseTotal.toFixed(2)} fixed commitments, ₹${Number(salaryPlan.savings_target) || 0} savings target, ₹${flexibleBudget.toFixed(2)} flexible monthly budget, ₹${remainingFlexibleBudget.toFixed(2)} remaining after recorded variable spending
- Current-month category spending vs limits:
${contextData.budgets.map(b => `  * ${b.category}: Spent ₹${(categoryTotals[b.category] || 0).toFixed(2)} / Limit ₹${b.monthlyLimit}`).join('\n')}
- Active Goals: ${contextData.goals.map(g => `${g.name} (₹${g.currentAmount}/₹${g.targetAmount})`).join(', ')}
- Recurring Subscriptions: ${contextData.recurring.map(r => `${r.name} (₹${r.amount}/${r.frequency})`).join(', ')}

Guidelines:
- Give direct, highly actionable financial answers referencing their actual rupee amounts.
- Format with clean markdown: bold key metrics, use bullet points, and brief tables where useful.
- If asked "Can I afford X?", calculate their remaining discretionary buffer and give a clear verdict with tradeoffs.
- Never invent imaginary transactions; strictly quote their actual ledger numbers.
- Keep the tone encouraging, professional, and crisp.`;
  // Build conversation history
  const contents = [];
  const recentHistory = history.slice(-6);
  const lastHistoryMessage = recentHistory[recentHistory.length - 1];
  if (lastHistoryMessage?.role === 'user' && lastHistoryMessage.content.trim() === userQuery.trim()) {
    recentHistory.pop();
  }
  for (const msg of recentHistory) {
    contents.push({
      role: msg.role === 'user' ? 'user' : 'model',
      parts: [{
        text: msg.content
      }]
    });
  }
  contents.push({
    role: 'user',
    parts: [{
      text: `${userQuery}\n\n[Please provide a comprehensive answer followed by 3 relevant suggested follow-up questions in JSON format]`
    }]
  });
  try {
    const response = await generateContentWithFallback({
      contents,
      config: {
        systemInstruction,
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            answer: {
              type: Type.STRING,
              description: 'Clear, markdown-formatted response answering the question.'
            },
            suggestedQuestions: {
              type: Type.ARRAY,
              items: {
                type: Type.STRING
              },
              description: '3 relevant, engaging follow-up questions the user might ask next.'
            }
          },
          required: ['answer', 'suggestedQuestions']
        }
      }
    });
    const parsed = JSON.parse(response.text || '{}');
    return {
      answer: parsed.answer || 'Here is the analysis based on your recent spending.',
      suggestedQuestions: parsed.suggestedQuestions || ['How can I save an extra ₹2,000 next month?', 'Where am I spending more than average?', 'How are my savings goals progressing?']
    };
  } catch (error) {
    console.error('Gemini advisor error:', error);
    const largestCategories = Object.entries(categoryTotals)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 2)
      .map(([category, amount]) => `${category} (₹${amount.toFixed(2)})`);
    const categoryLine = largestCategories.length
      ? `Your highest recorded expense categories this month are ${largestCategories.join(' and ')}.`
      : 'There is not enough current-month expense data to rank categories.';
    return {
      answer: `I could not reach Gemini, so here is a basic calculation from your saved records. Total recorded income is ₹${totalIncome.toFixed(2)} and total recorded expenses are ₹${totalExpense.toFixed(2)}, giving net cash flow of ₹${netSavings.toFixed(2)}. ${categoryLine}`,
      suggestedQuestions: ['Which subscriptions can I cancel?', 'How does my grocery spend compare to my budget limit?', 'When will I reach my emergency fund goal?']
    };
  }
}
export async function generateCashflowForecast(transactions, recurring) {
  // Forecast values are calculated from actual account history. Gemini is not
  // allowed to invent salaries, seasonal events or future transactions.
  return buildCashflowForecast(transactions, recurring);
}
