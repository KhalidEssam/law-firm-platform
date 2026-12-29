import { Transform } from 'class-transformer';
import { major, units } from '../../domain/payments/amount';

// Validate the original input before implicit transformation can erase fractions.
export function ExactInput() {
  return Transform(
    ({ obj, key }) => {
      if (obj[key] === undefined) return undefined;
      try {
        return major(units(obj[key]));
      } catch {
        return Number.NaN;
      }
    },
    { toClassOnly: true },
  );
}
