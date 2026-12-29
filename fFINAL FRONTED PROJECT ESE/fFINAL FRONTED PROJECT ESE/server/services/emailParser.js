import { categoryColor, isKnownCategory } from '../finance/constants.js';

const PERSONAL_EXPENSE_RULES = [
  ['Rent', /\brent\b|landlord|housing society|lease payment/i],
  ['Electricity', /electricity|power bill|bescom|tata power|adani electricity|torrent power|electric bill/i],
  ['Groceries', /bigbasket|big basket|blinkit|zepto|instamart|dmart|d-mart|grofers|grocery|groceries|supermarket|kirana|reliance fresh/i],
  ['Food & Dining', /swiggy|zomato|dominos|pizza hut|mcdonald|kfc|burger king|restaurant|cafe|coffee|starbucks|chaayos|eatery|food order|dining|bakery|biryani|\bchai\b/i],
  ['Transportation', /uber|ola cabs|ola money|rapido|irctc|indian railways|metro card|metro recharge|petrol|diesel|fuel|fastag|redbus|abhibus|cab ride|auto ride|parking/i],
  ['Healthcare', /pharmacy|apollo|medplus|netmeds|practo|hospital|clinic|doctor|medical|diagnostic|lab test|health insurance|dental/i],
  ['Education', /udemy|coursera|byju|unacademy|school fee|college fee|tuition|course fee|textbook|bookstore|exam fee|university/i],
  ['Subscriptions', /subscription|membership|google one|icloud|adobe|microsoft 365|notion|chatgpt plus|linkedin premium|annual plan|monthly plan/i],
  ['Entertainment', /netflix|spotify|prime video|hotstar|disney|bookmyshow|book my show|movie ticket|cinema|gaming|playstation|xbox|concert/i],
  ['Travel', /makemytrip|make my trip|goibibo|cleartrip|yatra|oyo|airbnb|hotel booking|flight booking|airline|indigo air|air india|vistara|resort|holiday package/i],
  ['Investments', /zerodha|groww|upstox|mutual fund|sip instalment|sip payment|stock purchase|demat|nps contribution|ppf deposit|recurring deposit/i],
  ['Shopping', /amazon(?! web services)|flipkart|myntra|ajio|meesho|nykaa|tata cliq|snapdeal|decathlon|croma|reliance digital|ikea|shopping|retail store|apparel|fashion|electronics/i],
];

const BUSINESS_EXPENSE_RULES = [
  ['Payroll', /payroll|salary|salaries|employee salary|wages|staff payment|contractor payout|pf contribution|esi contribution/i],
  ['Rent', /\brent\b|\blease\b|office space|coworking|we work|wework|godrej properties/i],
  ['Utilities', /electricity|power bill|water bill|internet bill|broadband|utility bill|bsnl|airtel broadband|jio fiber/i],
  ['Marketing', /google ads|meta ads|facebook ads|instagram ads|linkedin ads|advertising|marketing|\bseo\b|digital campaign|ad spend|brand promotion|influencer/i],
  ['Inventory', /inventory|raw material|stock purchase|wholesale|warehouse|packaging|supplies|goods purchased|import shipment/i],
  ['Software & SaaS', /\baws\b|amazon web services|azure|google cloud|google workspace|workspace subscription|microsoft 365|digitalocean|hosting|domain renewal|\bsaas\b|software subscription|slack|zoom|notion|github|figma|atlassian|adobe|openai|api usage/i],
  ['Professional Services', /legal fee|audit fee|accountant|chartered accountant|consulting fee|professional fee|company secretary|tax advisory|bookkeeping/i],
  ['Travel', /flight|airline|indigo|air india|hotel|uber|\bola\b|travel booking|makemytrip|goibibo|business travel|cab/i],
  ['Vendor Payments', /vendor|supplier|purchase order|bill payment|invoice payment|contractor bill|freelancer payment|merchant|advance paid/i],
];

