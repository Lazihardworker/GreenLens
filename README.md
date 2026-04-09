# GreenLens 🌿

Environmental monitoring app - report pollution, track issues, make a difference.

## Features

- Report environmental issues with AI-powered waste detection
- Interactive map with markers and heatmap
- User authentication and profiles
- Gamification with points and badges
- Real-time updates via WebSocket
- Dark mode
- PWA support - works offline
- Admin dashboard
- Rate limiting & security headers

## Tech Stack

- **Frontend**: HTML, CSS, JavaScript (PWA)
- **Backend**: Node.js, Express, Prisma, PostgreSQL
- **AI**: TensorFlow.js MobileNet
- **Real-time**: Socket.io
- **Security**: Helmet, rate limiting, CORS
- **DevOps**: Docker, Vercel, Render

---

## Quick Start (Development)

```bash
# Backend
cd backend
npm install
npx prisma generate
npx prisma db push
npm run dev

# Frontend (new terminal)
npx serve frontend -p 8080
```

Open http://localhost:8080

---

## Deploy to Vercel (Frontend)

### Option 1: Vercel CLI

```bash
npm i -g vercel
vercel
```

### Option 2: GitHub + Vercel

1. Push to GitHub
2. Go to https://vercel.com/new
3. Import repository
4. Add environment variable:
   - `API_URL` = https://your-backend-url.com/api

---

## Deploy Backend (Required for Production)

### Option 1: Render (Recommended)

1. Create Web Service at https://render.com
2. Connect GitHub, set root to `backend`
3. Add environment variables:
   - `DATABASE_URL` = PostgreSQL connection string
   - `JWT_SECRET` = Your secret key
   - `FRONTEND_URL` = Your Vercel frontend URL
   - `NODE_ENV` = production

### Option 2: Docker

```bash
docker-compose up -d
```

---

## Environment Variables

### Frontend (Vercel)
| Variable | Description |
|----------|-------------|
| `API_URL` | Backend API URL |

### Backend
| Variable | Description | Default |
|----------|-------------|---------|
| `PORT` | Server port | 3001 |
| `JWT_SECRET` | JWT signing key | (required) |
| `DATABASE_URL` | PostgreSQL connection | (required) |
| `MAP_PROVIDER` | Map tiles | openstreetmap |
| `MAPBOX_ACCESS_TOKEN` | Mapbox API key | (optional) |

---

## Project Structure

```
GreenLens/
├── frontend/              # Deploy to Vercel
│   ├── index.html
│   ├── style.css
│   ├── script.js
│   ├── sw.js
│   └── manifest.json
├── backend/               # Deploy separately
│   ├── src/server.ts
│   ├── prisma/schema.prisma
│   └── Dockerfile
├── vercel.json           # Vercel config
├── docker-compose.yml
└── README.md
```

---

## API Endpoints

- `POST /api/auth/register` - Register
- `POST /api/auth/login` - Login
- `GET /api/auth/me` - Current user
- `GET /api/reports` - List reports
- `POST /api/reports` - Create report
- `GET /api/health` - Health check
- `GET /api/config` - Map config

---

## Default Admin

```sql
UPDATE "User" SET role = 'admin' WHERE email = 'your@email.com';
```

---

## License

MIT
