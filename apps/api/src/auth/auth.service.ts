import { Injectable, HttpException, UnauthorizedException, BadRequestException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import * as bcrypt from 'bcryptjs';
import { randomBytes, createHash } from 'node:crypto';
import { PrismaService } from '../prisma/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';
import { Role } from '../../generated/prisma/client.js';

interface AuthedUser {
  id: string;
  name: string;
  role: Role;
  permissions: string[];
  canViewCost: boolean;
}

export interface RequestMeta {
  userAgent?: string;
  ip?: string;
}

const PIN_HASH_ROUNDS = 10;
const PASSWORD_HASH_ROUNDS = 12;

// Sign-in backoff: a few free tries, then each further try waits four times longer (30s, 2m, 8m, 32m...).
const FREE_TRIES = 3;
const FIRST_WAIT_MS = 30 * 1000;
const MAX_WAIT_MS = 24 * 60 * 60 * 1000;

@Injectable()
export class AuthService {
  // Attempts per account. Held in memory: one API instance, so a restart clears it.
  private attempts = new Map<string, { count: number; blockedUntil: number }>();

  /** Throws while the account is waiting; otherwise counts this try. A successful sign-in clears it. */
  private takeAttempt(key: string) {
    const now = Date.now();
    const entry = this.attempts.get(key) ?? { count: 0, blockedUntil: 0 };
    if (now < entry.blockedUntil) {
      const secs = Math.ceil((entry.blockedUntil - now) / 1000);
      const wait = secs < 60 ? `${secs}s` : secs < 3600 ? `${Math.ceil(secs / 60)} min` : `${Math.ceil(secs / 3600)} h`;
      throw new HttpException(`Too many tries. Wait ${wait} and try again.`, 429);
    }
    // Counted before the slow hash compare, so parallel guesses cannot slip past.
    entry.count += 1;
    if (entry.count >= FREE_TRIES) entry.blockedUntil = now + Math.min(FIRST_WAIT_MS * 4 ** (entry.count - FREE_TRIES), MAX_WAIT_MS);
    this.attempts.set(key, entry);
  }

  constructor(
    private prisma: PrismaService,
    private jwtService: JwtService,
    private config: ConfigService,
    private audit: AuditService,
  ) {}

  private inactivityMinutesFor(role: Role) {
    const key = role === Role.ADMIN ? 'ADMIN_INACTIVITY_MINUTES' : 'STAFF_INACTIVITY_MINUTES';
    return Number(this.config.get(key)) || (role === Role.ADMIN ? 30 : 60);
  }

  /**
   * For the live stream: is this session still usable, and who is it now? Applies the rules refreshing
   * would (revoked, past its hard limit, idle too long, user switched off) without touching the session,
   * so an open stream can neither keep it alive nor outlive it. Permissions are read fresh, so a change
   * an admin makes reaches an open screen within a minute.
   */
  async liveSession(sessionId: string): Promise<{ role: Role; permissions: string[] } | null> {
    const session = await this.prisma.session.findUnique({ where: { id: sessionId }, include: { user: true } });
    if (!session || session.revokedAt || !session.user.active) return null;

    const now = Date.now();
    const idleMs = now - session.lastActiveAt.getTime();
    if (now > session.expiresAt.getTime() || idleMs > this.inactivityMinutesFor(session.user.role) * 60 * 1000) return null;

    return { role: session.user.role, permissions: [...session.user.permissions] };
  }

  sessionMaxHours() {
    return Number(this.config.get('SESSION_MAX_HOURS')) || 12;
  }

  private hashToken(token: string) {
    return createHash('sha256').update(token).digest('hex');
  }

  private async issueAccessToken(user: AuthedUser, sessionId: string) {
    const payload = {
      sub: user.id,
      name: user.name,
      role: user.role,
      permissions: user.permissions,
      canViewCost: user.canViewCost,
      sid: sessionId,
    };
    return this.jwtService.signAsync(payload, {
      expiresIn: this.config.get('JWT_ACCESS_TOKEN_TTL') || '15m',
    });
  }

  private async createSession(userId: string, meta?: RequestMeta) {
    const refreshToken = randomBytes(32).toString('hex');
    const expiresAt = new Date(Date.now() + this.sessionMaxHours() * 60 * 60 * 1000);
    const session = await this.prisma.session.create({
      data: {
        userId,
        refreshTokenHash: this.hashToken(refreshToken),
        userAgent: meta?.userAgent,
        ip: meta?.ip,
        expiresAt,
      },
    });
    return { session, refreshToken };
  }

  private async issuePair(user: AuthedUser, meta?: RequestMeta) {
    const { session, refreshToken } = await this.createSession(user.id, meta);
    const accessToken = await this.issueAccessToken(user, session.id);
    return {
      accessToken,
      refreshToken,
      expiresInMinutes: this.inactivityMinutesFor(user.role),
      user: {
        id: user.id,
        name: user.name,
        role: user.role,
        permissions: user.permissions,
        canViewCost: user.canViewCost,
      },
    };
  }

  private toAuthedUser(u: {
    id: string;
    name: string;
    role: Role;
    permissions: string[];
    canViewCost: boolean;
  }): AuthedUser {
    return {
      id: u.id,
      name: u.name,
      role: u.role,
      permissions: u.permissions,
      canViewCost: u.canViewCost,
    };
  }

  async loginWithPassword(email: string, password: string, meta?: RequestMeta) {
    const user = await this.prisma.user.findUnique({ where: { email } });
    if (!user || !user.active || !user.passwordHash || user.role !== Role.ADMIN) {
      await this.audit.log({ action: 'auth.login_failed', metadata: { email, method: 'password' } });
      throw new UnauthorizedException('Invalid credentials');
    }
    this.takeAttempt(`password:${user.id}`);
    const ok = await bcrypt.compare(password, user.passwordHash);
    if (!ok) {
      await this.audit.log({
        actorId: user.id,
        action: 'auth.login_failed',
        metadata: { method: 'password' },
      });
      throw new UnauthorizedException('Invalid credentials');
    }
    this.attempts.delete(`password:${user.id}`);
    await this.prisma.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });
    return this.issuePair(this.toAuthedUser(user), meta);
  }

  async loginWithPin(userId: string, pin: string, meta?: RequestMeta) {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user || !user.active || !user.pinHash) {
      throw new UnauthorizedException('Incorrect PIN');
    }
    this.takeAttempt(user.id);
    const ok = await bcrypt.compare(pin, user.pinHash);
    if (!ok) {
      await this.audit.log({
        actorId: user.id,
        action: 'auth.login_failed',
        metadata: { method: 'pin' },
      });
      throw new UnauthorizedException('Incorrect PIN');
    }
    this.attempts.delete(user.id);
    await this.prisma.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });
    return this.issuePair(this.toAuthedUser(user), meta);
  }

  async refresh(refreshToken: string, meta?: RequestMeta) {
    const tokenHash = this.hashToken(refreshToken);
    const session = await this.prisma.session.findUnique({
      where: { refreshTokenHash: tokenHash },
      include: { user: true },
    });
    if (!session || session.revokedAt) throw new UnauthorizedException('Session expired');

    const now = Date.now();
    const idleMs = now - session.lastActiveAt.getTime();
    const idleLimitMs = this.inactivityMinutesFor(session.user.role) * 60 * 1000;
    const expired = now > session.expiresAt.getTime() || idleMs > idleLimitMs;

    if (expired || !session.user.active) {
      await this.prisma.session.update({ where: { id: session.id }, data: { revokedAt: new Date() } });
      throw new UnauthorizedException('Session expired');
    }

    const newRefreshToken = randomBytes(32).toString('hex');
    await this.prisma.session.update({
      where: { id: session.id },
      data: {
        refreshTokenHash: this.hashToken(newRefreshToken),
        lastActiveAt: new Date(),
        userAgent: meta?.userAgent ?? session.userAgent,
        ip: meta?.ip ?? session.ip,
      },
    });

    const accessToken = await this.issueAccessToken(this.toAuthedUser(session.user), session.id);
    return {
      accessToken,
      refreshToken: newRefreshToken,
      expiresInMinutes: this.inactivityMinutesFor(session.user.role),
      user: {
        id: session.user.id,
        name: session.user.name,
        role: session.user.role,
        permissions: session.user.permissions,
        canViewCost: session.user.canViewCost,
      },
    };
  }

  async logout(sessionId: string, actorId: string) {
    await this.prisma.session
      .updateMany({ where: { id: sessionId, userId: actorId }, data: { revokedAt: new Date() } })
      .catch(() => undefined);
    return { ok: true };
  }

  async me(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        name: true,
        role: true,
        email: true,
        avatar: true,
        phone: true,
        permissions: true,
        canViewCost: true,
        maxDiscountPercent: true,
        active: true,
        lastLoginAt: true,
        createdAt: true,
        pinHash: true,
      },
    });
    if (!user || !user.active) throw new UnauthorizedException();
    const { pinHash, ...rest } = user;
    return { ...rest, hasPin: !!pinHash };
  }

  /** Admins turn PIN sign-in on (a PIN) or off (null). Their password proves it is them. */
  async setAdminPin(userId: string, password: string, pin: string | null) {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user?.passwordHash || user.role !== Role.ADMIN) throw new UnauthorizedException();
    if (!(await bcrypt.compare(password, user.passwordHash))) throw new BadRequestException('Password is incorrect');
    const pinHash = pin ? await bcrypt.hash(pin, PIN_HASH_ROUNDS) : null;
    await this.prisma.user.update({ where: { id: userId }, data: { pinHash } });
    this.attempts.delete(userId);
    await this.audit.log({ actorId: userId, action: 'auth.pin_changed', metadata: { enabled: !!pin } });
    return { ok: true };
  }

  async changeOwnPin(userId: string, currentPin: string, newPin: string) {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user || !user.pinHash) throw new UnauthorizedException();
    const ok = await bcrypt.compare(currentPin, user.pinHash);
    if (!ok) throw new BadRequestException('Current PIN is incorrect');
    if (newPin === currentPin) throw new BadRequestException('New PIN must be different');
    const pinHash = await bcrypt.hash(newPin, PIN_HASH_ROUNDS);
    await this.prisma.user.update({ where: { id: userId }, data: { pinHash } });
    await this.audit.log({ actorId: userId, action: 'auth.pin_changed' });
    return { ok: true };
  }

  async changeOwnPassword(userId: string, currentPassword: string, newPassword: string) {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user || !user.passwordHash) throw new UnauthorizedException();
    const ok = await bcrypt.compare(currentPassword, user.passwordHash);
    if (!ok) throw new BadRequestException('Current password is incorrect');
    const passwordHash = await bcrypt.hash(newPassword, PASSWORD_HASH_ROUNDS);
    await this.prisma.user.update({ where: { id: userId }, data: { passwordHash } });
    await this.audit.log({ actorId: userId, action: 'auth.password_changed' });
    return { ok: true };
  }

  // A user may rename/re-avatar themselves but never touch their own permissions or role
  async updateOwnProfile(userId: string, data: { name?: string; avatar?: string }) {
    const user = await this.prisma.user.update({
      where: { id: userId },
      data: {
        ...(data.name !== undefined ? { name: data.name } : {}),
        ...(data.avatar !== undefined ? { avatar: data.avatar } : {}),
      },
      select: { id: true, name: true, avatar: true, role: true, permissions: true },
    });
    await this.audit.log({ actorId: userId, action: 'auth.profile_updated' });
    return user;
  }

  async listLoginableStaff() {
    return this.prisma.user.findMany({
      where: { active: true, OR: [{ role: Role.STAFF }, { role: Role.ADMIN, pinHash: { not: null } }] },
      select: { id: true, name: true, avatar: true },
      orderBy: { name: 'asc' },
    });
  }
}
