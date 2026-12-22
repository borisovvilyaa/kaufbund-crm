import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { expect, it } from 'vitest';
import { LoginDto, StaffLoginDto } from './login.dto.js';

it('trims staff emails and preserves short passwords including spaces', async () => {
  const payload = { email: '  staff@example.com ', password: ' x ' };
  const dto = plainToInstance(StaffLoginDto, payload);
  expect(dto.email).toBe('staff@example.com');
  expect(dto.password).toBe(payload.password);
  expect(await validate(dto)).toHaveLength(0);
  expect(await validate(plainToInstance(LoginDto, dto))).toHaveLength(1);
});

it('rejects invalid staff emails and empty passwords', async () => {
  for (const email of [' ', 'invalid', 'user@localhost']) {
    const errors = await validate(plainToInstance(StaffLoginDto, { email, password: '' }));
    expect(errors.map(error => error.property)).toEqual(['email', 'password']);
  }
});
