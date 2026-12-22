import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { ClientType, DiscountType, OfflinePaymentMethod, OrderStatus } from '@prisma/client';
import { PaginationMetaDto } from '../../common/dto/pagination.dto.js';

class OrderCustomerDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ enum: ClientType }) type!: ClientType;
  @ApiProperty() name!: string;
  @ApiProperty({ type: String, nullable: true }) companyName!: string | null;
  @ApiPropertyOptional({ type: String, nullable: true }) email?: string | null;
  @ApiPropertyOptional({ type: String, nullable: true }) phone?: string | null;
  @ApiPropertyOptional({ type: String, nullable: true }) address?: string | null;
}

class OrderCreatorDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty() firstName!: string;
  @ApiProperty() lastName!: string;
  @ApiProperty() email!: string;
}

export class OrderLineResponseDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ type: String, format: 'uuid', nullable: true }) productId!: string | null;
  @ApiProperty() productName!: string;
  @ApiProperty() sku!: string;
  @ApiProperty({ type: Number, nullable: true }) weightGrams!: number | null;
  @ApiProperty() quantity!: number;
  @ApiProperty() unitPrice!: string;
  @ApiProperty({ enum: DiscountType, nullable: true }) discountType!: DiscountType | null;
  @ApiProperty({ type: String, nullable: true }) discountValue!: string | null;
  @ApiProperty() discountAmount!: string;
  @ApiProperty() lineTotal!: string;
}

export class OrderResponseDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty() orderNumber!: string;
  @ApiProperty({ format: 'uuid' }) clientId!: string;
  @ApiProperty({ enum: OrderStatus }) status!: OrderStatus;
  @ApiProperty({ type: String, nullable: true }) notes!: string | null;
  @ApiProperty({ type: String, nullable: true }) customerPoNumber!: string | null;
  @ApiProperty({ type: String, nullable: true }) paymentTerms!: string | null;
  @ApiProperty({ enum: OfflinePaymentMethod, nullable: true }) paymentMethod!: OfflinePaymentMethod | null;
  @ApiProperty({ type: String, format: 'date-time', nullable: true }) requestedDeliveryDate!: string | null;
  @ApiProperty({ type: String, nullable: true }) internalNotes!: string | null;
  @ApiProperty({ enum: DiscountType, nullable: true }) orderDiscountType!: DiscountType | null;
  @ApiProperty({ type: String, nullable: true }) orderDiscountValue!: string | null;
  @ApiProperty({ type: String, nullable: true }) discountReason!: string | null;
  @ApiProperty() subtotal!: string;
  @ApiProperty() discountAmount!: string;
  @ApiProperty() totalAmount!: string;
  @ApiProperty() currency!: string;
  @ApiProperty({ type: String, format: 'uuid', nullable: true }) createdById!: string | null;
  @ApiProperty({ type: String, format: 'date-time' }) createdAt!: string;
  @ApiProperty({ type: String, format: 'date-time' }) updatedAt!: string;
  @ApiPropertyOptional({ type: OrderCustomerDto }) client?: OrderCustomerDto;
  @ApiProperty({ type: [OrderLineResponseDto] }) items!: OrderLineResponseDto[];
  @ApiPropertyOptional({ type: OrderCreatorDto, nullable: true }) createdBy?: OrderCreatorDto | null;
}

export class OrderPageDto {
  @ApiProperty({ type: [OrderResponseDto] }) data!: OrderResponseDto[];
  @ApiProperty({ type: PaginationMetaDto }) meta!: PaginationMetaDto;
}
