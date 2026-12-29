import { addDays, todayInTimeZone } from '../utils/dates.js';

const at = (date, time = '10:00') => new Date(`${date}T${time}:00+05:30`).toISOString();

function personalEmails(today) {
  const day = offset => addDays(today, -offset);
  return [
    {
      id: 'demo-p-01',
      from: 'TechNova Solutions Payroll <payroll@technova.example>',
      subject: 'Salary credited — November payroll',
      body: `Salary of INR 85,000.00 credited to your account XX5678 on ${day(1)} by TechNova Solutions. Ref SAL-${day(1).replaceAll('-', '')}.`,
      receivedAt: at(day(1), '09:05'),
    },
    {
      id: 'demo-p-02',
      from: 'HDFC Bank Alerts <alerts@hdfcbank.net>',
      subject: 'Debit Alert: Rs.450.00 debited',
      body: `Rs.450.00 debited from HDFC Bank A/c XX1234 on ${day(2)} to VPA swiggy@icici (UPI Ref No 615234567890). -HDFC Bank`,
      receivedAt: at(day(2), '13:20'),
    },
    {
      id: 'demo-p-03',
      from: 'Swiggy <no-reply@swiggy.in>',
      subject: 'Payment successful — order receipt',
      body: 'Payment successful: Rs 450.00 paid to Swiggy. UPI Ref 615234567890. Enjoy your meal!',
      receivedAt: at(day(2), '13:21'),
    },
    {
      id: 'demo-p-04',
      from: 'ICICI Bank <creditcards@icicibank.com>',
      subject: 'Card transaction alert',
      body: `INR 2,499.00 spent on your ICICI Bank Credit Card XX4321 at Amazon India on ${day(3)}. Ref No 987654321.`,
      receivedAt: at(day(3), '18:42'),
    },
    {
      id: 'demo-p-05',
      from: 'BigBasket <orders@bigbasket.com>',
      subject: 'Payment receipt — BigBasket order',
      body: 'Payment of ₹2,140.00 received for your BigBasket order. Paid via UPI. Order No BB9044172.',
      receivedAt: at(day(4), '11:10'),
    },
    {
      id: 'demo-p-06',
      from: 'Uber India <receipts@uber.com>',
      subject: 'Your Uber trip receipt',
      body: `Payment of ₹320.00 successful for your Uber ride to Office. Paid via UPI. Ref No 7733112200.`,
      receivedAt: at(day(4), '19:05'),
    },
    {
      id: 'demo-p-07',
      from: 'Netflix <info@netflix.com>',
      subject: 'Your subscription payment',
      body: `Your Netflix subscription of ₹649.00 has been auto-debited via UPI on ${day(5)}. Ref 8877665544.`,
      receivedAt: at(day(5), '06:30'),
    },
    {
      id: 'demo-p-08',
      from: 'Apollo Pharmacy <care@apollopharmacy.in>',
      subject: 'Payment successful — Apollo Pharmacy',
      body: 'Payment of ₹680.00 paid to Apollo Pharmacy successfully using UPI. Ref 5566778899.',
      receivedAt: at(day(5), '17:45'),
    },
    {
      id: 'demo-p-09',
      from: 'Priya Sharma <priya.sharma@example.com>',
      subject: 'Money received — thanks!',
      body: `Received Rs 1,200.00 from Priya Sharma via UPI on ${day(6)}. Ref 4332211009.`,
      receivedAt: at(day(6), '14:15'),
    },
    {
      id: 'demo-p-10',
      from: 'BESCOM <billing@bescom.example>',
      subject: 'Electricity bill payment successful',
      body: `Payment of ₹1,240.00 paid to BESCOM for electricity bill successfully. UPI Ref No 3322110099.`,
      receivedAt: at(day(6), '20:05'),
    },
    {
      id: 'demo-p-11',
      from: 'Myntra <orders@myntra.com>',
      subject: 'Payment pending for your order',
      body: 'Your payment of ₹1,499.00 to Myntra is pending confirmation. We will update you once it is processed.',
      receivedAt: at(day(1), '16:10'),
    },
    {
      id: 'demo-p-12',
      from: 'Zomato <no-reply@zomato.com>',
      subject: 'Payment failed',
      body: `Payment of Rs 899.00 to Zomato failed on ${day(3)}. Any debited amount will be reversed automatically.`,
      receivedAt: at(day(3), '21:02'),
    },
    {
      id: 'demo-p-13',
      from: 'Rahul Sharma <rahul.sharma@example.com>',
      subject: 'Payment request',
      body: 'Rahul Sharma has requested ₹500.00 for lunch. Pay now using UPI.',
      receivedAt: at(day(1), '12:30'),
    },
    {
      id: 'demo-p-14',
      from: 'Bank Alerts <alerts@bank.example>',
      subject: 'Payment update',
      body: 'Payment update: amount 350 processed for your recent order.',
      receivedAt: at(day(1), '15:40'),
    },
    {
      id: 'demo-p-20',
      from: 'BookMyShow <updates@bookmyshow.example>',
      subject: 'Payment successful — booking confirmed',
      body: 'Payment successful for your recent booking at BookMyShow. Paid via UPI. Ref No 9911223344.',
      receivedAt: at(day(2), '19:30'),
    },
    // Previous month history gives trend and comparison insights.
    {
      id: 'demo-p-15',
      from: 'TechNova Solutions Payroll <payroll@technova.example>',
      subject: 'Salary credited — previous month',
      body: `Salary of INR 82,000.00 credited to your account XX5678 on ${day(34)} by TechNova Solutions. Ref SAL-${day(34).replaceAll('-', '')}.`,
      receivedAt: at(day(34), '09:05'),
    },
    {
      id: 'demo-p-16',
      from: 'HDFC Bank Alerts <alerts@hdfcbank.net>',
      subject: 'Debit Alert: rent paid',
      body: `Rs.18,000.00 debited from HDFC Bank A/c XX1234 on ${day(33)} to VPA sunriseproperties@hdfcbank (UPI Ref No 112233445566). -HDFC Bank`,
      receivedAt: at(day(33), '08:15'),
    },
    {
      id: 'demo-p-17',
      from: 'Swiggy <no-reply@swiggy.in>',
      subject: 'Payment successful — order receipt',
      body: 'Payment successful: Rs 380.00 paid to Swiggy. UPI Ref 223344556677.',
      receivedAt: at(day(36), '13:20'),
    },
    {
      id: 'demo-p-18',
      from: 'Zomato <no-reply@zomato.com>',
      subject: 'Payment successful — order receipt',
      body: 'Payment successful: Rs 520.00 paid to Zomato. UPI Ref 334455667788.',
      receivedAt: at(day(40), '20:20'),
    },
    {
      id: 'demo-p-19',
      from: 'Amazon India <orders@amazon.in>',
      subject: 'Payment successful — order confirmed',
      body: 'Payment of ₹1,200.00 paid to Amazon India successfully using Credit Card. Order No 404-7788991-223344.',
      receivedAt: at(day(42), '12:05'),
    },
  ];
}

