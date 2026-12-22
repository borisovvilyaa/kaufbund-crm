import { Body, Controller, Get, Param, Post, Query, Req, UnauthorizedException } from '@nestjs/common';
import type { Request } from 'express';
import type { AuthUser } from '../auth/types/auth-user.type.js';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Public } from '../common/decorators/public.decorator.js';
import { CatalogService } from './catalog.service.js';
import { CreateProductReviewDto } from './dto/create-product-review.dto.js';

@ApiTags('public catalog')
@Public()
@Controller('catalog')
export class CatalogController {
  constructor(private readonly catalog: CatalogService) {}

  @Get('categories')
  @ApiOperation({ summary: 'Get active public category navigation tree' })
  categories(@Query('home') home?: string) {
    return this.catalog.categories(home === 'true');
  }

  @Get('search')
  @ApiOperation({ summary: 'Search products for live store suggestions' })
  search(@Query('q') query: string, @Query('limit') limit: string, @Req() request: Request & { user?: AuthUser }) {
    return this.catalog.search(query, Number(limit) || 8, request.user?.accountType === 'BUSINESS');
  }

  @Get('categories/:slug/products')
  @ApiOperation({ summary: 'Browse public products in a category and its descendants' })
  products(
    @Req() request: Request & { user?: AuthUser },
    @Param('slug') slug: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
    @Query('brand') brand?: string,
    @Query('sort') sort?: string,
    @Query('minPrice') minPrice?: string,
    @Query('maxPrice') maxPrice?: string,
    @Query('inStock') inStock?: string,
    @Query('stock') stock?: string,
    @Query('search') search?: string,
  ) {
    const parsedMin = minPrice === undefined ? undefined : Number(minPrice);
    const parsedMax = maxPrice === undefined ? undefined : Number(maxPrice);
    return this.catalog.products(slug, {
      page: Number(page) || 1,
      limit: Number(limit) || 24,
      brand,
      sort,
      minPrice: parsedMin !== undefined && Number.isFinite(parsedMin) && parsedMin >= 0 ? parsedMin : undefined,
      maxPrice: parsedMax !== undefined && Number.isFinite(parsedMax) && parsedMax >= 0 ? parsedMax : undefined,
      inStock: inStock === 'true',
      availability: stock,
      search: search?.trim().slice(0, 100),
    }, request.user?.accountType === 'BUSINESS');
  }

  @Get('categories/:slug')
  @ApiOperation({ summary: 'Get public category content, breadcrumbs and brand counts' })
  category(@Param('slug') slug: string, @Req() request: Request & { user?: AuthUser }) {
    return this.catalog.category(slug, request.user?.accountType === 'BUSINESS');
  }

  @Get('products/:slug/reviews')
  @ApiOperation({ summary: 'Get reviews for a public product' })
  reviews(@Param('slug') slug: string) {
    return this.catalog.productReviews(slug);
  }

  @Post('products/:slug/reviews')
  @ApiOperation({ summary: 'Create or update a business product review' })
  createReview(@Param('slug') slug: string, @Body() dto: CreateProductReviewDto, @Req() request: Request & { user?: AuthUser }) {
    if (request.user?.accountType !== 'BUSINESS' || request.user.clientType !== 'BUSINESS') {
      throw new UnauthorizedException('A business account is required to write a review.');
    }
    return this.catalog.createProductReview(slug, request.user.id, dto);
  }

  @Get('products/:slug')
  @ApiOperation({ summary: 'Get public product details by slug' })
  product(@Param('slug') slug: string, @Req() request: Request & { user?: AuthUser }) {
    return this.catalog.product(slug, request.user?.accountType === 'BUSINESS');
  }
}
