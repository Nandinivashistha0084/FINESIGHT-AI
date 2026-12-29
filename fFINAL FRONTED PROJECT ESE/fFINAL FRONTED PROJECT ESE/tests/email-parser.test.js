import test from 'node:test';
import assert from 'node:assert/strict';
import {
  categorizeByRules,
  detectStatus,
  detectTransactionType,
  extractAmount,
  extractMerchant,
  extractPaymentMethod,
  extractReference,
  isLikelyFinancialEmail,
  normalizeEmailText,
  parseFinancialEmail,
} from '../server/services/emailParser.js';
import { getDemoEmails } from '../server/services/demoMailbox.js';

test('normalizes currency symbols and whitespace', () => {
  assert.equal(normalizeEmailText('  Paid   \u20b91,240.50  '), 'Paid \u20b91,240.50');
  assert.equal(normalizeEmailText('Rs.\u00a02,000'), 'Rs. 2,000');
  assert.equal(normalizeEmailText(null), '');
});

test('extracts amounts in common Indian formats', () => {
  assert.equal(extractAmount('Rs.450.00 debited from your account'), 450);
  assert.equal(extractAmount('Your subscription of \u20b9649.00 has been charged'), 649);
  assert.equal(extractAmount('INR 40,000.00 credited to your account'), 40000);
  assert.equal(extractAmount('Paid 1,25,000 rupees towards invoice'), 125000);
  assert.equal(extractAmount('Payment successful for \u20b91,240'), 1240);
});

test('does not invent amounts from references, dates or plain prose', () => {
  assert.equal(extractAmount('Payment successful. Ref No 9911223344. UTR 7766554433'), null);
  assert.equal(extractAmount('Invoice INV-2026-001 due on 2026-12-25'), null);
  assert.equal(extractAmount('Your order has been confirmed. Thank you!'), null);
});

test('detectStatus separates success, received, pending, failed, initiated, request and invoice emails', () => {
  assert.equal(detectStatus('Payment successful for your order').status, 'success');
  assert.equal(detectStatus('Rs.500 debited from your account via UPI').status, 'success');
  assert.equal(detectStatus('Salary of Rs.85,000 credited to your account').status, 'received');
  assert.equal(detectStatus('Payment pending for your order').status, 'pending');
  assert.equal(detectStatus('Payment failed. Amount will be reversed').status, 'failed');
  assert.equal(detectStatus('Payment has been initiated successfully').status, 'initiated');
  assert.equal(detectStatus('Rahul has requested a payment of Rs.500').status, 'request');
  assert.equal(detectStatus('Payment request from your friend').status, 'request');
  assert.equal(detectStatus('Invoice INV-8891 from PixelPrint Studio').status, 'invoice');
  assert.equal(detectStatus('Your invoice is ready').status, 'invoice');
});

test('failed status wins over pending wording in the same email', () => {
  assert.equal(detectStatus('Your payment failed because the mandate was cancelled').status, 'failed');
});

test('detectTransactionType classifies money in and out', () => {
  assert.equal(detectTransactionType('Salary of Rs.85,000 credited to your account', 'received'), 'income');
  assert.equal(detectTransactionType('Payment received from Orbit Labs', 'received'), 'income');
  assert.equal(detectTransactionType('Rs.450 debited from your account via UPI', 'success'), 'expense');
  assert.equal(detectTransactionType('Payment request for design work', 'request'), 'expense');
  assert.equal(detectTransactionType('Invoice for December retainer', 'invoice'), 'expense');
  assert.equal(detectTransactionType('Something unrelated happened', 'pending'), 'expense');
});

test('categorises by rules for personal and business modes', () => {
  assert.equal(
    categorizeByRules({ mode: 'personal', type: 'expense', merchant: 'Swiggy', text: 'order' }),
    'Food & Dining'
  );
  assert.equal(
    categorizeByRules({ mode: 'personal', type: 'income', merchant: 'TechNova Solutions Payroll', text: 'salary credited' }),
    'Salary'
  );
  assert.equal(
    categorizeByRules({ mode: 'business', type: 'expense', merchant: 'Google Workspace', text: 'subscription charged' }),
    'Software & SaaS'
  );
  assert.equal(
    categorizeByRules({ mode: 'business', type: 'income', merchant: 'Nexa Retail LLP', text: 'Nexa has paid Rs 25,000 against invoice' }),
    'Client Payments'
  );
  assert.equal(
    categorizeByRules({ mode: 'business', type: 'expense', merchant: 'PixelPrint Studio', text: 'Please pay this invoice' }),
    'Other Expense',
    '"Please" must not match the "lease" in the Rent rule'
  );
  assert.equal(
    categorizeByRules({ mode: 'personal', type: 'expense', merchant: 'Local shop', text: 'random purchase' }),
    'Other'
  );
});