const BUSINESS_INCOME_RULES = [
  ['Client Payments', /\b(?:has|have)\s+paid\b.{0,80}\bagainst\s+(?:an?\s+)?invoice\b|client payment|invoice (?:payment|paid)|payment received|advance received|received from .* (?:llp|pvt|ltd|inc|corp|company|enterprises|solutions)|credited to your (?:account|a\/c)|retainer|project milestone/i],
  ['Consulting', /consulting|consultancy|advisory|professional fees received|strategy session/i],
  ['Product Sales', /product sale|order payout|sales proceeds|marketplace settlement|shopify payout|amazon seller|retail sale/i],
];

const PERSONAL_INCOME_RULES = [
  ['Salary', /salary|salaries|payroll credit|wages|stipend/i],
  ['Refund & Cashback', /refund|cashback|reward|reversal|reimbursement/i],
  ['Freelance', /freelance|upwork|fiverr|toptal|contract payment|client payment|gig payment/i],
  ['Rental', /rent received|rental income|tenant/i],
  ['Investments', /dividend|interest credited|interest payout|mutual fund redemption|stock sale|capital gain/i],
  ['Business', /business income|sales settlement|merchant settlement|payout from/i],
];

const MERCHANT_ALIASES = {
  'google workspace': 'Google Workspace',
  tesla: 'Tesla',
  bescom: 'BESCOM',
  swiggy: 'Swiggy',
  zomato: 'Zomato',
  amazon: 'Amazon',
  flipkart: 'Flipkart',
  myntra: 'Myntra',
  ajio: 'AJIO',
  meesho: 'Meesho',
  nykaa: 'Nykaa',
  uber: 'Uber',
  olacabs: 'Ola',
  ola: 'Ola',
  rapido: 'Rapido',
  netflix: 'Netflix',
  spotify: 'Spotify',
  hotstar: 'Disney+ Hotstar',
  bigbasket: 'BigBasket',
  blinkit: 'Blinkit',
  zepto: 'Zepto',
  dmart: 'DMart',
  irctc: 'IRCTC',
  makemytrip: 'MakeMyTrip',
  goibibo: 'Goibibo',
  bookmyshow: 'BookMyShow',
  apollo: 'Apollo Pharmacy',
  medplus: 'MedPlus',
  dominos: 'Domino’s',
  pizzahut: 'Pizza Hut',
  starbucks: 'Starbucks',
  google: 'Google',
  airtel: 'Airtel',
  jio: 'Jio',
  vodafone: 'Vodafone Idea',
  tesla: 'Tesla',
  aws: 'Amazon Web Services',
};

const BANK_SENDER = /(hdfc|icici|sbi|state bank|axis|kotak|yes bank|idfc|indusind|bank of baroda|punjab national|canara|paytm|phonepe|google pay|gpay|cred|bharatpe|razorpay|billdesk|airtel payments|slice|jupiter|fi money)/i;
const FINANCE_WORDS = /(debited|credited|paid|payment|transaction|transfer|invoice|bill|refund|salary|upi|purchase|subscription|receipt|money received|deposit|withdraw|order|settlement|advance|due|receivable|payable)/i;

export function normalizeEmailText(input) {
  return String(input || '')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<\/(p|div|tr|li|h[1-6])>/gi, ' ')
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&#8377;|&rupee;/gi, '₹')
    .replace(/\s+/g, ' ')
    .trim();
}