function businessEmails(today) {
  const day = offset => addDays(today, -offset);
  // Mirror the reference numbers the server issues for a new business account.
  const year = today.slice(0, 4);
  return [
    {
      id: 'demo-b-01',
      from: 'HDFC Bank Business Alerts <alerts@hdfcbank.net>',
      subject: 'Credit alert: payment received from Orbit Labs',
      body: `INR 40,000.00 credited to your account XX8899 on ${day(1)} by Orbit Labs Pvt Ltd. Payment received via NEFT. UTR NEFT554433221100.`,
      receivedAt: at(day(1), '10:15'),
    },
    {
      id: 'demo-b-02',
      from: 'ICICI Bank Business <alerts@icicibank.com>',
      subject: 'Credit alert: Nexa Retail LLP payment',
      body: `Nexa Retail LLP has paid ₹25,000.00 against invoice INV-${year}-001 via NEFT on ${day(2)}. UTR N123456789.`,
      receivedAt: at(day(2), '11:40'),
    },
    {
      id: 'demo-b-03',
      from: 'Google Workspace <billing@google.com>',
      subject: 'Your Google Workspace payment receipt',
      body: `Your Google Workspace subscription of ₹1,650.00 has been charged to your Credit Card XX4321 on ${day(3)}. Ref No 7766554433.`,
      receivedAt: at(day(3), '07:20'),
    },
    {
      id: 'demo-b-04',
      from: 'HDFC Bank Business Alerts <alerts@hdfcbank.net>',
      subject: 'Debit alert: office rent paid',
      body: `Rs.8,000.00 debited from your account XX8899 on ${day(5)} to VPA sunriseproperties@hdfcbank for office rent. NEFT Ref 445566778899.`,
      receivedAt: at(day(5), '09:10'),
    },
    {
      id: 'demo-b-05',
      from: 'HDFC Bank Business Alerts <alerts@hdfcbank.net>',
      subject: 'Debit alert: advance paid to Shree Traders',
      body: `Rs.10,000.00 debited from your account XX8899 on ${day(4)} to VPA shreetraders@ybl as advance paid to Shree Traders. UPI Ref No 667788990011.`,
      receivedAt: at(day(4), '15:30'),
    },
    {
      id: 'demo-b-06',
      from: 'PixelPrint Studio <billing@pixelprint.example>',
      subject: 'Invoice INV-8891 from PixelPrint Studio',
      body: 'Invoice INV-8891 from PixelPrint Studio for ₹12,000.00, due in 15 days. Please pay by NEFT or UPI.',
      receivedAt: at(day(2), '12:00'),
    },
    {
      id: 'demo-b-07',
      from: 'CloudHost Billing <billing@cloudhost.example>',
      subject: 'Vendor payment failed',
      body: `Vendor payment of ₹8,500.00 to CloudHost Solutions failed on ${day(2)}. No amount was debited.`,
      receivedAt: at(day(2), '16:00'),
    },
    {
      id: 'demo-b-08',
      from: 'Meta Ads <billing@meta.com>',
      subject: 'Payment pending for your ads account',
      body: 'Your payment of ₹4,999.00 to Meta Ads is pending. Your ads will resume after the payment is processed.',
      receivedAt: at(day(1), '08:00'),
    },
    {
      id: 'demo-b-09',
      from: 'PixelPrint Studio <billing@pixelprint.example>',
      subject: 'Payment request for design work',
      body: 'PixelPrint Studio has requested a payment of ₹5,000.00 as an advance for design work. Pay now.',
      receivedAt: at(day(1), '12:20'),
    },
    {
      id: 'demo-b-10',
      from: 'ICICI Bank Business <alerts@icicibank.com>',
      subject: 'Partial payment received from Orbit Labs',
      body: `Partial payment of ₹3,000.00 received from Orbit Labs against invoice INV-${year}-004. UTR N998877665544.`,
      receivedAt: at(day(1), '14:50'),
    },
    {
      id: 'demo-b-11',
      from: 'Bank Alerts <alerts@bank.example>',
      subject: 'Payment update',
      body: 'Payment update: amount 350 processed for your recent order.',
      receivedAt: at(day(1), '16:30'),
    },
    // Previous month history gives revenue growth and expense trends.
    {
      id: 'demo-b-12',
      from: 'HDFC Bank Business Alerts <alerts@hdfcbank.net>',
      subject: 'Credit alert: payment received from Bluewave Foods',
      body: `INR 30,000.00 credited to your account XX8899 on ${day(35)} by Bluewave Foods Pvt Ltd. Payment received via NEFT. UTR NEFT102938475600.`,
      receivedAt: at(day(35), '10:15'),
    },
    {
      id: 'demo-b-13',
      from: 'Google Workspace <billing@google.com>',
      subject: 'Your Google Workspace payment receipt',
      body: `Your Google Workspace subscription of ₹1,650.00 has been charged to your Credit Card XX4321 on ${day(36)}. Ref No 1122003344.`,
      receivedAt: at(day(36), '07:20'),
    },
    {
      id: 'demo-b-14',
      from: 'HDFC Bank Business Alerts <alerts@hdfcbank.net>',
      subject: 'Debit alert: office rent paid',
      body: `Rs.8,000.00 debited from your account XX8899 on ${day(40)} to VPA sunriseproperties@hdfcbank for office rent. NEFT Ref 998800776655.`,
      receivedAt: at(day(40), '09:10'),
    },
  ];
}

/** Sample transaction emails for the built-in sandbox mailbox (no Google account needed). */
export function getDemoEmails(mode = 'personal', now = new Date()) {
  const today = todayInTimeZone(process.env.APP_TIME_ZONE || 'Asia/Kolkata', now);
  return mode === 'business' ? businessEmails(today) : personalEmails(today);
}