test('extractMerchant ignores the "have paid against invoice" cue and captures the payer name', () => {
  const email = getDemoEmails('business').find(item => item.id === 'demo-b-02');
  const parsed = parseFinancialEmail(email, { mode: 'business' });
  assert.equal(parsed.merchant, 'Nexa Retail LLP');
  assert.equal(parsed.category, 'Client Payments');
  assert.equal(parsed.statusLabel, 'success');
  assert.equal(parsed.txnType, 'income');
  assert.equal(parsed.amount, 25000);
  assert.equal(parsed.paymentMethod, 'Bank Transfer');
  assert.equal(parsed.reference, 'N123456789');
  assert.ok(parsed.confidence >= 90);
});

test('extractPaymentMethod recognises Indian payment rails', () => {
  assert.equal(extractPaymentMethod('Paid via UPI to merchant@ybl'), 'UPI');
  assert.equal(extractPaymentMethod('Charged to credit card XX4321'), 'Credit Card');
  assert.equal(extractPaymentMethod('Credited via NEFT'), 'Bank Transfer');
  assert.equal(extractPaymentMethod('Auto-debit mandate executed'), 'Auto Debit');
  assert.equal(extractPaymentMethod('Paid by cheque'), 'Cheque');
  assert.equal(extractPaymentMethod('No method mentioned'), null);
});

test('extractReference returns UTR / UPI / invoice references and skips reserved words', () => {
  assert.equal(extractReference('UTR N123456789 credited'), 'N123456789');
  assert.equal(extractReference('UPI Ref No 615234567890'), '615234567890');
  assert.equal(extractReference('Invoice No INV-2026-001 is due'), 'INV-2026-001');
  assert.equal(extractReference('Reference: PAYMENT'), null);
});

test('isLikelyFinancialEmail filters out non-financial mail', () => {
  assert.equal(isLikelyFinancialEmail({ subject: 'Payment successful', body: 'Rs.450 debited from your account' }), true);
  assert.equal(isLikelyFinancialEmail({ subject: 'Weekend trip photos', body: 'Check out these pictures from Goa' }), false);
  assert.equal(isLikelyFinancialEmail({ subject: 'Hi', body: 'Rs 10' }), false);
});

test('personal sample mailbox parses 20 emails with expected facts', () => {
  const emails = getDemoEmails('personal');
  assert.equal(emails.length, 20);

  const byId = Object.fromEntries(emails.map(email => [email.id, parseFinancialEmail(email, { mode: 'personal' })]));

  assert.equal(byId['demo-p-01'].statusLabel, 'received');
  assert.equal(byId['demo-p-01'].txnType, 'income');
  assert.equal(byId['demo-p-01'].amount, 85000);
  assert.equal(byId['demo-p-01'].category, 'Salary');
  assert.equal(byId['demo-p-01'].merchant, 'TechNova Solutions Payroll');

  assert.equal(byId['demo-p-02'].statusLabel, 'success');
  assert.equal(byId['demo-p-02'].amount, 450);
  assert.equal(byId['demo-p-02'].merchant, 'Swiggy');
  assert.equal(byId['demo-p-02'].category, 'Food & Dining');
  assert.equal(byId['demo-p-02'].paymentMethod, 'UPI');
  assert.equal(byId['demo-p-02'].reference, '615234567890');

  // Duplicate receipt carries the same reference so the sync can dedupe it.
  assert.equal(byId['demo-p-03'].reference, byId['demo-p-02'].reference);
  assert.equal(byId['demo-p-03'].amount, 450);

  assert.equal(byId['demo-p-04'].category, 'Shopping');
  assert.equal(byId['demo-p-04'].merchant, 'Amazon');
  assert.equal(byId['demo-p-04'].paymentMethod, 'Credit Card');

  assert.equal(byId['demo-p-05'].category, 'Groceries');
  assert.equal(byId['demo-p-05'].merchant, 'BigBasket');
  assert.equal(byId['demo-p-06'].category, 'Transportation');
  assert.equal(byId['demo-p-06'].merchant, 'Uber');
  assert.equal(byId['demo-p-07'].category, 'Subscriptions');
  assert.equal(byId['demo-p-07'].merchant, 'Netflix');
  assert.equal(byId['demo-p-08'].category, 'Healthcare');
  assert.equal(byId['demo-p-08'].merchant, 'Apollo Pharmacy');
  assert.equal(byId['demo-p-09'].txnType, 'income');
  assert.equal(byId['demo-p-09'].amount, 1200);
  assert.equal(byId['demo-p-09'].merchant, 'Priya Sharma');
  assert.equal(byId['demo-p-10'].merchant, 'BESCOM');
  assert.equal(byId['demo-p-10'].category, 'Electricity');
  assert.equal(byId['demo-p-10'].amount, 1240);

  // Non-payment notifications must not be imported.
  assert.equal(byId['demo-p-11'].statusLabel, 'pending');
  assert.equal(byId['demo-p-12'].statusLabel, 'failed');
  assert.equal(byId['demo-p-13'].statusLabel, 'request');
  assert.equal(byId['demo-p-14'].statusLabel, 'pending');

  // Last-month entries and card/UPI transactions.
  assert.equal(byId['demo-p-15'].amount, 82000);
  assert.equal(byId['demo-p-16'].category, 'Rent');
  assert.equal(byId['demo-p-16'].amount, 18000);
  assert.equal(byId['demo-p-18'].merchant, 'Zomato');
  assert.equal(byId['demo-p-19'].paymentMethod, 'Credit Card');

  // Successful payment without a reliable amount needs manual review.
  assert.equal(byId['demo-p-20'].statusLabel, 'success');
  assert.equal(byId['demo-p-20'].amount, null);
  assert.equal(byId['demo-p-20'].merchant, 'BookMyShow');
  assert.equal(byId['demo-p-20'].category, 'Entertainment');
});

