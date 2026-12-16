import { Service } from './interfaces';

export const SPECIAL_MEETING_DESCRIPTION_MAX_LENGTH = 2000;

export const SPECIAL_MEETING_SERVICE: Service = {
  id: 'special-meeting',
  title: 'Særligt møde',
  price: 'Pris aftales',
  time: 'Tid aftales',
  image: 'Tobias_Bastholm_Fitness_Logo.png',
  description:
    'Book et særligt møde med udgangspunkt i dine ønsker og behov. Beskriv, hvad du gerne vil tale om, når du booker.',
};

export function isSpecialMeetingService(service: string): boolean {
  const normalizedService = service.toLocaleLowerCase('da-DK');
  return normalizedService.includes('special') || normalizedService.includes('særl');
}

export function withSpecialMeetingService(services: Service[]): Service[] {
  return services.some((service) => isSpecialMeetingService(service.title))
    ? services
    : [...services, SPECIAL_MEETING_SERVICE];
}
