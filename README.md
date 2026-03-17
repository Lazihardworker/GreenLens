# GreenLens 🌿

Environmental monitoring app - report pollution, track issues, make a difference.

## Features

- Report environmental issues with AI-powered waste detection
- Interactive map with markers and heatmap
- User authentication and profiles
- Gamification with points and badges
- Real-time updates
- Dark mode
- PWA support - works offline
- Admin dashboard

## Tech Stack

- **Frontend**: HTML, CSS, JavaScript
- **Backend**: Node.js, Express, Prisma, SQLite
- **AI**: TensorFlow.js MobileNet
- **Real-time**: Socket.io

## Getting Started

### Prerequisites
- Node.js 18+
- npm

### Installation

```bash
# Backend
cd backend
npm install

# Generate Prisma client
npx prisma generate

# Push database
npx prisma db push

# Start server
npm run dev
```

### Run Frontend

```bash
# From project root
npx serve .
# or
python3 -m http.server 8080
```

Open http://localhost:8080

## Default Admin

Register with email and set role to "admin" directly in database, or use the app as a regular user.

## API Endpoints

- `GET /api/reports` - All reports
- `POST /api/reports` - Create report
- `GET /api/auth/register` - Register
- `POST /api/auth/login` - Login
- `GET /api/users/leaderboard` - Leaderboard
- `GET /api/export` - Export CSV (admin)

## License

MIT
