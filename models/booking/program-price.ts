import moment from 'moment';

export interface ProgramSelection {
  months: number;
  sessionsPerWeek: number;
}

export interface ProgramPrice extends ProgramSelection {
  sessions: number;
  basePriceOre: number;
  lengthDiscountBasisPoints: number;
  lengthDiscountOre: number;
  discountBasisPoints: number;
  discountOre: number;
  totalPriceOre: number;
  hourlyPriceOre: number;
  monthlyPaymentsOre: number[];
}

export function isValidProgramSelection(months: number, sessionsPerWeek: number): boolean {
  return Number.isInteger(months) && months >= 1 && months <= 12 &&
    Number.isInteger(sessionsPerWeek) && sessionsPerWeek >= 1 && sessionsPerWeek <= 4;
}

export function programEndDate(startDate: string, months: number): string | null {
  const start = moment(startDate, 'YYYY-MM-DD', true);
  if (!start.isValid() || !Number.isInteger(months) || months < 1 || months > 12) return null;
  return start.add(months, 'months').subtract(1, 'day').format('YYYY-MM-DD');
}

export function calculateProgramPrice(
  months: number,
  sessionsPerWeek: number,
  discountBasisPoints: number,
): ProgramPrice {
  if (!isValidProgramSelection(months, sessionsPerWeek) ||
      !Number.isInteger(discountBasisPoints) || discountBasisPoints < 0 || discountBasisPoints > 10000) {
    throw new RangeError('Ugyldigt forløb eller rabat');
  }
  const sessions = months * 4 * sessionsPerWeek;
  const basePriceOre = sessions * 50000;
  const lengthDiscountBasisPoints = Math.min((months - 1) * 500, 3000);
  const lengthDiscountOre = Math.round(basePriceOre * lengthDiscountBasisPoints / 10000);
  const discountedPriceOre = basePriceOre - lengthDiscountOre;
  const discountOre = Math.round(discountedPriceOre * discountBasisPoints / 10000);
  const totalPriceOre = discountedPriceOre - discountOre;
  const monthlyAmount = Math.floor(totalPriceOre / months);
  const monthlyPaymentsOre = Array.from({ length: months }, (_, index) =>
    index === months - 1 ? totalPriceOre - monthlyAmount * (months - 1) : monthlyAmount);
  return {
    months, sessionsPerWeek, sessions, basePriceOre, lengthDiscountBasisPoints, lengthDiscountOre,
    discountBasisPoints, discountOre, totalPriceOre,
    hourlyPriceOre: Math.round(totalPriceOre / sessions), monthlyPaymentsOre,
  };
}

export interface ProgramPriceQuote extends Omit<ProgramPrice,
  'sessionsPerWeek' | 'lengthDiscountBasisPoints' | 'lengthDiscountOre'> {
  sessionsPerWeek?: number;
  lengthDiscountBasisPoints?: number;
  lengthDiscountOre?: number;
  trainingProgramId?: string;
  id: string;
  customerId: string;
  status: 'draft';
  createdAt: string;
  createdBy: string;
}
