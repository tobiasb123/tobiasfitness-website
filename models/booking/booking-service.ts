import { Service } from './interfaces';

export const SPECIAL_MEETING_DESCRIPTION_MAX_LENGTH = 2000;

export const SPECIAL_MEETING_SERVICE: Service = {
  id: 'special-meeting',
  title: 'Særligt møde',
  price: 'Pris aftales',
  time: 'Tid aftales',
  image: '',
  description: 'Book en tid til et særligt møde.',
};

export function isSpecialMeetingService(service: string): boolean {
  const normalizedService = service.toLocaleLowerCase('da-DK');
  return normalizedService.includes('special') || normalizedService.includes('særl');
}
