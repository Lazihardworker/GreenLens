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

dotenv.config();

const app = express();
const httpServer = createServer(app);
const io = new Server(httpServer, {
  cors: { origin: '*', methods: ['GET', 'POST'] }
});

const prisma = new PrismaClient();
const PORT = process.env.PORT || 3001;
const JWT_SECRET = process.env.JWT_SECRET || 'greenlens-secret-key';

app.use(cors());
app.use(express.json());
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
    
    const report = await prisma.report.create({
      data: {
        category,
        description,
        latitude: parseFloat(latitude),
        longitude: parseFloat(longitude),
        imageUrl: req.file ? `/uploads/${req.file.filename}` : null,
        aiResult: aiResult || null,
        userId: req.user?.id || null
      }
    });
    
    if (req.user) {
      await prisma.user.update({
        where: { id: req.user.id },
        data: { points: { increment: 10 } }
      });
      
      const user = await prisma.user.findUnique({ where: { id: req.user.id } });
      if (user && user.points >= 50 && user.points < 60) {
        const bronzeBadge = await prisma.badge.findFirst({ where: { name: 'Bronze Reporter' } });
        if (bronzeBadge) {
          await prisma.userBadge.create({
            data: { userId: req.user.id, badgeId: bronzeBadge.id }
          });
        }
      }
      if (user && user.points >= 100 && user.points < 110) {
        const silverBadge = await prisma.badge.findFirst({ where: { name: 'Silver Reporter' } });
        if (silverBadge) {
          await prisma.userBadge.create({
            data: { userId: req.user.id, badgeId: silverBadge.id }
          });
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
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

io.on('connection', (socket) => {
  console.log('Client connected');
  socket.on('disconnect', () => console.log('Client disconnected'));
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

seedBadges().then(() => {
  httpServer.listen(PORT, () => {
    console.log(`🌿 GreenLens API running on http://localhost:${PORT}`);
  });
});
