import { ArrayMaxSize, ArrayUnique, IsArray, IsOptional, IsIn, IsString, IsUUID, MaxLength, MinLength } from 'class-validator';

export class SendMessageDto {
  @IsUUID()
  clientMessageId!: string;

  @IsOptional() @IsIn(['Product', 'Client', 'Order'])
  entityType?: 'Product' | 'Client' | 'Order';

  @IsOptional() @IsArray() @ArrayUnique() @ArrayMaxSize(20) @IsUUID('4', { each: true })
  entityIds?: string[];

  @IsOptional() @IsArray() @ArrayUnique() @ArrayMaxSize(5) @IsUUID('4', { each: true })
  noteIds?: string[];

  @IsString()
  @MinLength(1)
  @MaxLength(12000)
  text!: string;
}
