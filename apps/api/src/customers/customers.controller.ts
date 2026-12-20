import { Body, Controller, Delete, Get, Param, Patch, Post, Query, Req, Res, UseGuards } from '@nestjs/common';
import { CustomersService } from './customers.service.js';
import { JwtAuthGuard } from '../auth/jwt-auth.guard.js';
import { PermissionsGuard } from '../auth/permissions.guard.js';
import { Permissions } from '../auth/permissions.decorator.js';
import { RolesGuard } from '../auth/roles.guard.js';
import { Roles } from '../auth/roles.decorator.js';
import { Module, Role } from '../../generated/prisma/client.js';
import { ClearOldBalanceDto, CreateCustomerDto, UpdateCustomerDto } from './dto/customer.dto.js';
import { parsePaging, sendTotal } from '../common/paging.js';

@UseGuards(JwtAuthGuard)
@Controller('customers')
export class CustomersController {
  constructor(private customers: CustomersService) {}

  // Was ungated — any authenticated user could list/search the full customer directory.
  @UseGuards(PermissionsGuard)
  @Permissions(Module.CUSTOMERS, Module.POS, Module.QUOTES, Module.INVOICES)
  @Get()
  async findAll(
    @Res({ passthrough: true }) res: { setHeader(name: string, value: string | number): unknown },
    @Query('search') search?: string,
    @Query('status') status?: 'active' | 'archived' | 'all',
    @Query('sort') sort?: string,
    @Query('limit') limit?: string,
    @Query('offset') offset?: string,
  ) {
    const { rows, total } = await this.customers.findPage({ search, status, sort, ...parsePaging(limit, offset) });
    sendTotal(res, total);
    return rows;
  }

  @UseGuards(PermissionsGuard)
  @Permissions(Module.CUSTOMERS, Module.POS, Module.QUOTES, Module.INVOICES)
  @Get(':id')
  findOne(@Param('id') id: string) {
    return this.customers.findOne(id);
  }

  // The old account history, read-only; opened only from the Customers page.
  @UseGuards(PermissionsGuard)
  @Permissions(Module.CUSTOMERS)
  @Get(':id/ledger')
  ledger(@Param('id') id: string) {
    return this.customers.ledger(id);
  }

  @UseGuards(PermissionsGuard)
  @Permissions(Module.CUSTOMERS)
  @Post()
  create(@Body() body: CreateCustomerDto) {
    return this.customers.create(body);
  }

  @UseGuards(PermissionsGuard)
  @Permissions(Module.CUSTOMERS)
  @Patch(':id')
  update(@Param('id') id: string, @Body() body: UpdateCustomerDto) {
    return this.customers.update(id, body);
  }

  @UseGuards(PermissionsGuard)
  @Permissions(Module.CUSTOMERS)
  @Post(':id/clear-old-balance')
  clearOldBalance(@Param('id') id: string, @Body() body: ClearOldBalanceDto, @Req() req: any) {
    return this.customers.clearOldBalance(id, body.note, req.user.sub, req.user.role);
  }

  @UseGuards(PermissionsGuard)
  @Permissions(Module.CUSTOMERS)
  @Delete(':id')
  archive(@Param('id') id: string, @Req() req: any) {
    return this.customers.archive(id, req.user.sub);
  }

  @UseGuards(PermissionsGuard)
  @Permissions(Module.CUSTOMERS)
  @Post(':id/restore')
  restore(@Param('id') id: string, @Req() req: any) {
    return this.customers.restore(id, req.user.sub);
  }

  // Permanent deletion is admin-only, same as every other hard-delete route in the system —
  // archiving (above) is what everyone else uses.
  @UseGuards(RolesGuard)
  @Roles(Role.ADMIN)
  @Delete(':id/permanent')
  hardDelete(@Param('id') id: string, @Req() req: any) {
    return this.customers.hardDelete(id, req.user.sub);
  }
}