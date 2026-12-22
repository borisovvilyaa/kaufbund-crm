import { IsInt, IsString, Matches, Min } from 'class-validator';

export class ApproveDraftOrderDto {
  @IsString()
  @Matches(/^[0-9a-f]{64}$/i)
  payloadHash!: string;

  @IsInt()
  @Min(0)
  version!: number;
}
