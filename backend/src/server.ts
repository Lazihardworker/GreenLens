import express from 'express';
import cors from 'cors';
import path from 'path';
import { PrismaClient } from '@prisma/client';
import multer from 'multer';
import { v4 as uuidv4 } from 'uuid';
import dotenv from 'dotenv';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { createServer } from 'http';
import { Server } from 'socket.io';
import helmet from 'helmet';
import compression from 'compression';
import rateLimit from 'express-rate-limit';
import hpp from 'hpp';
import morgan from 'morgan';

dotenv.config();

const app = express();
const httpServer = createServer(app);

const isProduction = process.env.NODE_ENV === 'production';
const FRONTEND_URL = process.env.FRONTEND_URL || 'http://localhost:8080';

const io = new Server(httpServer, {
  cors: {
    origin: isProduction ? FRONTEND_URL : '*',
    methods: ['GET', 'POST'],
    credentials: true
  }
});

const prisma = new PrismaClient();
const PORT = process.env.PORT || 3001;
const JWT_SECRET = process.env.JWT_SECRET || 'greenlens-secret-key';

app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'", "'unsafe-inline'", 'https://cdn.jsdelivr.net', 'https://unpkg.com'],
      styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
      fontSrc: ["'self'", 'https://fonts.gstatic.com'],
      imgSrc: ["'self'", 'data:', 'blob:', '*'],
      connectSrc: ["'self'", 'wss:', 'https:']
    }
  }
}));
app.use(compression());
app.use(hpp());

const limiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 100,
  message: { error: 'Too many requests, please try again later' },
  standardHeaders: true,
  legacyHeaders: false
});

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  message: { error: 'Too many authentication attempts, please try again later' }
});

app.use('/api/', limiter);
app.use('/api/auth/login', authLimiter);
app.use('/api/auth/register', authLimiter);

app.use(cors({
  origin: isProduction ? FRONTEND_URL : '*',
  credentials: true
}));

app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));

if (!isProduction) {
  app.use(morgan('dev'));
}

app.use('/uploads', express.static(path.join(__dirname, '../uploads')));

const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    cb(null, path.join(__dirname, '../uploads'));
  },
  filename: (req, file, cb) => {
    const ext = file.originalname.split('.').pop();
    cb(null, `${uuidv4()}.${ext}`);
  },
});

const upload = multer({ storage });

const authenticate = (req: any, res: any, next: any) => {
  const token = req.headers.authorization?.split(' ')[1];
  if (!token) {
    req.user = null;
    return next();
  }
  try {
    const decoded = jwt.verify(token, JWT_SECRET) as any;
    req.user = decoded;
    next();
  } catch {
    req.user = null;
    next();
  }
};

const requireAuth = (req: any, res: any, next: any) => {
  if (!req.user) {
    return res.status(401).json({ error: 'Authentication required' });
  }
  next();
};

const requireAdmin = (req: any, res: any, next: any) => {
  if (!req.user || req.user.role !== 'admin') {
    return res.status(403).json({ error: 'Admin access required' });
  }
  next();
};

app.post('/api/auth/register', async (req, res) => {
  try {
    const { email, password, name } = req.body;
    
    if (!email || !password || !name) {
      return res.status(400).json({ error: 'All fields are required' });
    }
    
    if (password.length < 6) {
      return res.status(400).json({ error: 'Password must be at least 6 characters' });
    }
    
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(email)) {
      return res.status(400).json({ error: 'Invalid email format' });
    }
    
    const hashedPassword = await bcrypt.hash(password, 10);
    
    const user = await prisma.user.create({
      data: { email, password: hashedPassword, name }
    });
    
    const token = jwt.sign({ id: user.id, email: user.email, role: user.role }, JWT_SECRET, { expiresIn: '7d' });
    res.json({ token, user: { id: user.id, email: user.email, name: user.name, role: user.role, points: user.points } });
  } catch (error) {
    res.status(400).json({ error: 'Email already exists' });
  }
});

app.post('/api/auth/login', async (req, res) => {
  try {
    const { email, password } = req.body;
    
    if (!email || !password) {
      return res.status(400).json({ error: 'Email and password are required' });
    }
    
    const user = await prisma.user.findUnique({ where: { email } });
    
    if (!user || !(await bcrypt.compare(password, user.password))) {
      return res.status(401).json({ error: 'Invalid credentials' });
    }
    
    const token = jwt.sign({ id: user.id, email: user.email, role: user.role }, JWT_SECRET, { expiresIn: '7d' });
    res.json({ token, user: { id: user.id, email: user.email, name: user.name, role: user.role, points: user.points } });
  } catch (error) {
    res.status(500).json({ error: 'Login failed' });
  }
});

