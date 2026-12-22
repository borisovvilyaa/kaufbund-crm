import { InventoryMovementType } from '@prisma/client';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { PaginationMetaDto } from '../../common/dto/pagination.dto.js';

class InventoryProductDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty() name!: string;
  @ApiProperty() sku!: string;
  @ApiProperty() unit!: string;
  @ApiPropertyOptional() isActive?: boolean;
}

export class InventoryResponseDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ format: 'uuid' }) productId!: string;
  @ApiProperty() quantity!: number;
  @ApiProperty({ type: String, format: 'date-time' }) updatedAt!: string;
  @ApiProperty({ type: InventoryProductDto }) product!: InventoryProductDto;
}

export class InventoryPageDto {
  @ApiProperty({ type: [InventoryResponseDto] }) data!: InventoryResponseDto[];
  @ApiProperty({ type: PaginationMetaDto }) meta!: PaginationMetaDto;
}

class MovementCreatorDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty() firstName!: string;
  @ApiProperty() lastName!: string;
}

export class InventoryMovementDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ format: 'uuid' }) productId!: string;
  @ApiProperty({ enum: InventoryMovementType }) type!: InventoryMovementType;
  @ApiProperty() quantityChange!: number;
  @ApiProperty() quantityBefore!: number;
  @ApiProperty() quantityAfter!: number;
  @ApiProperty() reason!: string;
  @ApiProperty({ type: String, nullable: true }) referenceType!: string | null;
  @ApiProperty({ type: String, format: 'uuid', nullable: true }) referenceId!: string | null;
  @ApiProperty({ format: 'uuid' }) createdById!: string;
  @ApiProperty({ type: String, format: 'date-time' }) createdAt!: string;
  @ApiProperty({ type: MovementCreatorDto }) createdBy!: MovementCreatorDto;
}

export class InventoryMovementPageDto {
  @ApiProperty({ type: [InventoryMovementDto] }) data!: InventoryMovementDto[];
  @ApiProperty({ type: PaginationMetaDto }) meta!: PaginationMetaDto;
}
