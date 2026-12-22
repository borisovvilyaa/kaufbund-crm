import { plainToInstance } from 'class-transformer';
import {
  IsBoolean,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  validateSync,
} from 'class-validator';

class EnvironmentVariables {
  @IsOptional()
  @IsString()
  S3_ENDPOINT?: string;

  @IsString()
  @IsNotEmpty()
  S3_REGION!: string;

  @IsString()
  @IsNotEmpty()
  S3_ACCESS_KEY_ID!: string;

  @IsString()
  @IsNotEmpty()
  S3_SECRET_ACCESS_KEY!: string;

  @IsString()
  @IsNotEmpty()
  S3_BUCKET!: string;

  @IsString()
  @Matches(/^https:\/\/.+(?<!\/)$/, {
    message: 'CDN_BASE_URL must start with https:// and must not end with /',
  })
  CDN_BASE_URL!: string;

  @IsOptional()
  @IsBoolean()
  S3_FORCE_PATH_STYLE?: boolean;
}

export function validateS3Env(config: Record<string, unknown>) {
  // Skip strict S3 validation until credentials are configured (local/dev).
  const accessKey = String(config.S3_ACCESS_KEY_ID ?? '').trim();
  if (!accessKey) {
    return config;
  }

  const validated = plainToInstance(
    EnvironmentVariables,
    {
      S3_ENDPOINT: config.S3_ENDPOINT ?? '',
      S3_REGION: config.S3_REGION,
      S3_ACCESS_KEY_ID: config.S3_ACCESS_KEY_ID,
      S3_SECRET_ACCESS_KEY: config.S3_SECRET_ACCESS_KEY,
      S3_BUCKET: config.S3_BUCKET,
      CDN_BASE_URL: config.CDN_BASE_URL,
      S3_FORCE_PATH_STYLE:
        config.S3_FORCE_PATH_STYLE === true ||
        config.S3_FORCE_PATH_STYLE === 'true',
    },
    { enableImplicitConversion: true },
  );

  const errors = validateSync(validated, {
    skipMissingProperties: false,
    whitelist: true,
    forbidNonWhitelisted: true,
  });

  if (errors.length > 0) {
    const messages = errors
      .flatMap((e) => Object.values(e.constraints ?? {}))
      .join('; ');
    throw new Error(`S3/CDN environment validation failed: ${messages}`);
  }

  return config;
}
