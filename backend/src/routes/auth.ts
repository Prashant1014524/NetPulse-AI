import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { Router, Request, Response, NextFunction } from 'express';
import mongoose, { Schema } from 'mongoose';

const derive = promisify(scrypt);
const Account = mongoose.model('Account', new Schema({
  email: { type: String, required: true, unique: true },
  salt: { type: String, required: true },
  passwordHash: { type: String, required: true },
}));
const Session = mongoose.model('LoginSession', new Schema({
  tokenHash: { type: String, required: true, unique: true },
  ownerId: { type: String, required: true },
  expiresAt: { type: Date, required: true, expires: 0 },
}));
const cookieName = 'netpulse_session';
const duration = 8 * 60 * 60 * 1000;
const cookieOptions = { httpOnly: true, sameSite: 'strict' as const, secure: process.env.SESSION_COOKIE_SECURE === 'true', path: '/' };
const dummySalt = randomBytes(16).toString('hex');
const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');
export const authRoutes = Router();
const attempts = new Map<string, { count: number; expires: number }>();
setInterval(() => {
  for (const [ip, entry] of attempts) if (entry.expires <= Date.now()) attempts.delete(ip);
}, 60_000).unref();

function sessionToken(req: Request): string | undefined {
  return /(?:^|;\s*)netpulse_session=([a-f0-9]{64})(?:;|$)/.exec(req.get('Cookie') || '')?.[1];
}

export async function requireAccount(req: Request, res: Response, next: NextFunction) {
  res.setHeader('Cache-Control', 'no-store');
  if (mongoose.connection.readyState !== 1) {
    res.status(503).json({ error: 'Account storage unavailable.' });
    return;
  }
  try {
    const token = sessionToken(req);
    const session = token && await Session.findOne({ tokenHash: hashToken(token), expiresAt: { $gt: new Date() } });
    if (!session) {
      res.status(401).json({ error: 'Sign in to continue.' });
      return;
    }
    res.locals.ownerId = session.ownerId;
    next();
  } catch {
    res.status(503).json({ error: 'Account storage unavailable.' });
  }
}

for (const action of ['register', 'login'] as const) {
  authRoutes.post('/' + action, async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const ip = req.ip || 'local';
    const previous = attempts.get(ip);
    const entry = previous && previous.expires > Date.now() ? previous : { count: 0, expires: Date.now() + 60_000 };
    attempts.set(ip, entry);
    if (++entry.count > 12) { res.status(429).json({ error: 'Try again in a minute.' }); return; }
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const password = req.body?.password;
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254 ||
        typeof password !== 'string' || password.length < 12 || password.length > 128) {
      res.status(400).json({ error: 'Enter an email and a password of 12 to 128 characters.' });
      return;
    }
    try {
      if (mongoose.connection.readyState !== 1) throw new Error('Database unavailable');
      await Account.init();
      let account = await Account.findOne({ email });
      const salt = action === 'register' ? randomBytes(16).toString('hex') : account?.salt || dummySalt;
      const derived = await derive(password, salt, 64) as Buffer;
      if (action === 'register') {
        if (account) { res.status(409).json({ error: 'Account already exists.' }); return; }
        account = await Account.create({ email, salt, passwordHash: derived.toString('hex') });
      } else if (!account || !timingSafeEqual(derived, Buffer.from(account.passwordHash, 'hex'))) {
        res.status(401).json({ error: 'Invalid email or password.' });
        return;
      }
      const oldToken = sessionToken(req);
      if (oldToken) await Session.deleteOne({ tokenHash: hashToken(oldToken) });
      const token = randomBytes(32).toString('hex');
      await Session.create({ tokenHash: hashToken(token), ownerId: String(account._id), expiresAt: new Date(Date.now() + duration) });
      res.cookie(cookieName, token, { ...cookieOptions, maxAge: duration });
      res.status(action === 'register' ? 201 : 200).json({ email, id: String(account._id) });
    } catch (error) {
      if ((error as { code?: number }).code === 11000) {
        res.status(409).json({ error: 'Account already exists.' });
      } else {
        res.status(503).json({ error: 'Account storage unavailable.' });
      }
    }
  });
}

authRoutes.get('/me', requireAccount, async (_req, res) => {
  try {
    const account = await Account.findById(res.locals.ownerId).select('email');
    if (!account) { res.sendStatus(401); return; }
    res.json({ email: account.email });
  } catch { res.sendStatus(503); }
});

authRoutes.post('/logout', requireAccount, async (req, res) => {
  try {
    await Session.deleteOne({ tokenHash: hashToken(sessionToken(req)!) });
    res.clearCookie(cookieName, cookieOptions).sendStatus(204);
  } catch { res.sendStatus(503); }
});
