<p align="center">
  <img src="web/public/favicon.png" alt="VaravuSelavu Logo" width="110" />
</p>

<h1 align="center">VaravuSelavu (வரவு செலவு)</h1>

<p align="center">
  <strong>Personal Finance, Cashflow &amp; Investment Tracker for Web and Mobile</strong><br/>
  Track Income, Expenses, Account Transfers, Budgets, Bill Reminders, Savings Goals &amp; Investments in one simple app.
</p>

---

## Output Screenshots

<p align="center">
  <img src="docs/screenshots/web-dashboard.png" alt="VaravuSelavu Web Dashboard" width="48%" />
  <img src="docs/screenshots/mobile-app.jpg" alt="VaravuSelavu Mobile App" width="26%" />
</p>

---

## Features

- **Income, Expenses &amp; Transfers**: Log daily income and expenses across Cash, Bank, UPI, Card, and Wallet accounts, or transfer funds between accounts with automatic balance updates.
- **Day, Week, Month &amp; Year Tracking**: View cashflow summaries by day, week, month, or year—with automatic **carry-forward** of closing balances into the next period.
- **Top Spending Breakdown**: Visual progress bars on the Home screen highlighting your Top 5 expense categories.
- **Investment Portfolio**: Track Stocks, Mutual Funds, ETFs, Crypto, Fixed Deposits, Gold, and Real Estate. Enter market price or **returns amount** directly, record Buy/Sell/Dividend activity, and reflect investment transactions in your cashflow.
- **Budgets, Bill &amp; EMI Reminders &amp; Savings Goals**: Set monthly category spending limits, track recurring due bills (Rent, EB, Recharge, EMI) with 1-click **Pay Now**, and monitor progress toward savings goals.
- **Offline-First Mobile + Online Cloud Sync**: Mobile app works **100% offline** (`AsyncStorage`) with 1-tap **Website Cloud Sync** (PostgreSQL on Render), plus **Offline `.json` Backup &amp; Restore**.
- **App PIN Lock &amp; Tamil/English Toggle**: Protect your app with a 4-digit PIN and switch between **English** and **தமிழ் (Tamil)** in one tap.
- **Search, Filters &amp; Reports**: Filter by transaction type, search by notes/category, filter by custom date range, export **CSV** (Web &amp; Mobile), and print/save a **PDF Statement** (Web).
- **One-Time Login &amp; Daily Reminders**: Persistent login across restarts and default 9:00 PM daily phone reminders.

---

## Tech Stack

- **Backend**: FastAPI, SQLAlchemy (async), asyncpg, PostgreSQL 15
- **Web App**: React 18, TypeScript, Vite, Lucide Icons
- **Mobile App**: Expo (SDK 52), React Native, TypeScript, AsyncStorage, Expo Notifications &amp; Sharing

---

## Project Structure

```text
├── backend/            # FastAPI REST API, SQLAlchemy models, PostgreSQL schema (init.sql)
├── web/                # React + Vite web application
├── mobile/             # Expo React Native Android/iOS application & EAS config
├── docker-compose.yml  # Local PostgreSQL 15 container setup
├── render.yaml         # Cloud deployment blueprint (Render Web Service + PostgreSQL)
└── LICENSE             # MIT License
```

---

## Quick Start

### 1. Database &amp; Backend
```powershell
# Start PostgreSQL (via Docker Compose or local PostgreSQL 15 on port 5432)
docker compose up -d

# Start FastAPI backend
cd backend
.\venv\Scripts\python.exe -m uvicorn main:app --host 0.0.0.0 --port 8000
```
API docs are available at `http://127.0.0.1:8000/docs`.

### 2. Web App
```powershell
cd web
npm install
npm run dev
```
Open `http://127.0.0.1:5173/`.

### 3. Mobile App &amp; Android APK
```powershell
cd mobile
npm install
npx expo start
```
To build an installable Android `.apk` with Expo EAS:
```powershell
cd mobile
eas login
eas build -p android --profile preview
```

---

## License

Licensed under the [MIT License](LICENSE).
