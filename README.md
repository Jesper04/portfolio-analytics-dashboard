# Reodor — personal portfolio dashboard

A private dashboard that runs on your own computer. It reads one local file, `data/transactions.csv`, plus free daily prices from Yahoo Finance. It does not connect to Google.

## Run

```bash
npm install
npm --prefix server install
npm run dev          # API on :3001 and the site on http://localhost:5173
```

The reload button in the top bar re-reads the CSV and fetches any new prices.

## Data

`data/` is git-ignored: your portfolio data never goes into the repository.

| File | What it is |
|---|---|
| `data/ledger-raw.txt` | A copy of the Ledger tab of the "Account Transactions" sheet, made through Claude's Google Sheets connector, without the descriptions |
| `data/transactions.csv` | Made from the raw copy by `npm run csv` (`scripts/ledger-to-csv.mjs`), which also prints a check summary |

Columns: `date, ticker, action, quantity, price, currency, fees`.

- **action** is `buy`, `sell`, `dividend`, `deposit`, `withdrawal`, `fee`, `interest` or `split`.
- **Buys and sells:** `price` is £ per share as charged by HL (FX included), and `fees` is the dealing charge.
- **Cash rows:** `price` is the £ amount, always positive. The action says which way the money went.
- **Splits:** `quantity` is the number of extra shares.

Tickers are Yahoo Finance symbols (e.g. `PSH.L`, `UMG.AS`, `CSU.TO`). `TR27` is the UK gilt.

To update the data, ask Claude to "refresh the CSV from my Google Sheet".

## Prices

- **Source:** daily closes come from Yahoo Finance's public chart endpoint, which needs no account or API key.
- **Cache:** prices are saved in `server/cache/prices/` (git-ignored). A closed position is downloaded once and never again. Open positions, FX rates and the benchmark are topped up with the latest days at most every 6 hours.
- **Conversion to £:** each close is multiplied by the GBP FX rate for that same day (`GBPUSD=X`, `GBPEUR=X`, `GBPCAD=X`, `GBPCHF=X`). London prices quoted in pence are divided by 100.
- **Splits:** Yahoo adjusts its history for splits, so the app reverses that to get the price that applied to the shares you actually held (e.g. the Marubeni ADR ratio change).
- **No market price:** the gilt moves in a straight line from its purchase price to £100 per £100 nominal at maturity on 7 Dec 2027. Coupons arrive as cash in the ledger. A security with no Yahoo history is valued at its own trade prices; this is currently only Mercer (MERC), in 2025–26.

## How the returns are calculated

The account is valued every calendar day from the first deposit:

```
value = cash + Σ shares held × closing price in £
```

**Cash** is the running total of every row in the CSV:

| Cash goes up with | Cash goes down with |
|---|---|
| deposits, sales (net of charges), dividends, interest | withdrawals, purchases (including charges), platform fees |

**External flows** are only deposits and withdrawals: money moving between you and the account. Dividends, interest, platform fees and dealing charges stay inside the account, so they raise or lower the return.

**Time-weighted return (TWR).** This is the return of the account itself, the figure to compare with a fund or index.
- Each day's return is `(value today − flows today) ÷ value yesterday`.
- Flows count at the end of the day, because valuations use closing prices.
- The daily returns are multiplied together, so the size and timing of deposits and withdrawals don't affect the result.
- It is measured on the whole account, cash included, so uninvested cash pulls it down.
- **Per calendar year:** the chain from the last day of the previous year to the last day of the year. The first year starts at the first deposit; the current year runs to today.
- **Since inception, per year:** `(1 + cumulative) ^ (1 / years) − 1`.

**Holdings-only TWR.** The same daily chain, but only for the shares, excluding cash.
- Purchases (including dealing charges) count as money going in.
- Sales (after charges) and dividends count as money coming out, so dividends count as part of the holdings' return.
- Interest on cash and platform fees are left out, because they belong to the cash.
- Days that start with no shares held are skipped.
- Dealing charges, which include HL's FX margin and stamp duty, are a cost of the holdings, so this figure is net of trading costs. On a small portfolio they are a large effect. Your "Account Transactions" sheet treats them differently, so its "Your holdings" figure is higher.

**Money-weighted return (IRR).** This is your personal return: it does depend on when you added money. It is the annual rate `r` that makes

```
Σ flow × (1 + r) ^ −(days since first flow ÷ 365) = 0
```

counting each deposit as negative, each withdrawal as positive, and today's account value as a final positive flow.

**Benchmark.** The S&P 500 Total Return index (`^SP500TR`, dividends reinvested, in USD) divided by the same day's `GBPUSD=X` rate gives a £ series. It is indexed to 100 on the first deposit date, like the portfolio, and its per-year and annualised figures use exactly the same dates. It has no fund fee or withholding tax deducted.

**Same cash flows into the S&P 500.** A "what if" account:
- On each deposit date, that amount buys units of the £ S&P 500 total return series at that day's level.
- Each withdrawal sells units the same way.
- Its value today is units × today's level, and its IRR uses the same dates and amounts as yours.
- So it answers: "if every pound I put in had gone into an S&P 500 tracker on the same day, what would I have now?" It assumes no fund fee or withholding tax.

**Holdings.** Cost is the UK-style average cost pool, including dealing charges. Selling part of a holding removes a proportional share of the cost. Unrealised gain = market value − cost.

## Financial statements

Built per calendar year from the ledger and the daily valuation, like a fund's annual accounts. The first year starts at the first transaction and the current year runs to today.

- **Income statement.**
  - Dividends + interest + realised capital gains = total realised income.
  - Minus HL platform fees = net realised profit.
  - Plus the change in unrealised gains = total return for the year.
  - Realised gains are sale proceeds after charges minus the average cost of the shares sold. Dealing charges are inside cost, so they are not a separate line.
- **Balance sheet.**
  - Investments at market value + cash = total assets.
  - Net capital paid in + retained returns = total equity.
- **Cash flow.**
  - Operating: dividends, interest and fees.
  - Investing: purchases and sale proceeds.
  - Financing: deposits and withdrawals.
  - The three add up to the change in cash.
- **Notes.**
  - Investments at cost, unrealised gains and dealing charges.
  - Ongoing charges = platform fees ÷ average daily net assets.
  - The number of holdings at the period end.
- **Checks.** Each statement has a check row that should be 0. If a year doesn't balance, the dashboard shows a warning.

## Adding another portfolio

The API serves views from `server/lib/portfolio.js` (`VIEWS`), and the site lists them in `src/App.jsx` (`VIEWS`). Reodor Partners will be added there with its own CSV. The switch in the top bar appears automatically once there are two views.

## Tests

```bash
npm test
```
