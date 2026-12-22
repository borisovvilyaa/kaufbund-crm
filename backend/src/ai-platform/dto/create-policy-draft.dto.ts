import { IsObject } from 'class-validator';

export class CreatePolicyDraftDto {
  @IsObject()
  config!: Record<string, unknown>;
}
