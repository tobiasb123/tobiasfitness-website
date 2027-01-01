import { CustomerProgramPriceSnapshot } from '@models/booking/customer-program';
import { CONTRACT_TEMPLATE } from './contract-template';

export const contractTemplateText = `${CONTRACT_TEMPLATE.title}\n\nVERSION ${CONTRACT_TEMPLATE.version}\nAFVENTER JURIDISK GENNEMGANG\n\n${CONTRACT_TEMPLATE.sections
  .map(([heading, text]) => `${heading}\n${text}`)
  .join('\n\n')}`;

export function programContractText(input: {
  fullName: string;
  dateOfBirth: string;
  email: string;
  phoneNumber: string;
  serviceName: string;
  price: CustomerProgramPriceSnapshot;
  startDate: string;
  endDate: string;
  contractId: string;
}): string {
  return [
    contractTemplateText,
    `\n\nKunde- og forløbsoplysninger (kladde):
Fulde navn: ${input.fullName}
Fødselsdato: ${input.dateOfBirth || 'Ikke oplyst'}
E-mail: ${input.email || 'Ikke oplyst'}
Telefonnummer: ${input.phoneNumber || 'Ikke oplyst'}
Valgt træningsforløb: ${input.serviceName}
Antal træningstimer: ${input.price.sessions}
Månedsbeløb i øre: ${input.price.monthlyPaymentsOre.join(', ')}
Samlet pris i øre: ${input.price.totalPriceOre}
Startdato: ${input.startDate}
Slutdato: ${input.endDate}
Kontrakt-ID: ${input.contractId}\n`,
  ].join('');
}
