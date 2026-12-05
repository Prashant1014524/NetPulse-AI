import 'dotenv/config';
import express, { Request, Response, NextFunction } from 'express';
import cors from 'cors';
import mongoose from 'mongoose';
import path from 'path';
import fs from 'fs';
import { initializeRedis, isRedisConnected } from './redis/redisClient';

import casesRoutes from './routes/cases';
import reviewsRoutes from './routes/reviews';
import dashboardRoutes from './routes/dashboard';
import evaluationRoutes from './routes/evaluation';
import auditRoutes from './routes/audit';
import troubleshootRoutes from './routes/troubleshoot';

const app = express();
const PORT = Number(process.env.PORT) || 5002;
app.disable('x-powered-by');

const allowedOrigins = new Set(
  (process.env.CLIENT_ORIGINS || 'http://localhost:3002')
    .split(',')
    .map(origin => origin.trim())
    .filter(Boolean)
);
const requestWindows = new Map<string, { count: number; resetAt: number }>();
const requestWindowMs = 60_000;
const maxRequestsPerWindow = 300;

function apiRateLimit(req: Request, res: Response, next: NextFunction): void {
  const now = Date.now();
  const key = req.ip || req.socket.remoteAddress || 'unknown';
  let bucket = requestWindows.get(key);
  if (!bucket || bucket.resetAt <= now) {
    bucket = { count: 0, resetAt: now + requestWindowMs };
    requestWindows.set(key, bucket);
  }
  bucket.count += 1;
  res.setHeader('RateLimit-Limit', String(maxRequestsPerWindow));
  res.setHeader('RateLimit-Remaining', String(Math.max(0, maxRequestsPerWindow - bucket.count)));
  res.setHeader('RateLimit-Reset', String(Math.ceil(bucket.resetAt / 1000)));
  if (bucket.count > maxRequestsPerWindow) {
    res.status(429).json({ error: 'Too many API requests. Please wait and try again.' });
    return;
  }
  next();
}

const requestWindowCleanup = setInterval(() => {
  const now = Date.now();
  for (const [key, bucket] of requestWindows) {
    if (bucket.resetAt <= now) requestWindows.delete(key);
  }
}, requestWindowMs);
requestWindowCleanup.unref();

// Middleware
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
app.use('/api/cases', casesRoutes);
app.use('/api/reviews', reviewsRoutes);
app.use('/api/dashboard', dashboardRoutes);
app.use('/api/evaluation', evaluationRoutes);
app.use('/api/audit', auditRoutes);
app.use('/api/troubleshoot', troubleshootRoutes);

// Health check reports configured services without exposing credentials.
app.get('/api/health', (_req: Request, res: Response) => {
  res.json({
    status: 'ok',
    db: app.locals.dbConnected ? 'connected' : 'json-file-fallback',
    redis: isRedisConnected() ? 'connected' : 'unavailable',
    aiMode: process.env.GROQ_API_KEY ? 'groq' : 'demo',
    aiModel: process.env.GROQ_API_KEY ? (process.env.GROQ_MODEL || 'openai/gpt-oss-120b') : null,
    timestamp: new Date().toISOString()
  });
});

// Serve the built React client (single fullstack service)
const clientDist = path.join(__dirname, '..', '..', 'client', 'dist');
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
  console.log(`   AI Mode: ${process.env.GROQ_API_KEY ? 'Groq API' : 'Demo (no API key)'}`);
});