test('business sample mailbox parses 14 emails with expected facts', () => {
  const emails = getDemoEmails('business');
  assert.equal(emails.length, 14);

  const byId = Object.fromEntries(emails.map(email => [email.id, parseFinancialEmail(email, { mode: 'business' })]));

  assert.equal(byId['demo-b-01'].statusLabel, 'received');
  assert.equal(byId['demo-b-01'].txnType, 'income');
  assert.equal(byId['demo-b-01'].amount, 40000);
  assert.equal(byId['demo-b-01'].merchant, 'Orbit Labs');
  assert.equal(byId['demo-b-01'].category, 'Client Payments');

  assert.equal(byId['demo-b-03'].merchant, 'Google Workspace');
  assert.equal(byId['demo-b-03'].category, 'Software & SaaS');
  assert.equal(byId['demo-b-03'].amount, 1650);

  assert.equal(byId['demo-b-04'].category, 'Rent');
  assert.equal(byId['demo-b-04'].amount, 8000);
  assert.equal(byId['demo-b-05'].category, 'Vendor Payments');
  assert.equal(byId['demo-b-05'].amount, 10000);

  // An invoice document is not proof of payment, and "Please" is not "Rent".
  assert.equal(byId['demo-b-06'].statusLabel, 'invoice');
  assert.equal(byId['demo-b-06'].amount, 12000);
  assert.equal(byId['demo-b-06'].category, 'Other Expense');
  assert.equal(byId['demo-b-06'].reference, 'INV-8891');

  // Pending / failed / request emails.
  assert.equal(byId['demo-b-07'].statusLabel, 'failed');
  assert.equal(byId['demo-b-08'].statusLabel, 'pending');
  assert.equal(byId['demo-b-09'].statusLabel, 'request');
  assert.equal(byId['demo-b-11'].statusLabel, 'pending');

  // A partial payment against an invoice is confirmed money received.
  assert.equal(byId['demo-b-10'].statusLabel, 'received');
  assert.equal(byId['demo-b-10'].txnType, 'income');
  assert.equal(byId['demo-b-10'].amount, 3000);
  assert.equal(byId['demo-b-10'].merchant, 'Orbit Labs');
  assert.equal(byId['demo-b-10'].reference, 'N998877665544');

  // Previous-month transactions.
  assert.equal(byId['demo-b-12'].amount, 30000);
  assert.equal(byId['demo-b-13'].amount, 1650);
  assert.equal(byId['demo-b-14'].amount, 8000);
});

test('extractMerchant keeps brand aliases and falls back to the sender name', () => {
  assert.equal(
    extractMerchant({ text: 'Paid to VPA swiggy@axl via UPI', from: 'HDFC Bank Alerts <alerts@hdfcbank.net>' }),
    'Swiggy'
  );
  assert.equal(
    extractMerchant({ text: 'Debit alert: Rs.8,000 debited to VPA sunriseproperties@hdfcbank for office rent', from: 'HDFC Bank <alerts@hdfcbank.net>' }),
    'Sunriseproperties'
  );
  assert.equal(
    extractMerchant({ text: 'Payment successful', from: 'Netflix <info@netflix.com>' }),
    'Netflix'
  );
  assert.equal(
    extractMerchant({ text: 'Payment successful', from: 'alerts@hdfcbank.net' }),
    null
  );
});
