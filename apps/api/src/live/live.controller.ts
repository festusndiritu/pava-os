import { BadRequestException, Body, Controller, HttpCode, NotFoundException, Put, Req, Sse, UnauthorizedException, UseGuards } from '@nestjs/common';
import type { MessageEvent } from '@nestjs/common';
import type { Observable } from 'rxjs';
import { JwtAuthGuard } from '../auth/jwt-auth.guard.js';
import { LiveService } from './live.service.js';
import { SubscriptionsDto } from './dto/live.dto.js';

@UseGuards(JwtAuthGuard)
@Controller('live')
export class LiveController {
  constructor(private live: LiveService) {}

  /**
   * One long-lived stream per open tab. It carries "something changed" signals and live results; it
   * never extends the session (only /auth/refresh does), so an unattended screen still signs out.
   */
  @Sse('stream')
  async stream(@Req() req: any): Promise<Observable<MessageEvent>> {
    const user = req.user;
    // Refuse up front if the session behind this token has already ended, so a client is not
    // reconnected over and over for the rest of the token's life.
    const who = await this.live.assertSession(user.sid);
    if (!who) throw new UnauthorizedException('Session expired');
    return this.live.connect({ ...user, role: who.role, permissions: who.permissions });
  }

  /** Says which live results this stream should keep sending. A result is sent straight away, then on every change. */
  @Put('subscriptions')
  @HttpCode(204)
  subscriptions(@Req() req: any, @Body() dto: SubscriptionsDto) {
    try {
      if (!this.live.setQueries(dto.id, req.user.sub, dto.queries)) throw new NotFoundException('Stream not found');
    } catch (err) {
      if (err instanceof NotFoundException) throw err;
      throw new BadRequestException((err as Error).message);
    }
  }
}
