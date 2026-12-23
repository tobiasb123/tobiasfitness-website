import { Address } from './address.interface';

export interface BaseProfile {
  firstName: string;
  lastName: string;
  age: number;
  dateOfBirth?: string;
  phoneNumber: string;
  address: Address;
}
