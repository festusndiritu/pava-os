import { Body, Controller, Delete, Get, Param, Patch, Post, Query, Req, Res, UseGuards } from '@nestjs/common';
import { ContactsService } from './contacts.service.js';
import { JwtAuthGuard } from '../auth/jwt-auth.guard.js';
import { PermissionsGuard } from '../auth/permissions.guard.js';
import { Permissions } from '../auth/permissions.decorator.js';
import { RolesGuard } from '../auth/roles.guard.js';
import { Roles } from '../auth/roles.decorator.js';
import { Module, Role } from '../../generated/prisma/client.js';
import { CreateContactDto, RoleNameDto, UpdateContactDto } from './dto/contact.dto.js';
import { parsePaging, sendTotal } from '../common/paging.js';

@UseGuards(JwtAuthGuard)
@Controller('contacts')
export class ContactsController {
  constructor(private contacts: ContactsService) {}

  // Was ungated — any authenticated user could read the full contacts directory regardless of module access.
  @UseGuards(PermissionsGuard)
  @Permissions(Module.CONTACTS)
  @Get()
  async findAll(
    @Res({ passthrough: true }) res: { setHeader(name: string, value: string | number): unknown },
    @Query('search') search?: string,
    @Query('status') status?: 'active' | 'archived' | 'all',
    @Query('roleId') roleId?: string,
    @Query('sort') sort?: string,
    @Query('limit') limit?: string,
    @Query('offset') offset?: string,
  ) {
    const { rows, total } = await this.contacts.findPage(search, status, { sort, roleId, ...parsePaging(limit, offset) });
    sendTotal(res, total);
    return rows;
  }

  // The editable list of roles. These sit before the ':id' routes so "roles" is never read as an id.
  @UseGuards(PermissionsGuard)
  @Permissions(Module.CONTACTS)
  @Get('roles')
  listRoles() {
    return this.contacts.listRoles();
  }

  @UseGuards(PermissionsGuard)
  @Permissions(Module.CONTACTS)
  @Post('roles')
  createRole(@Body() body: RoleNameDto) {
    return this.contacts.createRole(body.name);
  }

  @UseGuards(PermissionsGuard)
  @Permissions(Module.CONTACTS)
  @Patch('roles/:id')
  renameRole(@Param('id') id: string, @Body() body: RoleNameDto) {
    return this.contacts.renameRole(id, body.name);
  }

  @UseGuards(PermissionsGuard)
  @Permissions(Module.CONTACTS)
  @Delete('roles/:id')
  deleteRole(@Param('id') id: string) {
    return this.contacts.deleteRole(id);
  }

  @UseGuards(PermissionsGuard)
  @Permissions(Module.CONTACTS)
  @Get(':id')
  findOne(@Param('id') id: string) {
    return this.contacts.findOne(id);
  }

  @UseGuards(PermissionsGuard)
  @Permissions(Module.CONTACTS)
  @Post()
  create(@Req() req: any, @Body() body: CreateContactDto) {
    return this.contacts.create(req.user.sub, body);
  }

  @UseGuards(PermissionsGuard)
  @Permissions(Module.CONTACTS)
  @Patch(':id')
  update(@Param('id') id: string, @Body() body: UpdateContactDto) {
    return this.contacts.update(id, body);
  }

  @UseGuards(PermissionsGuard)
  @Permissions(Module.CONTACTS)
  @Delete(':id')
  archive(@Param('id') id: string, @Req() req: any) {
    return this.contacts.archive(id, req.user.sub);
  }

  @UseGuards(PermissionsGuard)
  @Permissions(Module.CONTACTS)
  @Post(':id/restore')
  restore(@Param('id') id: string, @Req() req: any) {
    return this.contacts.restore(id, req.user.sub);
  }

  // Permanent deletion is admin-only, same as every other hard-delete route in the system —
  // archiving (above) is what everyone else uses.
  @UseGuards(RolesGuard)
  @Roles(Role.ADMIN)
  @Delete(':id/permanent')
  hardDelete(@Param('id') id: string, @Req() req: any) {
    return this.contacts.hardDelete(id, req.user.sub);
  }
}
