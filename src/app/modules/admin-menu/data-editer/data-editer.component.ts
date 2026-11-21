import { A11yModule } from '@angular/cdk/a11y';
import { ChangeDetectionStrategy, Component, inject, Input, OnDestroy, OnInit, output, signal, WritableSignal } from '@angular/core';
import {
  FormControl,
  FormGroup,
  Validators,
} from '@angular/forms';
import { UserProfile } from '@models/auth/interfaces';
import { Booking } from '@models/booking/interfaces';
import { AuthFunctionsService } from '@modules/auth';
import { BookingFacade } from '@modules/booking';
import { Subscription } from 'rxjs';
import { ToastService } from '../../core/services/toast/toast.service';
import { DataEditerOverviewTabComponent } from './data-editer-overview-tab/data-editer-overview-tab.component';
import { DataEditerProfileTabComponent } from './data-editer-profile-tab/data-editer-profile-tab.component';
import { AdminFunctionsService } from '../services/admin-functions.service';

export type DataEditerTab = 'Oversigt' | 'Profil';

@Component({
  selector: 'app-data-editer',
  imports: [
    A11yModule,
    DataEditerOverviewTabComponent,
    DataEditerProfileTabComponent,
  ],
  templateUrl: './data-editer.component.html',
  styleUrl: './data-editer.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DataEditerComponent implements OnInit, OnDestroy {
  private subs: Subscription[] = [];

  private authfunctions = inject(AuthFunctionsService);
  private adminFunctions = inject(AdminFunctionsService);
  private toast = inject(ToastService);
  private bookingFacade = inject(BookingFacade);
  private selectedUserValue: UserProfile;

  activeTab = signal<DataEditerTab>('Oversigt');

  firstNameControl = new FormControl<string>('', [Validators.required, Validators.pattern(/\S/)]);
  lastNameControl = new FormControl<string>('', [Validators.required, Validators.pattern(/\S/)]);
  ageControl = new FormControl<number>(null, [
    Validators.required,
    Validators.min(1),
    Validators.max(120),
    Validators.pattern(/^\d+$/),
  ]);
  emailControl = new FormControl<string>('', [Validators.required, Validators.email]);
  phonenumberControl = new FormControl<string>('', [Validators.required, Validators.pattern(/\S/)]);
  addressControl = new FormControl<string>('', [Validators.required, Validators.pattern(/\S/)]);
  zipCodeControl = new FormControl<number>(null, [
    Validators.required,
    Validators.min(1),
    Validators.max(9999),
    Validators.pattern(/^\d+$/),
  ]);
  townControl = new FormControl<string>('', [Validators.required, Validators.pattern(/\S/)]);

  formGroup = new FormGroup({
    firstName: this.firstNameControl,
    lastName: this.lastNameControl,
    age: this.ageControl,
    email: this.emailControl,
    phonenumber: this.phonenumberControl,
    address: this.addressControl,
    zipCode: this.zipCodeControl,
    town: this.townControl,
  });

  @Input()
  set selectedUser(user: UserProfile) {
    this.selectedUserValue = user;
    this.updateSelectedUser(user);
  }

  get selectedUser(): UserProfile {
    return this.selectedUserValue;
  }

  readonly closed = output<void>();
  readonly saved = output<UserProfile>();

  public bookings: WritableSignal<Booking[]> = signal([]);
  public isSavingUser = signal(false);
  readonly showValidation = signal(false);
  readonly confirmDiscard = signal(false);

  ngOnInit(): void {
    this.subs.push(
      this.bookingFacade.getBookings().subscribe((bookings) => {
        this.bookings.set(bookings);
      }),
    );
  }

  private updateSelectedUser(user: UserProfile): void {
    if (!user) {
      this.formGroup.reset();
      return;
    }

    this.formGroup.patchValue({
      firstName: user.firstName,
      lastName: user.lastName,
      age: user.age,
      email: user.email,
      phonenumber: user.phoneNumber,
      address: user.address?.street ?? '',
      zipCode: user.address?.postalCode ?? null,
      town: user.address?.city ?? '',
    });
    this.formGroup.markAsPristine();
    this.formGroup.markAsUntouched();
  }

  private setSelectedUser(): UserProfile {
    const uid = this.selectedUser.uid;

    const address = {
      street: this.addressControl.value,
      postalCode: this.zipCodeControl.value,
      city: this.townControl.value,
    };

    const newUser: UserProfile = {
      uid,
      firstName: this.firstNameControl.value,
      lastName: this.lastNameControl.value,
      age: this.ageControl.value,
      email: this.emailControl.value,
      phoneNumber: this.phonenumberControl.value,
      address,
    };

    return newUser;
  }

  private async saveUserSettings(): Promise<void> {
    if (this.isSavingUser()) {
      return;
    }
    this.isSavingUser.set(true);
    try {
      const updated = await this.adminFunctions.updateUserProfile(this.setSelectedUser());
      this.formGroup.markAsPristine();
      this.showValidation.set(false);
      this.authfunctions.syncUpdatedProfile(updated);
      this.saved.emit(updated);
      this.toast.open('Profilen er gemt', 'success');
    } catch (error) {
      this.toast.open(error instanceof Error ? error.message : 'Brugeren kunne ikke gemmes. Prøv igen.', 'error');
    } finally {
      this.isSavingUser.set(false);
    }
  }

  openTab(tabName: DataEditerTab) {
    this.activeTab.set(tabName);
  }

  closeEditer() {
    if (this.isSavingUser()) return;
    if (this.formGroup.dirty) {
      this.confirmDiscard.set(true);
      return;
    }
    this.closed.emit();
  }

  save() {
    if (this.formGroup.invalid) {
      this.formGroup.markAllAsTouched();
      this.showValidation.set(true);
      this.openTab('Profil');
      return;
    }
    void this.saveUserSettings();
  }

  ngOnDestroy(): void {
    this.subs.forEach((sub) => {
      sub.unsubscribe();
    });
  }
}
