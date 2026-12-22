import { Module } from '@nestjs/common';
import { ImagesModule } from '../images/images.module.js';
import { CatalogController } from './catalog.controller.js';
import { CatalogService } from './catalog.service.js';
import { CategoryImagesService } from './category-images.service.js';
import { CategoriesController } from './categories.controller.js';
import { CategoriesService } from './categories.service.js';

@Module({
  imports: [ImagesModule],
  controllers: [CategoriesController, CatalogController],
  providers: [CategoriesService, CategoryImagesService, CatalogService],
  exports: [CategoriesService, CategoryImagesService, CatalogService],
})
export class CategoriesModule {}
