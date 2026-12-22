import { Request, Response, NextFunction } from 'express';

const requestWindows = new Map<string, { count: number; resetAt: number }>();
const requestWindowMs = 60_000;
const maxRequestsPerWindow = 300;

export function apiRateLimit(req: Request, res: Response, next: NextFunction): void {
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