app.get('/api/auth/me', authenticate, async (req: any, res) => {
  if (!req.user) return res.json({ user: null });
  
  const user = await prisma.user.findUnique({
    where: { id: req.user.id },
    include: { badges: { include: { badge: true } } }
  });
  
  if (!user) return res.json({ user: null });
  
  res.json({
    user: { id: user.id, email: user.email, name: user.name, role: user.role, points: user.points, badges: user.badges }
  });
});

app.get('/api/reports', async (req, res) => {
  try {
    const reports = await prisma.report.findMany({
      orderBy: { createdAt: 'desc' },
      include: { user: { select: { name: true } } }
    });
    res.json(reports);
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch reports' });
  }
});

app.get('/api/reports/user', authenticate, requireAuth, async (req: any, res) => {
  try {
    const reports = await prisma.report.findMany({
      where: { userId: req.user.id },
      orderBy: { createdAt: 'desc' }
    });
    res.json(reports);
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch reports' });
  }
});

app.get('/api/reports/stats', async (req, res) => {
  try {
    const reports = await prisma.report.findMany();
    
    const stats = {
      total: reports.length,
      plastic: reports.filter(r => r.category.includes('Plastic')).length,
      drain: reports.filter(r => r.category.includes('Drain')).length,
      water: reports.filter(r => r.category.includes('Water')).length,
      air: reports.filter(r => r.category.includes('Air')).length,
      resolved: reports.filter(r => r.status === 'resolved').length
    };
    
    res.json(stats);
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch stats' });
  }
});

