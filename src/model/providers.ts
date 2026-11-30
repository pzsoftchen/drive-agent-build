import type { FactProviders } from './schemas.ts';
import type { TargetProvider } from './types.ts';

export function isFactApplicable(
  providers: FactProviders | undefined,
  target: TargetProvider,
): boolean {
  return providers === undefined || providers.includes(target);
}
