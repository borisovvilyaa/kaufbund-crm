import { Module } from '@nestjs/common';
import { ImageProcessorService } from './image-processor.service.js';
import { ImagesController } from './images.controller.js';
import { ImagesService } from './images.service.js';
import { PrismaProductSkuProvider } from './prisma-product-sku.provider.js';
import { PRODUCT_SKU_PROVIDER } from './product-sku.provider.js';

@Module({
  controllers: [ImagesController],
  providers: [
    ImagesService,
    ImageProcessorService,
    PrismaProductSkuProvider,
    {
      provide: PRODUCT_SKU_PROVIDER,
      useExisting: PrismaProductSkuProvider,
    },
  ],
  exports: [ImagesService, ImageProcessorService],
})
export class ImagesModule {}
