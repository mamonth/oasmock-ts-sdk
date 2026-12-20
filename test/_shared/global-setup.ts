import { buildPackage } from './build';

export async function setup(): Promise<void> {
  await buildPackage();
}