app.post('/api/reports', authenticate, upload.single('image'), async (req: any, res) => {
  try {
    const { category, description, latitude, longitude, aiResult } = req.body;
    
    const validCategories = ['Plastic Waste', 'Blocked Drain', 'Water Pollution', 'Air Pollution'];
    if (!category || !validCategories.includes(category)) {
      return res.status(400).json({ error: 'Invalid category' });
    }
    
    const lat = parseFloat(latitude);
    const lng = parseFloat(longitude);
    if (isNaN(lat) || isNaN(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
      return res.status(400).json({ error: 'Invalid coordinates' });
    }
    
    const report = await prisma.report.create({
      data: {
        category,
        description: description?.substring(0, 500) || '',
        latitude: lat,
        longitude: lng,
        imageUrl: req.file ? `/uploads/${req.file.filename}` : null,
        aiResult: aiResult || null,
        userId: req.user?.id || null
      }
    });
    
    if (req.user) {
      const prevUser = await prisma.user.findUnique({ where: { id: req.user.id } });
      const prevPoints = prevUser?.points || 0;
      
      await prisma.user.update({
        where: { id: req.user.id },
        data: { points: { increment: 10 } }
      });
      
      const user = await prisma.user.findUnique({ where: { id: req.user.id } });
      const newPoints = user?.points || 0;
      
      const badgesToCheck = [
        { name: 'Bronze Reporter', min: 50, max: 60 },
        { name: 'Silver Reporter', min: 100, max: 110 },
        { name: 'Gold Reporter', min: 500, max: 510 }
      ];
      
      for (const badgeCheck of badgesToCheck) {
        if (prevPoints < badgeCheck.min && newPoints >= badgeCheck.min) {
          const badge = await prisma.badge.findFirst({ where: { name: badgeCheck.name } });
          if (badge) {
            const existingBadge = await prisma.userBadge.findFirst({
              where: { userId: req.user.id, badgeId: badge.id }
            });
            if (!existingBadge) {
              await prisma.userBadge.create({
                data: { userId: req.user.id, badgeId: badge.id }
              });
            }
          }
        }
      }
    }
    
    const reportWithUser = await prisma.report.findUnique({
      where: { id: report.id },
      include: { user: { select: { name: true } } }
    });
    
    io.emit('newReport', reportWithUser);
    
    res.status(201).json(report);
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Failed to create report' });
  }
});

app.patch('/api/reports/:id/status', authenticate, requireAdmin, async (req, res) => {
  try {
    const { status } = req.body;
    const report = await prisma.report.update({
      where: { id: req.params.id },
      data: { status }
    });
    io.emit('reportUpdated', report);
    res.json(report);
  } catch (error) {
    res.status(500).json({ error: 'Failed to update report' });
  }
});

app.delete('/api/reports/:id', authenticate, requireAdmin, async (req, res) => {
  try {
    await prisma.report.delete({ where: { id: req.params.id } });
    io.emit('reportDeleted', req.params.id);
    res.json({ message: 'Report deleted' });
  } catch (error) {
    res.status(500).json({ error: 'Failed to delete report' });
  }
});

app.get('/api/users/leaderboard', async (req, res) => {
  try {
    const users = await prisma.user.findMany({
      select: { id: true, name: true, points: true, badges: { include: { badge: true } } },
      orderBy: { points: 'desc' },
      take: 10
    });
    res.json(users);
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch leaderboard' });
  }
});

app.get('/api/badges', async (req, res) => {
  try {
    const badges = await prisma.badge.findMany();
    res.json(badges);
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch badges' });
  }
});

app.get('/api/export', authenticate, requireAdmin, async (req, res) => {
  try {
    const reports = await prisma.report.findMany({ orderBy: { createdAt: 'desc' } });
    
    const csv = [
      'ID,Category,Description,Latitude,Longitude,Status,Created At',
      ...reports.map(r => `"${r.id}","${r.category}","${(r.description || '').replace(/"/g, '""')}",${r.latitude},${r.longitude},"${r.status}","${r.createdAt}"`)
    ].join('\n');
    
    res.setHeader('Content-Type', 'text/csv');
    res.setHeader('Content-Disposition', 'attachment; filename=greenlens-reports.csv');
    res.send(csv);
  } catch (error) {
    res.status(500).json({ error: 'Failed to export data' });
  }
});

app.get('/api/health', (req, res) => {
  res.json({
    status: 'ok',
    timestamp: new Date().toISOString(),
    uptime: process.uptime(),
    environment: process.env.NODE_ENV || 'development'
  });
});

app.get('/api/stats', async (req, res) => {
  try {
    const [reportCount, userCount, resolvedCount] = await Promise.all([
      prisma.report.count(),
      prisma.user.count(),
      prisma.report.count({ where: { status: 'resolved' } })
    ]);
    res.json({ reports: reportCount, users: userCount, resolved: resolvedCount });
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch stats' });
  }
});

app.get('/api/config', (req, res) => {
  const mapProvider = process.env.MAP_PROVIDER || 'openstreetmap';
  res.json({
    map: {
      provider: mapProvider,
      mapboxToken: mapProvider === 'mapbox' ? process.env.MAPBOX_ACCESS_TOKEN : null,
      defaultCenter: {
        lat: parseFloat(process.env.DEFAULT_MAP_CENTER_LAT || '6.5244'),
        lng: parseFloat(process.env.DEFAULT_MAP_CENTER_LNG || '3.3792')
      },
      defaultZoom: parseInt(process.env.DEFAULT_MAP_ZOOM || '12')
    }
  });
});

app.use((req, res) => {
  res.status(404).json({ error: 'Not found' });
});

app.use((err: any, req: any, res: any, next: any) => {
  console.error(err.stack);
  res.status(500).json({ error: isProduction ? 'Internal server error' : err.message });
});

io.on('connection', (socket) => {
  console.log('Client connected:', socket.id);
  socket.on('disconnect', () => console.log('Client disconnected:', socket.id));
});

async function seedBadges() {
  const badges = [
    { id: 'first-report', name: 'First Report', description: 'Submit your first report', icon: '🌱' },
    { id: 'bronze-reporter', name: 'Bronze Reporter', description: 'Earn 50 points', icon: '🥉' },
    { id: 'silver-reporter', name: 'Silver Reporter', description: 'Earn 100 points', icon: '🥈' },
    { id: 'gold-reporter', name: 'Gold Reporter', description: 'Earn 500 points', icon: '🥇' },
    { id: 'eco-hero', name: 'Eco Hero', description: 'Submit 100 reports', icon: '🦸' },
    { id: 'community-leader', name: 'Community Leader', description: 'Top contributor', icon: '👑' }
  ];
  
  for (const badge of badges) {
    await prisma.badge.upsert({
      where: { id: badge.id },
      update: {},
      create: badge
    });
  }
}

async function gracefulShutdown() {
  console.log('\nShutting down gracefully...');
  io.close();
  httpServer.close();
  await prisma.$disconnect();
  process.exit(0);
}

process.on('SIGTERM', gracefulShutdown);
process.on('SIGINT', gracefulShutdown);

seedBadges().then(() => {
  httpServer.listen(PORT, () => {
    console.log(`🌿 GreenLens API running on http://localhost:${PORT}`);
    console.log(`Environment: ${process.env.NODE_ENV || 'development'}`);
  });
});
