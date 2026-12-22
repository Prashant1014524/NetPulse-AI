import 'dotenv/config';
import { randomUUID } from 'node:crypto';
import express, { Request, Response, NextFunction } from 'express';
import cors from 'cors';
import mongoose from 'mongoose';
import path from 'path';
import fs from 'fs';
import { initializeRedis, isRedisConnected } from './redis/redisClient';
import { authRoutes, requireAccount } from './routes/auth';
import { apiRateLimit } from './middleware/apiRateLimit';
import { configuredProvider } from './services/llmClient';

import casesRoutes from './routes/cases';
import reviewsRoutes from './routes/reviews';
import dashboardRoutes from './routes/dashboard';
import evaluationRoutes from './routes/evaluation';
import auditRoutes from './routes/audit';
import troubleshootRoutes from './routes/troubleshoot';
import monitoringRoutes from './routes/monitoring';
import knowledgeRoutes from './routes/knowledge';
import chatRoutes from './routes/chat';
import incidentRoutes from './routes/incidents';

const app = express();
const PORT = Number(process.env.PORT) || 5002;
app.disable('x-powered-by');

const allowedOrigins = new Set(
  (process.env.CLIENT_ORIGINS || 'http://localhost:3002')
    .split(',')
    .map(origin => origin.trim())
    .filter(Boolean)
);

// Middleware
app.use((req, res, next) => {
  const requestedId = req.get('X-Request-ID') || '';
  res.locals.requestId = /^[a-zA-Z0-9._-]{1,64}$/.test(requestedId) ? requestedId : randomUUID();
  res.setHeader('X-Request-ID', res.locals.requestId);
  next();
});
app.use(cors({ origin: (origin, callback) => callback(null, !origin || allowedOrigins.has(origin)) }));
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});
app.use(express.json({ limit: '256kb' }));
app.use('/api', apiRateLimit);

// Track DB connection state
app.locals.dbConnected = false;

// MongoDB connection with graceful fallback
const MONGODB_URI = process.env.MONGODB_URI || 'mongodb://localhost:27017/netsage';

mongoose.connect(MONGODB_URI, {
  serverSelectionTimeoutMS: 5000,
  connectTimeoutMS: 5000
})
  .then(() => {
    console.log('✅ MongoDB connected');
    console.log('   Persistent review storage: MongoDB');
    app.locals.dbConnected = true;
  })
  .catch((err: Error) => {
    if (process.env.REQUIRE_MONGODB === 'true') {
      console.error('MongoDB is required at startup:', err.message);
      process.exit(1);
    }
    console.warn('⚠️  MongoDB not available — review storage will use local JSON files');
    console.warn(`   (${err.message})`);
    app.locals.dbConnected = false;
  });

// Handle connection events
mongoose.connection.on('disconnected', () => {
  console.warn('⚠️  MongoDB disconnected — reviews and audit records will use the durable JSON fallback');
  app.locals.dbConnected = false;
});
mongoose.connection.on('reconnected', () => {
  console.log('✅ MongoDB reconnected — persistent database storage restored');
  app.locals.dbConnected = true;
});

// Redis is optional; initialize it eagerly so /api/health reports its actual state.
initializeRedis();

// Routes
app.use('/api/auth', authRoutes);
app.use('/api', (req, res, next) => {
  if (req.path === '/health' || req.method === 'OPTIONS') return next();
  return requireAccount(req, res, next);
});
app.use('/api/cases', casesRoutes);
app.use('/api/reviews', reviewsRoutes);
app.use('/api/dashboard', dashboardRoutes);
app.use('/api/evaluation', evaluationRoutes);
app.use('/api/audit', auditRoutes);
app.use('/api/troubleshoot', troubleshootRoutes);
app.use('/api/monitoring', monitoringRoutes);
app.use('/api/knowledge', knowledgeRoutes);
app.use('/api/chats', chatRoutes);
app.use('/api/incidents', incidentRoutes);

// Health check reports configured services without exposing credentials.
app.get('/api/health', (_req: Request, res: Response) => {
  const provider = configuredProvider();
  res.json({
    status: 'ok',
    db: app.locals.dbConnected ? 'connected' : 'json-file-fallback',
    redis: isRedisConnected() ? 'connected' : 'unavailable',
    aiMode: provider?.name || 'demo',
    aiModel: provider?.model || null,
    timestamp: new Date().toISOString()
  });
});

// Serve the built React client (single fullstack service)
const clientDist = path.join(__dirname, '..', '..', 'frontend', 'dist');
if (fs.existsSync(clientDist)) {
  app.use(express.static(clientDist));
  app.get('*', (req: Request, res: Response, next: NextFunction) => {
    if (req.path.startsWith('/api/')) return next();
    res.sendFile(path.join(clientDist, 'index.html'));
  });
}

// Start server
app.listen(PORT, '0.0.0.0', () => {
  console.log(`\n🚀 NetPulse AI Server running on http://localhost:${PORT}`);
  console.log(`   AI Mode: ${configuredProvider()?.name || 'demo'}`);
});