function parseAmountValue(raw) {
  const value = Number(String(raw).replace(/,/g, ''));
  if (!Number.isFinite(value) || value <= 0 || value > 999999999999.99) return null;
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function extractAmount(text) {
  const AMOUNT = '(\\d{1,3}(?:,\\d{2,3})+(?:\\.\\d{1,2})?|\\d+(?:\\.\\d{1,2})?)';
  const candidates = [];
  const seen = new Set();

  const addCandidate = (raw, index, sourceScore) => {
    const value = parseAmountValue(raw);
    if (value === null) return;
    const before = text.slice(Math.max(0, index - 48), index).toLowerCase();
    // Reference numbers, order IDs and transaction IDs are not amounts.
    const identifierBefore = /(?:\b(?:ref(?:erence)?|utr|rrn|txn|transaction|order)\b)(?:\s*(?:ref(?:erence)?|no\.?|number|id|#|code))*\s*[:#\-]?\s*$/;
    if (identifierBefore.test(before)) return;
    if (!before.includes('₹') && !/^[\d,]+(?:\.\d+)?$/.test(raw)) return;
    const key = `${index}:${value}`;
    if (seen.has(key)) return;
    seen.add(key);

    let score = sourceScore;
    if (/(amount|amt|total|paid|payment|debited|credited|spent|received|salary|refund|bill|invoice|charge|fee|towards|of)\s*(?:of|is|by|for|with|:|=|-)?\s*(?:₹|rs\.?|inr|usd|\$)?\s*$/.test(before)) score += 6;
    if (/(available balance|avail bal|closing balance|opening balance|account balance|credit limit|reward points|cashback earned|saved)/.test(before)) score -= 9;
    if (/(was|is|of|for|amount|paid|debited|credited|spent|received|sent|charged|booked)\s*(?:₹|rs\.?|inr|usd|\$)?\s*$/.test(before)) score += 2;
    if (value < 1) score -= 5;
    candidates.push({ value, index, score });
  };

  const currencyFirst = /(?:₹|rs\.?\s*|inr\s*|\$\s*|usd\s*)(\d{1,3}(?:,\d{2,3})+(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?)/gi;
  for (const match of text.matchAll(currencyFirst)) {
    addCandidate(match[1], match.index, 4);
  }

  const currencyLast = /(\d{1,3}(?:,\d{2,3})+(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?)\s*(?:inr|rs\.?|rupees|₹)/gi;
  for (const match of text.matchAll(currencyLast)) {
    addCandidate(match[1], match.index, 3);
  }

  const labelled = /(?:amount|amt|total|paid|debited|credited|spent|received|sent|salary|refund|bill|invoice)\s*(?:of|is|for|by|:|=|-)?\s*(\d{1,3}(?:,\d{2,3})+(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?)/gi;
  for (const match of text.matchAll(labelled)) {
    const raw = match[1];
    if (!raw.includes('.') && !raw.includes(',') && raw.length > 7) continue;
    if (/^\d{4}$/.test(raw) && Number(raw) >= 1990 && Number(raw) <= 2100) continue;
    addCandidate(raw, match.index + match[0].indexOf(raw), 1);
  }

  if (!candidates.length) return null;
  candidates.sort((a, b) => b.score - a.score || a.index - b.index);
  return candidates[0].value;
}

export function detectStatus(text) {
  const value = text.toLowerCase();
  const failure = /\b(payment|transaction|transfer|debit|mandate|upi|autopay|order)\b[^.]{0,45}\b(failed|declined|unsuccessful|cancelled|canceled|rejected|returned|reversed)\b|\b(failed|declined|unsuccessful)\b[^.]{0,35}\b(payment|transaction|transfer|debit)\b|\bcould not be processed\b|\binsufficient (?:funds|balance)\b|\bnot processed\b/;
  if (failure.test(value)) return { status: 'failed', reason: 'Payment failed / declined' };

  const request = /\b(payment request|collect request|request money|money request|has requested|is requesting|requested\s+(?:₹|rs\.?|inr|money|payment)|pay now|pending request|approval request)\b/i;
  if (request.test(value)) return { status: 'request', reason: 'Payment request — not a completed transaction' };

  const pending = /\b(pending|awaiting confirmation|awaiting approval|being processed|processing|on hold|scheduled|will be debited|will be credited|yet to be (?:credited|debited)|queued|in progress)\b/i;
  const initiated = /\b(initiated|has been initiated|standing instruction|mandate created|requested for debit|payment started|transfer started)\b/i;
  const received = /\b(?:credited to (?:your|the|a\/c|account|bank)|(?:has|have) been credited|was credited|is credited|deposited (?:to|in|into)|you(?:'ve| have)? received|received\s+(?:₹|rs\.?|inr)?\s*[\d,]+\s+from|received\s+from\b|salary of\b[^.]{0,50}\bcredited|refund of\b[^.]{0,50}\bcredited|cashback (?:of\b[^.]{0,30})?(?:credited|received)|money received)\b/i;
  const success = /\b(?:debited|paid|payment (?:was |is )?successful|transaction (?:was |is )?successful|successfully (?:paid|debited|charged|completed|processed)|completed successfully|spent|purchase(?:d)?|auto[- ]?debited|has been charged|order (?:placed|confirmed)|payment confirmation|payment receipt|subscription (?:charged|renewed|activated))\b/i;
  const invoice = /\b(?:invoice|tax invoice|e-invoice|bill)\b[^.]{0,40}\b(?:generated|issued|raised|created|ready|attached|enclosed|due|from)\b|\b(?:new|received|supplier|vendor) invoice\b|\binvoice\s*(?:no\.?|number|#)?\s*[:\-]?\s*[a-z0-9/-]+/i;

  if (received.test(value) && !success.test(value)) return { status: 'received', reason: 'Money received confirmation' };
  if (pending.test(value) && !received.test(value) && !success.test(value)) return { status: 'pending', reason: 'Payment is still pending' };
  if (initiated.test(value) && !received.test(value) && !success.test(value)) return { status: 'initiated', reason: 'Payment initiated but not confirmed' };
  if (received.test(value) && success.test(value)) {
    // "Payment successful ... credited" is treated as received when credited to the user.
    if (/\bcredited to (?:your|the|a\/c|account|bank)|(?:has|have) been credited|was credited\b/i.test(value)) {
      return { status: 'received', reason: 'Money credited confirmation' };
    }
    return { status: 'success', reason: 'Payment successful' };
  }
  if (success.test(value)) return { status: 'success', reason: 'Payment successful' };
  if (received.test(value)) return { status: 'received', reason: 'Money received confirmation' };
  if (invoice.test(value)) return { status: 'invoice', reason: 'Invoice or bill document — not proof of payment' };
  if (pending.test(value)) return { status: 'pending', reason: 'Payment status is not yet final' };
  return { status: 'pending', reason: 'Status unclear — needs review', unclear: true };
}

export function detectTransactionType(text, status) {
  const value = text.toLowerCase();
  if (status === 'request' || status === 'invoice') return 'expense';
  const incomeStrong = /\b(?:salary|refund|cashback|reward|interest|dividend|reimbursement|rent received|rental income)\b|\b(?:credited to (?:your|the|a\/c|account|bank)|(?:has|have) been credited|was credited|is credited)\b|\b(?:you(?:'ve| have)? received|money received|received\s+from)\b|\breceived\s+(?:₹|rs\.?|inr)?\s*[\d,]+\s+from\b|\b(?:deposited|paid)\s+(?:to|into)\s+your\b|\bpayment received from\b|\badvance received from\b|\b(?:paid|cleared|settled|received)\b.{0,60}?\bagainst\s+(?:an?\s+)?invoice\b/i;
  const expenseStrong = /\b(?:debited|spent|withdrawn|charged|auto[- ]?debits?|purchase(?:d)?|order placed|bill payment|paid to|payment to|sent to|transferred to)\b|\b(?:payment|paid|debit)\b[^.]{0,30}\bto\b/i;

  const income = incomeStrong.test(value);
  const expense = expenseStrong.test(value);
  if (income && !expense) return 'income';
  if (expense && !income) return 'expense';
  if (income && expense) {
    // "Rs 450 debited ... to VPA" has no income cues; "refund credited" has no expense
    // cues. Genuine conflicts lean on the subject's strongest verb.
    if (/\b(credited|received|deposited)\b/.test(value) && !/\b(debited|paid to|spent|withdrawn)\b/.test(value)) return 'income';
    return 'expense';
  }
  if (status === 'received') return 'income';
  if (status === 'success' || status === 'failed' || status === 'pending' || status === 'initiated') return 'expense';
  return null;
}

function titleCase(value) {
  return value
    .split(/\s+/)
    .map(word => {
      if (!word) return word;
      if (word.length <= 4 && word === word.toUpperCase()) return word;
      // Preserve brand-style internal capitals such as PixelPrint or TechNova.
      if (/[A-Z]/.test(word.slice(1))) return word;
      return word.charAt(0).toUpperCase() + word.slice(1).toLowerCase();
    })
    .join(' ');
}

function cleanMerchantName(raw) {
  if (!raw) return null;
  let name = String(raw)
    .replace(/@[a-z0-9.]+/i, '')
    .replace(/[._-]+/g, ' ')
    .replace(/\b(pvt|private|ltd|limited|llp|inc|incorporated|technologies|technology|solutions|services|enterprises|india private limited)\b\.?/gi, match => match)
    .replace(/\s+/g, ' ')
    .trim();
  name = name.replace(/^(?:the|vpa|merchant|payee)\s+/i, '').trim();
  const lower = name.toLowerCase();
  for (const [alias, display] of Object.entries(MERCHANT_ALIASES)) {
    if (lower === alias || lower.startsWith(`${alias} `) || lower.includes(alias)) return display;
  }
  if (!name || name.length < 2 || /^(your|my|the|account|bank|upi|wallet|upi id|credit card|debit card)$/i.test(name)) return null;
  return titleCase(name).slice(0, 80);
}

export function extractMerchant({ text, from }) {
  const fromName = String(from || '').replace(/<[^>]+>/g, '').replace(/["']/g, '').trim();
  // Prefer a recognisable brand in the sender name (e.g. "Uber India" -> Uber).
  if (fromName && !BANK_SENDER.test(fromName)) {
    const senderLookup = fromName.toLowerCase();
    for (const [alias, display] of Object.entries(MERCHANT_ALIASES)) {
      if (alias.length > 3 && new RegExp(`(?:^|[^a-z])${alias}(?:[^a-z]|$)`).test(senderLookup)) return display;
    }
  }

  const patterns = [
    /\bto\s+VPA\s+([A-Za-z0-9._-]+@[A-Za-z0-9]+)/i,
    /\b([A-Za-z0-9][A-Za-z0-9&'-]*(?:\s+[A-Za-z0-9][A-Za-z0-9&'-]*){0,5}?)\s+(?:has|have)\s+paid\b.{0,45}\bagainst\s+(?:an?\s+)?invoice\b/i,
    /\b(?:paid to|payment to|sent to|transferred to|spent at|purchase(?:d)? at|charged at|debited for|booked at)\s+([A-Za-z0-9][A-Za-z0-9&'-]*(?:\s+[A-Za-z0-9][A-Za-z0-9&'-]*){0,5}?)(?=\s+(?:on|via|using|for|from|through|with|towards|against|as|by|to|of|and|at|failed|pending|successful|successfully|processed|confirmed|is|was|were|has|have|had|will|been|ref|rrn|upi|txn|transaction|rs|inr|₹|\d)|[.,;:]|$)/i,
    /\b(?:received from|credit from|refund from|payment from|advance received from|transferred from|sent by)\s+([A-Za-z0-9][A-Za-z0-9&'-]*(?:\s+[A-Za-z0-9][A-Za-z0-9&'-]*){0,5}?)(?=\s+(?:on|via|using|for|through|with|towards|against|as|by|of|and|at|failed|pending|successful|successfully|processed|confirmed|is|was|were|has|have|had|will|been|ref|rrn|upi|txn|transaction|rs|inr|₹|\d)|[.,;:]|$)/i,
    /\b(?:to|at)\s+([A-Za-z][A-Za-z0-9&'-]*(?:\s+[A-Za-z][A-Za-z0-9&'-]*){0,4}?)(?=\s+(?:on|via|using|for|from|through|with|towards|against|as|by|to|of|and|at|failed|pending|successful|successfully|processed|confirmed|is|was|were|has|have|had|will|been|ref|rrn|upi|txn|transaction|rs|inr|₹|\d)|[.,;:]|$)/i,
    /\b(?:merchant|payee|biller|vendor)\s*[:\-]\s*([A-Za-z0-9][A-Za-z0-9&.' -]{1,50}?)(?=[,.;|]|$)/i,
  ];

  for (const pattern of patterns) {
    const match = text.match(pattern);
    if (!match) continue;
    const raw = match[1].trim();
    if (/^(?:your|my|the)\s+(?:account|bank|card|wallet)\b/i.test(raw)) continue;
    if (/^(?:rs|inr|₹|account|a\/c|bank account|upi|vpa)\b/i.test(raw)) continue;
    const merchant = cleanMerchantName(raw);
    if (merchant) return merchant;
  }

  if (fromName && !BANK_SENDER.test(fromName) && !fromName.includes('@') && !/^(alerts?|notifications?|no-?reply|support|info|billing|team|updates?|orders?|receipts?|payroll)$/i.test(fromName)) {
    return cleanMerchantName(fromName);
  }
  return null;
}

export function extractPaymentMethod(text) {
  const value = text.toLowerCase();
  if (/\bupi\b|@ok[a-z]+|@ybl|@paytm|@ibl|@axl|\bvpa\b/.test(value)) return 'UPI';
  if (/\bcredit card\b|\bcc\b/.test(value)) return 'Credit Card';
  if (/\bdebit card\b/.test(value)) return 'Debit Card';
  if (/\bauto[- ]?debit\b|\bautopay\b|\bmandate\b|\bstanding instruction\b|\bnach\b|\becs\b/.test(value)) return 'Auto Debit';
  if (/\bnet ?banking\b/.test(value)) return 'Net Banking';
  if (/\bwallet\b|paytm wallet|amazon pay balance|mobikwik/.test(value)) return 'Wallet';
  if (/\bneft\b|\bimps\b|\brtgs\b|\bbank transfer\b|\baccount transfer\b/.test(value)) return 'Bank Transfer';
  if (/\bcheque\b|\bcheck\b/.test(value)) return 'Cheque';
  if (/\bcash\b/.test(value)) return 'Cash';
  return null;
}

export function extractReference(text) {
  const patterns = [
    /\bUPI\s*(?:Ref(?:erence)?\.?\s*(?:No\.?|Number|ID)?|RRN)\s*[:\-]?\s*([A-Z0-9][A-Z0-9/-]{4,30})/i,
    /\b(?:RRN|UTR(?:\s*No\.?)?|Ref(?:erence)?\s*(?:No\.?|Number|ID)|Transaction\s*(?:ID|No\.?|Ref)|Txn\s*(?:ID|No\.?|Ref))\s*[:\-]?\s*#?\s*([A-Z0-9][A-Z0-9/-]{4,30})/i,
    /\b(?:Invoice|Order)\s*(?:No\.?|Number|ID|#)?\s*[:\-]?\s*#?\s*([A-Z0-9][A-Z0-9/-]{3,30})/i,
    /\b(INV[-/ ]?\d{3,})\b/i,
    /\bRef(?:erence)?\.?\s*[:\-]?\s*#?\s*([A-Z0-9][A-Z0-9/-]{4,30})/i,
  ];
  for (const pattern of patterns) {
    const globalPattern = new RegExp(pattern.source, pattern.flags.includes('g') ? pattern.flags : `${pattern.flags}g`);
    for (const match of text.matchAll(globalPattern)) {
      const value = match[1].toUpperCase().replace(/[.,;:]+$/, '');
      const reserved = /^(?:CONFIRMED|PLACED|PROCESSED|RECEIVED|SUCCESS|SUCCESSFUL|FAILED|PENDING|PAYMENT|PAID|COMPLETED|SHIPPED|DELIVERED|CANCELLED|CANCELED|REFUNDED|REQUESTED|CREATED|UPDATE|ALERT|RECEIPT)$/;
      if (!reserved.test(value) && !/^\d{4}$/.test(value) && value.length >= 4) return value.slice(0, 120);
    }
  }
  return null;
}

function matchRules(rules, haystack) {
  for (const [category, pattern] of rules) {
    if (pattern.test(haystack)) return category;
  }
  return null;
}

export function categorizeByRules({ mode, type, merchant = '', text = '', description = '' }) {
  const haystack = `${merchant} ${description || text}`;
  if (type === 'income') {
    const category = mode === 'business'
      ? (matchRules(BUSINESS_INCOME_RULES, haystack) || (isKnownCategory(mode, type, 'Other Income') ? 'Other Income' : 'Other'))
      : (matchRules(PERSONAL_INCOME_RULES, haystack) || 'Other Income');
    return categoryColor(category) ? category : 'Other Income';
  }
  const category = mode === 'business'
    ? (matchRules(BUSINESS_EXPENSE_RULES, haystack) || 'Other Expense')
    : (matchRules(PERSONAL_EXPENSE_RULES, haystack) || 'Other');
  return categoryColor(category) ? category : (mode === 'business' ? 'Other Expense' : 'Other');
}

export function isLikelyFinancialEmail(email) {
  const text = normalizeEmailText(`${email.subject || ''} ${email.body || email.snippet || ''}`);
  const from = String(email.from || '');
  if (text.length < 5) return false;
  const hasMoney = /(?:₹|rs\.?|inr|usd|\$)\s*\d|\d[\d,.]*\s*(?:inr|rs\.?|₹)|amount|invoice|payment|paid|debited|credited|refund|salary/i.test(text);
  const hasFinanceContext = FINANCE_WORDS.test(text) || BANK_SENDER.test(from);
  return hasMoney && hasFinanceContext;
}

/**
 * Parse one email into financial facts. This function never stores the body.
 * It is deterministic so parsing and classification can be tested offline.
 */
export function parseFinancialEmail(email, { mode = 'personal', today } = {}) {
  const subject = normalizeEmailText(email.subject || '');
  const body = normalizeEmailText(email.body || email.snippet || '');
  const text = `${subject}. ${body}`.trim();
  const from = String(email.from || '');
  const date = today || (email.receivedAt ? new Date(email.receivedAt).toISOString().slice(0, 10) : new Date().toISOString().slice(0, 10));

  const statusResult = detectStatus(text);
  const amount = extractAmount(text);
  const txnType = detectTransactionType(text, statusResult.status);
  const merchant = extractMerchant({ text, from });
  const paymentMethod = extractPaymentMethod(text);
  const reference = extractReference(text);
  const category = txnType ? categorizeByRules({ mode, type: txnType, merchant: merchant || '', text }) : null;

  const hasKnownFinancialSender = BANK_SENDER.test(from) || /bank|pay|upi|billing|merchant|invoice|receipt/i.test(from);
  let confidence = 0;
  if (amount !== null) confidence += 30;
  confidence += ['success', 'received'].includes(statusResult.status) ? 22 : 12;
  if (txnType) confidence += 15;
  if (merchant) confidence += 12;
  if (reference) confidence += 10;
  if (hasKnownFinancialSender || FINANCE_WORDS.test(text)) confidence += 4;
  if (statusResult.unclear) confidence -= 25;
  if (amount === null) confidence -= 15;
  confidence = Math.max(0, Math.min(100, confidence));

  return {
    statusLabel: statusResult.status,
    txnType,
    amount,
    date,
    merchant: merchant || null,
    paymentMethod: paymentMethod || (statusResult.status === 'invoice' ? 'Bank Transfer' : null),
    reference,
    category,
    confidence,
    reason: statusResult.reason,
    snippet: body.slice(0, 280),
    subject: subject.slice(0, 200),
    sender: from.slice(0, 200),
  };
}
