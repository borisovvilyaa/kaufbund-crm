import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  UploadedFiles,
  UseInterceptors,
} from '@nestjs/common';
import { FilesInterceptor } from '@nestjs/platform-express';
import {
  ApiBearerAuth,
  ApiBody,
  ApiConsumes,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { memoryStorage } from 'multer';
import { PERMISSIONS } from '../common/constants/permissions.js';
import { RequirePermissions } from '../common/decorators/permissions.decorator.js';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import type { AuthUser } from '../auth/types/auth-user.type.js';
import { ReorderProductImagesDto } from './dto/reorder-product-images.dto.js';
import { UpdateProductImageDto } from './dto/update-product-image.dto.js';
import { ImagesService } from './images.service.js';

/*
 * Example curl commands (replace TOKEN / PRODUCT_ID / IMAGE_ID):
 *
 * Upload:
 * curl -X POST "http://localhost:3000/api/products/$PRODUCT_ID/images" \
 *   -H "Authorization: Bearer $TOKEN" \
 *   -F "files=@./photo1.jpg" -F "files=@./photo2.png"
 *
 * List:
 * curl "http://localhost:3000/api/products/$PRODUCT_ID/images" \
 *   -H "Authorization: Bearer $TOKEN"
 *
 * Reorder:
 * curl -X PATCH "http://localhost:3000/api/products/$PRODUCT_ID/images/reorder" \
 *   -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
 *   -d '{"ids":["uuid-1","uuid-2"]}'
 *
 * Update:
 * curl -X PATCH "http://localhost:3000/api/products/$PRODUCT_ID/images/$IMAGE_ID" \
 *   -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
 *   -d '{"alt":"Front view","isMain":true}'
 *
 * Delete:
 * curl -X DELETE "http://localhost:3000/api/products/$PRODUCT_ID/images/$IMAGE_ID" \
 *   -H "Authorization: Bearer $TOKEN"
 */

@ApiTags('product-images')
@ApiBearerAuth()
@Controller('products/:productId/images')
export class ImagesController {
  constructor(private readonly imagesService: ImagesService) {}

  @Post()
  @RequirePermissions(PERMISSIONS.PRODUCTS_UPDATE)
  @ApiOperation({ summary: 'Upload one or more product images (max 10)' })
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      properties: {
        files: {
          type: 'array',
          items: { type: 'string', format: 'binary' },
        },
      },
    },
  })
  @UseInterceptors(
    FilesInterceptor('files', 10, {
      storage: memoryStorage(),
      limits: { fileSize: 20 * 1024 * 1024, files: 10 },
    }),
  )
  upload(
    @Param('productId', ParseUUIDPipe) productId: string,
    @UploadedFiles() files: Express.Multer.File[],
    @CurrentUser() user: AuthUser,
  ) {
    return this.imagesService.uploadMany(productId, files ?? [], user.id);
  }

  @Get()
  @RequirePermissions(PERMISSIONS.PRODUCTS_READ)
  @ApiOperation({ summary: 'List product images with CDN variant URLs' })
  list(@Param('productId', ParseUUIDPipe) productId: string) {
    return this.imagesService.list(productId);
  }

  @Patch('reorder')
  @RequirePermissions(PERMISSIONS.PRODUCTS_UPDATE)
  @ApiOperation({ summary: 'Reorder product images (full id list required)' })
  reorder(
    @Param('productId', ParseUUIDPipe) productId: string,
    @Body() dto: ReorderProductImagesDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.imagesService.reorder(productId, dto.ids, user.id);
  }

  @Patch(':id')
  @RequirePermissions(PERMISSIONS.PRODUCTS_UPDATE)
  @ApiOperation({ summary: 'Update image alt / sortOrder / isMain' })
  update(
    @Param('productId', ParseUUIDPipe) productId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateProductImageDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.imagesService.update(productId, id, dto, user.id);
  }

  @Delete(':id')
  @HttpCode(204)
  @RequirePermissions(PERMISSIONS.PRODUCTS_UPDATE)
  @ApiOperation({ summary: 'Delete image record and all S3 variants' })
  async remove(
    @Param('productId', ParseUUIDPipe) productId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
  ) {
    await this.imagesService.remove(productId, id, user.id);
  }
}
