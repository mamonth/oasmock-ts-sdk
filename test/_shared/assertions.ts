import { expect } from 'vitest';

export function expectNonEmptyString(value: unknown): asserts value is string {
  expect(value).toEqual(expect.any(String));
  expect((value as string).trim().length).toBeGreaterThan(0);
}
