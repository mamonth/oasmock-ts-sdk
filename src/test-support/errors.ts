export function captureError<T = unknown>(fn: () => unknown): T {
  try {
    fn();
  } catch (error) {
    return error as T;
  }
  throw new Error('Expected function to throw, but it did not');
}

export async function captureRejection<T = unknown>(fn: () => Promise<unknown>): Promise<T> {
  try {
    await fn();
  } catch (error) {
    return error as T;
  }
  throw new Error('Expected function to reject, but it resolved');
}
